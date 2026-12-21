import { createClient } from "@/lib/supabase/server";
import { buildDashboardData } from "@/lib/dashboard";
import type { BusinessEvent } from "@/lib/supabase/types";
import { ACTIVE_LOCATIONS } from "@/lib/constants";
import { format } from "date-fns";
import { de } from "date-fns/locale";

// Karma Wrapped: alle Monatsfakten an einer Stelle. Finanzzahlen kommen aus
// derselben Berechnung wie das Dashboard (buildDashboardData, ein Monat),
// dazu Top-Produkte (POS + Shopify), Ereignisse, Social (social_monthly)
// und Betrieb (ops_monthly, Momentaufnahme aus der Karma-App).

export interface KV {
  metric: string;
  value: number | null;
  detail: Record<string, unknown> | null;
}
export interface SocialKV extends KV {
  platform: string;
}
export interface TopItem {
  name: string;
  revenue: number;
  qty: number | null;
}

export function prevMonth(period: string): string {
  const d = new Date(`${period}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7) + "-01";
}
export function defaultWrappedMonth(): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7) + "-01";
}
export function nextMonth(period: string): string {
  const d = new Date(`${period}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 7) + "-01";
}

async function topPos(period: string): Promise<TopItem[]> {
  const supabase = await createClient();
  const rows: { product_name: string; quantity: number | null; revenue: number | null }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("pos_product_monthly")
      .select("product_name, quantity, revenue")
      .eq("period_start", period)
      .order("id")
      .range(from, from + 999);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const map = new Map<string, TopItem>();
  for (const r of rows) {
    const it = map.get(r.product_name) ?? { name: r.product_name, revenue: 0, qty: 0 };
    it.revenue += Number(r.revenue ?? 0);
    it.qty = (it.qty ?? 0) + Number(r.quantity ?? 0);
    map.set(r.product_name, it);
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5);
}

async function topShopify(period: string): Promise<TopItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("shopify_product_monthly")
    .select("product_title, orders, net_sales")
    .eq("period_start", period)
    .order("net_sales", { ascending: false })
    .limit(5);
  if (error) throw error;
  return (data ?? []).map((r) => ({
    name: r.product_title as string,
    revenue: Number(r.net_sales ?? 0),
    qty: r.orders as number | null,
  }));
}

export async function buildWrapped(period: string) {
  const supabase = await createClient();
  const prev = prevMonth(period);
  const next = nextMonth(period);
  const [cur, before, posTop, shopTop, events, social, ops, tage] = await Promise.all([
    buildDashboardData({ from: period, to: period }),
    buildDashboardData({ from: prev, to: prev }),
    topPos(period),
    topShopify(period),
    supabase
      .from("business_events")
      .select("*")
      .gte("event_date", period)
      .lt("event_date", next)
      .order("event_date"),
    supabase
      .from("social_monthly")
      .select("platform, metric, value, detail, period_start")
      .in("period_start", [period, prev]),
    supabase
      .from("ops_monthly")
      .select("metric, value, detail, period_start")
      .in("period_start", [period, prev]),
    buildTage(period).catch(() => null),
  ]);
  const pick = <T extends { period_start: string }>(rows: T[] | null, p: string) =>
    (rows ?? []).filter((r) => r.period_start === p);
  return {
    period,
    prev,
    tage,
    cur,
    before,
    posTop,
    shopTop,
    events: (events.data ?? []) as BusinessEvent[],
    social: pick(social.data as (SocialKV & { period_start: string })[] | null, period),
    socialPrev: pick(social.data as (SocialKV & { period_start: string })[] | null, prev),
    ops: pick(ops.data as (KV & { period_start: string })[] | null, period),
    opsPrev: pick(ops.data as (KV & { period_start: string })[] | null, prev),
  };
}

// ---- Tageserkenntnisse: Wochentag-Effekt je Standort + Gericht-Mix ----
export interface DayInsight {
  code: string;
  label: string;
  avgByWd: (number | null)[]; // Mo..Fr, Ø Umsatz pro Tag im Monat
  bestWd: number;
  worstWd: number;
  spread: number; // schwächster / stärkster Tag (0..1)
}
export interface DishIdx {
  name: string;
  category: string;
  idx: number;
  n: number;
}
export interface TageData {
  days: DayInsight[];
  bestDay: { date: string; label: string; revenue: number } | null;
  worstDay: { date: string; label: string; revenue: number } | null;
  dishTop: DishIdx[];
  dishLow: DishIdx[];
}

const WD_FROM = "2026-09-07"; // ab hier gleiche Menü-Epoche, stabile Basis
const MIX_CATS = ["Curry", "Dal", "Bowl", "Special", "Biryani"];

