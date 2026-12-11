"use client";

import { SignIn } from "../accounts";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ArrowLeft, BookOpen, CheckCircle2, ChevronRight, Compass, GitBranch, GraduationCap, LayoutGrid, Network, NotebookPen, Route } from "lucide-react";
import { chapters, repoPath } from "@/data/learning";
import type { ExplanationDepth } from "@/data/learning-model";
import { Brand } from "../brand";
import { ThemeToggle } from "../theme";
import { useStudy } from "../progress";

const nav = [
  ["Overview", "", LayoutGrid],
  ["Roadmap", "/roadmap", Compass],
  ["Architecture", "/architecture", Network],
  ["Learn", "/learn", BookOpen],
  ["Visual playground", "/flows", Route],
  ["Notes", "/notes", NotebookPen],
  ["Interview", "/interview", GraduationCap],
  ["Progress", "/progress", CheckCircle2],
] as const;

export function StudyHydration() {
  useEffect(() => { void useStudy.persist.rehydrate(); }, []);
  return null;
}

export function SiteHeader({ learning = false, snapshotId }: { learning?: boolean; snapshotId?: string }) {
  return <header className="site-header course-header"><div className="site-header-inner">
    <Brand />
    {learning ? <div className="header-context"><Link href="/dashboard">Repositories</Link><ChevronRight size={13} /><Link href={repoPath}>Trackline</Link></div> :
      <nav aria-label="Main navigation"><Link href="/dashboard">Repository library</Link><Link href={snapshotId ? "/learn/?id=" + snapshotId : repoPath + "/roadmap"}>Learning roadmap</Link></nav>}
    <div className="site-actions">{learning ? <DepthControl /> : <SignIn />}<ThemeToggle /></div>
  </div></header>;
}

export function DepthControl() {
  const depth = useStudy((state) => state.depth);
  const setDepth = useStudy((state) => state.setDepth);
  return <label className="depth-control"><span>Explanation</span><select aria-label="Explanation depth" value={depth} onChange={(event) => setDepth(event.target.value as ExplanationDepth)}>
    <option>Beginner</option><option>Technical</option>
  </select></label>;
}

export function RepoShell({ children }: { children: ReactNode }) {
  const pathname = usePathname().replace(/\/$/, "");
  const router = useRouter();
  const currentSection = nav.find(([, suffix]) => suffix && (pathname === repoPath + suffix || pathname.startsWith(repoPath + suffix + "/")))?.[1] ?? "";
  const lessons = useStudy((state) => state.lessons);
  const done = chapters.filter((chapter) => lessons[chapter.id]?.status === "Complete").length;
  return <div className="course-shell">
    <a className="course-skip" href="#course-main">Skip to content</a>
    <SiteHeader learning />
    <div className="course-layout">
      <aside className="course-rail">
        <Link className="rail-back" href="/dashboard"><ArrowLeft size={14} /> Repository library</Link>
        <div className="rail-project"><span className="rail-logo"><GitBranch size={20} /></span><div><strong>Trackline</strong><small>Demo repository</small></div></div>
        <label className="mobile-course-nav"><span>Trackline</span><select value={currentSection} onChange={(event) => router.push(repoPath + event.target.value)} aria-label="Repository page">
          {nav.map(([label, suffix]) => <option key={label} value={suffix}>{label}</option>)}
        </select></label>
        <nav aria-label="Repository navigation">
          {nav.map(([label, suffix, Icon]) => {
            const href = repoPath + suffix;
            const active = suffix ? pathname === href || pathname.startsWith(href + "/") : pathname === href;
            return <Link key={label} href={href} aria-current={active ? "page" : undefined}><Icon size={17} /><span>{label}</span></Link>;
          })}
        </nav>
        <Link className="rail-progress" href={repoPath + "/progress"}>
          <span>Learning progress <strong>{done}/{chapters.length}</strong></span>
          <progress aria-label="Chapters complete" value={done} max={chapters.length} />
        </Link>
      </aside>
      <main id="course-main" className="course-main" tabIndex={-1}>{children}</main>
    </div>
  </div>;
}

export function PageHeading({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <header className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{children && <div className="page-actions">{children}</div>}</header>;
}
