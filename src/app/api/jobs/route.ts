import { desc } from "drizzle-orm";
import { db } from "@/db";
import { jobs } from "@/db/schema";
import { activeSet, reapStale, runOptimization, type OptConfig } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  await reapStale();
  const rows = await db
    .select({ id: jobs.id, datasetId: jobs.datasetId, title: jobs.title, status: jobs.status, progress: jobs.progress, message: jobs.message, createdAt: jobs.createdAt, finishedAt: jobs.finishedAt, config: jobs.config })
    .from(jobs)
    .orderBy(desc(jobs.id))
    .limit(40);
  return Response.json({ jobs: rows });
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as Partial<OptConfig> | null;
  if (!b || !b.datasetId) return Response.json({ error: "Не выбран набор данных" }, { status: 400 });
  const variants = (b.variants ?? ["stop", "free"]).filter((v) => v === "stop" || v === "free");
  const chartTfs = (b.chartTfs ?? [5]).map(Number).filter((t) => t >= 1 && t <= 60);
  if (!variants.length || !chartTfs.length) return Response.json({ error: "Выберите вариант стратегии и таймфрейм" }, { status: 400 });
  const conf: OptConfig = {
    datasetId: Number(b.datasetId),
    title: b.title,
    variants,
    chartTfs,
    cfg: b.cfg ?? {},
    userCfg: b.userCfg ?? { params: {} },
    seeds: b.seeds ?? [],
  };
  const title = conf.title || `Оптимизация #${conf.datasetId} · ${variants.map((v) => (v === "stop" ? "со стопом" : "без стопа")).join(" + ")} · ${chartTfs.join("/")}м`;
  const [row] = await db.insert(jobs).values({ datasetId: conf.datasetId, title, status: "running", message: "Запуск…", config: conf }).returning();
  activeSet.add(`job:${row.id}`);
  void runOptimization(row.id, conf);
  return Response.json({ id: row.id });
}
