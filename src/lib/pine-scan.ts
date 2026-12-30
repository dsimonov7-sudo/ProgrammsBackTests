// Авто-обнаружение параметров Pine-скрипта (индикатора или стратегии): input.*, const и типизированные константы.
// Найденные параметры сопоставляются с параметрами движка и подставляются как стартовые значения оптимизации.

export interface PineParam {
  name: string;
  kind: "input" | "const";
  type: string;
  def: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  title?: string;
  group?: string;
  mapped?: string; // ключ параметра движка
  engineValue?: number | boolean; // значение в терминах движка
  note?: string;
}

// Pine-имя → [ключ движка, тип преобразования]
const MAP: Record<string, [string, string?]> = {
  ds_bRefTf: ["htf", "tf"],
  bZTf: ["htf", "tf"],
  ds_bLen: ["bLen"],
  bLen: ["bLen"],
  ds_bKOut: ["bKOut"],
  bKOut: ["bKOut"],
  ds_bKF: ["bKF"],
  bKF: ["bKF"],
  ds_bKPb: ["bKPb"],
  bKPb: ["bKPb"],
  bZMax: ["bZMax"],
  ds_bConf: ["confirm"],
  ds_slSource: ["slPeriod", "period"],
  ds_slBufTicks: ["slBufTicks"],
  ds_tpCount: ["tpCount"],
  ds_rr1: ["rr1"],
  ds_rr2: ["rr2"],
  ds_rr3: ["rr3"],
  ds_pct1: ["pct1"],
  ds_pct2: ["pct2"],
  ds_pct3: ["pct3"],
  ds_extLen: ["extLen"],
  ds_beTicks: ["beTicks"],
  ds_bShort: ["bShort"],
  bShort: ["bShort"],
  ds_bPow: ["bPow"],
  bPow: ["bPow"],
  ds_bErLen: ["bErLen"],
  bErLen: ["bErLen"],
  ds_bErW: ["bErW"],
  bErW: ["bErW"],
  ds_bMinM: ["bMinM"],
  bMinM: ["bMinM"],
  ds_bMaxM: ["bMaxM"],
  bMaxM: ["bMaxM"],
  ds_bCap: ["bCap"],
  bCap: ["bCap"],
  ds_bUpLen: ["bUpLen"],
  bUpLen: ["bUpLen"],
  ds_bDnLen: ["bDnLen"],
  bDnLen: ["bDnLen"],
  ds_bFar: ["bFar"],
  bFar: ["bFar"],
  ds_bNear: ["bNear"],
  bNear: ["bNear"],
  ds_bMomLen: ["bMomLen"],
  bMomLen: ["bMomLen"],
  maxEntries: ["maxEntries"],
  tpPct: ["tpPct"],
  partPct: ["partialAt"],
  partQty: ["partialFrac", "pct100"],
  slBuf: ["slBuf"],
  slMinPct: ["slMinPct"],
  exFlip: ["exFlip"],
  dirMode: ["dir", "dir"],
  slMode: ["slMode", "slmode"],
};

// Обратное соответствие для экспорта настроек в Pine (индикатор: префикс ds_)
export const PINE_EXPORT: Record<string, string> = {
  htf: "ds_bRefTf",
  bLen: "ds_bLen",
  bKOut: "ds_bKOut",
  bKF: "ds_bKF",
  bKPb: "ds_bKPb",
  confirm: "ds_bConf",
  slPeriod: "ds_slSource",
  slBufTicks: "ds_slBufTicks",
  tpCount: "ds_tpCount",
  rr1: "ds_rr1",
  rr2: "ds_rr2",
  rr3: "ds_rr3",
  pct1: "ds_pct1",
  pct2: "ds_pct2",
  pct3: "ds_pct3",
  extLen: "ds_extLen",
  beTicks: "ds_beTicks",
  bShort: "ds_bShort",
  bPow: "ds_bPow",
  bErLen: "ds_bErLen",
  bErW: "ds_bErW",
  bMinM: "ds_bMinM",
  bMaxM: "ds_bMaxM",
  bCap: "ds_bCap",
  bUpLen: "ds_bUpLen",
  bDnLen: "ds_bDnLen",
  bFar: "ds_bFar",
  bNear: "ds_bNear",
  bMomLen: "ds_bMomLen",
};

