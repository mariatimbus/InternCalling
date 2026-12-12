"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

export type InfinitePage<T> = { items: T[]; page: number; page_size: number; total: number };
export type Pagination = { page: number; pageSize: number; total: number };

/** The parent keys each feed by its filters; unmounting retires in-flight results. */
export function useInfiniteList<T>(initialItems: T[], pagination: Pagination | undefined,
  loadPage: ((page: number) => Promise<InfinitePage<T>>) | undefined, getId: (item: T) => string) {
  const initialHasMore = !!pagination && pagination.page * pagination.pageSize < pagination.total;
  const [additional, setAdditional] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const request = useRef({ page: pagination?.page ?? 1, pending: false, active: true, hasMore: initialHasMore });
  const seen = new Set<string>();
  const items = [...initialItems, ...additional].filter((item) => {
    const id = getId(item);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  useEffect(() => {
    const state = request.current;
    state.active = true;
    return () => { state.active = false; };
  }, []);

  const loadNext = useCallback(async () => {
    const state = request.current;
    if (!loadPage || !state.active || state.pending || !state.hasMore) return;
    state.pending = true;
    setLoading(true);
    setError(false);
    const next = state.page + 1;
    try {
      const result = await loadPage(next);
      if (!state.active) return;
      if (!Array.isArray(result.items) || result.page !== next || !Number.isInteger(result.page_size)
        || result.page_size < 1 || !Number.isInteger(result.total) || result.total < 0) throw new Error("Invalid page");
      const known = new Set(items.map(getId));
      const fresh = result.items.filter((item) => {
        const id = getId(item);
        if (known.has(id)) return false;
        known.add(id);
        return true;
      });
      state.page = next;
      state.hasMore = result.items.length > 0 && next * result.page_size < result.total && next < 10000;
      setAdditional((current) => [...current, ...fresh]);
      setHasMore(state.hasMore);
    } catch {
      if (state.active) setError(true);
    } finally {
      state.pending = false;
      if (state.active) setLoading(false);
    }
  }, [loadPage, getId, items]);

  return { items, loading, error, hasMore, loadNext };
}

const noSubscription = () => () => {};
/** Whether this browser can load the next page on scroll; the server assumes it can. */
const canObserve = () => typeof IntersectionObserver !== "undefined";

/** A small arc that turns while the next page loads; it stays still when the visitor prefers reduced motion. */
function Spinner() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 text-primary motion-safe:animate-spin" fill="none">
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>;
}

/**
 * Loads the next page on its own as the visitor scrolls near the end of the list: no button
 * while it works, only a status line. A "Try again" button appears after an error, and a
 * "Load more opportunities" button stays as the fallback where IntersectionObserver is missing.
 */
export function InfiniteScrollTrigger({ loading, error, hasMore, loadNext }: {
  loading: boolean; error: boolean; hasMore: boolean; loadNext: () => Promise<void>;
}) {
  const target = useRef<HTMLDivElement>(null);
  const observable = useSyncExternalStore(noSubscription, canObserve, () => true);
  useEffect(() => {
    const element = target.current;
    if (!element || loading || error || !hasMore || !observable) return;
    const main = element.closest("main");
    const root = main && /auto|scroll/.test(getComputedStyle(main).overflowY) ? main : null;
    let active = true;
    const observer = new IntersectionObserver((entries) => {
      if (active && entries.some((entry) => entry.isIntersecting)) void loadNext();
    }, { root, rootMargin: "300px 0px" });
    observer.observe(element);
    return () => { active = false; observer.disconnect(); };
  }, [loading, error, hasMore, observable, loadNext]);

  if (!hasMore) return null;
  return <div ref={target} aria-busy={loading} className="flex min-h-16 flex-col items-center justify-center gap-3 py-6 text-center">
    {error
      ? <p role="alert" className="text-sm text-muted">More opportunities could not be loaded. Your current results are still here.</p>
      : <p role="status" className="inline-flex items-center gap-2 text-sm text-muted">
        {loading ? <><Spinner />Loading more opportunities…</> : null}
      </p>}
    {error
      ? <Button variant="secondary" onClick={() => void loadNext()}>Try again</Button>
      : !observable && !loading ? <Button variant="secondary" onClick={() => void loadNext()}>Load more opportunities</Button> : null}
  </div>;
}
