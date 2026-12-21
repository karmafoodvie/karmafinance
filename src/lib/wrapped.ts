import { createClient } from "@/lib/supabase/server";
import { buildDashboardData } from "@/lib/dashboard";
import type { BusinessEvent } from "@/lib/supabase/types";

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
  const [cur, before, posTop, shopTop, events, social, ops] = await Promise.all([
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
  ]);
  const pick = <T extends { period_start: string }>(rows: T[] | null, p: string) =>
    (rows ?? []).filter((r) => r.period_start === p);
  return {
    period,
    prev,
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
