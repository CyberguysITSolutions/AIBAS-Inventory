import { Switch, Route, Router as WouterRouter, Redirect, useLocation, useSearch } from "wouter";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Shell } from "@/components/layout/Shell";
import { queryClient } from "@/lib/api";
import { SessionProvider, useMeQuery } from "@/lib/session";
import Login from "@/pages/login";
import ChooseCompany from "@/pages/choose-company";
import Dashboard from "@/pages/dashboard";
import Stock from "@/pages/stock";
import Issue from "@/pages/issue";
import Adjust from "@/pages/adjust";
import SetupProperties from "@/pages/setup-properties";
import SetupItems from "@/pages/setup-items";
import SetupSuppliers from "@/pages/setup-suppliers";
import SetupPlanning from "@/pages/setup-planning";
import { AdminAudit, AdminSettings, AdminUsers } from "@/pages/admin";
import Receive from "@/pages/receive";
import Insights from "@/pages/insights";
import ImportPage from "@/pages/import";
import { NewPurchaseOrder, PurchaseOrderDetail, PurchaseOrderList } from "@/pages/purchase-orders";
import { NewTransfer, TransferDetail, TransferList } from "@/pages/transfers";
import { CountDetail, CountList } from "@/pages/counts";
import NotFound from "@/pages/not-found";

function AppRoutes() {
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/stock" component={Stock} />
      <Route path="/issue" component={Issue} />
      <Route path="/adjust" component={Adjust} />
      <Route path="/receive" component={Receive} />
      <Route path="/purchase-orders" component={PurchaseOrderList} />
      <Route path="/purchase-orders/new" component={NewPurchaseOrder} />
      <Route path="/purchase-orders/:id" component={PurchaseOrderDetail} />
      <Route path="/transfers" component={TransferList} />
      <Route path="/transfers/new" component={NewTransfer} />
      <Route path="/transfers/:id" component={TransferDetail} />
      <Route path="/counts" component={CountList} />
      <Route path="/counts/:id" component={CountDetail} />
      <Route path="/insights" component={Insights} />
      <Route path="/setup/import" component={ImportPage} />
      <Route path="/setup/properties" component={SetupProperties} />
      <Route path="/setup/items" component={SetupItems} />
      <Route path="/setup/suppliers" component={SetupSuppliers} />
      <Route path="/setup/planning" component={SetupPlanning} />
      <Route path="/admin/users" component={AdminUsers} />
      <Route path="/admin/settings" component={AdminSettings} />
      <Route path="/admin/audit" component={AdminAudit} />
      <Route component={NotFound} />
    </Switch>
  );
}

function Gate() {
  const { data: me, isLoading, error } = useMeQuery();
  const [path] = useLocation();
  const search = useSearch();
  if (isLoading) return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Loading…</div>;
  if (error || !me) return <div className="min-h-screen flex items-center justify-center text-destructive">Can't reach AIBAS Inventory. Please refresh.</div>;
  if (!me.signedIn) {
    if (path !== "/login") return <Redirect to={`/login?next=${encodeURIComponent(path + (search ? `?${search}` : ""))}`} />;
    return <Login me={me} />;
  }
  if (path === "/login") return <Redirect to="/" />;
  if (me.needsCompany || path === "/choose-company") {
    if (path !== "/choose-company") return <Redirect to="/choose-company" />;
    return <ChooseCompany me={me} />;
  }
  return (
    <SessionProvider me={me}>
      <Shell>
        <AppRoutes />
      </Shell>
    </SessionProvider>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Gate />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
