import { PageSkeleton } from "@/components/ui/loading-skeleton";

/** One posting: its own placeholder, so it does not inherit the Explore list. */
export default function PublicOpportunityLoading() {
  return <PageSkeleton className="py-4 sm:py-6" count={2} />;
}
