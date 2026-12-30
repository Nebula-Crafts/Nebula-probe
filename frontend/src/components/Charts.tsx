import React, { useEffect, useId, useRef } from "react";
import { useApp } from "@/providers/appContext";
import {
  centerCameraOnPins,
  createGlobeProjector,
  drawShadedGlobe,
} from "@/lib/globeRenderer";

export function SparklineChart({
  values,
  color = "#38bdf8",
  max = 100,
  height = 80,
  unit = "%",
  showValue = true,
}: {
  values: number[];
  color?: string;
  max?: number;
  height?: number;
  unit?: string;
  showValue?: boolean;
}) {
  const gradId = useId().replace(/:/g, "");
  const width = 320;
  const safeMax = Math.max(max, ...values, 1);
  const points = values.length > 1 ? values : [0, values[0] ?? 0];
  const coords = points.map((v, i) => {
    const x = (i / (points.length - 1)) * width;
    const y = height - Math.max(4, Math.min(height - 4, (v / safeMax) * (height - 10) + 5));
    return { x, y };
  });
  const linePath = `M ${coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" L ")}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;
  const latest = values[values.length - 1];
  const lastPt = coords[coords.length - 1];

  return (
    <div className="relative h-full w-full overflow-hidden">
      <svg viewBox={`0 0 ${width} ${height}`} className="block h-full w-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id={`spark-${gradId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.32" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line x1="0" y1={height * 0.5} x2={width} y2={height * 0.5} stroke="currentColor" strokeOpacity="0.08" strokeDasharray="4 4" />
        <path d={areaPath} fill={`url(#spark-${gradId})`} />
        <path d={linePath} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {lastPt && <circle cx={lastPt.x} cy={lastPt.y} r="3" fill={color} />}
      </svg>
      {showValue && latest !== undefined && (
        <span className="tabular-nums pointer-events-none absolute top-1 right-1 rounded-md bg-slate-900/80 px-1.5 py-0.5 font-mono text-[11px] text-white backdrop-blur-xs">
          {Number.isFinite(latest) ? `${latest.toFixed(1)}${unit}` : "-"}
        </span>
      )}
    </div>
  );
}

export interface GlobePin {
  id: number;
  name: string;
  lat: number;
  lon: number;
  online: boolean;
}

export function EarthGlobe({ pins }: { pins: GlobePin[] }) {
  const { dark } = useApp();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const camRef = useRef({ yawDeg: -108, pitchDeg: 28, dragging: false, lastX: 0, lastY: 0, userMoved: false });

  useEffect(() => {
    if (pins.length > 0 && !camRef.current.userMoved) {
      const target = centerCameraOnPins(pins);
      camRef.current.yawDeg = target.yawDeg;
      camRef.current.pitchDeg = target.pitchDeg;
    }
  }, [pins]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = 320;
    const cssH = 260;
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);

    let raf = 0;
    let lastTime = performance.now();
    let clock = 0;

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      clock += dt;

      if (!camRef.current.dragging) {
        camRef.current.yawDeg += dt * 4.5;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const cx = cssW / 2;
      const cy = cssH / 2;
      const r = Math.min(cssW, cssH) * 0.41;
      const { yawDeg, pitchDeg } = camRef.current;

      drawShadedGlobe(ctx, {
        cx,
        cy,
        radius: r,
        yawDeg,
        pitchDeg,
        theme: dark ? "cyber" : "light",
        showRegionLabels: false,
      });

      const projector = createGlobeProjector(cx, cy, r, yawDeg, pitchDeg);
      const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

      for (let idx = 0; idx < pins.length; idx++) {
        const pin = pins[idx];
        const pt = projector.project(pin.lon, pin.lat, 1.018);
        if (!pt.visible) continue;
        const color = pin.online ? "#10b981" : "#f43f5e";

        const pulse = (clock * 1.4 + idx * 0.35) % 1;
        ctx.strokeStyle = pin.online
          ? `rgba(16, 185, 129, ${(1 - pulse) * 0.85})`
          : `rgba(244, 63, 94, ${(1 - pulse) * 0.85})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4 + pulse * 14, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 1.7, 0, Math.PI * 2);
        ctx.fill();

        if (pt.z > 0.12) {
          ctx.font = "600 10px ui-monospace, SFMono-Regular, monospace";
          const tw = ctx.measureText(pin.name).width;
          const bw = tw + 10;
          const bh = 17;
          const candidates = [
            { bx: pt.x + 8, by: pt.y - 9 },
            { bx: pt.x - 8 - bw, by: pt.y - 9 },
            { bx: pt.x + 8, by: pt.y + 10 },
            { bx: pt.x - 8 - bw, by: pt.y + 10 },
          ];
          const chosen = candidates.find(
            ({ bx, by }) =>
              bx >= 4 &&
              bx + bw <= cssW - 4 &&
              by >= 4 &&
              by + bh <= cssH - 4 &&
              !placed.some((b) => !(bx + bw < b.x1 || bx > b.x2 || by + bh < b.y1 || by > b.y2))
          );
          if (chosen) {
            placed.push({ x1: chosen.bx - 2, y1: chosen.by - 2, x2: chosen.bx + bw + 2, y2: chosen.by + bh + 2 });
            ctx.fillStyle = dark ? "rgba(3, 7, 18, 0.86)" : "rgba(15, 23, 42, 0.86)";
            ctx.strokeStyle = pin.online ? "rgba(16, 185, 129, 0.65)" : "rgba(244, 63, 94, 0.65)";
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(chosen.bx, chosen.by, bw, bh, 5);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#f8fafc";
            ctx.fillText(pin.name, chosen.bx + 5, chosen.by + 11.5);
          }
        }
      }

      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [pins, dark]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    camRef.current.dragging = true;
    camRef.current.userMoved = true;
    camRef.current.lastX = e.clientX;
    camRef.current.lastY = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!camRef.current.dragging) return;
    const dx = e.clientX - camRef.current.lastX;
    const dy = e.clientY - camRef.current.lastY;
    camRef.current.lastX = e.clientX;
    camRef.current.lastY = e.clientY;
    camRef.current.yawDeg += dx * 0.45;
    camRef.current.pitchDeg = Math.max(-65, Math.min(65, camRef.current.pitchDeg + dy * 0.45));
  };

  const onPointerUp = () => {
    camRef.current.dragging = false;
  };

  return (
    <canvas
      ref={canvasRef}
      style={{ width: 320, height: 260 }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className="mx-auto block max-w-full touch-none cursor-grab active:cursor-grabbing"
    />
  );
}
