export function formatMoney(value: number, currency = "PHP"): string {
  return new Intl.NumberFormat("en-PH", { style: "currency", currency, minimumFractionDigits: 2 }).format(value);
}

export function formatQty(value: number | null | undefined, unit?: string): string {
  if (value == null) return "—";
  const n = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 3 }).format(value);
  return unit ? `${n} ${unit}` : n;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-PH").format(value);
}

/** Date-only values (YYYY-MM-DD) are calendar dates: show them as-is, not shifted by time zone. */
function toDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return toDate(iso).toLocaleDateString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function titleCase(value: string): string {
  return value
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
