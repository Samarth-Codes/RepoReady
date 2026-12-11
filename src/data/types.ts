export type Evidence = "Verified" | "Documented" | "Inferred" | "Insufficient evidence";
export type Tone = "blue" | "green" | "violet" | "orange" | "rose" | "cyan" | "slate";
export interface Technology { name: string; icon: string; tone: Tone }
export interface SourceReference { file: string; line: number; githubUrl?: string }
export interface CodeSymbol {
  name: string;
  line: number;
  parameters: string;
  returns: string;
  explanation: string;
}
export interface SourceFile {
  path: string;
  description: string;
  language: "tsx" | "typescript" | "yaml" | "sql" | "nginx" | "markdown";
  code: string;
  symbols: CodeSymbol[];
  imports: string[];
  packages: string[];
  githubUrl?: string;
}
export interface ArchitectureNode {
  id: string;
  parent?: string;
  kind: "architecture" | "module" | "file" | "symbol" | "entity" | "package";
  category: string;
  title: string;
  technology: Technology;
  description: string;
  source?: SourceReference;
  fields?: { name: string; type: string; key?: string }[];
}
export interface ArchitectureEdge {
  id: string;
  source: string;
  target: string;
  label: string;
}
export interface Module extends ArchitectureNode { kind: "module"; parent: string }
export interface EngineeringDecision {
  node: string;
  title: string;
  evidence: Evidence;
  observation: string;
  rationale: string;
  advantage: string;
  disadvantage: string;
  alternative: string;
  scale: string;
  security: string;
  source: SourceReference;
}
export type Difficulty = "Beginner" | "Intermediate" | "Advanced";
export interface InterviewQuestion {
  id: string;
  node: string;
  difficulty: Difficulty;
  prompt: string;
  hint: string;
  answer: string;
  followUp: string;
}
export type LearningProgress = Record<string, "Explored" | "Studied" | "Needs review">;
export interface RequestStep {
  node: string;
  title: string;
  explanation: string;
  reason: string;
  source: SourceReference;
  symbol: string;
  request?: object;
  response?: object;
  status?: number;
}
export interface RequestFlow {
  id: string;
  title: string;
  method: string;
  path: string;
  status: number;
  steps: RequestStep[];
}
export interface Repository {
  id: string;
  name: string;
  owner: string;
  branch: string;
  demo: boolean;
  description: string;
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  files: SourceFile[];
  decisions: EngineeringDecision[];
  questions: InterviewQuestion[];
  flows: RequestFlow[];
}
export interface AnalysisJob {
  status: "queued" | "processing" | "completed" | "cancelled" | "failed";
  stage: number;
  message?: string;
  repository?: Repository;
  snapshotId?: string;
  progress?: number;
  stageLabel?: string;
}
