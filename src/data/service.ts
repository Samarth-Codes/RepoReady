import { demo } from "./repository";
import type { AnalysisJob } from "./types";
import { ingestPublicRepository } from "./ingestion";

export const demoUrl = "https://github.com/repoready-demo/trackline";
export const stages = [
  "Connecting to GitHub", "Reading repository structure", "Detecting languages and technologies",
  "Identifying architectural components", "Mapping dependencies", "Preparing explanations",
  "Generating interview questions", "Rendering the architecture graph",
];

export interface RepositoryAnalysis {
  start(input: string, signal: AbortSignal, update: (job: AnalysisJob) => void): Promise<void>;
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const abort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export const analysis: RepositoryAnalysis = {
  async start(input, signal, update) {
    const url = input.trim();
    if (!/^https:\/\/github\.com\/[a-z\d-]+\/[\w.-]+\/?$/i.test(url)) {
      update({ status: "failed", stage: 0, message: "Enter a GitHub repository URL in the form https://github.com/owner/repository." });
      return;
    }
    if (url.toLowerCase().replace(/\/$/, "").replace(/\.git$/, "") !== demoUrl) {
      return ingestPublicRepository(url, signal, update);
    }
    update({ status: "queued", stage: 0 });
    await delay(350, signal);
    for (let stage = 0; stage < stages.length && !signal.aborted; stage += 1) {
      update({ status: "processing", stage });
      await delay(270, signal);
    }
    update(signal.aborted
      ? { status: "cancelled", stage: 0, message: "Analysis cancelled." }
      : { status: "completed", stage: stages.length - 1, repository: demo });
  },
};
