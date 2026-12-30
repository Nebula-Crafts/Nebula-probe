package reporter

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/Nebula-Crafts/Nebula-probe/agent/pkg/collector"
	"github.com/Nebula-Crafts/Nebula-probe/agent/pkg/security"
	"github.com/gorilla/websocket"
)

type RegisterMeta struct {
	PublicIP string
	Country  string
	City     string
}

type Reporter struct {
	serverURL string
	token     string
	userAgent string
	client    *http.Client
	dialer    *websocket.Dialer
	queue     chan []byte
}

func New(serverURL, token, version, proxyURL string) *Reporter {
	transport := &http.Transport{}
	dialer := &websocket.Dialer{HandshakeTimeout: 10 * time.Second}
	if proxyURL != "" {
		if parsed, err := url.Parse(proxyURL); err == nil {
			transport.Proxy = http.ProxyURL(parsed)
			dialer.Proxy = http.ProxyURL(parsed)
		}
	}
	return &Reporter{
		serverURL: strings.TrimRight(serverURL, "/"),
		token:     token,
		userAgent: "nebula-agent/" + version,
		client:    &http.Client{Timeout: 10 * time.Second, Transport: transport},
		dialer:    dialer,
		queue:     make(chan []byte, 256),
	}
}

func (r *Reporter) Register(ctx context.Context, frame *collector.TelemetryFrame, meta RegisterMeta) (*security.PolicyConfig, error) {
	bodyMap := map[string]any{
		"token":       r.token,
		"name":        frame.Hostname,
		"hostname":    frame.Hostname,
		"os":          frame.OS,
		"version":     frame.Version,
		"ipAddresses": frame.IPAddresses,
		"intervalSec": frame.IntervalSec,
	}
	if meta.PublicIP != "" {
		bodyMap["publicIp"] = meta.PublicIP
	}
	if meta.Country != "" || meta.City != "" {
		bodyMap["geo"] = map[string]any{
			"country": strings.ToUpper(strings.TrimSpace(meta.Country)),
			"city":    strings.TrimSpace(meta.City),
		}
	}
	payload, err := json.Marshal(bodyMap)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, r.serverURL+"/api/agent/register", bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", r.userAgent)

	resp, err := r.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 65536))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("register HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	var parsed struct {
		SecurityPolicy *security.PolicyConfig `json:"securityPolicy"`
	}
	_ = json.Unmarshal(body, &parsed)
	return parsed.SecurityPolicy, nil
}

func (r *Reporter) FetchPolicy(ctx context.Context) (*security.PolicyConfig, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, r.serverURL+"/api/agent/policy", nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("X-Agent-Token", r.token)
	req.Header.Set("User-Agent", r.userAgent)
	resp, err := r.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("policy HTTP %d", resp.StatusCode)
	}
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 65536))
	var parsed struct {
		SecurityPolicy *security.PolicyConfig `json:"securityPolicy"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil, err
	}
	return parsed.SecurityPolicy, nil
}

func (r *Reporter) Enqueue(packet map[string]any) {
	raw, err := json.Marshal(packet)
	if err != nil {
		return
	}
	select {
	case r.queue <- raw:
	default:
		<-r.queue
		r.queue <- raw
	}
}

func (r *Reporter) RunStreamLoop(ctx context.Context) {
	backoff := time.Second
	for {
		if ctx.Err() != nil {
			return
		}
		if err := r.streamOnce(ctx); err != nil {
			log.Printf("websocket stream disconnected (%v), falling back / reconnecting in %s", err, backoff)
			r.drainViaHTTP(ctx)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(backoff):
			if backoff < 15*time.Second {
				backoff *= 2
			}
		}
	}
}

func (r *Reporter) streamOnce(ctx context.Context) error {
	wsURL := strings.Replace(r.serverURL, "https://", "wss://", 1)
	wsURL = strings.Replace(wsURL, "http://", "ws://", 1) + "/api/agent/ws"
	headers := http.Header{
		"X-Agent-Token": []string{r.token},
		"User-Agent":    []string{r.userAgent},
	}
	conn, _, err := r.dialer.DialContext(ctx, wsURL, headers)
	if err != nil {
		return err
	}
	defer conn.Close()

	for {
		select {
		case <-ctx.Done():
			return nil
		case msg := <-r.queue:
			_ = conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
			if err := conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return err
			}
		}
	}
}

func (r *Reporter) drainViaHTTP(ctx context.Context) {
	for i := 0; i < 8; i++ {
		select {
		case msg := <-r.queue:
			req, err := http.NewRequestWithContext(ctx, http.MethodPost, r.serverURL+"/api/agent/ingest", bytes.NewReader(msg))
			if err != nil {
				return
			}
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-Agent-Token", r.token)
			req.Header.Set("User-Agent", r.userAgent)
			resp, err := r.client.Do(req)
			if err != nil {
				return
			}
			_ = resp.Body.Close()
		default:
			return
		}
	}
}
