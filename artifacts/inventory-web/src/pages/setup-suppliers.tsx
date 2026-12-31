import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, Field } from "@/components/ui-bits";
import { useSuppliers } from "@/components/pickers";
import { fieldErrors, patch, post, queryClient } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Supplier } from "@/lib/types";

const blank = { name: "", contactName: "", email: "", phone: "", leadTimeDays: "3", notes: "", active: true };

export default function SetupSuppliers() {
  const { can } = useSession();
  const { toast } = useToast();
  const suppliers = useSuppliers();
  const [editing, setEditing] = useState<Supplier | "new" | null>(null);
  const [form, setForm] = useState(blank);

  function open(row: Supplier | "new") {
    setEditing(row);
    setForm(row === "new" ? blank : {
      name: row.name, contactName: row.contactName ?? "", email: row.email ?? "", phone: row.phone ?? "",
      leadTimeDays: String(row.leadTimeDays), notes: row.notes ?? "", active: row.active,
    });
  }
  const save = useMutation({
    mutationFn: () => {
      const body = { ...form, leadTimeDays: Number(form.leadTimeDays) };
      return editing === "new" ? post("/suppliers", body) : patch(`/suppliers/${(editing as Supplier).id}`, body);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/suppliers"] });
      setEditing(null);
      toast({ title: "Supplier saved" });
    },
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  const errors = fieldErrors(save.error);
  const canEdit = can("suppliers");

  return (
    <div>
      <PageHeader
        title="Suppliers"
        description="Who you buy from, and how many days their deliveries take to reach you."
        actions={canEdit && <Button onClick={() => open("new")}><Plus className="w-4 h-4 mr-1" /> Add supplier</Button>}
      />
      {suppliers.isLoading ? <Skeleton className="h-40" /> : !suppliers.data?.length ? (
        <EmptyState title="No suppliers yet" />
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Supplier</TableHead>
                <TableHead className="hidden md:table-cell">Contact</TableHead>
                <TableHead>Lead time</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {suppliers.data.map((s) => (
                <TableRow key={s.id} className={s.active ? "" : "opacity-50"}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell className="hidden md:table-cell text-sm">
                    {[s.contactName, s.email, s.phone].filter(Boolean).join(" · ") || "—"}
                  </TableCell>
                  <TableCell>{s.leadTimeDays} days</TableCell>
                  <TableCell className="text-right">{canEdit && <Button variant="ghost" size="sm" onClick={() => open(s)}>Edit</Button>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing === "new" ? "Add supplier" : "Edit supplier"}</DialogTitle></DialogHeader>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <Field label="Name" htmlFor="sname" error={errors["name"]}><Input id="sname" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Contact name" htmlFor="contact"><Input id="contact" value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} /></Field>
              <Field label="Lead time (days)" htmlFor="lead" error={errors["leadTimeDays"]}><Input id="lead" type="number" min="0" value={form.leadTimeDays} onChange={(e) => setForm({ ...form, leadTimeDays: e.target.value })} /></Field>
              <Field label="Email" htmlFor="semail" error={errors["email"]}><Input id="semail" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
              <Field label="Phone" htmlFor="sphone"><Input id="sphone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            </div>
            <Field label="Notes" htmlFor="snotes"><Textarea id="snotes" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
            {editing !== "new" && <label className="flex items-center gap-2 text-sm"><Switch checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v })} /> Active</label>}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" disabled={save.isPending}>Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
