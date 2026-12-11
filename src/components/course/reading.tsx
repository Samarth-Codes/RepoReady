"use client";

import { StudyNotes } from "../accounts";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ArrowRight, FileCode2 } from "lucide-react";
import { DepthControl } from "@/components/course/shell";
import { useStudy } from "@/components/progress";
import { Button } from "@/components/ui/button";
import { type Card, type Fact, type StudyUnit, type Syllabus } from "@/data/course-api";


const views = ["Lesson", "Engineering decisions", "Revision notebook"] as const;

function Source({ item, id }: { item: Fact; id: string }) {
  const { path, start_line, end_line } = item.evidence;
  const params = new URLSearchParams({ id, file: path, start: String(start_line), end: String(end_line) });
  return <Link href={"/snapshot/?" + params} className="lesson-related" target="_blank" rel="noopener">
    <FileCode2 size={15} />{path}:{start_line}{end_line !== start_line && "–" + end_line}
  </Link>;
}

function Recall({ cards }: { cards: Card[] }) {
  return <div className="recall">{cards.map((card, i) => <details key={i}>
    <summary>{card.question}</summary><p>{card.answer}</p>
  </details>)}</div>;
}

function Diagram({ unit }: { unit: StudyUnit }) {
  const [focus, setFocus] = useState("E1");
  const item = unit.facts[focus];
  return <section className="lesson-visual" aria-label="Evidence diagram">
    <div className="visual-heading"><h3>Follow the evidence</h3>
      <div className="segmented">{Object.keys(unit.facts).map((key) =>
        <button key={key} aria-pressed={focus === key} onClick={() => setFocus(key)}>{key}</button>)}</div>
    </div>
    <div className="study-diagram">
      <strong>{item.source}</strong><span>{item.relationship}<ArrowRight size={18} /></span><strong>{item.target}</strong>
    </div>
    <div className="study-proof">
      {item.excerpt && <pre><code>{item.excerpt}</code></pre>}
      <Source id={unit.snapshot_id} item={item} />
    </div>
  </section>;
}

function Decisions({ unit }: { unit: StudyUnit }) {
  const { lesson, documentation, snapshot_id } = unit;
  const fact = unit.facts.E1;
  return <section className="lesson-section">
    <h2>Engineering decisions</h2>
    <h3>Verified implementation</h3>
    <p>{fact.source} {fact.relationship} {fact.target}. <Source id={snapshot_id} item={fact} /></p>
    <h3>Documented rationale</h3>
    {documentation ? <blockquote>{documentation.excerpt}<br /><Source id={snapshot_id} item={documentation} /></blockquote> :
      <p>No explicit rationale was found in the selected documentation.</p>}
    <h3>Inferred rationale</h3><p>{lesson.possible_rationale}</p>
    <dl className="concept-list">{[["Advantage",lesson.advantage],["Disadvantage",lesson.disadvantage],["Alternative",lesson.alternative]].map(([label,value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </section>;
}

function Notebook({ unit }: { unit: StudyUnit }) {
  const depth = useStudy((state) => state.depth);
  const [mode, setMode] = useState(depth === "Technical" ? "Detailed notes" : "Quick revision");
  const { lesson } = unit;
  return <section className="lesson-section">
    <h2>Revision notebook</h2>
    <div className="notebook">
      <div className="notebook-bar"><h2>{unit.chapter.title}</h2></div>
      <aside className="notebook-index"><div className="notebook-topics">
        {["Quick revision","Detailed notes","Flashcards"].map((label) =>
          <button key={label} onClick={() => setMode(label)} aria-pressed={mode === label}>{label}</button>)}
      </div></aside>
      <article className="notebook-reading">
        {mode === "Flashcards" ? <Recall cards={lesson.flashcards} /> : <>
          <p>{mode === "Detailed notes" ? lesson.detailed_note : lesson.quick_note}</p>
          <h3>{lesson.term}</h3><p>{lesson.definition}</p>
        </>}
      </article>
    </div>
  </section>;
}

export function Reading({ unit, course, back, review }: { review?: 'chapter' | 'notes'; unit: StudyUnit; course: Syllabus; back: () => void }) {
  const depth = useStudy((state) => state.depth);
  const [view, setView] = useState<typeof views[number]>(review === "notes" ? "Revision notebook" : "Lesson");
  const { lesson, chapter } = unit;
  return <article className="lesson-body">
    <div className="study-tools"><button className="text-control" onClick={back}><ArrowLeft size={15} /> {review ? "Interview preparation" : "Learning roadmap"}</button><DepthControl /></div>
    <header className="lesson-heading">
      <span className="sheet-label">{course.repository} · {unit.provider === "mock" ? "Offline mock" : unit.provider} · {unit.goal}</span>
      <h1>{chapter.title}</h1>
    </header>
    <nav className="study-tabs" aria-label="Chapter views">{views.map((label) =>
      <button key={label} aria-pressed={view === label} onClick={() => setView(label)}>{label}</button>)}</nav>
    {view === "Engineering decisions" ? <Decisions unit={unit} /> :
      view === "Revision notebook" ? <Notebook unit={unit} /> : <>
        <section className="lesson-section"><h2>Learning objectives</h2>
          <ul>{chapter.objectives.map((objective) => <li key={objective}>{objective}</li>)}</ul>
          <p>Prerequisites · {chapter.prerequisites.map((id) => course.chapters.find((c) => c.id === id)?.title).join(", ") || "None"}</p>
        </section>
        <section className="lesson-section"><h2>{depth} explanation</h2>
          <p>{depth === "Beginner" ? lesson.beginner : lesson.technical}</p><Diagram unit={unit} />
          <h3>Implementation details</h3><p>{lesson.implementation}</p>
        </section>
        <section className="lesson-section"><h2>Knowledge check</h2><Recall cards={lesson.checks} /></section>
        <section className="lesson-section"><h2>Chapter summary</h2><p>{lesson.summary}</p></section>
      </>}
    <section className="lesson-section"><h2>Source references</h2>
      {lesson.citations.map((id) => <div key={id}>{id} · <Source id={unit.snapshot_id} item={unit.facts[id]} /></div>)}
    </section>
    <StudyNotes unit={unit} />
    <div className="study-tools">
      <Button variant="outline" onClick={back}>{review ? "Return to interview" : "Back to roadmap"}</Button>
    </div>
  </article>;
}
