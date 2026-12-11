"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Braces, Code2, Network, Route } from "lucide-react";
import { demo } from "@/data/repository";
import type { ArchitectureEdge, RequestFlow } from "@/data/types";
import { architectureNodes, chapterForNode, repoPath } from "@/data/learning";
import { sourceFile } from "@/data/files";
import { Graph } from "../graph";
import { Code } from "../code";
import { RequestPlayer } from "../request-player";
import { useStudy } from "../progress";
import { PageHeading } from "./shell";
import { TechnologyIcon } from "../technology";

const statuses: Record<string, string> = { login: "Sign in", register: "Create an account", dashboard: "Read issue lists", create: "Write an issue", external: "Fetch available labels", authorize: "Check editor permissions", hit: "Reuse a cached list", miss: "Load a fresh issue list", invalid: "Trace a failed login" };

export function FlowLibrary() {
  return <>
    <PageHeading title="Visual playground" description="Follow one simulated request across Trackline. Step through the handoffs, inspect the payloads, and see what happens when a request fails." />
    <div className="flow-list">
      <div className="flow-row flow-index-header" aria-hidden="true"><span /><span>Request</span><span>Endpoint</span><span>Status</span><span>Steps</span></div>
      {demo.flows.map((flow, index) => <Link className="flow-row" key={flow.id} href={repoPath + "/flows/" + flow.id}>
        <span className="flow-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
        <span className="flow-row-title"><strong>{flow.title}</strong><small>{statuses[flow.id]}</small></span>
        <span className="flow-route"><strong>{flow.method}</strong> {flow.path}</span>
        <span className="flow-status" data-error={flow.status >= 400}>{flow.status}</span>
        <small className="flow-count">{flow.steps.length} steps</small><ArrowRight size={17} />
      </Link>)}
    </div>
  </>;
}

const countMap = new Map<string, number>();

