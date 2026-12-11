"use client";

import { Link2, Route } from "lucide-react";
import Link from "next/link";
import { demo } from "@/data/repository";
import { repoPath } from "@/data/learning";
import { Workspace } from "../workspace";
import { PageHeading } from "./shell";

export function ArchitecturePage() {
  return <>
    <PageHeading title="Architecture explorer" description="Inspect how Trackline’s services, modules, and files connect. Select a node to examine its source or open a learning chapter.">
      <Link href={repoPath + "/flows"} className="text-control"><Route size={16} /> Visual playground</Link>
    </PageHeading>
    <div className="advanced-workspace"><Workspace repository={demo} /></div>
    <div className="architecture-footer"><Link2 size={15} /><Link href={repoPath}>Return to the project map</Link></div>
  </>;
}
