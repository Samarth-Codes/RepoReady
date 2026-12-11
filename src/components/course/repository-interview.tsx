"use client";

import { useAccount } from "../accounts";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { generateChapter, syllabus, type StudyUnit, type Syllabus } from "@/data/course-api";
import { interviewRequest, type Bank, type Interview, type Question } from "@/data/interview-api";
import { Button } from "../ui/button";
import { PageHeading } from "./shell";
import { Feedback, Sources, type Revisit } from "./interview-feedback";
import { Reading } from "./reading";

type Mode = "learn" | "practice" | "mock";
const modes = { learn: "Learn answers", practice: "Independent practice", mock: "Mock interview" };
interface Review { course: Syllabus; unit: StudyUnit; view: "chapter" | "notes" }

export function RepositoryInterview({ id }: { id: string }) {
  const [bank, setBank] = useState<Bank>();
  const [mode, setMode] = useState<Mode>("learn");
  const [category, setCategory] = useState("All categories");
  const [level, setLevel] = useState("Beginner");
  const [index, setIndex] = useState(0);
  const [session, setSession] = useState<Interview>();
  const [answer, setAnswer] = useState("");
  const [showFeedback, setShowFeedback] = useState(false);
  const [review, setReview] = useState<Review>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const account = useAccount();
  const key = "repoready-interview-" + account?.user?.id + "-" + id;

  useEffect(() => {
    if (!account) return;
    let active = true;
    async function load() {
      const data = await interviewRequest<Bank>(id);
      const saved = account?.user && (new URLSearchParams(location.search).get("session") || sessionStorage.getItem(key));
      if (!active) return;
      setBank(data);
      if (!saved) return;
      const restored = await interviewRequest<Interview>(id, "/sessions/" + encodeURIComponent(saved));
      if (active) {
        setSession(restored);
        setMode(restored.mode);
        setShowFeedback(restored.history.length > 0);
      }
    }
    void load().catch((err) => {
      if (active) { setError(err.message); sessionStorage.removeItem(key); }
    });
    return () => { active = false; };
  }, [id, key, account]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { await action(); } catch (err) {
      setError(err instanceof Error ? err.message : "Interview unavailable.");
    } finally { setBusy(false); }
  }

  const revisit: Revisit = (q, view) => void run(async () => {
    const course = await syllabus(id, new AbortController().signal);
    const unit = await generateChapter(course, q.chapter_id, "revision");
    setReview({course,unit,view});
    window.scrollTo(0,0);
  });

  function reset() {
    window.history.replaceState(null,"","/interview/?id="+encodeURIComponent(id));
    setSession(undefined);
    sessionStorage.removeItem(key);
    setAnswer("");
    setShowFeedback(false);
    setError("");
  }

  if (review) return <Reading {...review} review={review.view} back={() => setReview(undefined)} />;
  if (!bank) return <p role="status">{error || "Preparing repository questions…"}</p>;
  const categories = [...new Set(bank.questions.map((q) => q.category))];
  const list = bank.questions.filter((q) => q.difficulty === level && (category === "All categories" || category === q.category));
  const last = session?.history.at(-1);
  const feedback = showFeedback && last;
  const question = session ? feedback ? last.question : session.current : list[index];
  const weak = session?.history.filter((t) => t.assessment.revision_topics.length) ?? [];

  function start(q: Question) {
    void run(async () => {
      const fresh = await interviewRequest<Interview>(id, "/sessions", {mode, question_id:q.id});
      sessionStorage.setItem(key, fresh.id);
      setSession(fresh);
    });
  }

  function submit(state: Interview, q: Question) {
    void run(async () => {
      const next = await interviewRequest<Interview>(id, "/sessions/" + state.id + "/answers", {question_id:q.id, answer});
      setSession(next);
      setShowFeedback(true);
      setAnswer("");
    });
  }

  return <>
    <Link className="page-back" href={"/snapshot/?id=" + id}><ArrowLeft size={15} /> {bank.repository}</Link>
    <PageHeading title={session ? modes[session.mode] : "Interview preparation"}
      description={bank.provider === "mock" ? "Offline educational assessments use a deterministic rubric. Answers close after one hour. Your history stays in your library." :
        "Educational AI assessments send your answer and selected evidence to Gemini. Omit sensitive information. Revisiting lessons also uses the server budget."}>
      {session && <Button variant="outline" disabled={busy} onClick={reset}>New session</Button>}
    </PageHeading>
    {!session && <div className="interview-page-tools">
      <div className="segmented">{(Object.keys(modes) as Mode[]).map((item) =>
        <button key={item} disabled={busy} aria-pressed={mode === item} onClick={() => setMode(item)}>{modes[item]}</button>)}</div>
      <label>Question category<select disabled={busy} value={category} onChange={(e) => {setCategory(e.target.value);setIndex(0);}}>
        <option>All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}
      </select></label>
      <label>Difficulty<select disabled={busy} value={level} onChange={(e) => {setLevel(e.target.value);setIndex(0);}}>
        <option>Beginner</option><option>Intermediate</option><option>Advanced</option>
      </select></label>
    </div>}
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">Preparing your next step…</p>}
    <div className="interview-page interview-page-grid">
      {question ? <section className="practice-surface" aria-label="Current question">
        <header className="practice-heading">
          <h2>{question.prompt}</h2>
          <div className="practice-meta"><span>{question.follow_up ? "Follow-up" : question.category}</span>
            <span>{question.difficulty}</span>
            <span>{session ? session.attempts_left + " assessment attempts left" : (index + 1) + " of " + list.length}</span>
          </div>
        </header>
        <div className="practice-body">
          {!session ? <>
            {mode === "learn" ? <div className="practice-explanation">
              <h3>Reference answer</h3><p>{question.reference_answer}</p>
              <h3>Expected concepts</h3><p>{question.expected_concepts.join(" · ")}</p>
              <Sources question={question} id={id} revisit={revisit} />
            </div> : !account?.user ? <Link href="/dashboard/">Sign in to start practice</Link> : <Button disabled={busy} onClick={() => start(question)}>{mode === "mock" ? "Start mock interview" : "Start practice"}</Button>}
            <div className="practice-pagination">
              <Button variant="ghost" disabled={busy || !index} onClick={() => setIndex(index-1)}>Previous</Button>
              <Button variant="outline" disabled={busy || index === list.length-1} onClick={() => setIndex(index+1)}>Next question <ArrowRight /></Button>
            </div>
          </> : feedback ? <>
            <h3>Your answer</h3><p>{feedback.answer}</p>
            <Feedback turn={feedback} id={id} revisit={revisit} />
            {session.current ? <Button disabled={busy} onClick={() => setShowFeedback(false)}>
              {session.current.follow_up ? "Answer follow-up" : "Next question"} <ArrowRight /></Button> : <h3>Session complete</h3>}
          </> : <>
            <label className="practice-answer">Your answer<textarea value={answer} maxLength={1600} disabled={busy} onChange={(e) => setAnswer(e.target.value)} /></label>
            <Button disabled={busy || !answer.trim() || !session.attempts_left} onClick={() => submit(session,question)}>Assess answer</Button>
          </>}
        </div>
      </section> : <p>{session ? "The answer window has closed. Start a new session to practice." : "No supported questions for this selection."}</p>}
      <aside className="review-queue">
        {session ? <><h2>Question history · {session.history.length}</h2>
          {session.history.map((turn,i) => <details key={turn.question.id}>
            <summary>{i+1}. {turn.question.category} · {turn.assessment.correctness}</summary>
            <p>{turn.question.prompt}</p><p>{turn.answer}</p><p>{turn.assessment.feedback}</p>
          </details>)}
          <h2>Review topics</h2>
          {weak.map((turn) => <button key={turn.question.id} onClick={() => revisit(turn.question,"notes")}>{turn.assessment.revision_topics.join(" · ")} →</button>)}
        </> : <><h2>How to practice</h2><p>Start with the source, describe what it establishes, then explain how you would verify your reasoning.</p>
          <p>Independent practice includes one follow-up. A mock interview covers up to four topics with follow-ups for gaps.</p></>}
      </aside>
    </div>
  </>;
}
