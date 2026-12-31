import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "wouter";
import { Mail, Plus, Printer, Trash2, Truck } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, Field } from "@/components/ui-bits";
import { ItemPicker, LocationSelect, useItems, useSuppliers } from "@/components/pickers";
import { StatusBadge, keyStarts } from "@/components/status-badge";
import { post, queryClient } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatDate, formatMoney, formatQty } from "@/lib/format";
import type { PoRow, PurchaseOrder } from "@/lib/types";

const FILTERS = [
  { value: "open", label: "Open" },
  { value: "pending_approval", label: "Needs approval" },
  { value: "received", label: "Received" },
  { value: "all", label: "All" },
];
const OPEN = new Set(["draft", "pending_approval", "approved", "sent", "partially_received"]);

export function PurchaseOrderList() {
  const { me, can } = useSession();
  const [filter, setFilter] = useState("open");
  const { data, isLoading } = useQuery<PoRow[]>({ queryKey: ["/purchase-orders"] });
  const rows = (data ?? []).filter((r) => (filter === "all" ? true : filter === "open" ? OPEN.has(r.status) : r.status === filter));
  return (
    <div className="space-y-4">
      <PageHeader
        title="Purchase orders"
        description="Draft, approve and send orders to suppliers, then receive them when the barge comes in."
        actions={can("purchaseOrders") ? <Button asChild><Link href="/purchase-orders/new"><Plus className="w-4 h-4 mr-1" /> New order</Link></Button> : null}
      />
      <Tabs value={filter} onValueChange={setFilter}>
        <TabsList>{FILTERS.map((f) => <TabsTrigger key={f.value} value={f.value}>{f.label}</TabsTrigger>)}</TabsList>
      </Tabs>
      {isLoading ? <Skeleton className="h-40" /> : rows.length === 0 ? (
        <EmptyState title="No purchase orders here">Create one, or accept a reorder suggestion on the AI insights page.</EmptyState>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow><TableHead>#</TableHead><TableHead>Supplier</TableHead><TableHead className="hidden md:table-cell">Deliver to</TableHead><TableHead className="hidden sm:table-cell">Expected</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Total</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} className="cursor-pointer">
                  <TableCell><Link href={`/purchase-orders/${r.id}`} className="font-medium text-primary">PO-{r.number}</Link></TableCell>
                  <TableCell>{r.supplierName}</TableCell>
                  <TableCell className="hidden md:table-cell">{r.propertyName} · {r.locationName}</TableCell>
                  <TableCell className="hidden sm:table-cell">{formatDate(r.expectedOn)}</TableCell>
                  <TableCell><StatusBadge status={r.status} /></TableCell>
                  <TableCell className="text-right">{formatMoney(r.total, me.company?.currency)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

interface PoLineDraft { itemId: string; packId: string; qty: string; unitCost: string }

export function NewPurchaseOrder() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const { me } = useSession();
  const { data: suppliers = [] } = useSuppliers();
  const { data: items = [] } = useItems();
  const [supplierId, setSupplierId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [expectedOn, setExpectedOn] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<PoLineDraft[]>([{ itemId: "", packId: "", qty: "", unitCost: "" }]);
  const set = (i: number, patch: Partial<PoLineDraft>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const valid = lines.filter((l) => l.itemId && Number(l.qty) > 0);
  const total = valid.reduce((s, l) => s + Number(l.qty) * (Number(l.unitCost) || 0), 0);

  const create = useMutation({
    mutationFn: () =>
      post<PurchaseOrder>("/purchase-orders", {
        supplierId, deliverToLocationId: locationId, expectedOn: expectedOn || null, notes,
        lines: valid.map((l) => ({ itemId: l.itemId, packId: l.packId || null, qty: Number(l.qty), unitCost: Number(l.unitCost) || 0 })),
      }),
    onSuccess: async (po) => {
      await queryClient.invalidateQueries(keyStarts("/purchase-orders"));
      navigate(`/purchase-orders/${po.id}`);
    },
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });

  return (
    <div className="max-w-3xl">
      <PageHeader title="New purchase order" description="Saved as a draft. Submit it for approval or send it from the next screen." />
      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Supplier">
              <Select value={supplierId} onValueChange={setSupplierId}>
                <SelectTrigger><SelectValue placeholder="Choose a supplier" /></SelectTrigger>
                <SelectContent>{suppliers.filter((s) => s.active).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Deliver to"><LocationSelect value={locationId} onChange={setLocationId} /></Field>
            <Field label="Expected on"><Input type="date" value={expectedOn} onChange={(e) => setExpectedOn(e.target.value)} /></Field>
          </div>
          <div className="space-y-2">
            {lines.map((line, i) => {
              const item = items.find((x) => x.id === line.itemId);
              const pack = item?.packs.find((p) => p.id === line.packId);
              return (
                <div key={i} className="rounded-md border p-2 flex flex-wrap gap-2 items-center">
                  <div className="w-full md:flex-1 min-w-0">
                    <ItemPicker value={line.itemId} onChange={(id) => {
                      const it = items.find((x) => x.id === id);
                      const big = it?.packs.slice().sort((a, b) => b.qtyInBaseUnits - a.qtyInBaseUnits)[0];
                      set(i, { itemId: id, packId: big?.id ?? "", unitCost: it ? String(Math.round(it.unitCost * (big?.qtyInBaseUnits ?? 1) * 100) / 100) : "" });
                    }} />
                  </div>
                  <Select value={line.packId || "unit"} onValueChange={(v) => {
                    const p = item?.packs.find((x) => x.id === v);
                    set(i, { packId: v === "unit" ? "" : v, unitCost: item ? String(Math.round(item.unitCost * (p?.qtyInBaseUnits ?? 1) * 100) / 100) : line.unitCost });
                  }}>
                    <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="unit">{item ? `Per ${item.baseUnit}` : "Per unit"}</SelectItem>
                      {item?.packs.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Input className="w-24" type="number" min="0" step="any" placeholder="Qty" value={line.qty} onChange={(e) => set(i, { qty: e.target.value })} aria-label="Quantity" />
                  <Input className="w-32" type="number" min="0" step="any" placeholder="Cost each" value={line.unitCost} onChange={(e) => set(i, { unitCost: e.target.value })} aria-label="Cost each" />
                  <span className="text-xs text-muted-foreground w-28">{item && Number(line.qty) > 0 ? `= ${formatQty(Number(line.qty) * (pack?.qtyInBaseUnits ?? 1), item.baseUnit)}` : ""}</span>
                  <Button variant="ghost" size="icon" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 className="w-4 h-4" /></Button>
                </div>
              );
            })}
            <Button variant="outline" size="sm" onClick={() => setLines([...lines, { itemId: "", packId: "", qty: "", unitCost: "" }])}><Plus className="w-4 h-4 mr-1" /> Add item</Button>
          </div>
          <Field label="Notes for the supplier (optional)"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} /></Field>
          <div className="flex items-center justify-between">
            <span className="text-sm">Total <strong>{formatMoney(total, me.company?.currency)}</strong></span>
            <Button disabled={!supplierId || !locationId || !valid.length || create.isPending} onClick={() => create.mutate()}>{create.isPending ? "Saving…" : "Save draft"}</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function PurchaseOrderDetail() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { me, can } = useSession();
  const currency = me.company?.currency ?? "PHP";
  const { data: po, isLoading } = useQuery<PurchaseOrder>({ queryKey: [`/purchase-orders/${id}`] });
  const act = useMutation({
    mutationFn: (action: string) => post<PurchaseOrder>(`/purchase-orders/${id}/${action}`),
    onSuccess: async (next) => {
      await queryClient.invalidateQueries(keyStarts("/purchase-orders", "/briefing", "/dashboard"));
      toast({ title: next.status === "pending_approval" ? "Sent for approval" : `Order ${next.status.replace(/_/g, " ")}` });
    },
    onError: (e: Error) => toast({ title: "Not done", description: e.message, variant: "destructive" }),
  });
  if (isLoading || !po) return <Skeleton className="h-64" />;

  const mailBody = [
    `Hello ${po.supplierName},`,
    "",
    `Please supply the following for ${me.company?.name} (PO-${po.number}), delivered to ${po.propertyName} · ${po.locationName}${po.expectedOn ? ` by ${formatDate(po.expectedOn)}` : ""}:`,
    "",
    ...po.lines.map((l) => `- ${l.qty} × ${l.packName ?? l.baseUnit} ${l.itemName} (${l.sku}) @ ${formatMoney(l.unitCost, currency)}`),
    "",
    `Total: ${formatMoney(po.total, currency)}`,
    po.notes ? `\nNotes: ${po.notes}` : "",
    "",
    "Thank you.",
  ].join("\n");
  const mailto = `mailto:${po.supplierEmail ?? ""}?subject=${encodeURIComponent(`Purchase order PO-${po.number} from ${me.company?.name}`)}&body=${encodeURIComponent(mailBody)}`;

  return (
    <div className="max-w-4xl space-y-4 print:max-w-none">
      <div className="print:hidden">
        <PageHeader
          title={`PO-${po.number}`}
          description={`${po.supplierName} → ${po.propertyName} · ${po.locationName}`}
          actions={<StatusBadge status={po.status} />}
        />
      </div>
      <div className="hidden print:block mb-6">
        <h1 className="text-2xl font-bold">{me.company?.name}: Purchase order PO-{po.number}</h1>
        <p>Supplier: {po.supplierName}{po.supplierEmail ? ` (${po.supplierEmail})` : ""}</p>
        <p>Deliver to: {po.propertyName} · {po.locationName}{po.expectedOn ? ` · expected ${formatDate(po.expectedOn)}` : ""}</p>
      </div>
      <div className="flex flex-wrap gap-2 print:hidden">
        {po.status === "draft" && can("purchaseOrders") && <Button onClick={() => act.mutate("submit")} disabled={act.isPending}>Submit</Button>}
        {po.status === "pending_approval" && can("approvePurchaseOrders") && <Button onClick={() => act.mutate("approve")} disabled={act.isPending}>Approve</Button>}
        {po.status === "approved" && can("purchaseOrders") && <Button onClick={() => act.mutate("send")} disabled={act.isPending}>Mark as sent</Button>}
        {["approved", "sent", "partially_received"].includes(po.status) && can("receive") && (
          <Button variant="secondary" asChild><Link href={`/receive?po=${po.id}`}><Truck className="w-4 h-4 mr-1" /> Receive</Link></Button>
        )}
        <Button variant="outline" onClick={() => window.print()}><Printer className="w-4 h-4 mr-1" /> Print</Button>
        <Button variant="outline" asChild><a href={mailto}><Mail className="w-4 h-4 mr-1" /> Email supplier</a></Button>
        {["draft", "pending_approval", "approved", "sent"].includes(po.status) && can("purchaseOrders") && (
          <Button variant="ghost" className="text-destructive" onClick={() => confirm("Cancel this order?") && act.mutate("cancel")} disabled={act.isPending}>Cancel order</Button>
        )}
      </div>
      <Card>
        <Table>
          <TableHeader>
            <TableRow><TableHead>Item</TableHead><TableHead className="text-right">Ordered</TableHead><TableHead className="text-right hidden sm:table-cell">Each</TableHead><TableHead className="text-right">Received</TableHead><TableHead className="text-right">Total</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            {po.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell>{l.itemName}<div className="text-xs text-muted-foreground">{l.sku}</div></TableCell>
                <TableCell className="text-right">{l.qty} × {l.packName ?? l.baseUnit}<div className="text-xs text-muted-foreground">{formatQty(l.qtyBase, l.baseUnit)}</div></TableCell>
                <TableCell className="text-right hidden sm:table-cell">{formatMoney(l.unitCost, currency)}</TableCell>
                <TableCell className={`text-right ${l.qtyReceived && l.qtyReceived < l.qtyBase ? "text-amber-600" : ""}`}>{formatQty(l.qtyReceived, l.baseUnit)}</TableCell>
                <TableCell className="text-right">{formatMoney(l.lineTotal, currency)}</TableCell>
              </TableRow>
            ))}
            <TableRow><TableCell colSpan={4} className="text-right font-medium">Total</TableCell><TableCell className="text-right font-bold">{formatMoney(po.total, currency)}</TableCell></TableRow>
          </TableBody>
        </Table>
      </Card>
      {po.notes && <p className="text-sm text-muted-foreground">Notes: {po.notes}</p>}
    </div>
  );
}
