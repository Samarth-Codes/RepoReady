import Link from "next/link";
import { FileCode2 } from "lucide-react";
import type { Question, Turn } from "@/data/interview-api";

export type Revisit = (q: Question, view: "chapter" | "notes") => void;

export function Sources({ question, id, revisit }: { question: Question; id: string; revisit: Revisit }) {
  const { path, start_line, end_line } = question.fact.evidence;
  const params = new URLSearchParams({ id, file: path, start: String(start_line), end: String(end_line) });
  return <div className="question-source">
    <Link className="lesson-related" href={"/snapshot/?" + params} target="_blank" rel="noopener">
      <FileCode2 size={15} /> {path}:{start_line}{end_line !== start_line && "–" + end_line}
    </Link>
    <div className="revision-links">
      <button onClick={() => revisit(question, "chapter")}>Read chapter · {question.chapter_title}</button>
      <button onClick={() => revisit(question, "notes")}>Revision notes</button>
    </div>
  </div>;
}

export function Feedback({ turn, id, revisit }: { turn: Turn; id: string; revisit: Revisit }) {
  const { assessment: assessment, question } = turn;
  return <div className="practice-explanation assessment">
    <h3>{assessment.label}</h3>
    <dl>
      <div><dt>Technical correctness</dt><dd>{assessment.correctness}</dd></div>
      <div><dt>Completeness</dt><dd>{assessment.completeness}%</dd></div>
      <div><dt>Clarity</dt><dd>{assessment.clarity}</dd></div>
    </dl>
    <p>{assessment.feedback}</p>
    {!!assessment.unsupported_claims.length && <><h3>Unsupported claims</h3>
      {assessment.unsupported_claims.map((claim,i) => <p key={i}>{claim}</p>)}</>}
    {!!assessment.missing_concepts.length && <><h3>Missing concepts</h3><p>{assessment.missing_concepts.join(" · ")}</p></>}
    <h3>Improved answer</h3><p>{assessment.improved_answer}</p>
    {!!assessment.revision_topics.length && <><h3>Suggested revision</h3><p>{assessment.revision_topics.join(" · ")}</p></>}
    <Sources question={question} id={id} revisit={revisit} />
  </div>;
}
