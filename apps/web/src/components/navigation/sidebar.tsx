import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand/brand-logo";
import { Icon, type IconName } from "@/components/ui/icon";

export type NavigationItem = { href: string; label: string; icon: IconName };
export type SidebarProps = {
  items: readonly NavigationItem[]; activePath: string; onNavigate?: () => void; account?: ReactNode;
  /** Desktop rail only: shows the collapse toggle. The mobile drawer leaves these out. */
  collapsed?: boolean; onToggleCollapsed?: () => void; controlsId?: string;
  /** The account in the collapsed rail (icons with tooltips, see railItem/railLabel); the expanded sidebar shows `account`. */
  accountRail?: ReactNode;
};

/**
 * In the collapsed rail, labels stay in the link (its accessible name) but move into a tooltip that
 * appears on hover and keyboard focus. These classes only apply inside the collapsed desktop rail.
 */
export const railLabel = "sidebar-collapsed:pointer-events-none sidebar-collapsed:absolute sidebar-collapsed:top-1/2 sidebar-collapsed:left-full sidebar-collapsed:z-40 sidebar-collapsed:ml-3 sidebar-collapsed:-translate-y-1/2 sidebar-collapsed:whitespace-nowrap sidebar-collapsed:rounded-control sidebar-collapsed:bg-foreground sidebar-collapsed:px-2.5 sidebar-collapsed:py-1.5 sidebar-collapsed:text-xs sidebar-collapsed:font-medium sidebar-collapsed:text-surface sidebar-collapsed:opacity-0 sidebar-collapsed:group-hover:opacity-100 sidebar-collapsed:group-focus-visible:opacity-100";
export const railItem = "group relative flex min-h-11 items-center gap-3 rounded-control px-3 py-2.5 text-sm font-medium sidebar-collapsed:justify-center sidebar-collapsed:px-0";

/** Persistent semantic navigation. The route layout supplies real destinations. */
export function Sidebar({ items, activePath, onNavigate, account, collapsed = false, onToggleCollapsed, controlsId, accountRail }: SidebarProps) {
  const toggleLabel = collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <div className="flex h-full flex-col">
      {/* Expanded: logo, then the toggle at the right of the same row. Collapsed: the logo mark with the toggle centred below it. */}
      <div className="mb-10 flex items-center justify-between gap-2 sidebar-collapsed:flex-col sidebar-collapsed:gap-3">
        {/* Inside the workspace the logo leads to Jobs; the landing page is the About row below. */}
        <Link href="/jobs" onClick={onNavigate} aria-label="InternCalling, go to Jobs" className="min-w-0 rounded-control [&>span>span]:truncate sidebar-collapsed:[&>span>span]:sr-only">
          <BrandLogo />
        </Link>
        {onToggleCollapsed && <button type="button" onClick={onToggleCollapsed} aria-label={toggleLabel} aria-expanded={!collapsed} aria-controls={controlsId}
          className="group relative -me-2 inline-flex size-10 shrink-0 items-center justify-center rounded-control text-muted hover:bg-elevated hover:text-foreground sidebar-collapsed:me-0">
          <Icon name="panel-left" className="opacity-75" />
          <span aria-hidden="true" className={`hidden sidebar-collapsed:block ${railLabel}`}>{toggleLabel}</span>
        </button>}
      </div>
      <nav aria-label="Workspace navigation" className="space-y-1">
        {items.map((item) => {
          const active = activePath === item.href || activePath.startsWith(`${item.href}/`);
          return (
            <Link key={item.href} href={item.href} onClick={onNavigate} aria-current={active ? "page" : undefined}
              className={`${railItem} ${active ? "bg-primary/10 font-semibold text-accent" : "text-muted hover:bg-elevated hover:text-foreground"}`}>
              <Icon name={item.icon} className={active ? "text-accent" : "opacity-75"} />
              <span className={railLabel}>{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto">
        {/* About: a menu row like the others, set apart by a thin line above the account section. It leaves the
            workspace for the landing page (the ↗ says so). In the collapsed rail the small logo is its icon, with a tooltip. */}
        <div className="mb-4 border-t border-line pt-4">
          <Link href="/" onClick={onNavigate} className={`${railItem} text-muted hover:bg-elevated hover:text-foreground`}>
            <Image src="/interncalling-logo.jpeg" alt="" width={20} height={20} sizes="20px" className="size-5 shrink-0 rounded-full object-cover" />
            <span className={railLabel}>About InternCalling</span>
            <span aria-hidden="true" className="ms-auto text-xs opacity-60 sidebar-collapsed:hidden">↗</span>
          </Link>
        </div>
        <div className="border-t border-line pt-5 sidebar-collapsed:hidden">
          {account ?? <Link href="/sign-in" className="text-sm text-accent">Sign in</Link>}
        </div>
        {/* Only in the collapsed rail: the account and Sign out as icons. */}
        {accountRail && <div className="hidden space-y-1 border-t border-line pt-4 sidebar-collapsed:block">{accountRail}</div>}
      </div>
    </div>
  );
}
