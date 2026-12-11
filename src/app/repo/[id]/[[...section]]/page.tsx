import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { demo } from "@/data/repository";
import { chapterById, chapters } from "@/data/learning";
import { Overview, Roadmap } from "@/components/course/overview";
import { LessonPage } from "@/components/course/lesson";
import { FlowLibrary, FlowPage } from "@/components/course/flows";
import { NotesPage } from "@/components/course/notes";
import { InterviewStudy } from "@/components/course/interview-study";
import { ProgressPage } from "@/components/course/progress-page";
import { ArchitecturePage } from "@/components/course/architecture";

type RouteParams = { id: string; section?: string[] };
type Props = { params: Promise<RouteParams> };

const sections = {
  roadmap: "Learning roadmap",
  architecture: "Architecture explorer",
  learn: "Learning chapters",
  flows: "Visual playground",
  notes: "Revision notebook",
  interview: "Interview preparation",
  progress: "Learning progress",
};

export function generateStaticParams(): RouteParams[] {
  const paths = [
    [],
    ...Object.keys(sections).map((section) => [section]),
    ["interview", "mock"],
    ...chapters.flatMap((chapter) => [
      ["learn", chapter.id],
      ...chapter.modules.map((module) => ["learn", chapter.id, module.id]),
    ]),
    ...demo.flows.map((flow) => ["flows", flow.id]),
  ];
  return paths.map((section) => ({ id: demo.id, section }));
}
export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section = [] } = await params;
  const [page, entry, child] = section;
  const chapter = chapterById.get(entry);
  let title = sections[page as keyof typeof sections] ?? "Trackline";
  if (page === "learn" && chapter) title = chapter.modules.find((module) => module.id === child)?.title ?? chapter.title;
  if (page === "flows" && entry) title = demo.flows.find((flow) => flow.id === entry)?.title ?? title;
  if (page === "interview" && entry === "mock") title = "Mock interview";
  return { title: title + " · RepoReady" };
}

export default async function RepositoryPage({ params }: Props) {
  const { id, section = [] } = await params;
  if (id !== demo.id || section.length > 3) notFound();
  const [page, entry, child] = section;
  if (section.length === 0) return <Overview />;
  if (page === "learn" && entry) {
    const chapter = chapterById.get(entry);
    if (!chapter) notFound();
    const moduleLesson = child ? chapter.modules.find((module) => module.id === child) : undefined;
    if (child && !moduleLesson) notFound();
    return <LessonPage key={section.join("/")} chapter={chapter} module={moduleLesson} />;
  }
  if (page === "flows" && entry && !child) {
    const flow = demo.flows.find((flow) => flow.id === entry);
    if (flow) return <FlowPage key={flow.id} flow={flow} />;
  }
  if (page === "interview" && entry === "mock" && !child) return <InterviewStudy key="mock" mock />;
  if (section.length !== 1) notFound();
  switch (page) {
    case "roadmap": return <Roadmap />;
    case "architecture": return <ArchitecturePage />;
    case "learn": return <Roadmap directory />;
    case "flows": return <FlowLibrary />;
    case "notes": return <NotesPage />;
    case "interview": return <InterviewStudy />;
    case "progress": return <ProgressPage />;
    default: notFound();
  }
}
