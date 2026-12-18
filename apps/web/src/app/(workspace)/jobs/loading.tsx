import { PageSkeleton } from "@/components/ui/loading-skeleton";

/** Internships: title, search, list tabs, then job cards. */
export default function JobsLoading() {
  return <PageSkeleton className="mx-auto max-w-7xl px-5 py-7 sm:px-8" search tabs={3} count={4} />;
}
