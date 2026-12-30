"use client";
import { useCallback, useEffect, useState } from "react";
import DataTab from "./DataTab";
import OptimizeTab from "./OptimizeTab";
import ResultsTab from "./ResultsTab";
import { api, useInterval, type Dataset, type EngineInfo, type Job } from "./ui";

type Tab = "data" | "opt" | "res";

export default function App() {
  const [tab, setTab] = useState<Tab>("data");
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [info, setInfo] = useState<EngineInfo | null>(null);
  const [selDs, setSelDs] = useState<number | null>(null);
  const [selJob, setSelJob] = useState<number | null>(null);

  const loadDs = useCallback(async () => {
    try {
      const r = await api<{ datasets: Dataset[] }>("/api/datasets");
      setDatasets(r.datasets);
    } catch {
      /* ignore */
    }
  }, []);
  const loadJobs = useCallback(async () => {
    try {
      const r = await api<{ jobs: Job[] }>("/api/jobs");
      setJobs(r.jobs);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void loadDs();
    void loadJobs();
    api<EngineInfo>("/api/engine").then(setInfo).catch(() => undefined);
  }, [loadDs, loadJobs]);

  const downloading = datasets.some((d) => d.status === "downloading");
  useInterval(() => void loadDs(), downloading ? 2000 : 15000);
  useInterval(() => void loadJobs(), jobs.some((j) => j.status === "running") ? 3000 : 20000);

  const tabs: [Tab, string][] = [
    ["data", "1 · Данные"],
    ["opt", "2 · Оптимизация"],
    ["res", `3 · Результаты${jobs.some((j) => j.status === "running") ? " ⏳" : ""}`],
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <h1 className="text-lg font-bold tracking-tight">🐣 Лаборатория стратегий · Основной тренд + откат</h1>
            <p className="text-xs text-slate-400">Загрузка истории с бирж → автоподбор параметров → реалистичный бэктест (комиссии, спред, фандинг, время в сделке)</p>
          </div>
          <nav className="flex gap-1">
            {tabs.map(([id, label]) => (
              <button key={id} onClick={() => setTab(id)} className={`rounded-md px-4 py-2 text-sm font-medium ${tab === id ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}>
                {label}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-5">
        {tab === "data" && (
          <DataTab
            datasets={datasets}
            reload={loadDs}
            onOptimize={(id) => {
              setSelDs(id);
              setTab("opt");
            }}
          />
        )}
        {tab === "opt" && (
          <OptimizeTab
            datasets={datasets}
            info={info}
            selected={selDs}
            setSelected={setSelDs}
            onStarted={(id) => {
              setSelJob(id);
              void loadJobs();
              setTab("res");
            }}
          />
        )}
        {tab === "res" && <ResultsTab jobs={jobs} selected={selJob} setSelected={setSelJob} reload={loadJobs} datasets={datasets} info={info} />}
      </main>
      <footer className="mx-auto max-w-7xl px-4 pb-8 text-xs text-slate-500">
        Исторический бэктест не гарантирует будущих результатов. Исполнение: сигнал по закрытию бара → вход по open следующего; стопы раньше целей; при неоднозначности внутри бара порядок определяется по минутным свечам.
      </footer>
    </div>
  );
}
