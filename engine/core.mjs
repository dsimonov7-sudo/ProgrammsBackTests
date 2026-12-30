// Ядро движка: индикатор «Основной тренд» (старший ТФ) + стратегия отката, реалистичное исполнение, оптимизация.
// Чистый ESM без зависимостей: исполняется в worker_threads и (для описаний параметров) в основном потоке.

const MS_MIN = 60000;
const MS_YEAR = 365.25 * 86400000;

// ---------------------------------------------------------------------------------------------------------------------
// Описание параметров (авто-обнаружение): всё, что здесь описано, участвует в переборе. tier: 0 — фиксированный,
// 1 — «быстрый», 2 — «стандартный», 3 — «глубокий» перебор.
// ---------------------------------------------------------------------------------------------------------------------
export const GROUPS = {
  ind: "Индикатор «Основной тренд» (старший ТФ)",
  hid: "Адаптивная ширина канала (скрытые константы индикатора)",
  ent: "Вход",
  tp: "Цели и фиксация",
  sl: "Стоп-лосс",
  be: "Безубыток и время в сделке",
  cost: "Торговые условия и издержки",
};

export const PARAM_DEFS = [
  // --- индикатор
  { key: "htf", label: "Расчётный ТФ индикатора, мин", group: "ind", type: "enum", def: 240, values: [60, 120, 240, 360, 720, 1440], tier: 1, tip: "Старший таймфрейм: на нём считается канал, тренд (бычий/медвежий режим) и уровни. Pine: ds_bRefTf" },
  { key: "bLen", label: "Длина регрессии", group: "ind", type: "int", def: 160, min: 40, max: 400, step: 20, tier: 1, tip: "Pine: ds_bLen" },
  { key: "bKF", label: "Порог тренда, σ", group: "ind", type: "float", def: 0.15, min: 0.05, max: 0.8, step: 0.05, tier: 1, tip: "На сколько σ цена должна уйти от середины, чтобы режим сменился. Pine: ds_bKF" },
  { key: "bKPb", label: "Откат, σ", group: "ind", type: "float", def: 0.19, min: -0.3, max: 0.8, step: 0.05, tier: 1, tip: "Уровень отката относительно середины канала. Pine: ds_bKPb" },
  { key: "bKOut", label: "k цели (внешние линии), σ", group: "ind", type: "float", def: 1.6, min: 1.0, max: 3.0, step: 0.2, tier: 2, tip: "Внешние линии канала — цель для режима «канал». Pine: ds_bKOut" },
  // --- скрытые константы индикатора
  { key: "bShort", label: "Короткое окно волатильности", group: "hid", type: "int", def: 14, min: 5, max: 30, step: 3, tier: 3, tip: "Pine: ds_bShort" },
  { key: "bPow", label: "Степень отношения волатильностей", group: "hid", type: "float", def: 1.0, min: 0.5, max: 2.0, step: 0.5, tier: 3, tip: "Pine: ds_bPow" },
  { key: "bErLen", label: "Окно ER (Кауфман)", group: "hid", type: "int", def: 20, min: 10, max: 40, step: 5, tier: 3, tip: "Pine: ds_bErLen" },
  { key: "bErW", label: "Вклад ER", group: "hid", type: "float", def: 0.5, min: 0, max: 1, step: 0.25, tier: 3, tip: "Pine: ds_bErW" },
  { key: "bMinM", label: "Мин. множитель ширины", group: "hid", type: "float", def: 0.8, min: 0.5, max: 1.0, step: 0.1, tier: 3, tip: "Pine: ds_bMinM" },
  { key: "bMaxM", label: "Макс. множитель ширины", group: "hid", type: "float", def: 1.8, min: 1.4, max: 2.4, step: 0.2, tier: 3, tip: "Pine: ds_bMaxM" },
  { key: "bCap", label: "Предел стороны", group: "hid", type: "float", def: 2.6, min: 2.0, max: 3.5, step: 0.5, tier: 3, tip: "Pine: ds_bCap" },
  { key: "bUpLen", label: "Расширение, баров", group: "hid", type: "int", def: 3, min: 1, max: 6, step: 1, tier: 3, tip: "Pine: ds_bUpLen" },
  { key: "bDnLen", label: "Сужение, баров", group: "hid", type: "int", def: 20, min: 8, max: 40, step: 4, tier: 3, tip: "Pine: ds_bDnLen" },
  { key: "bFar", label: "Отдаление дальней линии", group: "hid", type: "float", def: 0.4, min: 0, max: 1, step: 0.2, tier: 3, tip: "Pine: ds_bFar" },
  { key: "bNear", label: "Сжатие противоположной линии", group: "hid", type: "float", def: 0.15, min: 0, max: 0.45, step: 0.15, tier: 3, tip: "Pine: ds_bNear" },
  { key: "bMomLen", label: "Окно импульса", group: "hid", type: "int", def: 10, min: 4, max: 20, step: 2, tier: 3, tip: "Pine: ds_bMomLen" },
  // --- вход
  { key: "entryMode", label: "Режим входа", group: "ent", type: "enum", def: 0, values: [0, 1, 2], labels: ["Откат в зону (армирование)", "Касание линии отката + свеча", "Начало режима (смена тренда)"], tier: 1, tip: "0 — Z-стратегия: цена ушла за зону и вернулась; 1 — сигнал касания индикатора на графике входа; 2 — вход в начале нового режима." },
  { key: "bZMax", label: "Зона набора до, σ", group: "ent", type: "float", def: 0.6, min: 0.3, max: 2.5, step: 0.1, tier: 1, tip: "Только режим входа 0" },
  { key: "confirm", label: "Подтверждать свечой", group: "ent", type: "bool", def: true, tier: 2, tip: "Pine: ds_bConf" },
  { key: "dir", label: "Направление", group: "ent", type: "enum", def: 0, values: [0, 1, 2], labels: ["Лонг и шорт", "Только лонг", "Только шорт"], tier: 1 },
  { key: "maxEntries", label: "Макс. входов (набор)", group: "ent", type: "int", def: 1, min: 1, max: 4, step: 1, tier: 2 },
  // --- цели
  { key: "tpMode", label: "Режим целей", group: "tp", type: "enum", def: 0, values: [0, 1, 2], labels: ["% цены", "R:R от стопа (до 3 целей)", "Внешняя линия канала"], tier: 1, tip: "R:R требует стопа." },
  { key: "tpPct", label: "Тейк, % цены", group: "tp", type: "float", def: 3, values: [0.4, 0.6, 0.8, 1, 1.5, 2, 3, 4, 5, 7, 10, 15, 20], tier: 1 },
  { key: "partialAt", label: "Частичная фиксация при, % (0 = выкл.)", group: "tp", type: "float", def: 1, values: [0, 0.3, 0.5, 0.8, 1, 1.5, 2, 3, 5], tier: 1 },
  { key: "partialFrac", label: "Доля фиксации", group: "tp", type: "float", def: 0.5, values: [0.3, 0.5, 0.7], tier: 2 },
  { key: "tpCount", label: "Кол-во целей R:R", group: "tp", type: "int", def: 3, min: 1, max: 3, step: 1, tier: 2, tip: "Pine: ds_tpCount" },
  { key: "rr1", label: "R:R 1", group: "tp", type: "float", def: 1.5, min: 0.5, max: 3, step: 0.5, tier: 2, tip: "Pine: ds_rr1" },
  { key: "rr2", label: "R:R 2", group: "tp", type: "float", def: 2.5, min: 1, max: 5, step: 0.5, tier: 2, tip: "Pine: ds_rr2" },
  { key: "rr3", label: "R:R 3", group: "tp", type: "float", def: 4, min: 2, max: 8, step: 1, tier: 2, tip: "Pine: ds_rr3" },
  { key: "pct1", label: "% позиции на TP1", group: "tp", type: "float", def: 50, values: [30, 40, 50, 60], tier: 3, tip: "Pine: ds_pct1" },
  { key: "pct2", label: "% позиции на TP2", group: "tp", type: "float", def: 30, values: [20, 30, 40], tier: 3, tip: "Pine: ds_pct2" },
  { key: "pct3", label: "% позиции на TP3", group: "tp", type: "float", def: 20, values: [10, 20, 30], tier: 3, tip: "Pine: ds_pct3" },
  // --- стоп
  { key: "slMode", label: "Тип стопа", group: "sl", type: "enum", def: 0, values: [0, 1, 2, 3], labels: ["По зоне отката (σ)", "Середина канала (σ)", "Без стопа", "Экстремум периода/20 баров (как в индикаторе)"], tier: 1 },
  { key: "slBuf", label: "Буфер стопа, σ", group: "sl", type: "float", def: 0.5, values: [0, 0.25, 0.5, 1, 1.5, 2, 3], tier: 1 },
  { key: "slMinPct", label: "Мин. расстояние стопа, %", group: "sl", type: "float", def: 1, values: [0.3, 0.5, 0.8, 1, 1.5, 2, 3, 5], tier: 1 },
  { key: "slPeriod", label: "Экстремум периода", group: "sl", type: "enum", def: 0, values: [0, 1], labels: ["Неделя", "Месяц"], tier: 2, tip: "Pine: ds_slSource" },
  { key: "extLen", label: "Окно LL/HH, баров", group: "sl", type: "int", def: 20, min: 10, max: 60, step: 10, tier: 2, tip: "Pine: ds_extLen" },
  { key: "slBufTicks", label: "Отступ стопа, тики", group: "sl", type: "int", def: 2, values: [0, 2, 5, 10, 30, 100], tier: 3, tip: "Pine: ds_slBufTicks" },
  { key: "slMaxPct", label: "Макс. расстояние стопа, % (иначе вход пропускается)", group: "sl", type: "float", def: 10, min: 0.5, max: 50, step: 0.5, tier: 0 },
  // --- безубыток и время
  { key: "beAfter", label: "Безубыток после цели №", group: "be", type: "enum", def: 1, values: [0, 1, 2], labels: ["Не переносить", "После цели 1 / частичной", "После цели 2"], tier: 1, tip: "Pine: после TP2 стоп в безубыток" },
  { key: "beMode", label: "Тип безубытка", group: "be", type: "enum", def: 1, values: [0, 1], labels: ["Цена входа", "С учётом комиссий, спреда, проскальзывания и фандинга"], tier: 0 },
  { key: "beBufPct", label: "Доп. запас безубытка, %", group: "be", type: "float", def: 0, values: [0, 0.05, 0.1, 0.2], tier: 3 },
  { key: "beTicks", label: "Отступ безубытка, тики", group: "be", type: "int", def: 2, min: 0, max: 20, step: 1, tier: 0, tip: "Pine: ds_beTicks" },
  { key: "beTimeHours", label: "Перенос в безубыток по времени, ч (0 = выкл.)", group: "be", type: "float", def: 0, values: [0, 1, 2, 4, 8, 24], tier: 2 },
  { key: "maxHoldHours", label: "Макс. время в сделке, ч (0 = выкл.)", group: "be", type: "float", def: 0, values: [0, 2, 6, 12, 24, 48, 96, 168], tier: 2 },
  { key: "exFlip", label: "Закрывать при смене режима", group: "be", type: "bool", def: true, tier: 1 },
  // --- издержки (фиксированные, но редактируются)
  { key: "capital", label: "Депозит, $", group: "cost", type: "float", def: 1000, min: 10, max: 1e8, step: 10, tier: 0 },
  { key: "riskPct", label: "Маржа на вход, % депозита", group: "cost", type: "float", def: 10, min: 0.1, max: 100, step: 0.1, tier: 0 },
  { key: "leverage", label: "Плечо", group: "cost", type: "float", def: 10, min: 1, max: 125, step: 1, tier: 0, tip: "Номинал = депозит × маржа% × плечо" },
  { key: "takerPct", label: "Комиссия тейкер, % за сторону", group: "cost", type: "float", def: 0.055, min: 0, max: 1, step: 0.005, tier: 0 },
  { key: "makerPct", label: "Комиссия мейкер, % за сторону", group: "cost", type: "float", def: 0.02, min: 0, max: 1, step: 0.005, tier: 0 },
  { key: "tpMaker", label: "Цели лимитными (мейкер)", group: "cost", type: "bool", def: true, tier: 0 },
  { key: "spreadPct", label: "Спред, % (полный)", group: "cost", type: "float", def: 0.01, min: 0, max: 2, step: 0.005, tier: 0 },
  { key: "slipPct", label: "Проскальзывание, % на рыночную заявку", group: "cost", type: "float", def: 0.005, min: 0, max: 2, step: 0.005, tier: 0 },
  { key: "fundingMode", label: "Фандинг", group: "cost", type: "enum", def: 1, values: [0, 1, 2], labels: ["Выкл.", "Реальная история (иначе константа)", "Константа"], tier: 0 },
  { key: "fundingConstPct", label: "Фандинг-константа, % за 8ч", group: "cost", type: "float", def: 0.01, min: -0.2, max: 0.2, step: 0.005, tier: 0 },
];

