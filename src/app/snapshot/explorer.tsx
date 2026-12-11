"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ArrowUpRight, Search } from "lucide-react";
import { Graph } from "@/components/graph";
import "./explorer.css";
import { asCard, loadVisualizations, type Proof, type VisualReport } from "@/data/visualizations";

type OpenSource = (proof: Proof) => void;
const levels = ["Architecture", "Technologies & modules", "Dependencies", "Functions & classes", "Database", "Request flows"];
const levelOf = { architecture: 0, module: 1, package: 1, file: 2, symbol: 3, entity: 4 };
const pageSize = 30;
const overviewOrder = ["Application", "Frontend", "Backend", "Database"];
const grid: [] = [];

function SourceLink({ proof, open }: { proof: Proof; open: OpenSource }) {
  return <button className="proof" onClick={() => open(proof)}>
    {proof.path}:{proof.start_line}{proof.end_line !== proof.start_line && "–" + proof.end_line}
    <ArrowUpRight size={13} aria-hidden />
  </button>;
}

function Flows({ flows, open }: { flows: VisualReport["flows"]; open: OpenSource }) {
  const [index, setIndex] = useState(0);
  const flow = flows[index];
  if (!flow) return <p className="map-message">No supported HTTP requests or routes found in this snapshot.</p>;
  return <div className="real-flows">
    <aside aria-label="Detected workflows">{flows.map((item, i) =>
      <button key={item.id} aria-pressed={i === index} onClick={() => setIndex(i)}>
        <strong>{item.method}</strong> {item.path}<small>{item.steps[0].evidence.path}:{item.steps[0].evidence.start_line}</small>
      </button>)}</aside>
    <article>
      <span className="sheet-label">Statically inferred · {flow.partial ? "Partial flow" : "Matched request"}</span>
      <h2>{flow.method} {flow.path}</h2>
      <p>Source order only. Response branches are possible outcomes, not a runtime trace.</p>
      <ol>{flow.steps.map((step) => <li key={step.id} data-branch={step.branch}>
        <strong>{step.type}{step.branch !== "main" && " · " + step.branch}</strong>
        <span>{step.label}</span><SourceLink proof={step.evidence} open={open} />
      </li>)}</ol>
    </article>
  </div>;
}

