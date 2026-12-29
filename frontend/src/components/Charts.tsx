import { useEffect, useRef } from "react";
import { landBands } from "@shared/earth";

export function SparklineChart({
  values,
  color = "#38bdf8",
  max = 100,
  height = 80,
  unit = "%",
}: {
  values: number[];
  color?: string;
  max?: number;
  height?: number;
  unit?: string;
}) {
  const width = 320;
  const safeMax = Math.max(max, ...values, 1);
  const points = values.length > 1 ? values : [0, values[0] ?? 0];
  const coords = points.map((v, i) => {
    const x = (i / (points.length - 1)) * width;
    const y = height - Math.max(2, Math.min(height - 2, (v / safeMax) * (height - 8) + 4));
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const linePath = `M ${coords.join(" L ")}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;
  const latest = values[values.length - 1];

  return (
    <div className="relative w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-full w-full overflow-visible" preserveAspectRatio="none">
        <defs>
          <linearGradient id={`g-${color.replace("#", "")}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#g-${color.replace("#", "")})`} />
        <path d={linePath} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {latest !== undefined && (
        <span className="absolute top-1 right-1 rounded bg-slate-900/75 px-1.5 py-0.5 text-[11px] font-mono text-white">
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const landPts: Array<[number, number, number]> = [];
    for (const band of landBands) {
      const lat = (band[0] * Math.PI) / 180;
      const samples = band[1];
      const cosLat = Math.cos(lat);
      const sinLat = Math.sin(lat);
      for (let i = 2; i < band.length; i += 2) {
        const start = band[i];
        const end = band[i + 1];
        for (let s = start; s < end; s += 2) {
          const lon = ((s / samples) * 360 - 180) * (Math.PI / 180);
          landPts.push([cosLat * Math.sin(lon), sinLat, cosLat * Math.cos(lon)]);
        }
      }
    }

    let raf = 0;
    let angle = 0.6;
    const render = () => {
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const r = Math.min(w, h) * 0.43;

      ctx.clearRect(0, 0, w, h);
      const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
      grad.addColorStop(0, "rgba(56, 189, 248, 0.18)");
      grad.addColorStop(1, "rgba(15, 23, 42, 0.55)");
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.25)";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      ctx.fillStyle = "rgba(148, 163, 184, 0.55)";
      for (const [x, y, z] of landPts) {
        const rx = x * cosA + z * sinA;
        const rz = -x * sinA + z * cosA;
        if (rz > 0) {
          ctx.fillRect(cx + rx * r, cy - y * r, 1.8, 1.8);
        }
      }

      for (const pin of pins) {
        const lat = (pin.lat * Math.PI) / 180;
        const lon = (pin.lon * Math.PI) / 180;
        const x = Math.cos(lat) * Math.sin(lon);
        const y = Math.sin(lat);
        const z = Math.cos(lat) * Math.cos(lon);
        const rx = x * cosA + z * sinA;
        const rz = -x * sinA + z * cosA;
        if (rz > -0.1) {
          const px = cx + rx * r;
          const py = cy - y * r;
          ctx.beginPath();
          ctx.arc(px, py, 5, 0, Math.PI * 2);
          ctx.fillStyle = pin.online ? "rgba(16, 185, 129, 0.3)" : "rgba(244, 63, 94, 0.3)";
          ctx.fill();
          ctx.beginPath();
          ctx.arc(px, py, 2.8, 0, Math.PI * 2);
          ctx.fillStyle = pin.online ? "#10b981" : "#f43f5e";
          ctx.fill();
        }
      }

      angle += 0.004;
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [pins]);

  return <canvas ref={canvasRef} width={300} height={260} className="mx-auto block max-w-full" />;
}
