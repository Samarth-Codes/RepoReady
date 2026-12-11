import type { AnalysisJob } from "./types";

import { api, apiFetch } from "./account";
export { api };

interface RemoteJob {
  id: string;
  status: "queued" | "running" | "completed" | "cancelled" | "failed";
  progress: number;
  stage: string;
  error: string | null;
  snapshot_id: string | null;
}

export interface Snapshot {
  owner: string;
  name: string;
  default_branch: string;
  description: string;
  commit_sha: string;
  files: {
    path: string;
    category: string;
    language: string;
    size_bytes: number;
    content: string;
  }[];
}

export async function loadSnapshot(id: string, signal: AbortSignal): Promise<Snapshot> {
  const response = await fetch(api + "/snapshots/" + encodeURIComponent(id), { signal });
  if (!response.ok) throw new Error("Snapshot unavailable");
  return response.json();
}

function followJob(id: string, signal: AbortSignal, report: (job: RemoteJob) => boolean) {
  const url = api + "/analyses/" + encodeURIComponent(id);
  return new Promise<void>((resolve, reject) => {
    const stream = new EventSource(url + "/events");
    let timer: ReturnType<typeof setTimeout>;
    function stop() {
      stream.close();
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      resolve();
    }
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) return stop();
    stream.addEventListener("progress", (event) => {
      try {
        if (report(JSON.parse(event.data))) stop();
      } catch (error) {
        reject(error);
        stop();
      }
    });
    // An interrupted stream can be resumed from the stored job without resubmitting it.
    async function poll() {
      try {
        const response = await fetch(url, { signal, cache: "no-store" });
        if (!response.ok) throw new Error("Job unavailable");
        if (report(await response.json()) || signal.aborted) stop();
        else timer = setTimeout(poll, 1200);
      } catch (error) {
        reject(error);
        stop();
      }
    }
    stream.onerror = () => {
      stream.close();
      void poll();
    };
  });
}

export async function ingestPublicRepository(
  url: string, signal: AbortSignal, update: (job: AnalysisJob) => void,
) {
  const report = (job: RemoteJob) => {
    if (signal.aborted) return true;
    update({
      status: job.status === "running" ? "processing" : job.status,
      stage: 0, stageLabel: job.stage, progress: job.progress,
      message: job.error ?? undefined, snapshotId: job.snapshot_id ?? undefined,
    });
    return job.status !== "queued" && job.status !== "running";
  };
  update({ status: "queued", stage: 0, progress: 0, stageLabel: "Submitting repository" });
  try {
    const response = await apiFetch(api + "/analyses", {
      method: "POST", signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repository_url: url }),
    });
    if (!response.ok) {
      const message = response.status === 422 ? "Enter a valid public GitHub repository URL." :
        response.status === 401 || response.status === 403 ? "Sign in with GitHub to analyze a repository." :
        response.status === 429 ? "Request limit reached. Try again later." :
        response.status === 503 && response.headers.has("Retry-After") ? "The analysis queue is full. Try again in a few moments." :
          "The indexing service is unavailable. Try again shortly.";
      update({ status: "failed", stage: 0, message });
      return;
    }
    const job: RemoteJob = await response.json();
    if (!report(job)) await followJob(job.id, signal, report);
  } catch {
    if (!signal.aborted) update({ status: "failed", stage: 0, message: "Could not reach the RepoReady API. Check the local backend and retry." });
  }
  if (signal.aborted) update({ status: "cancelled", stage: 0, message: "Stopped following progress. Indexing may continue on the server." });
}
