import { PageSkeleton } from "@/components/ui/loading-skeleton";

/** Resumes: title, then the resume cards. */
export default function ResumesLoading() {
  return <PageSkeleton className="mx-auto max-w-7xl px-5 py-7 sm:px-8" count={2} />;
}
