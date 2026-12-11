import { AccountLibrary } from "@/components/accounts";
import Link from "next/link";
import { ArrowRight, GitBranch } from "lucide-react";
import { chapters, repoPath } from "@/data/learning";
import { PageHeading, SiteHeader } from "@/components/course/shell";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Repository library · RepoReady" };

export default function DashboardPage() {
  return <>
    <SiteHeader />
    <main className="library-page">
      <PageHeading title="Repository library" description="Open a repository to explore its map and start learning.">
        <Button asChild variant="outline"><Link href="/#analysis">Analyze a repository <ArrowRight /></Link></Button>
      </PageHeading>
      <AccountLibrary />
      <article className="library-item">
        <div className="library-item-caption"><span><GitBranch size={16} /> Demo repository</span><span>{chapters.length} chapters</span></div>
        <div><h2>Trackline</h2><p>An issue tracker with signed-in workflows, a PostgreSQL database, and Redis-backed reads.</p>
        </div>
        <Button asChild><Link href={repoPath}>Open Trackline <ArrowRight /></Link></Button>
      </article>
    </main>
  </>;
}
