"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, FileCode2, GraduationCap, Lightbulb } from "lucide-react";
import { chapterById, chapterForNode, repoPath } from "@/data/learning";
import { demo } from "@/data/repository";
import { sourceFile } from "@/data/files";
import type { Difficulty, InterviewQuestion } from "@/data/types";
import { useStudy } from "../progress";
import { Code } from "../code";
import { Button } from "../ui/button";
import { PageHeading } from "./shell";
import { RepositoryInterview } from "./repository-interview";

const categories = ["Project overview", "Technology fundamentals", "Implementation details", "Architecture", "Database", "Authentication", "API design", "Security", "Performance", "Scalability", "Deployment", "Engineering trade-offs"] as const;
type Category = typeof categories[number];
const categoryByNode: Record<string, Category> = {
  frontend: "Project overview", pages: "Technology fundamentals", session: "Technology fundamentals", client: "API design",
  backend: "Architecture", routing: "API design", issues: "Implementation details", database: "Database", schema: "Database",
  pool: "Scalability", cache: "Performance", redis: "Performance", "cache-policy": "Engineering trade-offs", auth: "Authentication",
  validation: "Security", identity: "Authentication", integration: "API design", catalog: "Implementation details",
  deployment: "Deployment", containers: "Deployment", proxy: "Architecture", ci: "Deployment", workflow: "Deployment",
};

function QuestionSource({ question }: { question: InterviewQuestion }) {
  const target = chapterForNode(question.node);
  const [chapterId, moduleId] = target.split("/").slice(4);
  const chapter = chapterById.get(chapterId);
  const reference = (moduleId ? chapter?.modules.find((entry) => entry.id === moduleId)?.source : chapter?.source)
    ?? demo.decisions.find((entry) => entry.node === question.node)?.source;
  const file = reference && sourceFile(reference.file);
  return <div className="question-source"><Link className="text-control" href={target}><BookOpen size={15} /> Read the related lesson <ArrowRight size={14} /></Link>
    {reference && file && <details className="course-details"><summary><FileCode2 size={15} /> {reference.file}:{reference.line}</summary><Code file={file} line={reference.line} length={6} /></details>}
  </div>;
}

export function InterviewStudy({ mock = false, snapshotId }: { mock?: boolean; snapshotId?: string }) {
  if (snapshotId) return <RepositoryInterview id={snapshotId} />;
  return <DemoInterview mock={mock} />;
}

