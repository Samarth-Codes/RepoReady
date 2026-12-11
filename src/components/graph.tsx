"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dagre from "@dagrejs/dagre";
import {
  Background, BackgroundVariant, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider,
  useReactFlow, type Edge, type Node, type NodeChange, type NodeProps, type XYPosition,
} from "@xyflow/react";
import { ArrowUpRight, Focus, Map as MapIcon, Minus, Plus, RotateCcw } from "lucide-react";
import type { ArchitectureEdge, ArchitectureNode } from "@/data/types";
import { TechnologyIcon } from "./technology";
import { Button } from "./ui/button";

const cardWidth = 206;
const cardHeight = 109;
const entityHeight = 172;

function useMediaNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}

type CardData = {
  node: ArchitectureNode;
  selected: boolean;
  active: boolean;
  dimmed: boolean;
  incoming: boolean;
  outgoing: boolean;
  count: number;
  status?: string;
};
type CanvasNode = Node<CardData, "card">;

function GraphCard({ data }: NodeProps<CanvasNode>) {
  const { node, count, active, selected, dimmed, incoming, outgoing, status } = data;
  return <div className="graph-card" data-tone={node.technology.tone} data-selected={selected} data-active={active} data-dimmed={dimmed} data-incoming={incoming} data-outgoing={outgoing}>
    <Handle type="target" position={Position.Left} isConnectable={false} />
    <div className="card-title">
      <TechnologyIcon node={node} />
      <div><span>{node.category}</span><strong>{node.title}</strong></div>
      <ArrowUpRight className="card-arrow" size={13} />
    </div>
    {node.fields ? <div className="entity-fields">{node.fields.map((field) => <div key={field.name}><span>{field.name}</span><small>{field.key ?? field.type}</small></div>)}</div> :
      <><p>{node.description}</p><div className="card-meta">{status ?? (count ? count + " " + (node.kind === "architecture" ? "module" : node.kind === "module" ? "file" : "symbol") + (count === 1 ? "" : "s") : node.kind === "symbol" ? "Implementation" : node.technology.name)}</div></>}
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </div>;
}

const nodeTypes = { card: GraphCard };

interface GraphProps {
  entries: ArchitectureNode[];
  relationships: ArchitectureEdge[];
  layoutRelationships?: ArchitectureEdge[];
  selected: string | null;
  active?: string;
  currentEdge?: string;
  participants?: Set<string>;
  counts: Map<string, number>;
  statuses?: Record<string, string>;
  onSelect: (id: string) => void;
  onExpand: (id: string) => void;
  onClear: () => void;
  refit: string;
}

