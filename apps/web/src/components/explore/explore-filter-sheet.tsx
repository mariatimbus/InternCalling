"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { Icon } from "@/components/ui/icon";
import { Select } from "@/components/ui/select";
import type { ExploreFilters } from "@/lib/explore-filters";

export type CountryOption = { code: string; name: string; total: number };

/**
 * Mobile filters: a "Filters" button with the number of active filters, opening a bottom sheet
 * (native dialog: focus trapped, Escape and Close shut it, focus returns to the button). The sheet
 * is a GET form, so "Show results" simply loads /explore with the chosen country and remote filter.
 */
export function ExploreFilterSheet({ filters, countries, activeCount }: {
  filters: ExploreFilters; countries: CountryOption[]; activeCount: number;
}) {
  const [open, setOpen] = useState(false);
  const sheetId = useId();
  return <>
    <Button type="button" variant="secondary" aria-haspopup="dialog" aria-expanded={open} aria-controls={sheetId}
      onClick={() => setOpen(true)} className="shrink-0 gap-2">
      <Icon name="sliders" className="size-4" />Filters
      {activeCount > 0 && <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-on-primary tabular-nums">
        {activeCount}<span className="sr-only"> active</span>
      </span>}
    </Button>
    <Drawer id={sheetId} open={open} onClose={() => setOpen(false)} title="Filters" size="sheet">
      <form action="/explore" className="flex flex-col gap-5">
        {filters.search && <input type="hidden" name="q" value={filters.search} />}
        {filters.type && <input type="hidden" name="type" value={filters.type} />}
        <Select label="Country" name="country" defaultValue={filters.country}>
          <option value="">All countries</option>
          {countries.map(({ code, name, total }) => <option key={code} value={code}>{name} ({total})</option>)}
        </Select>
        <label className="inline-flex min-h-11 items-center gap-3 text-sm text-foreground">
          <input type="checkbox" name="remote" value="1" defaultChecked={filters.remote} className="size-4 accent-primary" />Remote only
        </label>
        <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
          <Link href="/explore" prefetch={false} onClick={() => setOpen(false)}
            className="inline-flex min-h-11 items-center rounded-control text-sm font-medium text-accent underline underline-offset-4">Clear all</Link>
          <Button type="submit">Show results</Button>
        </div>
      </form>
    </Drawer>
  </>;
}
