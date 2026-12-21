import Link from "next/link";
import { format } from "date-fns";
import { de } from "date-fns/locale";
import { buildWrapped, defaultWrappedMonth, prevMonth, nextMonth } from "@/lib/wrapped";
import type { KV, SocialKV } from "@/lib/wrapped";
import { formatEur, formatPercent, formatShare } from "@/lib/calculations";
import { StatTile } from "@/components/ui/StatTile";
import { Card, CardHeader } from "@/components/ui/Card";
import { LocationBarChart } from "@/components/charts/LocationBarChart";

const nf = new Intl.NumberFormat("de-AT", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("de-AT", { maximumFractionDigits: 1 });

const WD = ["Mo", "Di", "Mi", "Do", "Fr"];

function momPct(cur: number | null, prev: number | null): number | null {
  if (cur == null || prev == null || prev === 0) return null;
  return ((cur - prev) / prev) * 100;
}
function Mom({ cur, prev }: { cur: number | null; prev: number | null }) {
  const p = momPct(cur, prev);
  if (p == null) return <span className="text-xs text-ink/40">kein Vormonat</span>;
  return (
    <span className={`text-xs font-semibold ${p >= 0 ? "text-ink" : "text-orange"}`}>
      {p >= 0 ? "▲" : "▼"} {formatPercent(p)} <span className="font-normal text-ink/45">vs. Vormonat</span>
    </span>
  );
}
function kv(rows: KV[], metric: string): number | null {
  return rows.find((r) => r.metric === metric)?.value ?? null;
}
function skv(rows: SocialKV[], platform: string, metric: string) {
  return rows.find((r) => r.platform === platform && r.metric === metric) ?? null;
}

function Big({ label, value, sub }: { label: string; value: string; sub?: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-ink p-4 text-cream">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-neon">{label}</p>
      <p className="font-heading text-2xl text-neon mt-2 leading-none">{value}</p>
      {sub && <div className="mt-2 text-xs text-cream/70">{sub}</div>}
    </div>
  );
}

function TopList({ items, unit }: { items: { name: string; revenue: number; qty: number | null }[]; unit: string }) {
  if (!items.length) return <p className="text-sm text-ink/45">Keine Daten für diesen Monat.</p>;
  return (
    <ol className="space-y-1.5 text-sm">
      {items.map((it, i) => (
        <li key={it.name} className="flex items-baseline justify-between gap-3">
          <span><span className="text-ink/40 mr-2">{i + 1}.</span>{it.name}</span>
          <span className="tabular-nums text-ink/70">
            {formatEur(it.revenue)}{it.qty ? ` · ${nf.format(it.qty)} ${unit}` : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}

export default async function WrappedPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const params = await searchParams;
  const period = /^\d{4}-\d{2}$/.test(params.m ?? "") ? `${params.m}-01` : defaultWrappedMonth();
  const w = await buildWrapped(period);
  const label = format(new Date(`${period}T00:00:00`), "LLLL yyyy", { locale: de });
  const k = w.cur.kpis;
  const kb = w.before.kpis;

  const streams = [
    { label: "Shops", cur: k.currentShops, prev: kb.currentShops },
    { label: "Webshop", cur: k.currentShopify, prev: kb.currentShopify },
    { label: "Lieferdienste", cur: k.currentDelivery, prev: kb.currentDelivery },
    { label: "B2B", cur: k.currentB2B, prev: kb.currentB2B },
    { label: "Catering", cur: k.currentCatering, prev: kb.currentCatering },
    { label: "Too Good To Go", cur: k.currentTgtgNet, prev: kb.currentTgtgNet },
  ];
  const best = [...w.cur.locationBar].sort((a, b) => b.value - a.value)[0];

  const eintraege = kv(w.ops, "eintraege");
  const ausverkauft = kv(w.ops, "ausverkauft");
  const restE = kv(w.ops, "rest_eintraege");
  const restP = kv(w.ops, "rest_portionen");
  const pAusv = eintraege ? (ausverkauft! / eintraege) * 100 : null;
  const pRest = eintraege ? (restE! / eintraege) * 100 : null;
  const pAusvPrev = kv(w.opsPrev, "eintraege") ? (kv(w.opsPrev, "ausverkauft")! / kv(w.opsPrev, "eintraege")!) * 100 : null;

  const socialRows = w.social as SocialKV[];
  const socialPrev = w.socialPrev as SocialKV[];
  const igFollowers = skv(socialRows, "instagram", "followers");
  const hasSocial = socialRows.length > 0;
  const partial = socialRows.some((r) => (r.detail as { teilmonat?: boolean } | null)?.teilmonat);
  const zeitraum = (socialRows.find((r) => (r.detail as { zeitraum?: string } | null)?.zeitraum)?.detail as { zeitraum?: string } | null)?.zeitraum;

  const SOC: { platform: string; title: string; items: [string, string][] }[] = [
    { platform: "instagram", title: "Instagram", items: [["followers", "Follower"], ["profilaufrufe", "Profilaufrufe"], ["neue_follower", "Neue Follower"], ["beitraege_gesamt", "Beiträge gesamt"]] },
    { platform: "tiktok", title: "TikTok", items: [["followers", "Follower"], ["video_aufrufe", "Video-Aufrufe"], ["likes", "Likes"], ["kommentare", "Kommentare"], ["shares", "Shares"]] },
    { platform: "pinterest", title: "Pinterest", items: [["impressionen", "Impressionen"], ["klicks", "Klicks"]] },
    { platform: "search_console", title: "Google-Suche", items: [["klicks", "Klicks"], ["impressionen", "Impressionen"]] },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <h1 className="font-heading text-xl">Karma Wrapped</h1>
        <div className="flex items-center gap-2 text-sm">
          <Link className="rounded-full border border-ink/15 px-3 py-1.5 hover:bg-ink/5" href={`/wrapped?m=${prevMonth(period).slice(0, 7)}`}>← Vormonat</Link>
          <Link className="rounded-full border border-ink/15 px-3 py-1.5 hover:bg-ink/5" href={`/wrapped?m=${nextMonth(period).slice(0, 7)}`}>Nächster →</Link>
        </div>
      </div>

      <div className="rounded-3xl p-6 mb-6 bg-gradient-to-br from-neon to-orange text-ink">
        <p className="font-heading text-xs">KARMA WRAPPED</p>
        <p className="font-heading text-3xl mt-2 capitalize">{label}</p>
        <p className="text-sm mt-2">
          {formatEur(k.currentTotal)} Gesamtumsatz
          {best ? ` · stärkster Standort: ${best.label}` : ""}
        </p>
      </div>

      <h2 className="font-heading text-sm mb-3">💰 Umsatz</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
        <StatTile label="Gesamtumsatz" value={formatEur(k.currentTotal)} sub="alle Ströme" yoy={k.totalYoy} />
        {streams.map((s) => (
          <div key={s.label} className="rounded-2xl border border-ink/10 bg-white/70 p-4 flex flex-col gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-ink/45">{s.label}</span>
            <span className="font-heading text-2xl leading-none">{formatEur(s.cur)}</span>
            <Mom cur={s.cur ?? null} prev={s.prev ?? null} />
          </div>
        ))}
        <div className="rounded-2xl border border-ink/10 bg-white/70 p-4 flex flex-col gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-ink/45">Gesamt vs. Vormonat</span>
          <span className="font-heading text-2xl leading-none">{formatEur(k.currentTotal)}</span>
          <Mom cur={k.currentTotal} prev={kb.currentTotal} />
        </div>
      </div>
      <p className="text-[11px] text-ink/40 mb-6">Webshop = Auszahlung nach Shopify-Gebühren, Lieferdienste = Auszahlung nach Provision, Too Good To Go = netto. Fehlt ein Monat bei einem Kanal, ist er noch nicht erfasst.</p>

      <div className="grid lg:grid-cols-2 gap-4 mb-6">
        <Card>
          <CardHeader title="Standorte" subtitle="Umsatz im Monat" />
          {w.cur.locationBar.length ? <LocationBarChart data={w.cur.locationBar} /> : <p className="text-sm text-ink/45">Keine Daten.</p>}
        </Card>
        <Card>
          <CardHeader title="Too Good To Go" subtitle="Lebensmittelrettung" />
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><p className="text-ink/45 text-xs">Gerettete Sackerl</p><p className="font-heading text-xl">{k.currentTgtgMeals != null ? nf.format(k.currentTgtgMeals) : "–"}</p></div>
            <div><p className="text-ink/45 text-xs">Netto-Auszahlung</p><p className="font-heading text-xl">{formatEur(k.currentTgtgNet)}</p></div>
            <div><p className="text-ink/45 text-xs">Brutto</p><p className="font-heading text-xl">{formatEur(k.currentTgtgGross)}</p></div>
            <div><p className="text-ink/45 text-xs">Gebühr</p><p className="font-heading text-xl">{formatEur(k.currentTgtgFee)}</p></div>
          </div>
        </Card>
      </div>

      {w.tage && w.tage.days.some((d) => d.avgByWd.some((v) => v != null)) && (
        <>
          <h2 className="font-heading text-sm mb-3">📅 Tageserkenntnisse</h2>
          <Card className="mb-3">
            <CardHeader title="Ø Umsatz je Wochentag" subtitle="Lunch-Locations, nur Tage mit Umsatz · grün = stärkster, orange = schwächster Tag" />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-ink/45">
                    <th className="py-1 pr-3 font-medium">Standort</th>
                    {WD.map((d) => (<th key={d} className="py-1 px-2 font-medium text-right">{d}</th>))}
                    <th className="py-1 pl-3 font-medium text-right">schwächster / stärkster</th>
                  </tr>
                </thead>
                <tbody>
                  {w.tage.days.map((d) => (
                    <tr key={d.code} className="border-t border-ink/10">
                      <td className="py-1.5 pr-3">{d.label}</td>
                      {d.avgByWd.map((v, i) => (
                        <td
                          key={i}
                          className={`py-1.5 px-2 text-right tabular-nums ${i === d.bestWd ? "font-semibold text-emerald-700" : ""} ${i === d.worstWd ? "font-semibold text-orange" : ""}`}
                        >
                          {v != null ? formatEur(v) : "–"}
                        </td>
                      ))}
                      <td className="py-1.5 pl-3 text-right tabular-nums">{formatShare(d.spread * 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-ink/40 mt-3">Büro-Standorte (Börse, Laurenzerberg) hängen stark am Wochentag, Stadtplatz und Inkustraße sind gleichmäßiger. Ein niedriger Wert in der letzten Spalte heißt: großer Unterschied zwischen den Tagen.</p>
          </Card>
          <div className="grid lg:grid-cols-2 gap-4 mb-6">
            <Card>
              <CardHeader title="Stärkster / schwächster Tag" subtitle="Summe aller Lunch-Locations (Mo–Fr)" />
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><p className="text-ink/45 text-xs">Stärkster Tag</p><p className="font-heading text-xl">{w.tage.bestDay?.label ?? "–"}</p><p className="text-xs text-ink/55">{formatEur(w.tage.bestDay?.revenue ?? null)}</p></div>
                <div><p className="text-ink/45 text-xs">Schwächster Tag</p><p className="font-heading text-xl">{w.tage.worstDay?.label ?? "–"}</p><p className="text-xs text-ink/55">{formatEur(w.tage.worstDay?.revenue ?? null)}</p></div>
              </div>
            </Card>
            <Card>
              <CardHeader title="Gerichte: Mix-Effekt" subtitle="Anteil am Tag im Vergleich zum üblichen Anteil an diesem Wochentag (1,00 = normal)" />
              {w.tage.dishTop.length ? (
                <div className="text-sm space-y-1">
                  {w.tage.dishTop.map((d) => (<p key={d.name}>▲ {d.name} <span className="tabular-nums text-ink/55">{d.idx.toFixed(2).replace(".", ",")}×</span></p>))}
                  {w.tage.dishLow.map((d) => (<p key={d.name}>▼ {d.name} <span className="tabular-nums text-ink/55">{d.idx.toFixed(2).replace(".", ",")}×</span></p>))}
                </div>
              ) : <p className="text-sm text-ink/45">Zu wenige Gerichte-Daten in diesem Monat.</p>}
              <p className="text-[11px] text-ink/40 mt-3">Gerichte verschieben vor allem die Verteilung (Mix), kaum den Tagesumsatz. Der Tag zählt mehr als das Gericht.</p>
            </Card>
          </div>
        </>
      )}

      <h2 className="font-heading text-sm mb-3">🏆 Top-Produkte</h2>
      <div className="grid lg:grid-cols-2 gap-4 mb-6">
        <Card><CardHeader title="Lunch-Locations (POS)" subtitle="nach Umsatz" /><TopList items={w.posTop} unit="Stk." /></Card>
        <Card><CardHeader title="Webshop (Shopify)" subtitle="nach Nettoumsatz · Zahl = Bestellungen" /><TopList items={w.shopTop} unit="Best." /></Card>
      </div>

      <h2 className="font-heading text-sm mb-3">🍛 Betrieb (Karma-App)</h2>
      {eintraege ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-2">
            <Big label="Ausverkauft" value={formatShare(pAusv)} sub={<>{nf.format(ausverkauft ?? 0)} von {nf.format(eintraege)} Einträgen{pAusvPrev != null && pAusv != null ? ` · Vormonat ${formatShare(pAusvPrev)}` : ""}</>} />
            <Big label="Mit Rest (>4 Port.)" value={formatShare(pRest)} sub={<>{nf.format(restE ?? 0)} Einträge</>} />
            <Big label="Reste gesamt" value={`${nf.format(restP ?? 0)} Port.`} sub="nicht ausverkaufte Gerichte" />
            <Big label="Gäste-Bewertung" value={kv(w.ops, "gaeste_schnitt") != null ? `${nf1.format(kv(w.ops, "gaeste_schnitt")!)} / 5` : "–"} sub={kv(w.ops, "gaeste_bewertungen") != null ? `${nf.format(kv(w.ops, "gaeste_bewertungen")!)} Bewertungen` : undefined} />
          </div>
          <p className="text-[11px] text-ink/40 mb-6">Betriebszahlen aus der Entsorgungs-Erfassung der vier Lunch-Locations (Momentaufnahme).</p>
        </>
      ) : (
        <Card className="mb-6"><p className="text-sm text-ink/55">Für diesen Monat sind noch keine Betriebszahlen hinterlegt.</p></Card>
      )}

      <h2 className="font-heading text-sm mb-3">📱 Social Media</h2>
      {hasSocial ? (
        <>
          <div className="grid sm:grid-cols-2 gap-4 mb-2">
            {SOC.map((p) => {
              const rows = p.items.map(([m, l]) => ({ l, r: skv(socialRows, p.platform, m), pr: skv(socialPrev, p.platform, m) })).filter((x) => x.r && x.r.value != null);
              if (!rows.length) return null;
              return (
                <Card key={p.platform}>
                  <CardHeader title={p.title} />
                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    {rows.map((x) => (
                      <div key={x.l}>
                        <dt className="text-xs text-ink/45">{x.l}</dt>
                        <dd className="font-heading text-xl">{nf.format(x.r!.value!)}</dd>
                        {x.pr?.value != null && <Mom cur={x.r!.value} prev={x.pr.value} />}
                      </div>
                    ))}
                  </dl>
                </Card>
              );
            })}
          </div>
          <p className="text-[11px] text-ink/40 mb-6">
            {partial ? `Teilmonat: Aufrufe und Interaktionen nur für ${zeitraum ?? "einen Teil des Monats"} verfügbar (Follower = aktueller Stand). ` : ""}
            Quelle: Supermetrics{igFollowers ? "" : ""}. Reichweite-Summen über mehrere Tage sind bei Instagram nicht addierbar und deshalb weggelassen.
          </p>
        </>
      ) : (
        <Card className="mb-6"><p className="text-sm text-ink/55">Für diesen Monat sind keine Social-Zahlen hinterlegt. Supermetrics liefert im aktuellen Tarif nur die letzten rund 2 Wochen; Instagram, TikTok, Pinterest und Search Console werden deshalb ab Dezember monatlich festgehalten.</p></Card>
      )}

      <h2 className="font-heading text-sm mb-3">📌 Ereignisse im Monat</h2>
      <Card className="mb-6">
        {w.events.length ? (
          <ul className="space-y-1.5 text-sm">
            {w.events.map((e) => (
              <li key={e.id}><span className="text-ink/45 mr-2">{format(new Date(`${e.event_date}T00:00:00`), "dd.MM.")}</span><b>{e.title}</b>{e.note ? ` – ${e.note}` : ""}</li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink/45">Keine Ereignisse eingetragen.</p>
        )}
      </Card>
    </div>
  );
}
