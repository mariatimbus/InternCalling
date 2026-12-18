import { PageSkeleton } from "@/components/ui/loading-skeleton";

/** Early careers: title, search, then job cards (no list tabs). */
export default function EarlyCareersLoading() {
  return <PageSkeleton className="mx-auto max-w-7xl px-5 py-7 sm:px-8" search count={4} />;
}
