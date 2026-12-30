package cmd

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/Nebula-Crafts/Nebula-probe/agent/pkg/collector"
	"github.com/Nebula-Crafts/Nebula-probe/agent/pkg/reporter"
	"github.com/Nebula-Crafts/Nebula-probe/agent/pkg/security"
	"github.com/spf13/cobra"
	"github.com/spf13/viper"
)

var (
	Version   = "2.0.0"
	GitCommit = "dev"
	BuildDate = "unknown"
)

var rootCmd = &cobra.Command{
	Use:   "nebula-agent",
	Short: "Nebula-probe high-precision host, port & web-attack agent",
}

func Execute() {
	if err := rootCmd.Execute(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func init() {
	var cfgFile string
	rootCmd.PersistentFlags().StringVarP(&cfgFile, "config", "c", "", "config file (default /etc/nebula-agent/config.yaml)")
	rootCmd.PersistentFlags().StringP("server", "s", "", "Nebula-probe server URL")
	rootCmd.PersistentFlags().StringP("token", "t", "", "Agent registration/auth token")
	rootCmd.PersistentFlags().IntP("interval", "i", 1, "Telemetry interval in seconds (default 1s)")
	rootCmd.PersistentFlags().String("proxy", "", "Optional HTTP proxy URL")
	rootCmd.PersistentFlags().String("public-ip", "", "Optional public IP override reported on registration")
	rootCmd.PersistentFlags().String("country", "", "Optional ISO-3166-1 alpha-2 country code (e.g. CN, JP, US)")
	rootCmd.PersistentFlags().String("city", "", "Optional city name")
	rootCmd.PersistentFlags().StringSlice("web-logs", nil, "Optional Nginx/Caddy/Apache access log paths")
	rootCmd.PersistentFlags().StringSlice("devices", nil, "Optional disk device/mount whitelist")
	rootCmd.PersistentFlags().StringSlice("interfaces", nil, "Optional network interface whitelist")

	_ = viper.BindPFlag("server", rootCmd.PersistentFlags().Lookup("server"))
	_ = viper.BindPFlag("token", rootCmd.PersistentFlags().Lookup("token"))
	_ = viper.BindPFlag("interval", rootCmd.PersistentFlags().Lookup("interval"))
	_ = viper.BindPFlag("proxy", rootCmd.PersistentFlags().Lookup("proxy"))
	_ = viper.BindPFlag("public_ip", rootCmd.PersistentFlags().Lookup("public-ip"))
	_ = viper.BindPFlag("country", rootCmd.PersistentFlags().Lookup("country"))
	_ = viper.BindPFlag("city", rootCmd.PersistentFlags().Lookup("city"))
	_ = viper.BindPFlag("web_logs", rootCmd.PersistentFlags().Lookup("web-logs"))
	_ = viper.BindPFlag("devices", rootCmd.PersistentFlags().Lookup("devices"))
	_ = viper.BindPFlag("interfaces", rootCmd.PersistentFlags().Lookup("interfaces"))

	viper.SetEnvPrefix("NEBULA")
	viper.AutomaticEnv()

	cobra.OnInitialize(func() {
		if cfgFile != "" {
			viper.SetConfigFile(cfgFile)
		} else {
			viper.SetConfigName("config")
			viper.SetConfigType("yaml")
			viper.AddConfigPath("/etc/nebula-agent")
			viper.AddConfigPath(".")
		}
		_ = viper.ReadInConfig()
	})

	rootCmd.AddCommand(&cobra.Command{
		Use:   "version",
		Short: "Print nebula-agent version",
		Run: func(_ *cobra.Command, _ []string) {
			fmt.Printf("nebula-agent %s (%s, %s)\n", Version, GitCommit, BuildDate)
		},
	})

	rootCmd.AddCommand(&cobra.Command{
		Use:   "start",
		Short: "Start 1s telemetry, open-port inspection, and web-log attack monitoring",
		Run:   runStart,
	})
}

func runStart(_ *cobra.Command, _ []string) {
	server := strings.TrimRight(viper.GetString("server"), "/")
	token := strings.TrimSpace(viper.GetString("token"))
	interval := viper.GetInt("interval")
	if interval < 1 {
		interval = 1
	}
	if server == "" || token == "" {
		log.Fatal("missing required --server or --token (or NEBULA_SERVER / NEBULA_TOKEN)")
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	col := collector.New(interval, viper.GetStringSlice("devices"), viper.GetStringSlice("interfaces"))
	rep := reporter.New(server, token, Version, viper.GetString("proxy"))

	first, err := col.CollectTelemetry(ctx)
	if err != nil {
		log.Fatalf("initial telemetry collect failed: %v", err)
	}
	initialPolicy, err := rep.Register(ctx, first, reporter.RegisterMeta{
		PublicIP: viper.GetString("public_ip"),
		Country:  viper.GetString("country"),
		City:     viper.GetString("city"),
	})
	if err != nil {
		log.Fatalf("agent registration failed: %v", err)
	}
	log.Printf("nebula-agent %s registered with %s (interval=%ds)", Version, server, interval)

	go rep.RunStreamLoop(ctx)

	logPaths := security.ResolveLogPaths(viper.GetStringSlice("web_logs"))
	var watcher *security.Watcher
	if len(logPaths) > 0 {
		log.Printf("watching %d web access log(s): %s", len(logPaths), strings.Join(logPaths, ", "))
		watcher = security.NewWatcher(logPaths, func(events []security.Event) {
			rep.Enqueue(map[string]any{"kind": "security", "events": events})
		})
		if initialPolicy != nil {
			watcher.ApplyPolicy(*initialPolicy)
		}
		go watcher.Run(ctx)
	}

	telemetryTicker := time.NewTicker(time.Duration(interval) * time.Second)
	portTicker := time.NewTicker(30 * time.Second)
	policyTicker := time.NewTicker(60 * time.Second)
	defer telemetryTicker.Stop()
	defer portTicker.Stop()
	defer policyTicker.Stop()

	pushPorts := func() {
		if ports, err := col.CollectPorts(); err == nil {
			rep.Enqueue(map[string]any{"kind": "ports", "ports": ports})
		}
	}

	rep.Enqueue(map[string]any{"kind": "telemetry", "frame": first})
	pushPorts()

	for {
		select {
		case <-ctx.Done():
			log.Println("nebula-agent shutting down cleanly")
			return
		case <-telemetryTicker.C:
			if frame, err := col.CollectTelemetry(ctx); err == nil {
				rep.Enqueue(map[string]any{"kind": "telemetry", "frame": frame})
			}
		case <-portTicker.C:
			pushPorts()
		case <-policyTicker.C:
			if watcher != nil {
				if pol, err := rep.FetchPolicy(ctx); err == nil && pol != nil {
					watcher.ApplyPolicy(*pol)
				}
			}
		}
	}
}
