"use client";
import { useEffect, useRef, type ReactNode } from "react";

export interface SourceInfo {
  feed: string;
  label: string;
  symbol: string;
  status: string;
  bars: number;
  used: number;
  from: number | null;
  to: number | null;
  scale: number;
  error?: string;
}
export interface Dataset {
  id: number;
  name: string;
  assetClass: string;
  symbolKey: string;
  baseMin: number;
  status: string;
  progress: number;
  message: string;
  sources: SourceInfo[];
  bars: number;
  fromTs: number | null;
  toTs: number | null;
  fundingPoints: number;
  gaps: number;
  createdAt: string;
}
export interface Metrics {
  trades: number;
  wins: number;
  winRate: number;
  pf: number;
  netProfit: number;
  retPct: number;
  finalBalance: number;
  maxDD: number;
  avgTrade: number;
  longs: number;
  shorts: number;
  reasons: Record<string, number>;
  liquidated: boolean;
  maxHoldH: number;
  avgHoldH: number;
  openAtEnd: boolean;
  maxSlDist: number;
  avgSlDist: number;
  costFees: number;
  costFund: number;
  costSpread: number;
  years: number;
  cagr: number;
  calmar: number;
  tradeList?: Trade[];
  equity?: [number, number][];
}
export interface Trade {
  side: number;
  entryTime: number;
  exitTime: number;
  entries: number;
  avgEntry: number;
  exitPrice: number;
  pnl: number;
  retPct: number;
  fees: number;
  funding: number;
  holdH: number;
  reason: string;
  partial: boolean;
}
export type Params = Record<string, number | boolean>;
export interface ResultRow {
  params: Params;
  score: number;
  train: Metrics;
  test: Metrics;
  full: Metrics;
}
export interface Group {
  mode: "stop" | "free";
  chartTf: number;
  evaluated: number;
  valid: number;
  results: ResultRow[];
}
export interface Job {
  id: number;
  datasetId: number;
  title: string;
  status: string;
  progress: number;
  message: string;
  createdAt: string;
  finishedAt: string | null;
  config?: Record<string, unknown>;
  results?: { groups: Group[] } | null;
}
export interface ParamDef {
  key: string;
  label: string;
  group: string;
  type: "int" | "float" | "bool" | "enum";
  def: number | boolean;
  min?: number;
  max?: number;
  step?: number;
  values?: number[];
  labels?: string[];
  tier: number;
  tip?: string;
}
export interface EngineInfo {
  defs: ParamDef[];
  groups: Record<string, string>;
  cfg: Record<string, number | string>;
  depthBudget: Record<string, number>;
  depthTier: Record<string, number>;
}

export async function api<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const opt: RequestInit = { ...init };
  if (init?.json !== undefined) {
    opt.method = opt.method ?? "POST";
    opt.headers = { "content-type": "application/json" };
    opt.body = JSON.stringify(init.json);
  }
  const r = await fetch(url, opt);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `Ошибка ${r.status}`);
  return j as T;
}

export function useInterval(fn: () => void, ms: number | null) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    if (ms === null) return;
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}

export const fmt = (x: number | null | undefined, d = 2) => (x === null || x === undefined || !Number.isFinite(x) ? "—" : x.toLocaleString("ru-RU", { minimumFractionDigits: d, maximumFractionDigits: d }));
export const fmtPct = (x: number | null | undefined, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? "—" : `${x > 0 ? "+" : ""}${fmt(x, d)}%`);
export const fmtDate = (t: number | null | undefined) => (t ? new Date(t).toISOString().slice(0, 10) : "—");
export const fmtDT = (t: number | null | undefined) => (t ? new Date(t).toISOString().slice(0, 16).replace("T", " ") : "—");

export function Card({ title, children, right, className = "" }: { title?: ReactNode; children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl border border-slate-700/60 bg-slate-900/70 p-4 shadow-lg ${className}`}>
      {(title || right) && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-300">{title}</h2>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Btn({ children, onClick, disabled, kind = "primary", className = "", title }: { children: ReactNode; onClick?: () => void; disabled?: boolean; kind?: "primary" | "ghost" | "danger" | "ok"; className?: string; title?: string }) {
  const k = {
    primary: "bg-sky-600 hover:bg-sky-500 text-white",
    ok: "bg-emerald-600 hover:bg-emerald-500 text-white",
    ghost: "bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600",
    danger: "bg-rose-700 hover:bg-rose-600 text-white",
  }[kind];
  return (
    <button title={title} disabled={disabled} onClick={onClick} className={`rounded-md px-3 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${k} ${className}`}>
      {children}
    </button>
  );
}

export function Chip({ active, onClick, children, disabled }: { active?: boolean; onClick?: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button disabled={disabled} onClick={onClick} className={`rounded-full border px-3 py-1 text-xs transition disabled:opacity-30 ${active ? "border-sky-400 bg-sky-500/20 text-sky-200" : "border-slate-600 bg-slate-800 text-slate-300 hover:border-slate-400"}`}>
      {children}
    </button>
  );
}

export const inputCls = "w-full rounded-md border border-slate-600 bg-slate-950 px-2 py-1.5 text-sm text-slate-100 outline-none focus:border-sky-400";

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: "pos" | "neg" | "neutral" }) {
  const c = tone === "pos" ? "text-emerald-400" : tone === "neg" ? "text-rose-400" : "text-slate-100";
  return (
    <div className="rounded-lg bg-slate-950/70 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`text-base font-semibold ${c}`}>{value}</div>
    </div>
  );
}

export function EquityChart({ points, splitTime, height = 220 }: { points: [number, number][]; splitTime?: number; height?: number }) {
  if (!points || points.length < 2) return <div className="text-sm text-slate-400">Нет данных для графика</div>;
  const W = 900;
  const H = height;
  const pad = 36;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x0 = xs[0];
  const x1 = xs[xs.length - 1];
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const sx = (x: number) => pad + ((x - x0) / (x1 - x0 || 1)) * (W - pad - 8);
  const sy = (y: number) => H - 22 - ((y - y0) / (y1 - y0 || 1)) * (H - 22 - 10);
  const d = points.map((p, i) => `${i ? "L" : "M"}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join(" ");
  const area = `${d} L${sx(x1)},${H - 22} L${sx(x0)},${H - 22} Z`;
  const ticks = [y0, (y0 + y1) / 2, y1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-lg bg-slate-950">
      {ticks.map((t, i) => (
        <g key={i}>
          <line x1={pad} x2={W - 8} y1={sy(t)} y2={sy(t)} stroke="#1e293b" />
          <text x={4} y={sy(t) + 4} fontSize="10" fill="#94a3b8">
            {fmt(t, 0)}
          </text>
        </g>
      ))}
      <path d={area} fill="rgba(56,189,248,0.10)" />
      <path d={d} fill="none" stroke="#38bdf8" strokeWidth="1.5" />
      {splitTime && splitTime > x0 && splitTime < x1 && (
        <g>
          <line x1={sx(splitTime)} x2={sx(splitTime)} y1={6} y2={H - 22} stroke="#f59e0b" strokeDasharray="4 3" />
          <text x={sx(splitTime) + 4} y={16} fontSize="10" fill="#f59e0b">
            ← обучение | проверка (OOS) →
          </text>
        </g>
      )}
      <text x={pad} y={H - 6} fontSize="10" fill="#94a3b8">
        {fmtDate(x0)}
      </text>
      <text x={W - 70} y={H - 6} fontSize="10" fill="#94a3b8">
        {fmtDate(x1)}
      </text>
    </svg>
  );
}
