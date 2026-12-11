"""Project Phase 3 facts onto a four-level graph without inferring runtime topology."""

import re
from collections import defaultdict

from app.intelligence.graph import analyze
from app.intelligence.parser import identity
from app.intelligence.schema import Evidence
from app.schemas import SnapshotView
from app.visualization.database import entities
from app.visualization.flows import infer
from app.visualization.schema import Edge, Node, Visualization

AREAS = {
    "React": "Frontend",
    "Next.js": "Frontend",
    "Vue": "Frontend",
    "Express": "Backend",
    "FastAPI": "Backend",
    "Django": "Backend",
    "Flask": "Backend",
    "Redis": "Caching",
    "GitHub Actions": "CI/CD",
    "AVA": "Testing",
    "tsd": "Testing",
    "SQLAlchemy": "Database",
    "Prisma": "Database",
    "database": "Database",
    "authentication": "Authentication",
    "integration": "Integrations",
    "infrastructure": "Infrastructure",
}


def visualize(snapshot: SnapshotView) -> Visualization:
    report = analyze(snapshot)
    nodes = []
    links = defaultdict(dict)
    tables = list(entities(snapshot, report))
    flows = list(infer(snapshot, report))
    repo = snapshot.github_id
    paths = {f.path: f for f in report.files}
    modules = {}
    areas = defaultdict(dict)

    def link(source, target, kind, proofs, label=None):
        links[source, target, kind, label or kind].update(dict.fromkeys(proofs))

    def mark(area, proof):
        areas[area][proof] = None

    for file in report.files:
        proof = Evidence(path=file.path, start_line=1, end_line=1)
        modules.setdefault(file.module, []).append(proof)
        nodes.append(
            Node(
                id=file.id,
                kind="file",
                title=file.path.rsplit("/", 1)[-1],
                category=file.language,
                description=file.path + " · " + file.status,
                evidence=[proof],
            )
        )
        link(identity(repo, "module", file.module), file.id, "contains", [proof])
        if file.language in {
            "JavaScript",
            "TypeScript",
            "Python",
            "Java",
            "Go",
            "Rust",
        } and re.search(
            r"(^|/)(__tests__|tests?)/|(^|/)test_[^/]+\.py$|\.(spec|test)\.[jt]sx?$", file.path
        ):
            mark("Testing", proof)
    for folder, proofs in modules.items():
        nodes.append(
            Node(
                id=identity(repo, "module", folder),
                kind="module",
                title=folder if folder != "." else "Repository root",
                category="Module",
                description=f"{len(proofs)} indexed files",
                evidence=proofs,
            )
        )
    for tech in report.technologies:
        tid = identity(repo, "technology", tech.name)
        signals = {
            "referenced": tech.referenced,
            "configured": tech.configured,
            "declared": tech.declared,
        }
        nodes.append(
            Node(
                id=tid,
                kind="package",
                title=tech.name,
                category=tech.category,
                description=" · ".join(k for k, v in signals.items() if v),
                evidence=list(dict.fromkeys(tech.referenced + tech.configured + tech.declared)),
            )
        )
        area = AREAS.get(tech.name, AREAS.get(tech.category))
        for signal, proofs in signals.items():
            for proof in proofs:
                file = paths[proof.path]
                link(identity(repo, "module", file.module), tid, signal, [proof])
                link(tid, file.id, "evidenced by", [proof])
                if area and signal != "declared":
                    mark(area, proof)
                    link(identity(repo, "area", area), tid, "uses", [proof])
    for s in report.symbols:
        nodes.append(
            Node(
                id=s.id,
                kind="symbol",
                category=s.kind,
                title=s.name,
                description=f"{s.evidence.path}:{s.evidence.start_line}",
                evidence=[s.evidence],
            )
        )
        link(s.file_id, s.id, "defines", [s.evidence])
        if s.parent_id != s.file_id:
            link(s.parent_id, s.id, "contains", [s.evidence])
    for edge in report.file_dependencies:
        link(edge.source, edge.target, "imports", edge.evidence)
    for edge in report.module_dependencies:
        link(
            identity(repo, "module", edge.source),
            identity(repo, "module", edge.target),
            "imports",
            edge.evidence,
        )
    for call in report.calls:
        if call.target:
            link(call.source, call.target, "calls", [call.evidence])
    indexed = defaultdict(list)
    for table in tables:
        indexed[table.title].append(table)
        nodes.append(table)
        mark("Database", table.evidence[0])
        link(paths[table.evidence[0].path].id, table.id, "defines", table.evidence)
    for table in tables:
        for field in table.fields:
            if field.references:
                target, _, key = field.references.rpartition(".")
                options = indexed[target]
                if len(options) == 1 and any(f.name == key for f in options[0].fields):
                    link(
                        table.id,
                        options[0].id,
                        "foreign key",
                        [field.evidence],
                        field.name + " → " + key,
                    )
    for flow in flows:
        request = None
        route = None
        for step in flow.steps:
            if step.type == "request":
                request = step.evidence
                if flow.path.startswith(("https://", "http://")):
                    mark("External APIs", request)
            if step.type == "route":
                route = step.evidence
                mark("Backend", step.evidence)
                if request:
                    frontend = next(
                        (p for p in areas.get("Frontend", {}) if p.path == request.path), None
                    )
                    if frontend:
                        link(
                            identity(repo, "area", "Frontend"),
                            identity(repo, "area", "Backend"),
                            "requests",
                            [frontend, request, route],
                        )
                    link(
                        paths[request.path].id,
                        paths[step.evidence.path].id,
                        "requests",
                        [request, step.evidence],
                        flow.method + " " + flow.path,
                    )
            if step.type == "database" and route:
                mark("Database", step.evidence)
                link(
                    identity(repo, "area", "Backend"),
                    identity(repo, "area", "Database"),
                    "queries",
                    [route, step.evidence],
                )

    root = identity(repo, "application")
    if modules:
        nodes.append(
            Node(
                id=root,
                kind="architecture",
                title=snapshot.name,
                category="Application",
                description=f"{len(modules)} directories · {len(paths)} files",
                evidence=[p for group in modules.values() for p in group],
            )
        )
    for folder, proofs in modules.items():
        link(root, identity(repo, "module", folder), "contains", proofs)
    for area, proofs in sorted(areas.items()):
        aid = identity(repo, "area", area)
        count = len({p.path for p in proofs})
        nodes.append(
            Node(
                id=aid,
                kind="architecture",
                title=area,
                category=area,
                description=f"{count} supporting file{'s' if count != 1 else ''}",
                evidence=list(proofs),
            )
        )
        link(root, aid, "includes", proofs)
        for proof in proofs:
            link(aid, identity(repo, "module", paths[proof.path].module), "contains", [proof])
    edges = [
        Edge(
            id=identity(a, b, kind, label),
            source=a,
            target=b,
            type=kind,
            label=label,
            evidence=list(proofs),
        )
        for (a, b, kind, label), proofs in links.items()
    ]
    return Visualization(
        snapshot_id=snapshot.id,
        commit_sha=snapshot.commit_sha,
        nodes=nodes,
        edges=edges,
        flows=flows,
        unresolved_imports=sum(not r.target for r in report.imports),
        unresolved_calls=sum(not r.target for r in report.calls),
    )