export const DEFAULT_CFG = {
  objective: "robust", // robust | profit | calmar
  depth: "standard", // quick | standard | deep
  maxDD: 45, // %, отсев
  minTradesTrain: 20,
  minTradesTest: 8,
  split: 0.7,
  budget: 0, // 0 — по глубине
  timeLimitSec: 420,
};

const DEPTH_TIER = { quick: 1, standard: 2, deep: 3 };
const DEPTH_BUDGET = { quick: 1200, standard: 4000, deep: 12000 };

export function valuesOf(d, ov) {
  if (ov && Array.isArray(ov.values) && ov.values.length) return ov.values;
  if (d.type === "bool") return [false, true];
  const min = ov && ov.min !== undefined ? ov.min : d.min;
  const max = ov && ov.max !== undefined ? ov.max : d.max;
  const step = ov && ov.step !== undefined ? ov.step : d.step;
  const custom = ov && (ov.min !== undefined || ov.max !== undefined);
  if (d.values && !custom) return d.values;
  if (min === undefined || max === undefined || !step) {
    if (d.values) return d.values.filter((v) => (min === undefined || v >= min) && (max === undefined || v <= max));
    return [d.def];
  }
  const out = [];
  const dec = Math.max(0, Math.ceil(-Math.log10(step)) + 1);
  for (let v = min; v <= max + step * 1e-6; v += step) out.push(Number(v.toFixed(dec)));
  return out.length ? out : [d.def];
}

