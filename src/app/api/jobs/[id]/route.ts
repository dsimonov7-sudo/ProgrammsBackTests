import { eq } from "drizzle-orm";
import { db } from "@/db";
import { jobs } from "@/db/schema";
import { cancelJob } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = Number((await ctx.params).id);
  const [row] = await db.select().from(jobs).where(eq(jobs.id, id));
  if (!row) return Response.json({ error: "Не найдено" }, { status: 404 });
  return Response.json({ job: row });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = Number((await ctx.params).id);
  cancelJob(id);
  await new Promise((r) => setTimeout(r, 300));
  await db.delete(jobs).where(eq(jobs.id, id));
  return Response.json({ ok: true });
}
