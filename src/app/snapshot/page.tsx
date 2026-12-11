"use client";

import { SaveSnapshot } from "@/components/accounts";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, BookOpen, GitBranch, GitCommitHorizontal, Search } from "lucide-react";
import { SiteHeader } from "@/components/course/shell";
import { loadSnapshot, type Snapshot } from "@/data/ingestion";
import type { Proof } from "@/data/visualizations";
import { Explorer } from "./explorer";
import "./snapshot.css";

export default function SnapshotPage() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState("");
  const [proof, setProof] = useState<Proof>();
  const [snapshotId, setSnapshotId] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const id = new URLSearchParams(window.location.search).get("id");
    if (!id || !/^[\da-f-]{36}$/i.test(id)) {
      setFailed(true);
      return;
    }
    const params = new URLSearchParams(window.location.search);
    void loadSnapshot(id, controller.signal).then((data) => {
      setSnapshotId(id);
      setSnapshot(data);
      const file = data.files.find((item) => item.path === params.get("file"));
      const start = Number(params.get("start"));
      const end = Number(params.get("end"));
      if (file && Number.isInteger(start) && Number.isInteger(end) && start > 0 &&
          end >= start && end <= file.content.split("\n").length) {
        openSource({ path: file.path, start_line: start, end_line: end });
      }
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, []);

  const files = snapshot?.files.filter((file) => file.path.toLowerCase().includes(query.toLowerCase())) ?? [];
  const selected = files.find((file) => file.path === active) ?? files[0];
  const lines = proof && selected?.path === proof.path ? selected.content.split("\n") : undefined;
  function openSource(ref: Proof) {
    setQuery("");
    setActive(ref.path);
    setProof(ref);
    requestAnimationFrame(() => {
      const mark = document.getElementById("source-evidence");
      mark?.focus({ preventScroll: true });
      mark?.scrollIntoView({ block: "center" });
    });
  }

  return <>
    <SiteHeader snapshotId={snapshotId} />
    <main className="library-page snapshot">
      <Link className="page-back" href="/#analysis"><ArrowLeft size={15} /> Analyze another repository</Link>
      {!snapshot ? <p role="status">{failed ? "Snapshot unavailable. Check the link and the local backend." : "Loading snapshot…"}</p> : <>
        <header className="page-heading">
          <div>
            <h1>{snapshot.owner}/{snapshot.name}</h1>
            {snapshot.description && <p>{snapshot.description}</p>}
          </div>
          <div className="course-meta">
            <SaveSnapshot id={snapshotId} />
            <span><GitBranch size={15} />{snapshot.default_branch}</span>
            <span title={snapshot.commit_sha}><GitCommitHorizontal size={15} />{snapshot.commit_sha.slice(0, 12)}</span>
            <Link className="text-control" href={"/learn/?id=" + snapshotId}><BookOpen size={16} /> Learn this repository</Link>
            <Link className="text-control" href={"/interview/?id=" + snapshotId}>Interview preparation</Link>
          </div>
        </header>
        <Explorer id={snapshotId} commit={snapshot.commit_sha} open={openSource} />
        <section className="snapshot-sheet" aria-label="Indexed repository files">
          <div className="notebook-bar">
            <h2>Indexed files ({snapshot.files.length})</h2>
            <span className="sheet-label">Potential secrets redacted</span>
          </div>
          <aside className="notebook-index">
            <label className="notebook-search"><Search size={16} />
              <input type="search" aria-label="Filter files" placeholder="Filter files" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            <div className="notebook-topics">
              {files.map((file) => <button key={file.path} aria-pressed={file.path === selected?.path}
                onClick={() => { setActive(file.path); setProof(undefined); }}>{file.path}</button>)}
            </div>
          </aside>
          {selected ? <article className="snapshot-source">
            <header><h2>{selected.path}</h2>
              <span>{selected.language} / {selected.category} / {selected.size_bytes.toLocaleString()} bytes</span>
            </header>
            <pre key={selected.path} tabIndex={0} aria-label="Redacted file contents"><code>{lines && proof ? <>
              {proof.start_line > 1 && lines.slice(0, proof.start_line - 1).join("\n") + "\n"}
              <mark tabIndex={-1} id="source-evidence">{lines.slice(proof.start_line - 1, proof.end_line).join("\n")}</mark>
              {proof.end_line < lines.length && "\n" + lines.slice(proof.end_line).join("\n")}
            </> : selected.content}</code></pre>
          </article> : <p className="notebook-reading" role="status">{snapshot.files.length ? "No files match this filter." : "This commit contains no eligible text files."}</p>}
        </section>
      </>}
    </main>
  </>;
}