function DemoInterview({ mock }: { mock: boolean }) {
  const [mode, setMode] = useState<"learn" | "practice">("learn");
  const [category, setCategory] = useState<Category | "all">("all");
  const [scope, setScope] = useState("all");
  const [difficulty, setDifficulty] = useState<Difficulty | "all">("all");
  const [index, setIndex] = useState(0);
  const [hint, setHint] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [follow, setFollow] = useState(false);
  const [finished, setFinished] = useState(false);
  const depth = useStudy((state) => state.depth);
  const answers = useStudy((state) => state.answers);
  const writeAnswer = useStudy((state) => state.writeAnswer);
  const review = useStudy((state) => state.review);
  const markReview = useStudy((state) => state.markReview);
  const scopes = demo.nodes.filter((node) => node.kind === "architecture" || node.kind === "module");
  const questions = demo.questions.filter((question) => {
    const component = scopes.find((node) => node.id === question.node);
    return (scope === "all" || scope === question.node || scope === component?.parent)
      && (category === "all" || categoryByNode[question.node] === category)
      && (difficulty === "all" || question.difficulty === difficulty);
  });
  const question = questions[index];
  const key = question ? demo.id + ":" + question.id : "";
  const queue = demo.questions.filter((item) => review[demo.id + ":" + item.id]);
  const showAnswer = !mock && mode === "learn" || revealed;
  const writing = mock || mode === "practice";

  function goTo(next = 0) { setIndex(next); setHint(false); setRevealed(false); setFollow(false); setFinished(false); }

  return <div className={mock ? "mock-page" : ""}>
    {mock && <Link className="page-back" href={repoPath + "/interview"}><ArrowLeft size={15} /> Interview preparation</Link>}
    <PageHeading title={mock ? "Mock interview" : "Interview preparation"}
      description={mock ? "Work through one question at a time. Use suggested answers to assess your own response. This is a simulated session." : "Practice explaining the choices Trackline makes. Work from the implementation and connect each answer to a chapter."}>
      {!mock && <Button asChild><Link href={repoPath + "/interview/mock"}><GraduationCap /> Start mock interview</Link></Button>}
    </PageHeading>
    {!mock && <div className="interview-page-tools">
      <div className="segmented"><button aria-pressed={mode === "learn"} onClick={() => { setMode("learn"); goTo(); }}>Learn answers</button>
        <button aria-pressed={mode === "practice"} onClick={() => { setMode("practice"); goTo(); }}>Practice</button></div>
      <label>Question category<select value={category} onChange={(event) => { setCategory(event.target.value as typeof category); goTo(); }}>
        <option value="all">All categories</option>{categories.map((item) => <option key={item}>{item}</option>)}
      </select></label>
      <label>Repository topic<select value={scope} onChange={(event) => { setScope(event.target.value); goTo(); }}>
        <option value="all">Entire repository</option>
        <optgroup label="Technologies">{scopes.filter((node) => node.kind === "architecture").map((node) => <option key={node.id} value={node.id}>{node.category}</option>)}</optgroup>
        <optgroup label="Modules">{scopes.filter((node) => node.kind === "module").map((node) => <option key={node.id} value={node.id}>{node.title}</option>)}</optgroup>
      </select></label>
      <label>Difficulty<select value={difficulty} onChange={(event) => { setDifficulty(event.target.value as typeof difficulty); goTo(); }}>
        <option value="all">All levels</option><option>Beginner</option><option>Intermediate</option><option>Advanced</option>
      </select></label>
    </div>}
    <div className={mock ? "interview-page" : "interview-page interview-page-grid"}>
      {finished ? <section className="practice-surface"><h2>Session complete</h2><p>Review any topics you marked while practicing.</p>
        <Button variant="outline" onClick={() => goTo()}>Start again</Button></section>
        : question ? <section className="practice-surface" aria-label="Current question">
          <header className="practice-heading">
            <h2>{question.prompt}</h2>
            <div className="practice-meta"><span className="question-counter">Question {index + 1} of {questions.length}</span><span>{categoryByNode[question.node]}</span><span>{question.difficulty}</span></div>
          </header>
          <div className="practice-body">
            {writing && <label className="practice-answer">Your answer<textarea placeholder="Write how you would explain this in an interview…" value={answers[key] ?? ""} onChange={(event) => writeAnswer(key, event.target.value)} /></label>}
            {writing && <div className="inline-actions">
              <Button variant="outline" size="small" aria-expanded={hint} onClick={() => setHint(!hint)}><Lightbulb /> {hint ? "Hide hint" : "Show hint"}</Button>
              <Button variant="outline" size="small" aria-expanded={revealed} onClick={() => setRevealed(!revealed)}>{revealed ? "Hide suggested answer" : "Reveal suggested answer"}</Button>
            </div>}
            {hint && <p className="practice-hint">{question.hint}</p>}
            {showAnswer && <div className="practice-explanation"><h3>Suggested answer</h3><p>{question.answer}</p>
              <QuestionSource question={question} />
            </div>}
            {(showAnswer || depth === "Technical" || mock) && <div className="practice-follow">
              <Button variant="outline" size="small" aria-expanded={follow} onClick={() => setFollow(!follow)}>{follow ? "Hide follow-up" : "Show follow-up question"}</Button>
              {follow && <><p>{question.followUp}</p>{writing && <label className="practice-answer">Your follow-up answer<textarea value={answers[key + ":follow-up"] ?? ""} onChange={(event) => writeAnswer(key + ":follow-up", event.target.value)} /></label>}</>}
            </div>}
            {writing && <Button variant="outline" size="small" aria-pressed={!!review[key]} onClick={() => markReview(key, !review[key])}>{review[key] ? "Marked for review" : "Mark for review"}</Button>}
            <div className="practice-pagination"><Button variant="ghost" disabled={!index} onClick={() => goTo(index - 1)}><ArrowLeft /> Previous question</Button>
              <Button onClick={() => index + 1 === questions.length ? setFinished(true) : goTo(index + 1)}>{index + 1 === questions.length ? "Finish session" : "Next question"} <ArrowRight /></Button></div>
          </div>
        </section> : <p className="practice-surface">No questions match these filters. Try another category or difficulty.</p>}
      {(!mock || finished) && <aside className="review-queue" aria-label="Interview review topics"><h2>Review topics</h2>
        {queue.length ? queue.map((item) => <Link key={item.id} href={chapterForNode(item.node)}>{item.prompt}<ArrowRight size={14} /></Link>) :
          <p>Mark an answer for review in Practice or a mock interview. The relevant lesson will appear here.</p>}
      </aside>}
    </div>
  </div>;
}
