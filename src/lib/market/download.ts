import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { datasets } from "@/db/schema";
import { feedById, type Bar } from "./feeds";

export const DATA_DIR = path.join(process.cwd(), "data", "datasets");
export const binPath = (id: number) => path.join(DATA_DIR, `${id}.bin`);
export const fundPath = (id: number) => path.join(DATA_DIR, `${id}.fund.json`);

export interface DownloadSpec {
  name: string;
  cls: string;
  symbolKey: string;
  baseMin: number;
  feeds: { feed: string; symbol: string }[]; // по приоритету
  years: number; // 0 = максимально возможная история
  withFunding: boolean;
  mergeInto?: number;
}

interface Series {
  label: string;
  t: Float64Array;
  o: Float64Array;
  h: Float64Array;
  l: Float64Array;
  c: Float64Array;
}

export interface SourceInfo {
  feed: string;
  label: string;
  symbol: string;
  status: "pending" | "loading" | "done" | "error" | "existing";
  bars: number;
  used: number;
  from: number | null;
  to: number | null;
  scale: number;
  error?: string;
}

const g = globalThis as typeof globalThis & { __cancelDl?: Set<number> };
const cancelled = (g.__cancelDl ??= new Set<number>());
export const cancelDownload = (id: number) => cancelled.add(id);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function toSeries(label: string, bars: Bar[]): Series {
  const n = bars.length;
  const s: Series = { label, t: new Float64Array(n), o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n) };
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    s.t[i] = b[0];
    s.o[i] = b[1];
    s.h[i] = b[2];
    s.l[i] = b[3];
    s.c[i] = b[4];
  }
  return s;
}

function aggregateBars(bars: Bar[], minutes: number): Bar[] {
  const ms = minutes * 60000;
  const out: Bar[] = [];
  let key = NaN;
  for (const b of bars) {
    const k = Math.floor(b[0] / ms);
    if (k !== key) {
      key = k;
      out.push([k * ms, b[1], b[2], b[3], b[4]]);
    } else {
      const o = out[out.length - 1];
      if (b[2] > o[2]) o[2] = b[2];
      if (b[3] < o[3]) o[3] = b[3];
      o[4] = b[4];
    }
  }
  return out;
}

export function readSeries(id: number, n: number): Series {
  const buf = fs.readFileSync(binPath(id));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const col = (i: number) => new Float64Array(ab, i * n * 8, n);
  return { label: "existing", t: col(0), o: col(1), h: col(2), l: col(3), c: col(4) };
}

// объединение: приоритетный источник сохраняется, пропуски и более раннюю историю добирают следующие (с поправкой на базис)
function mergeSeries(list: Series[], infos: SourceInfo[]): Series {
  let cur = list[0];
  infos[0].used = cur.t.length;
  for (let k = 1; k < list.length; k++) {
    const s = list[k];
    if (!s.t.length) continue;
    // масштаб по медиане отношения цен на пересечении
    const ratios: number[] = [];
    let i = 0;
    const stepSkip = Math.max(1, Math.floor(s.t.length / 3000));
    for (let j = 0; j < s.t.length; j += stepSkip) {
      while (i < cur.t.length && cur.t[i] < s.t[j]) i++;
      if (i < cur.t.length && cur.t[i] === s.t[j] && s.c[j] > 0) ratios.push(cur.c[i] / s.c[j]);
    }
    let scale = 1;
    if (ratios.length > 20) {
      ratios.sort((a, b) => a - b);
      scale = ratios[Math.floor(ratios.length / 2)];
    } else if (cur.t.length) {
      // нет пересечения: сшиваем по ближайшей границе
      const first = cur.t[0];
      const last = cur.t[cur.t.length - 1];
      const sLast = s.t[s.t.length - 1];
      const sFirst = s.t[0];
      if (sLast <= first && s.c[s.t.length - 1] > 0) scale = cur.c[0] / s.c[s.t.length - 1];
      else if (sFirst >= last && s.c[0] > 0) scale = cur.c[cur.t.length - 1] / s.c[0];
    }
    if (!Number.isFinite(scale) || Math.abs(scale - 1) > 0.25) scale = 1;
    infos[k].scale = scale;
    const n = cur.t.length + s.t.length;
    const out: Series = { label: cur.label, t: new Float64Array(n), o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n) };
    let a = 0, b = 0, m = 0, used = 0;
    while (a < cur.t.length || b < s.t.length) {
      const takeCur = b >= s.t.length || (a < cur.t.length && cur.t[a] <= s.t[b]);
      if (takeCur) {
        if (b < s.t.length && cur.t[a] === s.t[b]) b++;
        out.t[m] = cur.t[a];
        out.o[m] = cur.o[a];
        out.h[m] = cur.h[a];
        out.l[m] = cur.l[a];
        out.c[m] = cur.c[a];
        a++;
      } else {
        out.t[m] = s.t[b];
        out.o[m] = s.o[b] * scale;
        out.h[m] = s.h[b] * scale;
        out.l[m] = s.l[b] * scale;
        out.c[m] = s.c[b] * scale;
        b++;
        used++;
      }
      m++;
    }
    infos[k].used = used;
    cur = { label: cur.label, t: out.t.slice(0, m), o: out.o.slice(0, m), h: out.h.slice(0, m), l: out.l.slice(0, m), c: out.c.slice(0, m) };
  }
  return cur;
}

