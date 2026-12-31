import { Link } from "wouter";
import {
  ShoppingCart,
  Truck,
  AlertTriangle,
  Lightbulb,
  LifeBuoy,
  Wallet,
  Phone,
  Mail,
  ArrowRight,
} from "lucide-react";
import {
  useGetDashboardSummary,
  useGetCustomerProfile,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/PageHeader";
import { formatPHP, formatDateTime } from "@/lib/format";

const KPIS = [
  { key: "openOrders", label: "Open Orders", icon: ShoppingCart, href: "/orders" },
  { key: "inTransitShipments", label: "In Transit", icon: Truck, href: "/shipments" },
  { key: "lowStockItems", label: "Low Stock Items", icon: AlertTriangle, href: "/inventory" },
  { key: "suggestionsCount", label: "Suggestions", icon: Lightbulb, href: "/suggestions" },
  { key: "openTickets", label: "Open Tickets", icon: LifeBuoy, href: "/tickets" },
] as const;

export default function Dashboard() {
  const { data, isLoading } = useGetDashboardSummary();
  const { data: profile } = useGetCustomerProfile();

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <PageHeader
        title="Dashboard"
        description={profile ? `Welcome back, ${profile.name}` : "Supply overview"}
      />

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 mb-6">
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
                {formatPHP(data?.totalSpend ?? 0)}
              </div>
            )}
            <div className="text-xs opacity-80 mt-1">Total Spend</div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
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
                      <p className="text-xs text-muted-foreground">{a.detail}</p>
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

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your Sales Contact</CardTitle>
          </CardHeader>
          <CardContent>
            {profile?.primaryRep ? (
              <div className="space-y-4">
                <div>
                  <p className="font-semibold text-foreground">{profile.primaryRep.name}</p>
                  <p className="text-sm text-muted-foreground">{profile.primaryRep.title}</p>
                  <p className="text-xs text-muted-foreground mt-1">{profile.district}</p>
                </div>
                <div className="space-y-2 text-sm">
                  <a
                    href={`tel:${profile.primaryRep.phone}`}
                    className="flex items-center gap-2 text-foreground hover:text-primary"
                  >
                    <Phone className="w-4 h-4 text-muted-foreground" />
                    {profile.primaryRep.phone}
                  </a>
                  <a
                    href={`mailto:${profile.primaryRep.email}`}
                    className="flex items-center gap-2 text-foreground hover:text-primary"
                  >
                    <Mail className="w-4 h-4 text-muted-foreground" />
                    {profile.primaryRep.email}
                  </a>
                </div>
                <Link
                  href="/tickets"
                  className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                >
                  Submit a support ticket
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ) : (
              <Skeleton className="h-32 w-full" />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