async function pageAll<T>(
  q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const isoWd = (d: string) => ((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;

export async function buildTage(period: string): Promise<TageData> {
  const supabase = await createClient();
  const next = nextMonth(period);
  const locs = ACTIVE_LOCATIONS;

  const orders = await pageAll<{ location_code: string; day_date: string; revenue: number | null }>((a, b) =>
    supabase
      .from("pos_order_daily")
      .select("location_code, day_date, revenue")
      .gte("day_date", period)
      .lt("day_date", next)
      .gt("revenue", 0)
      .order("day_date")
      .order("location_code")
      .range(a, b),
  );
  const wk = orders.filter((r) => isoWd(r.day_date) <= 5);

  const days: DayInsight[] = locs.map((loc) => {
    const rows = wk.filter((r) => r.location_code === loc.code);
    const avgByWd = [1, 2, 3, 4, 5].map((wd) => {
      const x = rows.filter((r) => isoWd(r.day_date) === wd).map((r) => Number(r.revenue));
      return x.length ? x.reduce((s, v) => s + v, 0) / x.length : null;
    });
    const vals = avgByWd.map((v, i) => ({ v, i })).filter((o) => o.v != null) as { v: number; i: number }[];
    const hi = vals.reduce((a, b) => (b.v > a.v ? b : a), vals[0] ?? { v: 0, i: 0 });
    const lo = vals.reduce((a, b) => (b.v < a.v ? b : a), vals[0] ?? { v: 0, i: 0 });
    return {
      code: loc.code,
      label: loc.shortName,
      avgByWd,
      bestWd: hi.i,
      worstWd: lo.i,
      spread: hi.v ? lo.v / hi.v : 1,
    };
  });

  // Tagesumsatz über alle aktiven Standorte
  const byDay = new Map<string, number>();
  for (const r of wk) {
    if (!locs.some((l) => (l.code as string) === r.location_code)) continue;
    byDay.set(r.day_date, (byDay.get(r.day_date) ?? 0) + Number(r.revenue));
  }
  const sorted = [...byDay.entries()].sort((a, b) => b[1] - a[1]);
  const fmt = (d: string) => format(new Date(`${d}T00:00:00`), "EEE dd.MM.", { locale: de });
  const mk = (e?: [string, number]) => (e ? { date: e[0], label: fmt(e[0]), revenue: e[1] } : null);

  // Gericht-Mix: Anteil am Tag relativ zum Standort-Wochentag-Schnitt
  const to = next;
  const meals = await pageAll<{ location_code: string; day_date: string; category: string; quantity: number | null }>((a, b) =>
    supabase
      .from("pos_meal_daily")
      .select("location_code, day_date, category, quantity")
      .gte("day_date", WD_FROM)
      .lt("day_date", to)
      .in("category", MIX_CATS)
      .order("day_date")
      .order("location_code")
      .order("category")
      .range(a, b),
  );
  const plan = await pageAll<{ day_date: string; category: string; dish_name: string }>((a, b) =>
    supabase
      .from("menu_plan")
      .select("day_date, category, dish_name")
      .gte("day_date", WD_FROM)
      .lt("day_date", to)
      .in("category", MIX_CATS)
      .order("day_date")
      .order("category")
      .range(a, b),
  );
  const loc = new Set<string>(locs.map((l) => l.code));
  const q = new Map<string, number>(); // loc|date|cat
  const tot = new Map<string, number>(); // loc|date
  for (const m of meals) {
    if (!loc.has(m.location_code) || isoWd(m.day_date) > 5) continue;
    const v = Number(m.quantity ?? 0);
    if (v <= 0) continue;
    q.set(`${m.location_code}|${m.day_date}|${m.category}`, (q.get(`${m.location_code}|${m.day_date}|${m.category}`) ?? 0) + v);
    tot.set(`${m.location_code}|${m.day_date}`, (tot.get(`${m.location_code}|${m.day_date}`) ?? 0) + v);
  }
  const share = new Map<string, { wdcat: string; s: number }>();
  const base = new Map<string, { sum: number; n: number }>();
  for (const [k, v] of q) {
    const [l, d, c] = k.split("|");
    const s = v / tot.get(`${l}|${d}`)!;
    const wdcat = `${l}|${isoWd(d)}|${c}`;
    share.set(k, { wdcat, s });
    const b = base.get(wdcat) ?? { sum: 0, n: 0 };
    b.sum += s;
    b.n += 1;
    base.set(wdcat, b);
  }
  const agg = new Map<string, DishIdx & { sum: number }>();
  for (const p of plan) {
    if (p.day_date < period) continue; // nur Gerichte des gewählten Monats
    for (const l of loc) {
      const sh = share.get(`${l}|${p.day_date}|${p.category}`);
      if (!sh) continue;
      const b = base.get(sh.wdcat)!;
      const idx = sh.s / (b.sum / b.n);
      const a = agg.get(p.dish_name) ?? { name: p.dish_name, category: p.category, idx: 0, n: 0, sum: 0 };
      a.sum += idx;
      a.n += 1;
      agg.set(p.dish_name, a);
    }
  }
  const dishes = [...agg.values()]
    .filter((d) => d.n >= 3)
    .map((d) => ({ name: d.name, category: d.category, n: d.n, idx: d.sum / d.n }))
    .sort((a, b) => b.idx - a.idx);

  return {
    days,
    bestDay: mk(sorted[0]),
    worstDay: mk(sorted[sorted.length - 1]),
    dishTop: dishes.slice(0, 3),
    dishLow: dishes.slice(-3).reverse(),
  };
}
