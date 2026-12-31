import { Link } from "wouter";
import {
  Users,
  ShoppingCart,
  AlertTriangle,
  LifeBuoy,
  Wallet,
} from "lucide-react";
import {
  useGetSalesDashboard,
  useGetSalesProfile,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/PageHeader";
import { formatPHP, formatDateTime } from "@/lib/format";

const KPIS = [
  { key: "customerCount", label: "Customers", icon: Users, href: "/customers" },
  { key: "openOrders", label: "Open Orders", icon: ShoppingCart, href: "/customers" },
  { key: "lowStockAlerts", label: "Low-Stock Alerts", icon: AlertTriangle, href: "/alerts" },
  { key: "openTickets", label: "Open Tickets", icon: LifeBuoy, href: "/customers" },
] as const;

export default function Dashboard() {
  const { data, isLoading } = useGetSalesDashboard();
  const { data: profile } = useGetSalesProfile();

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <PageHeader
        title="Dashboard"
        description={profile ? `Welcome back, ${profile.name}` : "Territory overview"}
      />

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 mb-6">
        {KPIS.map(({ key, label, icon: Icon, href }) => (
          <Link key={key} href={href}>
            <Card className="hover:border-primary/40 transition-colors cursor-pointer h-full">
              <CardContent className="pt-6">
                <div className="flex items-center justify-between mb-3">
                  <Icon className="w-5 h-5 text-muted-foreground" />
                </div>
                {isLoading ? (
                  <Skeleton className="h-8 w-12" />
                ) : (
                  <div className="text-3xl font-bold tabular-nums">
                    {data ? (data[key] as number) : 0}
                  </div>
                )}
                <div className="text-xs text-muted-foreground mt-1">{label}</div>
              </CardContent>
            </Card>
          </Link>
        ))}
        <Card className="bg-primary text-primary-foreground h-full">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between mb-3">
              <Wallet className="w-5 h-5 opacity-80" />
            </div>
            {isLoading ? (
              <Skeleton className="h-8 w-24 bg-primary-foreground/20" />
            ) : (
              <div className="text-2xl font-bold tabular-nums">
                {formatPHP(data?.monthRevenue ?? 0)}
              </div>
            )}
            <div className="text-xs opacity-80 mt-1">Revenue This Month</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Activity</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : data && data.recentActivity.length > 0 ? (
            <ul className="divide-y divide-border">
              {data.recentActivity.map((a) => (
                <li key={a.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{a.title}</p>
                    {a.detail ? (
                      <p className="text-xs text-muted-foreground">{a.detail}</p>
                    ) : null}
                  </div>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {formatDateTime(a.timestamp)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No recent activity.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
