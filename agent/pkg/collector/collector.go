package collector

import (
	"context"
	"fmt"
	"net"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/shirou/gopsutil/v3/cpu"
	"github.com/shirou/gopsutil/v3/disk"
	"github.com/shirou/gopsutil/v3/host"
	"github.com/shirou/gopsutil/v3/load"
	"github.com/shirou/gopsutil/v3/mem"
	psnet "github.com/shirou/gopsutil/v3/net"
	"github.com/shirou/gopsutil/v3/process"
)

type DiskMetric struct {
	Device    string  `json:"device"`
	Mount     string  `json:"mount"`
	Total     uint64  `json:"total"`
	Used      uint64  `json:"used"`
	Free      uint64  `json:"free"`
	UsageRate float64 `json:"usageRate"`
	FSType    string  `json:"fsType"`
}

type NetMetric struct {
	Iface     string  `json:"iface"`
	BytesSent uint64  `json:"bytesSent"`
	BytesRecv uint64  `json:"bytesRecv"`
	RxRate    float64 `json:"rxRate"`
	TxRate    float64 `json:"txRate"`
}

type TelemetryFrame struct {
	TS           int64        `json:"ts"`
	Hostname     string       `json:"hostname"`
	OS           string       `json:"os"`
	Version      string       `json:"version"`
	IPAddresses  []string     `json:"ipAddresses"`
	BootTime     uint64       `json:"bootTime"`
	Uptime       uint64       `json:"uptime"`
	IntervalSec  int          `json:"intervalSec"`
	CPUUsage     float64      `json:"cpuUsage"`
	CPUCores     int          `json:"cpuCores"`
	CPUModel     string       `json:"cpuModel"`
	MemTotal     uint64       `json:"memTotal"`
	MemUsed      uint64       `json:"memUsed"`
	MemFree      uint64       `json:"memFree"`
	MemUsageRate float64      `json:"memUsageRate"`
	Load1        float64      `json:"load1"`
	Load5        float64      `json:"load5"`
	Load15       float64      `json:"load15"`
	RxRate       float64      `json:"rxRate"`
	TxRate       float64      `json:"txRate"`
	Disks        []DiskMetric `json:"disks"`
	Networks     []NetMetric  `json:"networks"`
}

type PortInfo struct {
	Port        uint32 `json:"port"`
	Protocol    string `json:"protocol"`
	BindAddress string `json:"bindAddress"`
	ProcessName string `json:"processName"`
	PID         int32  `json:"pid"`
}

type Collector struct {
	intervalSec int
	devices     map[string]struct{}
	ifaces      map[string]struct{}
	mu          sync.Mutex
	prevNet     map[string][2]uint64
	prevNetAt   time.Time
	cpuModel    string
}

func New(intervalSec int, devices, ifaces []string) *Collector {
	devMap := make(map[string]struct{}, len(devices))
	for _, d := range devices {
		devMap[d] = struct{}{}
	}
	ifMap := make(map[string]struct{}, len(ifaces))
	for _, n := range ifaces {
		ifMap[n] = struct{}{}
	}
	model := ""
	if info, err := cpu.Info(); err == nil && len(info) > 0 {
		model = info[0].ModelName
	}
	return &Collector{
		intervalSec: intervalSec,
		devices:     devMap,
		ifaces:      ifMap,
		prevNet:     make(map[string][2]uint64),
		cpuModel:    model,
	}
}

