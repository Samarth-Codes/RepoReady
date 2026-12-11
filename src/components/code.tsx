"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import type { SourceFile } from "@/data/types";

let highlighter: Promise<HighlighterCore> | undefined;
function getHighlighter() {
  highlighter ??= createHighlighterCore({
    themes: [import("@shikijs/themes/github-dark"), import("@shikijs/themes/github-light")],
    langs: [
      import("@shikijs/langs/typescript"), import("@shikijs/langs/tsx"), import("@shikijs/langs/sql"),
      import("@shikijs/langs/yaml"), import("@shikijs/langs/nginx"), import("@shikijs/langs/markdown"),
    ],
    engine: createJavaScriptRegexEngine(),
  });
  return highlighter;
}

export function Code({ file, line = 1, length }: { file: SourceFile; line?: number; length?: number }) {
  const [highlighted, setHighlighted] = useState<{ path: string; lines: { content: string; htmlStyle?: Record<string, string> }[][] }>();
  const target = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let stale = false;
    void getHighlighter().then((engine) => {
      const result = engine.codeToTokens(file.code, {
        lang: file.language, themes: { light: "github-light", dark: "github-dark" }, defaultColor: false,
      });
      if (!stale) setHighlighted({ path: file.path, lines: result.tokens });
    }).catch(() => {});
    return () => { stale = true; };
  }, [file]);

  useEffect(() => {
    const element = target.current;
    const code = element?.closest("pre");
    if (code && element) code.scrollTop = Math.max(0, element.offsetTop - code.offsetTop - 60);
  }, [file, line]);

  const allLines = highlighted?.path === file.path ? highlighted.lines : file.code.split("\n").map((content) => [{ content, htmlStyle: undefined }]);
  const first = length ? line - 1 : 0;
  const lines = length ? allLines.slice(first, first + length) : allLines;
  return <>
    <div className="code-heading">
      <span title={file.path}>{file.path}</span>
      <a href={file.githubUrl ? file.githubUrl + "#L" + line : "/trackline-source/" + file.path + ".txt"} target="_blank" rel="noreferrer">
        {file.githubUrl ? "Open on GitHub" : "Open demo source"} <ExternalLink size={12} />
      </a>
    </div>
    <pre className="code-block" tabIndex={0} aria-label={"Source code for " + file.path}><code>{lines.map((tokens, index) =>
      <span key={index} className={first + index + 1 === line ? "code-line target-line" : "code-line"} ref={first + index + 1 === line ? target : undefined}>
        <span className="line-number" aria-hidden="true">{first + index + 1}</span>{tokens.map((token, tokenIndex) => <span key={tokenIndex} style={token.htmlStyle}>{token.content}</span>)}
      </span>,
    )}</code></pre>
  </>;
}
