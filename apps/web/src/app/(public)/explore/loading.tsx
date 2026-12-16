import { PageSkeleton } from "@/components/ui/loading-skeleton";

/** Explore: title, search, then opportunity rows. */
export default function ExploreLoading() {
  return <PageSkeleton className="pt-7 pb-6 sm:pt-10" search count={4} />;
}
