import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ROLES } from "@workspace/api-zod";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { Field } from "@/components/ui-bits";
import { useProperties } from "@/components/pickers";
import { patch, queryClient } from "@/lib/api";
import { formatDateTime, titleCase } from "@/lib/format";
import type { AuditRow, UserRow } from "@/lib/types";

const SCOPED = new Set(["property_manager", "storekeeper", "staff"]);

export function AdminUsers() {
  const { toast } = useToast();
  const users = useQuery<UserRow[]>({ queryKey: ["/users"] });
  const properties = useProperties();
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<UserRow> }) => patch(`/users/${id}`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/users"] }),
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  return (
    <div>
      <PageHeader
        title="Users & roles"
        description="People appear here after their first “Sign in with AIBAS”. New people start as Viewer. Property managers, storekeepers and staff only act on the properties ticked for them."
      />
      {users.isLoading ? <Skeleton className="h-40" /> : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow><TableHead>Person</TableHead><TableHead>Role</TableHead><TableHead>Properties</TableHead><TableHead>Active</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {(users.data ?? []).map((u) => (
                <TableRow key={u.id}>
                  <TableCell>
                    <div className="font-medium">{u.name}</div>
                    <div className="text-xs text-muted-foreground">{u.email} · last sign-in {formatDateTime(u.lastLoginAt)}</div>
                  </TableCell>
                  <TableCell className="w-48">
                    <Select value={u.role} onValueChange={(role) => update.mutate({ id: u.id, body: { role: role as UserRow["role"] } })}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>{ROLES.map((r) => <SelectItem key={r} value={r}>{titleCase(r)}</SelectItem>)}</SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    {SCOPED.has(u.role) ? (
                      <div className="flex flex-wrap gap-3">
                        {(properties.data ?? []).map((p) => (
                          <label key={p.id} className="flex items-center gap-1.5 text-sm">
                            <Checkbox
                              checked={u.propertyIds.includes(p.id)}
                              onCheckedChange={(c) =>
                                update.mutate({ id: u.id, body: { propertyIds: c ? [...u.propertyIds, p.id] : u.propertyIds.filter((x) => x !== p.id) } })
                              }
                            />
                            {p.name}
                          </label>
                        ))}
                      </div>
                    ) : (
                      <Badge variant="secondary">All properties</Badge>
                    )}
                  </TableCell>
                  <TableCell><Switch checked={u.active} onCheckedChange={(active) => update.mutate({ id: u.id, body: { active } })} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

interface SettingsView {
  name: string; currency: string; vatRatePercent: number; timezone: string;
  settings: { poApprovalThreshold?: number; adjustmentApprovalThreshold?: number; aiMonthlyCallCap?: number; stormBufferDays?: number; stormBufferEnabled?: boolean; expiryWarningDays?: number; allowNegativeStock?: boolean };
}

export function AdminSettings() {
  const { toast } = useToast();
  const settings = useQuery<SettingsView>({ queryKey: ["/settings"] });
  const [form, setForm] = useState<SettingsView | null>(null);
  useEffect(() => { if (settings.data) setForm(settings.data); }, [settings.data]);
  const save = useMutation({
    mutationFn: () => patch("/settings", form),
    onSuccess: async () => {
      await queryClient.invalidateQueries();
      toast({ title: "Settings saved" });
    },
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  if (!form) return <Skeleton className="h-60" />;
  const s = form.settings;
  const setS = (patchS: Partial<SettingsView["settings"]>) => setForm({ ...form, settings: { ...s, ...patchS } });
  const num = (v: string) => (v === "" ? undefined : Number(v));
  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader title="Company settings" />
      <Card>
        <CardHeader><CardTitle className="text-base">Company</CardTitle></CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <Field label="Name" htmlFor="cname"><Input id="cname" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Currency" htmlFor="cur"><Input id="cur" maxLength={3} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} /></Field>
          <Field label="VAT %" htmlFor="vat"><Input id="vat" type="number" min="0" max="50" step="0.01" value={form.vatRatePercent} onChange={(e) => setForm({ ...form, vatRatePercent: Number(e.target.value) })} /></Field>
          <Field label="Time zone" htmlFor="tz"><Input id="tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} /></Field>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Approvals and stock rules</CardTitle></CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <Field label="Purchase orders need approval above" htmlFor="poth"><Input id="poth" type="number" min="0" value={s.poApprovalThreshold ?? ""} onChange={(e) => setS({ poApprovalThreshold: num(e.target.value) })} /></Field>
          <Field label="Adjustments need approval above" htmlFor="adth"><Input id="adth" type="number" min="0" value={s.adjustmentApprovalThreshold ?? ""} onChange={(e) => setS({ adjustmentApprovalThreshold: num(e.target.value) })} /></Field>
          <Field label="Warn about expiry within (days)" htmlFor="exp"><Input id="exp" type="number" min="1" value={s.expiryWarningDays ?? 14} onChange={(e) => setS({ expiryWarningDays: num(e.target.value) })} /></Field>
          <Field label="AI calls per month" htmlFor="aicap"><Input id="aicap" type="number" min="0" value={s.aiMonthlyCallCap ?? 500} onChange={(e) => setS({ aiMonthlyCallCap: num(e.target.value) })} /></Field>
          <label className="flex items-center gap-2 text-sm md:col-span-2"><Switch checked={Boolean(s.allowNegativeStock)} onCheckedChange={(v) => setS({ allowNegativeStock: v })} /> Allow stock to go below zero</label>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Storm buffer</CardTitle></CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <label className="flex items-center gap-2 text-sm"><Switch checked={Boolean(s.stormBufferEnabled)} onCheckedChange={(v) => setS({ stormBufferEnabled: v })} /> On (typhoon season or a storm warning)</label>
          <Field label="Extra days of cover" htmlFor="storm"><Input id="storm" type="number" min="0" max="60" value={s.stormBufferDays ?? 0} onChange={(e) => setS({ stormBufferDays: num(e.target.value) })} /></Field>
        </CardContent>
      </Card>
      <Button onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? "Saving…" : "Save settings"}</Button>
    </div>
  );
}

export function AdminAudit() {
  const audit = useQuery<AuditRow[]>({ queryKey: ["/audit"] });
  return (
    <div>
      <PageHeader title="Audit log" description="Every change, who made it and when. Entries can't be edited or deleted." />
      {audit.isLoading ? <Skeleton className="h-60" /> : (
        <Card>
          <Table>
            <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Who</TableHead><TableHead>What</TableHead></TableRow></TableHeader>
            <TableBody>
              {(audit.data ?? []).map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="text-sm whitespace-nowrap">{formatDateTime(a.createdAt)}</TableCell>
                  <TableCell className="text-sm">{a.actorEmail ?? "System"}</TableCell>
                  <TableCell className="text-sm">{titleCase(a.action)} {titleCase(a.entity)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