function Canvas({ entries, relationships, layoutRelationships = relationships, selected, active, currentEdge, participants, counts, statuses, onSelect, onExpand, onClear, refit }: GraphProps) {
  const { fitView, zoomIn, zoomOut, setCenter } = useReactFlow<CanvasNode>();
  const narrow = useMediaNarrow();
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState("");
  const [offsets, setOffsets] = useState<Record<string, XYPosition>>({});
  const [minimap, setMinimap] = useState(true);
  const [zoom, setZoom] = useState(100);
  const [ready, setReady] = useState(false);

  const positions = useMemo(() => {
    const graph = new dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
    graph.setGraph({ rankdir: "LR", nodesep: 23, ranksep: 78, ranker: "network-simplex" });
    entries.forEach((node) => graph.setNode(node.id, { width: cardWidth, height: node.fields ? entityHeight : cardHeight }));
    layoutRelationships.forEach((edge) => graph.setEdge(edge.source, edge.target));
    if (entries.length > 4 && layoutRelationships.length === 0) {
      const columns = Math.ceil(Math.sqrt(entries.length));
      return new Map(entries.map((entry, index) => [entry.id, {
        x: (index % columns) * (cardWidth + (entry.kind === "architecture" ? 78 : 38)),
        y: Math.floor(index / columns) * ((entry.fields ? entityHeight : cardHeight) + 28),
      }]));
    }
    dagre.layout(graph);
    return new Map(entries.map((node) => {
      const { x, y, width, height } = graph.node(node.id);
      return [node.id, { x: x - width / 2, y: y - height / 2 }];
    }));
  }, [entries, layoutRelationships]);

  const nodes: CanvasNode[] = entries.map((node) => ({
    id: node.id, type: "card", position: offsets[node.id] ?? positions.get(node.id)!, width: cardWidth, height: node.fields ? entityHeight : cardHeight,
    ariaLabel: node.category === node.title ? node.title : node.category + " — " + node.title,
    data: {
      node, count: counts.get(node.id) ?? 0, status: statuses?.[node.id],
      selected: node.id === selected, active: node.id === active,
      dimmed: !!participants && !participants.has(node.id),
      incoming: relationships.some((edge) => edge.source === node.id && edge.target === selected),
      outgoing: relationships.some((edge) => edge.target === node.id && edge.source === selected),
    },
  }));
  const edges: Edge[] = relationships.map((edge) => {
    const executing = currentEdge === edge.id;
    const incoming = edge.target === selected;
    const outgoing = edge.source === selected;
    const color = executing ? "var(--accent)" : incoming ? "var(--incoming)" : outgoing ? "var(--outgoing)" : "var(--edge)";
    return {
      ...edge, type: "smoothstep", animated: executing,
      style: { stroke: color, strokeWidth: executing ? 2.6 : 1.25, opacity: participants && !executing ? 0.55 : 1 },
      labelStyle: { fill: "var(--muted)", fontSize: 11.5, fontWeight: 550 },
      labelBgStyle: { fill: "var(--canvas)" }, labelBgPadding: [4, 3], labelBgBorderRadius: 4,
      markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color },
      zIndex: executing ? 5 : 0,
    };
  });

  useEffect(() => {
    if (!container.current) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize(Math.round(entry.contentRect.width) + "x" + Math.round(entry.contentRect.height));
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!ready || !size) return;
    const frame = requestAnimationFrame(() => {
      if (narrow && entries.length > 5) {
        const anchor = positions.get(entries.find((node) => node.kind === "architecture" && node.category === "Backend")?.id ?? entries[0].id);
        if (anchor) { void setCenter(anchor.x + cardWidth / 2, anchor.y + cardHeight / 2, { zoom: 0.74 }); return; }
      }
      void fitView({ padding: 0.18, maxZoom: 1.15, duration: 260 });
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, fitView, positions, refit, narrow, setCenter, entries, size]);

  function changePositions(changes: NodeChange<CanvasNode>[]) {
    for (const change of changes) {
      if (change.type === "position" && change.position) {
        const { id, position } = change;
        setOffsets((previous) => ({ ...previous, [id]: position }));
      }
    }
  }

  function reset() {
    setOffsets({});
    requestAnimationFrame(() => { void fitView({ padding: 0.18, maxZoom: 1.15, duration: 260 }); });
  }

  return <div ref={container} className="canvas" onKeyDownCapture={(event) => {
    const nodeId = (event.target as HTMLElement).closest<HTMLElement>(".react-flow__node")?.dataset.id;
    if (!nodeId || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.shiftKey) onExpand(nodeId);
    else onSelect(nodeId);
  }}>
    <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} colorMode="system" minZoom={0.16} maxZoom={2}
      fitView fitViewOptions={{ padding: 0.18, maxZoom: 1.15 }} onInit={() => setReady(true)}
      nodesConnectable={false} edgesFocusable={false} deleteKeyCode={null} zoomOnDoubleClick={false}
      onMove={(_, viewport) => setZoom(Math.round(viewport.zoom * 100))}
      onNodeDragStop={(_, item) => setOffsets((previous) => ({ ...previous, [item.id]: item.position }))}
      onNodesChange={changePositions} onNodeClick={(_, node) => onSelect(node.id)}
      onNodeDoubleClick={(_, node) => onExpand(node.id)} onPaneClick={onClear}>
      <Background variant={BackgroundVariant.Lines} gap={32} size={1} color="var(--sheet-grid)" />
      {minimap && !!entries.length && <MiniMap<CanvasNode> pannable zoomable position="bottom-left" style={{ width: narrow ? 85 : 123, height: narrow ? 54 : 70 }} nodeColor={(node) => "var(--" + node.data.node.technology.tone + "-ink)"}
        ariaLabel="Graph minimap" className="canvas-minimap" maskColor="var(--mini-mask)" />}
    </ReactFlow>
    {!entries.length && <div className="canvas-empty">No nodes match these filters.</div>}
    <div className="canvas-controls" aria-label="Graph navigation">
      <Button variant="ghost" size="icon" aria-label="Zoom out" title="Zoom out" onClick={() => void zoomOut({ duration: 160 })}><Minus /></Button>
      <output aria-label="Zoom level">{zoom}%</output>
      <Button variant="ghost" size="icon" aria-label="Zoom in" title="Zoom in" onClick={() => void zoomIn({ duration: 160 })}><Plus /></Button>
      <span />
      <Button variant="ghost" size="icon" aria-label="Fit graph" title="Fit graph" onClick={() => void fitView({ padding: 0.18, duration: 230 })}><Focus /></Button>
      <Button variant="ghost" size="icon" aria-label="Reset layout" title="Reset layout" onClick={reset}><RotateCcw /></Button>
      <Button variant="ghost" size="icon" aria-label="Show minimap" title="Toggle minimap" aria-pressed={minimap} onClick={() => setMinimap(!minimap)}><MapIcon /></Button>
    </div>
  </div>;
}

export function Graph(props: GraphProps) {
  return <ReactFlowProvider><Canvas {...props} /></ReactFlowProvider>;
}
