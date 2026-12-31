import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "wouter";
import { Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { EmptyState, Field } from "@/components/ui-bits";
import { LocationSelect } from "@/components/pickers";
import { StatusBadge, keyStarts } from "@/components/status-badge";
import { post, put, queryClient } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatDate, formatMoney, formatQty } from "@/lib/format";
import type { CountRow, StockCount } from "@/lib/types";

export function CountList() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [locationId, setLocationId] = useState("");
  const { data, isLoading } = useQuery<CountRow[]>({ queryKey: ["/counts"] });
  const start = useMutation({
    mutationFn: () => post<StockCount>("/counts", { locationId, scope: "full" }),
    onSuccess: async (c) => {
      await queryClient.invalidateQueries(keyStarts("/counts"));
      navigate(`/counts/${c.id}`);
    },
    onError: (e: Error) => toast({ title: "Count not started", description: e.message, variant: "destructive" }),
  });
  return (
    <div className="space-y-4">
      <PageHeader title="Stock counts" description="Count a storeroom. Approved counts set stock to what was counted, and differences are kept for review." />
      <Card>
        <CardContent className="p-4 flex flex-wrap gap-3 items-end">
          <div className="flex-1 min-w-56"><Field label="Storeroom to count"><LocationSelect value={locationId} onChange={setLocationId} /></Field></div>
          <Button disabled={!locationId || start.isPending} onClick={() => start.mutate()}><Plus className="w-4 h-4 mr-1" /> Start count</Button>
        </CardContent>
      </Card>
      {isLoading ? <Skeleton className="h-40" /> : !data?.length ? <EmptyState title="No counts yet" /> : (
        <Card>
          <Table>
            <TableHeader><TableRow><TableHead>#</TableHead><TableHead>Storeroom</TableHead><TableHead className="hidden sm:table-cell">Progress</TableHead><TableHead className="hidden md:table-cell">Started</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.map((c) => (
                <TableRow key={c.id}>
                  <TableCell><Link href={`/counts/${c.id}`} className="font-medium text-primary">CT-{c.number}</Link></TableCell>
                  <TableCell>{c.propertyName} · {c.locationName}</TableCell>
                  <TableCell className="hidden sm:table-cell">{c.counted} / {c.lines}</TableCell>
                  <TableCell className="hidden md:table-cell">{formatDate(c.createdAt)}</TableCell>
                  <TableCell><StatusBadge status={c.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}

export function CountDetail() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const { me, can } = useSession();
  const { data: c, isLoading } = useQuery<StockCount>({ queryKey: [`/counts/${id}`] });
  const [values, setValues] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  useEffect(() => {
    if (c) setValues(Object.fromEntries(c.lines.map((l) => [l.itemId, l.counted == null ? "" : String(l.counted)])));
  }, [c]);
  // Counters don't see the expected figure (a blind count); approvers do, once it's submitted.
  const showExpected = can("countsApprove") && c?.status !== "open";
  const dirty = useMemo(() => (c ? c.lines.filter((l) => values[l.itemId] !== undefined && values[l.itemId] !== "" && Number(values[l.itemId]) !== l.counted) : []), [c, values]);
  const invalidate = () => queryClient.invalidateQueries(keyStarts("/counts", "/stock", "/dashboard", "/briefing"));

  const save = useMutation({
    mutationFn: () => put<StockCount>(`/counts/${id}/lines`, { lines: dirty.map((l) => ({ itemId: l.itemId, counted: Number(values[l.itemId]) })) }),
    onSuccess: async () => { await invalidate(); toast({ title: "Counts saved" }); },
    onError: (e: Error) => toast({ title: "Not saved", description: e.message, variant: "destructive" }),
  });
  const act = useMutation({
    mutationFn: async (action: string) => {
      if (dirty.length) await put(`/counts/${id}/lines`, { lines: dirty.map((l) => ({ itemId: l.itemId, counted: Number(values[l.itemId]) })) });
      return post<StockCount>(`/counts/${id}/${action}`);
    },
    onSuccess: async (next) => { await invalidate(); toast({ title: `Count ${next.status}` }); },
    onError: (e: Error) => toast({ title: "Not done", description: e.message, variant: "destructive" }),
  });
  if (isLoading || !c) return <Skeleton className="h-64" />;
  const q = filter.trim().toLowerCase();
  const lines = q ? c.lines.filter((l) => l.itemName.toLowerCase().includes(q) || l.sku.toLowerCase().includes(q) || l.barcode === filter.trim()) : c.lines;
  const totalVariance = c.lines.reduce((s, l) => s + (l.varianceValue ?? 0), 0);
  const remaining = c.lines.filter((l) => (values[l.itemId] ?? "") === "").length;

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title={`CT-${c.number}`} description={`${c.propertyName} · ${c.locationName}`} actions={<StatusBadge status={c.status} />} />
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
        <Input className="pl-9" placeholder="Find an item, or scan its barcode" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              {showExpected && <TableHead className="text-right">Expected</TableHead>}
              <TableHead className="text-right w-36">Counted</TableHead>
              {showExpected && <TableHead className="text-right">Difference</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((l) => (
              <TableRow key={l.itemId}>
                <TableCell>{l.itemName}<div className="text-xs text-muted-foreground">{l.sku} · {l.baseUnit}</div></TableCell>
                {showExpected && <TableCell className="text-right">{formatQty(l.expected)}</TableCell>}
                <TableCell className="text-right">
                  {c.status === "open" ? (
                    <Input className="w-28 ml-auto" type="number" inputMode="decimal" min="0" step="any" value={values[l.itemId] ?? ""} onChange={(e) => setValues({ ...values, [l.itemId]: e.target.value })} aria-label={`Counted ${l.itemName}`} />
                  ) : formatQty(l.counted)}
                </TableCell>
                {showExpected && (
                  <TableCell className={`text-right ${l.variance && l.variance < 0 ? "text-destructive" : l.variance ? "text-emerald-600" : ""}`}>
                    {l.variance == null ? "—" : `${l.variance > 0 ? "+" : ""}${formatQty(l.variance)}`}
                    {l.varianceValue ? <div className="text-xs">{formatMoney(l.varianceValue, me.company?.currency)}</div> : null}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      {showExpected && <p className="text-sm">Net difference: <strong className={totalVariance < 0 ? "text-destructive" : ""}>{formatMoney(totalVariance, me.company?.currency)}</strong></p>}
      <div className="flex flex-wrap gap-2 items-center">
        {c.status === "open" && (
          <>
            <Button variant="outline" disabled={!dirty.length || save.isPending} onClick={() => save.mutate()}>Save progress</Button>
            <Button disabled={remaining > 0 || act.isPending} onClick={() => act.mutate("submit")}>Submit count</Button>
            {remaining > 0 && <span className="text-xs text-muted-foreground">{remaining} item{remaining === 1 ? "" : "s"} left (enter 0 for none)</span>}
          </>
        )}
        {c.status === "submitted" && can("countsApprove") && <Button onClick={() => act.mutate("approve")} disabled={act.isPending}>Approve and update stock</Button>}
        {(c.status === "open" || c.status === "submitted") && (
          <Button variant="ghost" className="text-destructive" onClick={() => confirm("Cancel this count?") && act.mutate("cancel")} disabled={act.isPending}>Cancel count</Button>
        )}
      </div>
    </div>
  );
}
