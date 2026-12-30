import { scanPine } from "@/lib/pine-scan";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SAMPLE = "https://raw.githubusercontent.com/dsimonov7-sudo/Indicator/main/" + encodeURIComponent("Основной Трэнд.pine");

// Образец индикатора из репозитория пользователя
export async function GET() {
  try {
    const r = await fetch(SAMPLE, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const text = await r.text();
    return Response.json({ source: text, params: scanPine(text) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Не удалось загрузить образец" }, { status: 502 });
  }
}

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { source?: string };
  const src = String(b.source ?? "");
  if (src.length < 10) return Response.json({ error: "Пустой скрипт" }, { status: 400 });
  return Response.json({ params: scanPine(src.slice(0, 400_000)) });
}
