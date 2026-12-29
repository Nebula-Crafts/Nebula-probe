import {
  geoCentroid,
  geoDistance,
  geoGraticule,
  geoInterpolate,
  geoOrthographic,
  geoPath,
  type GeoPermissibleObjects,
} from "d3-geo";
import { feature, mesh } from "topojson-client";
import worldAtlas from "world-atlas/countries-110m.json";

type TopoRoot = Parameters<typeof feature>[0];
type TopoGeomObj = Parameters<typeof feature>[1];
type TopoMeshObj = Parameters<typeof mesh>[1];

interface AtlasObjects {
  countries: TopoGeomObj & TopoMeshObj;
  land: TopoGeomObj;
}

const topology = worldAtlas as unknown as TopoRoot & { objects: AtlasObjects };
const countriesFc = feature(topology, topology.objects.countries) as unknown as {
  features: ReadonlyArray<GeoPermissibleObjects>;
};
const LAND = feature(topology, topology.objects.land) as unknown as GeoPermissibleObjects;
const COUNTRY_BORDERS = mesh(topology, topology.objects.countries, (a, b) => a !== b) as unknown as GeoPermissibleObjects;
const GRATICULE = geoGraticule().step([15, 15])();

interface CountryEntry {
  readonly feature: GeoPermissibleObjects;
  readonly centroid: [number, number];
}

const COUNTRY_ENTRIES: readonly CountryEntry[] = countriesFc.features.map((f) => ({
  feature: f,
  centroid: geoCentroid(f),
}));

export const WORLD_REGION_LABELS: ReadonlyArray<{ name: string; lon: number; lat: number }> = Object.freeze([
  { name: "中国", lat: 35.5, lon: 103.8 },
  { name: "日本", lat: 36.2, lon: 138.2 },
  { name: "韩国", lat: 36.5, lon: 127.8 },
  { name: "俄罗斯", lat: 60.0, lon: 95.0 },
  { name: "哈萨克斯坦", lat: 48.0, lon: 67.0 },
  { name: "蒙古", lat: 46.8, lon: 103.8 },
  { name: "印度", lat: 21.5, lon: 78.9 },
  { name: "新加坡", lat: 1.35, lon: 103.8 },
  { name: "澳大利亚", lat: -25.2, lon: 133.8 },
  { name: "德国", lat: 51.1, lon: 10.4 },
  { name: "法国", lat: 46.6, lon: 2.2 },
  { name: "英国", lat: 54.0, lon: -2.0 },
  { name: "波兰", lat: 52.0, lon: 19.4 },
  { name: "乌克兰", lat: 49.0, lon: 31.2 },
  { name: "土耳其", lat: 39.0, lon: 35.2 },
  { name: "沙特阿拉伯", lat: 24.0, lon: 45.0 },
  { name: "埃及", lat: 26.8, lon: 30.8 },
  { name: "美国", lat: 39.5, lon: -98.3 },
  { name: "加拿大", lat: 56.1, lon: -106.3 },
  { name: "巴西", lat: -10.5, lon: -53.2 },
]);

export function centerCameraOnPins(pins: ReadonlyArray<{ lat: number; lon: number }>): { yawDeg: number; pitchDeg: number } {
  if (pins.length === 0) {
    return { yawDeg: -108, pitchDeg: 28 };
  }
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const p of pins) {
    const lat = (p.lat * Math.PI) / 180;
    const lon = (p.lon * Math.PI) / 180;
    sx += Math.cos(lat) * Math.sin(lon);
    sy += Math.sin(lat);
    sz += Math.cos(lat) * Math.cos(lon);
  }
  const len = Math.hypot(sx, sy, sz) || 1;
  const lonDeg = (Math.atan2(sx / len, sz / len) * 180) / Math.PI;
  const latDeg = (Math.asin(Math.max(-1, Math.min(1, sy / len))) * 180) / Math.PI;
  return {
    yawDeg: -lonDeg,
    pitchDeg: Math.max(-55, Math.min(55, latDeg)),
  };
}

