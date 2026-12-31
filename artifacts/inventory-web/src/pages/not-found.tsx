import { Link } from "wouter";
import { EmptyState } from "@/components/ui-bits";

export default function NotFound() {
  return (
    <EmptyState title="Page not found">
      <Link href="/" className="text-primary">Back to the dashboard</Link>
    </EmptyState>
  );
}
