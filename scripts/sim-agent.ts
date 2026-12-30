import os from "node:os";
import { CCRateTracker, matchWebAttackRules, parseAccessLogLine } from "../shared/security";

const SERVER = (process.env.NEBULA_SERVER || "http://127.0.0.1:3000").replace(/\/$/, "");
const TOKEN = process.env.NEBULA_TOKEN || "";
const NODE_NAME = process.env.NEBULA_NODE_NAME || `${os.hostname()}-edge`;

function inferSimGeo(name: string) {
  const lower = name.toLowerCase();
  if (lower.includes("tokyo") || lower.includes("jp")) {
    return { publicIp: "203.0.113.10", geo: { country: "JP", region: "Tokyo", city: "Tokyo", lat: 35.6762, lon: 139.6503 } };
  }
  if (lower.includes("shanghai") || lower.includes("cn")) {
    return { publicIp: "198.51.100.28", geo: { country: "CN", region: "Shanghai", city: "Shanghai", lat: 31.2304, lon: 121.4737 } };
  }
  if (lower.includes("singapore") || lower.includes("sg")) {
    return { publicIp: "198.51.100.65", geo: { country: "SG", region: "Singapore", city: "Singapore", lat: 1.3521, lon: 103.8198 } };
  }
  return { publicIp: "192.0.2.42", geo: { country: "US", region: "California", city: "San Jose", lat: 37.3382, lon: -121.8863 } };
}

const simLocation = inferSimGeo(NODE_NAME);
const PUBLIC_IP = process.env.NEBULA_PUBLIC_IP || simLocation.publicIp;
const GEO = process.env.NEBULA_GEO_COUNTRY
  ? {
      country: process.env.NEBULA_GEO_COUNTRY.toUpperCase(),
      region: process.env.NEBULA_GEO_CITY || "",
      city: process.env.NEBULA_GEO_CITY || "",
    }
  : simLocation.geo;

if (!TOKEN) {
  console.error("NEBULA_TOKEN is required");
  process.exit(1);
}

const SAMPLE_LOG_LINES = [
  `203.0.113.42 - - [30/Dec/2026:04:40:01 +0000] "GET /api/products?id=1%20UNION%20SELECT%20username,password%20FROM%20users HTTP/1.1" 403 128 "-" "Mozilla/5.0"`,
  `198.51.100.88 - - [30/Dec/2026:04:40:02 +0000] "GET /search?q=<script>alert(document.cookie)</script> HTTP/1.1" 400 92 "-" "Mozilla/5.0"`,
  `192.0.2.15 - - [30/Dec/2026:04:40:03 +0000] "GET /static/../../../../etc/passwd HTTP/1.1" 403 64 "-" "curl/8.5"`,
  `45.33.32.156 - - [30/Dec/2026:04:40:04 +0000] "GET /.env HTTP/1.1" 404 112 "-" "Mozilla/5.0"`,
  `185.220.101.9 - - [30/Dec/2026:04:40:05 +0000] "GET /wp-login.php HTTP/1.1" 404 140 "-" "sqlmap/1.8"`,
  `185.220.101.9 - - [30/Dec/2026:04:40:06 +0000] "GET /api/v1/auth HTTP/1.1" 429 64 "-" "nuclei/3.2"`,
];

