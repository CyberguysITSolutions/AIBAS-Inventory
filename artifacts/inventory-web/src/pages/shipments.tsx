import { MapPin, Truck } from "lucide-react";
import { useListShipments } from "@workspace/api-client-react";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { formatDate, formatDateTime } from "@/lib/format";

export default function Shipments() {
  const { data, isLoading } = useListShipments();

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <PageHeader title="Shipment Tracker" description="Track in-transit and delivered shipments." />

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 w-full" />)}
        </div>
      ) : data && data.length > 0 ? (
        <Card>
          <CardContent className="p-2">
            <Accordion type="multiple" className="w-full">
              {data.map((s) => (
                <AccordionItem key={s.id} value={s.id} className="border-border">
                  <AccordionTrigger className="hover:no-underline px-4">
                    <div className="flex items-center gap-4 flex-1 text-left">
                      <Truck className="w-5 h-5 text-muted-foreground shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="font-mono text-sm font-medium">{s.orderNumber}</p>
                        <p className="text-xs text-muted-foreground">{s.carrier} · {s.trackingNumber}</p>
                      </div>
                      <div className="text-right mr-2">
                        <StatusBadge status={s.status} />
                        <p className="text-xs text-muted-foreground mt-1">
                          {s.actualDelivery ? `Delivered ${formatDate(s.actualDelivery)}` : `Est. ${formatDate(s.estimatedDelivery)}`}
                        </p>
                      </div>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent className="px-4">
                    {(s.trackingEvents ?? []).length > 0 ? (
                      <ol className="relative border-l border-border ml-6 space-y-4 py-2">
                        {(s.trackingEvents ?? []).map((e, idx) => (
                          <li key={idx} className="ml-4">
                            <span className="absolute -left-1.5 mt-1 w-3 h-3 rounded-full bg-primary border-2 border-background" />
                            <p className="text-sm font-medium">{e.status}</p>
                            <p className="text-xs text-muted-foreground flex items-center gap-1">
                              <MapPin className="w-3 h-3" /> {e.location}
                            </p>
                            <p className="text-xs text-muted-foreground">{formatDateTime(e.timestamp)}</p>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="text-sm text-muted-foreground py-2 ml-6">No tracking events recorded.</p>
                    )}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-16 text-center">
            <Truck className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">No shipments yet.</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
