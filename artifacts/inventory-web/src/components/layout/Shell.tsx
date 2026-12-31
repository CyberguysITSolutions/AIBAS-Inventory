import { Link, useLocation } from "wouter";
import { PackageSearch, ShoppingCart, Truck, Warehouse, Lightbulb, LifeBuoy, Settings, Home, LogOut } from "lucide-react";
import { useGetCustomerProfile } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

const navItems = [
  { href: "/", icon: Home, label: "Dashboard" },
  { href: "/catalog", icon: PackageSearch, label: "Catalog" },
  { href: "/orders", icon: ShoppingCart, label: "Orders" },
  { href: "/shipments", icon: Truck, label: "Shipments" },
  { href: "/inventory", icon: Warehouse, label: "Inventory" },
  { href: "/suggestions", icon: Lightbulb, label: "Suggestions" },
  { href: "/tickets", icon: LifeBuoy, label: "Support Tickets" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { data: profile, isLoading } = useGetCustomerProfile();

  return (
    <div className="flex h-screen w-full bg-background overflow-hidden">
      <aside className="w-64 bg-sidebar text-sidebar-foreground border-r border-sidebar-border flex flex-col hidden md:flex shrink-0">
        <div className="h-16 flex items-center px-6 border-b border-sidebar-border shrink-0">
          <div className="flex items-center gap-2 font-bold text-xl tracking-tight text-white">
            <div className="w-8 h-8 rounded bg-primary flex items-center justify-center text-primary-foreground">
              <span className="font-mono font-bold">GXI</span>
            </div>
            Customer Portal
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-6 px-4 flex flex-col gap-1">
          <div className="text-xs font-semibold text-sidebar-foreground/50 uppercase tracking-wider mb-2 px-2">
            Supply Chain
          </div>
          {navItems.map((item) => {
            const active = location === item.href || (item.href !== "/" && location.startsWith(item.href));
            return (
              <Link key={item.href} href={item.href} className={`flex items-center gap-3 px-3 py-2 rounded-md transition-colors ${active ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium" : "text-sidebar-foreground/80 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"}`}>
                <item.icon className="w-4 h-4" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>

        <div className="p-4 border-t border-sidebar-border shrink-0">
          {isLoading ? (
            <div className="flex items-center gap-3">
              <Skeleton className="w-10 h-10 rounded-full bg-sidebar-accent" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-24 bg-sidebar-accent" />
                <Skeleton className="h-3 w-16 bg-sidebar-accent" />
              </div>
            </div>
          ) : profile ? (
            <div className="flex items-center gap-3">
              <Avatar className="w-10 h-10 border border-sidebar-border">
                <AvatarFallback className="bg-sidebar-accent text-sidebar-foreground">
                  {profile.name.substring(0, 2).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-white truncate">{profile.name}</p>
                <p className="text-xs text-sidebar-foreground/60 truncate">{profile.licenseNumber || 'Facility'}</p>
              </div>
            </div>
          ) : null}
          <div className="mt-4 flex flex-col gap-1">
            <Link href="/settings" className="flex items-center gap-3 px-3 py-2 rounded-md text-sidebar-foreground/80 hover:bg-sidebar-accent/50 transition-colors">
              <Settings className="w-4 h-4" />
              <span className="text-sm">Account Settings</span>
            </Link>
            <button className="flex items-center gap-3 px-3 py-2 rounded-md text-sidebar-foreground/80 hover:bg-sidebar-accent/50 transition-colors w-full text-left">
              <LogOut className="w-4 h-4" />
              <span className="text-sm">Log out</span>
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 flex flex-col min-w-0 overflow-hidden bg-background">
        {/* Mobile header would go here */}
        <div className="flex-1 overflow-y-auto">
          {children}
        </div>
      </main>
    </div>
  );
}
