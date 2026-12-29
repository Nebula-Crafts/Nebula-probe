package security

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Event struct {
	SourceIP   string `json:"sourceIp"`
	AttackType string `json:"attackType"`
	Severity   string `json:"severity"`
	TargetHost string `json:"targetHost"`
	Path       string `json:"path"`
	Method     string `json:"method"`
	StatusCode int    `json:"statusCode"`
	UserAgent  string `json:"userAgent"`
	RuleName   string `json:"ruleName"`
	HitCount   int    `json:"hitCount"`
	Sample     string `json:"sample"`
	OccurredAt string `json:"occurredAt"`
}

type rule struct {
	id         string
	attackType string
	severity   string
	target     string
	pattern    *regexp.Regexp
}

var rules = []rule{
	{
		id: "sqli-union-or-sleep", attackType: "sqli", severity: "critical", target: "path",
		pattern: regexp.MustCompile(`(?i)(\bunion\b[\s+%20]+(all[\s+%20]+)?\bselect\b|(%27|'|\b)\s*or\s+['"]?\d+['"]?\s*=\s*['"]?\d+|\bsleep\s*\(\s*\d+|\bbenchmark\s*\(|information_schema)`),
	},
	{
		id: "xss-script-event", attackType: "xss", severity: "high", target: "path",
		pattern: regexp.MustCompile(`(?i)(<script\b|%3cscript\b|javascript:|on(error|load|mouseover|focus)\s*=|document\.cookie)`),
	},
	{
		id: "path-traversal-etc", attackType: "path_traversal", severity: "high", target: "path",
		pattern: regexp.MustCompile(`(?i)(\.\.(/|\\|%2f|%5c)|%2e%2e(/|%2f)|/etc/(passwd|shadow)|/proc/self/environ|win\.ini)`),
	},
	{
		id: "sensitive-config-scan", attackType: "sensitive_scan", severity: "medium", target: "path",
		pattern: regexp.MustCompile(`(?i)(^|/)(\.env(\.|$)|\.git/|wp-login\.php|xmlrpc\.php|phpmyadmin|adminer\.php|actuator/(env|heapdump)|config\.php\.bak|backup\.sql)`),
	},
	{
		id: "malicious-scanner-ua", attackType: "malicious_bot", severity: "medium", target: "ua",
		pattern: regexp.MustCompile(`(?i)\b(sqlmap|nikto|nuclei|masscan|nmap|zgrab|dirsearch|gobuster|wpscan|acunetix|nessus|hydra)\b`),
	},
}

var combinedRe = regexp.MustCompile(`^(\S+)\s+\S+\s+\S+\s+\[[^\]]+\]\s+"([A-Z]+)\s+(\S+)\s+HTTP/[\d.]+"\s+(\d{3})\s+\S+(?:\s+"[^"]*"\s+"([^"]*)")?`)

var defaultLogCandidates = []string{
	"/var/log/nginx/access.log",
	"/var/log/caddy/access.log",
	"/var/log/apache2/access.log",
	"/var/log/httpd/access_log",
}

func ResolveLogPaths(configured []string) []string {
	if len(configured) > 0 {
		return configured
	}
	var found []string
	for _, p := range defaultLogCandidates {
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			found = append(found, p)
		}
	}
	return found
}

type parsedLine struct {
	ip, method, path, ua, host string
	status                     int
}

func parseLine(line string) *parsedLine {
	line = strings.TrimSpace(line)
	if line == "" {
		return nil
	}
	if strings.HasPrefix(line, "{") {
		var raw struct {
			Status  int `json:"status"`
			Request struct {
				RemoteIP string              `json:"remote_ip"`
				ClientIP string              `json:"client_ip"`
				Method   string              `json:"method"`
				URI      string              `json:"uri"`
				Host     string              `json:"host"`
				Headers  map[string][]string `json:"headers"`
			} `json:"request"`
		}
		if err := json.Unmarshal([]byte(line), &raw); err == nil {
			ip := raw.Request.ClientIP
			if ip == "" {
				ip = raw.Request.RemoteIP
			}
			if ip != "" && raw.Request.URI != "" {
				ua := ""
				if vals := raw.Request.Headers["User-Agent"]; len(vals) > 0 {
					ua = vals[0]
				}
				return &parsedLine{
					ip: strings.Split(ip, ":")[0], method: raw.Request.Method,
					path: raw.Request.URI, status: raw.Status, ua: ua, host: raw.Request.Host,
				}
			}
		}
		return nil
	}

	m := combinedRe.FindStringSubmatch(line)
	if len(m) < 5 {
		return nil
	}
	status, _ := strconv.Atoi(m[4])
	ua := ""
	if len(m) > 5 {
		ua = m[5]
	}
	return &parsedLine{ip: m[1], method: m[2], path: m[3], status: status, ua: ua}
}

