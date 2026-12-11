import type { ReactNode } from "react";
import { RepoShell } from "@/components/course/shell";

export default function RepositoryLayout({ children }: { children: ReactNode }) {
  return <RepoShell>{children}</RepoShell>;
}
