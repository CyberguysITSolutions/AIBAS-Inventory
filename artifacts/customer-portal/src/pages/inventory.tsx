import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  useListCustomerInventory,
  useUpdateCustomerInventory,
  getListCustomerInventoryQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/PageHeader";
import {
  Card,
  CardContent,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { formatNumber } from "@/lib/format";

type Row = {
  id: string;
  sku: string;
  productName: string;
  category?: string | null;
  unitOfMeasure?: string | null;
  quantityOnHand: number;
  reorderThreshold?: number | null;
  autoReorder: boolean;
};

export default function Inventory() {
  const { data, isLoading } = useListCustomerInventory();
  const qc = useQueryClient();
  const { toast } = useToast();
  const update = useUpdateCustomerInventory();

  const [editing, setEditing] = useState<Row | null>(null);
  const [threshold, setThreshold] = useState(0);
  const [autoReorder, setAutoReorder] = useState(false);

  function openEdit(row: Row) {
    setEditing(row);
    setThreshold(row.reorderThreshold ?? 0);
    setAutoReorder(row.autoReorder);
  }

  function save() {
    if (!editing) return;
    update.mutate(
      {
        id: editing.id,
        data: { reorderThreshold: threshold, autoReorder },
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListCustomerInventoryQueryKey() });
          toast({ title: "Inventory updated", description: editing.productName });
          setEditing(null);
        },
        onError: (e) =>
          toast({
            title: "Update failed",
            description: (e as Error).message,
            variant: "destructive",
          }),
      },
    );
  }

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <PageHeader
        title="My Inventory"
        description="Track your on-hand stock and set auto-reorder thresholds per product."
      />
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">On Hand</TableHead>
                <TableHead className="text-right">Threshold</TableHead>
                <TableHead>Auto-Reorder</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={6}>
                      <Skeleton className="h-6 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : data && data.length > 0 ? (
                data.map((row) => {
                  const low = row.quantityOnHand <= (row.reorderThreshold ?? 0);
                  return (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="font-medium">{row.productName}</div>
                        <div className="text-xs text-muted-foreground font-mono">{row.sku}</div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{row.category ?? "—"}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        <span className={low ? "text-destructive font-semibold inline-flex items-center gap-1" : ""}>
                          {low ? <AlertTriangle className="w-3.5 h-3.5" /> : null}
                          {formatNumber(row.quantityOnHand)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatNumber(row.reorderThreshold ?? 0)}</TableCell>
                      <TableCell>
                        <span className={row.autoReorder ? "text-chart-2 text-sm font-medium" : "text-muted-foreground text-sm"}>
                          {row.autoReorder ? "On" : "Off"}
                        </span>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" onClick={() => openEdit(row)}>
                          Edit
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              ) : (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground py-10">
                    No inventory records.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing?.productName}</DialogTitle>
          </DialogHeader>
          <div className="space-y-5 py-2">
            <div className="space-y-2">
              <Label htmlFor="threshold">Reorder threshold</Label>
              <Input
                id="threshold"
                type="number"
                min={0}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
              />
              <p className="text-xs text-muted-foreground">
                When your stock reaches this level, this item appears in suggested purchases.
              </p>
            </div>
            <div className="flex items-center justify-between rounded-md border border-border p-3">
              <div>
                <Label htmlFor="auto" className="cursor-pointer">Auto-reorder</Label>
                <p className="text-xs text-muted-foreground">Automatically place an order when below threshold.</p>
              </div>
              <Switch id="auto" checked={autoReorder} onCheckedChange={setAutoReorder} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={save} disabled={update.isPending}>
              {update.isPending ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
