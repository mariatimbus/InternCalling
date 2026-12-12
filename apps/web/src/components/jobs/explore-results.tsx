"use client";

import type { Opportunity, OpportunityPage } from "@/lib/api/types";
import { Reveal } from "@/components/landing/reveal";
import { PublicOpportunityCard } from "./public-opportunity-card";
import { InfiniteScrollTrigger, useInfiniteList } from "./infinite-scroll";

const opportunityId = (item: Opportunity) => item.id;

export function ExploreResults({ initial, loadMore }: {
  initial: OpportunityPage;
  loadMore: (page: number) => Promise<OpportunityPage>;
}) {
  const feed = useInfiniteList(initial.items, { page: initial.page, pageSize: initial.page_size, total: initial.total }, loadMore, opportunityId);
  return <>
    {/* Compact cards, three, two or one to a row; the whole card links to its page. */}
    <Reveal className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {feed.items.map((job) => <PublicOpportunityCard key={job.id} opportunity={job} headingLevel="h3" compact />)}
    </Reveal>
    <InfiniteScrollTrigger {...feed} />
  </>;
}
