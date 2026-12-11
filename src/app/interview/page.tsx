"use client";

import { useEffect, useState } from "react";
import { InterviewStudy } from "@/components/course/interview-study";
import { SiteHeader } from "@/components/course/shell";
import "../learn/study.css";
import "./interview.css";

export default function InterviewPage() {
  const [id, setId] = useState<string>();
  useEffect(() => {
    const value = new URLSearchParams(location.search).get("id") ?? "";
    setId(/^[a-f0-9-]{36}$/i.test(value) ? value : "");
  }, []);
  return <>
    <SiteHeader snapshotId={id} />
    <main className="library-page real-study interview-study">
      {id ? <InterviewStudy snapshotId={id} /> : <p role="status">{id === "" ? "Invalid snapshot link." : "Opening interview…"}</p>}
    </main>
  </>;
}
