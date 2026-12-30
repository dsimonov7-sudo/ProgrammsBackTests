import { runDetail } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

// Подробный прогон набора параметров: сделки, эквити, издержки
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { datasetId?: number; params?: Record<string, unknown>; cfg?: Record<string, unknown> } | null;
  if (!b?.datasetId || !b.params) return Response.json({ error: "Нужны datasetId и params" }, { status: 400 });
  try {
    const res = await runDetail(Number(b.datasetId), b.params, b.cfg ?? {});
    return Response.json(res);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Ошибка расчёта" }, { status: 500 });
  }
}
