"use client";

import Link from "next/link";
import { ArrowRight, Check, Clock3 } from "lucide-react";
import { chapters, chapterForNode, lessonPath, repoPath } from "@/data/learning";
import { demo } from "@/data/repository";
import { PageHeading } from "./shell";
import { useStudy } from "../progress";

export function ProgressPage() {
  const lessons = useStudy((state) => state.lessons);
  const revision = useStudy((state) => state.revision);
  const review = useStudy((state) => state.review);
  const done = chapters.filter((chapter) => lessons[chapter.id]?.status === "Complete").length;
  const modules = chapters.flatMap((chapter) => chapter.modules.map((module) => ({ module, chapter })));
  const moduleDone = modules.filter(({ module, chapter }) => lessons[chapter.id + "/" + module.id]?.status === "Complete").length;
  const queue = demo.questions.filter((item) => review[demo.id + ":" + item.id]);
  const redo = chapters.filter((chapter) => revision[chapter.id]);

  return <>
    <PageHeading title="Learning progress" description="See what you’ve completed, pick up a chapter in progress, and review the topics you marked." />
    <section className="progress-overview" aria-label="Trackline course completion">
      <h2>Trackline course</h2>
      <div className="progress-tally">
        <div><p><strong>{done}<small> of {chapters.length}</small></strong> <span>chapters complete</span></p>
          <progress aria-label="Course completion" value={done} max={chapters.length} /></div>
        <div><p><strong>{moduleDone}<small> of {modules.length}</small></strong> <span>module lessons complete</span></p>
          <progress aria-label="Module lesson completion" value={moduleDone} max={modules.length} /></div>
      </div>
    </section>
    <section className="course-section">
      <h2>Chapter status</h2>
      <div className="progress-list">{chapters.map((chapter, index) => {
        const status = lessons[chapter.id]?.status ?? "Not started";
        return <div key={chapter.id}>
          <Link href={lessonPath(chapter.id)}><span className="progress-chapter"><small aria-hidden="true">{String(index + 1).padStart(2, "0")}</small>{chapter.title}</span><span data-complete={status === "Complete"}>{status === "Complete" ? <Check size={15} /> : <Clock3 size={14} />}{status}</span><ArrowRight size={15} /></Link>
          {chapter.modules.filter((module) => lessons[chapter.id + "/" + module.id]).map((module) => <Link className="progress-module" key={module.id} href={lessonPath(chapter.id, module.id)}>
            <span>{module.title}</span><span>{lessons[chapter.id + "/" + module.id].status}</span><ArrowRight size={14} />
          </Link>)}
        </div>;
      })}</div>
    </section>
    <section className="course-section"><div className="section-heading"><div><h2>Revision recommendations</h2><p>Topics you marked in lessons, the notebook, or interview practice.</p></div><Link className="text-control" href={repoPath + "/notes"}>Open notebook <ArrowRight size={15} /></Link></div>
      {(redo.length || queue.length) ? <div className="course-link-list">
        {redo.map((chapter) => <Link href={lessonPath(chapter.id)} key={chapter.id}>{chapter.title}<ArrowRight size={15} /></Link>)}
        {queue.map((item) => <Link href={chapterForNode(item.node)} key={item.id}>{item.prompt}<ArrowRight size={15} /></Link>)}
      </div> : <p className="muted">Mark a topic for revision as you learn to see it here.</p>}
    </section>
  </>;
}
