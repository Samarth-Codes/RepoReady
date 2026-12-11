import { AccountProvider } from "@/components/accounts";
import "./accounts.css";
import "@fontsource-variable/geist";
import "@fontsource-variable/hedvig-letters-serif";
import "@xyflow/react/dist/style.css";
import "./globals.css";
import "./course.css";
import "./course-details.css";
import { StudyHydration } from "@/components/course/shell";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Theme } from "@/components/theme";

export const metadata: Metadata = {
  title: "RepoReady · Learn your codebase",
  description: "Explore the architecture, request flows and engineering decisions of a software project.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: `try { if (localStorage.getItem("repoready-theme") === "dark") document.documentElement.dataset.theme = "dark"; } catch {}` }} /></head><body><Theme><AccountProvider><StudyHydration />{children}</AccountProvider></Theme></body></html>;
}
