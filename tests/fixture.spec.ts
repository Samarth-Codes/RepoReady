import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { demo } from "../src/data/repository";
import { chapters, revisionNotes } from "../src/data/learning";

test("the architecture, source references, and trace payloads agree with the demo fixture", () => {
  const ids = new Set(demo.nodes.map((node) => node.id));
  const files = new Map(demo.files.map((file) => [file.path, file]));
  const chapterIds = new Set(chapters.map((chapter) => chapter.id));
  for (const chapter of chapters) {
    if (chapter.component) expect(ids.has(chapter.component)).toBeTruthy();
    for (const prerequisite of chapter.prerequisites) expect(chapterIds.has(prerequisite)).toBeTruthy();
    if (chapter.flow) expect(demo.flows.some((flow) => flow.id === chapter.flow)).toBeTruthy();
    for (const lesson of [chapter, ...chapter.modules]) {
      expect(lesson.check.choices[lesson.check.answer], lesson.id).toBeDefined();
      if (lesson.source) expect(files.get(lesson.source.file)?.code.split("\n")[lesson.source.line - 1], lesson.id).toBeDefined();
    }
  }
  for (const note of revisionNotes) expect(chapterIds.has(note.chapter)).toBeTruthy();
  expect(ids.size).toBe(demo.nodes.length);
  for (const edge of demo.edges) {
    expect(ids.has(edge.source), edge.id).toBeTruthy();
    expect(ids.has(edge.target), edge.id).toBeTruthy();
  }
  for (const node of demo.nodes) {
    if (node.parent) expect(ids.has(node.parent), node.id).toBeTruthy();
    if (node.source) expect(files.has(node.source.file), node.id).toBeTruthy();
  }
  for (const file of demo.files) {
    expect(readFileSync("public/trackline-source/" + file.path + ".txt", "utf8").replace(/\r\n/g, "\n").trimEnd()).toBe(file.code.trimEnd());
    for (const symbol of file.symbols) expect(file.code.split("\n")[symbol.line - 1]).toContain(symbol.name);
  }
  for (const flow of demo.flows) {
    expect(flow.steps.some((step) => step.status === flow.status)).toBeTruthy();
    for (const step of flow.steps) {
      const file = files.get(step.source.file);
      expect(file?.code.split("\n")[step.source.line - 1], step.title).toBeDefined();
      expect(file?.symbols.some((symbol) => symbol.name === step.symbol), step.title).toBeTruthy();
      expect(ids.has(step.node), step.title).toBeTruthy();
    }
  }
});