export function defaults() {
  const p = {};
  for (const d of PARAM_DEFS) p[d.key] = d.def;
  return p;
}

// userCfg.params: { key: { on?: boolean, value?, values?, min?, max?, step? } }
export function buildBase(userCfg) {
  const p = defaults();
  const ov = (userCfg && userCfg.params) || {};
  for (const d of PARAM_DEFS) {
    const o = ov[d.key];
    if (o && o.value !== undefined && o.value !== null && o.value !== "") p[d.key] = d.type === "bool" ? Boolean(o.value) : Number(o.value);
  }
  return p;
}

function buildSpace(userCfg, mode, cfg) {
  const ov = (userCfg && userCfg.params) || {};
  const tier = DEPTH_TIER[cfg.depth] || 2;
  const space = [];
  for (const d of PARAM_DEFS) {
    const o = ov[d.key];
    const on = o && o.on !== undefined ? Boolean(o.on) : d.tier >= 1 && d.tier <= tier;
    if (!on) continue;
    let vals = valuesOf(d, o);
    if (d.key === "slMode") vals = mode === "free" ? [2] : vals.filter((v) => v !== 2);
    if (d.key === "tpMode" && mode === "free") vals = vals.filter((v) => v !== 1);
    if (vals.length > 1) space.push({ key: d.key, values: vals });
  }
  return space;
}

export function normalize(p, mode, ds) {
  const q = { ...p };
  if (mode === "free") {
    q.slMode = 2;
    if (q.tpMode === 1) q.tpMode = 0;
  } else if (mode === "stop" && q.slMode === 2) q.slMode = 0;
  if (q.slMode === 2 && q.tpMode === 1) q.tpMode = 0;
  if (q.bZMax <= q.bKPb + 0.05) q.bZMax = Number((q.bKPb + 0.1).toFixed(3));
  const rr = [q.rr1, q.rr2, q.rr3].sort((a, b) => a - b);
  q.rr1 = rr[0];
  q.rr2 = rr[1] > rr[0] ? rr[1] : rr[0] + 0.5;
  q.rr3 = rr[2] > q.rr2 ? rr[2] : q.rr2 + 1;
  q.bMinM = Math.min(q.bMinM, q.bMaxM - 0.1);
  if (q.tpMode === 0 && q.partialAt >= q.tpPct) q.partialAt = 0;
  q.htf = Math.max(60, Math.round(q.htf / 60) * 60);
  if (ds && !q.tick) q.tick = ds.tick;
  return q;
}

// ---------------------------------------------------------------------------------------------------------------------
// Свечи
// ---------------------------------------------------------------------------------------------------------------------
export function aggregate(b, minutes) {
  const ms = minutes * MS_MIN;
  const n0 = b.n;
  const t = new Float64Array(n0), o = new Float64Array(n0), h = new Float64Array(n0), l = new Float64Array(n0), c = new Float64Array(n0);
  let m = -1;
  let key = NaN;
  for (let i = 0; i < n0; i++) {
    const k = Math.floor(b.t[i] / ms);
    if (k !== key) {
      key = k;
      m++;
      t[m] = k * ms;
      o[m] = b.o[i];
      h[m] = b.h[i];
      l[m] = b.l[i];
      c[m] = b.c[i];
    } else {
      if (b.h[i] > h[m]) h[m] = b.h[i];
      if (b.l[i] < l[m]) l[m] = b.l[i];
      c[m] = b.c[i];
    }
  }
  const n = m + 1;
  return { n, t: t.subarray(0, n), o: o.subarray(0, n), h: h.subarray(0, n), l: l.subarray(0, n), c: c.subarray(0, n) };
}

function buildMap(chart, htf, htfMin) {
  const ms = htfMin * MS_MIN;
  const map = new Int32Array(chart.n);
  let j = 0;
  for (let i = 0; i < chart.n; i++) {
    const key = Math.floor(chart.t[i] / ms) * ms;
    while (j < htf.n - 1 && htf.t[j] < key) j++;
    map[i] = j;
  }
  return map;
}

