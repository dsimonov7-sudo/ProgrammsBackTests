import { eq } from "drizzle-orm";
import { db } from "@/db";
import { datasets } from "@/db/schema";
import { dropDatasetCache } from "@/lib/jobs";
import { cancelDownload, removeDatasetFiles } from "@/lib/market/download";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = Number((await ctx.params).id);
  if (!Number.isFinite(id)) return Response.json({ error: "bad id" }, { status: 400 });
  cancelDownload(id);
  dropDatasetCache(id);
  await db.delete(datasets).where(eq(datasets.id, id));
  removeDatasetFiles(id);
  return Response.json({ ok: true });
}
