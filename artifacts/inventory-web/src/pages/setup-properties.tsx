import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Building2, Plus } from "lucide-react";
import { LOCATION_KINDS, PROPERTY_TYPES } from "@workspace/api-zod";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, Field } from "@/components/ui-bits";
import { useLocations, useProperties } from "@/components/pickers";
import { fieldErrors, patch, post, queryClient } from "@/lib/api";
import { useSession } from "@/lib/session";
import { titleCase } from "@/lib/format";
import type { Location, Property } from "@/lib/types";

type Editing =
  | { kind: "property"; row?: Property }
  | { kind: "location"; propertyId: string; row?: Location }
  | null;

export default function SetupProperties() {
  const { can } = useSession();
  const { toast } = useToast();
  const properties = useProperties();
  const locations = useLocations();
  const [editing, setEditing] = useState<Editing>(null);
  const [form, setForm] = useState({ name: "", type: "hotel", kind: "store", address: "", active: true });

  const save = useMutation({
    mutationFn: async () => {
      if (!editing) return;
      if (editing.kind === "property") {
        const body = { name: form.name, type: form.type, address: form.address, active: form.active };
        return editing.row ? patch(`/properties/${editing.row.id}`, body) : post("/properties", body);
      }
      const body = { propertyId: editing.propertyId, name: form.name, kind: form.kind, active: form.active };
      return editing.row ? patch(`/locations/${editing.row.id}`, body) : post("/locations", body);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/properties"] });
      await queryClient.invalidateQueries({ queryKey: ["/locations"] });
      setEditing(null);
      toast({ title: "Saved" });
    },
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  const errors = fieldErrors(save.error);

  function open(e: Editing) {
    setEditing(e);
    if (e?.kind === "property") setForm({ name: e.row?.name ?? "", type: e.row?.type ?? "hotel", kind: "store", address: e.row?.address ?? "", active: e.row?.active ?? true });
    if (e?.kind === "location") setForm({ name: e.row?.name ?? "", type: "hotel", kind: e.row?.kind ?? "store", address: "", active: e.row?.active ?? true });
  }

  const canEdit = can("properties");
  return (
    <div>
      <PageHeader
        title="Properties & storerooms"
        description="Each business (hotel, golf club, restaurant…) and the storerooms inside it, where stock is kept."
        actions={canEdit && <Button onClick={() => open({ kind: "property" })}><Plus className="w-4 h-4 mr-1" /> Add property</Button>}
      />
      {properties.isLoading ? (
        <Skeleton className="h-40" />
      ) : !properties.data?.length ? (
        <EmptyState title="No properties yet">{canEdit ? "Add your first property, then its storerooms." : "Ask an owner to set up properties."}</EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {properties.data.map((p) => {
            const locs = (locations.data ?? []).filter((l) => l.propertyId === p.id);
            return (
              <Card key={p.id} className={p.active ? "" : "opacity-60"}>
                <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-3">
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-muted-foreground" />
                    <CardTitle className="text-base">{p.name}</CardTitle>
                    <Badge variant="secondary">{titleCase(p.type)}</Badge>
                    {!p.active && <Badge variant="outline">Inactive</Badge>}
                  </div>
                  {canEdit && <Button variant="ghost" size="sm" onClick={() => open({ kind: "property", row: p })}>Edit</Button>}
                </CardHeader>
                <CardContent className="space-y-2">
                  {locs.length === 0 && <p className="text-sm text-muted-foreground">No storerooms yet.</p>}
                  {locs.map((l) => (
                    <div key={l.id} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                      <span className={l.active ? "" : "line-through text-muted-foreground"}>{l.name}</span>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">{titleCase(l.kind)}</Badge>
                        {canEdit && <Button variant="ghost" size="sm" onClick={() => open({ kind: "location", propertyId: p.id, row: l })}>Edit</Button>}
                      </div>
                    </div>
                  ))}
                  {canEdit && (
                    <Button variant="outline" size="sm" onClick={() => open({ kind: "location", propertyId: p.id })}>
                      <Plus className="w-4 h-4 mr-1" /> Add storeroom
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing?.row ? "Edit" : "Add"} {editing?.kind === "location" ? "storeroom" : "property"}
            </DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <Field label="Name" htmlFor="name" error={errors["name"]}>
              <Input id="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus required />
            </Field>
            {editing?.kind === "property" ? (
              <>
                <Field label="Type">
                  <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{PROPERTY_TYPES.map((t) => <SelectItem key={t} value={t}>{titleCase(t)}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field label="Address (optional)" htmlFor="address">
                  <Input id="address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                </Field>
              </>
            ) : (
              <Field label="Kind">
                <Select value={form.kind} onValueChange={(v) => setForm({ ...form, kind: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{LOCATION_KINDS.map((t) => <SelectItem key={t} value={t}>{titleCase(t)}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            )}
            {editing?.row && (
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v })} /> Active
              </label>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
