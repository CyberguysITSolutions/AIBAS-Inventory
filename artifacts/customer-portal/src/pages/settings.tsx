import { useEffect, useState } from "react";
import {
  useGetCustomerProfile,
  useUpdateCustomerSettings,
  getGetCustomerProfileQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

export default function Settings() {
  const { data: profile, isLoading } = useGetCustomerProfile();
  const qc = useQueryClient();
  const { toast } = useToast();
  const update = useUpdateCustomerSettings();

  const [autoReorder, setAutoReorder] = useState(false);
  const [threshold, setThreshold] = useState(0);

  useEffect(() => {
    if (profile) {
      setAutoReorder(profile.autoReorder);
      setThreshold(profile.reorderThreshold ?? 0);
    }
  }, [profile]);

  function save() {
    update.mutate(
      { data: { autoReorder, reorderThreshold: threshold } },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getGetCustomerProfileQueryKey() });
          toast({ title: "Settings saved" });
        },
        onError: (e) =>
          toast({ title: "Save failed", description: (e as Error).message, variant: "destructive" }),
      },
    );
  }

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <PageHeader title="Account Settings" description="Manage your facility profile and auto-reorder defaults." />

      <div className="grid grid-cols-1 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Auto-Reorder Defaults</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex items-center justify-between rounded-md border border-border p-4">
              <div>
                <Label htmlFor="auto" className="cursor-pointer">Enable account-wide auto-reorder</Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Automatically generate orders for items that fall below their threshold.
                </p>
              </div>
              <Switch id="auto" checked={autoReorder} onCheckedChange={setAutoReorder} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="threshold">Default reorder threshold</Label>
              <Input
                id="threshold"
                type="number"
                min={0}
                className="max-w-xs"
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
              />
              <p className="text-xs text-muted-foreground">
                Applied as the default low-stock level for new products.
              </p>
            </div>
            <Button onClick={save} disabled={update.isPending || isLoading}>
              {update.isPending ? "Saving..." : "Save settings"}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Facility Profile</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading || !profile ? (
              <Skeleton className="h-40 w-full" />
            ) : (
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 text-sm">
                <Field label="Facility name" value={profile.name} />
                <Field label="License number" value={profile.licenseNumber} mono />
                <Field
                  label="Address"
                  value={[profile.addressLine1, profile.addressLine2, `${profile.city}, ${profile.province} ${profile.postalCode}`, profile.country]
                    .filter(Boolean)
                    .join(", ")}
                />
                <Field label="District" value={profile.district} />
                <Field label="Phone" value={profile.phone} />
                <Field label="Email" value={profile.email} />
              </dl>
            )}
          </CardContent>
        </Card>

        {profile?.contacts && profile.contacts.length > 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Facility Contacts</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border">
                {profile.contacts.map((c) => (
                  <li key={c.id} className="py-3 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium">
                        {c.name}
                        {c.isPrimary ? (
                          <span className="ml-2 text-xs text-primary font-normal">(Primary)</span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">{c.title}</p>
                    </div>
                    <div className="text-right text-xs text-muted-foreground">
                      <p>{c.email}</p>
                      <p>{c.phone}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function Field({ label, value, mono }: { label: string; value?: string | null; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className={`mt-0.5 text-foreground ${mono ? "font-mono" : ""}`}>{value || "—"}</dd>
    </div>
  );
}
