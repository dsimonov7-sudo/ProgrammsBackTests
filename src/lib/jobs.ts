import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { datasets, jobs } from "@/db/schema";
import { binPath, fundPath } from "@/lib/market/download";

const ENGINE_DIR = path.join(process.cwd(), "engine");
const WORKER_FILE = path.join(ENGINE_DIR, "worker.mjs");
const CORE_FILE = path.join(ENGINE_DIR, "core.mjs");

const g = globalThis as typeof globalThis & {
  __active?: Set<string>;
  __jobCtl?: Map<number, { cancel: () => void }>;
  __dsCache?: Map<number, LoadedDs>;
};
export const activeSet = (g.__active ??= new Set<string>());
const jobCtl = (g.__jobCtl ??= new Map());
const dsCache = (g.__dsCache ??= new Map());

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function engine(): Promise<any> {
  return await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(CORE_FILE).href);
}

export interface LoadedDs {
  id: number;
  n: number;
  baseMin: number;
  sab: SharedArrayBuffer;
  funding: { t: number[]; r: number[] };
  stamp: string;
  name: string;
  fromTs: number;
  toTs: number;
}

export async function loadDataset(id: number): Promise<LoadedDs> {
  const [row] = await db.select().from(datasets).where(eq(datasets.id, id));
  if (!row || row.status !== "ready" || row.bars < 100) throw new Error("Набор данных не готов");
  const stamp = `${row.bars}_${row.toTs}_${row.fundingPoints}`;
  const c = dsCache.get(id);
  if (c && c.stamp === stamp) return c;
  const buf = fs.readFileSync(binPath(id));
  const sab = new SharedArrayBuffer(buf.length);
  new Uint8Array(sab).set(buf);
  let funding = { t: [] as number[], r: [] as number[] };
  try {
    if (fs.existsSync(fundPath(id))) funding = JSON.parse(fs.readFileSync(fundPath(id), "utf8"));
  } catch {
    /* ignore */
  }
  const ds: LoadedDs = { id, n: row.bars, baseMin: row.baseMin, sab, funding, stamp, name: row.name, fromTs: row.fromTs ?? 0, toTs: row.toTs ?? 0 };
  dsCache.set(id, ds);
  while (dsCache.size > 2) dsCache.delete(dsCache.keys().next().value as number);
  return ds;
}

export function dropDatasetCache(id: number) {
  dsCache.delete(id);
}

function spawn(ds: LoadedDs): Promise<Worker> {
  return new Promise((resolve, reject) => {
    const w = new Worker(WORKER_FILE);
    const onErr = (e: Error) => reject(e);
    w.once("error", onErr);
    w.on("message", function ready(m: any) {
      if (m.type === "ready") {
        w.off("message", ready);
        w.off("error", onErr);
        resolve(w);
      }
    });
    w.postMessage({ type: "init", sab: ds.sab, n: ds.n, baseMin: ds.baseMin, funding: ds.funding });
  });
}

let reqId = 1;
function call(w: Worker, msg: any, onProgress?: (m: any) => void): Promise<any> {
  const id = reqId++;
  return new Promise((resolve, reject) => {
    const onMsg = (m: any) => {
      if (m.id !== id) return;
      if (m.type === "progress") onProgress?.(m);
      else if (m.type === "done" || m.type === "detail") {
        w.off("message", onMsg);
        w.off("error", onErr);
        resolve(m.res);
      } else if (m.type === "error") {
        w.off("message", onMsg);
        w.off("error", onErr);
        reject(new Error(m.error));
      }
    };
    const onErr = (e: Error) => {
      w.off("message", onMsg);
      reject(e);
    };
    const onExit = () => {
      w.off("message", onMsg);
      reject(new Error("cancelled"));
    };
    w.on("message", onMsg);
    w.once("error", onErr);
    w.once("exit", onExit);
    w.postMessage({ ...msg, id });
  });
}

export async function runDetail(datasetId: number, params: Record<string, unknown>, cfg: Record<string, unknown>) {
  const ds = await loadDataset(datasetId);
  const w = await spawn(ds);
  try {
    return await call(w, { type: "detail", params, cfg });
  } finally {
    await w.terminate();
  }
}

export interface OptConfig {
  datasetId: number;
  title?: string;
  variants: ("stop" | "free")[];
  chartTfs: number[];
  cfg: Record<string, any>;
  userCfg: { params: Record<string, any> };
  seeds?: Record<string, any>[];
}

async function patchJob(id: number, patch: Partial<typeof jobs.$inferInsert>) {
  try {
    await db.update(jobs).set(patch).where(eq(jobs.id, id));
  } catch (e) {
    console.error("job patch", e);
  }
}

