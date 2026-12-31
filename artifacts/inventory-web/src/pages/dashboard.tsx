import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, CalendarClock, Ship } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui-bits";
import { useSession } from "@/lib/session";
import { formatDate, formatMoney, formatQty } from "@/lib/format";
import type { StockRow } from "@/lib/types";

interface Lot { lotId: string; itemName: string; baseUnit: string; propertyName: string; locationName: string; expiresOn: string; qty: number }
interface SupplyRun { id: string; name: string; departsOn: string; arrivesOn: string }
interface DemandEvent { id: string; name: string; propertyName: string; startsOn: string; endsOn: string }

export default function Dashboard() {
  const { me } = useSession();
  const currency = me.company?.currency ?? "PHP";
  const stock = useQuery<StockRow[]>({ queryKey: ["/stock"] });
  const lots = useQuery<Lot[]>({ queryKey: ["/stock/lots?within=14"] });
  const runs = useQuery<SupplyRun[]>({ queryKey: ["/supply-runs?upcoming=1"] });
  const events = useQuery<DemandEvent[]>({ queryKey: ["/events?upcoming=1"] });

  const byProperty = useMemo(() => {
    const map = new Map<string, { value: number; low: number }>();
    for (const r of stock.data ?? []) {
      const cur = map.get(r.propertyName) ?? { value: 0, low: 0 };
      cur.value += r.value;
      if (r.low) cur.low += 1;
      map.set(r.propertyName, cur);
    }
    return [...map.entries()].sort((a, b) => b[1].value - a[1].value);
  }, [stock.data]);
  const low = (stock.data ?? []).filter((r) => r.low);
  const totalValue = (stock.data ?? []).reduce((s, r) => s + r.value, 0);

  return (
    <div className="space-y-6">
      <PageHeader title={`Good day${me.user?.name && !me.user.name.includes("@") ? `, ${me.user.name.split(" ")[0]}` : ""}`} description={`${me.company?.name} · all properties at a glance`} />
      {stock.isLoading ? <Skeleton className="h-24" /> : (
        <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
          <StatCard label="Stock value" value={formatMoney(totalValue, currency)} />
          <StatCard label="Low stock lines" value={low.length} tone={low.length ? "bad" : "good"} />
          <StatCard label="Expiring in 14 days" value={lots.data?.length ?? 0} tone={lots.data?.length ? "warn" : undefined} />
          <StatCard label="Next supply run" value={runs.data?.[0] ? formatDate(runs.data[0].arrivesOn) : "—"} hint={runs.data?.[0]?.name} />
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-destructive" /> Low stock</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            {low.slice(0, 10).map((r) => (
              <div key={r.levelId} className="flex justify-between border-b py-1.5">
                <span>{r.itemName}<span className="text-muted-foreground"> · {r.propertyName}, {r.locationName}</span></span>
                <span className="font-medium">{formatQty(r.onHand, r.baseUnit)}</span>
              </div>
            ))}
            {low.length === 0 && <p className="text-muted-foreground">Nothing is below its reorder point.</p>}
            {low.length > 10 && <Link href="/stock" className="text-primary text-xs">See all {low.length}</Link>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><CalendarClock className="w-4 h-4 text-amber-500" /> Expiring soon</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            {(lots.data ?? []).slice(0, 10).map((l) => (
              <div key={l.lotId} className="flex justify-between border-b py-1.5">
                <span>{l.itemName}<span className="text-muted-foreground"> · {l.propertyName}, {l.locationName}</span></span>
                <span>{formatQty(l.qty, l.baseUnit)} · {formatDate(l.expiresOn)}</span>
              </div>
            ))}
            {!lots.data?.length && <p className="text-muted-foreground">Nothing expires in the next 14 days.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Stock value by property</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            {byProperty.map(([name, v]) => (
              <div key={name} className="flex justify-between border-b py-1.5">
                <span>{name}{v.low ? <span className="text-destructive"> · {v.low} low</span> : null}</span>
                <span className="font-medium">{formatMoney(v.value, currency)}</span>
              </div>
            ))}
            {!byProperty.length && <p className="text-muted-foreground">No stock yet.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Ship className="w-4 h-4" /> Coming up</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            {(runs.data ?? []).slice(0, 3).map((r) => (
              <div key={r.id} className="flex justify-between border-b py-1.5"><span>{r.name}</span><span>arrives {formatDate(r.arrivesOn)}</span></div>
            ))}
            {(events.data ?? []).slice(0, 5).map((e) => (
              <div key={e.id} className="flex justify-between border-b py-1.5"><span>{e.name} · {e.propertyName}</span><span>{formatDate(e.startsOn)}</span></div>
            ))}
            {!runs.data?.length && !events.data?.length && <p className="text-muted-foreground">Add supply runs and events under Setup.</p>}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
