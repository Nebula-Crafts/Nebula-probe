package security

import (
	"testing"
	"time"
)

func TestInspectDetectsAttackVectors(t *testing.T) {
	a := NewAnalyzer(10*time.Second, 3)
	now := time.Now()

	sqli := `203.0.113.5 - - [30/Dec/2026:04:00:00 +0000] "GET /items?id=1%20UNION%20SELECT%201,2 HTTP/1.1" 403 128 "-" "curl/8.0"`
	ev := a.Inspect(sqli, now)
	if len(ev) != 1 || ev[0].AttackType != "sqli" || ev[0].Severity != "critical" {
		t.Fatalf("expected critical sqli, got %+v", ev)
	}

	scan := `198.51.100.9 - - [30/Dec/2026:04:00:01 +0000] "GET /.env HTTP/1.1" 404 90 "-" "Mozilla/5.0"`
	ev = a.Inspect(scan, now)
	if len(ev) != 1 || ev[0].AttackType != "sensitive_scan" {
		t.Fatalf("expected sensitive_scan, got %+v", ev)
	}

	normal := `192.0.2.77 - - [30/Dec/2026:04:00:02 +0000] "GET /api/ping HTTP/1.1" 200 12 "-" "Mozilla/5.0"`
	a.Inspect(normal, now)
	a.Inspect(normal, now.Add(time.Second))
	cc := a.Inspect(normal, now.Add(2*time.Second))
	if len(cc) != 1 || cc[0].AttackType != "cc_flood" {
		t.Fatalf("expected cc_flood on 3rd hit, got %+v", cc)
	}
}
