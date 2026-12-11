"""Resolve only snapshot-local edges. Never consult the host filesystem."""

import posixpath
from collections import defaultdict

import networkx as nx

from app.intelligence.parser import Facts, parse
from app.intelligence.schema import Call, Dependency, Intelligence
from app.intelligence.technologies import detect
from app.schemas import SnapshotView


def resolve(files, source, ref):
    module = ref.module
    if not module:
        ref.unresolved = "dynamic"
        return
    folder = posixpath.dirname(source.path)
    if source.language == "Python":
        dots = len(module) - len(module.lstrip("."))
        base = module[dots:].replace(".", "/")
        roots = [posixpath.join(folder, *[".."] * (dots - 1))] if dots else ["", "src"]
        candidates = []
        for root in roots:
            prefix = posixpath.normpath(posixpath.join(root, base))
            if ref.name not in {"", "*"}:
                sub = posixpath.normpath(posixpath.join(prefix, ref.name))
                candidates.extend([sub + ".py", sub + "/__init__.py"])
            candidates.extend([prefix + ".py", prefix + "/__init__.py"])
        external = not dots
    else:
        if not module.startswith(("./", "../")):
            ref.unresolved = "external"
            return
        base = posixpath.normpath(posixpath.join(folder, module))
        candidates = [base]
        if base.endswith(".js"):
            candidates.extend([base[:-3] + ext for ext in (".ts", ".tsx")])
        for ext in (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".json"):
            candidates.extend([base + ext, posixpath.join(base, "index" + ext)])
        external = False
    matches = [path for path in dict.fromkeys(candidates) if path in files]
    if matches:
        if source.language != "Python" and base in matches:
            ref.target = files[base].id
        elif len(matches) == 1:
            ref.target = files[matches[0]].id
        elif (
            source.language == "Python"
            and len(matches) == 2
            and matches[1].endswith("/__init__.py")
            and posixpath.dirname(matches[0]) == posixpath.dirname(matches[1])
        ):
            ref.target = files[matches[0]].id
        else:
            ref.unresolved = "ambiguous"
        return
    ref.unresolved = "external" if external else "missing"


def connect(graph, source, target, proof):
    if not graph.has_edge(source, target):
        graph.add_edge(source, target, proof={})
    graph[source][target]["proof"][proof] = None


def edges(graph):
    return [
        Dependency(source=a, target=b, evidence=list(data["proof"]))
        for a, b, data in sorted(graph.edges(data=True))
    ]


def unique(items):
    return items[0] if len(items) == 1 else None


def link(facts: list[Facts], report: Intelligence):
    paths = {f.path: f for f in report.files}
    files = {f.id: f for f in report.files}
    symbols = {s.id: s for s in report.symbols}
    definitions = defaultdict(list)
    bindings = defaultdict(list)
    exports = defaultdict(list)
    shadow = set().union(*(f.shadow for f in facts))
    graph = nx.DiGraph()
    modules = nx.DiGraph()
    for s in report.symbols:
        definitions[s.parent_id, s.name].append(s.id)
    # Locally defined require() functions are ordinary calls, not package evidence.
    require_scopes = {scope for scope, name in shadow | set(definitions) if name == "require"}
    require_scopes.update(ref.scope for ref in report.imports if ref.alias == "require")

    def shadowed_require(ref):
        if ref.loader != "require":
            return False
        scope = ref.scope
        while scope not in require_scopes:
            if scope not in symbols:
                return False
            scope = symbols[scope].parent_id
        return True

    imports = []
    seen = set()
    for ref in report.imports:
        if not shadowed_require(ref):
            imports.append(ref)
        elif (ref.scope, ref.evidence) not in seen:
            seen.add((ref.scope, ref.evidence))
            report.calls.append(Call(source=ref.scope, expression="require", evidence=ref.evidence))
    report.imports = imports
    for item in report.exports:
        if not item.unresolved:
            item.target = unique(definitions[item.source, item.local])
            if not item.target:
                item.unresolved = "unknown or ambiguous export"
        exports[item.source, item.name].append(item.target)
    for ref in report.imports:
        source = files[ref.source]
        resolve(paths, source, ref)
        if ref.alias:
            bindings[ref.scope, ref.alias].append(ref)
        if ref.target:
            target = files[ref.target]
            connect(graph, source.id, target.id, ref.evidence)
            if source.module != target.module:
                connect(modules, source.module, target.module, ref.evidence)
    report.file_dependencies = edges(graph)
    report.module_dependencies = edges(modules)

    def lookup(scope, expr):
        name, _, member = expr.partition(".")
        while scope:
            owner = symbols.get(scope)
            if owner and owner.kind == "method" and member and name in {"self", "cls", "this"}:
                return unique(definitions.get((owner.parent_id, member), []))
            if (scope, name) in shadow:
                return None
            local = definitions.get((scope, name), [])
            imports = bindings.get((scope, name), [])
            if local or imports:
                if local and imports:
                    return None
                if local:
                    return unique(local) if not member else None
                ref = unique(imports)
                if not ref or not ref.target or ref.type_only or ref.loader == "import":
                    return None
                python = files[ref.source].language == "Python"
                if ref.name == "*":
                    if not member and ref.loader != "require":
                        return None
                    if python and ref.module.startswith(name + "."):
                        member = member.removeprefix(ref.module[len(name) + 1 :] + ".")
                    key = member or "default"
                elif member:
                    if not python or not files[ref.target].path.endswith("/" + ref.name + ".py"):
                        return None
                    key = member
                else:
                    key = ref.name
                index = definitions if python else exports
                return unique(index.get((ref.target, key), []))
            if not owner:
                return None
            scope = owner.parent_id
            if scope in symbols and symbols[scope].kind == "class":
                scope = symbols[scope].parent_id
        return None

    for call in report.calls:
        if call.unresolved:
            continue
        target = lookup(call.source, call.expression)
        if target and symbols[target].kind in {"method", "function", "class"}:
            call.target = target
        else:
            call.unresolved = "unknown or ambiguous callee"


def analyze(snapshot: SnapshotView) -> Intelligence:
    report = Intelligence(snapshot_id=snapshot.id, commit_sha=snapshot.commit_sha)
    facts = []
    budget = 30000
    for source in sorted(snapshot.files, key=lambda f: f.path):
        unit = parse(snapshot.github_id, source, budget)
        budget -= unit.count
        facts.append(unit)
        report.files.append(unit.file)
        report.symbols.extend(unit.symbols)
        report.imports.extend(unit.imports)
        report.exports.extend(unit.exports)
        report.calls.extend(unit.calls)
    link(facts, report)
    report.technologies = detect(snapshot.files, report.imports)
    return report
