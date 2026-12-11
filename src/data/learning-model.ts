import type { SourceReference } from "./types";

export type ExplanationDepth = "Beginner" | "Technical";
export interface LearningObjective { text: string }
export interface Concept { term: string; explanation: string }
export interface KnowledgeCheck { question: string; choices: string[]; answer: number; explanation: string }
export interface VisualStep { title: string; detail: string; node?: string }
export interface InteractiveVisualization {
  kind: "sequence" | "entities" | "cache";
  title: string;
  steps: VisualStep[];
  alternate?: VisualStep[];
}
export interface Lesson {
  id: string; title: string; minutes: number; introduction: string; implementation: string;
  objectives: LearningObjective[]; concepts: Concept[]; visualization: InteractiveVisualization;
  check: KnowledgeCheck; source?: SourceReference & { length: number }; summary: string[];
}
export interface LearningChapter extends Lesson {
  component?: string;
  role: string;
  prerequisites: string[];
  modules: Lesson[];
  flow?: string;
}
export interface RevisionNote {
  id: string; title: string; category: string; chapter: string; quick: string; detailed: string;
  source?: SourceReference & { length: number };
}
export interface Flashcard { id: string; prompt: string; answer: string }
export interface Bookmark { note: string; savedAt: string }
export interface LearningProgress {
  status: "In progress" | "Complete";
  updatedAt: string;
}
export interface PersonalNote { id: string; title: string; body: string; updatedAt: string }
