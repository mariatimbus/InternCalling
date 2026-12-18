import { PageSkeleton } from "@/components/ui/loading-skeleton";

/** One company: its own placeholder, so it does not inherit the directory grid. */
export default function CompanyLoading() {
  return <PageSkeleton className="mx-auto max-w-7xl px-5 py-7 sm:px-8" count={3} />;
}
