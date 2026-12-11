import { apiFetch } from "./account";
import { api } from "./ingestion";
import type { Proof } from "./visualizations";

export type Goal = "orientation" | "implementation" | "revision";
export interface Outline {
  id: string;
  title: string;
  objectives: string[];
  prerequisites: string[];
  evidence: Proof;
}
export interface Syllabus {
  snapshot_id: string;
  commit_sha: string;
  repository: string;
  provider: string;
  chapters: Outline[];
}
export interface Fact {
  source: string;
  relationship: string;
  target: string;
  evidence: Proof;
  excerpt: string;
}
export interface Card { question: string; answer: string }
export interface StudyUnit {
  snapshot_id: string;
  commit_sha: string;
  provider: string;
  cached: boolean;
  goal: Goal;
  chapter: Outline;
  facts: Record<string, Fact>;
  documentation: Fact | null;
  lesson: {
    beginner: string; technical: string; implementation: string; summary: string;
    checks: Card[]; possible_rationale: string; advantage: string; disadvantage: string; alternative: string;
    quick_note: string; detailed_note: string; term: string; definition: string;
    flashcards: Card[]; citations: string[];
  };
}

function endpoint(id: string) {
  return api + "/snapshots/" + encodeURIComponent(id) + "/course";
}

export async function syllabus(id: string, signal: AbortSignal): Promise<Syllabus> {
  const response = await fetch(endpoint(id), { signal });
  if (!response.ok) throw new Error("Course unavailable");
  const data: Syllabus = await response.json();
  if (data.snapshot_id !== id || !Array.isArray(data.chapters)) throw new Error("Invalid course");
  return data;
}

export async function generateChapter(course: Syllabus, id: string, goal: Goal): Promise<StudyUnit> {
  const response = await apiFetch(endpoint(course.snapshot_id) + "/" + encodeURIComponent(id), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ goal }),
  });
  if (!response.ok) {
    if (response.status === 429) throw new Error("The daily generation budget is disabled or exhausted.");
    if (response.status === 413) throw new Error("The configured lesson token limit is too low.");
    if (response.status === 502) throw new Error("The provider could not supply a valid, source-linked lesson.");
    throw new Error("Lesson generation unavailable. Check the local backend and provider configuration.");
  }
  const unit: StudyUnit = await response.json();
  if (unit.snapshot_id !== course.snapshot_id || unit.commit_sha !== course.commit_sha ||
    unit.chapter.id !== id || unit.goal !== goal || !unit.facts.E1 ||
    !unit.lesson.citations.every((key) => Object.hasOwn(unit.facts, key))) throw new Error("Invalid evidence.");
  return unit;
}
