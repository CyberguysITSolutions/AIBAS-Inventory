import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearch } from "wouter";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Field } from "@/components/ui-bits";
import { LocationSelect, useSuppliers } from "@/components/pickers";
import { LineEditor, cleanLines, type Line } from "@/components/line-editor";
import { keyStarts } from "@/components/status-badge";
import { get, post, queryClient } from "@/lib/api";
import { formatDate, formatQty } from "@/lib/format";
import type { PoRow, PurchaseOrder } from "@/lib/types";

interface RecvLine { lineId: string; received: string; damaged: string; lotCode: string; expiresOn: string }

export default function Receive() {
  const { toast } = useToast();
  const search = useSearch();
  const initialPo = new URLSearchParams(search).get("po") ?? "";
  const [mode, setMode] = useState<"po" | "direct">("po");
  const [poId, setPoId] = useState(initialPo);
  const [reference, setReference] = useState("");
  const { data: pos = [] } = useQuery<PoRow[]>({ queryKey: ["/purchase-orders"] });
  const openPos = pos.filter((p) => ["approved", "sent", "partially_received"].includes(p.status));
  const { data: po } = useQuery<PurchaseOrder>({ queryKey: [`/purchase-orders/${poId}`], enabled: Boolean(poId), queryFn: () => get(`/purchase-orders/${poId}`) });
  const [recv, setRecv] = useState<RecvLine[]>([]);
  useEffect(() => {
    if (po) setRecv(po.lines.map((l) => ({ lineId: l.id, received: String(Math.max(0, l.qtyBase - l.qtyReceived)), damaged: "", lotCode: "", expiresOn: "" })));
  }, [po]);
  const setR = (i: number, patch: Partial<RecvLine>) => setRecv(recv.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  // Direct receipt (no purchase order)
  const { data: suppliers = [] } = useSuppliers();
  const [locationId, setLocationId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [lines, setLines] = useState<Line[]>([{ itemId: "", qty: "" }]);

  const missingExpiry = useMemo(
    () => (po ? po.lines.some((l, i) => l.trackExpiry && Number(recv[i]?.received) > 0 && !recv[i]?.expiresOn) : false),
    [po, recv],
  );

  const submit = useMutation({
    mutationFn: () => {
      if (mode === "po" && po) {
        return post("/receipts", {
          locationId: po.deliverToLocationId, purchaseOrderId: po.id, reference,
          lines: po.lines
            .map((l, i) => ({ l, r: recv[i]! }))
            .filter(({ r }) => Number(r.received) > 0 || Number(r.damaged) > 0)
            .map(({ l, r }) => ({ purchaseOrderLineId: l.id, itemId: l.itemId, qtyReceived: Number(r.received) || 0, qtyDamaged: Number(r.damaged) || 0, lotCode: r.lotCode || null, expiresOn: r.expiresOn || null })),
        });
      }
      return post("/receipts", {
        locationId, supplierId: supplierId || null, reference,
        lines: cleanLines(lines).map((l) => ({ itemId: l.itemId, qtyReceived: Number(l.qty), unitCost: l.unitCost ? Number(l.unitCost) : null, lotCode: l.lotCode || null, expiresOn: l.expiresOn || null })),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries(keyStarts("/stock", "/purchase-orders", "/receipts", "/briefing", "/dashboard"));
      toast({ title: "Delivery received", description: "Stock has been added." });
      setReference("");
      setLines([{ itemId: "", qty: "" }]);
      if (mode === "po") setPoId("");
    },
    onError: (e: Error) => toast({ title: "Not received", description: e.message, variant: "destructive" }),
  });

  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title="Receiving" description="Check a delivery against its purchase order. Received stock is added to the storeroom right away." />
      <Tabs value={mode} onValueChange={(v) => setMode(v as "po" | "direct")}>
        <TabsList className="grid grid-cols-2 w-full sm:w-96">
          <TabsTrigger value="po">Against a purchase order</TabsTrigger>
          <TabsTrigger value="direct">Without an order</TabsTrigger>
        </TabsList>
      </Tabs>
      {mode === "po" ? (
        <Card>
          <CardContent className="p-4 space-y-4">
            <Field label="Purchase order">
              <Select value={poId} onValueChange={setPoId}>
                <SelectTrigger><SelectValue placeholder={openPos.length ? "Choose an order" : "No orders waiting for delivery"} /></SelectTrigger>
                <SelectContent>
                  {openPos.map((p) => <SelectItem key={p.id} value={p.id}>PO-{p.number} · {p.supplierName} → {p.propertyName}, {p.locationName}{p.expectedOn ? ` · ${formatDate(p.expectedOn)}` : ""}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            {po && (
              <>
                <p className="text-sm text-muted-foreground">Delivering to <strong>{po.propertyName} · {po.locationName}</strong>. Quantities are in base units; the outstanding amount is filled in.</p>
                <div className="space-y-2">
                  {po.lines.map((l, i) => {
                    const r = recv[i];
                    if (!r) return null;
                    const outstanding = Math.max(0, l.qtyBase - l.qtyReceived);
                    const short = Number(r.received) + Number(r.damaged || 0) < outstanding;
                    return (
                      <div key={l.id} className="rounded-md border p-3 space-y-2">
                        <div className="flex justify-between gap-2 text-sm">
                          <span className="font-medium">{l.itemName}</span>
                          <span className="text-muted-foreground">ordered {formatQty(l.qtyBase, l.baseUnit)}{l.qtyReceived ? ` · ${formatQty(l.qtyReceived, l.baseUnit)} already in` : ""}</span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Field label={`Good (${l.baseUnit})`}><Input className="w-28" type="number" min="0" step="any" value={r.received} onChange={(e) => setR(i, { received: e.target.value })} /></Field>
                          <Field label="Damaged"><Input className="w-24" type="number" min="0" step="any" value={r.damaged} onChange={(e) => setR(i, { damaged: e.target.value })} /></Field>
                          {l.trackExpiry && (
                            <>
                              <Field label="Lot"><Input className="w-28" value={r.lotCode} onChange={(e) => setR(i, { lotCode: e.target.value })} /></Field>
                              <Field label="Expires"><Input className="w-40" type="date" value={r.expiresOn} onChange={(e) => setR(i, { expiresOn: e.target.value })} /></Field>
                            </>
                          )}
                        </div>
                        {short && outstanding > 0 && <p className="text-xs text-amber-600">Short by {formatQty(outstanding - Number(r.received) - Number(r.damaged || 0), l.baseUnit)}; the order stays open for the rest.</p>}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            <Field label="Delivery note or invoice number (optional)"><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
            {missingExpiry && <p className="text-xs text-amber-600">Add expiry dates so the oldest stock is used first.</p>}
            <Button className="w-full" size="lg" disabled={!po || submit.isPending} onClick={() => submit.mutate()}>{submit.isPending ? "Saving…" : "Receive delivery"}</Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Delivery without an order</CardTitle></CardHeader>
          <CardContent className="p-4 pt-0 space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Storeroom"><LocationSelect value={locationId} onChange={setLocationId} /></Field>
              <Field label="Supplier (optional)">
                <Select value={supplierId} onValueChange={setSupplierId}>
                  <SelectTrigger><SelectValue placeholder="Choose a supplier" /></SelectTrigger>
                  <SelectContent>{suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            </div>
            <LineEditor lines={lines} onChange={setLines} withLots withCost />
            <Field label="Delivery note or invoice number (optional)"><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
            <Button className="w-full" size="lg" disabled={!locationId || !cleanLines(lines).length || submit.isPending} onClick={() => submit.mutate()}>{submit.isPending ? "Saving…" : "Receive delivery"}</Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
