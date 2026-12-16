"use client";
import Form from "next/form";
import { useId } from "react";
import { exploreSorts, type ExploreFilters } from "@/lib/explore-filters";

/**
 * "Sort by" on Explore: a GET form to /explore carrying the current filters, so the order is a URL parameter
 * like every filter. With JavaScript a choice submits at once (client navigation through next/form, keeping the
 * scroll position); without it, the "Sort" button submits. Any order change starts again from the first page.
 */
export function ExploreSort({ filters }: { filters: ExploreFilters }) {
  const id = useId();
  return <Form action="/explore" scroll={false} className="ms-auto flex items-center gap-2 text-sm">
    {filters.search.trim() && <input type="hidden" name="q" value={filters.search} />}
    {filters.type && <input type="hidden" name="type" value={filters.type} />}
    {filters.country && <input type="hidden" name="country" value={filters.country} />}
    {filters.remote && <input type="hidden" name="remote" value="1" />}
    <label htmlFor={id} className="text-muted">Sort by</label>
    <select key={filters.sort} id={id} name="sort" defaultValue={filters.sort}
      onChange={(event) => event.currentTarget.form?.requestSubmit()}
      className="min-h-10 rounded-control border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
      {exploreSorts.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
    </select>
    <noscript><button type="submit" className="inline-flex min-h-10 items-center rounded-control border border-border bg-surface px-3 text-sm font-medium text-foreground">Sort</button></noscript>
  </Form>;
}
