import React, { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw, ShieldAlert } from "lucide-react";
import { geoDistance } from "d3-geo";
import type { AttackSeverity, AttackType } from "@shared/contracts";
import { ATTACK_COLORS } from "@shared/security";
import { useApp } from "@/providers/appContext";
import {
  centerCameraOnPins,
  createGlobeProjector,
  drawShadedGlobe,
} from "@/lib/globeRenderer";

export interface AttackArcEvent {
  id: number;
  agentId: number;
  agentName: string;
  sourceIp: string;
  attackType: AttackType;
  severity: AttackSeverity;
  path: string;
  method: string;
  hitCount: number;
  occurredAt: string;
}

export interface HostNodePoint {
  id: number;
  name: string;
  lat: number;
  lon: number;
  online: boolean;
}

const GEO_ORIGINS: ReadonlyArray<{ city: string; lat: number; lon: number }> = Object.freeze([
  { city: "Frankfurt", lat: 50.11, lon: 8.68 },
  { city: "Virginia", lat: 38.9, lon: -77.04 },
  { city: "Amsterdam", lat: 52.37, lon: 4.9 },
  { city: "Moscow", lat: 55.75, lon: 37.62 },
  { city: "San Jose", lat: 37.33, lon: -121.89 },
  { city: "London", lat: 51.5, lon: -0.12 },
  { city: "Singapore", lat: 1.35, lon: 103.82 },
  { city: "Sao Paulo", lat: -23.55, lon: -46.63 },
  { city: "Sydney", lat: -33.86, lon: 151.21 },
  { city: "Mumbai", lat: 19.07, lon: 72.88 },
  { city: "Seoul", lat: 37.56, lon: 126.97 },
  { city: "Toronto", lat: 43.65, lon: -79.38 },
]);