type Analyzer struct {
	mu        sync.Mutex
	window    time.Duration
	threshold int
	hits      map[string][]time.Time
}

func NewAnalyzer(window time.Duration, threshold int) *Analyzer {
	return &Analyzer{window: window, threshold: threshold, hits: make(map[string][]time.Time)}
}

func (a *Analyzer) Inspect(line string, now time.Time) []Event {
	p := parseLine(line)
	if p == nil {
		return nil
	}
	decoded, err := url.QueryUnescape(p.path)
	if err != nil {
		decoded = p.path
	}
	var out []Event
	for _, r := range rules {
		haystack := p.ua
		if r.target == "path" {
			haystack = p.path + " " + decoded
		}
		if r.pattern.MatchString(haystack) {
			out = append(out, Event{
				SourceIP: p.ip, AttackType: r.attackType, Severity: r.severity,
				TargetHost: p.host, Path: p.path, Method: p.method, StatusCode: p.status,
				UserAgent: p.ua, RuleName: r.id, HitCount: 1,
				Sample: p.method + " " + p.path, OccurredAt: now.UTC().Format(time.RFC3339),
			})
			break
		}
	}

	a.mu.Lock()
	cutoff := now.Add(-a.window)
	prev := a.hits[p.ip]
	recent := prev[:0]
	for _, ts := range prev {
		if ts.After(cutoff) {
			recent = append(recent, ts)
		}
	}
	recent = append(recent, now)
	a.hits[p.ip] = recent
	count := len(recent)
	a.mu.Unlock()

	if count == a.threshold || (count > a.threshold && count%a.threshold == 0) {
		sev := "high"
		if count >= a.threshold*3 {
			sev = "critical"
		}
		out = append(out, Event{
			SourceIP: p.ip, AttackType: "cc_flood", Severity: sev,
			TargetHost: p.host, Path: p.path, Method: p.method, StatusCode: p.status,
			UserAgent: p.ua, RuleName: "cc-rate-threshold", HitCount: count,
			Sample: p.method + " " + p.path, OccurredAt: now.UTC().Format(time.RFC3339),
		})
	}
	return out
}

type Watcher struct {
	paths    []string
	analyzer *Analyzer
	onBatch  func([]Event)
}

func NewWatcher(paths []string, onBatch func([]Event)) *Watcher {
	return &Watcher{paths: paths, analyzer: NewAnalyzer(10*time.Second, 60), onBatch: onBatch}
}

func (w *Watcher) Run(ctx context.Context) {
	var wg sync.WaitGroup
	for _, p := range w.paths {
		wg.Add(1)
		go func(filePath string) {
			defer wg.Done()
			w.tailFile(ctx, filePath)
		}(p)
	}
	wg.Wait()
}

func (w *Watcher) tailFile(ctx context.Context, filePath string) {
	var offset int64
	if st, err := os.Stat(filePath); err == nil {
		offset = st.Size()
	}
	ticker := time.NewTicker(1 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			st, err := os.Stat(filePath)
			if err != nil {
				continue
			}
			if st.Size() < offset {
				offset = 0
			}
			if st.Size() == offset {
				continue
			}
			f, err := os.Open(filePath)
			if err != nil {
				continue
			}
			_, _ = f.Seek(offset, io.SeekStart)
			scanner := bufio.NewScanner(f)
			var batch []Event
			for scanner.Scan() {
				batch = append(batch, w.analyzer.Inspect(scanner.Text(), time.Now())...)
			}
			offset, _ = f.Seek(0, io.SeekCurrent)
			_ = f.Close()
			if len(batch) > 0 {
				w.onBatch(batch)
			}
		}
	}
}
