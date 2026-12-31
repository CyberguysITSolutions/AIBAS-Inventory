import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { Field } from "@/components/ui-bits";
import { LocationSelect } from "@/components/pickers";
import { keyStarts } from "@/components/status-badge";
import { post, queryClient } from "@/lib/api";
import { useSession } from "@/lib/session";

const TEMPLATES = {
  items: "sku,name,category,base_unit,unit_cost,pack_name,pack_size,track_expiry,cold_storage,barcode,supplier\nFD-RICE,Jasmine rice,Food,kg,58,Sack 25 kg,25,no,no,,Manila Foods Trading\n",
  stock: "sku,qty,unit_cost,lot,expires_on\nFD-RICE,250,58,,\n",
};

interface Result {
  committed: boolean;
  rows: number;
  invalid: number;
  newItems?: number;
  updates?: number;
  results?: Array<{ row: number; ok: boolean; errors: string[]; value?: { sku?: string; name?: string; itemName?: string; qty?: number; update?: boolean } }>;
}

export default function ImportPage() {
  const { toast } = useToast();
  const { can } = useSession();
  const [kind, setKind] = useState<"items" | "stock">(can("catalog") ? "items" : "stock");
  const [csv, setCsv] = useState("");
  const [locationId, setLocationId] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  const run = useMutation({
    mutationFn: (commit: boolean) => post<Result>(`/import/${kind}`, { csv, commit, ...(kind === "stock" ? { locationId } : {}) }),
    onSuccess: async (r, commit) => {
      setResult(r);
      if (commit && r.committed) {
        await queryClient.invalidateQueries(keyStarts("/items", "/stock", "/dashboard"));
        toast({ title: `Imported ${r.rows} rows` });
        setCsv("");
        setResult(null);
      }
    },
    onError: (e: Error) => toast({ title: "Import failed", description: e.message, variant: "destructive" }),
  });

  const download = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATES[kind]], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = kind === "items" ? "inventory-items-template.csv" : "opening-stock-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Import from CSV" description="Load your item list and opening stock from a spreadsheet. You'll see a preview before anything is saved." />
      <Tabs value={kind} onValueChange={(v) => { setKind(v as "items" | "stock"); setResult(null); }}>
        <TabsList>
          {can("catalog") && <TabsTrigger value="items">Items</TabsTrigger>}
          {can("adjust") && <TabsTrigger value="stock">Opening stock</TabsTrigger>}
        </TabsList>
      </Tabs>
      <Card>
        <CardContent className="p-4 space-y-4">
          <p className="text-sm text-muted-foreground">
            {kind === "items"
              ? "Columns: sku, name, category, base_unit, unit_cost, pack_name, pack_size, track_expiry, cold_storage, barcode, supplier. Existing SKUs are updated; blank columns keep what's there. Suppliers must already exist."
              : "Columns: sku, qty, unit_cost, lot, expires_on (YYYY-MM-DD). Each row is added to the storeroom you choose."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={download}><Download className="w-4 h-4 mr-1" /> Template</Button>
            <Button variant="outline" size="sm" asChild>
              <label className="cursor-pointer">
                <Upload className="w-4 h-4 mr-1" /> Choose file
                <input type="file" accept=".csv,text/csv" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setCsv(await f.text()); setResult(null); } }} />
              </label>
            </Button>
          </div>
          {kind === "stock" && <Field label="Storeroom"><LocationSelect value={locationId} onChange={setLocationId} /></Field>}
          <Field label="CSV"><Textarea rows={8} className="font-mono text-xs" value={csv} onChange={(e) => { setCsv(e.target.value); setResult(null); }} placeholder="Paste CSV here, or choose a file" /></Field>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={!csv.trim() || (kind === "stock" && !locationId) || run.isPending} onClick={() => run.mutate(false)}>Preview</Button>
            <Button disabled={!result || result.invalid > 0 || run.isPending} onClick={() => run.mutate(true)}>Import {result ? `${result.rows} rows` : ""}</Button>
          </div>
        </CardContent>
      </Card>
      {result && (
        <Card>
          <CardContent className="p-4 space-y-3">
            <p className="text-sm">
              {result.rows} rows · {result.invalid ? <span className="text-destructive font-medium">{result.invalid} with problems (fix them and preview again)</span> : <span className="text-emerald-600 font-medium">all good</span>}
              {result.newItems != null && ` · ${result.newItems} new, ${result.updates} updates`}
            </p>
            <Table>
              <TableHeader><TableRow><TableHead className="w-16">Row</TableHead><TableHead>Item</TableHead><TableHead>Result</TableHead></TableRow></TableHeader>
              <TableBody>
                {(result.results ?? []).filter((r) => !r.ok).concat((result.results ?? []).filter((r) => r.ok)).slice(0, 200).map((r) => (
                  <TableRow key={r.row}>
                    <TableCell>{r.row}</TableCell>
                    <TableCell>{r.value?.sku ?? ""} {r.value?.name ?? r.value?.itemName ?? ""}{r.value?.qty != null ? ` · ${r.value.qty}` : ""}</TableCell>
                    <TableCell className={r.ok ? "text-emerald-600" : "text-destructive"}>{r.ok ? (r.value?.update ? "Update" : "OK") : r.errors.join("; ")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