// ---------------------------------------------------------------------------------------------------------------------
// Индикатор «Основной тренд»: лог-регрессия на старшем ТФ. Значения сдвинуты на 1 закрытый бар (без перерисовки).
// lines != null — дополнительно считаются адаптивные внешние линии (pLo / pHi) точно как в Pine (ds_core).
// ---------------------------------------------------------------------------------------------------------------------
export function computeChannel(c, Ln, kf, lines) {
  const n = c.length;
  const st = new Int8Array(n);
  const mid = new Float64Array(n).fill(NaN);
  const sd = new Float64Array(n).fill(NaN);
  const pLo = lines ? new Float64Array(n).fill(NaN) : null;
  const pHi = lines ? new Float64Array(n).fill(NaN) : null;
  const ln = new Float64Array(n);
  for (let i = 0; i < n; i++) ln[i] = Math.log(c[i]);
  const Sx = (Ln * (Ln - 1)) / 2;
  const Sxx = ((Ln - 1) * Ln * (2 * Ln - 1)) / 6;
  const mx = Sx / Ln;
  const varX = Sxx / Ln - mx * mx;
  let cum2 = null;
  let cumAbs = null;
  if (lines) {
    cum2 = new Float64Array(n + 1);
    cumAbs = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
      const r = i > 0 ? ln[i] - ln[i - 1] : 0;
      cum2[i + 1] = cum2[i] + r * r;
      cumAbs[i + 1] = cumAbs[i] + Math.abs(r);
    }
  }
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  let stH = 0;
  let emaD = NaN;
  let mLo = NaN;
  let mHi = NaN;
  for (let k = 0; k < n; k++) {
    if (k >= Ln - 1) {
      const base = ln[k];
      let Sy = 0, Sxy = 0, Syy = 0;
      const s0 = k - Ln + 1;
      for (let j = 0; j < Ln; j++) {
        const y = ln[s0 + j] - base;
        Sy += y;
        Sxy += j * y;
        Syy += y * y;
      }
      const my = Sy / Ln;
      const varY = Math.max(Syy / Ln - my * my, 0);
      const cov = Sxy / Ln - mx * my;
      const slope = cov / varX;
      const icpt = my - slope * mx;
      const m = icpt + slope * (Ln - 1) + base;
      const r = varY > 0 ? cov / Math.sqrt(varX * varY) : 0;
      const s = Math.max(Math.sqrt(varY) * Math.sqrt(Math.max(1 - r * r, 0)), 1e-9);
      mid[k] = m;
      sd[k] = s;
      if (c[k] > Math.exp(m + kf * s)) stH = 1;
      else if (c[k] < Math.exp(m - kf * s)) stH = -1;
      if (lines) {
        const sShort = Math.sqrt(Math.max(cum2[k + 1] - cum2[k + 1 - lines.bShort], 0) / lines.bShort);
        const sLong = Math.sqrt(Math.max(cum2[k + 1] - cum2[k + 1 - Ln], 0) / Ln);
        const vR = sLong > 0 ? sShort / sLong : 1;
        const path = cumAbs[k + 1] - cumAbs[k + 1 - lines.bErLen];
        const er = path > 0 ? Math.abs(ln[k] - ln[k - lines.bErLen]) / path : 0;
        const rawM = clamp(Math.pow(vR, lines.bPow) * (1 + lines.bErW * er), lines.bMinM, lines.bMaxM);
        const momZ = sLong > 0 ? (ln[k] - ln[k - lines.bMomLen]) / (sLong * Math.sqrt(lines.bMomLen)) : 0;
        const x = clamp(momZ / 1.5, -1, 1);
        emaD = Number.isNaN(emaD) ? x : 0.5 * x + 0.5 * emaD;
        const dirF = clamp(emaD + 0.5 * stH, -1, 1);
        const sDn = Math.max(-dirF, 0);
        const sUp = Math.max(dirF, 0);
        const rawLo = clamp(rawM * (1 + lines.bFar * sDn - lines.bNear * sUp), lines.bMinM * 0.7, lines.bCap);
        const rawHi = clamp(rawM * (1 + lines.bFar * sUp - lines.bNear * sDn), lines.bMinM * 0.7, lines.bCap);
        mLo = Number.isNaN(mLo) ? rawLo : mLo + (rawLo > mLo ? 2 / (lines.bUpLen + 1) : 2 / (lines.bDnLen + 1)) * (rawLo - mLo);
        mHi = Number.isNaN(mHi) ? rawHi : mHi + (rawHi > mHi ? 2 / (lines.bUpLen + 1) : 2 / (lines.bDnLen + 1)) * (rawHi - mHi);
        pLo[k] = Math.exp(m - lines.bKOut * s * mLo);
        pHi[k] = Math.exp(m + lines.bKOut * s * mHi);
      }
    }
    st[k] = stH;
  }
  const sst = new Int8Array(n);
  const smid = new Float64Array(n).fill(NaN);
  const ssd = new Float64Array(n).fill(NaN);
  const slo = lines ? new Float64Array(n).fill(NaN) : null;
  const shi = lines ? new Float64Array(n).fill(NaN) : null;
  for (let k = 1; k < n; k++) {
    sst[k] = st[k - 1];
    smid[k] = mid[k - 1];
    ssd[k] = sd[k - 1];
    if (lines) {
      slo[k] = pLo[k - 1];
      shi[k] = pHi[k - 1];
    }
  }
  return { st: sst, mid: smid, sd: ssd, pLo: slo, pHi: shi };
}

// ---------------------------------------------------------------------------------------------------------------------
// Набор данных и кэши контекстов
// ---------------------------------------------------------------------------------------------------------------------
class LRU {
  constructor(max) {
    this.max = max;
    this.m = new Map();
  }
  get(k) {
    const v = this.m.get(k);
    if (v !== undefined) {
      this.m.delete(k);
      this.m.set(k, v);
    }
    return v;
  }
  set(k, v) {
    this.m.set(k, v);
    if (this.m.size > this.max) this.m.delete(this.m.keys().next().value);
  }
}

export function makeDataset(sab, n, baseMin, funding, tick) {
  const col = (i) => new Float64Array(sab, i * n * 8, n);
  const base = { n, t: col(0), o: col(1), h: col(2), l: col(3), c: col(4) };
  const lastPx = base.c[n - 1];
  const autoTick = Math.pow(10, Math.floor(Math.log10(Math.max(lastPx, 1e-9))) - 5);
  const ds = {
    base,
    baseMin,
    funding: funding || { t: [], r: [] },
    tick: tick || autoTick,
    charts: new Map(),
    maps: new Map(),
    subs: new Map(),
    periods: new Map(),
    exts: new Map(),
    funds: new Map(),
    chan: new LRU(60),
    chart(tf) {
      let c = this.charts.get(tf);
      if (!c) {
        c = tf === baseMin ? base : aggregate(base, tf);
        this.charts.set(tf, c);
      }
      return c;
    },
  };
  return ds;
}

function getSub(ds, tf) {
  if (tf === ds.baseMin) return null;
  let s = ds.subs.get(tf);
  if (!s) {
    const ch = ds.chart(tf);
    const b = ds.base;
    s = new Int32Array(ch.n + 1);
    let j = 0;
    for (let i = 0; i < ch.n; i++) {
      while (j < b.n && b.t[j] < ch.t[i]) j++;
      s[i] = j;
    }
    s[ch.n] = b.n;
    ds.subs.set(tf, s);
  }
  return s;
}

