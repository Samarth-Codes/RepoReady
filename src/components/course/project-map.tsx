"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { demo } from "@/data/repository";
import { architectureNodes, lessonPath, repoPath } from "@/data/learning";
import { TechnologyIcon } from "../technology";

const positions: Record<string, { x: number; y: number; width: number; height: number }> = {
  frontend: { x: 28, y: 112, width: 140, height: 64 },
  backend: { x: 254, y: 94, width: 176, height: 100 },
  auth: { x: 534, y: 30, width: 162, height: 48 },
  cache: { x: 534, y: 96, width: 162, height: 48 },
  database: { x: 534, y: 162, width: 162, height: 48 },
  integration: { x: 534, y: 228, width: 162, height: 48 },
  ci: { x: 28, y: 246, width: 140, height: 44 },
  deployment: { x: 254, y: 246, width: 176, height: 44 },
};

const scenarios = [
  { id: "system", label: "System", description: "The browser sends a REST request and receives JSON." },
  { id: "dashboard", label: "Read issues", description: "Express checks the session, looks in Redis, and reads PostgreSQL on a cache miss." },
  { id: "create", label: "Create issue", description: "Express checks write access, saves the issue, and clears the cached list." },
  { id: "external", label: "Load labels", description: "Express verifies the session and fetches labels from the external catalog." },
] as const;
type Scenario = typeof scenarios[number];
const relationships = demo.edges.filter((edge) => positions[edge.source] && positions[edge.target]);
const names: Record<string, string> = { auth: "JWT", integration: "Label Catalog" };

function edgePath(source: string, target: string) {
  const start = positions[source], end = positions[target];
  if (start.x === end.x) {
    const center = start.x + start.width / 2;
    return `M ${center} ${start.y} V ${end.y + end.height}`;
  }
  const x1 = start.x + start.width, y1 = start.y + start.height / 2, y2 = end.y + end.height / 2;
  const bend = (x1 + end.x) / 2;
  return `M ${x1} ${y1} H ${bend} V ${y2} H ${end.x}`;
}

export function ProjectMap() {
  const marker = useId();
  const [scenario, setScenario] = useState<Scenario>(scenarios[0]);
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const current = hovered ?? focused;
  const flow = demo.flows.find((item) => item.id === scenario.id);
  const participants = new Set(flow?.steps.map((step) => step.node) ?? ["frontend", "backend"]);
  const related = relationships.filter(({ source, target }) => current
    ? source === current || target === current
    : participants.has(source) && participants.has(target));
  const activeEdges = new Set(related.map((edge) => edge.id));
  const orderedEdges = [...relationships.filter((edge) => !activeEdges.has(edge.id)), ...related];
  const visible = new Set(related.flatMap(({ source, target }) => [source, target]));
  const component = architectureNodes.find((node) => node.id === current);

  return <div className="project-map" role="region" aria-label="Trackline architecture map">
    <div className="map-tools">
      <div className="map-scenarios" role="group" aria-label="Map scenarios">
        {scenarios.map((option) => <button type="button" key={option.id} aria-pressed={option.id === scenario.id}
          onClick={() => { setScenario(option); setHovered(null); }}>{option.label}</button>)}
      </div>
      <span className="map-mode">{flow ? <><strong>{flow.method}</strong> {flow.path}</> : "Architecture overview"}</span>
    </div>
    <div className="project-map-paper">
      <div className="project-map-inner">
        <div className="map-lanes" aria-hidden="true"><span>Client</span><span>Application</span><span>Dependencies</span></div>
        <span className="map-delivery" aria-hidden="true">Build and delivery</span>
        <svg viewBox="0 0 720 304" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <marker id={marker} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M 0 0 L 6 3 L 0 6 z" className="map-arrow-tip" /></marker>
            <marker id={marker + "-active"} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M 0 0 L 6 3 L 0 6 z" className="map-arrow-tip is-active" /></marker>
          </defs>
          <path className="map-guide-line" d="M 28 224 H 430" />
          {orderedEdges.map(({ id, source, target }) => {
            const highlighted = activeEdges.has(id);
            return <path key={id} className="map-connection" data-highlighted={highlighted} data-dimmed={!!current && !highlighted}
              markerEnd={`url(#${marker}${highlighted ? "-active" : ""})`} d={edgePath(source, target)} />;
          })}
          <text className="map-http-label" x="211" y="130" textAnchor="middle">REST / JSON</text>
        </svg>
        {architectureNodes.map((node) => {
          const pos = positions[node.id];
          return <Link key={node.id} href={lessonPath(node.id)} className="project-node" data-tone={node.technology.tone}
            data-kind={node.id === "backend" ? "core" : node.id === "ci" || node.id === "deployment" ? "delivery" : "service"}
            data-active={current === node.id} data-dimmed={!!current && !visible.has(node.id)} data-on-path={!current && participants.has(node.id)}
            style={{ left: pos.x / 7.2 + "%", top: pos.y / 3.04 + "%", width: pos.width / 7.2 + "%", height: pos.height / 3.04 + "%" }}
            onMouseEnter={() => setHovered(node.id)} onMouseLeave={() => setHovered(null)}
            onFocus={() => setFocused(node.id)} onBlur={() => setFocused(null)}>
            <TechnologyIcon node={node} />
            <span><small>{node.category}</small><strong>{names[node.id] ?? node.title}</strong>
              {node.id === "backend" && <span className="map-core-detail">Routes and services</span>}
            </span>
            <ArrowUpRight size={12} />
          </Link>;
        })}
      </div>
    </div>
    <div className="map-reading">
      <span className="map-key" aria-hidden="true" />
      <p><strong>{component ? names[component.id] ?? component.title : flow ? scenario.label : "React → Express"}</strong>
        <span>{component?.description ?? scenario.description}</span></p>
      {flow && <Link className="map-trace" href={repoPath + "/flows/" + flow.id}>Open request trace <ArrowRight size={14} /></Link>}
    </div>
  </div>;
}
