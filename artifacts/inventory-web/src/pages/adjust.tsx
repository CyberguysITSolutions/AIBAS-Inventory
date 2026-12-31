import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Field } from "@/components/ui-bits";
import { LocationSelect } from "@/components/pickers";
import { LineEditor, cleanLines, type Line } from "@/components/line-editor";
import { post, queryClient } from "@/lib/api";

export default function Adjust() {
  const { toast } = useToast();
  const [locationId, setLocationId] = useState("");
  const [reason, setReason] = useState("Opening stock");
  const [lines, setLines] = useState<Line[]>([{ itemId: "", qty: "" }]);

  const submit = useMutation({
    mutationFn: () =>
      post("/stock/adjust", {
        locationId,
        reason,
        lines: cleanLines(lines).map((l) => ({
          itemId: l.itemId,
          qty: Number(l.qty),
          unitCost: l.unitCost ? Number(l.unitCost) : undefined,
          lotCode: l.lotCode || null,
          expiresOn: l.expiresOn || null,
        })),
      }),
    onSuccess: async () => {
      setLines([{ itemId: "", qty: "" }]);
      await queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/stock") });
      toast({ title: "Adjustment posted" });
    },
    onError: (e: Error) => toast({ title: "Not posted", description: e.message, variant: "destructive" }),
  });

  return (
    <div className="max-w-2xl">
      <PageHeader
        title="Opening stock & adjustments"
        description="Enter starting quantities, or correct stock with a reason. Use a minus sign to reduce. Large adjustments need an owner or procurement."
      />
      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Storeroom"><LocationSelect value={locationId} onChange={setLocationId} /></Field>
            <Field label="Reason" htmlFor="reason"><Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          </div>
          <LineEditor lines={lines} onChange={setLines} withLots withCost signed />
          <Button className="w-full" disabled={!locationId || !reason.trim() || cleanLines(lines).length === 0 || submit.isPending} onClick={() => submit.mutate()}>
            {submit.isPending ? "Posting…" : "Post adjustment"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
