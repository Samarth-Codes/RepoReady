import { Boxes, FileCode2, Globe2, Package } from "lucide-react";
import { siReact, siExpress, siPostgresql, siRedis, siJsonwebtokens, siDocker, siGithubactions, siGithub } from "simple-icons";
import type { ArchitectureNode } from "@/data/types";

const logos = {
  react: siReact, express: siExpress, postgresql: siPostgresql, redis: siRedis,
  jwt: siJsonwebtokens, docker: siDocker, githubactions: siGithubactions, github: siGithub,
};

export function Logo({ name, size = 16 }: { name: string; size?: number }) {
  const logo = logos[name as keyof typeof logos];
  if (logo) return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={logo.path} /></svg>;
  const Icon = name === "catalog" ? Globe2 : name === "package" ? Package : name === "source" ? FileCode2 : Boxes;
  return <Icon size={size} aria-hidden="true" />;
}

export function TechnologyIcon({ node }: { node: ArchitectureNode }) {
  const icon = node.kind === "file" || node.kind === "symbol" ? "source" : node.technology.icon;
  return <span className="tech-icon" data-tone={node.technology.tone}><Logo name={icon} /></span>;
}
