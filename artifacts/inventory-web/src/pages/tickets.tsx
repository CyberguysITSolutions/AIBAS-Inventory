import { useState } from "react";
import { LifeBuoy, Bot, ExternalLink, Plus } from "lucide-react";
import {
  useListTickets,
  useCreateTicket,
  getListTicketsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { formatDate } from "@/lib/format";

type Priority = "low" | "normal" | "high" | "urgent";

export default function Tickets() {
  const { data, isLoading } = useListTickets();
  const qc = useQueryClient();
  const { toast } = useToast();
  const createTicket = useCreateTicket();

  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState("");
  const [priority, setPriority] = useState<Priority>("normal");
  const [description, setDescription] = useState("");

  function resetForm() {
    setSubject("");
    setCategory("");
    setPriority("normal");
    setDescription("");
  }

  function submitTicket() {
    createTicket.mutate(
      {
        data: {
          subject: subject.trim(),
          description: description.trim() || undefined,
          category: category.trim() || undefined,
          priority,
        },
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListTicketsQueryKey() });
          toast({ title: "Ticket submitted", description: "Our team will follow up shortly." });
          resetForm();
          setOpen(false);
        },
        onError: (e) =>
          toast({
            title: "Could not submit ticket",
            description: (e as Error).message,
            variant: "destructive",
          }),
      },
    );
  }

  function openTicket(url: string | null | undefined) {
    if (!url) return;
    let safe: URL;
    try {
      safe = new URL(url);
    } catch {
      return;
    }
    if (safe.protocol !== "https:") return;
    window.open(safe.href, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <PageHeader
        title="Support Tickets"
        description="Submit a new request or select an existing ticket to open it in your ticketing system."
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus className="w-4 h-4 mr-1" />
            New Ticket
          </Button>
        }
      />

      {isLoading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full" />)}
        </div>
      ) : data && data.length > 0 ? (
        <div className="space-y-3">
          {data.map((t) => {
            const hasLink = Boolean(t.externalUrl);
            return (
              <Card
                key={t.id}
                role={hasLink ? "button" : undefined}
                tabIndex={hasLink ? 0 : undefined}
                onClick={() => openTicket(t.externalUrl)}
                onKeyDown={(e) => {
                  if (hasLink && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    openTicket(t.externalUrl);
                  }
                }}
                className={
                  hasLink
                    ? "transition-colors hover:border-primary/40 hover:bg-accent/40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    : undefined
                }
              >
                <CardContent className="pt-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-muted-foreground">{t.ticketNumber}</span>
                        {t.aibasHandled ? (
                          <span className="inline-flex items-center gap-1 text-xs text-chart-1">
                            <Bot className="w-3 h-3" /> AI-assisted
                          </span>
                        ) : null}
                      </div>
                      <h3 className="font-medium mt-1 flex items-center gap-1.5">
                        {t.subject}
                        {hasLink ? <ExternalLink className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> : null}
                      </h3>
                      {t.description ? (
                        <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{t.description}</p>
                      ) : null}
                      {t.resolution ? (
                        <p className="text-sm mt-2 rounded-md bg-chart-2/10 text-chart-2 px-3 py-2">
                          Resolution: {t.resolution}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <StatusBadge status={t.status} />
                      <StatusBadge status={t.priority} />
                      <span className="text-xs text-muted-foreground">{formatDate(t.createdAt)}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <CardContent className="py-16 text-center">
            <LifeBuoy className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">
              No tickets yet. Submit a request and it will appear here.
            </p>
            <Button className="mt-4" onClick={() => setOpen(true)}>
              <Plus className="w-4 h-4 mr-1" />
              New Ticket
            </Button>
          </CardContent>
        </Card>
      )}

      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) resetForm();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Support Ticket</DialogTitle>
            <DialogDescription>
              Describe your issue and our team will follow up.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="ticket-subject">Subject</Label>
              <Input
                id="ticket-subject"
                placeholder="Brief summary of the issue"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ticket-category">Category</Label>
                <Input
                  id="ticket-category"
                  placeholder="e.g. Billing, Delivery"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ticket-priority">Priority</Label>
                <Select value={priority} onValueChange={(v) => setPriority(v as Priority)}>
                  <SelectTrigger id="ticket-priority">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">Low</SelectItem>
                    <SelectItem value="normal">Normal</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="urgent">Urgent</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ticket-description">Description</Label>
              <Textarea
                id="ticket-description"
                placeholder="Provide any details that will help us resolve this..."
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!subject.trim() || createTicket.isPending}
              onClick={submitTicket}
            >
              {createTicket.isPending ? "Submitting..." : "Submit Ticket"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
