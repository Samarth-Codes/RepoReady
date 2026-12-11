"""Match literal HTTP endpoints, then follow bounded, resolved symbol calls."""

import re
from collections import defaultdict
from dataclasses import dataclass

from tree_sitter import Parser

from app.intelligence.parser import GRAMMARS, get, identity, span, text
from app.intelligence.schema import Evidence
from app.visualization.schema import Flow, Step

METHODS = {"get", "put", "post", "patch", "delete", "options", "head"}
DB = {"pg", "mysql2", "sqlite3", "sqlalchemy", "psycopg", "psycopg2", "@prisma/client", "mongoose"}


@dataclass
class Endpoint:
    method: str
    path: str
    proof: Evidence
    handlers: list[tuple[str, str | None, Evidence]]


def literal(node):
    raw = text(node)
    if node and node.type == "string" and raw[:1] in {"'", '"'} and raw[-1:] == raw[0]:
        return raw[1:-1]
    return ""


def requests(file, imports, symbols, statuses, shadowed_fetch):
    language = "TSX" if file.path.lower().endswith(".tsx") else file.language
    grammar = GRAMMARS.get(language)
    if not grammar:
        return
    python = language == "Python"
    root = Parser(grammar).parse(file.content.encode()).root_node
    servers = set()
    constructors = {
        r.alias
        for r in imports
        if r.alias
        and (
            r.module == "express"
            or (r.module in {"fastapi", "flask"} and r.name in {"FastAPI", "APIRouter", "Flask"})
        )
    }
    clients = {r.alias for r in imports if r.alias and r.module == "axios"}
    stack = [root]
    while stack:
        node = stack.pop()
        if node.is_error:
            continue
        stack.extend(reversed(node.named_children))
        if node.type in {"assignment", "variable_declarator"}:
            value = get(node, "right") or get(node, "value")
            fn = text(get(value, "function"))
            if fn in constructors or fn.removesuffix(".Router") in constructors:
                servers.add(text(get(node, "left") or get(node, "name")))
        if node.type not in {"call", "call_expression"}:
            continue
        func = text(get(node, "function"))
        args = get(node, "arguments")
        if not args or not args.named_children:
            continue
        first, *others = args.named_children
        if func in {"res.status", "response.status", "HTTPException"}:
            code = text(get(first, "value") or first)
            if re.fullmatch(r"[1-5]\d\d", code):
                statuses[span(file.path, node), func].append(code)
        path = literal(first)
        if not path:
            continue
        proof = span(file.path, node)
        receiver, _, verb = func.rpartition(".")
        if not python and func == "fetch" and not shadowed_fetch:
            method = "GET"
            if others:
                if others[0].type != "object":
                    continue
                for pair in others[0].named_children:
                    if pair.type == "spread_element":
                        method = ""
                    if text(get(pair, "key")).strip("'\"") == "method":
                        method = literal(get(pair, "value")).upper()
            if method.lower() in METHODS:
                yield Endpoint(method, path, proof, [])
        elif receiver in clients and verb in METHODS:
            yield Endpoint(verb.upper(), path, proof, [])
        elif receiver in servers and verb in METHODS:
            handlers = []
            if python and node.parent.type == "decorator":
                definition = get(node.parent.parent, "definition")
                if definition and definition.type == "function_definition":
                    label = text(get(definition, "name"))
                    handlers.append(
                        (label, symbols.get((file.path, label)), span(file.path, definition))
                    )
            elif not python:
                for handler in others:
                    label = text(handler) if handler.type == "identifier" else "<anonymous>"
                    location = span(file.path, handler)
                    key = (file.path, label) if label != "<anonymous>" else (file.path, location)
                    handlers.append((label, symbols.get(key), location))
            if handlers:
                yield Endpoint(verb.upper(), path, proof, handlers)


