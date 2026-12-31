import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, Search } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { post, queryClient } from "@/lib/api";
import type { Me } from "@/lib/types";

interface Company { id: string; name: string; slug: string; status: string }

export default function ChooseCompany({ me }: { me: Me }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const { data, isLoading, error } = useQuery<Company[]>({ queryKey: ["/auth/companies"], enabled: Boolean(me.user?.platformAdmin) });

  async function choose(id: string) {
    setBusy(id);
    try {
      await post("/auth/switch", { tenantId: id });
      queryClient.clear();
      window.location.href = "/";
    } finally {
      setBusy(null);
    }
  }

  if (!me.user?.platformAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <Card className="max-w-md">
          <CardHeader>
            <CardTitle>No company access</CardTitle>
            <CardDescription>
              Your AIBAS account isn't linked to a company in AIBAS Inventory yet. Ask your company's owner or CyberGuys support.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const list = (data ?? []).filter((c) => c.name.toLowerCase().includes(q.toLowerCase()) || c.slug.includes(q.toLowerCase()));
  return (
    <div className="min-h-screen bg-muted/40 flex items-start justify-center p-4 pt-16">
      <Card className="w-full max-w-xl">
        <CardHeader>
          <CardTitle>Choose a company</CardTitle>
          <CardDescription>Signed in as {me.user.email} (CyberGuys platform admin). Every switch is recorded in that company's audit log.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search companies" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {isLoading && <Skeleton className="h-24" />}
          {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
          {!isLoading && list.length === 0 && (
            <p className="text-sm text-muted-foreground">No companies yet. Switch on AIBAS Inventory for a company in ACP to set it up here.</p>
          )}
          <div className="divide-y rounded-md border">
            {list.map((c) => (
              <div key={c.id} className="flex items-center gap-3 p-3">
                <Building2 className="w-4 h-4 text-muted-foreground" />
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{c.name}</div>
                  <div className="text-xs text-muted-foreground truncate">{c.slug}</div>
                </div>
                <Button size="sm" onClick={() => choose(c.id)} disabled={busy !== null}>
                  {busy === c.id ? "Opening…" : "Open"}
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
