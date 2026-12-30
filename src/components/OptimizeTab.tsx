"use client";
import { useMemo, useState } from "react";
import { api, Btn, Card, Chip, fmt, fmtDate, inputCls, type Dataset, type EngineInfo, type ParamDef } from "./ui";

interface PinePar {
  name: string;
  kind: string;
  type: string;
  def: string | number | boolean;
  min?: number;
  max?: number;
  title?: string;
  group?: string;
  mapped?: string;
  engineValue?: number | boolean;
  note?: string;
}
interface Ov {
  on?: boolean;
  text?: string;
  value?: string;
}

const PRESETS: Record<string, { label: string; v: Record<string, number | boolean> }> = {
  perp: { label: "Крипто-перпетуал (Bybit/BingX)", v: { takerPct: 0.055, makerPct: 0.02, spreadPct: 0.01, slipPct: 0.005, fundingMode: 1, fundingConstPct: 0.01, leverage: 10 } },
  spot: { label: "Крипто-спот (без плеча)", v: { takerPct: 0.1, makerPct: 0.1, spreadPct: 0.02, slipPct: 0.01, fundingMode: 0, fundingConstPct: 0, leverage: 1, riskPct: 100 } },
  cfd: { label: "Форекс / металлы / сырьё (CFD)", v: { takerPct: 0.05, makerPct: 0.05, spreadPct: 0.02, slipPct: 0.01, fundingMode: 2, fundingConstPct: 0.005, leverage: 10 } },
  stock: { label: "Акции / индексы (CFD)", v: { takerPct: 0.06, makerPct: 0.06, spreadPct: 0.04, slipPct: 0.02, fundingMode: 2, fundingConstPct: 0.01, leverage: 5 } },
};

function defValues(d: ParamDef): (number | boolean)[] {
  if (d.type === "bool") return [false, true];
  if (d.values) return d.values;
  if (d.min === undefined || d.max === undefined || !d.step) return [d.def];
  const out: number[] = [];
  const dec = Math.max(0, Math.ceil(-Math.log10(d.step)) + 1);
  for (let v = d.min; v <= d.max + d.step * 1e-6; v += d.step) out.push(Number(v.toFixed(dec)));
  return out;
}

