"use client";
import { useCallback, useEffect, useState } from "react";
import { PINE_EXPORT } from "@/lib/pine-scan";
import { api, Btn, Card, EquityChart, fmt, fmtDT, fmtPct, Stat, useInterval, type Dataset, type EngineInfo, type Group, type Job, type Metrics, type Params, type ResultRow, type Trade } from "./ui";

interface Detail {
  params: Params;
  full: Metrics;
  train: Metrics;
  test: Metrics;
  splitTime: number;
  bars: number;
}

const MODE_LABEL: Record<string, string> = { stop: "Со стопом", free: "Без стопа" };

export default function ResultsTab({ jobs, selected, setSelected, reload, datasets, info }: { jobs: Job[]; selected: number | null; setSelected: (id: number | null) => void; reload: () => void; datasets: Dataset[]; info: EngineInfo | null }) {
  const [job, setJob] = useState<Job | null>(null);
  const [detail, setDetail] = useState<{ row: ResultRow; mode: string; tf: number; res: Detail } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [err, setErr] = useState("");

  const fetchJob = useCallback(async () => {
    if (!selected) return setJob(null);
    try {
      const r = await api<{ job: Job }>(`/api/jobs/${selected}`);
      setJob(r.job);
    } catch {
      setJob(null);
    }
  }, [selected]);

  useEffect(() => {
    setDetail(null);
    void fetchJob();
  }, [fetchJob]);
  useInterval(() => {
    void fetchJob();
    reload();
  }, job?.status === "running" ? 2000 : null);

  const open = async (row: ResultRow, mode: string, tf: number) => {
    if (!job) return;
    setLoadingDetail(true);
    setErr("");
    try {
      const res = await api<Detail>("/api/backtest", { json: { datasetId: job.datasetId, params: row.params } });
      setDetail({ row, mode, tf, res });
      setTimeout(() => document.getElementById("detail")?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingDetail(false);
    }
  };

  const remove = async (id: number) => {
    await api(`/api/jobs/${id}`, { method: "DELETE" });
    if (selected === id) setSelected(null);
    reload();
  };

  const groups: Group[] = job?.results?.groups ?? [];
  const dsName = datasets.find((d) => d.id === job?.datasetId)?.name;

  return (
    <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
      <Card title="Задачи">
        <div className="space-y-2">
          {!jobs.length && <div className="text-sm text-slate-400">Запусков пока нет.</div>}
          {jobs.map((j) => (
            <div key={j.id} onClick={() => setSelected(j.id)} className={`cursor-pointer rounded-lg border p-2 text-sm ${selected === j.id ? "border-sky-400 bg-sky-500/10" : "border-slate-700 bg-slate-950/60 hover:border-slate-500"}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="text-xs font-medium">#{j.id} {j.title}</div>
                <button className="text-slate-500 hover:text-rose-400" onClick={(e) => { e.stopPropagation(); void remove(j.id); }} title={j.status === "running" ? "Остановить и удалить" : "Удалить"}>✕</button>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded bg-slate-800">
                <div className={`h-full ${j.status === "error" ? "bg-rose-500" : j.status === "done" ? "bg-emerald-500" : "bg-sky-500"}`} style={{ width: `${Math.round(j.progress * 100)}%` }} />
              </div>
              <div className="mt-1 text-[11px] text-slate-400">{j.status === "running" ? `${Math.round(j.progress * 100)}% · ${j.message}` : j.status === "done" ? "готово" : j.message}</div>
            </div>
          ))}
        </div>
      </Card>

      <div className="space-y-5">
        {!job && <Card>Выберите задачу слева или запустите оптимизацию на вкладке «Оптимизация».</Card>}
        {job && (
          <Card title={`#${job.id} · ${job.title}`} right={<span className="text-xs text-slate-400">данные: {dsName ?? job.datasetId}</span>}>
            {job.status === "running" && (
              <div>
                <div className="h-3 overflow-hidden rounded bg-slate-800">
                  <div className="h-full bg-sky-500 transition-all" style={{ width: `${Math.round(job.progress * 100)}%` }} />
                </div>
                <div className="mt-2 text-sm text-slate-300">{Math.round(job.progress * 100)}% · {job.message}</div>
              </div>
            )}
            {(job.status === "error" || job.status === "cancelled") && <div className="text-rose-300">{job.message}</div>}
            {job.status === "done" && !groups.length && <div className="text-amber-300">Не найдено ни одной комбинации, удовлетворяющей ограничениям (просадка, минимум сделок). Ослабьте лимиты или загрузите больше истории.</div>}
            {job.status === "done" && (["stop", "free"] as const).map((mode) => {
              const gs = groups.filter((g) => g.mode === mode);
              if (!gs.length) return null;
              const all = gs.flatMap((g) => g.results.map((r) => ({ r, g })));
              all.sort((a, b) => b.r.score - a.r.score);
              const best = all[0];
              return (
                <div key={mode} className="mb-6">
                  <h3 className="mb-2 text-base font-semibold text-sky-300">{MODE_LABEL[mode]}</h3>
                  {best ? (
                    <>
                      <div className="mb-1 text-xs text-slate-400">Лучший вариант: график {best.g.chartTf} м · оценка {fmt(best.r.score, 2)}</div>
                      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
                        <Stat label="Прирост депозита" value={fmtPct(best.r.full.retPct, 0)} tone={best.r.full.retPct >= 0 ? "pos" : "neg"} />
                        <Stat label="В год (CAGR)" value={fmtPct(best.r.full.cagr, 0)} tone={best.r.full.cagr >= 0 ? "pos" : "neg"} />
                        <Stat label="Макс. просадка" value={`${fmt(best.r.full.maxDD, 1)}%`} tone="neg" />
                        <Stat label="Проверка (OOS)" value={fmtPct(best.r.test.retPct, 0)} tone={best.r.test.retPct >= 0 ? "pos" : "neg"} />
                        <Stat label="Profit Factor" value={fmt(Math.min(best.r.full.pf, 99), 2)} />
                        <Stat label="Сделок" value={best.r.full.trades} />
                        <Stat label="Winrate" value={`${fmt(best.r.full.winRate, 0)}%`} />
                        <Stat label="Ср. время в сделке" value={`${fmt(best.r.full.avgHoldH, 1)} ч`} />
                      </div>
                      <div className="mt-2"><Btn onClick={() => open(best.r, mode, best.g.chartTf)} disabled={loadingDetail}>Открыть подробный отчёт</Btn></div>
                    </>
                  ) : (
                    <div className="text-sm text-slate-400">Нет подходящих комбинаций.</div>
                  )}
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="text-left text-slate-400">
                        <tr>
                          <th>ТФ</th><th>#</th><th className="text-right">Оценка</th><th className="text-right">Прирост</th><th className="text-right">Обучение</th><th className="text-right">Проверка</th><th className="text-right">Просадка</th><th className="text-right">PF</th><th className="text-right">Сделок</th><th className="text-right">Тренд/откат</th><th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {gs.map((g) =>
                          g.results.map((r, i) => (
                            <tr key={`${g.chartTf}_${i}`} className="cursor-pointer border-t border-slate-800 hover:bg-slate-800/60" onClick={() => open(r, mode, g.chartTf)}>
                              <td className="py-1">{i === 0 ? `${g.chartTf} м` : ""}</td>
                              <td>{i + 1}</td>
                              <td className="text-right">{fmt(r.score, 2)}</td>
                              <td className={`text-right ${r.full.retPct >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{fmtPct(r.full.retPct, 0)}</td>
                              <td className="text-right">{fmtPct(r.train.retPct, 0)}</td>
                              <td className="text-right">{fmtPct(r.test.retPct, 0)}</td>
                              <td className="text-right">{fmt(r.full.maxDD, 1)}%</td>
                              <td className="text-right">{fmt(Math.min(r.full.pf, 99), 2)}</td>
                              <td className="text-right">{r.full.trades}</td>
                              <td className="text-right">ТФ{String(r.params.htf)} · L{String(r.params.bLen)} · вх{String(r.params.entryMode)}</td>
                              <td className="text-right text-sky-400">подробнее →</td>
                            </tr>
                          )),
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </Card>
        )}
        {err && <div className="rounded bg-rose-900/40 p-2 text-sm text-rose-200">{err}</div>}
        {loadingDetail && <Card>Считаю подробный отчёт…</Card>}
        <div id="detail">{detail && <DetailView d={detail} info={info} />}</div>
      </div>
    </div>
  );
}

function MetricsTable({ res }: { res: Detail }) {
  const cols: [string, Metrics][] = [["Обучение (70%)", res.train], ["Проверка OOS (30%)", res.test], ["Весь период", res.full]];
  const rows: [string, (m: Metrics) => string][] = [
    ["Прирост депозита", (m) => fmtPct(m.retPct, 1)],
    ["Годовая доходность (CAGR)", (m) => fmtPct(m.cagr, 1)],
    ["Макс. просадка (по худшей цене внутри бара)", (m) => `${fmt(m.maxDD, 1)}%`],
    ["Calmar (лог-рост / просадка)", (m) => fmt(m.calmar, 2)],
    ["Profit Factor", (m) => fmt(Math.min(m.pf, 99), 2)],
    ["Сделок (лонг / шорт)", (m) => `${m.trades} (${m.longs} / ${m.shorts})`],
    ["Винрейт", (m) => `${fmt(m.winRate, 1)}%`],
    ["Средняя сделка, $", (m) => fmt(m.avgTrade, 2)],
    ["Среднее / макс. время в сделке, ч", (m) => `${fmt(m.avgHoldH, 1)} / ${fmt(m.maxHoldH, 1)}`],
    ["Комиссии, $", (m) => fmt(m.costFees, 2)],
    ["Фандинг, $ (− = получен)", (m) => fmt(m.costFund, 2)],
    ["Спред + проскальзывание, $", (m) => fmt(m.costSpread, 2)],
    ["Макс. стоп, % от цены", (m) => (m.maxSlDist ? fmt(m.maxSlDist, 2) : "—")],
  ];
  return (
    <table className="w-full text-xs">
      <thead className="text-left text-slate-400">
        <tr><th></th>{cols.map((c) => <th key={c[0]} className="text-right">{c[0]}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map(([n, f]) => (
          <tr key={n} className="border-t border-slate-800">
            <td className="py-1 text-slate-300">{n}</td>
            {cols.map((c) => <td key={c[0]} className="text-right">{f(c[1])}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DetailView({ d, info }: { d: { row: ResultRow; mode: string; tf: number; res: Detail }; info: EngineInfo | null }) {
  const { res } = d;
  const trades: Trade[] = res.full.tradeList ?? [];
  const [all, setAll] = useState(false);
  const shown = all ? trades : trades.slice(-100);
  const p = res.params;
  const valText = (def: EngineInfo["defs"][number]) => {
    const v = p[def.key];
    if (def.type === "bool") return v ? "да" : "нет";
    if (def.labels) return def.labels[(def.values ?? []).indexOf(Number(v))] ?? String(v);
    return String(v);
  };
  const pineText = Object.entries(PINE_EXPORT)
    .filter(([k]) => p[k] !== undefined)
    .map(([k, name]) => {
      let v: string = String(p[k]);
      if (k === "htf") v = `"${Number(p[k]) >= 1440 ? "D" : p[k]}"`;
      else if (k === "slPeriod") v = Number(p[k]) === 1 ? '"Месяц"' : '"Неделя"';
      else if (typeof p[k] === "boolean") v = String(p[k]);
      return `${name} = ${v}`;
    })
    .join("\n");
  const csv = () => {
    const head = "side;entry_time;exit_time;entry;exit;pnl;ret_pct;fees;funding;hold_h;reason";
    const body = trades.map((t) => [t.side === 1 ? "LONG" : "SHORT", new Date(t.entryTime).toISOString(), new Date(t.exitTime).toISOString(), t.avgEntry, t.exitPrice, t.pnl.toFixed(4), t.retPct.toFixed(3), t.fees.toFixed(4), t.funding.toFixed(4), t.holdH.toFixed(2), t.reason].join(";"));
    const blob = new Blob([[head, ...body].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "trades.csv";
    a.click();
  };
  const reasons = Object.entries(res.full.reasons);
  return (
    <Card title={`Подробный отчёт · ${MODE_LABEL[d.mode]} · график ${d.tf} м`} right={<Btn kind="ghost" onClick={csv}>Скачать сделки CSV</Btn>}>
      <EquityChart points={res.full.equity ?? []} splitTime={res.splitTime} />
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        {reasons.map(([k, v]) => (
          <span key={k} className="rounded bg-slate-800 px-2 py-0.5">{k}: {v}</span>
        ))}
        {res.full.liquidated && <span className="rounded bg-rose-800 px-2 py-0.5">Была ликвидация!</span>}
        {res.full.openAtEnd && <span className="rounded bg-amber-800 px-2 py-0.5">Позиция на конец периода закрыта по рынку и учтена</span>}
      </div>
      <div className="mt-4 grid gap-5 xl:grid-cols-2">
        <MetricsTable res={res} />
        <div>
          <div className="mb-1 text-sm font-semibold text-slate-300">Найденные параметры</div>
          <div className="max-h-72 overflow-auto rounded-md bg-slate-950 p-2">
            <table className="w-full text-xs">
              <tbody>
                {info?.defs
                  .filter((x) => x.group !== "cost")
                  .map((x) => (
                    <tr key={x.key} className="border-t border-slate-900">
                      <td className="py-0.5 text-slate-400">{x.label}</td>
                      <td className="text-right text-slate-100">{valText(x)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 mb-1 text-sm font-semibold text-slate-300">Настройки для индикатора Pine</div>
          <textarea readOnly className="h-24 w-full rounded-md bg-slate-950 p-2 font-mono text-xs text-slate-200" value={pineText} onFocus={(e) => e.currentTarget.select()} />
          <div className="mt-2 text-[11px] text-slate-500">JSON параметров: <button className="text-sky-400 underline" onClick={() => navigator.clipboard?.writeText(JSON.stringify(p, null, 1))}>копировать</button></div>
        </div>
      </div>
      <div className="mt-5">
        <div className="mb-1 flex items-center justify-between text-sm font-semibold text-slate-300">
          <span>Сделки ({trades.length})</span>
          {trades.length > 100 && <Btn kind="ghost" onClick={() => setAll((a) => !a)}>{all ? "Последние 100" : "Показать все"}</Btn>}
        </div>
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-900 text-left text-slate-400">
              <tr><th>Сторона</th><th>Вход</th><th>Выход</th><th className="text-right">Цена входа</th><th className="text-right">Цена выхода</th><th className="text-right">PnL $</th><th className="text-right">%</th><th className="text-right">Комисс.</th><th className="text-right">Фандинг</th><th className="text-right">Часов</th><th>Причина</th></tr>
            </thead>
            <tbody>
              {shown.map((t, i) => (
                <tr key={i} className="border-t border-slate-800">
                  <td className={t.side === 1 ? "text-emerald-400" : "text-rose-400"}>{t.side === 1 ? "LONG" : "SHORT"}</td>
                  <td>{fmtDT(t.entryTime)}</td>
                  <td>{fmtDT(t.exitTime)}</td>
                  <td className="text-right">{fmt(t.avgEntry, 2)}</td>
                  <td className="text-right">{fmt(t.exitPrice, 2)}</td>
                  <td className={`text-right ${t.pnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{fmt(t.pnl, 2)}</td>
                  <td className="text-right">{fmt(t.retPct, 2)}</td>
                  <td className="text-right">{fmt(t.fees, 2)}</td>
                  <td className="text-right">{fmt(t.funding, 2)}</td>
                  <td className="text-right">{fmt(t.holdH, 1)}</td>
                  <td>{t.reason}{t.partial ? " ·частично" : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}
