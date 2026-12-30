"use client";
import { useEffect, useMemo, useState } from "react";
import { api, Btn, Card, Chip, fmt, fmtDate, inputCls, type Dataset } from "./ui";

interface FeedInfo {
  id: string;
  label: string;
  kind: string;
  hasFunding: boolean;
}
interface Item {
  key: string;
  label: string;
  cls: string;
  feeds: Record<string, string>;
}

const CLASS_HELP: Record<string, string> = {
  crypto: "Bybit, Binance, BingX, OKX",
  forex: "BingX (пары NCFX…)",
  metals: "BingX (золото, серебро, платина…)",
  commodities: "BingX (нефть, газ, медь…)",
  stocks: "BingX (акции США)",
  indices: "BingX (NASDAQ, S&P 500, Nikkei…)",
};

export default function DataTab({ datasets, reload, onOptimize }: { datasets: Dataset[]; reload: () => void; onOptimize: (id: number) => void }) {
  const [feeds, setFeeds] = useState<FeedInfo[]>([]);
  const [classes, setClasses] = useState<{ id: string; label: string }[]>([]);
  const [cls, setCls] = useState("crypto");
  const [sel, setSel] = useState<string[]>(["bingx_swap"]);
  const [items, setItems] = useState<Item[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadingList, setLoadingList] = useState(false);
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<Item | null>(null);
  const [baseMin, setBaseMin] = useState(1);
  const [years, setYears] = useState(0);
  const [withFunding, setWithFunding] = useState(true);
  const [name, setName] = useState("");
  const [mergeTarget, setMergeTarget] = useState<Dataset | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    api<{ feeds: FeedInfo[]; classes: { id: string; label: string }[] }>("/api/feeds").then((r) => {
      setFeeds(r.feeds);
      setClasses(r.classes);
    });
  }, []);

  useEffect(() => {
    if (!sel.length) {
      setItems([]);
      return;
    }
    let dead = false;
    setLoadingList(true);
    api<{ items: Item[]; errors: Record<string, string> }>("/api/feeds", { json: { feeds: sel, cls } })
      .then((r) => {
        if (dead) return;
        setItems(r.items);
        setErrors(r.errors);
      })
      .catch((e) => !dead && setErr(String(e.message)))
      .finally(() => !dead && setLoadingList(false));
    return () => {
      dead = true;
    };
  }, [sel, cls]);

  const shown = useMemo(() => {
    const s = q.trim().toUpperCase();
    const list = s ? items.filter((i) => i.label.toUpperCase().includes(s)) : items;
    return list.slice(0, 150);
  }, [items, q]);

  const toggleFeed = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const start = async () => {
    if (!pick) return;
    setBusy(true);
    setErr("");
    try {
      const used = sel.filter((f) => pick.feeds[f]).map((f) => ({ feed: f, symbol: pick.feeds[f] }));
      if (!used.length) throw new Error("Для выбранного инструмента нет данных ни в одном из источников");
      await api("/api/datasets", {
        json: {
          name: name || `${pick.label} · ${baseMin}м`,
          cls: pick.cls,
          symbolKey: pick.key,
          baseMin: mergeTarget ? mergeTarget.baseMin : baseMin,
          feeds: used,
          years,
          withFunding,
          mergeInto: mergeTarget?.id,
        },
      });
      setPick(null);
      setMergeTarget(null);
      setName("");
      reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const del = async (id: number) => {
    if (!confirm("Удалить набор данных?")) return;
    await api(`/api/datasets/${id}`, { method: "DELETE" });
    reload();
  };

  const startMerge = (d: Dataset) => {
    setMergeTarget(d);
    setCls(d.assetClass);
    setQ(d.symbolKey.split("/")[0]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="space-y-5">
      <Card title={mergeTarget ? `Дополнение набора «${mergeTarget.name}» из других источников` : "Новый набор исторических данных"} right={mergeTarget && <Btn kind="ghost" onClick={() => setMergeTarget(null)}>Отмена объединения</Btn>}>
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-4">
            <div>
              <div className="mb-1.5 text-xs text-slate-400">1. Тип инструмента</div>
              <div className="flex flex-wrap gap-2">
                {classes.map((c) => (
                  <Chip key={c.id} active={cls === c.id} onClick={() => { setCls(c.id); setPick(null); }}>
                    {c.label}
                  </Chip>
                ))}
              </div>
              <div className="mt-1 text-xs text-slate-500">Доступно: {CLASS_HELP[cls]}</div>
            </div>
            <div>
              <div className="mb-1.5 text-xs text-slate-400">2. Источники (порядок выбора = приоритет при объединении)</div>
              <div className="space-y-1.5">
                {feeds.map((f) => {
                  const idx = sel.indexOf(f.id);
                  return (
                    <label key={f.id} className={`flex cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5 text-sm ${idx >= 0 ? "border-sky-500/60 bg-sky-500/10" : "border-slate-700 bg-slate-900"}`}>
                      <input type="checkbox" checked={idx >= 0} onChange={() => toggleFeed(f.id)} />
                      <span className="flex-1">{f.label}</span>
                      {idx >= 0 && <span className="rounded bg-sky-600 px-1.5 text-xs">№{idx + 1}</span>}
                      {f.hasFunding && <span className="text-[10px] text-emerald-400" title="Есть история фандинга">фандинг</span>}
                    </label>
                  );
                })}
              </div>
              {Object.entries(errors).map(([k, v]) => (
                <div key={k} className="mt-1 text-xs text-amber-400">
                  {feeds.find((f) => f.id === k)?.label ?? k}: {v.slice(0, 120)} (источник недоступен из вашей сети/региона)
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-xs text-slate-400">3. Название пары / акции {loadingList && <span className="text-sky-300">· загрузка списка…</span>}</div>
            <input className={inputCls} placeholder="Поиск: BTC, ETH, XRP, XAU, EUR, TSLA…" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="mt-2 h-72 overflow-auto rounded-md border border-slate-700 bg-slate-950">
              {shown.map((i) => (
                <button key={i.key} onClick={() => setPick(i)} className={`flex w-full items-center justify-between px-2 py-1.5 text-left text-sm hover:bg-slate-800 ${pick?.key === i.key ? "bg-sky-900/50" : ""}`}>
                  <span>{i.label}</span>
                  <span className="flex gap-1">
                    {Object.keys(i.feeds).map((f) => (
                      <span key={f} className="rounded bg-slate-700 px-1 text-[10px] text-slate-300">
                        {f.split("_")[0]}
                      </span>
                    ))}
                  </span>
                </button>
              ))}
              {!shown.length && !loadingList && <div className="p-3 text-sm text-slate-500">Ничего не найдено. Выберите тип и источник.</div>}
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-xs text-slate-400">4. Параметры загрузки</div>
            <div className="rounded-md bg-slate-950 p-2 text-sm">{pick ? <><b>{pick.label}</b> <span className="text-slate-400">· {pick.cls}</span><div className="mt-1 text-xs text-slate-400">{sel.filter((f) => pick.feeds[f]).map((f) => `${f}: ${pick.feeds[f]}`).join(" · ") || "нет в выбранных источниках"}</div></> : <span className="text-slate-500">Инструмент не выбран</span>}</div>
            <label className="block text-xs text-slate-400">
              Базовый интервал свечей
              <select className={inputCls} value={mergeTarget ? mergeTarget.baseMin : baseMin} disabled={!!mergeTarget} onChange={(e) => setBaseMin(Number(e.target.value))}>
                <option value={1}>1 минута (графики 3, 5, 10, 15 м + точный разбор внутри бара)</option>
                <option value={3}>3 минуты (графики 3, 15 м)</option>
                <option value={5}>5 минут (графики 5, 10, 15 м)</option>
                <option value={15}>15 минут</option>
              </select>
            </label>
            <label className="block text-xs text-slate-400">
              Глубина истории
              <select className={inputCls} value={years} onChange={(e) => setYears(Number(e.target.value))}>
                <option value={0}>Максимально доступная</option>
                <option value={1}>1 год</option>
                <option value={2}>2 года</option>
                <option value={3}>3 года</option>
                <option value={5}>5 лет</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={withFunding} onChange={(e) => setWithFunding(e.target.checked)} /> Загрузить историю фандинга (перпетуалы)
            </label>
            <label className="block text-xs text-slate-400">
              Название набора
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder={pick ? `${pick.label} · ${baseMin}м` : ""} />
            </label>
            {err && <div className="rounded bg-rose-900/40 p-2 text-xs text-rose-200">{err}</div>}
            <Btn onClick={start} disabled={!pick || busy} className="w-full">
              {mergeTarget ? "Докачать и объединить" : "Скачать историю"}
            </Btn>
            <p className="text-xs text-slate-500">
              При выборе нескольких источников история скачивается параллельно, затем объединяется: основной (№1) сохраняется, пропуски и более ранние периоды добираются из остальных с поправкой на разницу цен (базис спот/фьючерс).
            </p>
          </div>
        </div>
      </Card>

      <Card title="Загруженные наборы данных">
        {!datasets.length && <div className="text-sm text-slate-400">Пока пусто — скачайте первый набор выше.</div>}
        <div className="space-y-3">
          {datasets.map((d) => (
            <div key={d.id} className="rounded-lg border border-slate-700 bg-slate-950/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold">
                    #{d.id} · {d.name} <span className="ml-1 rounded bg-slate-700 px-1.5 py-0.5 text-[11px] font-normal">{d.baseMin}м</span>{" "}
                    <span className={`ml-1 rounded px-1.5 py-0.5 text-[11px] font-normal ${d.status === "ready" ? "bg-emerald-700/60" : d.status === "error" ? "bg-rose-700/60" : "bg-sky-700/60"}`}>{d.status === "ready" ? "готов" : d.status === "error" ? "ошибка" : "загрузка"}</span>
                  </div>
                  <div className="text-xs text-slate-400">
                    {d.status === "ready" ? `${fmtDate(d.fromTs)} → ${fmtDate(d.toTs)} · ${fmt(d.bars, 0)} свечей · пропусков: ${d.gaps} · точек фандинга: ${fmt(d.fundingPoints, 0)}` : d.message}
                  </div>
                </div>
                <div className="flex gap-2">
                  {d.status === "ready" && <Btn kind="ok" onClick={() => onOptimize(d.id)}>Оптимизировать →</Btn>}
                  {d.status === "ready" && <Btn kind="ghost" onClick={() => startMerge(d)} title="Добавить историю из других источников">Дополнить</Btn>}
                  <Btn kind="ghost" onClick={() => setOpen(open === d.id ? null : d.id)}>Источники</Btn>
                  <Btn kind="danger" onClick={() => del(d.id)}>✕</Btn>
                </div>
              </div>
              {d.status === "downloading" && (
                <div className="mt-2">
                  <div className="h-2 overflow-hidden rounded bg-slate-800">
                    <div className="h-full bg-sky-500 transition-all" style={{ width: `${Math.round(d.progress * 100)}%` }} />
                  </div>
                  <div className="mt-1 text-xs text-slate-400">{d.message}</div>
                </div>
              )}
              {d.status === "error" && <div className="mt-1 text-xs text-rose-300">{d.message}</div>}
              {open === d.id && (
                <table className="mt-2 w-full text-xs">
                  <thead className="text-slate-400">
                    <tr>
                      <th className="text-left">Источник</th>
                      <th className="text-left">Символ</th>
                      <th className="text-right">Свечей</th>
                      <th className="text-right">Добавлено в итог</th>
                      <th className="text-right">Период</th>
                      <th className="text-right">Масштаб</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.sources.map((s, i) => (
                      <tr key={i} className="border-t border-slate-800">
                        <td>{s.label} {s.status === "error" && <span className="text-rose-400">· {s.error}</span>}</td>
                        <td>{s.symbol}</td>
                        <td className="text-right">{fmt(s.bars, 0)}</td>
                        <td className="text-right">{fmt(s.used, 0)}</td>
                        <td className="text-right">{fmtDate(s.from)} → {fmtDate(s.to)}</td>
                        <td className="text-right">{s.scale.toFixed(5)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
