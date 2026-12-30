export interface HostGeoLike {
  country?: string | null;
  region?: string | null;
  city?: string | null;
}

export interface CountryMeta {
  readonly code: string;
  readonly zh: string;
  readonly en: string;
}

export const COUNTRY_CATALOG: Readonly<Record<string, CountryMeta>> = Object.freeze({
  CN: { code: "CN", zh: "中国", en: "China" },
  HK: { code: "HK", zh: "中国香港", en: "Hong Kong" },
  MO: { code: "MO", zh: "中国澳门", en: "Macau" },
  TW: { code: "TW", zh: "中国台湾", en: "Taiwan" },
  JP: { code: "JP", zh: "日本", en: "Japan" },
  KR: { code: "KR", zh: "韩国", en: "South Korea" },
  SG: { code: "SG", zh: "新加坡", en: "Singapore" },
  US: { code: "US", zh: "美国", en: "United States" },
  CA: { code: "CA", zh: "加拿大", en: "Canada" },
  GB: { code: "GB", zh: "英国", en: "United Kingdom" },
  DE: { code: "DE", zh: "德国", en: "Germany" },
  FR: { code: "FR", zh: "法国", en: "France" },
  NL: { code: "NL", zh: "荷兰", en: "Netherlands" },
  IT: { code: "IT", zh: "意大利", en: "Italy" },
  ES: { code: "ES", zh: "西班牙", en: "Spain" },
  CH: { code: "CH", zh: "瑞士", en: "Switzerland" },
  SE: { code: "SE", zh: "瑞典", en: "Sweden" },
  NO: { code: "NO", zh: "挪威", en: "Norway" },
  FI: { code: "FI", zh: "芬兰", en: "Finland" },
  DK: { code: "DK", zh: "丹麦", en: "Denmark" },
  IE: { code: "IE", zh: "爱尔兰", en: "Ireland" },
  PL: { code: "PL", zh: "波兰", en: "Poland" },
  UA: { code: "UA", zh: "乌克兰", en: "Ukraine" },
  RU: { code: "RU", zh: "俄罗斯", en: "Russia" },
  BE: { code: "BE", zh: "比利时", en: "Belgium" },
  AT: { code: "AT", zh: "奥地利", en: "Austria" },
  LU: { code: "LU", zh: "卢森堡", en: "Luxembourg" },
  CZ: { code: "CZ", zh: "捷克", en: "Czechia" },
  RO: { code: "RO", zh: "罗马尼亚", en: "Romania" },
  BG: { code: "BG", zh: "保加利亚", en: "Bulgaria" },
  HU: { code: "HU", zh: "匈牙利", en: "Hungary" },
  TR: { code: "TR", zh: "土耳其", en: "Turkey" },
  AU: { code: "AU", zh: "澳大利亚", en: "Australia" },
  NZ: { code: "NZ", zh: "新西兰", en: "New Zealand" },
  IN: { code: "IN", zh: "印度", en: "India" },
  VN: { code: "VN", zh: "越南", en: "Vietnam" },
  TH: { code: "TH", zh: "泰国", en: "Thailand" },
  MY: { code: "MY", zh: "马来西亚", en: "Malaysia" },
  ID: { code: "ID", zh: "印度尼西亚", en: "Indonesia" },
  PH: { code: "PH", zh: "菲律宾", en: "Philippines" },
  BR: { code: "BR", zh: "巴西", en: "Brazil" },
  MX: { code: "MX", zh: "墨西哥", en: "Mexico" },
  AR: { code: "AR", zh: "阿根廷", en: "Argentina" },
  AE: { code: "AE", zh: "阿联酋", en: "UAE" },
  SA: { code: "SA", zh: "沙特阿拉伯", en: "Saudi Arabia" },
  IL: { code: "IL", zh: "以色列", en: "Israel" },
  ZA: { code: "ZA", zh: "南非", en: "South Africa" },
});

const ALIAS_TO_CODE: Readonly<Record<string, string>> = Object.freeze({
  UK: "GB",
  CHINA: "CN",
  PRC: "CN",
  JAPAN: "JP",
  KOREA: "KR",
  SINGAPORE: "SG",
  USA: "US",
  AMERICA: "US",
  GERMANY: "DE",
  FRANCE: "FR",
  NETHERLANDS: "NL",
  HOLLAND: "NL",
  RUSSIA: "RU",
  INDIA: "IN",
  CANADA: "CA",
  AUSTRALIA: "AU",
  BRAZIL: "BR",
  HONGKONG: "HK",
  TAIWAN: "TW",
  SWITZERLAND: "CH",
  SWEDEN: "SE",
  POLAND: "PL",
  UKRAINE: "UA",
  TURKEY: "TR",
  ITALY: "IT",
  SPAIN: "ES",
  VIETNAM: "VN",
  THAILAND: "TH",
  MALAYSIA: "MY",
  INDONESIA: "ID",
});

