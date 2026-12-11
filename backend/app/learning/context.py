"""Build an ordered syllabus and bounded evidence packets from verified graph edges."""

import re

from app.intelligence.schema import Evidence
from app.learning.schema import Chapter, Context, Fact, Goal, Roadmap
from app.services.files import redact
from app.visualization.graph import visualize

INJECTION = re.compile(
    r"ignore (?:all |any )?(?:prior|previous)|system prompt|developer message|"
    r"reveal (?:your |the )?(?:secret|key)|<\s*/?(?:system|assistant|tool)\b|"
    r"override instructions|disregard (?:all |the )?instructions",
    re.I,
)


def clean(value, limit=100):
    value = redact(value)
    return "[filtered]" if INJECTION.search(value) else value[:limit]


def label(value):
    return clean(value, 64).replace("<", "‹").replace(">", "›")


class Course:
    def __init__(self, snapshot, provider, graph=None):
        self.snapshot = snapshot
        self.files = {f.path: f for f in snapshot.files}
        graph = graph or visualize(snapshot)
        self.flows = graph.flows
        self.nodes = {n.id: n for n in graph.nodes}
        self.edges = graph.edges
        self.chapters = {}
        # Prefer executable code over directories of metadata or declarations alone.
        order = {
            "Application": 0,
            "Frontend": 1,
            "Backend": 2,
            "Database": 3,
            "Testing": 5,
            "CI/CD": 6,
        }
        areas = sorted(
            (n for n in graph.nodes if n.kind == "architecture"),
            key=lambda n: order.get(n.category, 4),
        )
        code = [
            n
            for n in graph.nodes
            if n.kind == "file" and self.files[n.evidence[0].path].category == "source"
        ]
        code.sort(
            key=lambda n: (
                "test" in n.description.lower() or "bench" in n.description.lower(),
                n.description,
            )
        )
        choices = areas[:1] + code[:2] + areas[1:]
        if len(choices) < 3:
            choices.extend(n for n in graph.nodes if n.kind == "package")
        for n in choices[:14]:
            title_text = label(n.title)
            if n.kind == "file":
                title_text = clean(n.evidence[0].path, 180)
            title = "Read " + title_text if n.kind == "file" else title_text
            if n.category == "Application":
                title = "How " + title_text + " is organized"
            related = self.related(n)
            if not related:
                continue
            e = related[0]
            fact = self.describe(e)
            previous = list(self.chapters)[:1]
            chapter = Chapter(
                id=n.id,
                title=title,
                prerequisites=previous,
                objectives=[
                    f"Trace how {fact.source} {fact.relationship} {fact.target}.",
                    f"Locate the supporting evidence in {e.evidence[0].path}.",
                ],
                evidence=e.evidence[0],
            )
            self.chapters[n.id] = (chapter, related)
        self.roadmap = Roadmap(
            snapshot_id=snapshot.id,
            commit_sha=snapshot.commit_sha,
            repository=f"{snapshot.owner}/{snapshot.name}",
            provider=provider,
            chapters=[c for c, _ in self.chapters.values()],
        )

    def related(self, node):
        paths = {p.path for p in node.evidence}

        def priority(edge):
            if node.kind == "file":
                return {"defines": 0, "imports": 1, "calls": 2}.get(edge.type, 3)
            if node.category == "Application":
                return {"contains": 0, "imports": 1, "defines": 2, "uses": 3}.get(edge.type, 4)
            return {
                "uses": 0,
                "queries": 1,
                "requests": 1,
                "defines": 2,
                "imports": 3,
                "calls": 4,
            }.get(edge.type, 5)

        direct = [e for e in self.edges if e.source == node.id]
        nearby = [
            e
            for e in self.edges
            if e.evidence[0].path in paths
            and e.source != node.id
            and e.type
            in {
                "defines",
                "imports",
                "calls",
                "uses",
                "requests",
                "foreign key",
                "referenced",
                "configured",
                "declared",
                "evidenced by",
                "contains",
            }
        ]
        selected = []
        for edge in sorted(direct, key=priority) + sorted(nearby, key=priority):
            if edge.type in {x.type for x in selected}:
                continue
            selected.append(edge)
            if len(selected) == 5:
                break
        return selected or [e for e in self.edges if e.target == node.id][:1]

    def describe(self, edge):
        a, b = self.nodes[edge.source], self.nodes[edge.target]
        proof = edge.evidence[0]
        return Fact(
            source=label(a.title),
            relationship=edge.type,
            target=label(b.title),
            evidence=proof,
            excerpt="",
        )

    def context(self, chapter_id: str, goal: Goal):
        chapter, edges = self.chapters[chapter_id]
        facts = {}
        remaining = 1600
        available = {}
        for i, edge in enumerate(edges):
            fact = self.describe(edge)
            ref = fact.evidence
            file = self.files[ref.path]
            lines = file.content.split("\n")
            if not 1 <= ref.start_line <= ref.end_line <= len(lines):
                raise ValueError("Invalid graph evidence")
            end = min(ref.end_line, ref.start_line + 5)
            excerpt = "\n".join(lines[ref.start_line - 1 : end])
            # Withhold at least half of every file, even in a one-file snapshot.
            allowance = min(400, remaining, available.setdefault(file.path, len(file.content) // 2))
            fact.excerpt = clean(excerpt, allowance)
            available[file.path] -= len(fact.excerpt)
            remaining -= len(fact.excerpt)
            fact.evidence = Evidence(
                path=ref.path,
                start_line=ref.start_line,
                end_line=ref.start_line + fact.excerpt.count("\n"),
            )
            facts[f"E{i + 1}"] = fact
        return Context(chapter=chapter, goal=goal, facts=facts)

    def documentation(self, context):
        # Documentation is quoted verbatim in the UI and never used as an instruction.
        anchor = context.facts["E1"].target
        if len(anchor) < 3 or anchor in {"Repository root", "<anonymous>", "[filtered]"}:
            return None
        for f in self.files.values():
            if f.category != "documentation":
                continue
            for i, line in enumerate(f.content.split("\n"), 1):
                if (
                    len(line) <= 350
                    and anchor.casefold() in line.casefold()
                    and re.search(r"\b(?:because|in order to|so that)\b", line, re.I)
                    and clean(line, 350) == line
                ):
                    return Fact(
                        source="Documentation",
                        relationship="mentions",
                        target=anchor,
                        excerpt=line,
                        evidence=Evidence(path=f.path, start_line=i, end_line=i),
                    )
        return None
