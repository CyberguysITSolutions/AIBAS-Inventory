import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CalendarDays, Plus, Ship, Trash2 } from "lucide-react";
import { EVENT_TYPES } from "@workspace/api-zod";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Field } from "@/components/ui-bits";
import { useProperties } from "@/components/pickers";
import { del, post, queryClient } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatDate, titleCase } from "@/lib/format";

interface SupplyRun { id: string; name: string; departsOn: string; arrivesOn: string; cutoffAt: string | null; notes: string | null }
interface DemandEvent { id: string; propertyName: string; name: string; type: string; startsOn: string; endsOn: string; expectedGuests: number | null }

export default function SetupPlanning() {
  const { can } = useSession();
  const { toast } = useToast();
  const runs = useQuery<SupplyRun[]>({ queryKey: ["/supply-runs?upcoming=1"] });
  const events = useQuery<DemandEvent[]>({ queryKey: ["/events?upcoming=1"] });
  const properties = useProperties();
  const [run, setRun] = useState({ name: "", departsOn: "", arrivesOn: "" });
  const [ev, setEv] = useState({ propertyId: "", name: "", type: "tournament", startsOn: "", endsOn: "", expectedGuests: "" });
  const onError = (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" });

  const addRun = useMutation({
    mutationFn: () => post("/supply-runs", run),
    onSuccess: async () => { setRun({ name: "", departsOn: "", arrivesOn: "" }); await queryClient.invalidateQueries({ queryKey: ["/supply-runs?upcoming=1"] }); },
    onError,
  });
  const addEvent = useMutation({
    mutationFn: () => post("/events", { ...ev, expectedGuests: ev.expectedGuests ? Number(ev.expectedGuests) : null }),
    onSuccess: async () => { setEv({ ...ev, name: "", startsOn: "", endsOn: "", expectedGuests: "" }); await queryClient.invalidateQueries({ queryKey: ["/events?upcoming=1"] }); },
    onError,
  });
  const remove = useMutation({
    mutationFn: (path: string) => del(path),
    onSuccess: () => queryClient.invalidateQueries(),
    onError,
  });

  return (
    <div className="space-y-6">
      <PageHeader title="Supply runs & events" description="Boat or truck deliveries and the events that drive demand. AI reorder suggestions use both." />
      <Card>
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><Ship className="w-4 h-4" /> Upcoming supply runs</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {(runs.data ?? []).map((r) => (
            <div key={r.id} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
              <span className="font-medium">{r.name}</span>
              <span className="text-muted-foreground">Departs {formatDate(r.departsOn)} · arrives {formatDate(r.arrivesOn)}</span>
              {can("supplyRuns") && <Button variant="ghost" size="icon" onClick={() => remove.mutate(`/supply-runs/${r.id}`)} aria-label="Delete"><Trash2 className="w-4 h-4" /></Button>}
            </div>
          ))}
          {!runs.data?.length && <p className="text-sm text-muted-foreground">No upcoming runs.</p>}
          {can("supplyRuns") && (
            <form className="grid gap-2 md:grid-cols-4 items-end" onSubmit={(e) => { e.preventDefault(); addRun.mutate(); }}>
              <Field label="Name" htmlFor="rname"><Input id="rname" placeholder="Weekly barge" value={run.name} onChange={(e) => setRun({ ...run, name: e.target.value })} required /></Field>
              <Field label="Departs" htmlFor="rdep"><Input id="rdep" type="date" value={run.departsOn} onChange={(e) => setRun({ ...run, departsOn: e.target.value })} required /></Field>
              <Field label="Arrives" htmlFor="rarr"><Input id="rarr" type="date" value={run.arrivesOn} onChange={(e) => setRun({ ...run, arrivesOn: e.target.value })} required /></Field>
              <Button type="submit" disabled={addRun.isPending}><Plus className="w-4 h-4 mr-1" /> Add run</Button>
            </form>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><CalendarDays className="w-4 h-4" /> Upcoming events</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {(events.data ?? []).map((e) => (
            <div key={e.id} className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <span className="font-medium">{e.name}</span>
              <Badge variant="secondary">{titleCase(e.type)}</Badge>
              <span className="text-muted-foreground">{e.propertyName} · {formatDate(e.startsOn)}–{formatDate(e.endsOn)}{e.expectedGuests ? ` · ${e.expectedGuests} guests` : ""}</span>
              {can("events") && <Button variant="ghost" size="icon" className="ml-auto" onClick={() => remove.mutate(`/events/${e.id}`)} aria-label="Delete"><Trash2 className="w-4 h-4" /></Button>}
            </div>
          ))}
          {!events.data?.length && <p className="text-sm text-muted-foreground">No upcoming events.</p>}
          {can("events") && (
            <form className="grid gap-2 md:grid-cols-3 items-end" onSubmit={(e) => { e.preventDefault(); addEvent.mutate(); }}>
              <Field label="Property">
                <Select value={ev.propertyId} onValueChange={(v) => setEv({ ...ev, propertyId: v })}>
                  <SelectTrigger><SelectValue placeholder="Choose" /></SelectTrigger>
                  <SelectContent>{(properties.data ?? []).map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Event" htmlFor="ename"><Input id="ename" placeholder="Club championship" value={ev.name} onChange={(e) => setEv({ ...ev, name: e.target.value })} required /></Field>
              <Field label="Type">
                <Select value={ev.type} onValueChange={(v) => setEv({ ...ev, type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{EVENT_TYPES.map((t) => <SelectItem key={t} value={t}>{titleCase(t)}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              <Field label="Starts" htmlFor="es"><Input id="es" type="date" value={ev.startsOn} onChange={(e) => setEv({ ...ev, startsOn: e.target.value })} required /></Field>
              <Field label="Ends" htmlFor="ee"><Input id="ee" type="date" value={ev.endsOn} onChange={(e) => setEv({ ...ev, endsOn: e.target.value })} required /></Field>
              <Field label="Expected guests" htmlFor="eg"><Input id="eg" type="number" min="0" value={ev.expectedGuests} onChange={(e) => setEv({ ...ev, expectedGuests: e.target.value })} /></Field>
              <Button type="submit" className="md:col-start-3" disabled={addEvent.isPending || !ev.propertyId}><Plus className="w-4 h-4 mr-1" /> Add event</Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