function splitArgs(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let q = "";
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      cur += ch;
      if (ch === q && s[i - 1] !== "\\") q = "";
      continue;
    }
    if (ch === "'" || ch === '"') {
      q = ch;
      cur += ch;
    } else if (ch === "(" || ch === "[") {
      depth++;
      cur += ch;
    } else if (ch === ")" || ch === "]") {
      depth--;
      cur += ch;
    } else if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function stripComment(line: string): string {
  let q = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === q && line[i - 1] !== "\\") q = "";
    } else if (ch === "'" || ch === '"') q = ch;
    else if (ch === "/" && line[i + 1] === "/") return line.slice(0, i);
  }
  return line;
}

const unq = (s: string) => s.replace(/^['"]|['"]$/g, "");
function lit(s: string | undefined): string | number | boolean | undefined {
  if (s === undefined) return undefined;
  const t = s.trim();
  if (t === "true") return true;
  if (t === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (/^['"]/.test(t)) return unq(t);
  return t;
}

function tfToMin(v: string): number | undefined {
  const s = v.trim().toUpperCase();
  if (/^\d+$/.test(s)) return Number(s);
  const m = s.match(/^(\d+)?([HDW])$/);
  if (!m) return undefined;
  const k = m[1] ? Number(m[1]) : 1;
  return m[2] === "H" ? k * 60 : m[2] === "D" ? k * 1440 : k * 10080;
}

export function scanPine(src: string): PineParam[] {
  const params: PineParam[] = [];
  const seen = new Set<string>();
  const lines = src.split(/\r?\n/);
  const consts = new Map<string, string>();
  for (const raw of lines) {
    const m = raw.match(/^\s*const\s+string\s+(\w+)\s*=\s*['"](.*)['"]/);
    if (m) consts.set(m[1], m[2]);
  }
  for (const raw of lines) {
    const line = stripComment(raw);
    let m = line.match(/^\s*(?:(?:int|float|bool|string)\s+)?(\w+)\s*=\s*input\.(int|float|bool|string|timeframe)\((.*)\)\s*$/);
    if (m) {
      const [, name, type, argStr] = m;
      if (seen.has(name)) continue;
      const args = splitArgs(argStr);
      const named: Record<string, string> = {};
      const positional: string[] = [];
      for (const a of args) {
        const nm = a.match(/^(\w+)\s*=\s*([\s\S]*)$/);
        if (nm && !/^['"]/.test(a)) named[nm[1]] = nm[2];
        else positional.push(a);
      }
      const p: PineParam = { name, kind: "input", type, def: (lit(positional[0]) ?? "") as PineParam["def"] };
      if (positional[1]) p.title = String(lit(positional[1]));
      if (named.title) p.title = String(lit(named.title));
      if (named.minval) p.min = Number(named.minval);
      if (named.maxval) p.max = Number(named.maxval);
      if (named.step) p.step = Number(named.step);
      if (named.options) p.options = splitArgs(named.options.replace(/^\[|\]$/g, "")).map(unq);
      if (named.group) p.group = consts.get(named.group.trim()) ?? unq(named.group);
      seen.add(name);
      params.push(p);
      continue;
    }
    m = line.match(/^\s*(const\s+)?(int|float|bool)\s+(\w+)\s*=\s*(-?[\d.]+|true|false)\s*$/);
    if (m && !seen.has(m[3]) && (m[1] || m[2] !== "bool")) {
      const [, , type, name, v] = m;
      seen.add(name);
      params.push({ name, kind: "const", type, def: lit(v) as PineParam["def"], title: "Скрытая константа алгоритма" });
    }
  }
  for (const p of params) {
    const mp = MAP[p.name];
    if (!mp) {
      p.note = /colou?r|show|enabled|Clean|Bar|Bg|Labels|Panel|Levels|tbl/i.test(p.name + " " + (p.title ?? "")) || p.type === "string" ? "Визуальный/служебный параметр — на результат не влияет" : "Нет аналога в движке — не перебирается";
      continue;
    }
    p.mapped = mp[0];
    const v = p.def;
    if (mp[1] === "tf") {
      const mins = tfToMin(String(v));
      if (mins) p.engineValue = Math.max(60, mins);
    } else if (mp[1] === "period") p.engineValue = String(v) === "Месяц" ? 1 : 0;
    else if (mp[1] === "pct100") p.engineValue = Number(v) / 100;
    else if (mp[1] === "dir") p.engineValue = String(v) === "Только лонги" ? 1 : String(v) === "Только шорты" ? 2 : 0;
    else if (mp[1] === "slmode") p.engineValue = String(v) === "Середина канала" ? 1 : String(v) === "Выкл." ? 2 : 0;
    else if (typeof v === "number" || typeof v === "boolean") p.engineValue = v;
  }
  return params;
}
