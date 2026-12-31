import { Link, useParams } from "wouter";
import { ArrowLeft, MapPin } from "lucide-react";
import { useGetOrder } from "@workspace/api-client-react";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { formatPHP, formatDate, formatDateTime, titleCase } from "@/lib/format";

export default function OrderDetail() {
  const params = useParams();
  const id = params.id as string;
  const { data: order, isLoading } = useGetOrder(id);

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <Link href="/orders" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-4">
        <ArrowLeft className="w-4 h-4" /> Back to orders
      </Link>

      {isLoading ? (
        <Skeleton className="h-64 w-full" />
      ) : !order ? (
        <p className="text-muted-foreground">Order not found.</p>
      ) : (
        <>
          <PageHeader
            title={order.orderNumber}
            description={`Placed ${formatDate(order.createdAt)} · ${titleCase(order.type)} order`}
            actions={<StatusBadge status={order.status} />}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">Items</CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Product</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Unit Price</TableHead>
                      <TableHead className="text-right">Line Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {order.items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="font-medium">{item.productName}</div>
                          <div className="text-xs text-muted-foreground font-mono">{item.sku}</div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{item.quantity}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatPHP(item.unitPrice)}</TableCell>
                        <TableCell className="text-right tabular-nums font-medium">{formatPHP(item.lineTotal)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="p-4 border-t border-border space-y-1.5 text-sm">
                  <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="tabular-nums">{formatPHP(order.subtotal)}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">VAT (12%)</span><span className="tabular-nums">{formatPHP(order.tax)}</span></div>
                  <div className="flex justify-between font-semibold text-base pt-1.5 border-t border-border"><span>Total</span><span className="tabular-nums">{formatPHP(order.total)}</span></div>
                </div>
              </CardContent>
            </Card>

            <div className="space-y-6">
              {order.notes ? (
                <Card>
                  <CardHeader><CardTitle className="text-base">Notes</CardTitle></CardHeader>
                  <CardContent><p className="text-sm text-muted-foreground">{order.notes}</p></CardContent>
                </Card>
              ) : null}

              <Card>
                <CardHeader><CardTitle className="text-base">Shipment</CardTitle></CardHeader>
                <CardContent>
                  {order.shipment ? (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <StatusBadge status={order.shipment.status} />
                        <span className="text-xs font-mono text-muted-foreground">{order.shipment.trackingNumber}</span>
                      </div>
                      <div className="text-sm space-y-1">
                        <p className="text-muted-foreground">Carrier: <span className="text-foreground">{order.shipment.carrier}</span></p>
                        <p className="text-muted-foreground">Est. delivery: <span className="text-foreground">{formatDate(order.shipment.estimatedDelivery)}</span></p>
                      </div>
                      {(order.shipment.trackingEvents ?? []).length > 0 ? (
                        <ol className="relative border-l border-border ml-1 space-y-4 pt-1">
                          {(order.shipment.trackingEvents ?? []).map((e, idx) => (
                            <li key={idx} className="ml-4">
                              <span className="absolute -left-1.5 mt-1 w-3 h-3 rounded-full bg-primary border-2 border-background" />
                              <p className="text-sm font-medium">{e.status}</p>
                              <p className="text-xs text-muted-foreground flex items-center gap-1">
                                <MapPin className="w-3 h-3" /> {e.location}
                              </p>
                              <p className="text-xs text-muted-foreground">{formatDateTime(e.timestamp)}</p>
                            </li>
                          ))}
                        </ol>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No shipment yet for this order.</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