function getPeriod(ds, tf, per) {
  const key = tf + "_" + per;
  let r = ds.periods.get(key);
  if (!r) {
    const ch = ds.chart(tf);
    const hi = new Float64Array(ch.n);
    const lo = new Float64Array(ch.n);
    let curKey = NaN;
    let ph = 0, pl = 0;
    for (let i = 0; i < ch.n; i++) {
      let k;
      if (per === 0) k = Math.floor((ch.t[i] - 4 * 86400000) / (7 * 86400000));
      else {
        const d = new Date(ch.t[i]);
        k = d.getUTCFullYear() * 12 + d.getUTCMonth();
      }
      if (k !== curKey) {
        curKey = k;
        ph = ch.h[i];
        pl = ch.l[i];
      } else {
        if (ch.h[i] > ph) ph = ch.h[i];
        if (ch.l[i] < pl) pl = ch.l[i];
      }
      hi[i] = ph;
      lo[i] = pl;
    }
    r = { hi, lo };
    ds.periods.set(key, r);
  }
  return r;
}

function getExt(ds, tf, len) {
  const key = tf + "_" + len;
  let r = ds.exts.get(key);
  if (!r) {
    const ch = ds.chart(tf);
    const ll = new Float64Array(ch.n);
    const hh = new Float64Array(ch.n);
    for (let i = 0; i < ch.n; i++) {
      let a = Infinity, b = -Infinity;
      for (let j = Math.max(0, i - len + 1); j <= i; j++) {
        if (ch.l[j] < a) a = ch.l[j];
        if (ch.h[j] > b) b = ch.h[j];
      }
      ll[i] = a;
      hh[i] = b;
    }
    r = { ll, hh };
    if (ds.exts.size > 12) ds.exts.clear();
    ds.exts.set(key, r);
  }
  return r;
}

function getFunding(ds, mode, constPct) {
  if (mode === 0) return { t: new Float64Array(0), r: new Float64Array(0) };
  const key = mode + "_" + constPct;
  let r = ds.funds.get(key);
  if (!r) {
    const t0 = ds.base.t[0];
    const t1 = ds.base.t[ds.base.n - 1];
    const ev = [];
    const ser = ds.funding;
    const hasSer = mode === 1 && ser.t.length > 0;
    const s0 = hasSer ? ser.t[0] : Infinity;
    const s1 = hasSer ? ser.t[ser.t.length - 1] : -Infinity;
    const H8 = 8 * 3600000;
    for (let t = Math.ceil(t0 / H8) * H8; t <= t1 + H8; t += H8) {
      if (hasSer && t >= s0 - H8 / 2 && t <= s1 + H8 / 2) continue;
      ev.push([t, constPct / 100]);
    }
    if (hasSer) for (let i = 0; i < ser.t.length; i++) ev.push([ser.t[i], ser.r[i]]);
    ev.sort((a, b) => a[0] - b[0]);
    r = { t: Float64Array.from(ev.map((e) => e[0])), r: Float64Array.from(ev.map((e) => e[1])) };
    ds.funds.set(key, r);
  }
  return r;
}

export function getCtx(ds, p) {
  const chart = ds.chart(p.chartTf);
  const mk = p.chartTf + "_" + p.htf;
  let map = ds.maps.get(mk);
  if (!map) {
    map = buildMap(chart, ds.chart(p.htf), p.htf);
    ds.maps.set(mk, map);
  }
  const lines = p.tpMode === 2;
  const ck = lines
    ? ["L", p.htf, p.bLen, p.bKF, p.bKOut, p.bShort, p.bPow, p.bErLen, p.bErW, p.bMinM, p.bMaxM, p.bCap, p.bUpLen, p.bDnLen, p.bFar, p.bNear, p.bMomLen].join("|")
    : ["B", p.htf, p.bLen, p.bKF].join("|");
  let hs = ds.chan.get(ck);
  if (!hs) {
    hs = computeChannel(ds.chart(p.htf).c, p.bLen, p.bKF, lines ? p : null);
    ds.chan.set(ck, hs);
  }
  const per = p.slMode === 3 ? getPeriod(ds, p.chartTf, p.slPeriod) : null;
  const ext = p.slMode === 3 ? getExt(ds, p.chartTf, p.extLen) : null;
  const fund = getFunding(ds, p.fundingMode, p.fundingConstPct);
  return { chart, map, hs, per, ext, fund, base: ds.base, sub: getSub(ds, p.chartTf) };
}

function lowerBound(a, x) {
  let lo = 0, hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a[m] < x) lo = m + 1;
    else hi = m;
  }
  return lo;
}