function MapPanel({ report, open }: { report: VisualReport; open: OpenSource }) {
  const [level, setLevel] = useState(0);
  const [selected, setSelected] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const lookup = useMemo(() => new Map(report.nodes.map((node) => [node.id, node])), [report]);
  const candidates = useMemo(() => {
    const filtered = report.nodes.filter((node) =>
      levelOf[node.kind] === level && (node.title + " " + node.description).toLowerCase().includes(query.trim().toLowerCase()));
    const rank = (category: string) => overviewOrder.includes(category) ? overviewOrder.indexOf(category) : 4;
    return level === 0 ? filtered.sort((a,b) => rank(a.category) - rank(b.category)) : filtered;
  },
  [report, level, query]);
  const cards = useMemo(() => candidates.slice(page * pageSize, (page + 1) * pageSize).map(asCard), [candidates, page]);
  const current = lookup.get(selected || cards[0]?.id);
  const visibleEdges = useMemo(() => {
    const ids = new Set(cards.map((card) => card.id));
    return report.edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target) &&
      !(cards.length > 5 && edge.type === "includes"));
  }, [cards, report]);
  const relations = report.edges.filter((edge) => edge.source === current?.id || edge.target === current?.id);
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const edge of report.edges) {
      if (["contains", "defines"].includes(edge.type)) result.set(edge.source, (result.get(edge.source) ?? 0) + 1);
    }
    return result;
  }, [report]);
  function navigate(next: number, id = "") {
    const index = id && next !== 0 ? report.nodes.filter((node) => levelOf[node.kind] === next).findIndex((node) => node.id === id) : 0;
    setLevel(next);
    setPage(Math.floor(Math.max(0, index) / pageSize));
    setSelected(id);
    setQuery("");
  }
  function visit(id: string) {
    const item = lookup.get(id);
    if (item) navigate(levelOf[item.kind], id);
  }
  function expand(id: string) {
    const child = report.edges.find((edge) => edge.source === id && ["contains", "defines", "evidenced by"].includes(edge.type));
    if (child) visit(child.target);
    else if (lookup.get(id)) open(lookup.get(id)!.evidence[0]);
  }
  return <>
    <nav className="map-levels" aria-label="Explore repository">
      {levels.map((name, i) => <button key={name} aria-pressed={level === i} onClick={() => navigate(i)}>{name}</button>)}
    </nav>
    {level === 5 ? <Flows flows={report.flows} open={open} /> : <>
      <div className="map-tools">
        <label><Search size={15} /><input type="search" value={query} aria-label="Find a graph node" placeholder="Find a node"
          onChange={(event) => { setQuery(event.target.value); setPage(0); setSelected(""); }} /></label>
        <span>{candidates.length} {level === 4 ? "tables" : "nodes"} · {visibleEdges.length} visible links</span>
        {candidates.length > pageSize && <div>
          <button disabled={!page} onClick={() => {setPage(page - 1); setSelected("");}}>Previous</button>
          {page + 1} / {Math.ceil(candidates.length / pageSize)}
          <button disabled={(page + 1) * pageSize >= candidates.length} onClick={() => {setPage(page + 1); setSelected("");}}>Next</button>
        </div>}
      </div>
      {!current ? <p className="map-message">{query ? "No matching nodes." : level === 4 ?
        "No supported table declarations found in this snapshot." : "No supported nodes found at this level."}</p> :
      <div className="real-canvas">
        <Graph entries={cards} relationships={visibleEdges} counts={counts} selected={current.id}
          layoutRelationships={level === 0 && cards.length > 5 ? grid : visibleEdges}
          onSelect={setSelected} onClear={() => setSelected("")} onExpand={expand} refit={String(level)} />
        <aside aria-label="Node details" key={current.id}>
          <span className="sheet-label">{current.category}</span>
          <h2>{current.title}</h2><p>{current.description}</p>
          {current.fields && <><h3>Fields</h3>{current.fields.map((field, i) =>
            <button className="real-field" key={i} onClick={() => open(field.evidence)}>
              {field.name} · {field.type}{field.primary && " · PK"}{field.references && " → " + field.references}
            </button>)}</>}
          {!!relations.length && <><h3>Connections</h3>
            {relations.map((edge) => {
              const outgoing = edge.source === current.id;
              const other = lookup.get(outgoing ? edge.target : edge.source);
              return other && <div className="real-link" key={edge.id}>
                <button onClick={() => visit(other.id)}><span>{outgoing ? edge.label : "← " + edge.label} · {other.kind}</span>
                  <strong>{other.title} <ArrowRight size={13} /></strong></button>
                <details><summary>Evidence ({edge.evidence.length})</summary>
                  {edge.evidence.map((proof, i) => <SourceLink key={i} proof={proof} open={open} />)}
                </details>
              </div>;
            })}</>}
          <h3>Source references</h3>
          {current.evidence.map((proof, i) => <SourceLink key={i} proof={proof} open={open} />)}
        </aside>
      </div>}
      <p className="map-caption">Select a node to inspect its connections. Double-click to open its first child or source.
        {" "}{report.unresolved_imports} unresolved imports · {report.unresolved_calls} unresolved calls.</p>
    </>}
  </>;
}

export function Explorer({ id, commit, open }: { id: string; commit: string; open: OpenSource }) {
  const [report, setReport] = useState<VisualReport>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void loadVisualizations(id, commit, controller.signal).then(setReport).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [id, commit, retry]);
  return <section className="real-map" aria-label="Repository visualizations">
    {report ? <MapPanel report={report} open={open} /> : <div className="map-message" role="status">
      {failed ? <>Architecture analysis unavailable. Indexed files are still available.{" "}
        <button onClick={() => { setFailed(false); setRetry(retry + 1); }}>Retry</button></> : "Mapping repository evidence…"}
    </div>}
  </section>;
}
