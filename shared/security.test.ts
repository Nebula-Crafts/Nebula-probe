import { describe, expect, it } from "vitest";
import { CCRateTracker, classifyPortRisk, isPublicBindAddress, matchWebAttackRules, parseAccessLogLine } from "./security";

describe("Web access log parser & attack rules", () => {
  it("parses Nginx combined and detects SQLi, XSS, path traversal, sensitive scan, and malicious bot", () => {
    const cases: Array<[string, string]> = [
      [`1.2.3.4 - - [30/Dec/2026:01:00:00 +0000] "GET /item?id=1%20UNION%20SELECT%201 HTTP/1.1" 403 12 "-" "Mozilla/5.0"`, "sqli"],
      [`1.2.3.5 - - [30/Dec/2026:01:00:00 +0000] "GET /q?x=<script>alert(1)</script> HTTP/1.1" 400 12 "-" "Mozilla/5.0"`, "xss"],
      [`1.2.3.6 - - [30/Dec/2026:01:00:00 +0000] "GET /files/../../etc/passwd HTTP/1.1" 403 12 "-" "curl/8.0"`, "path_traversal"],
      [`1.2.3.7 - - [30/Dec/2026:01:00:00 +0000] "GET /.env HTTP/1.1" 404 12 "-" "Mozilla/5.0"`, "sensitive_scan"],
      [`1.2.3.8 - - [30/Dec/2026:01:00:00 +0000] "GET / HTTP/1.1" 200 12 "-" "sqlmap/1.8"`, "malicious_bot"],
    ];

    for (const [line, expectedType] of cases) {
      const parsed = parseAccessLogLine(line, "site.example.com");
      expect(parsed).not.toBeNull();
      const match = matchWebAttackRules(parsed!);
      expect(match?.attackType).toBe(expectedType);
      expect(match?.sourceIp).toMatch(/^1\.2\.3\.\d$/);
    }
  });

  it("parses Caddy JSON log and does not flag normal traffic", () => {
    const caddy = JSON.stringify({
      status: 200,
      request: {
        client_ip: "203.0.113.10:54321",
        method: "GET",
        uri: "/api/v1/health",
        host: "app.example.com",
        headers: { "User-Agent": ["Mozilla/5.0"] },
      },
    });
    const parsed = parseAccessLogLine(caddy);
    expect(parsed?.sourceIp).toBe("203.0.113.10");
    expect(matchWebAttackRules(parsed!)).toBeNull();
  });

  it("detects CC flood via sliding window tracker", () => {
    const tracker = new CCRateTracker(10_000, 4);
    const req = parseAccessLogLine(`9.9.9.9 - - [30/Dec/2026:01:00:00 +0000] "GET /login HTTP/1.1" 429 10 "-" "Bot"`)!;
    const t0 = 1_700_000_000_000;
    expect(tracker.record(req, t0)).toBeNull();
    expect(tracker.record(req, t0 + 100)).toBeNull();
    expect(tracker.record(req, t0 + 200)).toBeNull();
    const hit = tracker.record(req, t0 + 300);
    expect(hit?.attackType).toBe("cc_flood");
    expect(hit?.hitCount).toBe(4);
  });

  it("classifies public bind addresses and high-risk ports accurately", () => {
    expect(isPublicBindAddress("0.0.0.0")).toBe(true);
    expect(isPublicBindAddress("::")).toBe(true);
    expect(isPublicBindAddress("127.0.0.1")).toBe(false);
    expect(isPublicBindAddress("::1")).toBe(false);

    expect(classifyPortRisk(6379, "public_open")).toEqual({ service: "Redis", risk: "critical" });
    expect(classifyPortRisk(6379, "local_only")).toEqual({ service: "Redis", risk: "low" });
  });
});
