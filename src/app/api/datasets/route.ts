import { desc } from "drizzle-orm";
import { db } from "@/db";
import { datasets } from "@/db/schema";
import { activeSet, reapStale } from "@/lib/jobs";
import { runDownload, type DownloadSpec } from "@/lib/market/download";
import { feedById } from "@/lib/market/feeds";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  await reapStale();
  const rows = await db.select().from(datasets).orderBy(desc(datasets.id));
  return Response.json({ datasets: rows });
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as Partial<DownloadSpec> | null;
  if (!b || !Array.isArray(b.feeds) || !b.feeds.length) return Response.json({ error: "Не выбраны источники данных" }, { status: 400 });
  const baseMin = [1, 3, 5, 15].includes(Number(b.baseMin)) ? Number(b.baseMin) : 1;
  for (const f of b.feeds) if (!feedById(f.feed) || !f.symbol) return Response.json({ error: "Некорректный источник" }, { status: 400 });
  const spec: DownloadSpec = {
    name: String(b.name || b.symbolKey || "Набор данных").slice(0, 120),
    cls: String(b.cls || "crypto"),
    symbolKey: String(b.symbolKey || b.feeds[0].symbol),
    baseMin,
    feeds: b.feeds.map((f) => ({ feed: f.feed, symbol: f.symbol })),
    years: Math.max(0, Math.min(30, Number(b.years) || 0)),
    withFunding: b.withFunding !== false,
    mergeInto: b.mergeInto ? Number(b.mergeInto) : undefined,
  };
  const [row] = await db
    .insert(datasets)
    .values({ name: spec.name, assetClass: spec.cls, symbolKey: spec.symbolKey, baseMin, status: "downloading", message: "В очереди…", sources: [] })
    .returning();
  activeSet.add(`dl:${row.id}`);
  void runDownload(row.id, spec).finally(() => activeSet.delete(`dl:${row.id}`));
  return Response.json({ id: row.id });
}
