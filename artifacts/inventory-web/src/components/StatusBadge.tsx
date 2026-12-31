import { Badge } from "@/components/ui/badge";
import { titleCase } from "@/lib/format";

const TONE: Record<string, string> = {
  // order statuses
  pending: "bg-muted text-muted-foreground border-border",
  confirmed: "bg-chart-1/15 text-chart-1 border-chart-1/30",
  processing: "bg-chart-4/15 text-chart-4 border-chart-4/30",
  shipped: "bg-chart-1/15 text-chart-1 border-chart-1/30",
  delivered: "bg-chart-2/15 text-chart-2 border-chart-2/30",
  cancelled: "bg-destructive/10 text-destructive border-destructive/30",
  // shipment statuses
  picked_up: "bg-muted text-muted-foreground border-border",
  in_transit: "bg-chart-1/15 text-chart-1 border-chart-1/30",
  out_for_delivery: "bg-chart-4/15 text-chart-4 border-chart-4/30",
  exception: "bg-destructive/10 text-destructive border-destructive/30",
  // ticket statuses
  open: "bg-chart-1/15 text-chart-1 border-chart-1/30",
  in_progress: "bg-chart-4/15 text-chart-4 border-chart-4/30",
  waiting: "bg-muted text-muted-foreground border-border",
  resolved: "bg-chart-2/15 text-chart-2 border-chart-2/30",
  closed: "bg-muted text-muted-foreground border-border",
  // priorities
  low: "bg-muted text-muted-foreground border-border",
  normal: "bg-chart-1/15 text-chart-1 border-chart-1/30",
  high: "bg-chart-4/15 text-chart-4 border-chart-4/30",
  urgent: "bg-destructive/10 text-destructive border-destructive/30",
  // availability
  in_stock: "bg-chart-2/15 text-chart-2 border-chart-2/30",
  low_stock: "bg-chart-4/15 text-chart-4 border-chart-4/30",
  out_of_stock: "bg-destructive/10 text-destructive border-destructive/30",
};

export function StatusBadge({ status }: { status: string }) {
  const tone = TONE[status] ?? "bg-muted text-muted-foreground border-border";
  return (
    <Badge variant="outline" className={`font-medium ${tone}`}>
      {titleCase(status)}
    </Badge>
  );
}