func (c *Collector) CollectTelemetry(ctx context.Context) (*TelemetryFrame, error) {
	now := time.Now()
	hi, err := host.InfoWithContext(ctx)
	if err != nil {
		return nil, err
	}
	pct, err := cpu.PercentWithContext(ctx, 250*time.Millisecond, false)
	if err != nil || len(pct) == 0 {
		pct = []float64{0}
	}
	vm, err := mem.VirtualMemoryWithContext(ctx)
	if err != nil {
		return nil, err
	}

	frame := &TelemetryFrame{
		TS:           now.UnixMilli(),
		Hostname:     hi.Hostname,
		OS:           hi.OS,
		Version:      fmt.Sprintf("%s %s (%s)", hi.Platform, hi.PlatformVersion, hi.KernelVersion),
		IPAddresses:  localIPs(),
		BootTime:     hi.BootTime,
		Uptime:       hi.Uptime,
		IntervalSec:  c.intervalSec,
		CPUUsage:     pct[0],
		CPUCores:     runtime.NumCPU(),
		CPUModel:     c.cpuModel,
		MemTotal:     vm.Total,
		MemUsed:      vm.Used,
		MemFree:      vm.Free,
		MemUsageRate: vm.UsedPercent,
	}

	if avg, err := load.AvgWithContext(ctx); err == nil {
		frame.Load1, frame.Load5, frame.Load15 = avg.Load1, avg.Load5, avg.Load15
	}

	if parts, err := disk.PartitionsWithContext(ctx, false); err == nil {
		for _, p := range parts {
			if len(c.devices) > 0 {
				_, okD := c.devices[p.Device]
				_, okM := c.devices[p.Mountpoint]
				if !okD && !okM {
					continue
				}
			}
			if u, err := disk.UsageWithContext(ctx, p.Mountpoint); err == nil && u.Total > 0 {
				frame.Disks = append(frame.Disks, DiskMetric{
					Device: p.Device, Mount: p.Mountpoint, Total: u.Total,
					Used: u.Used, Free: u.Free, UsageRate: u.UsedPercent, FSType: p.Fstype,
				})
			}
		}
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	dt := now.Sub(c.prevNetAt).Seconds()
	if counters, err := psnet.IOCountersWithContext(ctx, true); err == nil {
		for _, io := range counters {
			if len(c.ifaces) > 0 {
				if _, ok := c.ifaces[io.Name]; !ok {
					continue
				}
			}
			var rxRate, txRate float64
			if prev, ok := c.prevNet[io.Name]; ok && dt > 0 {
				if io.BytesRecv >= prev[0] {
					rxRate = float64(io.BytesRecv-prev[0]) / dt
				}
				if io.BytesSent >= prev[1] {
					txRate = float64(io.BytesSent-prev[1]) / dt
				}
			}
			c.prevNet[io.Name] = [2]uint64{io.BytesRecv, io.BytesSent}
			if !strings.HasPrefix(strings.ToLower(io.Name), "lo") {
				frame.RxRate += rxRate
				frame.TxRate += txRate
			}
			frame.Networks = append(frame.Networks, NetMetric{
				Iface: io.Name, BytesSent: io.BytesSent, BytesRecv: io.BytesRecv,
				RxRate: rxRate, TxRate: txRate,
			})
		}
		c.prevNetAt = now
	}
	return frame, nil
}

func (c *Collector) CollectPorts() ([]PortInfo, error) {
	conns, err := psnet.Connections("inet")
	if err != nil {
		return nil, err
	}
	seen := make(map[string]struct{})
	var ports []PortInfo
	for _, conn := range conns {
		proto := ""
		if conn.Type == 1 && conn.Status == "LISTEN" {
			proto = "tcp"
		} else if conn.Type == 2 && conn.Laddr.Port > 0 {
			proto = "udp"
		}
		if proto == "" || conn.Laddr.Port == 0 {
			continue
		}
		key := fmt.Sprintf("%d/%s", conn.Laddr.Port, proto)
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		procName := ""
		if conn.Pid > 0 {
			if p, err := process.NewProcess(conn.Pid); err == nil {
				if name, err := p.Name(); err == nil {
					procName = name
				}
			}
		}
		bind := conn.Laddr.IP
		if bind == "" {
			bind = "0.0.0.0"
		}
		ports = append(ports, PortInfo{
			Port: conn.Laddr.Port, Protocol: proto, BindAddress: bind,
			ProcessName: procName, PID: conn.Pid,
		})
	}
	return ports, nil
}

func localIPs() []string {
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return nil
	}
	var out []string
	for _, a := range addrs {
		if ipNet, ok := a.(*net.IPNet); ok && !ipNet.IP.IsLoopback() {
			out = append(out, ipNet.IP.String())
		}
	}
	return out
}
