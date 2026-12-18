import { PageSkeleton } from "@/components/ui/loading-skeleton";

/** Companies: title, search, then the company grid. Same column as the signed-in page; the public frame only adds its gutter. */
export default function CompaniesLoading() {
  return <PageSkeleton className="mx-auto max-w-7xl px-5 py-7 sm:px-8" search grid count={8} />;
}
