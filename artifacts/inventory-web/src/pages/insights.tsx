import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, ArrowLeftRight, CalendarClock, RefreshCw, Send, ShoppingCart, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { EmptyState } from "@/components/ui-bits";
import { keyStarts } from "@/components/status-badge";
import { ApiError, post, queryClient } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatMoney, formatQty } from "@/lib/format";
import type { Suggestion } from "@/lib/types";

const TYPES = [
  { value: "reorder", label: "Reorder", icon: ShoppingCart },
  { value: "transfer", label: "Move before you buy", icon: ArrowLeftRight },
  { value: "expiry", label: "Expiring", icon: CalendarClock },
  { value: "anomaly", label: "Unusual", icon: AlertTriangle },
] as const;

interface AskResult { answer: string; tools: string[] }
interface Usage { calls: number; cap: number; connected: boolean }

function SuggestionCard({ s }: { s: Suggestion }) {
  const { toast } = useToast();
  const { me, can } = useSession();
  const decide = useMutation({
    mutationFn: (action: "accept" | "dismiss") => post<{ created: { type: string; id: string; number: number } | null }>(`/ai/suggestions/${s.id}/${action}`),
    onSuccess: async (r, action) => {
      await queryClient.invalidateQueries(keyStarts("/ai/", "/purchase-orders", "/transfers", "/briefing"));
      if (r.created?.type === "purchase_order") toast({ title: `Draft PO-${r.created.number} created`, description: "Review it, then submit." });
      else if (r.created?.type === "transfer") toast({ title: `Transfer TR-${r.created.number} requested` });
      else toast({ title: action === "accept" ? "Marked as handled" : "Dismissed" });
    },
    onError: (e: Error) => toast({ title: "Not done", description: e.message, variant: "destructive" }),
  });
  const acceptLabel = s.type === "reorder" ? "Create draft order" : s.type === "transfer" ? "Request transfer" : "Mark handled";
  const canAccept = s.type === "reorder" ? can("purchaseOrders") : s.type === "transfer" ? can("transferRequest") : true;
  return (
    <Card>
      <CardContent className="p-4 space-y-2">
        <p className="font-medium">{s.title}</p>
        {s.type === "transfer" && s.payload.lines ? (
          <ul className="text-sm space-y-1">
            {s.payload.lines.map((l, i) => (
              <li key={i}>
                <span className="font-medium">{formatQty(l.qty, l.baseUnit)}</span> {l.itemName}
                {l.reason && <div className="text-xs text-muted-foreground">{l.reason}</div>}
              </li>
            ))}
            <li className="text-xs text-muted-foreground pt-1">Moving it saves buying and shipping it.</li>
          </ul>
        ) : s.type === "reorder" && s.payload.lines ? (
          <ul className="text-sm space-y-1">
            {s.payload.lines.map((l, i) => (
              <li key={i}>
                <span className="font-medium">{l.qty} × {l.packName ?? l.baseUnit ?? "unit"}</span> {l.itemName}
                {l.qtyBase ? <span className="text-muted-foreground"> ({formatQty(l.qtyBase)})</span> : null}
                {l.reason && <div className="text-xs text-muted-foreground">{l.reason}</div>}
              </li>
            ))}
            {s.payload.total != null && <li className="text-sm pt-1">Estimated total <strong>{formatMoney(s.payload.total, me.company?.currency)}</strong></li>}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{s.reasoning}</p>
        )}
        {s.type === "expiry" && s.payload.value ? <p className="text-xs">At risk: {formatMoney(s.payload.value, me.company?.currency)}</p> : null}
        <div className="flex gap-2 pt-1">
          {canAccept && <Button size="sm" onClick={() => decide.mutate("accept")} disabled={decide.isPending}>{acceptLabel}</Button>}
          <Button size="sm" variant="ghost" onClick={() => decide.mutate("dismiss")} disabled={decide.isPending}>Dismiss</Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Insights() {
  const { toast } = useToast();
  const [type, setType] = useState<string>("reorder");
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<Array<{ q: string; a: string }>>([]);
  const { data, isLoading } = useQuery<Suggestion[]>({ queryKey: ["/ai/suggestions"] });
  const usage = useQuery<Usage>({ queryKey: ["/ai/usage"] });
  const refresh = useMutation({
    mutationFn: () => post<Record<string, number>>("/ai/suggestions/refresh"),
    onSuccess: async (r) => {
      await queryClient.invalidateQueries(keyStarts("/ai/", "/briefing"));
      toast({ title: "Suggestions updated", description: `${r.reorder} reorders, ${r.transfer} transfers, ${r.expiry} expiring, ${r.anomaly} unusual` });
    },
    onError: (e: Error) => toast({ title: "Couldn't refresh", description: e.message, variant: "destructive" }),
  });
  const ask = useMutation({
    mutationFn: (q: string) => post<AskResult>("/ai/ask", { question: q }),
    onSuccess: (r, q) => {
      setHistory((h) => [{ q, a: r.answer }, ...h].slice(0, 10));
      setQuestion("");
      void queryClient.invalidateQueries(keyStarts("/ai/usage"));
    },
    onError: (e: Error) =>
      toast({ title: e instanceof ApiError && e.status === 503 ? "AI isn't connected yet" : "No answer", description: e.message, variant: "destructive" }),
  });
  const list = (data ?? []).filter((s) => s.type === type);
  const counts = Object.fromEntries(TYPES.map((t) => [t.value, (data ?? []).filter((s) => s.type === t.value).length]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI insights"
        description="Reorders timed to the next supply run, stock to move before buying, expiry and unusual activity. Every number shows its working."
        actions={<Button variant="outline" onClick={() => refresh.mutate()} disabled={refresh.isPending}><RefreshCw className={`w-4 h-4 mr-1 ${refresh.isPending ? "animate-spin" : ""}`} /> Refresh</Button>}
      />
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><Sparkles className="w-4 h-4 text-primary" /> Ask your inventory</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (question.trim().length >= 3) ask.mutate(question.trim()); }}>
            <Input placeholder="e.g. Which bars are low on beer before the weekend?" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500} />
            <Button type="submit" disabled={question.trim().length < 3 || ask.isPending || usage.data?.connected === false} aria-label="Ask"><Send className="w-4 h-4" /></Button>
          </form>
          <p className="text-xs text-muted-foreground">
            {usage.data?.connected === false
              ? "The AI service isn't connected for this app yet. Suggestions below still work without it."
              : usage.data ? `${usage.data.calls} of ${usage.data.cap} AI calls used this month. Answers only use your own data and can't change anything.` : ""}
          </p>
          {ask.isPending && <Skeleton className="h-12" />}
          {history.map((h, i) => (
            <div key={i} className="rounded-md bg-muted/50 p-3 text-sm space-y-1">
              <p className="font-medium">{h.q}</p>
              <p className="whitespace-pre-wrap">{h.a}</p>
            </div>
          ))}
        </CardContent>
      </Card>
      <Tabs value={type} onValueChange={setType}>
        <TabsList className="flex-wrap h-auto">
          {TYPES.map((t) => (
            <TabsTrigger key={t.value} value={t.value} className="gap-1"><t.icon className="w-3.5 h-3.5" /> {t.label}{counts[t.value] ? ` (${counts[t.value]})` : ""}</TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {isLoading ? <Skeleton className="h-40" /> : list.length === 0 ? (
        <EmptyState title={data?.length ? "Nothing in this group" : "No suggestions yet"}>
          {data?.length ? null : <>Press Refresh. Suggestions need par levels (Stock on hand) and work best with a few weeks of usage and a supply run under <Link href="/setup/planning" className="text-primary">Setup</Link>.</>}
        </EmptyState>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">{list.map((s) => <SuggestionCard key={s.id} s={s} />)}</div>
      )}
    </div>
  );
}
