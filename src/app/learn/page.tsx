"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Check } from "lucide-react";
import { SiteHeader } from "@/components/course/shell";
import { useAccount, type Entry } from "@/components/accounts";
import { personal } from "@/data/account";
import { Reading } from "@/components/course/reading";
import { generateChapter, syllabus, type Goal, type StudyUnit, type Syllabus } from "@/data/course-api";
import "./study.css";

function Course({ course }: { course: Syllabus }) {
  const [goal, setGoal] = useState<Goal>("orientation");
  const [unit, setUnit] = useState<StudyUnit>();
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const account = useAccount();
  const [entries,setEntries] = useState<Entry[]>([]);
  useEffect(() => {
    if (!account?.user || unit) return;
    let active = true;
    void personal<Entry[]>("/me/study/"+course.snapshot_id).then(rows => {
      if (active) setEntries(rows);
    }).catch(() => setError("Could not load your progress."));
    return () => { active = false; };
  },[account,course.snapshot_id,unit]);
  async function open(id: string) {
    setPending(id);
    setError("");
    try {
      setUnit(await generateChapter(course,id,goal));
      window.scrollTo(0,0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lesson unavailable.");
    } finally {
      setPending("");
    }
  }
  if (unit) return <Reading course={course} unit={unit} back={() => {setUnit(undefined); window.scrollTo(0,0);}} />;
  return <>
    <Link className="page-back" href={"/snapshot/?id=" + course.snapshot_id}><ArrowLeft size={15} /> {course.repository}</Link>
    <Link className="text-control interview-entry" href={"/interview/?id=" + course.snapshot_id}>Interview preparation <ArrowRight size={15} /></Link>
    <div className="page-heading">
      <div><h1>Learning roadmap</h1>
        <p>{course.repository} · {course.commit_sha.slice(0, 12)} · {course.chapters.length} chapters</p>
      </div>
      <label className="depth-control">Study goal <select disabled={!!pending} value={goal} onChange={(e) => setGoal(e.target.value as Goal)}>
        <option value="orientation">Understand the project</option>
        <option value="implementation">Trace implementation</option>
        <option value="revision">Revise key concepts</option>
      </select></label>
    </div>
    <p className="study-hint">{course.provider === "mock" ? "Offline mock provider · Lessons use verified repository facts and reading exercises." :
      "Gemini · Opening an uncached chapter sends selected redacted excerpts to Gemini and uses the server budget."}</p>
    {error && <p role="alert">{error}</p>}
    {!course.chapters.length && <p>No supported evidence was found for a course.</p>}
    <div className="roadmap">{course.chapters.map((chapter,i) => {
      const entry = entries.find(row => row.chapter_id === chapter.id);
      const done = entry?.completed;
      return <section className="roadmap-row" key={chapter.id} data-suggested={pending === chapter.id}>
        <span className="roadmap-marker">{done ? <Check size={16} /> : i + 1}</span>
        <div className="roadmap-item">
          <button className="roadmap-title" disabled={!!pending} onClick={() => void open(chapter.id)}>
            <h2>{chapter.title}</h2><ArrowRight size={16} />
          </button>
          <p>{chapter.objectives[0]}</p>
          <div className="roadmap-meta"><span><BookOpen size={14} /> {done ? "Complete" : entry ? "In progress" : "Lesson, decision & revision notes"}</span>
            {entry?.bookmarked && <span>Bookmarked</span>}{entry?.revision && <span>Review</span>}{entry?.note && <span>Personal note</span>}{!!entry?.flashcards.length && <span>{entry.flashcards.length} saved cards</span>}
            <span>{chapter.evidence.path}:{chapter.evidence.start_line}</span>
            {pending === chapter.id && <span role="status">Preparing lesson…</span>}
          </div>
          {entry && (entry.note || entry.flashcards.length > 0) && <details className="course-details">
            <summary>Read saved notes and cards</summary>
            {entry.note && <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{entry.note}</p>}
            {entry.flashcards.map((card,index) => <details key={index}><summary>{card.question}</summary><p>{card.answer}</p></details>)}
          </details>}
        </div>
      </section>;
    })}</div>
  </>;
}

export default function LearnPage() {
  const [course,setCourse] = useState<Syllabus>();
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const id = new URLSearchParams(location.search).get("id");
    if (!id || !/^[a-f0-9-]{36}$/i.test(id)) { setFailed(true); return; }
    void syllabus(id,controller.signal).then(setCourse).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, []);
  return <><SiteHeader snapshotId={course?.snapshot_id} />
    <main className="library-page real-study">{course ? <Course course={course} /> :
      <p role="status">{failed ? "Course unavailable. Check the snapshot and local backend." : "Reading the repository map…"}</p>}</main>
  </>;
}
