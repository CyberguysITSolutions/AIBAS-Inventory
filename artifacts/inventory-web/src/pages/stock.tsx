import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, Search } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, Field } from "@/components/ui-bits";
import { LocationSelect } from "@/components/pickers";
import { put, queryClient } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatDate, formatDateTime, formatMoney, formatQty, titleCase } from "@/lib/format";
import type { Movement, StockRow } from "@/lib/types";

export default function Stock() {
  const { me, can } = useSession();
  const { toast } = useToast();
  const [locationId, setLocationId] = useState("");
  const [q, setQ] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [selected, setSelected] = useState<StockRow | null>(null);
  const params = new URLSearchParams({ ...(locationId ? { locationId } : {}), ...(lowOnly ? { low: "1" } : {}) }).toString();
  const stock = useQuery<StockRow[]>({ queryKey: [`/stock${params ? `?${params}` : ""}`] });
  const movements = useQuery<Movement[]>({ queryKey: [`/stock/items/${selected?.itemId}/movements`], enabled: Boolean(selected) });
  const [levels, setLevels] = useState({ parLevel: "", reorderPoint: "", reorderQty: "" });
  const currency = me.company?.currency ?? "PHP";

  const rows = useMemo(() => {
    const s = q.toLowerCase();
    return (stock.data ?? []).filter((r) => !s || r.itemName.toLowerCase().includes(s) || r.sku.toLowerCase().includes(s));
  }, [stock.data, q]);
  const total = rows.reduce((sum, r) => sum + r.value, 0);

  function openRow(r: StockRow) {
    setSelected(r);
    setLevels({ parLevel: r.parLevel?.toString() ?? "", reorderPoint: r.reorderPoint?.toString() ?? "", reorderQty: r.reorderQty?.toString() ?? "" });
  }
  const saveLevels = useMutation({
    mutationFn: () => {
      const num = (v: string) => (v.trim() === "" ? null : Number(v));
      return put("/stock/levels", { itemId: selected!.itemId, locationId: selected!.locationId, parLevel: num(levels.parLevel), reorderPoint: num(levels.reorderPoint), reorderQty: num(levels.reorderQty) });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ predicate: (qq) => String(qq.queryKey[0]).startsWith("/stock") });
      toast({ title: "Levels saved" });
    },
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });

  return (
    <div>
      <PageHeader title="Stock on hand" description={`Live from the stock ledger · ${rows.length} lines · value ${formatMoney(total, currency)}`} />
      <div className="flex flex-col md:flex-row gap-3 mb-4">
        <div className="md:w-72"><LocationSelect value={locationId} onChange={setLocationId} allowAll /></div>
        <div className="relative md:w-72">
          <Search className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm"><Switch checked={lowOnly} onCheckedChange={setLowOnly} /> Low stock only</label>
      </div>
      {stock.isLoading ? <Skeleton className="h-60" /> : !rows.length ? (
        <EmptyState title="Nothing here yet">Stock appears once you receive it or enter opening stock.</EmptyState>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Where</TableHead>
                <TableHead className="text-right">On hand</TableHead>
                <TableHead className="text-right hidden md:table-cell">Par</TableHead>
                <TableHead className="text-right hidden md:table-cell">Value</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.levelId} className="cursor-pointer" onClick={() => openRow(r)}>
                  <TableCell>
                    <div className="font-medium">{r.itemName}</div>
                    <div className="flex gap-1 mt-0.5">
                      {r.low && <Badge variant="destructive" className="gap-1"><AlertTriangle className="w-3 h-3" /> Low</Badge>}
                      {r.expiringOn && <Badge className="gap-1 bg-amber-500 hover:bg-amber-500"><CalendarClock className="w-3 h-3" /> Expires {formatDate(r.expiringOn)}</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm">{r.propertyName}<div className="text-xs text-muted-foreground">{r.locationName}</div></TableCell>
                  <TableCell className="text-right font-medium">{formatQty(r.onHand, r.baseUnit)}</TableCell>
                  <TableCell className="text-right hidden md:table-cell">{formatQty(r.parLevel)}</TableCell>
                  <TableCell className="text-right hidden md:table-cell">{formatMoney(r.value, currency)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Sheet open={selected !== null} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle>{selected.itemName}</SheetTitle>
                <p className="text-sm text-muted-foreground">{selected.propertyName} · {selected.locationName} · {formatQty(selected.onHand, selected.baseUnit)} on hand</p>
              </SheetHeader>
              {can("parLevels") && (
                <form className="grid grid-cols-3 gap-2 mt-6 items-end" onSubmit={(e) => { e.preventDefault(); saveLevels.mutate(); }}>
                  <Field label="Par level" htmlFor="par"><Input id="par" type="number" min="0" step="any" value={levels.parLevel} onChange={(e) => setLevels({ ...levels, parLevel: e.target.value })} /></Field>
                  <Field label="Reorder at" htmlFor="rp"><Input id="rp" type="number" min="0" step="any" value={levels.reorderPoint} onChange={(e) => setLevels({ ...levels, reorderPoint: e.target.value })} /></Field>
                  <Field label="Reorder qty" htmlFor="rq"><Input id="rq" type="number" min="0" step="any" value={levels.reorderQty} onChange={(e) => setLevels({ ...levels, reorderQty: e.target.value })} /></Field>
                  <Button type="submit" className="col-span-3" disabled={saveLevels.isPending}>Save levels</Button>
                </form>
              )}
              <h3 className="font-semibold mt-6 mb-2">Movement history</h3>
              {movements.isLoading ? <Skeleton className="h-40" /> : (
                <div className="space-y-1 text-sm">
                  {(movements.data ?? []).map((m) => (
                    <div key={m.id} className="flex items-start justify-between border-b py-2 gap-3">
                      <div>
                        <div className="font-medium">{titleCase(m.type)} <span className="text-muted-foreground font-normal">· {m.locationName}</span></div>
                        <div className="text-xs text-muted-foreground">
                          {formatDateTime(m.createdAt)}{m.reason ? ` · ${m.reason}` : ""}{m.lotCode ? ` · lot ${m.lotCode}` : ""}{m.expiresOn ? ` (exp ${formatDate(m.expiresOn)})` : ""}
                        </div>
                      </div>
                      <div className={`font-mono ${m.qty < 0 ? "text-destructive" : "text-emerald-600"}`}>{m.qty > 0 ? "+" : ""}{formatQty(m.qty)}</div>
                    </div>
                  ))}
                  {!movements.data?.length && <p className="text-muted-foreground">No movements yet.</p>}
                </div>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
