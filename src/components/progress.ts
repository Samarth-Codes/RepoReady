"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { LearningProgress } from "@/data/types";
import type { Bookmark, ExplanationDepth, LearningProgress as LessonProgress, PersonalNote } from "@/data/learning-model";

interface StudyState {
  depth: ExplanationDepth;
  lessons: Record<string, LessonProgress>;
  notes: PersonalNote[];
  bookmarks: Record<string, Bookmark>;
  revision: Record<string, boolean>;
  lastLesson: string | null;
  setDepth: (depth: ExplanationDepth) => void;
  visit: (lesson: string) => void;
  complete: (lesson: string) => void;
  saveNote: (note: PersonalNote) => void;
  toggleBookmark: (note: string) => void;
  toggleRevision: (topic: string) => void;
  progress: LearningProgress;
  answers: Record<string, string>;
  review: Record<string, boolean>;
  mark: (key: string, value: LearningProgress[string]) => void;
  writeAnswer: (key: string, value: string) => void;
  markReview: (key: string, value: boolean) => void;
}

export const useStudy = create<StudyState>()(persist((set) => ({
  depth: "Beginner",
  lessons: {},
  notes: [],
  bookmarks: {},
  revision: {},
  lastLesson: null,
  setDepth: (depth) => set({ depth }),
  visit: (lesson) => set((state) => ({ lastLesson: lesson, lessons: state.lessons[lesson] ? state.lessons : { ...state.lessons, [lesson]: { status: "In progress", updatedAt: new Date().toISOString() } } })),
  complete: (lesson) => set((state) => ({ lessons: { ...state.lessons, [lesson]: { status: "Complete", updatedAt: new Date().toISOString() } } })),
  saveNote: (note) => set((state) => ({ notes: state.notes.some((item) => item.id === note.id) ? state.notes.map((item) => item.id === note.id ? note : item) : [...state.notes, note] })),
  toggleBookmark: (note) => set((state) => {
    const bookmarks = { ...state.bookmarks };
    if (bookmarks[note]) delete bookmarks[note];
    else bookmarks[note] = { note, savedAt: new Date().toISOString() };
    return { bookmarks };
  }),
  toggleRevision: (topic) => set((state) => ({ revision: { ...state.revision, [topic]: !state.revision[topic] } })),
  progress: {},
  answers: {},
  review: {},
  mark: (key, value) => set((state) => ({ progress: { ...state.progress, [key]: value } })),
  writeAnswer: (key, value) => set((state) => ({ answers: { ...state.answers, [key]: value } })),
  markReview: (key, value) => set((state) => ({ review: { ...state.review, [key]: value } })),
}), { name: "repoready-study", storage: createJSONStorage(() => localStorage), skipHydration: true }));
