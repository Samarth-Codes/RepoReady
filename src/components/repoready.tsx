"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CircleAlert, LoaderCircle, X } from "lucide-react";
import { analysis, demoUrl, stages } from "@/data/service";
import { repoPath } from "@/data/learning";
import type { AnalysisJob } from "@/data/types";
import { ProjectMap } from "./course/project-map";
import { SiteHeader } from "./course/shell";
import { Brand } from "./brand";
import { Logo } from "./technology";
import { Button } from "./ui/button";

const journey = [
  { title: "Discover", text: "Get oriented with the system map.", href: repoPath },
  { title: "Learn", text: "Follow the roadmap at your own pace.", href: repoPath + "/roadmap" },
  { title: "Visualize", text: "Step through a request as it happens.", href: repoPath + "/flows" },
  { title: "Practice", text: "Explain a design choice with evidence.", href: repoPath + "/interview" },
];

export function RepoReady() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [job, setJob] = useState<AnalysisJob>();
  const controller = useRef<AbortController | null>(null);
  const busy = job?.status === "queued" || job?.status === "processing";

  useEffect(() => () => controller.current?.abort(), []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    controller.current?.abort();
    const active = new AbortController();
    controller.current = active;
    void analysis.start(value, active.signal, (next) => {
      if (controller.current !== active) return;
      setJob(next);
      if (next.status === "completed" && next.repository) router.push("/repo/" + next.repository.id);
      if (next.status === "completed" && next.snapshotId) router.push("/snapshot/?id=" + encodeURIComponent(next.snapshotId));
    });
  }

  return <>
    <SiteHeader />
    <main className="course-landing">
      <div className="landing-lead">
        <section id="analysis" className="landing-copy" aria-labelledby="landing-title">
          <h1 id="landing-title">Learn the system<br />{" "}behind your code</h1>
          <div className="landing-entry">
            <p>Trace requests through a repository and learn how each part works.</p>
            <form onSubmit={submit}>
              <label htmlFor="repo-url">GitHub repository URL</label>
              <div className="repo-input"><Logo name="github" size={18} />
                <input id="repo-url" value={value} onChange={(event) => setValue(event.target.value)} placeholder="https://github.com/owner/repository" required autoComplete="off" spellCheck={false} />
                <Button type="submit" disabled={busy}>Analyze repository <ArrowRight /></Button>
              </div>
            </form>
            <div className="hero-links"><Button asChild variant="outline"><Link href={repoPath}>Explore Trackline demo <ArrowRight /></Link></Button>
              <button type="button" className="quiet-link" onClick={() => { setValue(demoUrl); document.getElementById("repo-url")?.focus(); }}>Use demo URL</button></div>
            <div className="analysis-feedback" aria-live="polite">
              {!job && <span>Index a public repository or try the simulated Trackline course.</span>}
              {busy && <>
                <span><LoaderCircle className="spin" size={14} />
                  {job.progress !== undefined ? `${job.progress}% — ${job.stageLabel}` :
                    job.status === "queued" ? "Queued (simulation)" : `${job.stage + 1}/${stages.length} — ${stages[job.stage]} (simulation)`}
                </span>
                <button aria-label={job.progress !== undefined ? "Stop following progress" : "Cancel analysis"} onClick={() => controller.current?.abort()}><X size={14} /></button>
              </>}
              {job?.message && <span><CircleAlert size={14} /> {job.message}</span>}
            </div>
          </div>
        </section>
        <section className="landing-map" aria-label="Trackline preview">
          <div className="landing-map-top"><div><Logo name="github" /><strong>Trackline</strong><span className="map-divider" /><span>System map</span></div><span className="map-demo">Demo repository</span></div>
          <ProjectMap />
          <div className="landing-map-bottom"><span>Select a technology to open its chapter.</span><Link href={repoPath}>Project overview <ArrowRight size={14} /></Link></div>
        </section>
      </div>
      <section className="journey" aria-label="Learning journey">
        {journey.map(({ title, text, href }, index) => <Link href={href} key={title}><span className="journey-step" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span><span><strong>{title}</strong><small>{text}</small></span><ArrowRight size={14} /></Link>)}
      </section>
      <footer className="course-footer"><Brand /><Link href="/dashboard">Repository library</Link></footer>
    </main>
  </>;
}
