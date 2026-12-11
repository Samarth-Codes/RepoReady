"use client";

import { useState } from "react";
import { ArrowRight, Database, MoveRight } from "lucide-react";
import type { InteractiveVisualization } from "@/data/learning-model";
import { demo } from "@/data/repository";
import { TechnologyIcon } from "../technology";
import { Button } from "../ui/button";

export function LessonVisual({ visual }: { visual: InteractiveVisualization }) {
  const [index, setIndex] = useState(0);
  const [miss, setMiss] = useState(false);
  const steps = miss && visual.alternate ? visual.alternate : visual.steps;
  const step = steps[index];
  return <div className="lesson-visual">
    <div className="visual-heading"><h3>{visual.title}</h3>
      {visual.kind === "cache" && <div className="segmented" aria-label="Cache scenario">
        <button aria-pressed={!miss} onClick={() => { setMiss(false); setIndex(0); }}>Cache hit</button>
        <button aria-pressed={miss} onClick={() => { setMiss(true); setIndex(0); }}>Cache miss</button>
      </div>}
    </div>
    {visual.kind === "entities" && <div className="mini-erd" aria-label="Many issues belong to one user">
      {["table-issues", "table-users"].map((id, i) => {
        const table = demo.nodes.find((node) => node.id === id)!;
        return <div key={id} className="entity-branch">
          {i === 1 && <div className="erd-connector"><span>many to one</span><MoveRight size={34} /></div>}
          <div className="mini-table"><strong><Database size={14} /> {table.title}</strong>
            {table.fields?.map((field) => <div key={field.name} data-highlight={index === 1 && (field.name === "author_id" || (i === 1 && field.name === "id"))}>
              <span>{field.name}</span><small>{field.key ?? field.type}</small>
            </div>)}
          </div>
        </div>;
      })}
    </div>}
    <ol className="visual-steps" aria-label="Visualization steps">
      {steps.map((item, i) => {
        const node = demo.nodes.find((entry) => entry.id === item.node);
        return <li key={item.title}>
          <button aria-pressed={i === index} onClick={() => setIndex(i)}>{node ? <TechnologyIcon node={node} /> : <span>{i + 1}</span>}<span>{item.title}</span></button>
          {i < steps.length - 1 && <ArrowRight size={15} className="visual-arrow" />}
        </li>;
      })}
    </ol>
    <div className="visual-caption"><div aria-live="polite"><strong>Step {index + 1} of {steps.length}</strong><p>{step.detail}</p></div>
      <Button variant="outline" size="small" onClick={() => setIndex((index + 1) % steps.length)}>{index === steps.length - 1 ? "Restart" : "Next step"} <ArrowRight /></Button>
    </div>
  </div>;
}
