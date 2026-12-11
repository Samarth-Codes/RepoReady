"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronRight, Clock3, FileCode2, Route } from "lucide-react";
import { chapters, lessonPath, repoPath } from "@/data/learning";
import type { LearningChapter, Lesson } from "@/data/learning-model";
import { demo } from "@/data/repository";
import { sourceFile } from "@/data/files";
import { useStudy } from "../progress";
import { TechnologyIcon } from "../technology";
import { Code } from "../code";
import { Button } from "../ui/button";
import { LessonVisual } from "./visual";

function subscribeToHydration(listener: () => void) {
  return useStudy.persist?.onFinishHydration(listener) ?? (() => {});
}

function hasHydrated() { return useStudy.persist?.hasHydrated() ?? false; }

export function LessonPage({ chapter, module }: { chapter: LearningChapter; module?: Lesson }) {
  const lesson = module ?? chapter;
  const lessonId = module ? chapter.id + "/" + module.id : chapter.id;
  const hydrated = useSyncExternalStore(subscribeToHydration, hasHydrated, () => false);
  const visit = useStudy((state) => state.visit);
  const complete = useStudy((state) => state.complete);
  const mark = useStudy((state) => state.mark);
  const status = useStudy((state) => state.lessons[lessonId]?.status);
  const depth = useStudy((state) => state.depth);
  const toggleRevision = useStudy((state) => state.toggleRevision);
  const needsReview = useStudy((state) => state.revision[chapter.id]);
  const [selected, setSelected] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const correct = checked && selected === lesson.check.answer;
  const [showSource, setShowSource] = useState(false);

  useEffect(() => { if (hydrated) visit(lessonId); }, [hydrated, lessonId, visit]);

  const node = demo.nodes.find((entry) => entry.id === chapter.component);
  const decision = demo.decisions.find((entry) => entry.node === chapter.component);
  const file = lesson.source && sourceFile(lesson.source.file);
  const nextChapter = chapters[chapters.findIndex((entry) => entry.id === chapter.id) + 1];
  const nextModule = module && chapter.modules[chapter.modules.findIndex((entry) => entry.id === module.id) + 1];
  const nextHref = nextModule ? lessonPath(chapter.id, nextModule.id) : module ? lessonPath(chapter.id) : nextChapter ? lessonPath(nextChapter.id) : repoPath + "/interview";

  return <div className="lesson-layout">
    <article className="lesson-body">
      <nav aria-label="Lesson breadcrumbs" className="lesson-crumbs"><Link href={repoPath + "/roadmap"}>Roadmap</Link><ChevronRight size={13} />
        <Link href={lessonPath(chapter.id)} aria-current={module ? undefined : "page"}>{chapter.title}</Link>{module && <><ChevronRight size={13} /><span>{module.title}</span></>}
      </nav>
      <header className="lesson-heading">
        <div className="lesson-heading-row">{node && <TechnologyIcon node={node} />}<h1>{lesson.title}</h1></div>
        <div className="lesson-meta"><span><BookOpen size={15} /> {module ? "Module lesson" : "Chapter " + (chapters.findIndex((entry) => entry.id === chapter.id) + 1)}</span><span><Clock3 size={15} /> {lesson.minutes} min</span>{status && <span data-status={status}>{status}</span>}</div>
        <p>{lesson.introduction}</p>
      </header>
      <section id="role" className="lesson-section"><h2>{module ? "What this module does" : "Its role in Trackline"}</h2>
        <p>{depth === "Technical" || module ? lesson.implementation : chapter.role}</p>
        <div className="lesson-objectives"><strong>By the end</strong>{lesson.objectives.map((objective) => <p key={objective.text}><Check size={15} /> {objective.text}</p>)}</div>
      </section>
      <section id="how" className="lesson-section"><h2>How it works</h2><LessonVisual visual={lesson.visualization} />
        {chapter.flow && <Link className="lesson-related" href={repoPath + "/flows/" + chapter.flow}><Route size={15} /> Open the full request trace <ArrowRight size={14} /></Link>}
      </section>
      {!!chapter.modules.length && !module && <section id="modules" className="lesson-section"><h2>Explore the modules</h2>
        <div className="lesson-modules">{chapter.modules.map((entry) => <Link key={entry.id} href={lessonPath(chapter.id, entry.id)}><span><strong>{entry.title}</strong><small>{entry.introduction}</small></span><ArrowRight size={16} /></Link>)}</div>
      </section>}
      <section id="concepts" className="lesson-section"><h2>Important concepts</h2><dl className="concept-list">
        {lesson.concepts.map((concept) => <div key={concept.term}><dt>{concept.term}</dt><dd>{concept.explanation}</dd></div>)}
      </dl></section>
      {decision && <section id="decision" className="lesson-section"><h2>Why this approach?</h2>
        <div className="decision-box"><span className="evidence" data-evidence={decision.evidence}>{decision.evidence}</span><h3>{decision.title}</h3><p>{decision.observation}</p>
          <p>{decision.rationale}</p>
          <dl className="concept-list"><div><dt>Advantage</dt><dd>{decision.advantage}</dd></div><div><dt>Trade-off</dt><dd>{decision.disadvantage}</dd></div><div><dt>Alternative</dt><dd>{decision.alternative}</dd></div>
          {depth === "Technical" && <><div><dt>Security</dt><dd>{decision.security}</dd></div><div><dt>Scalability</dt><dd>{decision.scale}</dd></div></>}
          </dl>
        </div>
      </section>}
      {file && lesson.source && <section id="source" className="lesson-section"><h2>Read the implementation</h2><p>{file.description}</p>
        {depth === "Technical" || showSource ? <Code file={file} line={lesson.source.line} length={lesson.source.length} /> :
          <Button variant="outline" onClick={() => setShowSource(true)}><FileCode2 /> Show source excerpt</Button>}
      </section>}
      <section id="check" className="lesson-section"><h2>Check your understanding</h2>
        <form className="knowledge-check" onSubmit={(event) => {
          event.preventDefault();
          setChecked(true);
          if (selected !== lesson.check.answer && !needsReview) toggleRevision(chapter.id);
        }}>
          <fieldset><legend>{lesson.check.question}</legend>
            {lesson.check.choices.map((choice, i) => <label key={choice} data-picked={selected === i}><input type="radio" name="answer" checked={selected === i} onChange={() => { setSelected(i); setChecked(false); }} /> {choice}</label>)}
          </fieldset>
          <Button type="submit" variant="outline" disabled={selected === null}>Check answer</Button>
          {checked && <p className="check-feedback" data-correct={correct} role="status"><strong>{correct ? "Correct." : "Try again."}</strong> {correct ? lesson.check.explanation : "Use the diagram and the explanation above to revisit the relevant step."}</p>}
        </form>
      </section>
      <section id="summary" className="lesson-section"><h2>What to remember</h2><ul className="lesson-summary">{lesson.summary.map((item) => <li key={item}>{item}</li>)}</ul></section>
      <div className="lesson-footer">
        <Button variant="outline" disabled={!correct || status === "Complete"} onClick={() => {
          complete(lessonId);
          if (!module && chapter.component) mark(demo.id + ":" + chapter.component, "Studied");
        }}><Check /> {status === "Complete" ? "Lesson complete" : "Mark lesson complete"}</Button>
        <Button asChild><Link href={nextHref}>{nextModule ? nextModule.title : module ? "Back to chapter" : nextChapter ? "Next chapter" : "Interview practice"} <ArrowRight /></Link></Button>
      </div>
      {!correct && status !== "Complete" && <p className="completion-hint">Answer the knowledge check correctly to mark this lesson complete.</p>}
    </article>
    <aside className="lesson-outline" aria-label="Lesson outline"><strong>On this page</strong><a href="#role">Role in Trackline</a><a href="#how">How it works</a>
      {!!chapter.modules.length && !module && <a href="#modules">Explore the modules</a>}
      <a href="#concepts">Important concepts</a>{decision && <a href="#decision">Why this approach?</a>}
      {file && <a href="#source">Source excerpt</a>}<a href="#check">Knowledge check</a><a href="#summary">Summary</a>
      <Link href={module ? lessonPath(chapter.id) : repoPath + "/roadmap"} className="outline-back"><ArrowLeft size={14} /> {module ? "Back to chapter" : "Back to roadmap"}</Link>
    </aside>
  </div>;
}