const KEYWORD_HINTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(shanghai|beijing|shenzhen|guangzhou|hangzhou|chengdu|nanjing|wuhan|suzhou|qingdao|ningbo|china|cn)\b|上海|北京|深圳|广州|杭州|成都|中国/i, "CN"],
  [/\b(hong\s?kong|hk)\b|香港/i, "HK"],
  [/\b(macau|macao|mo)\b|澳门/i, "MO"],
  [/\b(taipei|taiwan|tw)\b|台北|台湾/i, "TW"],
  [/\b(tokyo|osaka|nagoya|fukuoka|japan|jp)\b|东京|大阪|日本/i, "JP"],
  [/\b(seoul|busan|korea|kr)\b|首尔|韩国/i, "KR"],
  [/\b(singapore|sgp|sg)\b|新加坡/i, "SG"],
  [/\b(frankfurt|berlin|munich|hamburg|germany|de)\b|法兰克福|柏林|德国/i, "DE"],
  [/\b(london|manchester|edinburgh|britain|uk|gb)\b|伦敦|英国/i, "GB"],
  [/\b(paris|marseille|lyon|france|fr)\b|巴黎|法国/i, "FR"],
  [/\b(amsterdam|rotterdam|netherlands|nl)\b|阿姆斯特丹|荷兰/i, "NL"],
  [/\b(virginia|oregon|california|silicon|san\s?jose|los\s?angeles|new\s?york|dallas|chicago|miami|seattle|ashburn|usa|us)\b|硅谷|洛杉矶|纽约|美西|美东|美国/i, "US"],
  [/\b(toronto|montreal|vancouver|canada|ca)\b|多伦多|温哥华|加拿大/i, "CA"],
  [/\b(sydney|melbourne|australia|au)\b|悉尼|澳大利亚/i, "AU"],
  [/\b(mumbai|delhi|bangalore|india|in)\b|孟买|印度/i, "IN"],
  [/\b(moscow|petersburg|russia|ru)\b|莫斯科|俄罗斯/i, "RU"],
  [/\b(zurich|geneva|switzerland|ch)\b|苏黎世|瑞士/i, "CH"],
  [/\b(stockholm|sweden|se)\b|斯德哥尔摩|瑞典/i, "SE"],
  [/\b(warsaw|poland|pl)\b|华沙|波兰/i, "PL"],
  [/\b(kyiv|kiev|ukraine|ua)\b|基辅|乌克兰/i, "UA"],
  [/\b(istanbul|turkey|tr)\b|伊斯坦布尔|土耳其/i, "TR"],
  [/\b(dubai|abudhabi|uae|ae)\b|迪拜|阿联酋/i, "AE"],
  [/\b(saopaulo|brazil|br)\b|圣保罗|巴西/i, "BR"],
  [/\b(hanoi|hochiminh|vietnam|vn)\b|河内|越南/i, "VN"],
  [/\b(bangkok|thailand|th)\b|曼谷|泰国/i, "TH"],
  [/\b(kualalumpur|malaysia|my)\b|吉隆坡|马来西亚/i, "MY"],
  [/\b(jakarta|indonesia|id)\b|雅加达|印度尼西亚/i, "ID"],
  [/\b(milan|rome|italy|it)\b|米兰|罗马|意大利/i, "IT"],
  [/\b(madrid|barcelona|spain|es)\b|马德里|西班牙/i, "ES"],
  [/\b(dublin|ireland|ie)\b|都柏林|爱尔兰/i, "IE"],
  [/\b(helsinki|finland|fi)\b|赫尔辛基|芬兰/i, "FI"],
  [/\b(oslo|norway|no)\b|奥斯陆|挪威/i, "NO"],
];

export function normalizeCountryCode(raw?: string | null): string {
  if (!raw) return "";
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z]/g, "");
  if (!cleaned) return "";
  if (ALIAS_TO_CODE[cleaned]) return ALIAS_TO_CODE[cleaned];
  if (cleaned.length === 2) return cleaned;
  return "";
}

export function resolveHostCountryCode(geo?: HostGeoLike | null, hostName?: string | null): string {
  const fromGeo = normalizeCountryCode(geo?.country);
  if (fromGeo) return fromGeo;

  const probeText = [geo?.city, geo?.region, hostName]
    .filter(Boolean)
    .join(" ")
    .replace(/[-_./]+/g, " ");
  if (!probeText) return "";

  for (const [pattern, code] of KEYWORD_HINTS) {
    if (pattern.test(probeText)) return code;
  }
  return "";
}

export function getCountryDisplayName(code: string, lang: "zh" | "en" = "zh"): string {
  const norm = normalizeCountryCode(code);
  const meta = COUNTRY_CATALOG[norm];
  if (meta) return lang === "zh" ? meta.zh : meta.en;
  return norm || (lang === "zh" ? "未知地区" : "Unknown");
}

export function isPrivateOrLoopbackIp(ip?: string | null): boolean {
  if (!ip) return true;
  const s = ip.trim().toLowerCase().replace(/^::ffff:/, "");
  if (!s || s === "::1" || s === "localhost" || s.startsWith("fe80:") || s.startsWith("fc") || s.startsWith("fd")) {
    return true;
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

