import { Link } from "wouter";
import { AlertTriangle, MapPin, ArrowRight } from "lucide-react";
import { useListSalesAlerts } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/PageHeader";
import { formatNumber } from "@/lib/format";

export default function Alerts() {
  const { data, isLoading } = useListSalesAlerts();

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <PageHeader
        title="Low-Stock Alerts"
        description="Products running low across your customers, most urgent first"
      />

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : data && data.length > 0 ? (
        <div className="space-y-3">
          {data.map((a) => (
            <Card key={`${a.companyId}-${a.productId}`}>
              <CardContent className="py-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-10 h-10 rounded-md bg-chart-4/15 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5 text-chart-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{a.productName}</p>
                    <p className="text-xs text-muted-foreground">
                      {a.sku ? `${a.sku} · ` : ""}
                      {a.category ?? "Product"}
                    </p>
                    <p className="flex items-center gap-1 text-xs text-muted-foreground mt-1">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {a.companyName}
                        {a.city || a.province ? ` · ${[a.city, a.province].filter(Boolean).join(", ")}` : ""}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <div className="text-right">
                    <p className="text-sm font-semibold tabular-nums text-chart-4">
                      {formatNumber(a.quantityOnHand)} on hand
                    </p>
                    {a.reorderThreshold != null ? (
                      <p className="text-xs text-muted-foreground">
                        threshold {formatNumber(a.reorderThreshold)}
                      </p>
                    ) : null}
                    {a.autoReorder ? (
                      <Badge variant="outline" className="mt-1 bg-chart-2/15 text-chart-2 border-chart-2/30 font-medium">
                        Auto-Reorder
                      </Badge>
                    ) : null}
                  </div>
                  <Link
                    href={`/customers/${a.companyId}`}
                    className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                  >
                    View
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground py-12 text-center">
          No low-stock alerts. All customers are well stocked.
        </p>
      )}
    </div>
  );
}
