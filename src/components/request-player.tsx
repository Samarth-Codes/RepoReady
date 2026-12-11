"use client";

import { FileCode2, Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import type { RequestFlow, SourceReference } from "@/data/types";
import { Button } from "./ui/button";

interface PlayerProps {
  flow: RequestFlow;
  flows: RequestFlow[];
  index: number;
  playing: boolean;
  speed: number;
  onFlow: (id: string) => void;
  onIndex: (index: number) => void;
  onToggle: () => void;
  onReplay: () => void;
  onSpeed: (speed: number) => void;
  onSource: (reference: SourceReference) => void;
  simple?: boolean;
}

export function RequestPlayer({ flow, flows, index, playing, speed, onFlow, onIndex, onToggle, onReplay, onSpeed, onSource, simple }: PlayerProps) {
  const step = flow.steps[index];
  return <section className="request-player" aria-label="Simulated request playback">
    <div className="player-toolbar">
      <label className="sr-only" htmlFor="trace">Request scenario</label>
      <select id="trace" value={flow.id} onChange={(event) => onFlow(event.target.value)}>
        {flows.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
      <span className="subtle-pill">Simulated trace</span>
      <span className="trace-http"><b>{flow.method}</b> {flow.path} <b data-error={flow.status >= 400}>{flow.status}</b></span>
      <div className="play-controls">
        <Button size="icon" variant="ghost" aria-label="Previous step" title="Previous step" disabled={!index} onClick={() => onIndex(index - 1)}><SkipBack /></Button>
        <Button size="icon" aria-label={playing ? "Pause trace" : "Play trace"} title={playing ? "Pause trace" : "Play trace"} onClick={onToggle}>{playing ? <Pause /> : <Play />}</Button>
        <Button size="icon" variant="ghost" aria-label="Next step" title="Next step" disabled={index === flow.steps.length - 1} onClick={() => onIndex(index + 1)}><SkipForward /></Button>
        <Button size="icon" variant="ghost" aria-label="Replay trace" title="Replay trace" onClick={onReplay}><RotateCcw /></Button>
        <label className="sr-only" htmlFor="speed">Playback speed</label>
        <select id="speed" value={speed} onChange={(event) => onSpeed(Number(event.target.value))}>
          <option value={0.5}>0.5×</option><option value={1}>1×</option><option value={1.5}>1.5×</option><option value={2}>2×</option>
        </select>
      </div>
    </div>
    <div className="trace-slider">
      <input aria-label="Trace step" type="range" min={1} max={flow.steps.length} value={index + 1} onChange={(event) => onIndex(Number(event.target.value) - 1)} />
      <span>Step {index + 1} of {flow.steps.length}</span>
    </div>
    <div className="trace-step" aria-live={playing ? "off" : "polite"}>
      <div>
        <h3>{step.title}{step.status && <span data-error={step.status >= 400}>{step.status}</span>}</h3>
        <p>{step.explanation}</p>{!simple && <p className="trace-reason">{step.reason}</p>}
        <button className="text-control trace-source" title={step.source.file + ":" + step.source.line} onClick={() => onSource(step.source)}><FileCode2 size={14} /> {step.symbol} · L{step.source.line}</button>
      </div>
      {!simple && (step.request || step.response) && <div className="trace-payloads">
        {step.request && <div><span>Request</span><pre>{JSON.stringify(step.request, null, 2)}</pre></div>}
        {step.response && <div><span>Response</span><pre>{JSON.stringify(step.response, null, 2)}</pre></div>}
      </div>}
    </div>
  </section>;
}
