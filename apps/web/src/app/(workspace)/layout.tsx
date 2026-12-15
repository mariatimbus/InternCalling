import { redirect } from "next/navigation";
import { getAccountState } from "@/lib/auth/account";
import { AppShell } from "@/components/layout/app-shell";
import { AuthBoundary } from "@/components/auth/auth-boundary";
import { AccountProblem } from "@/components/auth/account-problem";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { railItem, railLabel, type NavigationItem } from "@/components/navigation/sidebar";
import { AccountAvatar } from "@/components/navigation/account-avatar";
import { displayName, profileName } from "@/lib/account-name";

const navigation: NavigationItem[] = [
  { href: "/jobs", label: "Jobs", icon: "jobs" },
  { href: "/early-careers", label: "Early careers", icon: "award" },
  { href: "/companies", label: "Companies", icon: "building" },
  { href: "/profile", label: "Profile", icon: "profile" },
  { href: "/resumes", label: "Resumes", icon: "resume" },
  { href: "/applications", label: "Applications", icon: "applications" },
  { href: "/settings", label: "Settings", icon: "settings" },
];
const reviewItem: NavigationItem = { href: "/review", label: "Review", icon: "check" };
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };
export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const account = await getAccountState();
  if (account.kind === "guest" || account.kind === "not-configured") redirect("/sign-in");
  if (account.kind !== "ready") return <AccountProblem message={account.kind === "profile-error" ? account.message : undefined} />;
  // Each data page enforces completion where required. Profile stays editable after nullable details are cleared.
  const { email, emailAddress, avatarUrl } = account.user;
  // The saved profile name names the account; the email stands in until one is saved.
  const fullName = profileName(account.profile), shown = displayName(fullName, emailAddress);
  // Collapsed rail: the avatar (profile picture, else the name's or email's initial, else the profile icon) with an "Account" tooltip, and an icon-only Sign out.
  const accountRail = <>
    <p className={`${railItem} text-muted`}>
      <AccountAvatar email={emailAddress} name={fullName} imageUrl={avatarUrl} />
      <span className={railLabel}>Account{shown && <span className="font-normal">: {shown}</span>}</span>
    </p>
    <SignOutButton compact={{ className: `${railItem} w-full text-muted hover:bg-elevated hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50`, labelClassName: railLabel }} />
  </>;
  return <AuthBoundary config={account.config} userId={account.user.id}><AppShell navigation={account.user.reviewer ? [...navigation, reviewItem] : navigation} account={<div>{fullName && <p className="truncate text-sm font-medium text-foreground" title={fullName}>{fullName}</p>}<p className="truncate text-xs text-muted" title={email}>{email}</p><SignOutButton /></div>} accountRail={accountRail}>{children}</AppShell></AuthBoundary>;
}