def infer(snapshot, report):
    symbols = {s.id: s for s in report.symbols}
    local_fetch = {
        s.evidence.path
        for s in report.symbols
        if s.name == "fetch" or any(re.match(r"^fetch\b", arg) for arg in s.parameters)
    }
    local_fetch.update(
        r.evidence.path
        for r in report.imports
        if r.alias == "fetch" and r.module not in {"node-fetch", "cross-fetch", "undici"}
    )
    names = defaultdict(list)
    by_file = {f.id: f for f in report.files}
    for s in report.symbols:
        if s.parent_id == s.file_id:
            names[s.evidence.path, s.name].append(s.id)
        names[s.evidence.path, s.evidence].append(s.id)
    exports = defaultdict(list)
    for item in report.exports:
        if item.target:
            exports[item.source, item.name].append(item.target)
    for ref in report.imports:
        if ref.target and not ref.type_only:
            if by_file[ref.source].language == "Python":
                targets = names.get((by_file[ref.target].path, ref.name), [])
            else:
                targets = exports.get((ref.target, ref.name), [])
            if targets:
                names[ref.evidence.path, ref.alias].extend(targets[:2])
    lookup = {key: ids[0] for key, ids in names.items() if len(ids) == 1}
    imports = defaultdict(list)
    calls = defaultdict(list)
    for ref in report.imports:
        if ref.unresolved == "external":
            imports[ref.evidence.path].append(ref)
    for call in report.calls:
        calls[call.source].append(call)
    statuses = defaultdict(list)
    supported = {f.path for f in report.files if f.status in {"parsed", "partial"}}
    clients = []
    routes = defaultdict(list)
    for f in sorted(snapshot.files, key=lambda f: f.path):
        if f.path in supported:
            for endpoint in requests(f, imports[f.path], lookup, statuses, f.path in local_fetch):
                if endpoint.handlers:
                    routes[endpoint.method, endpoint.path].append(endpoint)
                else:
                    clients.append(endpoint)

    def build(client, route):
        endpoint = client or route
        key = (endpoint.method, endpoint.path, endpoint.proof.path)
        occurrence[key] += 1
        fid = identity(snapshot.github_id, "flow", *key, occurrence[key])
        flow = Flow(
            id=fid,
            method=endpoint.method,
            path=endpoint.path,
            partial=not (client and route),
            steps=[],
        )

        def add(kind, label, proof, branch="main"):
            flow.steps.append(
                Step(
                    id=identity(fid, len(flow.steps), kind),
                    type=kind,
                    label=label,
                    evidence=proof,
                    branch=branch,
                )
            )

        if client:
            add("request", client.method + " " + client.path, client.proof)
        if not route:
            return flow
        add("route", route.method + " " + route.path, route.proof)
        seen = set()

        def follow(sid, depth):
            if sid in seen or depth > 8:
                flow.partial = True
                return
            seen.add(sid)
            for call in calls[sid]:
                if len(flow.steps) >= 80:
                    flow.partial = True
                    return
                proof = call.evidence
                expr = call.expression
                if call.target:
                    add("service", symbols[call.target].name, proof)
                    follow(call.target, depth + 1)
                    continue
                if (proof, expr) in statuses:
                    matches = statuses[proof, expr]
                    if len(matches) == 1:
                        code = matches[0]
                        add(
                            "response",
                            "HTTP " + code,
                            proof,
                            "failure" if int(code) >= 400 else "success",
                        )
                        continue
                if re.fullmatch(r"(?:res|response)\.(?:json|send|end)", expr):
                    add("response", expr, proof)
                elif (
                    expr.split(".")[0]
                    in {"db", "pool", "session", "client", "cursor", "prisma", "connection", "conn"}
                    and expr.split(".")[-1]
                    in {
                        "query",
                        "execute",
                        "commit",
                        "add",
                        "findMany",
                        "findUnique",
                        "findOne",
                        "insert",
                        "save",
                    }
                    and any(r.module.split(".")[0] in DB for r in imports[proof.path])
                ):
                    add("database", expr, proof)
                elif not expr.startswith(("res.status(", "response.status(")):
                    flow.partial = True

        for i, (label, sid, location) in enumerate(route.handlers[:20]):
            kind = "controller" if i == len(route.handlers) - 1 else "middleware"
            add(kind, label, symbols[sid].evidence if sid else location)
            if sid:
                follow(sid, 0)
            else:
                flow.partial = True
        if len(route.handlers) > 20 or not any(s.type == "response" for s in flow.steps):
            flow.partial = True
        return flow

    matched = set()
    occurrence = defaultdict(int)
    for client in clients:
        path = client.path.partition("?")[0]
        options = routes.get((client.method, path), []) if path.startswith("/") else []
        route = options[0] if len(options) == 1 else None
        if route:
            matched.add(id(route))
        yield build(client, route)
    for group in routes.values():
        for route in group:
            if id(route) not in matched:
                yield build(None, route)