function hashIp(ip: string): number {
  let h = 2166136261;
  for (let i = 0; i < ip.length; i++) {
    h ^= ip.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function ipToGeo(ip: string): { city: string; lat: number; lon: number } {
  const h = hashIp(ip);
  const base = GEO_ORIGINS[h % GEO_ORIGINS.length];
  const jitterLat = ((h >> 8) % 9 - 4) * 0.8;
  const jitterLon = ((h >> 12) % 9 - 4) * 0.8;
  return {
    city: base.city,
    lat: Math.max(-65, Math.min(72, base.lat + jitterLat)),
    lon: base.lon + jitterLon,
  };
}

interface BuiltArc {
  id: number;
  sourceIp: string;
  city: string;
  targetName: string;
  attackType: AttackType;
  color: string;
  severity: AttackSeverity;
  hitCount: number;
  from: [number, number];
  to: [number, number];
  altitude: number;
  speed: number;
  phase: number;
}

export function AttackGlobe3D({
  events,
  hosts,
  activeType,
  onSelectType,
  typeLabel,
}: {
  events: AttackArcEvent[];
  hosts: HostNodePoint[];
  activeType: string;
  onSelectType: (type: string) => void;
  typeLabel: (type: AttackType) => string;
}) {
  const { t } = useApp();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const rotRef = useRef({ yawDeg: -102, pitchDeg: 32, dragging: false, lastX: 0, lastY: 0, userMoved: false });

  const targetNodes = useMemo(() => {
    if (hosts.length > 0) {
      return hosts.map((h, i) => ({
        ...h,
        lat: h.lat ?? 31.23 + i * 4,
        lon: h.lon ?? 121.47 + i * 12,
      }));
    }
    return [{ id: 0, name: "nebula-edge-01", lat: 31.23, lon: 121.47, online: true }];
  }, [hosts]);

  useEffect(() => {
    if (targetNodes.length > 0 && !rotRef.current.userMoved) {
      const cam = centerCameraOnPins(targetNodes);
      rotRef.current.yawDeg = cam.yawDeg + 22;
      rotRef.current.pitchDeg = cam.pitchDeg;
    }
  }, [targetNodes]);

  const arcs = useMemo<BuiltArc[]>(() => {
    const hostById = new Map(targetNodes.map((h) => [h.id, h]));
    const dedup = new Map<string, AttackArcEvent>();
    for (const ev of events) {
      const key = `${ev.sourceIp}|${ev.agentId}|${ev.attackType}`;
      const existing = dedup.get(key);
      if (!existing || ev.hitCount > existing.hitCount) {
        dedup.set(key, ev);
      }
    }
    return [...dedup.values()].slice(0, 28).map((ev, idx) => {
      const origin = ipToGeo(ev.sourceIp);
      const target = hostById.get(ev.agentId) ?? targetNodes[idx % targetNodes.length];
      const from: [number, number] = [origin.lon, origin.lat];
      const to: [number, number] = [target.lon, target.lat];
      const dist = geoDistance(from, to);
      return {
        id: ev.id,
        sourceIp: ev.sourceIp,
        city: origin.city,
        targetName: target.name,
        attackType: ev.attackType,
        color: ATTACK_COLORS[ev.attackType],
        severity: ev.severity,
        hitCount: ev.hitCount,
        from,
        to,
        altitude: Math.max(0.18, Math.min(0.45, dist * 0.24)),
        speed: 0.22 + (idx % 5) * 0.045,
        phase: (idx * 0.19) % 1,
      };
    });
  }, [events, targetNodes]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const stars = Array.from({ length: 70 }, (_, i) => ({
      x: ((i * 73) % 100) / 100,
      y: ((i * 41) % 100) / 100,
      r: 0.6 + (i % 3) * 0.45,
      a: 0.18 + (i % 4) * 0.12,
    }));

    const syncSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = container.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(360, Math.floor(rect.height));
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w, h };
    };

    let raf = 0;
    let lastTime = performance.now();
    let clock = 0;

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      clock += dt;

      if (autoRotate && !rotRef.current.dragging) {
        rotRef.current.yawDeg += dt * 5.2;
      }

      const { w, h } = syncSize();
      const cx = w * 0.5;
      const cy = h * 0.52;
      const radius = Math.min(w * 0.36, h * 0.39);
      const { yawDeg, pitchDeg } = rotRef.current;

      // Deep Cyber Command Backdrop
      const bg = ctx.createRadialGradient(cx, cy, radius * 0.2, cx, cy, Math.max(w, h) * 0.78);
      bg.addColorStop(0, "#0b151e");
      bg.addColorStop(0.55, "#060b12");
      bg.addColorStop(1, "#03050a");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle tactical grid
      ctx.strokeStyle = "rgba(56, 189, 248, 0.035)";
      ctx.lineWidth = 1;
      for (let gx = 40; gx < w; gx += 48) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 40; gy < h; gy += 48) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // Starfield
      for (const st of stars) {
        ctx.fillStyle = `rgba(186, 230, 253, ${st.a})`;
        ctx.beginPath();
        ctx.arc(st.x * w, st.y * h, st.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Outer dashed radar orbit ring
      ctx.strokeStyle = "rgba(56, 189, 248, 0.14)";
      ctx.setLineDash([4, 8]);
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.13, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Smooth Vector Shaded Relief Continents + Solid International Borders
      drawShadedGlobe(ctx, {
        cx,
        cy,
        radius,
        yawDeg,
        pitchDeg,
        theme: "cyber",
        showRegionLabels: true,
      });

      const projector = createGlobeProjector(cx, cy, radius, yawDeg, pitchDeg);

      // 2D Screen-space label collision avoidance registry
      const placedBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      const overlaps = (x1: number, y1: number, x2: number, y2: number) =>
        placedBoxes.some((b) => !(x2 < b.x1 || x1 > b.x2 || y2 < b.y1 || y1 > b.y2));

      const targetProjected = targetNodes.map((host) => ({
        host,
        pt: projector.project(host.lon, host.lat, 1.018),
      }));
      for (const item of targetProjected) {
        if (item.pt.z > -0.15) {
          placedBoxes.push({ x1: item.pt.x - 10, y1: item.pt.y - 16, x2: item.pt.x + 175, y2: item.pt.y + 16 });
        }
      }

      // 3D Attack Flight Arcs + Gradient Neon Trails + Animated Arrowheads
      for (const arc of arcs) {
        const projected = projector.interpolateArc(arc.from, arc.to, 40, arc.altitude);

        ctx.beginPath();
        projected.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        const avgZ = projected.reduce((acc, p) => acc + p.z, 0) / projected.length;
        ctx.strokeStyle = arc.color;
        ctx.globalAlpha = avgZ > -0.1 ? 0.28 : 0.08;
        ctx.lineWidth = arc.severity === "critical" ? 1.8 : 1.2;
        ctx.stroke();

        const headT = (clock * arc.speed + arc.phase) % 1;
        const headIdx = Math.min(projected.length - 1, Math.max(2, Math.floor(headT * (projected.length - 1))));
        const tailIdx = Math.max(0, headIdx - 12);
        const tailPt = projected[tailIdx];
        const tip = projected[headIdx];

        const beamGrad = ctx.createLinearGradient(tailPt.x, tailPt.y, tip.x, tip.y);
        beamGrad.addColorStop(0, "rgba(255,255,255,0)");
        beamGrad.addColorStop(0.65, arc.color);
        beamGrad.addColorStop(1, "#ffffff");

        ctx.globalAlpha = avgZ > -0.2 ? 0.96 : 0.24;
        ctx.beginPath();
        for (let i = tailIdx; i <= headIdx; i++) {
          const pt = projected[i];
          if (i === tailIdx) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.strokeStyle = beamGrad;
        ctx.lineWidth = arc.severity === "critical" ? 3 : 2.3;
        ctx.shadowColor = arc.color;
        ctx.shadowBlur = 14;
        ctx.stroke();

        const prev = projected[headIdx - 1];
        const angle = Math.atan2(tip.y - prev.y, tip.x - prev.x);
        const arrowLen = arc.severity === "critical" ? 11 : 9;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(tip.x + Math.cos(angle) * 3, tip.y + Math.sin(angle) * 3);
        ctx.lineTo(tip.x - Math.cos(angle - 0.5) * arrowLen, tip.y - Math.sin(angle - 0.5) * arrowLen);
        ctx.lineTo(tip.x - Math.cos(angle) * (arrowLen * 0.55), tip.y - Math.sin(angle) * (arrowLen * 0.55));
        ctx.lineTo(tip.x - Math.cos(angle + 0.5) * arrowLen, tip.y - Math.sin(angle + 0.5) * arrowLen);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = arc.color;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Attacker origin pulse dot + collision-free IP pill
        const originPt = projected[0];
        if (originPt.visible) {
          const pulse = (clock * 1.8 + arc.phase * 3) % 1;
          ctx.globalAlpha = (1 - pulse) * 0.7;
          ctx.strokeStyle = arc.color;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(originPt.x, originPt.y, 3 + pulse * 10, 0, Math.PI * 2);
          ctx.stroke();

          ctx.globalAlpha = 0.95;
          ctx.fillStyle = arc.color;
          ctx.beginPath();
          ctx.arc(originPt.x, originPt.y, 3.2, 0, Math.PI * 2);
          ctx.fill();

          if (originPt.z > 0.2) {
            ctx.font = "600 10px ui-monospace, SFMono-Regular, monospace";
            const lw = ctx.measureText(arc.sourceIp).width + 10;
            const rawLx = originPt.x + 8 + lw > w - 8 ? originPt.x - 8 - lw : originPt.x + 8;
            const lx = Math.max(8, Math.min(w - lw - 8, rawLx));
            const ly = Math.max(8, Math.min(h - 24, originPt.y - 11));
            if (!overlaps(lx, ly, lx + lw, ly + 17)) {
              placedBoxes.push({ x1: lx - 2, y1: ly - 2, x2: lx + lw + 2, y2: ly + 19 });
              ctx.fillStyle = "rgba(3, 7, 18, 0.82)";
              ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
              ctx.lineWidth = 0.8;
              ctx.beginPath();
              ctx.roundRect(lx, ly, lw, 16, 4);
              ctx.fill();
              ctx.stroke();
              ctx.fillStyle = "rgba(241, 245, 249, 0.94)";
              ctx.fillText(arc.sourceIp, lx + 5, ly + 11);
            }
          }
        }

        if (headT > 0.86) {
          const impactPt = projected[projected.length - 1];
          const burst = (headT - 0.86) / 0.14;
          ctx.globalAlpha = (1 - burst) * 0.85;
          ctx.strokeStyle = arc.color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(impactPt.x, impactPt.y, 6 + burst * 22, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Defended Host Nodes (Target Beacons)
      for (const { host, pt } of targetProjected) {
        if (pt.visible) {
          const pulse = (clock * 1.4) % 1;
          ctx.strokeStyle = `rgba(16, 185, 129, ${(1 - pulse) * 0.7})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 6 + pulse * 18, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = "#10b981";
          ctx.shadowColor = "#10b981";
          ctx.shadowBlur = 14;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.shadowBlur = 0;

          ctx.fillStyle = "#ecfeff";
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2, 0, Math.PI * 2);
          ctx.fill();

          const label = `${t("sec.targetPrefix")} · ${host.name}`;
          ctx.font = "600 11px ui-monospace, SFMono-Regular, monospace";
          const tw = ctx.measureText(label).width;
          const bw = tw + 14;
          const preferredX = pt.x + 10 + bw > w - 10 ? pt.x - 10 - bw : pt.x + 10;
          const bx = Math.max(8, Math.min(w - bw - 8, preferredX));
          const by = Math.max(8, Math.min(h - 30, pt.y - 12));
          ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
          ctx.strokeStyle = "rgba(16, 185, 129, 0.65)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, 22, 6);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = "#6ee7b7";
          ctx.fillText(label, bx + 7, by + 15);
        }
      }

      raf = requestAnimationFrame(drawFrame);
    };

    raf = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(raf);
  }, [arcs, targetNodes, autoRotate, t]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    rotRef.current.dragging = true;
    rotRef.current.userMoved = true;
    rotRef.current.lastX = e.clientX;
    rotRef.current.lastY = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!rotRef.current.dragging) return;
    const dx = e.clientX - rotRef.current.lastX;
    const dy = e.clientY - rotRef.current.lastY;
    rotRef.current.lastX = e.clientX;
    rotRef.current.lastY = e.clientY;
    rotRef.current.yawDeg += dx * 0.35;
    rotRef.current.pitchDeg = Math.max(-65, Math.min(65, rotRef.current.pitchDeg + dy * 0.35));
  };

  const onPointerUp = () => {
    rotRef.current.dragging = false;
  };

  const attackLegendTypes: AttackType[] = [
    "cc_flood",
    "sqli",
    "xss",
    "path_traversal",
    "sensitive_scan",
    "malicious_bot",
  ];

  const latest = events[0];

  return (
    <div
      ref={containerRef}
      className="relative h-[460px] w-full overflow-hidden rounded-2xl border border-sky-500/25 bg-[#03050a] shadow-xl shadow-sky-950/30 lg:h-[calc(100vh-11.5rem)] lg:min-h-[560px]"
    >
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="block h-full w-full touch-none cursor-grab active:cursor-grabbing"
      />

      {/* Tactical Corner HUD Brackets */}
      <span className="pointer-events-none absolute top-2.5 left-2.5 h-3 w-3 border-t-2 border-l-2 border-sky-400/45" />
      <span className="pointer-events-none absolute top-2.5 right-2.5 h-3 w-3 border-t-2 border-r-2 border-sky-400/45" />
      <span className="pointer-events-none absolute bottom-2.5 left-2.5 h-3 w-3 border-b-2 border-l-2 border-sky-400/45" />
      <span className="pointer-events-none absolute right-2.5 bottom-2.5 h-3 w-3 border-r-2 border-b-2 border-sky-400/45" />

      {/* Top-Left Cyber SOC HUD */}
      <div className="pointer-events-none absolute top-4 left-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-2 rounded-full border border-rose-500/40 bg-slate-950/80 px-3 py-1 text-xs font-semibold text-rose-300 backdrop-blur">
          <span className="h-2 w-2 animate-ping rounded-full bg-rose-500" />
          {t("sec.mapBadge")}
        </div>
        <div className="tabular-nums inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-slate-950/75 px-3 py-1 font-mono text-xs text-sky-300 backdrop-blur">
          {arcs.length} {t("sec.activeVectors")} · {targetNodes.length} {t("sec.hostsUnit")}
        </div>
      </div>

      {/* Top-Right Controls */}
      <div className="absolute top-4 right-4 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setAutoRotate((v) => !v)}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-700/80 bg-slate-950/80 px-2.5 py-1.5 text-xs font-medium text-slate-200 backdrop-blur hover:border-sky-500/60"
          title={autoRotate ? t("sec.paused") : t("sec.autoRotate")}
        >
          {autoRotate ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">{autoRotate ? t("sec.autoRotate") : t("sec.paused")}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            const cam = centerCameraOnPins(targetNodes);
            rotRef.current.yawDeg = cam.yawDeg + 22;
            rotRef.current.pitchDeg = cam.pitchDeg;
          }}
          className="rounded-xl border border-slate-700/80 bg-slate-950/80 p-1.5 text-slate-200 backdrop-blur hover:border-sky-500/60"
          title={t("sec.resetCam")}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Bottom-Left Interactive Legend */}
      <div className="absolute bottom-4 left-4 flex max-w-[70%] flex-wrap gap-1.5">
        {attackLegendTypes.map((type) => {
          const selected = activeType === type;
          return (
            <button
              key={type}
              type="button"
              onClick={() => onSelectType(selected ? "" : type)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium backdrop-blur transition ${
                selected
                  ? "border-white/70 bg-slate-800/95 text-white"
                  : "border-slate-700/70 bg-slate-950/75 text-slate-300 hover:border-slate-500"
              }`}
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: ATTACK_COLORS[type] }} />
              {typeLabel(type)}
            </button>
          );
        })}
      </div>

      {/* Bottom-Right Latest Intercept Ticker */}
      {latest && (
        <div className="pointer-events-none absolute right-4 bottom-4 hidden max-w-xs items-center gap-2 rounded-xl border border-rose-500/35 bg-slate-950/85 px-3 py-2 text-xs text-slate-200 backdrop-blur xl:flex">
          <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
          <div className="min-w-0">
            <div className="truncate font-mono font-semibold text-rose-300">
              {latest.sourceIp} → {latest.agentName}
            </div>
            <div className="truncate text-[11px] text-slate-400">
              {typeLabel(latest.attackType)} · {latest.method} {latest.path}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