export function FlowPage({ flow }: { flow: RequestFlow }) {
  const router = useRouter();
  const depth = useStudy((state) => state.depth);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [view, setView] = useState<"sequence" | "architecture">("sequence");
  const [source, setSource] = useState(false);
  const timeline = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const step = flow.steps[index];
  const participantIds = useMemo(() => [...new Set(flow.steps.map((entry) => entry.node))], [flow]);
  const participants = useMemo(() => new Set(participantIds), [participantIds]);
  const nodes = useMemo(() => architectureNodes.filter((entry) => participants.has(entry.id)), [participants]);
  const baseEdges = useMemo(() => demo.edges.filter((edge) => participants.has(edge.source) && participants.has(edge.target)), [participants]);
  const relationships = useMemo(() => {
    const edges = new Map<string, ArchitectureEdge>();
    flow.steps.forEach((item, i) => {
      const previous = flow.steps[i - 1]?.node;
      if (previous && previous !== item.node) {
        const id = previous + ">" + item.node;
        edges.set(id, { id, source: previous, target: item.node, label: "" });
      }
    });
    return [...edges.values()];
  }, [flow]);
  const previousNode = flow.steps[index - 1]?.node;
  const activeEdge = previousNode && previousNode !== step.node ? previousNode + ">" + step.node : undefined;
  const file = sourceFile(step.source.file);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => {
      if (index >= flow.steps.length - 2) setPlaying(false);
      setIndex((value) => Math.min(value + 1, flow.steps.length - 1));
    }, 1500 / speed);
    return () => window.clearTimeout(timer);
  }, [playing, index, speed, flow]);

  useEffect(() => {
    const container = timeline.current;
    const active = container?.querySelector<HTMLElement>("[aria-current=step]");
    if (!container || !active) return;
    const bounds = container.getBoundingClientRect();
    const stepBounds = active.getBoundingClientRect();
    if (stepBounds.bottom > bounds.bottom) container.scrollTop += stepBounds.bottom - bounds.bottom + 7;
    else if (stepBounds.top < bounds.top) container.scrollTop -= bounds.top - stepBounds.top + 7;
  }, [index, view]);

  function goToStep(next: number) { setPlaying(false); setIndex(next); }

  return <>
    <Link className="page-back" href={repoPath + "/flows"}><ArrowLeft size={15} /> Visual playground</Link>
    <PageHeading title={flow.title} description={statuses[flow.id] + " by following the simulated request step by step."}>
      {flow.id === "login" && <Link className="text-control" href={repoPath + "/flows/invalid"}>See the 401 failure path <ArrowRight size={15} /></Link>}
      {flow.id === "invalid" && <Link className="text-control" href={repoPath + "/flows/login"}>See the successful login <ArrowRight size={15} /></Link>}
      {(flow.id === "hit" || flow.id === "miss") && <Link className="text-control" href={repoPath + "/flows/" + (flow.id === "hit" ? "miss" : "hit")}>Compare the cache {flow.id === "hit" ? "miss" : "hit"} <ArrowRight size={15} /></Link>}
    </PageHeading>
    <div className="playground">
      <div className="playground-heading"><div className="segmented" aria-label="Request visualization">
        <button aria-pressed={view === "sequence"} onClick={() => setView("sequence")}><Route size={15} /> Sequence</button>
        <button aria-pressed={view === "architecture"} onClick={() => setView("architecture")}><Network size={15} /> Architecture</button>
      </div><span className="sheet-label">Simulated trace</span></div>
      {view === "sequence" ? <div className="sequence-canvas" role="region" aria-label="Scrollable request lanes" tabIndex={0}>
        <div className="sequence-timeline" style={{ minWidth: Math.max(320, participantIds.length * 104) }}>
        <div className="sequence-lanes" style={{ gridTemplateColumns: "repeat(" + participantIds.length + ", minmax(0, 1fr))" }}>
          {participantIds.map((id) => {
            const node = nodes.find((entry) => entry.id === id);
            return node && <Link key={id} href={chapterForNode(id)} data-active={id === step.node}><TechnologyIcon node={node} /><span>{node.category}</span></Link>;
          })}
        </div>
        <div className="sequence-scroll" ref={timeline} tabIndex={0} role="region" aria-label="Request sequence diagram">
          <ol className="sequence-lines" style={{ gridTemplateColumns: "repeat(" + participantIds.length + ", minmax(92px, 1fr))" }}>
            {flow.steps.map((entry, i) => {
              const current = participantIds.indexOf(entry.node);
              const previous = i ? participantIds.indexOf(flow.steps[i - 1].node) : current;
              return <li key={entry.title + i} className="sequence-row" data-active={i === index} style={{ gridRow: i + 1, gridColumn: (Math.min(previous, current) + 1) + " / span " + (Math.abs(previous - current) + 1) }}
                data-direction={current === previous ? "local" : current < previous ? "back" : "forward"}>
                <button title={(nodes.find((node) => node.id === flow.steps[Math.max(0, i - 1)].node)?.category ?? "") + " → " + (nodes.find((node) => node.id === entry.node)?.category ?? "")} onClick={() => goToStep(i)} aria-current={i === index ? "step" : undefined}><span>{i + 1}</span><strong>{entry.title}</strong></button>
              </li>;
            })}
          </ol>
        </div>
        </div>
      </div> : <div className="flow-graph">
        <Graph entries={nodes} relationships={relationships} layoutRelationships={baseEdges} selected={selected} counts={countMap} active={step.node} currentEdge={activeEdge}
          onSelect={setSelected} onExpand={(id) => router.push(chapterForNode(id))} onClear={() => setSelected(null)} refit={flow.id} />
        {selected && <Link className="lesson-related" href={chapterForNode(selected)}>Open {nodes.find((node) => node.id === selected)?.category} chapter <ArrowRight size={14} /></Link>}
      </div>}
      <RequestPlayer flow={flow} flows={demo.flows} index={index} playing={playing} speed={speed} simple={depth === "Beginner"}
        onFlow={(id) => router.push(repoPath + "/flows/" + id)} onIndex={goToStep}
        onToggle={() => { if (!playing && index === flow.steps.length - 1) setIndex(0); setPlaying(!playing); }}
        onReplay={() => { setIndex(0); setPlaying(true); }} onSpeed={setSpeed} onSource={() => setSource(!source)} />
    </div>
    <div className="flow-details">
      {depth === "Beginner" && <details className="course-details"><summary><Braces size={16} /> Request details and engineering rationale</summary><p>{step.reason}</p>
        {(step.request || step.response) && <div className="trace-payloads">{step.request && <div><span>Request</span><pre>{JSON.stringify(step.request, null, 2)}</pre></div>}
          {step.response && <div><span>Response</span><pre>{JSON.stringify(step.response, null, 2)}</pre></div>}</div>}
      </details>}
      {file && (source || depth === "Technical") && <section className="source-excerpt"><h2><Code2 size={18} /> Source for this step</h2><Code file={file} line={step.source.line} length={8} /></section>}
    </div>
  </>;
}