export function createGlobeProjector(cx: number, cy: number, radius: number, yawDeg: number, pitchDeg: number) {
  const center: [number, number] = [-yawDeg, pitchDeg];
  const baseProj = geoOrthographic()
    .rotate([yawDeg, -pitchDeg, 0])
    .scale(radius)
    .translate([cx, cy])
    .clipAngle(90);
  const unclipped = geoOrthographic()
    .rotate([yawDeg, -pitchDeg, 0])
    .scale(radius)
    .translate([cx, cy])
    .clipAngle(null);

  return {
    project(lon: number, lat: number, altitude = 1.015): { x: number; y: number; z: number; visible: boolean } {
      const dist = geoDistance([lon, lat], center);
      const z = Math.cos(dist);
      unclipped.scale(radius * altitude);
      const pt = unclipped([lon, lat]);
      return {
        x: pt ? pt[0] : cx,
        y: pt ? pt[1] : cy,
        z,
        visible: dist < Math.PI / 2,
      };
    },
    interpolateArc(from: [number, number], to: [number, number], steps: number, maxAltitude: number) {
      const interp = geoInterpolate(from, to);
      const pts: Array<{ x: number; y: number; z: number; visible: boolean }> = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const [lon, lat] = interp(t);
        const lift = 1.016 + Math.sin(Math.PI * t) * maxAltitude;
        pts.push(this.project(lon, lat, lift));
      }
      return pts;
    },
    baseProj,
  };
}

export interface ShadedGlobeOptions {
  cx: number;
  cy: number;
  radius: number;
  yawDeg: number;
  pitchDeg: number;
  theme: "cyber" | "light";
  showRegionLabels?: boolean;
}

