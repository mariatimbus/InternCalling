import { PageSkeleton } from "@/components/ui/loading-skeleton";

/** Applications: title, status filters, then one row per tracked role. */
export default function ApplicationsLoading() {
  return <PageSkeleton className="mx-auto max-w-4xl px-5 py-7 sm:px-8" tabs={7} count={4} />;
}
