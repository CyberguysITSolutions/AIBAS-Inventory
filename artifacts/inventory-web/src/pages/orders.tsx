import { useState } from "react";
import { Link } from "wouter";
import { ChevronRight, Plus } from "lucide-react";
import { useListOrders } from "@workspace/api-client-react";
import type { ListOrdersParams } from "@workspace/api-client-react";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatPHP, formatDate, titleCase } from "@/lib/format";

const STATUSES = ["pending", "confirmed", "processing", "shipped", "delivered", "cancelled"];

export default function Orders() {
  const [status, setStatus] = useState<string>("all");
  const params: ListOrdersParams | undefined =
    status === "all" ? undefined : { status: status as ListOrdersParams["status"] };
  const { data, isLoading } = useListOrders(params);

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <PageHeader
        title="Orders"
        description="Review past and current orders, or start a new one."
        actions={
          <>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-44">
                <SelectValue placeholder="All statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>{titleCase(s)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Link href="/catalog">
              <Button>
                <Plus className="w-4 h-4 mr-1" />
                New Order
              </Button>
            </Link>
          </>
        }
      />
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Date</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Items</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={7}><Skeleton className="h-6 w-full" /></TableCell>
                  </TableRow>
                ))
              ) : data && data.length > 0 ? (
                data.map((o) => (
                  <TableRow key={o.id} className="cursor-pointer">
                    <TableCell>
                      <Link href={`/orders/${o.id}`} className="font-mono font-medium text-primary hover:underline">
                        {o.orderNumber}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{formatDate(o.createdAt)}</TableCell>
                    <TableCell className="text-muted-foreground">{titleCase(o.type)}</TableCell>
                    <TableCell><StatusBadge status={o.status} /></TableCell>
                    <TableCell className="text-right tabular-nums">{o.itemCount}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{formatPHP(o.total)}</TableCell>
                    <TableCell className="text-right">
                      <Link href={`/orders/${o.id}`}>
                        <ChevronRight className="w-4 h-4 text-muted-foreground inline" />
                      </Link>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={7} className="py-12">
                    <div className="flex flex-col items-center gap-3 text-center">
                      <p className="text-muted-foreground">
                        {status === "all" ? "No orders yet." : "No orders with this status."}
                      </p>
                      {status === "all" ? (
                        <Link href="/catalog">
                          <Button>
                            <Plus className="w-4 h-4 mr-1" />
                            Create your first order
                          </Button>
                        </Link>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
