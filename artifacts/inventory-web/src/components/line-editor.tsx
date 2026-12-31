import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ItemPicker, useItems } from "@/components/pickers";

export interface Line {
  itemId: string;
  qty: string;
  lotCode?: string;
  expiresOn?: string;
  unitCost?: string;
}

/** Rows of item + quantity, with lot/expiry fields for items that track expiry when `withLots` is on. */
export function LineEditor({
  lines, onChange, withLots = false, withCost = false, signed = false,
}: { lines: Line[]; onChange: (l: Line[]) => void; withLots?: boolean; withCost?: boolean; signed?: boolean }) {
  const { data: items = [] } = useItems();
  const set = (idx: number, patch: Partial<Line>) => onChange(lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  return (
    <div className="space-y-2">
      {lines.map((line, idx) => {
        const item = items.find((i) => i.id === line.itemId);
        return (
          <div key={idx} className="rounded-md border p-2 space-y-2">
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <div className="w-full sm:flex-1 min-w-0"><ItemPicker value={line.itemId} onChange={(id) => set(idx, { itemId: id })} /></div>
              <Input
                className="flex-1 sm:flex-none sm:w-28" type="number" inputMode="decimal" step="any" min={signed ? undefined : "0"}
                placeholder={item ? item.baseUnit : "Qty"} value={line.qty} onChange={(e) => set(idx, { qty: e.target.value })}
                aria-label="Quantity"
              />
              <Button type="button" variant="ghost" size="icon" onClick={() => onChange(lines.filter((_, i) => i !== idx))} aria-label="Remove line">
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
            {item && item.packs.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {item.packs.map((p) => (
                  <Button key={p.id} type="button" size="sm" variant="secondary" className="h-7 text-xs"
                    onClick={() => set(idx, { qty: String((Number(line.qty) || 0) + p.qtyInBaseUnits) })}>
                    + {p.name}
                  </Button>
                ))}
              </div>
            )}
            {(withLots && item?.trackExpiry) || withCost ? (
              <div className="flex flex-wrap gap-2">
                {withLots && item?.trackExpiry && (
                  <>
                    <Input className="w-36" placeholder="Lot code" value={line.lotCode ?? ""} onChange={(e) => set(idx, { lotCode: e.target.value })} />
                    <Input className="w-40" type="date" aria-label="Expiry date" value={line.expiresOn ?? ""} onChange={(e) => set(idx, { expiresOn: e.target.value })} />
                  </>
                )}
                {withCost && (
                  <Input className="w-36" type="number" min="0" step="any" placeholder={`Cost per ${item?.baseUnit ?? "unit"}`} value={line.unitCost ?? ""} onChange={(e) => set(idx, { unitCost: e.target.value })} />
                )}
              </div>
            ) : null}
          </div>
        );
      })}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...lines, { itemId: "", qty: "" }])}>
        <Plus className="w-4 h-4 mr-1" /> Add line
      </Button>
    </div>
  );
}

export function cleanLines(lines: Line[]) {
  return lines.filter((l) => l.itemId && l.qty !== "" && Number(l.qty) !== 0);
}
