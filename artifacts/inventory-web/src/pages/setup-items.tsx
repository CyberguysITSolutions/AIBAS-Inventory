import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Plus, Search, Snowflake, Trash2, CalendarClock } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, Field } from "@/components/ui-bits";
import { useSuppliers } from "@/components/pickers";
import { fieldErrors, patch, post, queryClient } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatMoney } from "@/lib/format";
import type { Category, Item } from "@/lib/types";

interface Form {
  sku: string; name: string; categoryId: string; baseUnit: string; coldStorage: boolean; trackExpiry: boolean;
  barcode: string; defaultSupplierId: string; unitCost: string; active: boolean;
  packs: Array<{ name: string; qtyInBaseUnits: string }>;
}
const blank: Form = {
  sku: "", name: "", categoryId: "", baseUnit: "piece", coldStorage: false, trackExpiry: false, barcode: "",
  defaultSupplierId: "", unitCost: "0", active: true, packs: [],
};

export default function SetupItems() {
  const { can, me } = useSession();
  const { toast } = useToast();
  const items = useQuery<Item[]>({ queryKey: ["/items?all=1"] });
  const categories = useQuery<Category[]>({ queryKey: ["/categories"] });
  const suppliers = useSuppliers();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Item | "new" | null>(null);
  const [form, setForm] = useState<Form>(blank);
  const [newCategory, setNewCategory] = useState("");
  const currency = me.company?.currency ?? "PHP";

  const list = useMemo(() => {
    const s = q.toLowerCase();
    return (items.data ?? []).filter((i) => !s || i.name.toLowerCase().includes(s) || i.sku.toLowerCase().includes(s) || i.barcode === q);
  }, [items.data, q]);

  function open(row: Item | "new") {
    setEditing(row);
    setForm(
      row === "new"
        ? blank
        : {
            sku: row.sku, name: row.name, categoryId: row.categoryId ?? "", baseUnit: row.baseUnit, coldStorage: row.coldStorage,
            trackExpiry: row.trackExpiry, barcode: row.barcode ?? "", defaultSupplierId: row.defaultSupplierId ?? "",
            unitCost: String(row.unitCost), active: row.active,
            packs: row.packs.map((p) => ({ name: p.name, qtyInBaseUnits: String(p.qtyInBaseUnits) })),
          },
    );
  }

  const save = useMutation({
    mutationFn: async () => {
      let categoryId = form.categoryId || null;
      if (newCategory.trim()) {
        const c = await post<Category>("/categories", { name: newCategory.trim() });
        categoryId = c.id;
      }
      const body = {
        ...form,
        categoryId,
        defaultSupplierId: form.defaultSupplierId || null,
        unitCost: Number(form.unitCost) || 0,
        packs: form.packs.filter((p) => p.name.trim()).map((p) => ({ name: p.name.trim(), qtyInBaseUnits: Number(p.qtyInBaseUnits) })),
      };
      return editing === "new" ? post("/items", body) : patch(`/items/${(editing as Item).id}`, body);
    },
    onSuccess: async () => {
      setNewCategory("");
      await queryClient.invalidateQueries();
      setEditing(null);
      toast({ title: "Item saved" });
    },
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  const errors = fieldErrors(save.error);
  const canEdit = can("catalog");

  return (
    <div>
      <PageHeader
        title="Items"
        description="Everything you stock, with its base unit (what you count) and pack sizes (what you buy)."
        actions={canEdit && <Button onClick={() => open("new")}><Plus className="w-4 h-4 mr-1" /> Add item</Button>}
      />
      <div className="relative mb-4 max-w-sm">
        <Search className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
        <Input className="pl-9" placeholder="Search name, SKU or barcode" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {items.isLoading ? (
        <Skeleton className="h-60" />
      ) : !list.length ? (
        <EmptyState title={q ? "No matching items" : "No items yet"}>{canEdit && !q && "Add items one by one here."}</EmptyState>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="hidden md:table-cell">Category</TableHead>
                <TableHead>Unit</TableHead>
                <TableHead className="hidden md:table-cell">Packs</TableHead>
                <TableHead className="text-right">Unit cost</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((i) => (
                <TableRow key={i.id} className={i.active ? "" : "opacity-50"}>
                  <TableCell>
                    <div className="font-medium flex items-center gap-1.5">
                      {i.name}
                      {i.coldStorage && <Snowflake className="w-3.5 h-3.5 text-sky-500" aria-label="Cold storage" />}
                      {i.trackExpiry && <CalendarClock className="w-3.5 h-3.5 text-amber-500" aria-label="Tracks expiry" />}
                    </div>
                    <div className="text-xs text-muted-foreground">{i.sku}{i.barcode ? ` · ${i.barcode}` : ""}</div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{i.categoryName ?? "—"}</TableCell>
                  <TableCell>{i.baseUnit}</TableCell>
                  <TableCell className="hidden md:table-cell text-xs">{i.packs.map((p) => `${p.name} (${p.qtyInBaseUnits})`).join(", ") || "—"}</TableCell>
                  <TableCell className="text-right">{formatMoney(i.unitCost, currency)}</TableCell>
                  <TableCell className="text-right">{canEdit && <Button variant="ghost" size="sm" onClick={() => open(i)}>Edit</Button>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editing === "new" ? "Add item" : "Edit item"}</DialogTitle></DialogHeader>
          <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <Field label="Name" htmlFor="name" error={errors["name"]}>
              <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </Field>
            <Field label="SKU" htmlFor="sku" error={errors["sku"]}>
              <Input id="sku" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} required />
            </Field>
            <Field label="Base unit" htmlFor="unit" hint="What you count: bottle, kg, piece…">
              <Input id="unit" value={form.baseUnit} onChange={(e) => setForm({ ...form, baseUnit: e.target.value })} required />
            </Field>
            <Field label={`Unit cost (${currency})`} htmlFor="cost" hint="Per base unit; updated automatically when you receive stock.">
              <Input id="cost" type="number" min="0" step="0.01" value={form.unitCost} onChange={(e) => setForm({ ...form, unitCost: e.target.value })} />
            </Field>
            <Field label="Category">
              <Select value={form.categoryId || "none"} onValueChange={(v) => setForm({ ...form, categoryId: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No category</SelectItem>
                  {(categories.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Input className="mt-2" placeholder="…or type a new category" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} />
            </Field>
            <Field label="Default supplier">
              <Select value={form.defaultSupplierId || "none"} onValueChange={(v) => setForm({ ...form, defaultSupplierId: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {(suppliers.data ?? []).map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Barcode (optional)" htmlFor="barcode">
              <Input id="barcode" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} />
            </Field>
            <div className="space-y-2 pt-6">
              <label className="flex items-center gap-2 text-sm"><Switch checked={form.trackExpiry} onCheckedChange={(v) => setForm({ ...form, trackExpiry: v })} /> Track lots and expiry dates</label>
              <label className="flex items-center gap-2 text-sm"><Switch checked={form.coldStorage} onCheckedChange={(v) => setForm({ ...form, coldStorage: v })} /> Needs cold storage</label>
              {editing !== "new" && <label className="flex items-center gap-2 text-sm"><Switch checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v })} /> Active</label>}
            </div>
            <div className="md:col-span-2 space-y-2">
              <div className="text-sm font-medium">Pack sizes</div>
              {form.packs.map((p, idx) => (
                <div key={idx} className="flex gap-2">
                  <Input placeholder="Case of 24" value={p.name} onChange={(e) => setForm({ ...form, packs: form.packs.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)) })} />
                  <Input type="number" min="0" step="any" className="w-36" placeholder={`# of ${form.baseUnit}`} value={p.qtyInBaseUnits}
                    onChange={(e) => setForm({ ...form, packs: form.packs.map((x, i) => (i === idx ? { ...x, qtyInBaseUnits: e.target.value } : x)) })} />
                  <Button type="button" variant="ghost" size="icon" onClick={() => setForm({ ...form, packs: form.packs.filter((_, i) => i !== idx) })} aria-label="Remove pack">
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => setForm({ ...form, packs: [...form.packs, { name: "", qtyInBaseUnits: "" }] })}>
                <Plus className="w-4 h-4 mr-1" /> Add pack size
              </Button>
            </div>
            <DialogFooter className="md:col-span-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save item"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
