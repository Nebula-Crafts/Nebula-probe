import type { ReactNode } from "react";
import { getCountryDisplayName, normalizeCountryCode } from "@shared/geo";
import { cn } from "@/lib/cn";

function starPoints(cx: number, cy: number, outerR: number, innerR: number, rotDeg = -90): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const rad = ((rotDeg + i * 36) * Math.PI) / 180;
    pts.push(`${(cx + Math.cos(rad) * r).toFixed(2)},${(cy + Math.sin(rad) * r).toFixed(2)}`);
  }
  return pts.join(" ");
}

function renderFlagArtwork(code: string): ReactNode {
  switch (code) {
    case "CN":
      return (
        <>
          <rect width="24" height="16" fill="#DE2910" />
          <polygon points={starPoints(4.2, 4.2, 2.1, 0.82)} fill="#FFDE00" />
          <polygon points={starPoints(7.8, 1.9, 0.72, 0.28, -68)} fill="#FFDE00" />
          <polygon points={starPoints(9.2, 3.4, 0.72, 0.28, -44)} fill="#FFDE00" />
          <polygon points={starPoints(9.2, 5.5, 0.72, 0.28, -90)} fill="#FFDE00" />
          <polygon points={starPoints(7.8, 7.0, 0.72, 0.28, -70)} fill="#FFDE00" />
        </>
      );
    case "HK":
      return (
        <>
          <rect width="24" height="16" fill="#DE2910" />
          {[0, 72, 144, 216, 288].map((deg) => (
            <ellipse
              key={deg}
              cx="12"
              cy="5.4"
              rx="1.5"
              ry="2.8"
              fill="#FFFFFF"
              transform={`rotate(${deg} 12 8)`}
            />
          ))}
          <circle cx="12" cy="8" r="1.1" fill="#DE2910" />
        </>
      );
    case "MO":
      return (
        <>
          <rect width="24" height="16" fill="#00785E" />
          <ellipse cx="12" cy="8.2" rx="3.8" ry="2.2" fill="#FFFFFF" />
          <rect x="7" y="10.8" width="10" height="0.9" fill="#FFFFFF" />
          <rect x="8.5" y="12.3" width="7" height="0.9" fill="#FFFFFF" />
          <polygon points={starPoints(12, 3.5, 1.1, 0.45)} fill="#FFDE00" />
        </>
      );
    case "TW":
      return (
        <>
          <rect width="24" height="16" fill="#FE0000" />
          <rect width="12" height="8" fill="#000095" />
          <circle cx="6" cy="4" r="2.2" fill="#FFFFFF" />
          <circle cx="6" cy="4" r="1.4" fill="#000095" />
          <circle cx="6" cy="4" r="1.1" fill="#FFFFFF" />
        </>
      );
    case "JP":
      return (
        <>
          <rect width="24" height="16" fill="#FFFFFF" />
          <circle cx="12" cy="8" r="4.5" fill="#BC002D" />
        </>
      );
    case "KR":
      return (
        <>
          <rect width="24" height="16" fill="#FFFFFF" />
          <circle cx="12" cy="8" r="3.9" fill="#0047A0" />
          <path d="M 8.1 8 A 3.9 3.9 0 0 1 15.9 8 A 1.95 1.95 0 0 1 12 8 A 1.95 1.95 0 0 0 8.1 8 Z" fill="#CD2E3A" />
          <g stroke="#111827" strokeWidth="0.9">
            <line x1="4.2" y1="3.4" x2="6.6" y2="5.4" />
            <line x1="17.4" y1="5.4" x2="19.8" y2="3.4" />
            <line x1="4.2" y1="12.6" x2="6.6" y2="10.6" />
            <line x1="17.4" y1="10.6" x2="19.8" y2="12.6" />
          </g>
        </>
      );
    case "SG":
      return (
        <>
          <rect width="24" height="8" fill="#EF3340" />
          <rect y="8" width="24" height="8" fill="#FFFFFF" />
          <circle cx="5.2" cy="4" r="2.5" fill="#FFFFFF" />
          <circle cx="6.2" cy="4" r="2.1" fill="#EF3340" />
          <circle cx="7.4" cy="2.6" r="0.45" fill="#FFFFFF" />
          <circle cx="8.6" cy="3.6" r="0.45" fill="#FFFFFF" />
          <circle cx="8.2" cy="5.0" r="0.45" fill="#FFFFFF" />
          <circle cx="6.6" cy="5.0" r="0.45" fill="#FFFFFF" />
          <circle cx="6.3" cy="3.6" r="0.45" fill="#FFFFFF" />
        </>
      );
    case "US":
      return (
        <>
          <rect width="24" height="16" fill="#FFFFFF" />
          {[0, 2, 4, 6, 8, 10, 12].map((i) => (
            <rect key={i} y={(i * 16) / 13} width="24" height={16 / 13 + 0.05} fill="#B22234" />
          ))}
          <rect width="10.2" height="8.62" fill="#3C3B6E" />
          {[2, 4.3, 6.6].map((y) =>
            [1.8, 3.9, 6.0, 8.1].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="0.45" fill="#FFFFFF" />)
          )}
        </>
      );
    case "CA":
      return (
        <>
          <rect width="6" height="16" fill="#D80621" />
          <rect x="6" width="12" height="16" fill="#FFFFFF" />
          <rect x="18" width="6" height="16" fill="#D80621" />
          <path
            d="M12 3.2 L12.9 6.0 L15.2 5.4 L14.1 7.6 L16.2 8.7 L13.4 9.6 L13.8 11.2 L12.4 10.7 L12.4 13.0 L11.6 13.0 L11.6 10.7 L10.2 11.2 L10.6 9.6 L7.8 8.7 L9.9 7.6 L8.8 5.4 L11.1 6.0 Z"
            fill="#D80621"
          />
        </>
      );
    case "GB":
      return (
        <>
          <rect width="24" height="16" fill="#012169" />
          <path d="M0 0 L24 16 M24 0 L0 16" stroke="#FFFFFF" strokeWidth="3.2" />
          <path d="M0 0 L24 16 M24 0 L0 16" stroke="#C8102E" strokeWidth="1.4" />
          <path d="M12 0 V16 M0 8 H24" stroke="#FFFFFF" strokeWidth="4.6" />
          <path d="M12 0 V16 M0 8 H24" stroke="#C8102E" strokeWidth="2.6" />
        </>
      );
    case "DE":
      return (
        <>
          <rect width="24" height="5.34" fill="#111827" />
          <rect y="5.33" width="24" height="5.34" fill="#DD0000" />
          <rect y="10.66" width="24" height="5.34" fill="#FFCE00" />
        </>
      );
    case "FR":
      return (
        <>
          <rect width="8" height="16" fill="#002395" />
          <rect x="8" width="8" height="16" fill="#FFFFFF" />
          <rect x="16" width="8" height="16" fill="#ED2939" />
        </>
      );
    case "NL":
      return (
        <>
          <rect width="24" height="5.34" fill="#AE1C28" />
          <rect y="5.33" width="24" height="5.34" fill="#FFFFFF" />
          <rect y="10.66" width="24" height="5.34" fill="#21468B" />
        </>
      );
    case "IT":
      return (
        <>
          <rect width="8" height="16" fill="#009246" />
          <rect x="8" width="8" height="16" fill="#FFFFFF" />
          <rect x="16" width="8" height="16" fill="#CE2B37" />
        </>
      );
    case "ES":
      return (
        <>
          <rect width="24" height="4" fill="#AA151B" />
          <rect y="4" width="24" height="8" fill="#F1BF00" />
          <rect y="12" width="24" height="4" fill="#AA151B" />
          <rect x="5.2" y="5.8" width="2.4" height="4.4" rx="0.6" fill="#AA151B" />
        </>
      );
    case "CH":
      return (
        <>
          <rect width="24" height="16" fill="#D52B1E" />
          <rect x="10.2" y="3.2" width="3.6" height="9.6" fill="#FFFFFF" />
          <rect x="7.2" y="6.2" width="9.6" height="3.6" fill="#FFFFFF" />
        </>
      );
    case "SE":
      return (
        <>
          <rect width="24" height="16" fill="#006AA7" />
          <rect x="7" width="3" height="16" fill="#FECC00" />
          <rect y="6.5" width="24" height="3" fill="#FECC00" />
        </>
      );
    case "NO":
      return (
        <>
          <rect width="24" height="16" fill="#BA0C2F" />
          <rect x="6.5" width="4" height="16" fill="#FFFFFF" />
          <rect y="6" width="24" height="4" fill="#FFFFFF" />
          <rect x="7.5" width="2" height="16" fill="#00205B" />
          <rect y="7" width="24" height="2" fill="#00205B" />
        </>
      );
    case "FI":
      return (
        <>
          <rect width="24" height="16" fill="#FFFFFF" />
          <rect x="7" width="3.4" height="16" fill="#003580" />
          <rect y="6.3" width="24" height="3.4" fill="#003580" />
        </>
      );
    case "DK":
      return (
        <>
          <rect width="24" height="16" fill="#C60C30" />
          <rect x="7" width="2.8" height="16" fill="#FFFFFF" />
          <rect y="6.6" width="24" height="2.8" fill="#FFFFFF" />
        </>
      );
    case "IE":
      return (
        <>
          <rect width="8" height="16" fill="#169B62" />
          <rect x="8" width="8" height="16" fill="#FFFFFF" />
          <rect x="16" width="8" height="16" fill="#FF883E" />
        </>
      );
    case "PL":
      return (
        <>
          <rect width="24" height="8" fill="#FFFFFF" />
          <rect y="8" width="24" height="8" fill="#DC143C" />
        </>
      );
    case "UA":
      return (
        <>
          <rect width="24" height="8" fill="#005BBB" />
          <rect y="8" width="24" height="8" fill="#FFD500" />
        </>
      );
    case "RU":
      return (
        <>
          <rect width="24" height="5.34" fill="#FFFFFF" />
          <rect y="5.33" width="24" height="5.34" fill="#0039A6" />
          <rect y="10.66" width="24" height="5.34" fill="#D52B1E" />
        </>
      );
    case "BE":
      return (
        <>
          <rect width="8" height="16" fill="#111827" />
          <rect x="8" width="8" height="16" fill="#FDDA24" />
          <rect x="16" width="8" height="16" fill="#EF3340" />
        </>
      );
    case "AT":
      return (
        <>
          <rect width="24" height="5.34" fill="#ED2939" />
          <rect y="5.33" width="24" height="5.34" fill="#FFFFFF" />
          <rect y="10.66" width="24" height="5.34" fill="#ED2939" />
        </>
      );
    case "LU":
      return (
        <>
          <rect width="24" height="5.34" fill="#ED2939" />
          <rect y="5.33" width="24" height="5.34" fill="#FFFFFF" />
          <rect y="10.66" width="24" height="5.34" fill="#00A1DE" />
        </>
      );
    case "CZ":
      return (
        <>
          <rect width="24" height="8" fill="#FFFFFF" />
          <rect y="8" width="24" height="8" fill="#D7141A" />
          <polygon points="0,0 11,8 0,16" fill="#11457E" />
        </>
      );
    case "RO":
      return (
        <>
          <rect width="8" height="16" fill="#002B7F" />
          <rect x="8" width="8" height="16" fill="#FCD116" />
          <rect x="16" width="8" height="16" fill="#CE1126" />
        </>
      );
    case "BG":
      return (
        <>
          <rect width="24" height="5.34" fill="#FFFFFF" />
          <rect y="5.33" width="24" height="5.34" fill="#00966E" />
          <rect y="10.66" width="24" height="5.34" fill="#D62612" />
        </>
      );
    case "HU":
      return (
        <>
          <rect width="24" height="5.34" fill="#CD2A3E" />
          <rect y="5.33" width="24" height="5.34" fill="#FFFFFF" />
          <rect y="10.66" width="24" height="5.34" fill="#436F4D" />
        </>
      );
    case "TR":
      return (
        <>
          <rect width="24" height="16" fill="#E30A17" />
          <circle cx="9.6" cy="8" r="3.6" fill="#FFFFFF" />
          <circle cx="10.8" cy="8" r="2.9" fill="#E30A17" />
          <polygon points={starPoints(14.5, 8, 1.5, 0.58, -18)} fill="#FFFFFF" />
        </>
      );
    case "AU":
    case "NZ":
      return (
        <>
          <rect width="24" height="16" fill="#00008B" />
          <rect width="12" height="8" fill="#012169" />
          <path d="M0 0 L12 8 M12 0 L0 8" stroke="#FFFFFF" strokeWidth="1.6" />
          <path d="M6 0 V8 M0 4 H12" stroke="#FFFFFF" strokeWidth="2.4" />
          <path d="M6 0 V8 M0 4 H12" stroke="#C8102E" strokeWidth="1.2" />
          <circle cx="18" cy="4.5" r="0.85" fill={code === "NZ" ? "#CC142B" : "#FFFFFF"} />
          <circle cx="20.2" cy="7.5" r="0.8" fill={code === "NZ" ? "#CC142B" : "#FFFFFF"} />
          <circle cx="16.5" cy="8.2" r="0.8" fill={code === "NZ" ? "#CC142B" : "#FFFFFF"} />
          <circle cx="18.2" cy="12" r="0.95" fill={code === "NZ" ? "#CC142B" : "#FFFFFF"} />
          {code === "AU" && <polygon points={starPoints(6, 12, 1.8, 0.75)} fill="#FFFFFF" />}
        </>
      );
    case "IN":
      return (
        <>
          <rect width="24" height="5.34" fill="#FF9933" />
          <rect y="5.33" width="24" height="5.34" fill="#FFFFFF" />
          <rect y="10.66" width="24" height="5.34" fill="#138808" />
          <circle cx="12" cy="8" r="1.8" fill="none" stroke="#000080" strokeWidth="0.7" />
        </>
      );
    case "VN":
      return (
        <>
          <rect width="24" height="16" fill="#DA251D" />
          <polygon points={starPoints(12, 8.2, 4.2, 1.62)} fill="#FFFF00" />
        </>
      );
    case "TH":
      return (
        <>
          <rect width="24" height="2.67" fill="#A51931" />
          <rect y="2.67" width="24" height="2.67" fill="#F4F5F8" />
          <rect y="5.33" width="24" height="5.34" fill="#2D2A4A" />
          <rect y="10.67" width="24" height="2.67" fill="#F4F5F8" />
          <rect y="13.33" width="24" height="2.67" fill="#A51931" />
        </>
      );
    case "MY":
      return (
        <>
          <rect width="24" height="16" fill="#FFFFFF" />
          {[0, 2, 4, 6, 8, 10, 12].map((i) => (
            <rect key={i} y={(i * 16) / 14} width="24" height={16 / 14 + 0.05} fill="#CC0001" />
          ))}
          <rect width="12" height="9.1" fill="#010066" />
          <circle cx="5.2" cy="4.6" r="2.4" fill="#FFCC00" />
          <circle cx="6.2" cy="4.6" r="2.0" fill="#010066" />
          <polygon points={starPoints(8.4, 4.6, 1.5, 0.65)} fill="#FFCC00" />
        </>
      );
    case "ID":
      return (
        <>
          <rect width="24" height="8" fill="#CE1126" />
          <rect y="8" width="24" height="8" fill="#FFFFFF" />
        </>
      );
    case "PH":
      return (
        <>
          <rect width="24" height="8" fill="#0038A8" />
          <rect y="8" width="24" height="8" fill="#CE1126" />
          <polygon points="0,0 10.5,8 0,16" fill="#FFFFFF" />
          <circle cx="3.8" cy="8" r="1.7" fill="#FCD116" />
        </>
      );
    case "BR":
      return (
        <>
          <rect width="24" height="16" fill="#009B3A" />
          <polygon points="12,2.2 21,8 12,13.8 3,8" fill="#FFDF00" />
          <circle cx="12" cy="8" r="3.1" fill="#002776" />
          <path d="M9.1 7.6 Q12 6.5 14.9 8.5" stroke="#FFFFFF" strokeWidth="0.7" fill="none" />
        </>
      );
    case "MX":
      return (
        <>
          <rect width="8" height="16" fill="#006847" />
          <rect x="8" width="8" height="16" fill="#FFFFFF" />
          <rect x="16" width="8" height="16" fill="#CE1126" />
          <circle cx="12" cy="8" r="1.8" fill="#6D4C41" />
        </>
      );
    case "AR":
      return (
        <>
          <rect width="24" height="5.34" fill="#74ACDF" />
          <rect y="5.33" width="24" height="5.34" fill="#FFFFFF" />
          <rect y="10.66" width="24" height="5.34" fill="#74ACDF" />
          <circle cx="12" cy="8" r="1.7" fill="#F6B40E" />
        </>
      );
    case "AE":
      return (
        <>
          <rect x="6" width="18" height="5.34" fill="#00732F" />
          <rect x="6" y="5.33" width="18" height="5.34" fill="#FFFFFF" />
          <rect x="6" y="10.66" width="18" height="5.34" fill="#111827" />
          <rect width="6" height="16" fill="#FF0000" />
        </>
      );
    case "SA":
      return (
        <>
          <rect width="24" height="16" fill="#006C35" />
          <rect x="5" y="6" width="14" height="2" rx="1" fill="#FFFFFF" />
          <rect x="6" y="10.4" width="12" height="1" rx="0.5" fill="#FFFFFF" />
        </>
      );
    case "IL":
      return (
        <>
          <rect width="24" height="16" fill="#FFFFFF" />
          <rect y="2" width="24" height="2" fill="#0038B8" />
          <rect y="12" width="24" height="2" fill="#0038B8" />
          <polygon points="12,5.3 14.4,9.6 9.6,9.6" fill="none" stroke="#0038B8" strokeWidth="0.7" />
          <polygon points="12,10.7 14.4,6.4 9.6,6.4" fill="none" stroke="#0038B8" strokeWidth="0.7" />
        </>
      );
    case "ZA":
      return (
        <>
          <rect width="24" height="8" fill="#E03C31" />
          <rect y="8" width="24" height="8" fill="#001489" />
          <path d="M0 0 L10.5 8 L0 16" fill="#111827" />
          <path d="M0 2 L9.5 8 L0 14 M9.5 8 H24" fill="none" stroke="#FFFFFF" strokeWidth="4.2" />
          <path d="M0 2 L9.5 8 L0 14 M9.5 8 H24" fill="none" stroke="#007749" strokeWidth="2.4" />
        </>
      );
    default:
      return (
        <>
          <rect width="24" height="16" fill="#1E293B" />
          <circle cx="12" cy="8" r="5" fill="none" stroke="#38BDF8" strokeWidth="1.2" />
          <ellipse cx="12" cy="8" rx="2.3" ry="5" fill="none" stroke="#38BDF8" strokeWidth="1" />
          <line x1="7" y1="8" x2="17" y2="8" stroke="#38BDF8" strokeWidth="1" />
        </>
      );
  }
}

export function CountryFlag({
  code,
  lang = "zh",
  className,
}: {
  code?: string | null;
  lang?: "zh" | "en";
  className?: string;
}) {
  const norm = normalizeCountryCode(code);
  const label = getCountryDisplayName(norm, lang);
  const titleText = norm ? `${label} (${norm})` : label;

  return (
    <svg
      viewBox="0 0 24 16"
      role="img"
      aria-label={titleText}
      data-country-flag={norm || "UNKNOWN"}
      className={cn(
        "inline-block h-3.5 w-[21px] shrink-0 overflow-hidden rounded-[3px] shadow-[0_1px_2px_rgba(0,0,0,0.2)] ring-1 ring-black/15 dark:ring-white/15",
        className
      )}
    >
      <title>{titleText}</title>
      {renderFlagArtwork(norm)}
    </svg>
  );
}
