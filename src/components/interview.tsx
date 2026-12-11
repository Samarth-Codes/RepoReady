"use client";

import { useState } from "react";
import { ArrowDownRight, ArrowLeft, ArrowRight, Lightbulb, RotateCcw } from "lucide-react";
import type { ArchitectureNode, Difficulty, InterviewQuestion } from "@/data/types";
import { useStudy } from "./progress";
import { Button } from "./ui/button";

export function Interview({ repositoryId, questions, nodes, selected, onExplore }: {
  repositoryId: string;
  questions: InterviewQuestion[];
  nodes: ArchitectureNode[];
  selected?: string;
  onExplore: (id: string) => void;
}) {
  const [scope, setScope] = useState(selected ?? "all");
  const [difficulty, setDifficulty] = useState<Difficulty | "all">("all");
  const [index, setIndex] = useState(0);
  const [hint, setHint] = useState(false);
  const [answer, setAnswer] = useState(false);
  const [mock, setMock] = useState(false);
  const [finished, setFinished] = useState(false);
  const study = useStudy();
  const filtered = questions.filter((question) =>
    (scope === "all" || question.node === scope) && (difficulty === "all" || question.difficulty === difficulty));
  const question = filtered[index];
  const key = question ? repositoryId + ":" + question.id : "";
  const weak = questions.filter((item) => study.review[repositoryId + ":" + item.id]);

  function reset(next = 0) {
    setIndex(next);
    setHint(false);
    setAnswer(false);
    setFinished(false);
  }

  return <div className="interview">
    <div className="interview-config">
      <label>Scope<select value={scope} onChange={(event) => { setScope(event.target.value); reset(); }}>
        <option value="all">Entire repository</option>
        <optgroup label="Architecture components">{nodes.filter((node) => node.kind === "architecture").map((node) => <option key={node.id} value={node.id}>{node.category}</option>)}</optgroup>
        <optgroup label="Modules">{nodes.filter((node) => node.kind === "module").map((node) => <option key={node.id} value={node.id}>{node.title}</option>)}</optgroup>
      </select></label>
      <label>Difficulty<select value={difficulty} onChange={(event) => { setDifficulty(event.target.value as Difficulty | "all"); reset(); }}>
        <option value="all">All levels</option><option>Beginner</option><option>Intermediate</option><option>Advanced</option>
      </select></label>
    </div>
    <Button variant="outline" size="small" onClick={() => { setMock(!mock); reset(); }}>{mock ? "End mock interview" : "Start mock interview"}</Button>
    {finished ? <div className="interview-question"><h3>Mock interview complete</h3><p>Review any topics you marked during the session.</p><Button variant="outline" size="small" onClick={() => reset()}><RotateCcw /> Restart</Button></div> :
      question ? <div className="interview-question">
        <div className="question-meta"><span>{question.difficulty}</span><span>{mock ? "Mock interview · " : ""}{index + 1} / {filtered.length}</span></div>
        <h3>{question.prompt}</h3>
        <label className="answer-label">Your answer<textarea value={study.answers[key] ?? ""} onChange={(event) => study.writeAnswer(key, event.target.value)} placeholder="Write how you would explain this in an interview…" /></label>
        <div className="inline-actions">
          <Button variant="outline" size="small" onClick={() => setHint(!hint)} aria-expanded={hint}><Lightbulb /> {hint ? "Hide hint" : "Show hint"}</Button>
          <Button variant="outline" size="small" onClick={() => setAnswer(!answer)} aria-expanded={answer}>{answer ? "Hide explanation" : "Show explanation"}</Button>
        </div>
        {hint && <p className="interview-reveal">{question.hint}</p>}
        {answer && <div className="interview-reveal"><strong>Suggested explanation</strong><p>{question.answer}</p><strong>Follow-up</strong><p>{question.followUp}</p></div>}
        <div className="inline-actions interview-assess">
          <Button variant="outline" size="small" aria-pressed={!!study.review[key]} onClick={() => study.markReview(key, !study.review[key])}>{study.review[key] ? "Marked for review" : "Mark for review"}</Button>
          <button className="text-control" onClick={() => onExplore(question.node)}>Explore topic <ArrowDownRight size={14} /></button>
        </div>
        <div className="question-nav">
          <Button variant="ghost" size="small" disabled={index === 0} onClick={() => reset(index - 1)}><ArrowLeft /> Previous</Button>
          <Button variant="ghost" size="small" disabled={index === filtered.length - 1 && !mock} onClick={() => {
            if (index === filtered.length - 1) setFinished(true);
            else reset(index + 1);
          }}>{index === filtered.length - 1 && mock ? "Finish" : "Next"} <ArrowRight /></Button>
        </div>
      </div> : <p className="muted">There are no questions for this scope and difficulty.</p>}
    <section className="inspector-section">
      <h3>Review queue <span className="count-pill">{weak.length}</span></h3>
      {weak.length ? weak.map((item) => <button className="related-row" key={item.id} onClick={() => onExplore(item.node)}>
        <span>{item.prompt}</span><ArrowDownRight size={14} />
      </button>) : <p>Mark a question for review to revisit its architecture here.</p>}
    </section>
  </div>;
}