// ---------------------------------------------------------------------------------------------------------------------
// Симуляция (исполнение по open следующего бара; внутри бара — по суб-барам базового ТФ при неоднозначности SL/TP)
// ---------------------------------------------------------------------------------------------------------------------
export function simulate(ctx, p, from, to, detail = false) {
  const { chart, map, hs, per, ext, fund, base, sub } = ctx;
  const hsP = p.spreadPct / 200;
  const hsl = hsP + p.slipPct / 100; // относительное ухудшение цены рыночной заявки
  const fT = p.takerPct / 100;
  const fM = p.makerPct / 100;
  const fTp = p.tpMaker ? fM : fT;
  const tpPen = p.tpMaker ? hsP : 0;
  const tick = p.tick;
  const showL = p.dir !== 2;
  const showS = p.dir !== 1;
  const usePartial = p.partialFrac > 0 && p.partialAt > 0;
  const MMR = 0.005;
  const rrArr = [p.rr1, p.rr2, p.rr3];
  const allocRaw = [p.pct1, p.pct2, p.pct3].slice(0, p.tpCount);
  const allocSum = allocRaw.reduce((a, b) => a + b, 0) || 1;
  const alloc = allocRaw.map((x) => x / allocSum);
  const beHours = p.beTimeHours * 3600000;
  const holdMs = p.maxHoldHours * 3600000;

  let bal = p.capital;
  let pos = 0, qty = 0, avg = 0, nEnt = 0, sl = NaN;
  let stage = 0, q0 = 0, rrTrade = false, R0 = 0, entry0 = 0, chT = NaN, beActive = false;
  let pendEntry = 0, pendSl = NaN, pendClose = false, armed = false, prevSt = 0;
  let tPnl = 0, tEntryTime = 0, tBalBefore = 0, tAvgFirst = 0, tEntries = 0, tFees = 0, tFund = 0, tFundUnit = 0;
  let fi = lowerBound(fund.t, chart.t[from]);

  let gp = 0, gl = 0, wins = 0, nTr = 0, longs = 0, shorts = 0, partC = 0;
  let liquidated = false, maxHold = 0, sumHold = 0, openAtEnd = false;
  let maxSlDist = 0, sumSlDist = 0, nSl = 0;
  let peak = p.capital, maxDD = 0;
  let costFees = 0, costFund = 0, costSpread = 0;
  const reasons = {};
  const tradeList = [];
  const equity = [];
  const step = Math.max(1, Math.floor((to - from) / 700));

  const nTargets = () => (rrTrade ? p.tpCount : usePartial ? 2 : 1);
  const tgtPrice = (k) => {
    if (rrTrade) return entry0 + pos * R0 * rrArr[k];
    if (k === 0 && usePartial) return avg * (1 + (pos * p.partialAt) / 100);
    if (p.tpMode === 2 && !Number.isNaN(chT)) return chT;
    return avg * (1 + (pos * p.tpPct) / 100);
  };

  const beLevel = () => {
    let x;
    if (p.beMode === 1) {
      const fu = Math.max(tFundUnit, 0);
      x = pos === 1 ? (avg * (1 + fT) + fu) / (1 - hsl - fT) : (avg * (1 - fT) - fu) / (1 + hsl + fT);
      x = pos === 1 ? x * (1 + p.beBufPct / 100) : x * (1 - p.beBufPct / 100);
    } else x = avg;
    return x + pos * p.beTicks * tick;
  };
  const applyBE = () => {
    const x = beLevel();
    if (Number.isNaN(sl) || (pos === 1 ? x > sl : x < sl)) sl = x;
    beActive = true;
  };

  const closeTrade = (tt, px, reason, rate) => {
    const pnl = qty * (px - avg) * pos;
    const fee = qty * px * rate;
    bal += pnl - fee;
    tPnl += pnl - fee;
    tFees += fee;
    costFees += fee;
    const hold = tt - tEntryTime;
    if (hold > maxHold) maxHold = hold;
    sumHold += hold;
    nTr++;
    if (tPnl > 0) {
      gp += tPnl;
      wins++;
    } else gl += -tPnl;
    if (pos === 1) longs++;
    else shorts++;
    reasons[reason] = (reasons[reason] || 0) + 1;
    if (detail) {
      tradeList.push({
        side: pos,
        entryTime: tEntryTime,
        exitTime: tt,
        entries: tEntries,
        avgEntry: tAvgFirst,
        exitPrice: px,
        pnl: tPnl,
        retPct: (tPnl / tBalBefore) * 100,
        fees: tFees,
        funding: tFund,
        holdH: hold / 3600000,
        reason,
        partial: stage > 0,
      });
    }
    pos = 0;
    qty = 0;
    nEnt = 0;
    sl = NaN;
    stage = 0;
    beActive = false;
    tPnl = 0;
  };

  const nextHit = (h, l) => {
    const pr = tgtPrice(stage);
    return pos === 1 ? h >= pr * (1 + tpPen) : l <= pr * (1 - tpPen);
  };

  // обработка выходов на одном (под)баре
  const barExits = (tt, o, h, l) => {
    const liqP = pos === 1 ? (qty * avg - bal) / (qty * (1 - MMR)) : (qty * avg + bal) / (qty * (1 + MMR));
    const liqHit = pos === 1 ? l <= liqP : h >= liqP;
    const slHit = !Number.isNaN(sl) && (pos === 1 ? l <= sl : h >= sl);
    const slBeforeLiq = slHit && (pos === 1 ? sl > liqP : sl < liqP);
    if (liqHit && !slBeforeLiq) {
      nTr++;
      gl += bal;
      if (pos === 1) longs++;
      else shorts++;
      reasons["Ликвидация"] = (reasons["Ликвидация"] || 0) + 1;
      if (detail)
        tradeList.push({ side: pos, entryTime: tEntryTime, exitTime: tt, entries: tEntries, avgEntry: tAvgFirst, exitPrice: liqP, pnl: -bal, retPct: -100, fees: tFees, funding: tFund, holdH: (tt - tEntryTime) / 3600000, reason: "Ликвидация", partial: stage > 0 });
      bal = 0;
      liquidated = true;
      pos = 0;
      return;
    }
    if (slHit) {
      const raw = pos === 1 ? Math.min(o, sl) : Math.max(o, sl);
      const fill = pos === 1 ? raw * (1 - hsl) : raw * (1 + hsl);
      costSpread += qty * raw * hsl;
      closeTrade(tt, fill, beActive ? "BE" : "SL", fT);
      return;
    }
    while (pos !== 0) {
      const k = stage;
      const nT = nTargets();
      const price = tgtPrice(k);
      const hit = pos === 1 ? h >= price * (1 + tpPen) : l <= price * (1 - tpPen);
      if (!hit) break;
      let fill;
      if (p.tpMaker) fill = pos === 1 ? Math.max(o, price) : Math.min(o, price);
      else {
        fill = pos === 1 ? price * (1 - hsl) : price * (1 + hsl);
        costSpread += qty * price * hsl;
      }
      if (k >= nT - 1) {
        closeTrade(tt, fill, "TP", fTp);
        return;
      }
      if (k === 0) q0 = qty;
      const q1 = rrTrade ? Math.min(qty, q0 * alloc[k]) : qty * p.partialFrac;
      const pnl = q1 * (fill - avg) * pos;
      const fee = q1 * fill * fTp;
      bal += pnl - fee;
      tPnl += pnl - fee;
      tFees += fee;
      costFees += fee;
      qty -= q1;
      stage++;
      partC++;
      if (p.beAfter > 0 && stage >= p.beAfter) applyBE();
    }
  };

  for (let i = from; i < to; i++) {
    const tBar = chart.t[i];
    const o = chart.o[i];
    const h = chart.h[i];
    const l = chart.l[i];
    const c = chart.c[i];

    // 0. фандинг
    while (fi < fund.t.length && fund.t[fi] <= tBar) {
      if (pos !== 0 && fund.t[fi] > tEntryTime) {
        const rate = fund.r[fi];
        const pay = pos * rate * qty * o;
        bal -= pay;
        tPnl -= pay;
        tFund += pay;
        costFund += pay;
        tFundUnit += pos * rate * o;
      }
      fi++;
    }

    // 1. закрытие по смене режима / по времени (рынок по open)
    if (pos !== 0 && (pendClose || (holdMs > 0 && tBar - tEntryTime >= holdMs))) {
      const reason = pendClose ? "Режим" : "Время";
      const fill = pos === 1 ? o * (1 - hsl) : o * (1 + hsl);
      costSpread += qty * o * hsl;
      closeTrade(tBar, fill, reason, fT);
    }
    pendClose = false;

    // 2. перенос в безубыток по времени в сделке
    if (pos !== 0 && beHours > 0 && !beActive && tBar - tEntryTime >= beHours) {
      const x = beLevel();
      if (pos === 1 ? o > x : o < x) applyBE();
    }

    // 3. исполнение входа по open
    if (pendEntry !== 0) {
      const side = pendEntry;
      const px = side === 1 ? o * (1 + hsl) : o * (1 - hsl);
      const q = (bal * (p.riskPct / 100) * p.leverage) / px;
      if (bal > 0 && q > 0 && (pos === 0 || pos === side)) {
        const fee = q * px * fT;
        bal -= fee;
        costFees += fee;
        costSpread += q * o * hsl;
        if (pos === 0) {
          pos = side;
          qty = q;
          avg = px;
          entry0 = px;
          nEnt = 1;
          sl = pendSl;
          beActive = false;
          stage = 0;
          tFundUnit = 0;
          tFund = 0;
          tFees = fee;
          rrTrade = p.tpMode === 1 && !Number.isNaN(sl);
          R0 = Number.isNaN(sl) ? 0 : Math.abs(px - sl);
          if (p.tpMode === 2) {
            const lv = side === 1 ? hs.pHi[map[i]] : hs.pLo[map[i]];
            chT = (side === 1 ? lv > px * (1 + 3 * hsl) : lv < px * (1 - 3 * hsl)) ? lv : NaN;
          } else chT = NaN;
          if (!Number.isNaN(sl)) {
            const d = (Math.abs(px - sl) / px) * 100;
            if (d > maxSlDist) maxSlDist = d;
            sumSlDist += d;
            nSl++;
          }
          tPnl = -fee;
          tEntryTime = tBar;
          tBalBefore = bal + fee;
          tAvgFirst = px;
          tEntries = 1;
        } else {
          avg = (avg * qty + px * q) / (qty + q);
          qty += q;
          nEnt++;
          tEntries++;
          tPnl -= fee;
          tFees += fee;
        }
      }
      pendEntry = 0;
    }

    // 4. выходы внутри бара
    if (pos !== 0) {
      let useSub = false;
      if (sub !== null && !Number.isNaN(sl)) {
        const slHit0 = pos === 1 ? l <= sl : h >= sl;
        if (slHit0 && nextHit(h, l)) useSub = true;
      }
      if (useSub && sub[i + 1] > sub[i]) {
        const a = sub[i];
        const b = sub[i + 1];
        for (let k = a; k < b && pos !== 0; k++) barExits(base.t[k], base.o[k], base.h[k], base.l[k]);
      } else barExits(tBar, o, h, l);
      if (liquidated) break;
    }

    // 5. сигналы по закрытию бара
    const hi = map[i];
    const st = hs.st[hi];
    const mid = hs.mid[hi];
    const sd = hs.sd[hi];
    const dataOk = !Number.isNaN(mid) && !Number.isNaN(sd) && sd > 0;
    const flipNow = dataOk && st !== 0 && st !== prevSt;
    if (st !== prevSt) armed = false;
    prevSt = st;
    const zDir = dataOk ? st * ((Math.log(c) - mid) / sd) : NaN;
    const canAdd = stage === 0 && nEnt < p.maxEntries;
    let sig = 0;
    if (dataOk && st !== 0) {
      if (p.entryMode === 0) {
        const inZone = zDir >= p.bKPb && zDir <= p.bZMax;
        if (inZone && armed && canAdd) {
          sig = st;
          armed = false;
        } else if (zDir > p.bZMax) armed = true;
      } else if (p.entryMode === 1) {
        if (canAdd && !flipNow) {
          if (st === 1) {
            const pb = Math.exp(mid + p.bKPb * sd);
            if (l <= pb && c > pb && (!p.confirm || c > o)) sig = 1;
          } else {
            const pb = Math.exp(mid - p.bKPb * sd);
            if (h >= pb && c < pb && (!p.confirm || c < o)) sig = -1;
          }
        }
      } else if (flipNow && pos === 0) {
        if (!p.confirm || (st === 1 ? c > o : c < o)) sig = st;
      }
    }
    if (sig === 1 && (!showL || pos < 0)) sig = 0;
    if (sig === -1 && (!showS || pos > 0)) sig = 0;
    if (sig !== 0) {
      let slv = NaN;
      let ok = true;
      if (pos === 0 && p.slMode !== 2) {
        if (p.slMode === 3) {
          const buf = p.slBufTicks * tick;
          if (sig === 1) slv = Math.min(Math.min(per.lo[i], ext.ll[i]) - buf, c * (1 - p.slMinPct / 100));
          else slv = Math.max(Math.max(per.hi[i], ext.hh[i]) + buf, c * (1 + p.slMinPct / 100));
        } else {
          const refZ = p.slMode === 1 ? 0 : p.bKPb;
          if (sig === 1) slv = Math.min(Math.exp(mid + (refZ - p.slBuf) * sd), c * (1 - p.slMinPct / 100));
          else slv = Math.max(Math.exp(mid - (refZ - p.slBuf) * sd), c * (1 + p.slMinPct / 100));
        }
        if ((Math.abs(c - slv) / c) * 100 > p.slMaxPct) ok = false;
      }
      if (ok) {
        pendEntry = sig;
        if (pos === 0) pendSl = slv;
      }
    }
    if (p.exFlip && pos !== 0 && ((pos === 1 && st === -1) || (pos === -1 && st === 1))) pendClose = true;

    // 6. эквити и просадка (по худшей цене внутри бара)
    let eq = bal;
    let eqW = bal;
    if (pos !== 0) {
      eq += qty * (c - avg) * pos;
      eqW += qty * ((pos === 1 ? l : h) - avg) * pos;
    }
    if (eq > peak) peak = eq;
    const dd = peak > 0 ? ((peak - Math.min(eq, eqW)) / peak) * 100 : 0;
    if (dd > maxDD) maxDD = dd;
    if (detail && (i - from) % step === 0) equity.push([tBar, eq]);
  }

  const last = to - 1;
  if (pos !== 0 && !liquidated && last >= from) {
    openAtEnd = true;
    const px = pos === 1 ? chart.c[last] * (1 - hsl) : chart.c[last] * (1 + hsl);
    closeTrade(chart.t[last], px, "Открыта", fT);
    if (detail) equity.push([chart.t[last], bal]);
  } else if (detail && last >= from) equity.push([chart.t[last], bal]);

  const years = Math.max((chart.t[Math.max(last, from)] - chart.t[from]) / MS_YEAR, 1 / 365);
  const lg = Math.log(Math.max(bal / p.capital, 1e-4));
  const pf = gl > 0 ? gp / gl : gp > 0 ? 999 : 0;
  return {
    trades: nTr,
    wins,
    winRate: nTr > 0 ? (wins / nTr) * 100 : 0,
    pf,
    netProfit: bal - p.capital,
    retPct: ((bal - p.capital) / p.capital) * 100,
    finalBalance: bal,
    maxDD,
    avgTrade: nTr > 0 ? (gp - gl) / nTr : 0,
    longs,
    shorts,
    reasons,
    partialCount: partC,
    liquidated,
    maxHoldH: maxHold / 3600000,
    avgHoldH: nTr > 0 ? sumHold / nTr / 3600000 : 0,
    openAtEnd,
    maxSlDist,
    avgSlDist: nSl > 0 ? sumSlDist / nSl : 0,
    costFees,
    costFund,
    costSpread,
    years,
    cagr: (Math.exp(lg / years) - 1) * 100,
    lgYear: lg / years,
    calmar: lg / years / (0.05 + maxDD / 100),
    tradeList: detail ? tradeList : undefined,
    equity: detail ? equity : undefined,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Оценка и скоринг
// ---------------------------------------------------------------------------------------------------------------------
function segScore(r) {
  return r.lgYear / (0.08 + r.maxDD / 100);
}
function conf(n) {
  return 1 - 1 / Math.sqrt(1 + n / 2);
}

export function evaluate(ds, p, cfg, withFull) {
  const ctx = getCtx(ds, p);
  const n = ctx.chart.n;
  const cut = Math.floor(n * cfg.split);
  const train = simulate(ctx, p, 0, cut, false);
  if (train.liquidated || train.trades < cfg.minTradesTrain || train.maxDD > cfg.maxDD) return { p, train, score: -1e9 };
  const test = simulate(ctx, p, cut, n, false);
  if (test.liquidated || test.trades < cfg.minTradesTest || test.maxDD > cfg.maxDD) return { p, train, test, score: -1e9 };
  let score;
  const tr = train.trades + test.trades;
  if (cfg.objective === "profit") score = ((train.lgYear + test.lgYear) / 2) * conf(tr) * (train.lgYear > 0 && test.lgYear > 0 ? 1 : 0.2) - 0.0005 * Math.max(train.maxDD, test.maxDD);
  else if (cfg.objective === "calmar") score = ((train.lgYear + test.lgYear) / 2 / (0.08 + Math.max(train.maxDD, test.maxDD) / 100)) * conf(tr);
  else score = Math.min(segScore(train), segScore(test)) * conf(Math.min(train.trades, test.trades * 2.3));
  const out = { p, train, test, score };
  if (withFull) out.full = simulate(ctx, p, 0, n, false);
  return out;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// task: { mode: 'stop'|'free', chartTf, seed, budget, userCfg, cfg, seeds:[params], deadline }
export function runSearch(ds, task, onProgress) {
  const cfg = { ...DEFAULT_CFG, ...(task.cfg || {}) };
  const rand = rng(task.seed || 1);
  const base0 = { ...buildBase(task.userCfg), chartTf: task.chartTf };
  const space = buildSpace(task.userCfg, task.mode, cfg);
  const budget = task.budget || DEPTH_BUDGET[cfg.depth] || 4000;
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const seen = new Set();
  const pool = [];
  const POOL = 40;
  let done = 0;
  let valid = 0;
  const t0 = Date.now();
  let lastReport = 0;

  const tryEval = (raw) => {
    const p = normalize(raw, task.mode, ds);
    const key = JSON.stringify(p);
    if (seen.has(key)) return null;
    seen.add(key);
    const r = evaluate(ds, p, cfg, false);
    done++;
    if (r.score > -1e8) {
      valid++;
      pool.push(r);
      pool.sort((a, b) => b.score - a.score);
      if (pool.length > POOL) pool.length = POOL;
    }
    const now = Date.now();
    if (now - lastReport > 800) {
      lastReport = now;
      onProgress && onProgress({ done, total: budget, valid, best: pool.length ? pool[0].score : null });
    }
    return r;
  };
  const randomP = () => {
    const p = { ...base0 };
    for (const s of space) p[s.key] = pick(s.values);
    return p;
  };
  const timeUp = () => task.deadline && Date.now() > task.deadline;

  for (const s of task.seeds || []) tryEval({ ...base0, ...s, chartTf: task.chartTf });
  tryEval({ ...base0 });
  const n1 = Math.floor(budget * 0.5);
  while (done < n1 && !timeUp()) tryEval(randomP());
  let stale = 0;
  while (done < budget && !timeUp()) {
    if (pool.length < 3 || rand() < 0.08) {
      tryEval(randomP());
      continue;
    }
    const parent = pool[Math.floor(Math.pow(rand(), 2) * pool.length)].p;
    const child = { ...parent };
    const k = 1 + Math.floor(rand() * 3);
    for (let j = 0; j < k; j++) {
      const s = pick(space);
      const idx = s.values.indexOf(child[s.key]);
      if (idx < 0 || rand() < 0.15) child[s.key] = pick(s.values);
      else {
        const dlt = (rand() < 0.5 ? -1 : 1) * (1 + (rand() < 0.3 ? 1 : 0));
        child[s.key] = s.values[Math.max(0, Math.min(s.values.length - 1, idx + dlt))];
      }
    }
    const r = tryEval(child);
    if (r === null) {
      stale++;
      if (stale > 200) {
        tryEval(randomP());
        stale = 0;
      }
    }
  }
  onProgress && onProgress({ done, total: budget, valid, best: pool.length ? pool[0].score : null, final: true });
  const out = pool.slice(0, 15).map((r) => evaluate(ds, r.p, cfg, true));
  return { mode: task.mode, chartTf: task.chartTf, evaluated: done, valid, seconds: (Date.now() - t0) / 1000, results: out.filter((r) => r.full) };
}

// Один прогон с подробностями (сделки, эквити) для выбранного набора параметров
export function runDetail(ds, params, cfg0) {
  const cfg = { ...DEFAULT_CFG, ...(cfg0 || {}) };
  const p = normalize({ ...defaults(), ...params }, null, ds);
  const ctx = getCtx(ds, p);
  const n = ctx.chart.n;
  const cut = Math.floor(n * cfg.split);
  const full = simulate(ctx, p, 0, n, true);
  const train = simulate(ctx, p, 0, cut, false);
  const test = simulate(ctx, p, cut, n, false);
  return { params: p, full, train, test, splitTime: ctx.chart.t[cut], bars: n };
}

export function describe() {
  return { defs: PARAM_DEFS, groups: GROUPS, cfg: DEFAULT_CFG, depthBudget: DEPTH_BUDGET, depthTier: DEPTH_TIER };
}
