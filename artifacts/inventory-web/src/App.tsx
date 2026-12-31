import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Shell } from "@/components/layout/Shell";
import Dashboard from "@/pages/dashboard";
import Catalog from "@/pages/catalog";
import Orders from "@/pages/orders";
import OrderDetail from "@/pages/order-detail";
import Shipments from "@/pages/shipments";
import Inventory from "@/pages/inventory";
import Suggestions from "@/pages/suggestions";
import Tickets from "@/pages/tickets";
import Settings from "@/pages/settings";
import NotFound from "@/pages/not-found";

const queryClient = new QueryClient();

function Router() {
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/catalog" component={Catalog} />
      <Route path="/orders" component={Orders} />
      <Route path="/orders/:id" component={OrderDetail} />
      <Route path="/shipments" component={Shipments} />
      <Route path="/inventory" component={Inventory} />
      <Route path="/suggestions" component={Suggestions} />
      <Route path="/tickets" component={Tickets} />
      <Route path="/settings" component={Settings} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Shell>
            <Router />
          </Shell>
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
