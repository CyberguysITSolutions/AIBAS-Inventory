import { useMemo, useState } from "react";
import { Search, Plus, Minus, ShoppingCart, Trash2, Snowflake } from "lucide-react";
import {
  useListCatalog,
  useCreateOrder,
  getGetDashboardSummaryQueryKey,
  getListOrdersQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetFooter,
} from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { formatPHP } from "@/lib/format";

type CartItem = { productId: string; name: string; unitPrice: number; quantity: number };

export default function Catalog() {
  const [search, setSearch] = useState("");
  const { data, isLoading } = useListCatalog(search ? { search } : undefined);
  const qc = useQueryClient();
  const { toast } = useToast();
  const createOrder = useCreateOrder();

  const [cart, setCart] = useState<Record<string, CartItem>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [notes, setNotes] = useState("");

  const cartItems = Object.values(cart);
  const cartTotal = useMemo(
    () => cartItems.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0),
    [cartItems],
  );

  function addToCart(productId: string, name: string, unitPrice: number) {
    setCart((c) => ({
      ...c,
      [productId]: {
        productId,
        name,
        unitPrice,
        quantity: (c[productId]?.quantity ?? 0) + 1,
      },
    }));
  }

  function setQty(productId: string, qty: number) {
    setCart((c) => {
      if (qty <= 0) {
        const { [productId]: _, ...rest } = c;
        return rest;
      }
      return { ...c, [productId]: { ...c[productId], quantity: qty } };
    });
  }

  function placeOrder() {
    createOrder.mutate(
      {
        data: {
          items: cartItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          notes: notes || undefined,
        },
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListOrdersQueryKey() });
          qc.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() });
          toast({ title: "Order placed", description: `${cartItems.length} item(s) ordered.` });
          setCart({});
          setNotes("");
          setCartOpen(false);
        },
        onError: (e) =>
          toast({ title: "Order failed", description: (e as Error).message, variant: "destructive" }),
      },
    );
  }

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <PageHeader
        title="New Order"
        description="Browse the GXI catalog, add products to your cart, and place an order."
        actions={
          <Button onClick={() => setCartOpen(true)} disabled={cartItems.length === 0}>
            <ShoppingCart className="w-4 h-4 mr-1" />
            Cart ({cartItems.length})
          </Button>
        }
      />

      <div className="relative mb-4 max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          placeholder="Search by name or category..."
          className="pl-9"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Availability</TableHead>
                <TableHead className="text-right">Unit Price</TableHead>
                <TableHead className="text-right">Add</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={5}>
                      <Skeleton className="h-6 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : data && data.length > 0 ? (
                data.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>
                      <div className="font-medium flex items-center gap-1.5">
                        {p.name}
                        {p.requiresCold ? (
                          <Snowflake className="w-3.5 h-3.5 text-chart-1" />
                        ) : null}
                      </div>
                      <div className="text-xs text-muted-foreground font-mono">
                        {p.sku} · {p.unitOfMeasure}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{p.category ?? "—"}</TableCell>
                    <TableCell><StatusBadge status={p.availability} /></TableCell>
                    <TableCell className="text-right tabular-nums">{formatPHP(p.unitPrice)}</TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={p.availability === "out_of_stock"}
                        onClick={() => addToCart(p.id, p.name, p.unitPrice)}
                      >
                        <Plus className="w-3.5 h-3.5 mr-1" /> Add
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              ) : (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground py-10">
                    No products found.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Sheet open={cartOpen} onOpenChange={setCartOpen}>
        <SheetContent className="flex flex-col w-full sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Your Order</SheetTitle>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto py-4 space-y-3">
            {cartItems.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-10">Your cart is empty.</p>
            ) : (
              cartItems.map((item) => (
                <div key={item.productId} className="flex items-center gap-3 border-b border-border pb-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{item.name}</p>
                    <p className="text-xs text-muted-foreground">{formatPHP(item.unitPrice)} each</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button variant="outline" size="icon" className="h-7 w-7" onClick={() => setQty(item.productId, item.quantity - 1)}>
                      <Minus className="w-3 h-3" />
                    </Button>
                    <span className="w-8 text-center text-sm tabular-nums">{item.quantity}</span>
                    <Button variant="outline" size="icon" className="h-7 w-7" onClick={() => setQty(item.productId, item.quantity + 1)}>
                      <Plus className="w-3 h-3" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" onClick={() => setQty(item.productId, 0)}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))
            )}
            {cartItems.length > 0 ? (
              <Textarea
                placeholder="Order notes (optional)"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="mt-4"
              />
            ) : null}
          </div>
          <SheetFooter className="border-t border-border pt-4">
            <div className="w-full space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Subtotal (excl. 12% VAT)</span>
                <span className="font-semibold tabular-nums">{formatPHP(cartTotal)}</span>
              </div>
              <Button
                className="w-full"
                disabled={cartItems.length === 0 || createOrder.isPending}
                onClick={placeOrder}
              >
                {createOrder.isPending ? "Placing order..." : "Place Order"}
              </Button>
            </div>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </div>
  );
}
