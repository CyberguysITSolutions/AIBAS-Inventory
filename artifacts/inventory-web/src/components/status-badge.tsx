import { Badge } from "@/components/ui/badge";
import { titleCase } from "@/lib/format";

const TONE: Record<string, string> = {
  draft: "bg-muted text-muted-foreground",
  open: "bg-muted text-muted-foreground",
  requested: "bg-sky-100 text-sky-800",
  pending_approval: "bg-amber-100 text-amber-800",
  submitted: "bg-amber-100 text-amber-800",
  approved: "bg-indigo-100 text-indigo-800",
  sent: "bg-sky-100 text-sky-800",
  in_transit: "bg-sky-100 text-sky-800",
  partially_received: "bg-amber-100 text-amber-800",
  received: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-rose-100 text-rose-800",
};

export function StatusBadge({ status }: { status: string }) {
  return <Badge variant="outline" className={`border-0 ${TONE[status] ?? ""}`}>{titleCase(status)}</Badge>;
}

/** Invalidate every cached query whose key starts with one of these paths. */
export function keyStarts(...prefixes: string[]) {
  return { predicate: (q: { queryKey: readonly unknown[] }) => prefixes.some((p) => String(q.queryKey[0]).startsWith(p)) };
}