export async function runOptimization(jobId: number, conf: OptConfig) {
  const workers: Worker[] = [];
  let cancelled = false;
  jobCtl.set(jobId, {
    cancel: () => {
      cancelled = true;
      for (const w of workers) void w.terminate();
    },
  });
  try {
    const E = await engine();
    const ds = await loadDataset(conf.datasetId);
    const tfs = conf.chartTfs.filter((t) => t >= ds.baseMin && t % ds.baseMin === 0);
    if (!tfs.length) throw new Error(`Выбранные таймфреймы несовместимы с базовым интервалом набора (${ds.baseMin} мин)`);
    const cfg = { ...E.DEFAULT_CFG, ...conf.cfg };
    const total = cfg.budget || E.describe().depthBudget[cfg.depth] || 4000;
    const nW = Math.max(1, Math.min(4, os.cpus().length - 1, 4));
    type Task = { key: string; mode: string; tf: number; seed: number; frac: number; running: boolean; done: boolean };
    const tasks: Task[] = [];
    for (const mode of conf.variants) for (const tf of tfs) for (let s = 0; s < nW; s++) tasks.push({ key: `${mode}_${tf}`, mode, tf, seed: 1000 + s * 7919 + tf, frac: 0, running: false, done: false });
    const rounds = Math.ceil(tasks.length / nW);
    const perTaskMs = ((cfg.timeLimitSec || 420) * 1000) / rounds;
    for (let i = 0; i < nW; i++) workers.push(await spawn(ds));
    const groups = new Map<string, any[]>();
    const stats = new Map<string, { evaluated: number; valid: number }>();
    let queue = 0;
    let lastSave = 0;
    const report = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastSave < 1500) return;
      lastSave = now;
      const prog = tasks.reduce((a, t) => a + (t.done ? 1 : t.frac), 0) / tasks.length;
      const running = tasks.filter((t) => t.running).map((t) => `${t.mode === "stop" ? "со стопом" : "без стопа"} ${t.tf}м`);
      await patchJob(jobId, { progress: Math.min(0.99, prog), message: running.length ? `Перебор: ${[...new Set(running)].join(", ")}` : "Подготовка…" });
    };
    await Promise.all(
      workers.map(async (w) => {
        while (!cancelled) {
          const t = tasks[queue++];
          if (!t) break;
          t.running = true;
          const res = await call(
            w,
            { type: "task", task: { mode: t.mode, chartTf: t.tf, seed: t.seed, budget: Math.ceil(total / nW), userCfg: conf.userCfg, cfg, seeds: conf.seeds ?? [], deadline: Date.now() + perTaskMs } },
            (m) => {
              t.frac = Math.min(0.999, m.done / Math.max(1, m.total));
              void report();
            },
          );
          t.running = false;
          t.done = true;
          const arr = groups.get(t.key) ?? [];
          arr.push(...res.results);
          groups.set(t.key, arr);
          const st = stats.get(t.key) ?? { evaluated: 0, valid: 0 };
          st.evaluated += res.evaluated;
          st.valid += res.valid;
          stats.set(t.key, st);
          await report(true);
        }
      }),
    );
    if (cancelled) throw new Error("cancelled");
    const out: any[] = [];
    for (const [key, arr] of groups) {
      const [mode, tf] = key.split("_");
      const seen = new Set<string>();
      const uniq = arr
        .sort((a, b) => b.score - a.score)
        .filter((r) => {
          const sig = `${r.full.trades}|${r.full.netProfit.toFixed(2)}|${r.full.maxDD.toFixed(2)}`;
          if (seen.has(sig)) return false;
          seen.add(sig);
          return true;
        })
        .slice(0, 10)
        .map((r) => ({ params: r.p, score: r.score, train: r.train, test: r.test, full: r.full }));
      out.push({ mode, chartTf: Number(tf), ...(stats.get(key) ?? { evaluated: 0, valid: 0 }), results: uniq });
    }
    out.sort((a, b) => (a.mode === b.mode ? a.chartTf - b.chartTf : a.mode < b.mode ? 1 : -1));
    await patchJob(jobId, { status: "done", progress: 1, message: "Готово", results: { groups: out, finishedAt: Date.now() }, finishedAt: new Date() });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === "cancelled" || cancelled) await patchJob(jobId, { status: "cancelled", message: "Остановлено пользователем", finishedAt: new Date() });
    else await patchJob(jobId, { status: "error", message: msg, finishedAt: new Date() });
  } finally {
    for (const w of workers) void w.terminate();
    jobCtl.delete(jobId);
    activeSet.delete(`job:${jobId}`);
  }
}

export function cancelJob(id: number) {
  jobCtl.get(id)?.cancel();
}

// помечает «зависшие» после перезапуска сервера задачи
export async function reapStale() {
  try {
    const fresh = (d: Date) => Date.now() - new Date(d).getTime() < 30000;
    const rows = await db.select({ id: jobs.id, status: jobs.status, at: jobs.createdAt }).from(jobs);
    for (const r of rows) if (r.status === "running" && !activeSet.has(`job:${r.id}`) && !fresh(r.at)) await patchJob(r.id, { status: "error", message: "Прервано перезапуском сервера" });
    const ds = await db.select({ id: datasets.id, status: datasets.status, at: datasets.createdAt }).from(datasets);
    for (const r of ds) if (r.status === "downloading" && !activeSet.has(`dl:${r.id}`) && !fresh(r.at)) await db.update(datasets).set({ status: "error", message: "Загрузка прервана перезапуском сервера" }).where(eq(datasets.id, r.id));
  } catch (e) {
    console.error("reap", e);
  }
}
