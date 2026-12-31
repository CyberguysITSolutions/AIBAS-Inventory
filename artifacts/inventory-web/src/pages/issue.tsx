import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ISSUE_REASONS, WASTE_REASONS } from "@workspace/api-zod";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Field } from "@/components/ui-bits";
import { LocationSelect } from "@/components/pickers";
import { LineEditor, cleanLines, type Line } from "@/components/line-editor";
import { post, queryClient } from "@/lib/api";
import { titleCase } from "@/lib/format";

export default function Issue() {
  const { toast } = useToast();
  const [kind, setKind] = useState<"issue" | "waste">("issue");
  const [locationId, setLocationId] = useState(() => localStorage.getItem("inv.lastLocation") ?? "");
  const [reason, setReason] = useState<string>("used");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>([{ itemId: "", qty: "" }]);

  const submit = useMutation({
    mutationFn: () =>
      post("/stock/issue", { locationId, kind, reason, note, lines: cleanLines(lines).map((l) => ({ itemId: l.itemId, qty: Number(l.qty) })) }),
    onSuccess: async () => {
      localStorage.setItem("inv.lastLocation", locationId);
      setLines([{ itemId: "", qty: "" }]);
      setNote("");
      await queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/stock") });
      toast({ title: kind === "issue" ? "Use recorded" : "Waste recorded" });
    },
    onError: (e: Error) => toast({ title: "Not recorded", description: e.message, variant: "destructive" }),
  });

  const reasons = kind === "issue" ? ISSUE_REASONS : WASTE_REASONS;
  return (
    <div className="max-w-2xl">
      <PageHeader title="Issue & waste" description="Record stock used, sold or thrown away. It comes off the storeroom's on-hand right away." />
      <Card>
        <CardContent className="p-4 space-y-4">
          <Tabs value={kind} onValueChange={(v) => { setKind(v as "issue" | "waste"); setReason(v === "issue" ? "used" : "expired"); }}>
            <TabsList className="grid grid-cols-2 w-full">
              <TabsTrigger value="issue">Used / issued</TabsTrigger>
              <TabsTrigger value="waste">Waste</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Storeroom"><LocationSelect value={locationId} onChange={setLocationId} /></Field>
            <Field label="Reason">
              <Select value={reason} onValueChange={setReason}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{reasons.map((r) => <SelectItem key={r} value={r}>{titleCase(r)}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          </div>
          <LineEditor lines={lines} onChange={setLines} />
          <Field label="Note (optional)" htmlFor="note"><Input id="note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <Button className="w-full" size="lg" disabled={!locationId || cleanLines(lines).length === 0 || submit.isPending} onClick={() => submit.mutate()}>
            {submit.isPending ? "Saving…" : kind === "issue" ? "Record use" : "Record waste"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
