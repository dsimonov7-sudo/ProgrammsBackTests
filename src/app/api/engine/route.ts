import { engine } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Описание параметров стратегии/индикатора, обнаруженных движком автоматически
export async function GET() {
  const E = await engine();
  return Response.json(E.describe());
}
