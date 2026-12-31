import { useState } from "react";
import { ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { post, queryClient } from "@/lib/api";
import type { Me } from "@/lib/types";

const ERRORS: Record<string, string> = {
  expired: "The sign-in took too long or was opened in another tab. Please try again.",
  signin_failed: "We couldn't confirm your sign-in with AIBAS. Please try again.",
  not_set_up: "AIBAS Inventory isn't switched on for your company yet. Ask your administrator to enable it in ACP.",
  account_disabled: "Your access to AIBAS Inventory has been turned off. Ask your company's owner.",
  invalid: "That sign-in link isn't valid. Please try again.",
};

export default function Login({ me }: { me: Me }) {
  const params = new URLSearchParams(window.location.search);
  const error = params.get("error");
  const next = params.get("next") || "/";
  const [email, setEmail] = useState("owner@demo.test");
  const [tenantId, setTenantId] = useState("");

  async function devLogin() {
    await post("/auth/dev-login", { email, tenantId: tenantId || undefined, platformAdmin: !tenantId });
    await queryClient.invalidateQueries();
    window.location.href = tenantId ? "/" : "/choose-company";
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto w-12 h-12 rounded-lg bg-primary text-primary-foreground flex items-center justify-center mb-2">
            <ClipboardList className="w-6 h-6" />
          </div>
          <CardTitle className="text-2xl">AIBAS Inventory</CardTitle>
          <CardDescription>Stock control across every property, by CyberGuys IT Solutions</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
              {ERRORS[error] ?? error}
            </div>
          )}
          {me.signInConfigured ? (
            <Button asChild className="w-full" size="lg">
              <a href={`/api/auth/login?next=${encodeURIComponent(next)}`}>Sign in with AIBAS</a>
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground text-center">Sign-in with AIBAS isn't configured on this server yet.</p>
          )}
          {me.devLogin && (
            <div className="border-t pt-4 space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Development sign-in (not available in production)</p>
              <Label htmlFor="dev-email">Email</Label>
              <Input id="dev-email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <Label htmlFor="dev-tenant">Company tenant ID (blank = platform admin)</Label>
              <Input id="dev-tenant" value={tenantId} onChange={(e) => setTenantId(e.target.value)} />
              <Button variant="secondary" className="w-full" onClick={devLogin}>Sign in for testing</Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
