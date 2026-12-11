import { apiFetch } from "./account";
import { api } from "./ingestion";
import type { Fact } from "./course-api";

export interface Question {
  id: string;
  category: string;
  difficulty: string;
  prompt: string;
  expected_concepts: string[];
  reference_answer: string;
  chapter_id: string;
  chapter_title: string;
  fact: Fact;
  follow_up: boolean;
}
export interface Bank { snapshot_id: string; repository: string; provider: string; questions: Question[] }
export interface Turn {
  question: Question;
  answer: string;
  assessment: {
    label: string; correctness: string; clarity: string; completeness: number;
    missing_concepts: string[]; unsupported_claims: string[]; feedback: string;
    improved_answer: string; revision_topics: string[];
  };
}
export interface Interview {
  id: string;
  snapshot_id: string;
  mode: "practice" | "mock";
  provider: string;
  current: Question | null;
  history: Turn[];
  remaining: number;
  attempts_left: number;
}

export async function interviewRequest<T extends Bank | Interview>(id: string, path = "", body?: object): Promise<T> {
  const response = await apiFetch(api + "/snapshots/" + encodeURIComponent(id) + "/interview" + path, {
    cache: "no-store",
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const messages: Record<number, string> = {
      401: "Sign in with GitHub to practice.",
      403: "Sign in or refresh your session to access interview practice.",
      404: "The snapshot or interview session is no longer available.",
      409: "This question changed. Reload the interview to resume.",
      422: "Check the answer length and remove possible credentials.",
      429: "Interview or daily generation limit reached.",
      502: "The provider returned an invalid assessment.",
    };
    throw new Error(messages[response.status] ?? "Interview unavailable. Check the local API and provider settings.");
  }
  const result: T = await response.json();
  if (result.snapshot_id !== id) throw new Error("Interview snapshot mismatch.");
  return result;
}
