import { useState, type ComponentType } from "react";
import { Link, useLocation } from "wouter";
import {
  Boxes, Building2, ClipboardList, FileClock, Home, LogOut, Menu, Package, Settings, ShieldCheck, Ship, Trash2,
  Truck, Users, Warehouse, FileUp, ArrowLeftRight, ClipboardCheck, ShoppingCart, Sparkles, CalendarDays, Repeat,
} from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/session";
import { post, queryClient } from "@/lib/api";
import { titleCase } from "@/lib/format";

interface NavItem {
  href: string;
  icon: ComponentType<{ className?: string }>;
  label: string;
  cap?: string;
}

const SECTIONS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: "Daily work",
    items: [
      { href: "/", icon: Home, label: "Dashboard" },
      { href: "/stock", icon: Warehouse, label: "Stock on hand" },
      { href: "/issue", icon: Trash2, label: "Issue & waste", cap: "issue" },
      { href: "/receive", icon: Truck, label: "Receiving", cap: "receive" },
      { href: "/transfers", icon: ArrowLeftRight, label: "Transfers", cap: "transferRequest" },
      { href: "/counts", icon: ClipboardCheck, label: "Stock counts", cap: "countsEnter" },
      { href: "/purchase-orders", icon: ShoppingCart, label: "Purchase orders", cap: "purchaseOrders" },
      { href: "/insights", icon: Sparkles, label: "AI insights", cap: "ai" },
    ],
  },
  {
    title: "Setup",
    items: [
      { href: "/setup/properties", icon: Building2, label: "Properties & storerooms" },
      { href: "/setup/items", icon: Package, label: "Items" },
      { href: "/setup/suppliers", icon: Boxes, label: "Suppliers" },
      { href: "/setup/planning", icon: CalendarDays, label: "Supply runs & events" },
      { href: "/adjust", icon: Repeat, label: "Opening stock & adjustments", cap: "adjust" },
      { href: "/setup/import", icon: FileUp, label: "Import from CSV", cap: "catalog" },
    ],
  },
  {
    title: "Admin",
    items: [
      { href: "/admin/users", icon: Users, label: "Users & roles", cap: "users" },
      { href: "/admin/settings", icon: Settings, label: "Company settings", cap: "settings" },
      { href: "/admin/audit", icon: FileClock, label: "Audit log", cap: "audit" },
    ],
  },
];

/** Pages that exist in this build; others appear as they ship. */
export const AVAILABLE = new Set([
  "/", "/stock", "/issue", "/receive", "/transfers", "/counts", "/purchase-orders", "/insights",
  "/setup/properties", "/setup/items", "/setup/suppliers", "/setup/planning", "/adjust", "/setup/import",
  "/admin/users", "/admin/settings", "/admin/audit",
]);

function Nav({ onNavigate }: { onNavigate?: () => void }) {
  const [location] = useLocation();
  const { can } = useSession();
  return (
    <nav className="flex-1 overflow-y-auto py-4 px-3 flex flex-col gap-5">
      {SECTIONS.map((section) => {
        const items = section.items.filter((i) => (!i.cap || can(i.cap)) && AVAILABLE.has(i.href));
        if (!items.length) return null;
        return (
          <div key={section.title} className="flex flex-col gap-0.5">
            <div className="text-[11px] font-semibold text-sidebar-foreground/50 uppercase tracking-wider mb-1 px-3">{section.title}</div>
            {items.map((item) => {
              const active = location === item.href || (item.href !== "/" && location.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  className={`flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${
                    active
                      ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                      : "text-sidebar-foreground/80 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
                  }`}
                >
                  <item.icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

function Brand() {
  return (
    <div className="h-16 flex items-center px-5 border-b border-sidebar-border shrink-0 gap-2">
      <div className="w-8 h-8 rounded bg-primary flex items-center justify-center text-primary-foreground">
        <ClipboardList className="w-4 h-4" />
      </div>
      <div className="leading-tight">
        <div className="font-bold text-white">AIBAS Inventory</div>
        <div className="text-[11px] text-sidebar-foreground/60">CyberGuys IT Solutions</div>
      </div>
    </div>
  );
}

function Account() {
  const { me } = useSession();
  const [, navigate] = useLocation();
  async function logout() {
    await post("/auth/logout").catch(() => undefined);
    queryClient.clear();
    window.location.href = "/login";
  }
  return (
    <div className="p-4 border-t border-sidebar-border shrink-0 space-y-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-white truncate">{me.user?.name}</p>
        <p className="text-xs text-sidebar-foreground/60 truncate">
          {me.company?.name} · {me.user?.platformAdmin ? "Platform admin" : titleCase(me.role ?? "")}
        </p>
      </div>
      {me.user?.platformAdmin && (
        <Button variant="secondary" size="sm" className="w-full justify-start gap-2" onClick={() => navigate("/choose-company")}>
          <ShieldCheck className="w-4 h-4" /> Switch company
        </Button>
      )}
      <button onClick={logout} className="flex items-center gap-2 text-sm text-sidebar-foreground/80 hover:text-white">
        <LogOut className="w-4 h-4" /> Sign out
      </button>
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const { me } = useSession();
  return (
    <div className="flex h-screen w-full bg-background overflow-hidden">
      <aside className="w-64 bg-sidebar text-sidebar-foreground border-r border-sidebar-border flex-col hidden md:flex shrink-0">
        <Brand />
        <Nav />
        <Account />
      </aside>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="p-0 w-72 bg-sidebar text-sidebar-foreground flex flex-col">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <Brand />
          <Nav onNavigate={() => setOpen(false)} />
          <Account />
        </SheetContent>
      </Sheet>
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden bg-background">
        <header className="md:hidden h-14 border-b flex items-center gap-3 px-4 shrink-0 bg-sidebar text-white">
          <button onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="w-5 h-5" />
          </button>
          <Ship className="w-4 h-4 opacity-70" />
          <span className="font-semibold truncate">{me.company?.name ?? "AIBAS Inventory"}</span>
        </header>
        <div className="flex-1 overflow-y-auto">
          <div className="p-4 md:p-8 max-w-7xl mx-auto">{children}</div>
        </div>
      </main>
    </div>
  );
}
