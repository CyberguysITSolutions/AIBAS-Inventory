import { useState } from "react";
import { Link } from "wouter";
import { Search, MapPin, Phone, Mail, ShoppingCart, AlertTriangle, LifeBuoy, ArrowRight } from "lucide-react";
import { useListSalesCustomers } from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/PageHeader";
import { formatPHP } from "@/lib/format";

export default function Customers() {
  const [search, setSearch] = useState("");
  const { data, isLoading } = useListSalesCustomers(
    search ? { search } : undefined,
  );

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <PageHeader
        title="Customers"
        description="Pharmacies and clinics in your territory"
      />

      <div className="relative mb-6 max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, city, or license..."
          className="pl-9"
        />
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-40 w-full" />
          ))}
        </div>
      ) : data && data.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {data.map((c) => (
            <Link key={c.id} href={`/customers/${c.id}`}>
              <Card className="hover:border-primary/40 transition-colors cursor-pointer h-full">
                <CardContent className="pt-6">
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground truncate">{c.name}</p>
                      {c.licenseNumber ? (
                        <p className="text-xs text-muted-foreground">License {c.licenseNumber}</p>
                      ) : null}
                    </div>
                    <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0 mt-1" />
                  </div>

                  <div className="space-y-1.5 text-sm text-muted-foreground mb-4">
                    {(c.city || c.province) ? (
                      <p className="flex items-center gap-2">
                        <MapPin className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">
                          {[c.city, c.province].filter(Boolean).join(", ")}
                          {c.district ? ` · ${c.district}` : ""}
                        </span>
                      </p>
                    ) : null}
                    {c.primaryContact?.phone || c.phone ? (
                      <p className="flex items-center gap-2">
                        <Phone className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{c.primaryContact?.phone || c.phone}</span>
                      </p>
                    ) : null}
                    {c.primaryContact?.email || c.email ? (
                      <p className="flex items-center gap-2">
                        <Mail className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{c.primaryContact?.email || c.email}</span>
                      </p>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
                    <div className="flex items-center gap-4 text-xs">
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <ShoppingCart className="w-3.5 h-3.5" />
                        {c.openOrders} open
                      </span>
                      <span className={`flex items-center gap-1 ${c.lowStockCount > 0 ? "text-chart-4" : "text-muted-foreground"}`}>
                        <AlertTriangle className="w-3.5 h-3.5" />
                        {c.lowStockCount} low
                      </span>
                      <span className={`flex items-center gap-1 ${c.openTickets > 0 ? "text-chart-1" : "text-muted-foreground"}`}>
                        <LifeBuoy className="w-3.5 h-3.5" />
                        {c.openTickets}
                      </span>
                    </div>
                    <span className="text-sm font-semibold tabular-nums">{formatPHP(c.totalSpend)}</span>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground py-12 text-center">
          No customers found.
        </p>
      )}
    </div>
  );
}
