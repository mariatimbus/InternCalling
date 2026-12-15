import PublicLayout from "../(public)/layout";
import WorkspaceLayout from "../(workspace)/layout";
import { getCompanyViewer } from "@/lib/company-viewer";

export const dynamic = "force-dynamic";

/**
 * /companies is one address for everyone. This route group reuses the two existing frames rather than
 * copying them: a signed-in student with a completed profile gets the workspace AppShell (sidebar, drawer),
 * everyone else the public header and footer. The pages ask getCompanyViewer() too (cached per request),
 * so frame and content always agree.
 */
export default async function CompaniesLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return await getCompanyViewer() ? <WorkspaceLayout>{children}</WorkspaceLayout> : <PublicLayout>{children}</PublicLayout>;
}
