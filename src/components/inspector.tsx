"use client";

import Link from "next/link";
import { chapterForNode } from "@/data/learning";
import { ArrowDownRight, ArrowRight, ArrowUpRight, ChevronRight, FileCode2, Layers3, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { ArchitectureNode, Repository, SourceReference } from "@/data/types";
import { TechnologyIcon } from "./technology";
import { Button } from "./ui/button";
import { Code } from "./code";
import { useStudy } from "./progress";

export const tabs = ["Overview", "Decisions", "Source"] as const;
export type InspectorTab = typeof tabs[number];

interface InspectorProps {
  repository: Repository;
  node?: ArchitectureNode;
  ancestors: ArchitectureNode[];
  tab: InspectorTab;
  reference?: SourceReference;
  onTab: (tab: InspectorTab) => void;
  onClose: () => void;
  onSelect: (id: string) => void;
  onExpand: (id: string) => void;
  onSource: (reference: SourceReference) => void;
}

export function Inspector({ repository, node, ancestors, tab, reference, onTab, onClose, onSelect, onExpand, onSource }: InspectorProps) {
  const reduceMotion = useReducedMotion();
  const progress = useStudy((state) => state.progress);
  const mark = useStudy((state) => state.mark);
  const children = repository.nodes.filter((entry) => entry.parent === node?.id && node);
  const root = ancestors[0] ?? node;
  const decisions = repository.decisions.filter((item) => item.node === root?.id);
  const relevantFiles = repository.files.filter((file) =>
    file.path === node?.source?.file || repository.nodes.some((entry) => entry.id === file.path && (
      entry.parent === node?.id || children.some((child) => child.id === entry.parent))));
  const source = reference ?? node?.source ?? decisions[0]?.source ?? (relevantFiles[0] && { file: relevantFiles[0].path, line: 1 });
  const file = repository.files.find((entry) => entry.path === source?.file);
  const symbol = file?.symbols.find((entry) => node?.kind === "symbol" && entry.name === node.title);
  const related = repository.edges.filter((edge) => edge.source === node?.id || edge.target === node?.id);
  const statusKey = repository.id + ":" + root?.id;

  return <aside className="inspector" aria-label="Component inspector">
    <header className="inspector-header">
      <div className="inspector-label"><span>Inspector</span><Button size="icon" variant="ghost" title="Close inspector" aria-label="Close inspector" onClick={onClose}><X /></Button></div>
      <div className="inspector-title">
        {node ? <TechnologyIcon node={node} /> : <span className="tech-icon"><Layers3 size={17} /></span>}
        <div><h2>{node?.title ?? "Application overview"}</h2><span>{node?.category ?? repository.name}</span></div>
      </div>
    </header>
    <div className="inspector-tabs" aria-label="Inspector sections">
      {tabs.map((entry) => <button key={entry} onClick={() => onTab(entry)} aria-pressed={tab === entry}>{entry}</button>)}
    </div>
    <motion.div tabIndex={0} aria-label="Inspector details" role="region" className="inspector-content" key={(node?.id ?? "repo") + tab} initial={reduceMotion ? false : { opacity: 0.65, y: 3 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
      {tab === "Overview" && <>
        <section className="inspector-section intro-section"><h3>About</h3><p>{node?.description ?? repository.description}</p></section>
        {node && (node.kind === "architecture" || node.kind === "module" || node.kind === "entity") && <Link className="lesson-related" href={chapterForNode(node.id)}>Open learning chapter <ArrowRight size={14} /></Link>}
        {node && node.kind !== "architecture" && <section className="inspector-section"><h3>Technology</h3><p>{node.technology.name}</p></section>}
        {symbol && <section className="inspector-section"><h3>Function signature</h3><dl className="facts"><dt>Parameters</dt><dd>{symbol.parameters}</dd><dt>Returns</dt><dd>{symbol.returns}</dd></dl></section>}
        {node?.fields && <section className="inspector-section"><h3>Columns</h3><dl className="facts">{node.fields.map((field) => <div key={field.name}><dt>{field.name}</dt><dd>{field.type} {field.key}</dd></div>)}</dl></section>}
        {!!children.length && node && <section className="inspector-section">
          <h3>{node.kind === "architecture" ? "Modules" : node.kind === "module" ? "Source files" : "Symbols"} <span className="count-pill">{children.length}</span></h3>
          {children.map((child) => <button className="related-row" key={child.id} onClick={() => onSelect(child.id)}><span>{child.title}</span><ChevronRight size={14} /></button>)}
          <Button className="expand-button" variant="outline" size="small" onClick={() => onExpand(node.id)}>Explore {node.kind === "architecture" ? "modules" : node.kind === "module" ? "files" : "symbols"} <ArrowRight /></Button>
        </section>}
        {source && <section className="inspector-section">
          <h3>Source reference</h3><button className="related-row source-row" onClick={() => onSource(source)}><FileCode2 size={14} /><span>{source.file}</span><ArrowUpRight size={13} /></button>
        </section>}
        {!!related.length && <section className="inspector-section"><h3>Connections</h3>
          {related.map((edge) => {
            const incoming = edge.target === node?.id;
            const target = repository.nodes.find((entry) => entry.id === (incoming ? edge.source : edge.target));
            return target && <button className="related-row connection-row" key={edge.id} onClick={() => onSelect(target.id)}><span>{target.title}<small>{incoming ? "Incoming" : "Outgoing"} · {edge.label}</small></span><ArrowDownRight size={13} /></button>;
          })}
        </section>}
        {root?.kind === "architecture" && <section className="inspector-section"><h3>Learning status</h3><div className="inline-actions">
          <Button variant="outline" size="small" aria-pressed={progress[statusKey] === "Studied"} onClick={() => mark(statusKey, progress[statusKey] === "Studied" ? "Explored" : "Studied")}>
            {progress[statusKey] === "Studied" ? "Studied" : "Mark as studied"}
          </Button>
          <Button variant="outline" size="small" aria-pressed={progress[statusKey] === "Needs review"} onClick={() => mark(statusKey, progress[statusKey] === "Needs review" ? "Explored" : "Needs review")}>
            {progress[statusKey] === "Needs review" ? "Needs review" : "Review later"}
          </Button>
        </div></section>}
      </>}
      {tab === "Decisions" && <>
        {decisions.length ? decisions.map((decision) => <section className="inspector-section" key={decision.title}>
          <span className="evidence" data-evidence={decision.evidence}>{decision.evidence}</span>
          <h3 className="decision-heading">{decision.title}</h3><p>{decision.observation}</p>
          <dl className="decision-facts">
            <dt>Rationale</dt><dd>{decision.rationale}</dd>
            <dt>Advantages</dt><dd>{decision.advantage}</dd>
            <dt>Trade-offs</dt><dd>{decision.disadvantage}</dd>
            <dt>Alternative</dt><dd>{decision.alternative}</dd>
            <dt>Scalability</dt><dd>{decision.scale}</dd>
            <dt>Security</dt><dd>{decision.security}</dd>
          </dl>
          <button className="related-row source-row" onClick={() => onSource(decision.source)}><FileCode2 size={14} /><span>{decision.source.file}:{decision.source.line}</span><ArrowUpRight size={13} /></button>
        </section>) : <p className="muted">There is insufficient evidence for a decision at this level.</p>}
      </>}
      {tab === "Source" && <>
        {relevantFiles.length > 1 && <label className="source-select">Relevant files
          <select value={source?.file} onChange={(event) => onSource({ file: event.target.value, line: 1 })}>
            {source && !relevantFiles.some((entry) => entry.path === source.file) && <option value={source.file}>{source.file}</option>}
            {relevantFiles.map((entry) => <option key={entry.path} value={entry.path}>{entry.path}</option>)}
          </select>
        </label>}
        {file ? <>
          <p className="source-description">{file.description}</p>
          <Code file={file} line={source?.line} />
          {!!file.symbols.length && <section className="inspector-section"><h3>Exports and symbols</h3>
            {file.symbols.map((entry) => <button key={entry.name} className="related-row" onClick={() => onSelect(file.path + "#" + entry.name)}>
              <span>{entry.name}</span><small>L{entry.line}</small>
            </button>)}
          </section>}
          {!!(file.imports.length || file.packages.length) && <section className="inspector-section"><h3>Imports</h3>
            {file.imports.map((path) => <button key={path} className="related-row" onClick={() => onSelect(path)}><span>{path}</span><ArrowUpRight size={13} /></button>)}
            {file.packages.map((name) => <button key={name} className="related-row" onClick={() => onSelect("package:" + name)}><span>{name}</span><ArrowUpRight size={13} /></button>)}
          </section>}
        </> : <p className="muted">Choose a component or file to inspect its source.</p>}
      </>}
    </motion.div>
  </aside>;
}