export default function OptimizeTab({ datasets, info, selected, setSelected, onStarted }: { datasets: Dataset[]; info: EngineInfo | null; selected: number | null; setSelected: (n: number) => void; onStarted: (id: number) => void }) {
  const ready = datasets.filter((d) => d.status === "ready");
  const ds = ready.find((d) => d.id === selected) ?? ready[0];
  const [variants, setVariants] = useState<("stop" | "free")[]>(["stop", "free"]);
  const [tfs, setTfs] = useState<number[]>([3, 5, 15]);
  const [objective, setObjective] = useState("robust");
  const [depth, setDepth] = useState("standard");
  const [maxDD, setMaxDD] = useState(45);
  const [minTrain, setMinTrain] = useState(20);
  const [minTest, setMinTest] = useState(8);
  const [timeLimit, setTimeLimit] = useState(420);
  const [ov, setOv] = useState<Record<string, Ov>>({});
  const [showParams, setShowParams] = useState(false);
  const [pine, setPine] = useState("");
  const [pineRes, setPineRes] = useState<PinePar[] | null>(null);
  const [seeds, setSeeds] = useState<Record<string, number | boolean>[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const tier = info?.depthTier[depth] ?? 2;
  const budget = info?.depthBudget[depth] ?? 4000;
  const isOn = (d: ParamDef) => ov[d.key]?.on ?? (d.tier >= 1 && d.tier <= tier);
  const setO = (k: string, p: Ov) => setOv((o) => ({ ...o, [k]: { ...o[k], ...p } }));

  const groups = useMemo(() => {
    const g = new Map<string, ParamDef[]>();
    info?.defs.forEach((d) => g.set(d.group, [...(g.get(d.group) ?? []), d]));
    return [...g.entries()];
  }, [info]);

  const nOpt = info ? info.defs.filter((d) => d.tier > 0 && isOn(d) && defValues(d).length > 1).length : 0;

  const applyPreset = (k: string) => {
    const v = PRESETS[k].v;
    setOv((o) => {
      const n = { ...o };
      for (const [key, val] of Object.entries(v)) n[key] = { ...n[key], value: String(val) };
      return n;
    });
  };

  const scan = async (src?: string) => {
    setMsg("");
    try {
      const r = await api<{ params: PinePar[] }>("/api/pine", { json: { source: src ?? pine } });
      setPineRes(r.params);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };
  const loadSample = async () => {
    setMsg("");
    try {
      const r = await api<{ source: string; params: PinePar[] }>("/api/pine");
      setPine(r.source);
      setPineRes(r.params);
    } catch (e) {
      setMsg("Не удалось загрузить образец: " + (e instanceof Error ? e.message : String(e)));
    }
  };
  const applyPine = () => {
    if (!pineRes) return;
    const seed: Record<string, number | boolean> = {};
    const n = { ...ov };
    for (const p of pineRes) {
      if (p.mapped && p.engineValue !== undefined) {
        seed[p.mapped] = p.engineValue;
        n[p.mapped] = { ...n[p.mapped], value: String(p.engineValue) };
      }
    }
    setOv(n);
    setSeeds([seed]);
    setMsg(`Применено ${Object.keys(seed).length} параметров из Pine как стартовая точка поиска.`);
  };

  const start = async () => {
    if (!ds || !info) return;
    setBusy(true);
    setMsg("");
    try {
      const params: Record<string, { on?: boolean; values?: (number | boolean)[]; value?: number | boolean }> = {};
      for (const d of info.defs) {
        const o = ov[d.key];
        if (!o) continue;
        const p: { on?: boolean; values?: (number | boolean)[]; value?: number | boolean } = {};
        if (o.on !== undefined) p.on = o.on;
        if (o.text !== undefined) {
          const vals = o.text
            .split(/[;,\s]+/)
            .filter(Boolean)
            .map((x) => (d.type === "bool" ? x === "true" || x === "1" : Number(x)))
            .filter((x) => typeof x === "boolean" || Number.isFinite(x));
          if (vals.length) p.values = vals;
        }
        if (o.value !== undefined && o.value !== "") p.value = d.type === "bool" ? o.value === "true" : Number(o.value);
        if (Object.keys(p).length) params[d.key] = p;
      }
      const r = await api<{ id: number }>("/api/jobs", {
        json: {
          datasetId: ds.id,
          variants,
          chartTfs: tfs,
          cfg: { objective, depth, maxDD, minTradesTrain: minTrain, minTradesTest: minTest, timeLimitSec: timeLimit },
          userCfg: { params },
          seeds,
        },
      });
      onStarted(r.id);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!ready.length) return <Card>Сначала скачайте историю на вкладке «Данные».</Card>;

  return (
    <div className="space-y-5">
      <Card title="Что оптимизируем">
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-3">
            <label className="block text-xs text-slate-400">
              Набор данных
              <select className={inputCls} value={ds?.id} onChange={(e) => setSelected(Number(e.target.value))}>
                {ready.map((d) => (
                  <option key={d.id} value={d.id}>
                    #{d.id} {d.name} · {d.baseMin}м · {fmtDate(d.fromTs)} → {fmtDate(d.toTs)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs text-slate-400">
              Стратегия
              <select className={inputCls} defaultValue="combo">
                <option value="combo">Основной тренд (старший ТФ) + откат / касание / начало режима — объединённая</option>
              </select>
            </label>
            <div className="text-xs text-slate-500">Индикатор определяет бычий/медвежий режим на старшем ТФ (лог-регрессионный канал, σ-пороги). Стратегия входит на младшем ТФ (3–15 м) по откату, касанию или началу режима.</div>
          </div>
          <div className="space-y-3">
            <div>
              <div className="mb-1 text-xs text-slate-400">Варианты стратегии</div>
              <div className="flex gap-2">
                <Chip active={variants.includes("stop")} onClick={() => setVariants((v) => (v.includes("stop") ? v.filter((x) => x !== "stop") : [...v, "stop"]))}>Со стопом</Chip>
                <Chip active={variants.includes("free")} onClick={() => setVariants((v) => (v.includes("free") ? v.filter((x) => x !== "free") : [...v, "free"]))}>Без стопа</Chip>
              </div>
            </div>
            <div>
              <div className="mb-1 text-xs text-slate-400">Таймфрейм входа</div>
              <div className="flex flex-wrap gap-2">
                {[1, 3, 5, 10, 15].map((t) => {
                  const ok = !!ds && t >= ds.baseMin && t % ds.baseMin === 0;
                  return (
                    <Chip key={t} disabled={!ok} active={tfs.includes(t) && ok} onClick={() => setTfs((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]))}>
                      {t} м
                    </Chip>
                  );
                })}
              </div>
            </div>
            <label className="block text-xs text-slate-400">
              Цель оптимизации
              <select className={inputCls} value={objective} onChange={(e) => setObjective(e.target.value)}>
                <option value="robust">Прирост депозита / просадка — худший из обучения и проверки (надёжно)</option>
                <option value="calmar">Прирост депозита / максимальная просадка (Calmar)</option>
                <option value="profit">Максимальный прирост депозита (просадка ≤ лимита)</option>
              </select>
            </label>
          </div>
          <div className="space-y-3">
            <label className="block text-xs text-slate-400">
              Глубина перебора (≈ {fmt(budget, 0)} комбинаций на вариант и ТФ)
              <select className={inputCls} value={depth} onChange={(e) => setDepth(e.target.value)}>
                <option value="quick">Быстрый — основные параметры</option>
                <option value="standard">Стандартный — + цели, время, безубыток</option>
                <option value="deep">Глубокий — + скрытые константы индикатора</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-400">Макс. просадка, %<input className={inputCls} type="number" value={maxDD} onChange={(e) => setMaxDD(Number(e.target.value))} /></label>
              <label className="text-xs text-slate-400">Лимит времени, сек<input className={inputCls} type="number" value={timeLimit} onChange={(e) => setTimeLimit(Number(e.target.value))} /></label>
              <label className="text-xs text-slate-400">Мин. сделок (обучение)<input className={inputCls} type="number" value={minTrain} onChange={(e) => setMinTrain(Number(e.target.value))} /></label>
              <label className="text-xs text-slate-400">Мин. сделок (проверка)<input className={inputCls} type="number" value={minTest} onChange={(e) => setMinTest(Number(e.target.value))} /></label>
            </div>
            <div className="text-xs text-slate-500">История делится 70% / 30%: параметры подбираются на первых 70%, результат проверяется на невидимых 30% (OOS). Оценка — по худшему из двух отрезков.</div>
          </div>
        </div>
      </Card>

      <Card
        title={`Параметры (определены автоматически · перебирается ${nOpt})`}
        right={<Btn kind="ghost" onClick={() => setShowParams((s) => !s)}>{showParams ? "Свернуть" : "Показать и настроить"}</Btn>}
      >
        <div className="mb-3 flex flex-wrap gap-2 text-xs">
          <span className="text-slate-400">Торговые условия по умолчанию:</span>
          {Object.entries(PRESETS).map(([k, p]) => (
            <Chip key={k} onClick={() => applyPreset(k)}>{p.label}</Chip>
          ))}
        </div>
        {!showParams && <div className="text-sm text-slate-400">Программа сама определила параметры индикатора и стратегии, диапазоны и шаги перебора. Комиссии, спред, проскальзывание, фандинг и плечо — в группе «Торговые условия и издержки».</div>}
        {showParams &&
          groups.map(([g, defs]) => (
            <div key={g} className="mb-4">
              <div className="mb-1 text-sm font-semibold text-sky-300">{info?.groups[g]}</div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-left text-slate-400">
                    <tr>
                      <th className="w-8">Перебор</th>
                      <th>Параметр</th>
                      <th className="w-28">Значение / старт</th>
                      <th>Значения для перебора (через запятую)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {defs.map((d) => {
                      const vals = defValues(d);
                      const hint = d.labels ? d.labels.map((l, i) => `${d.values?.[i] ?? i} = ${l}`).join(" · ") : d.tip;
                      return (
                        <tr key={d.key} className="border-t border-slate-800 align-top">
                          <td>{d.tier > 0 && <input type="checkbox" checked={isOn(d)} onChange={(e) => setO(d.key, { on: e.target.checked })} />}</td>
                          <td className="py-1 pr-2">
                            <div className="text-slate-200">{d.label}</div>
                            {hint && <div className="text-[10px] text-slate-500">{hint}</div>}
                          </td>
                          <td className="pr-2">
                            {d.type === "bool" ? (
                              <select className={inputCls} value={ov[d.key]?.value ?? String(d.def)} onChange={(e) => setO(d.key, { value: e.target.value })}>
                                <option value="true">да</option>
                                <option value="false">нет</option>
                              </select>
                            ) : (
                              <input className={inputCls} value={ov[d.key]?.value ?? String(d.def)} onChange={(e) => setO(d.key, { value: e.target.value })} />
                            )}
                          </td>
                          <td>
                            {d.tier > 0 ? (
                              <input className={inputCls} disabled={!isOn(d)} value={ov[d.key]?.text ?? vals.join(", ")} onChange={(e) => setO(d.key, { text: e.target.value })} />
                            ) : (
                              <span className="text-slate-500">фиксированное значение</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
      </Card>

      <Card title="Импорт индикатора / стратегии Pine — автоопределение параметров" right={<Btn kind="ghost" onClick={loadSample}>Загрузить «Основной Тренд» из репозитория</Btn>}>
        <textarea className={`${inputCls} h-32 font-mono text-xs`} placeholder="Вставьте код Pine Script (индикатор или стратегия): программа найдёт input.* и скрытые константы…" value={pine} onChange={(e) => setPine(e.target.value)} />
        <div className="mt-2 flex gap-2">
          <Btn onClick={() => scan()} disabled={pine.length < 10}>Определить параметры</Btn>
          {pineRes && <Btn kind="ok" onClick={applyPine}>Взять значения из Pine как стартовые</Btn>}
        </div>
        {pineRes && (
          <div className="mt-3 max-h-72 overflow-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-slate-400">
                <tr><th>Pine-параметр</th><th>Тип</th><th>По умолч.</th><th>Диапазон</th><th>Параметр движка</th></tr>
              </thead>
              <tbody>
                {pineRes.map((p) => (
                  <tr key={p.name} className="border-t border-slate-800">
                    <td className="py-0.5"><span className="font-mono">{p.name}</span> <span className="text-slate-500">{p.title}</span></td>
                    <td>{p.kind === "const" ? "константа" : p.type}</td>
                    <td>{String(p.def)}</td>
                    <td>{p.min !== undefined || p.max !== undefined ? `${p.min ?? ""} … ${p.max ?? ""}` : ""}</td>
                    <td>{p.mapped ? <span className="text-emerald-400">→ {p.mapped}{p.engineValue !== undefined ? ` = ${String(p.engineValue)}` : ""}</span> : <span className="text-slate-500">{p.note}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="flex items-center gap-4">
        <Btn onClick={start} disabled={busy || !ds || !variants.length || !tfs.length} className="px-8 py-2.5 text-base">
          {busy ? "Запуск…" : "▶ Запустить оптимизацию"}
        </Btn>
        {msg && <span className="text-sm text-amber-300">{msg}</span>}
      </div>
    </div>
  );
}