async function main() {
  const regRes = await fetch(`${SERVER}/api/agent/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: TOKEN,
      name: NODE_NAME,
      hostname: os.hostname(),
      os: os.platform(),
      version: `${os.type()} ${os.release()}`,
      ipAddresses: [PUBLIC_IP, "127.0.0.1"],
      publicIp: PUBLIC_IP,
      geo: GEO,
      intervalSec: 1,
    }),
  });
  if (!regRes.ok) {
    throw new Error(`Register failed: ${regRes.status} ${await regRes.text()}`);
  }
  const regJson = await regRes.json();
  console.log("Registered simulated nebula-agent:", regJson);

  const wsUrl = `${SERVER.replace(/^http/, "ws")}/api/agent/ws?token=${encodeURIComponent(TOKEN)}`;
  const ws = new WebSocket(wsUrl);

  ws.addEventListener("open", () => {
    console.log("WebSocket 1s telemetry stream connected:", wsUrl);

    const serverPort = Number(new URL(SERVER).port || 3000);
    ws.send(
      JSON.stringify({
        kind: "ports",
        ports: [
          { port: serverPort, protocol: "tcp", bindAddress: "0.0.0.0", processName: "node", pid: process.pid },
          { port: 22, protocol: "tcp", bindAddress: "0.0.0.0", processName: "sshd", pid: 812 },
          { port: 6379, protocol: "tcp", bindAddress: "0.0.0.0", processName: "redis-server", pid: 1420 },
          { port: 5432, protocol: "tcp", bindAddress: "127.0.0.1", processName: "postgres", pid: 1930 },
          { port: 443, protocol: "tcp", bindAddress: "0.0.0.0", processName: "nginx", pid: 1102 },
        ],
      })
    );

    const tracker = new CCRateTracker(10_000, 5);
    const events = [];
    for (const line of SAMPLE_LOG_LINES) {
      const parsed = parseAccessLogLine(line, "prod.nebula.local");
      if (!parsed) continue;
      const ruleHit = matchWebAttackRules(parsed);
      if (ruleHit) events.push(ruleHit);
    }
    const ccLine = `198.51.100.200 - - [30/Dec/2026:04:40:07 +0000] "GET /api/checkout HTTP/1.1" 429 48 "-" "Go-http-client/2.0"`;
    const ccParsed = parseAccessLogLine(ccLine, "prod.nebula.local")!;
    for (let i = 0; i < 5; i++) {
      const hit = tracker.record(ccParsed, Date.now() + i * 100);
      if (hit) events.push(hit);
    }
    if (events.length > 0) {
      ws.send(JSON.stringify({ kind: "security", events }));
    }

    let rxTotal = 148_500_000_000;
    let txTotal = 92_300_000_000;
    let tick = 0;
    const sendFrame = () => {
      if (ws.readyState !== WebSocket.OPEN) return;
      tick++;
      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      const usedMem = totalMem - freeMem;
      const rxRate = 180_000 + Math.round(Math.sin(tick / 3) * 90_000 + Math.random() * 40_000);
      const txRate = 95_000 + Math.round(Math.cos(tick / 4) * 45_000 + Math.random() * 25_000);
      rxTotal += rxRate;
      txTotal += txRate;
      const cpuBase = 18 + Math.sin(tick / 4) * 11 + Math.random() * 6;
      const load = os.loadavg();

      ws.send(
        JSON.stringify({
          kind: "telemetry",
          frame: {
            ts: Date.now(),
            hostname: os.hostname(),
            os: os.platform(),
            version: `${os.type()} ${os.release()}`,
            ipAddresses: ["127.0.0.1"],
            bootTime: Math.floor(Date.now() / 1000 - os.uptime()),
            uptime: Math.floor(os.uptime()),
            intervalSec: 1,
            cpuUsage: Number(Math.max(1, Math.min(99, cpuBase)).toFixed(2)),
            cpuCores: os.cpus().length,
            cpuModel: os.cpus()[0]?.model ?? "Virtual CPU",
            memTotal: totalMem,
            memUsed: usedMem,
            memFree: freeMem,
            memUsageRate: Number(((usedMem / totalMem) * 100).toFixed(2)),
            load1: Number((load[0] || cpuBase / 25).toFixed(2)),
            load5: Number((load[1] || cpuBase / 28).toFixed(2)),
            load15: Number((load[2] || cpuBase / 30).toFixed(2)),
            rxRate,
            txRate,
            disks: [{ device: "/dev/nvme0n1p1", mount: "/", total: 500_000_000_000, used: 185_000_000_000, free: 315_000_000_000, usageRate: 37, fsType: "ext4" }],
            networks: [{ iface: "eth0", bytesSent: txTotal, bytesRecv: rxTotal, rxRate, txRate }],
          },
        })
      );
    };

    sendFrame();
    setInterval(sendFrame, 1000);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