export function drawShadedGlobe(ctx: CanvasRenderingContext2D, opts: ShadedGlobeOptions): void {
  const { cx, cy, radius, yawDeg, pitchDeg, theme, showRegionLabels = false } = opts;
  const isCyber = theme === "cyber";
  const center: [number, number] = [-yawDeg, pitchDeg];
  const reliefScale = radius * 1.015;
  const shadowOffX = Math.max(1.8, radius * 0.015);
  const shadowOffY = Math.max(2.4, radius * 0.02);

  // 1. Atmospheric Fresnel Halo
  const halo = ctx.createRadialGradient(cx, cy, radius * 0.86, cx, cy, radius * 1.24);
  if (isCyber) {
    halo.addColorStop(0, "rgba(56, 189, 248, 0.22)");
    halo.addColorStop(0.55, "rgba(16, 185, 129, 0.09)");
    halo.addColorStop(1, "rgba(3, 5, 10, 0)");
  } else {
    halo.addColorStop(0, "rgba(56, 189, 248, 0.16)");
    halo.addColorStop(0.6, "rgba(99, 102, 241, 0.06)");
    halo.addColorStop(1, "rgba(248, 250, 252, 0)");
  }
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.24, 0, Math.PI * 2);
  ctx.fill();

  // 2. Smooth Ocean Sphere
  const ocean = ctx.createRadialGradient(cx - radius * 0.3, cy - radius * 0.28, radius * 0.08, cx, cy, radius);
  if (isCyber) {
    ocean.addColorStop(0, "#1d2e38");
    ocean.addColorStop(0.58, "#101a22");
    ocean.addColorStop(1, "#060b10");
  } else {
    ocean.addColorStop(0, "#e0f2fe");
    ocean.addColorStop(0.65, "#bae6fd");
    ocean.addColorStop(1, "#93c5fd");
  }
  ctx.fillStyle = ocean;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  // Clip ocean grid + smooth extruded continents cleanly to sphere
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, reliefScale + 1, 0, Math.PI * 2);
  ctx.clip();

  const oceanProj = geoOrthographic()
    .rotate([yawDeg, -pitchDeg, 0])
    .scale(radius)
    .translate([cx, cy])
    .clipAngle(90);
  const oceanPath = geoPath(oceanProj, ctx);

  // 3. Fine Tactical Ocean Graticule
  ctx.beginPath();
  oceanPath(GRATICULE);
  ctx.strokeStyle = isCyber ? "rgba(148, 163, 184, 0.16)" : "rgba(37, 99, 235, 0.16)";
  ctx.lineWidth = 0.65;
  ctx.stroke();

  // 4. Smooth 3D Extruded Continent Drop-Shadow (zero pixel staircases)
  const shadowProj = geoOrthographic()
    .rotate([yawDeg, -pitchDeg, 0])
    .scale(radius)
    .translate([cx + shadowOffX, cy + shadowOffY])
    .clipAngle(90);
  const shadowPath = geoPath(shadowProj, ctx);
  ctx.beginPath();
  shadowPath(LAND);
  ctx.fillStyle = isCyber ? "rgba(2, 5, 9, 0.94)" : "rgba(30, 58, 138, 0.25)";
  ctx.fill();

  // 5. Smooth Solid Shaded Country Polygons (individual Lambert shading per country)
  const landProj = geoOrthographic()
    .rotate([yawDeg, -pitchDeg, 0])
    .scale(reliefScale)
    .translate([cx, cy])
    .clipAngle(90);
  const landPath = geoPath(landProj, ctx);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const lightCenter: [number, number] = [-yawDeg - 26, Math.min(75, pitchDeg + 22)];
  for (const entry of COUNTRY_ENTRIES) {
    const lit = Math.max(0, Math.cos(geoDistance(entry.centroid, lightCenter)));
    if (isCyber) {
      const base = Math.round(24 + lit * 28);
      ctx.fillStyle = `rgb(${base}, ${base + 4}, ${base + 8})`;
    } else {
      const rCol = Math.round(66 + (1 - lit) * 34);
      const gCol = Math.round(80 + (1 - lit) * 38);
      const bCol = Math.round(102 + (1 - lit) * 42);
      ctx.fillStyle = `rgb(${rCol}, ${gCol}, ${bCol})`;
    }
    ctx.beginPath();
    landPath(entry.feature);
    ctx.fill();
  }

  // 6. Smooth Coastline Outline
  ctx.beginPath();
  landPath(LAND);
  ctx.strokeStyle = isCyber ? "rgba(148, 163, 184, 0.48)" : "rgba(30, 41, 59, 0.45)";
  ctx.lineWidth = 1.05;
  ctx.stroke();

  // 7. Crisp Solid Country-to-Country International Border Lines
  ctx.beginPath();
  landPath(COUNTRY_BORDERS);
  ctx.strokeStyle = isCyber ? "rgba(226, 232, 240, 0.68)" : "rgba(255, 255, 255, 0.86)";
  ctx.lineWidth = 0.95;
  ctx.setLineDash([]);
  ctx.stroke();

  // 8. Subtle Chinese Geopolitical Country Labels
  if (showRegionLabels) {
    ctx.font = "500 10px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    for (const reg of WORLD_REGION_LABELS) {
      const dist = geoDistance([reg.lon, reg.lat], center);
      if (dist < Math.PI * 0.38) {
        const pt = landProj([reg.lon, reg.lat]);
        if (pt) {
          const alpha = Math.min(0.68, (Math.PI * 0.38 - dist) * 0.9);
          ctx.fillStyle = isCyber ? `rgba(226, 232, 240, ${alpha.toFixed(2)})` : `rgba(248, 250, 252, ${alpha.toFixed(2)})`;
          ctx.fillText(reg.name, pt[0], pt[1]);
        }
      }
    }
    ctx.textAlign = "left";
  }

  // Subtle spherical curvature rim shading
  const rim = ctx.createRadialGradient(cx - radius * 0.25, cy - radius * 0.25, radius * 0.52, cx, cy, reliefScale + 2);
  rim.addColorStop(0, "rgba(255,255,255,0)");
  rim.addColorStop(0.76, "rgba(0,0,0,0)");
  rim.addColorStop(1, isCyber ? "rgba(0, 0, 0, 0.52)" : "rgba(15, 23, 42, 0.2)");
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(cx, cy, reliefScale + 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Crisp outer rim stroke
  ctx.strokeStyle = isCyber ? "rgba(56, 189, 248, 0.34)" : "rgba(59, 130, 246, 0.34)";
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
}
