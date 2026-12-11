import { api } from "./ingestion";
import type { ArchitectureNode, ArchitectureEdge, Tone } from "./types";

export interface Proof { path: string; start_line: number; end_line: number }
interface Column { name: string; type: string; primary: boolean; references: string | null; evidence: Proof }
interface Item extends Omit<ArchitectureNode, "technology" | "fields"> {
  evidence: Proof[];
  fields: Column[] | null;
}
export interface Relation extends ArchitectureEdge { type: string; evidence: Proof[] }
interface Step { id: string; type: string; label: string; branch: "main" | "success" | "failure"; evidence: Proof }
interface Workflow { id: string; method: string; path: string; partial: boolean; steps: Step[] }
interface Report {
  snapshot_id: string;
  commit_sha: string;
  nodes: Item[];
  edges: Relation[];
  flows: Workflow[];
  unresolved_calls: number;
  unresolved_imports: number;
}

const tones: Record<ArchitectureNode["kind"], Tone> = {
  architecture: "green", module: "violet", package: "orange", file: "slate", symbol: "green", entity: "orange",
};

export function asCard(item: Item): ArchitectureNode {
  return {
    id: item.id, title: item.title, category: item.category, kind: item.kind, description: item.description,
    technology: {
      name: item.category, tone: tones[item.kind],
      icon: item.kind === "package" ? item.title.toLowerCase().replaceAll(" ", "") : "module",
    },
    fields: item.fields?.slice(0, 4).map((field) => ({
      name: field.name, type: field.type,
      key: [field.primary && "PK", field.references && "FK"].filter(Boolean).join(" · ") || undefined,
    })),
  };
}

export async function loadVisualizations(id: string, commit: string, signal: AbortSignal): Promise<Report> {
  const response = await fetch(api + "/snapshots/" + encodeURIComponent(id) + "/visualizations", { signal });
  if (!response.ok) throw new Error("Analysis unavailable");
  const data: Report = await response.json();
  if (data.snapshot_id !== id || data.commit_sha !== commit ||
      !Array.isArray(data.nodes) || !Array.isArray(data.edges) || !Array.isArray(data.flows)) {
    throw new Error("Snapshot mismatch");
  }
  return data;
}

export type VisualReport = Awaited<ReturnType<typeof loadVisualizations>>;
