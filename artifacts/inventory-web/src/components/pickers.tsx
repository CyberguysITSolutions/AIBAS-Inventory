import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Item, Location, Property, Supplier } from "@/lib/types";

export function useLocations() {
  return useQuery<Location[]>({ queryKey: ["/locations"] });
}
export function useProperties() {
  return useQuery<Property[]>({ queryKey: ["/properties"] });
}
export function useItems() {
  return useQuery<Item[]>({ queryKey: ["/items"] });
}
export function useSuppliers() {
  return useQuery<Supplier[]>({ queryKey: ["/suppliers"] });
}

/** Storeroom picker grouped by property. */
export function LocationSelect({
  value, onChange, placeholder = "Choose a storeroom", allowAll = false, id,
}: { value: string; onChange: (v: string) => void; placeholder?: string; allowAll?: boolean; id?: string }) {
  const { data = [] } = useLocations();
  const groups = useMemo(() => {
    const map = new Map<string, Location[]>();
    for (const l of data.filter((x) => x.active)) map.set(l.propertyName, [...(map.get(l.propertyName) ?? []), l]);
    return [...map.entries()];
  }, [data]);
  return (
    <Select value={value || (allowAll ? "all" : undefined)} onValueChange={(v) => onChange(v === "all" ? "" : v)}>
      <SelectTrigger id={id}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allowAll && <SelectItem value="all">All storerooms</SelectItem>}
        {groups.map(([property, locs]) => (
          <SelectGroup key={property}>
            <SelectLabel>{property}</SelectLabel>
            {locs.map((l) => (
              <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Searchable item picker (name, SKU or barcode). */
export function ItemPicker({ value, onChange, items }: { value: string; onChange: (id: string) => void; items?: Item[] }) {
  const { data = [] } = useItems();
  const list = items ?? data;
  const [open, setOpen] = useState(false);
  const selected = list.find((i) => i.id === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" className="w-full justify-between font-normal">
          <span className="truncate">{selected ? `${selected.name} (${selected.sku})` : "Choose an item"}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="p-0 w-[--radix-popover-trigger-width] min-w-72" align="start">
        <Command filter={(v, search) => (v.toLowerCase().includes(search.toLowerCase()) ? 1 : 0)}>
          <CommandInput placeholder="Search name, SKU or barcode" />
          <CommandList>
            <CommandEmpty>No items found.</CommandEmpty>
            <CommandGroup>
              {list.map((i) => (
                <CommandItem
                  key={i.id}
                  value={`${i.name} ${i.sku} ${i.barcode ?? ""}`}
                  onSelect={() => {
                    onChange(i.id);
                    setOpen(false);
                  }}
                >
                  <Check className={`mr-2 h-4 w-4 ${i.id === value ? "opacity-100" : "opacity-0"}`} />
                  <span className="truncate">{i.name}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{i.sku}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
