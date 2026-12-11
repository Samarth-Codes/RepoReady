"use client";

import Link from "next/link";
import { ArrowDownRight, ArrowRight, BookOpen, Check, Clock3, Compass, Network, Route } from "lucide-react";
import { chapters, courseMinutes, lessonPath, repoPath } from "@/data/learning";
import { ProjectMap } from "./project-map";
import { PageHeading } from "./shell";
import { Button } from "../ui/button";
import { useStudy } from "../progress";

function useNextLesson() {
  const lessons = useStudy((state) => state.lessons);
  const last = useStudy((state) => state.lastLesson);
  const active = last && lessons[last]?.status === "In progress" && chapters.find((entry) => last === entry.id || last.startsWith(entry.id + "/"));
  const entry = active || chapters.find((chapter) => lessons[chapter.id]?.status !== "Complete");
  const [chapterId, moduleId] = (last ?? "").split("/");
  return { entry, target: active ? lessonPath(chapterId, moduleId) : entry ? lessonPath(entry.id) : repoPath + "/progress" };
}

export function Overview() {
  const lessons = useStudy((state) => state.lessons);
  const { entry, target } = useNextLesson();
  const completed = chapters.filter((chapter) => lessons[chapter.id]?.status === "Complete").length;
  return <>
    <PageHeading title="Trackline" description="Follow a feature through a fictional issue tracker, from the first click to the database and back.">
      <Button asChild variant="outline"><Link href={repoPath + "/architecture"}><Network /> Architecture explorer</Link></Button>
    </PageHeading>
    <div className="overview-course">
      <div>
        <h2>{entry ? (completed || lessons[entry.id] ? "Continue learning" : "Start learning") : "Course complete"}</h2>
        <p>{entry?.title ?? "Revisit the chapters and review your notes before practice."}</p>
      </div>
      <div className="course-meta"><span><BookOpen size={15} /> {chapters.length} chapters</span><span><Clock3 size={15} /> ~{courseMinutes} minutes</span><span><Check size={15} /> {completed} complete</span></div>
      <Button asChild><Link href={target}>{!entry ? "Review progress" : completed || lessons[entry.id] ? "Resume lesson" : "Start first chapter"} <ArrowRight /></Link></Button>
    </div>
    <section className="course-section">
      <div className="section-heading"><div><h2>Map of the project</h2><p>Select a technology to start its chapter.</p></div><Link className="text-control" href={repoPath + "/roadmap"}>View roadmap <ArrowRight size={15} /></Link></div>
      <ProjectMap />
    </section>
    <section className="course-section feature-section">
      <div><h2>What Trackline helps you do</h2><p>Keep a personal record of work that needs attention. Sign in, see your issues, create a new issue, or look up labels.</p></div>
      <div className="course-link-list">
        <Link href={repoPath + "/flows/login"}><Route size={17} /> Sign in to Trackline <ArrowDownRight size={15} /></Link>
        <Link href={repoPath + "/flows/create"}><Route size={17} /> Create and store an issue <ArrowDownRight size={15} /></Link>
        <Link href={repoPath + "/flows/external"}><Route size={17} /> Fetch labels from a catalog <ArrowDownRight size={15} /></Link>
      </div>
    </section>
  </>;
}

export function Roadmap({ directory = false }: { directory?: boolean }) {
  const lessons = useStudy((state) => state.lessons);
  const revision = useStudy((state) => state.revision);
  const { entry, target } = useNextLesson();
  return <>
    <PageHeading title={directory ? "Learning chapters" : "Learning roadmap"} description={directory ? "Open a chapter or jump directly to a module lesson." : "Follow the suggested order or start with the technology you want to understand."}>
      {entry && <Button asChild><Link href={target}>Continue learning <ArrowRight /></Link></Button>}
    </PageHeading>
    <div className="roadmap">
      {chapters.map((chapter, index) => {
        const status = lessons[chapter.id]?.status;
        return <section key={chapter.id} className="roadmap-row" data-suggested={chapter.id === entry?.id}>
          <span className="roadmap-marker" aria-hidden="true">{status === "Complete" ? <Check size={16} /> : index + 1}</span>
          <div className="roadmap-item">
            <Link href={lessonPath(chapter.id)} className="roadmap-title"><h2>{chapter.title}</h2><Chevron /></Link>
            <p>{chapter.objectives[0].text}</p>
            <div className="roadmap-meta">
              <span><Clock3 size={13} /> {chapter.minutes} min</span>
              <span><BookOpen size={13} /> Knowledge check</span>
              {status && <span>{status}</span>}
              {chapter.id === entry?.id && <span className="next-label"><Compass size={13} /> Suggested next</span>}
              {revision[chapter.id] && <Link href={repoPath + "/notes"}>Review recommended</Link>}
            </div>
            {!!chapter.prerequisites.length && <div className="prerequisites">Builds on {chapter.prerequisites.map((id) => <Link key={id} href={lessonPath(id)}>{chapters.find((item) => item.id === id)?.title}</Link>)}</div>}
            {directory && !!chapter.modules.length && <div className="module-pills">{chapter.modules.map((module) => <Link href={lessonPath(chapter.id, module.id)} key={module.id}>{module.title} <ArrowDownRight size={13} /></Link>)}</div>}
          </div>
        </section>;
      })}
    </div>
  </>;
}

function Chevron() { return <ArrowRight size={17} aria-hidden="true" />; }
