import { useState } from "react";
import { Lightbulb, ShoppingCart } from "lucide-react";
import {
  useListSuggestions,
  useCreateOrder,
  getGetDashboardSummaryQueryKey,
  getListOrdersQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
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
import { Empty } from "@/components/ui/empty";
import { useToast } from "@/hooks/use-toast";
import { formatPHP, formatNumber } from "@/lib/format";

export default function Suggestions() {
  const { data, isLoading } = useListSuggestions();
  const qc = useQueryClient();
  const { toast } = useToast();
  const createOrder = useCreateOrder();
  const [pendingId, setPendingId] = useState<string | null>(null);

  function reorder(productId: string, quantity: number, name: string) {
    setPendingId(productId);
    createOrder.mutate(
      { data: { items: [{ productId, quantity }], notes: "Reorder from suggestions" } },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListOrdersQueryKey() });
          qc.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
          toast({ title: "Order placed", description: `${name} (${quantity} units)` });
          setPendingId(null);
        },
        onError: (e) => {
          toast({ title: "Order failed", description: (e as Error).message, variant: "destructive" });
          setPendingId(null);
        },
      },
    );
  }

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <PageHeader
        title="Suggested Purchases"
        description="Items at or below your reorder threshold. Reorder with a single click."
      />
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : data && data.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">In Stock</TableHead>
                  <TableHead className="text-right">Threshold</TableHead>
                  <TableHead className="text-right">Suggested Qty</TableHead>
                  <TableHead className="text-right">Unit Price</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((s) => (
                  <TableRow key={s.productId}>
                    <TableCell>
                      <div className="font-medium">{s.productName}</div>
                      <div className="text-xs text-muted-foreground font-mono">{s.sku}</div>
                      <div className="text-xs text-muted-foreground mt-0.5">{s.reason}</div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-destructive font-semibold">
                      {formatNumber(s.currentStock ?? 0)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(s.reorderThreshold ?? 0)}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{formatNumber(s.suggestedQuantity ?? 0)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatPHP(s.unitPrice ?? 0)}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        onClick={() => reorder(s.productId, s.suggestedQuantity ?? 1, s.productName)}
                        disabled={pendingId === s.productId}
                      >
                        <ShoppingCart className="w-3.5 h-3.5 mr-1" />
                        {pendingId === s.productId ? "Ordering..." : "Reorder"}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <Empty className="py-16">
              <Lightbulb className="w-10 h-10 text-muted-foreground mb-3" />
              <p className="text-sm text-muted-foreground">No suggestions right now. Your stock levels look healthy.</p>
            </Empty>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
