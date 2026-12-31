import { useState } from "react";
import { useParams, Link } from "wouter";
import {
  ArrowLeft,
  MapPin,
  Phone,
  Mail,
  User,
  ExternalLink,
  Send,
  Minus,
  Plus,
  ShoppingCart,
  Search,
  Trash2,
  Snowflake,
} from "lucide-react";
import {
  useGetSalesCustomer,
  useCreateSalesOrder,
  useListSalesCatalog,
  getGetSalesCustomerQueryKey,
  getGetSalesDashboardQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { useToast } from "@/hooks/use-toast";
import { formatPHP, formatDate, formatNumber, titleCase } from "@/lib/format";

type CartItem = { productId: string; name: string; unitPrice: number; quantity: number };

export default function CustomerDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: customer, isLoading } = useGetSalesCustomer(id);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState("");

  const [orderOpen, setOrderOpen] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [cart, setCart] = useState<Record<string, CartItem>>({});
  const [orderNotes, setOrderNotes] = useState("");

  const { data: catalog, isLoading: catalogLoading } = useListSalesCatalog(
    catalogSearch ? { search: catalogSearch } : undefined,
  );

  const cartItems = Object.values(cart);
  const cartTotal = cartItems.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);

  const createOrder = useCreateSalesOrder();

  function openDialog() {
    const initial: Record<string, number> = {};
    for (const item of customer?.lowStockItems ?? []) {
      const threshold = item.reorderThreshold ?? 0;
      const suggested = Math.max(1, Math.round(threshold * 2 - item.quantityOnHand));
      initial[item.productId] = suggested;
    }
    setQuantities(initial);
    setDialogOpen(true);
  }

  function adjust(productId: string, delta: number) {
    setQuantities((q) => ({
      ...q,
      [productId]: Math.max(1, (q[productId] ?? 1) + delta),
    }));
  }

  function invalidateAfterOrder() {
    queryClient.invalidateQueries({ queryKey: getGetSalesCustomerQueryKey(id) });
    queryClient.invalidateQueries({ queryKey: getGetSalesDashboardQueryKey() });
  }

  function submit() {
    const items = Object.entries(quantities)
      .filter(([, qty]) => qty > 0)
      .map(([productId, quantity]) => ({ productId, quantity }));
    if (items.length === 0) return;
    createOrder.mutate(
      { id, data: { type: "suggested", items, notes: notes || undefined } },
      {
        onSuccess: (order) => {
          toast({
            title: "Suggested order pushed",
            description: `Order ${order.orderNumber} created for ${customer?.name}.`,
          });
          setDialogOpen(false);
          setNotes("");
          invalidateAfterOrder();
        },
        onError: () => {
          toast({
            title: "Could not push order",
            description: "Please try again.",
            variant: "destructive",
          });
        },
      },
    );
  }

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

  function setCartQty(productId: string, qty: number) {
    setCart((c) => {
      if (qty <= 0) {
        const { [productId]: _removed, ...rest } = c;
        return rest;
      }
      return { ...c, [productId]: { ...c[productId], quantity: qty } };
    });
  }

  function placeOrder() {
    if (cartItems.length === 0) return;
    createOrder.mutate(
      {
        id,
        data: {
          type: "manual",
          items: cartItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          notes: orderNotes || undefined,
        },
      },
      {
        onSuccess: (order) => {
          toast({
            title: "Order placed",
            description: `Order ${order.orderNumber} created for ${customer?.name}.`,
          });
          setOrderOpen(false);
          setCart({});
          setOrderNotes("");
          setCatalogSearch("");
          invalidateAfterOrder();
        },
        onError: () => {
          toast({
            title: "Could not place order",
            description: "Please try again.",
            variant: "destructive",
          });
        },
      },
    );
  }

  if (isLoading) {
    return (
      <div className="p-8 max-w-7xl mx-auto space-y-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!customer) {
    return (
      <div className="p-8 max-w-7xl mx-auto">
        <Link href="/customers" className="inline-flex items-center gap-1 text-sm text-primary hover:underline mb-4">
          <ArrowLeft className="w-4 h-4" /> Back to customers
        </Link>
        <p className="text-sm text-muted-foreground py-12 text-center">Customer not found.</p>
      </div>
    );
  }

  const addressLines = [
    customer.addressLine1,
    customer.addressLine2,
    [customer.city, customer.province, customer.postalCode].filter(Boolean).join(", "),
    customer.country,
  ].filter(Boolean);

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <Link href="/customers" className="inline-flex items-center gap-1 text-sm text-primary hover:underline mb-4">
        <ArrowLeft className="w-4 h-4" /> Back to customers
      </Link>

      <PageHeader
        title={customer.name}
        description={[customer.licenseNumber ? `License ${customer.licenseNumber}` : null, customer.district]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={openDialog}
              disabled={customer.lowStockItems.length === 0}
            >
              <Send className="w-4 h-4 mr-2" />
              Push Suggested Order
            </Button>
            <Button onClick={() => setOrderOpen(true)}>
              <ShoppingCart className="w-4 h-4 mr-2" />
              Place Order
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Location</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {addressLines.length > 0 ? (
              <p className="flex items-start gap-2 text-foreground">
                <MapPin className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
                <span>{addressLines.join(", ")}</span>
              </p>
            ) : (
              <p className="text-muted-foreground">No address on file.</p>
            )}
            {customer.phone ? (
              <a href={`tel:${customer.phone}`} className="flex items-center gap-2 text-foreground hover:text-primary">
                <Phone className="w-4 h-4 text-muted-foreground" />
                {customer.phone}
              </a>
            ) : null}
            {customer.email ? (
              <a href={`mailto:${customer.email}`} className="flex items-center gap-2 text-foreground hover:text-primary">
                <Mail className="w-4 h-4 text-muted-foreground" />
                {customer.email}
              </a>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Contacts</CardTitle>
          </CardHeader>
          <CardContent>
            {customer.contacts.length > 0 ? (
              <ul className="space-y-3">
                {customer.contacts.map((ct) => (
                  <li key={ct.id} className="text-sm">
                    <div className="flex items-center gap-2 font-medium text-foreground">
                      <User className="w-3.5 h-3.5 text-muted-foreground" />
                      {ct.name}
                      {ct.isPrimary ? (
                        <span className="text-xs text-primary font-normal">Primary</span>
                      ) : null}
                    </div>
                    {ct.title ? <p className="text-xs text-muted-foreground ml-5">{ct.title}</p> : null}
                    <div className="ml-5 mt-1 space-y-0.5 text-xs">
                      {ct.phone ? <p className="text-muted-foreground">{ct.phone}</p> : null}
                      {ct.email ? <p className="text-muted-foreground">{ct.email}</p> : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No contacts on file.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Account</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Total Spend</span>
              <span className="font-semibold tabular-nums">{formatPHP(customer.totalSpend ?? 0)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Auto-Reorder</span>
              <span className="font-medium">{customer.autoReorder ? "Enabled" : "Disabled"}</span>
            </div>
            {customer.reorderThreshold != null ? (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Default Threshold</span>
                <span className="font-medium tabular-nums">{formatNumber(customer.reorderThreshold)}</span>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Low-Stock Items</CardTitle>
          </CardHeader>
          <CardContent>
            {customer.lowStockItems.length > 0 ? (
              <ul className="divide-y divide-border">
                {customer.lowStockItems.map((item) => (
                  <li key={item.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{item.productName}</p>
                      <p className="text-xs text-muted-foreground">{item.sku}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold tabular-nums text-chart-4">{formatNumber(item.quantityOnHand)} on hand</p>
                      {item.reorderThreshold != null ? (
                        <p className="text-xs text-muted-foreground">threshold {formatNumber(item.reorderThreshold)}</p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground py-6 text-center">No low-stock items.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Support Tickets</CardTitle>
          </CardHeader>
          <CardContent>
            {customer.tickets.length > 0 ? (
              <ul className="divide-y divide-border">
                {customer.tickets.map((t) => (
                  <li key={t.id} className="py-3 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{t.subject}</p>
                      <p className="text-xs text-muted-foreground">
                        {t.ticketNumber} · {formatDate(t.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge status={t.status} />
                      {t.externalUrl ? (
                        <a
                          href={t.externalUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-muted-foreground hover:text-primary"
                          title="Open in Zoho Desk"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground py-6 text-center">No support tickets.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Order History</CardTitle>
        </CardHeader>
        <CardContent>
          {customer.orders.length > 0 ? (
            <ul className="divide-y divide-border">
              {customer.orders.map((o) => (
                <li key={o.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{o.orderNumber}</p>
                    <p className="text-xs text-muted-foreground">
                      {titleCase(o.type)} · {o.itemCount} items · {formatDate(o.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <StatusBadge status={o.status} />
                    <span className="text-sm font-semibold tabular-nums">{formatPHP(o.total)}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground py-6 text-center">No orders yet.</p>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Push Suggested Order</DialogTitle>
            <DialogDescription>
              Suggested reorder for {customer.name} based on low-stock items. Adjust quantities as needed.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 max-h-80 overflow-y-auto py-2">
            {customer.lowStockItems.map((item) => (
              <div key={item.productId} className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{item.productName}</p>
                  <p className="text-xs text-muted-foreground">{item.sku}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => adjust(item.productId, -1)}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </Button>
                  <span className="w-10 text-center text-sm font-medium tabular-nums">
                    {quantities[item.productId] ?? 1}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => adjust(item.productId, 1)}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional note for this suggested order..."
            rows={2}
          />

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={createOrder.isPending}>
              <Send className="w-4 h-4 mr-2" />
              {createOrder.isPending ? "Pushing..." : "Push Order"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={orderOpen}
        onOpenChange={(o) => {
          setOrderOpen(o);
          if (!o) {
            setCart({});
            setOrderNotes("");
            setCatalogSearch("");
          }
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Place Order</DialogTitle>
            <DialogDescription>
              Browse the GXI catalog and build an order for {customer.name}.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            <div className="md:col-span-3 space-y-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  placeholder="Search products..."
                  className="pl-9"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                />
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-border border border-border rounded-md">
                {catalogLoading ? (
                  <div className="p-3 space-y-2">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Skeleton key={i} className="h-8 w-full" />
                    ))}
                  </div>
                ) : catalog && catalog.length > 0 ? (
                  catalog.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-3 p-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium flex items-center gap-1.5 truncate">
                          {p.name}
                          {p.requiresCold ? (
                            <Snowflake className="w-3.5 h-3.5 text-chart-1 shrink-0" />
                          ) : null}
                        </p>
                        <p className="text-xs text-muted-foreground font-mono">
                          {p.sku} · {formatPHP(p.unitPrice)}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={p.availability === "out_of_stock"}
                        onClick={() => addToCart(p.id, p.name, p.unitPrice)}
                      >
                        <Plus className="w-3.5 h-3.5 mr-1" /> Add
                      </Button>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground text-center py-10">
                    No products found.
                  </p>
                )}
              </div>
            </div>

            <div className="md:col-span-2 flex flex-col">
              <p className="text-sm font-medium mb-2">Order ({cartItems.length})</p>
              <div className="flex-1 max-h-64 overflow-y-auto space-y-3">
                {cartItems.length === 0 ? (
                  <p className="text-sm text-muted-foreground text-center py-8">
                    No items added yet.
                  </p>
                ) : (
                  cartItems.map((item) => (
                    <div key={item.productId} className="flex items-center gap-2 border-b border-border pb-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{item.name}</p>
                        <p className="text-xs text-muted-foreground">{formatPHP(item.unitPrice)} each</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => setCartQty(item.productId, item.quantity - 1)}
                        >
                          <Minus className="w-3 h-3" />
                        </Button>
                        <span className="w-7 text-center text-sm tabular-nums">{item.quantity}</span>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-7 w-7"
                          onClick={() => setCartQty(item.productId, item.quantity + 1)}
                        >
                          <Plus className="w-3 h-3" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive"
                          onClick={() => setCartQty(item.productId, 0)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
              {cartItems.length > 0 ? (
                <Textarea
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder="Optional order note..."
                  rows={2}
                  className="mt-3"
                />
              ) : null}
            </div>
          </div>

          <DialogFooter className="items-center sm:justify-between">
            <span className="text-sm text-muted-foreground">
              Subtotal (excl. 12% VAT){" "}
              <span className="font-semibold text-foreground tabular-nums">{formatPHP(cartTotal)}</span>
            </span>
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setOrderOpen(false)}>
                Cancel
              </Button>
              <Button onClick={placeOrder} disabled={cartItems.length === 0 || createOrder.isPending}>
                <ShoppingCart className="w-4 h-4 mr-2" />
                {createOrder.isPending ? "Placing..." : "Place Order"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
