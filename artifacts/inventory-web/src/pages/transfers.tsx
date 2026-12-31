import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "wouter";
import { ArrowRight, Plus } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, Field } from "@/components/ui-bits";
import { LocationSelect } from "@/components/pickers";
import { LineEditor, cleanLines, type Line } from "@/components/line-editor";
import { StatusBadge, keyStarts } from "@/components/status-badge";
import { post, queryClient } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatDate, formatQty } from "@/lib/format";
import type { Transfer, TransferRow } from "@/lib/types";

export function TransferList() {
  const { can } = useSession();
  const { data, isLoading } = useQuery<TransferRow[]>({ queryKey: ["/transfers"] });
  return (
    <div className="space-y-4">
      <PageHeader
        title="Transfers"
        description="Move stock between storerooms and properties: request, approve, send, receive."
        actions={can("transferRequest") ? <Button asChild><Link href="/transfers/new"><Plus className="w-4 h-4 mr-1" /> New transfer</Link></Button> : null}
      />
      {isLoading ? <Skeleton className="h-40" /> : !data?.length ? (
        <EmptyState title="No transfers yet">Request stock from another storeroom, or accept a “move before you buy” suggestion on AI insights.</EmptyState>
      ) : (
        <Card>
          <Table>
            <TableHeader><TableRow><TableHead>#</TableHead><TableHead>From → to</TableHead><TableHead className="hidden sm:table-cell">Lines</TableHead><TableHead className="hidden md:table-cell">Requested</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.map((t) => (
                <TableRow key={t.id}>
                  <TableCell><Link href={`/transfers/${t.id}`} className="font-medium text-primary">TR-{t.number}</Link></TableCell>
                  <TableCell className="text-sm">{t.fromProperty} · {t.fromName} <ArrowRight className="inline w-3 h-3 mx-1" /> {t.toProperty} · {t.toName}</TableCell>
                  <TableCell className="hidden sm:table-cell">{t.lines}</TableCell>
                  <TableCell className="hidden md:table-cell">{formatDate(t.createdAt)}</TableCell>
                  <TableCell><StatusBadge status={t.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

export function NewTransfer() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([{ itemId: "", qty: "" }]);
  const create = useMutation({
    mutationFn: () => post<Transfer>("/transfers", { fromLocationId: from, toLocationId: to, notes, lines: cleanLines(lines).map((l) => ({ itemId: l.itemId, qty: Number(l.qty) })) }),
    onSuccess: async (t) => {
      await queryClient.invalidateQueries(keyStarts("/transfers", "/briefing"));
      navigate(`/transfers/${t.id}`);
    },
    onError: (e: Error) => toast({ title: "Not requested", description: e.message, variant: "destructive" }),
  });
  return (
    <div className="max-w-2xl">
      <PageHeader title="New transfer" description="Ask another storeroom for stock. The sending side approves and sends it." />
      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="From"><LocationSelect value={from} onChange={setFrom} placeholder="Sending storeroom" /></Field>
            <Field label="To"><LocationSelect value={to} onChange={setTo} placeholder="Receiving storeroom" /></Field>
          </div>
          {from && to && from === to && <p className="text-xs text-destructive">Choose two different storerooms.</p>}
          <LineEditor lines={lines} onChange={setLines} />
          <Field label="Notes (optional)"><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          <Button className="w-full" disabled={!from || !to || from === to || !cleanLines(lines).length || create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? "Saving…" : "Request transfer"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

export function TransferDetail() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { can } = useSession();
  const { data: t, isLoading } = useQuery<Transfer>({ queryKey: [`/transfers/${id}`] });
  const [qty, setQty] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!t) return;
    const base = t.status === "in_transit" ? (l: Transfer["lines"][number]) => l.qtySent ?? 0 : (l: Transfer["lines"][number]) => l.qtyRequested;
    setQty(Object.fromEntries(t.lines.map((l) => [l.id, String(base(l))])));
  }, [t]);
  const act = useMutation({
    mutationFn: (action: string) =>
      post<Transfer>(`/transfers/${id}/${action}`, action === "send" || action === "receive" ? { lines: Object.entries(qty).map(([lineId, q]) => ({ lineId, qty: Number(q) || 0 })) } : {}),
    onSuccess: async (next) => {
      await queryClient.invalidateQueries(keyStarts("/transfers", "/stock", "/briefing", "/dashboard"));
      toast({ title: `Transfer ${next.status.replace(/_/g, " ")}` });
    },
    onError: (e: Error) => toast({ title: "Not done", description: e.message, variant: "destructive" }),
  });
  if (isLoading || !t) return <Skeleton className="h-64" />;
  const editing = t.status === "requested" || t.status === "approved" || t.status === "in_transit";
  return (
    <div className="max-w-3xl space-y-4">
      <PageHeader title={`TR-${t.number}`} description={`${t.fromProperty} · ${t.fromName} → ${t.toProperty} · ${t.toName}`} actions={<StatusBadge status={t.status} />} />
      <Card>
        <Table>
          <TableHeader>
            <TableRow><TableHead>Item</TableHead><TableHead className="text-right">Requested</TableHead><TableHead className="text-right">Sent</TableHead><TableHead className="text-right">Received</TableHead>{editing && <TableHead className="text-right w-32">{t.status === "in_transit" ? "Arrived" : "Send"}</TableHead>}</TableRow>
          </TableHeader>
          <TableBody>
            {t.lines.map((l) => {
              const diff = l.qtySent != null && l.qtyReceived != null ? l.qtyReceived - l.qtySent : 0;
              return (
                <TableRow key={l.id}>
                  <TableCell>{l.itemName}</TableCell>
                  <TableCell className="text-right">{formatQty(l.qtyRequested, l.baseUnit)}</TableCell>
                  <TableCell className="text-right">{formatQty(l.qtySent, l.baseUnit)}</TableCell>
                  <TableCell className={`text-right ${diff < 0 ? "text-destructive" : ""}`}>{formatQty(l.qtyReceived, l.baseUnit)}{diff < 0 ? ` (${formatQty(diff)})` : ""}</TableCell>
                  {editing && (
                    <TableCell className="text-right">
                      <Input className="w-24 ml-auto" type="number" min="0" step="any" value={qty[l.id] ?? ""} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} aria-label={`Quantity for ${l.itemName}`} />
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
      {t.notes && <p className="text-sm text-muted-foreground">Notes: {t.notes}</p>}
      <div className="flex flex-wrap gap-2">
        {t.status === "requested" && can("transferApprove") && <Button onClick={() => act.mutate("approve")} disabled={act.isPending}>Approve</Button>}
        {(t.status === "approved" || (t.status === "requested" && can("transferApprove"))) && can("transferMove") && (
          <Button onClick={() => act.mutate("send")} disabled={act.isPending}>Send now</Button>
        )}
        {t.status === "in_transit" && can("transferMove") && <Button onClick={() => act.mutate("receive")} disabled={act.isPending}>Confirm arrival</Button>}
        {(t.status === "requested" || t.status === "approved") && (
          <Button variant="ghost" className="text-destructive" onClick={() => confirm("Cancel this transfer?") && act.mutate("cancel")} disabled={act.isPending}>Cancel</Button>
        )}
      </div>
      {t.status === "in_transit" && <p className="text-xs text-muted-foreground">Enter what actually arrived. Any difference is kept on the transfer for follow-up.</p>}
    </div>
  );
}
