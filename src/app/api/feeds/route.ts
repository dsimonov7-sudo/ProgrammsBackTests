import { CLASS_LABELS, FEEDS, listInstruments, type AssetClass } from "@/lib/market/feeds";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  return Response.json({
    feeds: FEEDS.map((f) => ({ id: f.id, label: f.label, kind: f.kind, hasFunding: f.hasFunding })),
    classes: Object.entries(CLASS_LABELS).map(([id, label]) => ({ id, label })),
  });
}

// Объединённый список инструментов по выбранным источникам: ?feeds=a,b&cls=crypto
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { feeds?: string[]; cls?: AssetClass };
  const feeds = (body.feeds ?? []).filter(Boolean);
  if (!feeds.length) return Response.json({ items: [], errors: {} });
  const results = await Promise.allSettled(feeds.map((f) => listInstruments(f)));
  const map = new Map<string, { key: string; label: string; cls: string; feeds: Record<string, string> }>();
  const errors: Record<string, string> = {};
  results.forEach((r, i) => {
    if (r.status === "rejected") {
      errors[feeds[i]] = r.reason instanceof Error ? r.reason.message : String(r.reason);
      return;
    }
    for (const it of r.value) {
      if (body.cls && it.cls !== body.cls) continue;
      let e = map.get(it.key);
      if (!e) {
        e = { key: it.key, label: it.label, cls: it.cls, feeds: {} };
        map.set(it.key, e);
      }
      e.feeds[feeds[i]] = it.symbol;
    }
  });
  const items = [...map.values()].sort((a, b) => Object.keys(b.feeds).length - Object.keys(a.feeds).length || a.label.localeCompare(b.label));
  return Response.json({ items: items.slice(0, 4000), total: items.length, errors });
}