export async function runDownload(id: number, spec: DownloadSpec) {
  const ms = spec.baseMin * 60000;
  const toMs = Math.floor(Date.now() / ms) * ms;
  const fromMs = spec.years > 0 ? toMs - spec.years * 365.25 * 86400000 : 0;
  const infos: SourceInfo[] = [];
  const series: (Series | null)[] = [];
  let lastSave = 0;

  const save = async (patch: Partial<typeof datasets.$inferInsert>, force = false) => {
    const now = Date.now();
    if (!force && now - lastSave < 1200) return;
    lastSave = now;
    try {
      await db.update(datasets).set({ sources: infos, ...patch }).where(eq(datasets.id, id));
    } catch (e) {
      console.error("dataset save", e);
    }
  };

  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (spec.mergeInto) {
      const [old] = await db.select().from(datasets).where(eq(datasets.id, spec.mergeInto));
      if (old && old.bars > 0 && old.baseMin === spec.baseMin) {
        const s = readSeries(old.id, old.bars);
        series.push(s);
        infos.push({ feed: "existing", label: `Существующий набор «${old.name}»`, symbol: old.symbolKey, status: "existing", bars: old.bars, used: old.bars, from: old.fromTs, to: old.toTs, scale: 1 });
      }
    }
    const first = infos.length;
    for (const f of spec.feeds) {
      const feed = feedById(f.feed);
      infos.push({ feed: f.feed, label: feed?.label ?? f.feed, symbol: f.symbol, status: "pending", bars: 0, used: 0, from: null, to: null, scale: 1 });
      series.push(null);
    }
    await save({ message: "Запуск загрузки…" }, true);

    await Promise.all(
      spec.feeds.map(async (f, idx) => {
        const slot = first + idx;
        const info = infos[slot];
        const feed = feedById(f.feed);
        if (!feed) {
          info.status = "error";
          info.error = "Неизвестный источник";
          return;
        }
        info.status = "loading";
        const chunks: Bar[][] = [];
        let end = toMs;
        let count = 0;
        const ivFetch = feed.minuteDeep && spec.baseMin > 1 ? 1 : spec.baseMin;
        let emptyJumps = 0;
        try {
          for (let guard = 0; guard < 60000 && end > fromMs; guard++) {
            if (cancelled.has(id)) throw new Error("cancelled");
            let bars: Bar[] = [];
            let failure: unknown = null;
            for (let attempt = 0; attempt < 7; attempt++) {
              try {
                bars = await feed.page(f.symbol, ivFetch, end);
                failure = null;
                break;
              } catch (e) {
                failure = e;
                await sleep(1500 * (attempt + 1)); // лимиты запросов: ждём и повторяем
              }
            }
            if (failure) {
              if (count === 0) throw failure;
              info.error = "Остановлено: " + (failure instanceof Error ? failure.message : String(failure));
              break;
            }
            if (!bars.length) {
              // пустая страница: возможен пропуск в истории — пробуем перепрыгнуть, затем считаем историю законченной
              if (count > 0 && emptyJumps < 3) {
                emptyJumps++;
                end -= feed.maxPerPage * ivFetch * 60000;
                await sleep(feed.delayMs);
                continue;
              }
              break;
            }
            emptyJumps = 0;
            chunks.push(bars);
            count += bars.length;
            info.bars = count;
            info.from = bars[0][0];
            if (info.to === null) info.to = bars[bars.length - 1][0];
            if (bars[0][0] >= end) break;
            end = bars[0][0];
            const frac = fromMs > 0 ? Math.min(1, (toMs - end) / (toMs - fromMs)) : 0;
            await save({ message: `${feed.label}: ${count.toLocaleString("ru-RU")} свечей, до ${new Date(end).toISOString().slice(0, 10)}`, progress: fromMs > 0 ? frac * 0.9 : Math.min(0.9, count / 3_000_000) });
            await sleep(feed.delayMs);
          }
          const flat: Bar[] = [];
          for (let k = chunks.length - 1; k >= 0; k--) for (const b of chunks[k]) if (b[0] >= fromMs) flat.push(b);
          // строго возрастающее время
          const clean: Bar[] = [];
          for (const b of flat) {
            const prev = clean[clean.length - 1];
            if (!prev || b[0] > prev[0]) clean.push(b);
          }
          const fin = ivFetch !== spec.baseMin ? aggregateBars(clean, spec.baseMin) : clean;
          series[slot] = toSeries(feed.label, fin);
          info.bars = fin.length;
          info.from = fin.length ? fin[0][0] : null;
          info.to = fin.length ? fin[fin.length - 1][0] : null;
          info.status = fin.length ? "done" : "error";
          if (!fin.length) info.error = info.error ?? "Источник не вернул свечей для этого символа/интервала";
        } catch (e) {
          info.status = "error";
          info.error = e instanceof Error ? e.message : String(e);
        }
      }),
    );
    if (cancelled.has(id)) throw new Error("Загрузка отменена");

    const okIdx = series.map((s, i) => (s && s.t.length ? i : -1)).filter((i) => i >= 0);
    if (!okIdx.length) throw new Error("Ни один источник не вернул данных. " + infos.map((x) => `${x.label}: ${x.error ?? "пусто"}`).join("; "));
    await save({ message: "Объединение источников…", progress: 0.92 }, true);
    const merged = mergeSeries(
      okIdx.map((i) => series[i]!),
      okIdx.map((i) => infos[i]),
    );
    const n = merged.t.length;
    // санитарная проверка свечей
    let gaps = 0;
    for (let i = 0; i < n; i++) {
      if (merged.h[i] < merged.l[i]) {
        const x = merged.h[i];
        merged.h[i] = merged.l[i];
        merged.l[i] = x;
      }
      merged.h[i] = Math.max(merged.h[i], merged.o[i], merged.c[i]);
      merged.l[i] = Math.min(merged.l[i], merged.o[i], merged.c[i]);
      if (i > 0 && merged.t[i] - merged.t[i - 1] > ms * 1.5) gaps++;
    }
    const all = new Float64Array(n * 5);
    all.set(merged.t, 0);
    all.set(merged.o, n);
    all.set(merged.h, n * 2);
    all.set(merged.l, n * 3);
    all.set(merged.c, n * 4);
    fs.writeFileSync(binPath(id), Buffer.from(all.buffer, all.byteOffset, all.byteLength));

    let fundingPoints = 0;
    if (spec.withFunding) {
      await save({ message: "Загрузка истории фандинга…", progress: 0.96 }, true);
      for (const f of spec.feeds) {
        const feed = feedById(f.feed);
        if (!feed?.funding) continue;
        try {
          const pts = await feed.funding(f.symbol, merged.t[0], merged.t[n - 1]);
          if (pts.length) {
            pts.sort((a, b) => a[0] - b[0]);
            const lo = merged.t[0] - 86400000;
            for (let k = pts.length - 1; k >= 0; k--) if (pts[k][0] < lo) pts.splice(k, 1);
            const t: number[] = [];
            const r: number[] = [];
            for (const p of pts) {
              if (t.length && p[0] <= t[t.length - 1]) continue;
              t.push(p[0]);
              r.push(p[1]);
            }
            fs.writeFileSync(fundPath(id), JSON.stringify({ t, r, source: feed.label }));
            fundingPoints = t.length;
            break;
          }
        } catch (e) {
          console.error("funding", e);
        }
      }
    }
    await save(
      { status: "ready", progress: 1, message: `Готово: ${n.toLocaleString("ru-RU")} свечей`, bars: n, fromTs: merged.t[0], toTs: merged.t[n - 1], fundingPoints, gaps },
      true,
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await save({ status: "error", message: msg }, true);
  } finally {
    cancelled.delete(id);
  }
}

export function removeDatasetFiles(id: number) {
  for (const p of [binPath(id), fundPath(id)]) {
    try {
      fs.unlinkSync(p);
    } catch {
      /* ignore */
    }
  }
}
