"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, ArrowUpRight, ChevronDown, ChevronRight, Database, GitBranch, GraduationCap, Layers3,
  Maximize, Minimize, Network, PanelRight, Search, SlidersHorizontal, X,
} from "lucide-react";
import type { ArchitectureNode, Repository, SourceReference } from "@/data/types";
import { Graph } from "./graph";
import { Inspector, type InspectorTab } from "./inspector";
import { Logo } from "./technology";
import { Button } from "./ui/button";
import { useStudy } from "./progress";

const views = [
  { id: "architecture", label: "Architecture", icon: Network },
  { id: "dependency", label: "Dependencies", icon: Layers3 },
  { id: "database", label: "Database", icon: Database },
  { id: "learning", label: "Learning", icon: GraduationCap },
] as const;
type Mode = typeof views[number]["id"];

function lineage(entries: ArchitectureNode[], id: string | null): ArchitectureNode[] {
  const entry = entries.find((node) => node.id === id);
  if (!entry) return [];
  return [...(entry.parent ? lineage(entries, entry.parent) : []), entry];
}

function relatedByPath(repository: Repository, path: string) {
  return repository.edges.filter((edge) => edge.source === path || edge.target === path);
}

export function Workspace({ repository }: { repository: Repository }) {
  const nodes = repository.nodes;
  const roots = useMemo(() => nodes.filter((entry) => entry.kind === "architecture"), [nodes]);
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    nodes.forEach(({ parent }) => { if (parent) result.set(parent, (result.get(parent) ?? 0) + 1); });
    return result;
  }, [nodes]);
  const shell = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const searchForm = useRef<HTMLFormElement>(null);
  const [mode, setMode] = useState<Mode>("architecture");
  const [scope, setScope] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(() => roots.find((entry) => entry.id === "backend")?.id ?? roots[0]?.id ?? null);
  const [tab, setTab] = useState<InspectorTab>("Overview");
  const [reference, setReference] = useState<SourceReference>();
  const [panel, setPanel] = useState(true);
  const [full, setFull] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [hidden, setHidden] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const progress = useStudy((state) => state.progress);
  const mark = useStudy((state) => state.mark);

  const node = nodes.find((entry) => entry.id === selected);
  const ancestors = lineage(nodes, selected).slice(0, -1);
  const breadcrumbs = lineage(nodes, scope);
  const queryText = query.trim().toLowerCase();
  const results = queryText ? nodes.filter((entry) => (entry.title + " " + entry.category + " " + (entry.source?.file ?? "")).toLowerCase().includes(queryText)).slice(0, 9) : [];
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        search.current?.focus();
      }
      if (event.key === "Escape") {
        setFull(false);
        setFiltersOpen(false);
        setSearchOpen(false);
      }
    };
    const fullscreen = () => setFull(document.fullscreenElement === shell.current);
    window.addEventListener("keydown", listener);
    document.addEventListener("fullscreenchange", fullscreen);
    return () => {
      window.removeEventListener("keydown", listener);
      document.removeEventListener("fullscreenchange", fullscreen);
    };
  }, []);

  const dependencySelection = mode === "dependency" ? selected : null;
  const graph = useMemo(() => {
    let entries: ArchitectureNode[];
    const relationships = repository.edges;
    if (mode === "database") entries = nodes.filter((entry) => entry.kind === "entity");
    else if (mode === "dependency") {
      const current = nodes.find((entry) => entry.id === dependencySelection) ?? roots[0];
      const files = nodes.filter((entry) => entry.kind === "file" && lineage(nodes, entry.id).some((item) => item.id === current?.id));
      const anchor = current?.kind === "symbol" ? current.parent : current?.id;
      const ids = new Set(files.length ? files.map((entry) => entry.id) : [anchor]);
      const focus = repository.edges.filter((edge) => ids.has(edge.source) || ids.has(edge.target));
      focus.forEach((edge) => { ids.add(edge.source); ids.add(edge.target); });
      entries = nodes.filter((entry) => ids.has(entry.id));
    } else {
      entries = scope ? nodes.filter((entry) => entry.parent === scope) : roots.filter((entry) => !hidden.includes(entry.id));
      if (scope) {
        const ids = new Set(entries.map((entry) => entry.id));
        const parent = nodes.find((entry) => entry.id === scope);
        if (parent?.kind === "module") {
          const imports = entries.flatMap((entry) => relatedByPath(repository, entry.id)).filter((edge) => ids.has(edge.source));
          const imported = new Set(imports.map((edge) => edge.target));
          entries = [...entries, ...nodes.filter((entry) => imported.has(entry.id) && !ids.has(entry.id))];
        }
      }
    }
    const ids = new Set(entries.map((entry) => entry.id));
    return { entries, relationships: relationships.filter((edge) => ids.has(edge.source) && ids.has(edge.target)) };
  }, [nodes, repository, mode, roots, dependencySelection, hidden, scope]);

  function select(id: string, reveal = false) {
    const entry = nodes.find((item) => item.id === id);
    if (!entry) return;
    const root = lineage(nodes, id)[0];
    const key = repository.id + ":" + root?.id;
    if (root?.kind === "architecture" && !progress[key]) mark(key, "Explored");
    setSelected(id);
    setPanel(true);
    setTab(entry.kind === "file" ? "Source" : "Overview");
    setReference(undefined);
    if (reveal || !graph.entries.some((item) => item.id === id)) {
      setMode(entry.kind === "entity" ? "database" : entry.kind === "package" ? "dependency" : "architecture");
      setScope(entry.parent ?? null);
      setHidden((items) => items.filter((item) => item !== root?.id));
    }
  }

  function expand(id: string) {
    if (!counts.get(id)) { select(id); return; }
    select(id);
    setScope(id);
    setMode("architecture");
  }

  function switchMode(next: Mode) {
    if (mode === next) return;
    setMode(next);
    setScope(null);
    setReference(undefined);
    setTab("Overview");
    if (next === "database") setSelected(nodes.find((entry) => entry.kind === "entity")?.id ?? null);
    if (next === "architecture" || next === "learning") {
      const root = lineage(nodes, selected)[0];
      setSelected(root?.kind === "architecture" ? root.id : roots[0]?.id ?? null);
    }
  }

  function showSource(next: SourceReference) {
    setPanel(true);
    setReference(next);
    setTab("Source");
    if (window.matchMedia("(max-width: 760px)").matches && !full) {
      requestAnimationFrame(() => shell.current?.querySelector(".inspector")?.scrollIntoView({ block: "nearest", behavior: "instant" }));
    }
  }

  function openResult(id: string) {
    select(id, true);
    setSearchOpen(false);
    setQuery("");
    search.current?.blur();
  }

  async function toggleFullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    if (full) { setFull(false); return; }
    try {
      if (shell.current?.requestFullscreen) await shell.current.requestFullscreen();
      else setFull(true);
    } catch { setFull(true); }
  }

  const statuses = Object.fromEntries(roots.map((entry) => [entry.id, progress[repository.id + ":" + entry.id] ?? "Unexplored"]));

  return <section id="workspace" ref={shell} className={"workspace" + (full ? " workspace-full" : "")} aria-label="Repository workspace">
    <div className="repo-toolbar">
      <div className="repo-identity"><span className="repo-glyph"><Logo name="github" size={18} /></span><div><strong>{repository.name}</strong><small>{repository.owner} / {repository.name}</small></div></div>
      <span className="branch-label"><GitBranch size={13} /> {repository.branch}</span>
      {repository.demo && <span className="demo-badge"><span /> Demo repository</span>}
      <div className="repo-tools">
        <form ref={searchForm} className="graph-search" onBlur={(event) => {
          if (!searchForm.current?.contains(event.relatedTarget)) setSearchOpen(false);
        }} onSubmit={(event) => { event.preventDefault(); if (results[0]) openResult(results[0].id); }}>
          <Search size={15} />
          <input ref={search} aria-label="Search repository" aria-controls={searchOpen && queryText ? "search-results" : undefined} placeholder="Search repository…" value={query}
            onFocus={() => setSearchOpen(true)} onChange={(event) => { setQuery(event.target.value); setSearchOpen(true); }} />
          <kbd>Ctrl K</kbd>
          {searchOpen && queryText && <div id="search-results" className="search-results">
            {results.length ? results.map((item) => <button key={item.id} type="button" onClick={() => openResult(item.id)}>
              <span>{item.title}<small>{item.source?.file ?? item.category}</small></span><ArrowUpRight size={13} />
            </button>) : <p>No matching technologies, modules, or files.</p>}
          </div>}
        </form>
      </div>
    </div>
    <div className="mode-bar">
      <select className="view-select" aria-label="Visualization view" value={mode} onChange={(event) => switchMode(event.target.value as Mode)}>
        {views.map((view) => <option key={view.id} value={view.id}>{view.label}</option>)}
      </select>
      <nav className="view-tabs" aria-label="Visualization views">
        {views.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-pressed={mode === id} onClick={() => switchMode(id)}><Icon size={15} /> {label}</button>)}
      </nav>
      <div className="workspace-actions">
        {(mode === "architecture" || mode === "learning") && !scope && <div className="filter-container">
          <Button variant="ghost" size="small" aria-label={hidden.length ? "Filter (" + hidden.length + ")" : "Filter"} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}><SlidersHorizontal /><span>Filter{hidden.length ? " (" + hidden.length + ")" : ""}</span><ChevronDown className="filter-chevron" /></Button>
          {filtersOpen && <div className="filter-menu">
            <div><strong>Categories</strong><button className="text-control" onClick={() => setHidden([])}>Reset</button></div>
            {roots.map((entry) => <label key={entry.id}><input type="checkbox" checked={!hidden.includes(entry.id)} onChange={() => setHidden((previous) => previous.includes(entry.id) ? previous.filter((id) => id !== entry.id) : [...previous, entry.id])} /> {entry.category}</label>)}
          </div>}
        </div>}
        <Button variant="ghost" size="icon" title={panel ? "Hide inspector" : "Show inspector"} aria-label={panel ? "Hide inspector" : "Show inspector"} onClick={() => setPanel(!panel)}><PanelRight /></Button>
        <Button variant="ghost" size="icon" title={full ? "Exit full screen" : "Full screen"} aria-label={full ? "Exit full screen" : "Full screen"} onClick={() => void toggleFullscreen()}>{full ? <Minimize /> : <Maximize />}</Button>
      </div>
    </div>
    <div className="workspace-body" data-panel={panel}>
      <div className="graph-column">
        <div className="graph-header">
          <nav className="breadcrumbs" aria-label="Architecture breadcrumbs">
            {breadcrumbs.length > 0 && <Button variant="ghost" size="icon" aria-label="Collapse current level" title="Collapse current level" onClick={() => setScope(breadcrumbs.at(-2)?.id ?? null)}><ArrowLeft /></Button>}
            <button onClick={() => { switchMode("architecture"); setScope(null); }}>Application</button>
            {breadcrumbs.map((crumb) => <span key={crumb.id}><ChevronRight size={13} /><button onClick={() => setScope(crumb.id)} aria-current={scope === crumb.id ? "location" : undefined}>{crumb.title}</button></span>)}
            {mode !== "architecture" && <span><ChevronRight size={13} /><strong>{views.find((view) => view.id === mode)?.label}</strong></span>}
          </nav>
          <span className="graph-count">{graph.entries.length} nodes <span>·</span> {graph.relationships.length} edges</span>
        </div>
        <Graph key={mode + ":" + scope + (mode === "dependency" ? selected : "")} entries={graph.entries} relationships={graph.relationships} selected={selected}
          counts={counts} statuses={mode === "learning" ? statuses : undefined}
          onSelect={(id) => select(id)} onExpand={expand} onClear={() => { setSelected(null); setReference(undefined); setTab("Overview"); }}
          refit={panel + ":" + full} />
        <div className="graph-footer">
          <span><span className="legend-dot" /> {mode === "learning" ? "Learning progress is saved on this device" : "Click to inspect · Double-click to expand"}</span>
          {selected && <span className="edge-legend"><span className="incoming-key" /> Incoming <span className="outgoing-key" /> Outgoing</span>}
          {hidden.length > 0 && (mode === "architecture" || mode === "learning") && !scope && <button className="text-control" onClick={() => setHidden([])}><X size={13} /> Clear filters</button>}
        </div>
      </div>
      {panel && <Inspector repository={repository} node={node} ancestors={ancestors} tab={tab} reference={reference}
        onTab={setTab} onClose={() => setPanel(false)} onSelect={(id) => select(id)}
        onExpand={expand} onSource={showSource} />}
    </div>
  </section>;
}
