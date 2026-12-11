"""Grammar adapters share a small, language-independent fact model."""

import hashlib
from collections import Counter
from dataclasses import dataclass, field

import tree_sitter_javascript as js
import tree_sitter_python as py
import tree_sitter_typescript as ts
from tree_sitter import Language, Parser

from app.intelligence.schema import Call, Evidence, Export, File, Import, Symbol
from app.schemas import FileView

GRAMMARS = {
    "Python": Language(py.language()),
    "JavaScript": Language(js.language()),
    "TypeScript": Language(ts.language_typescript()),
    "TSX": Language(ts.language_tsx()),
}
KINDS = {
    "function_definition": "function",
    "function_declaration": "function",
    "generator_function_declaration": "function",
    "function_signature": "function",
    "class_definition": "class",
    "class_declaration": "class",
    "abstract_class_declaration": "class",
    "method_definition": "method",
    "method_signature": "method",
    "interface_declaration": "interface",
    "type_alias_declaration": "type",
    "type_alias_statement": "type",
    "enum_declaration": "enum",
}
EXPRESSIONS = {"arrow_function", "function_expression", "lambda", "generator_function"}


def identity(*parts):
    return hashlib.sha256("\0".join(map(str, parts)).encode()).hexdigest()[:32]


def text(node):
    return node.text[:512].decode("utf8", "replace") if node else ""


def get(node, key):
    return node.child_by_field_name(key) if node else None


def children(node, kind):
    return [c for c in node.named_children if c.type == kind]


def span(path, node):
    return Evidence(
        path=path,
        start_line=node.start_point.row + 1,
        end_line=max(node.start_point.row + 1, node.end_point.row + bool(node.end_point.column)),
    )


@dataclass
class Facts:
    file: File
    symbols: list[Symbol] = field(default_factory=list)
    imports: list[Import] = field(default_factory=list)
    exports: list[Export] = field(default_factory=list)
    calls: list[Call] = field(default_factory=list)
    shadow: set[tuple[str, str]] = field(default_factory=set)
    counts: Counter = field(default_factory=Counter)

    @property
    def count(self):
        return len(self.calls) + len(self.imports) + len(self.exports) + len(self.symbols)

    def include(self, node, scope, module, name="", alias="", type_only=False, loader="static"):
        self.imports.append(
            Import(
                source=self.file.id,
                scope=scope,
                module=module,
                name=name,
                alias=alias,
                type_only=type_only,
                loader=loader,
                evidence=span(self.file.path, node),
            )
        )

    def expose(self, node, local, name="", reason=None):
        self.exports.append(
            Export(
                source=self.file.id,
                name=name or local,
                local=local,
                unresolved=reason,
                evidence=span(self.file.path, node),
            )
        )


def python_import(facts, node, scope):
    module = text(get(node, "module_name"))
    for part in node.children_by_field_name("name"):
        name = text(get(part, "name") or part)
        alias = text(get(part, "alias"))
        if module:
            facts.include(node, scope, module, name, alias or name)
        else:
            facts.include(node, scope, name, "*", alias or name.split(".")[0])
    if children(node, "wildcard_import"):
        facts.include(node, scope, module, "*")


def js_import(facts, node, scope):
    module = text(get(node, "source"))[1:-1]
    clauses = children(node, "import_clause")
    only = any(c.type == "type" for c in node.children)
    if not clauses:
        facts.include(node, scope, module)
    for clause in clauses:
        for item in clause.named_children:
            if item.type == "identifier":
                facts.include(node, scope, module, "default", text(item), only)
            elif item.type == "namespace_import":
                facts.include(node, scope, module, "*", text(item.named_children[-1]), only)
            elif item.type == "named_imports":
                for spec in children(item, "import_specifier"):
                    name = text(get(spec, "name"))
                    facts.include(
                        node,
                        scope,
                        module,
                        name,
                        text(get(spec, "alias")) or name,
                        only or spec.children[0].type == "type",
                    )


def js_export(facts, node, scope):
    module = text(get(node, "source"))[1:-1]
    if module:
        facts.include(node, scope, module)
    for clause in children(node, "export_clause"):
        for spec in children(clause, "export_specifier"):
            facts.expose(
                node,
                text(get(spec, "name")),
                text(get(spec, "alias")),
                "re-export" if module else None,
            )
    if module and not children(node, "export_clause"):
        facts.expose(node, "*", "*", "re-export")
    if (value := get(node, "value")) and value.type not in EXPRESSIONS | {"class"}:
        facts.expose(node, text(value), "default")


def call(facts, node, scope):
    func = get(node, "function")
    expression = text(func)
    if node.type == "call_expression" and expression in {"require", "import"}:
        args = get(node, "arguments")
        first = args.named_children[0] if args and args.named_children else None
        parent = node.parent
        binding = get(parent, "name") if parent.type == "variable_declarator" else None
        if first and first.type == "string":
            module = text(first)[1:-1]
            if binding and binding.type == "object_pattern":
                for prop in binding.named_children:
                    facts.include(
                        node,
                        scope,
                        module,
                        text(get(prop, "key") or prop),
                        text(get(prop, "value") or prop),
                        loader=expression,
                    )
            else:
                facts.include(node, scope, module, "*", text(binding), loader=expression)
        else:
            facts.include(node, scope, "", loader=expression)
        return
    simple = func and func.type in {"identifier", "member_expression", "attribute"}
    facts.calls.append(
        Call(
            source=scope,
            expression=expression,
            unresolved=None if simple else "dynamic",
            evidence=span(facts.file.path, node),
        )
    )


def declaration(facts, node, scope, parent_kind):
    kind = KINDS.get(node.type)
    name = get(node, "name") or get(node, "left")
    signature = node
    outer = node.parent
    if node.type in EXPRESSIONS | {"class"}:
        if outer.type in {"variable_declarator", "assignment", "public_field_definition"}:
            return None
        kind = "class" if node.type == "class" else "function"
    if node.type in {"variable_declarator", "assignment", "public_field_definition"}:
        value = get(node, "value") or get(node, "right")
        if value and value.type in EXPRESSIONS | {"class"}:
            kind = "method" if parent_kind == "class" else "function"
            if value.type == "class":
                kind = "class"
            signature = value
        elif name and name.type == "identifier":
            if not (
                value
                and value.type == "call_expression"
                and text(get(value, "function")) == "require"
            ):
                facts.shadow.add((scope, text(name)))
            if outer.parent and outer.parent.type == "export_statement":
                kind = "variable"
        if outer.type in {"lexical_declaration", "variable_declaration"}:
            outer = outer.parent
    if not kind:
        return None
    label = text(name)
    if not label and node.type in EXPRESSIONS | {"class"}:
        label = "<default>" if outer.type == "export_statement" else "<anonymous>"
    if not label:
        return None
    if kind == "function" and parent_kind == "class":
        kind = "method"
    key = (scope, kind, label)
    facts.counts[key] += 1
    sid = identity(*key, facts.counts[key])
    params = get(signature, "parameters")
    args = [c for c in params.named_children if c.type != "comment"] if params else []
    if param := get(signature, "parameter"):
        args = [param]
    for arg in args:
        arg_name = get(arg, "pattern") or get(arg, "name") or arg
        if arg.type == "typed_parameter" and arg.named_children:
            arg_name = arg.named_children[0]
        facts.shadow.add((sid, text(arg_name)))
    decorators = children(node, "decorator")
    if outer.type in {"decorated_definition", "export_statement"}:
        decorators = children(outer, "decorator") + decorators
    prev = node.prev_named_sibling if outer.type == "class_body" else None
    while prev and prev.type == "decorator":
        decorators.insert(0, prev)
        prev = prev.prev_named_sibling
    symbol = Symbol(
        id=sid,
        parent_id=scope,
        file_id=facts.file.id,
        name=label,
        kind=kind,
        parameters=[text(a) for a in args],
        decorators=[text(d) for d in decorators],
        evidence=Evidence(
            path=facts.file.path,
            start_line=(decorators[0] if decorators else node).start_point.row + 1,
            end_line=span(facts.file.path, node).end_line,
        ),
    )
    facts.symbols.append(symbol)
    if outer.type == "export_statement":
        default = any(c.type == "default" for c in outer.children)
        facts.expose(outer, label, "default" if default else label)
    elif (
        facts.file.language == "Python"
        and scope == facts.file.id
        and not label.startswith(("_", "<"))
    ):
        facts.expose(node, label)
    return symbol


def python_exports(root, facts):
    """An explicit __all__ replaces Python's public-name convention."""
    for statement in children(root, "expression_statement"):
        for assignment in children(statement, "assignment"):
            if text(get(assignment, "left")) != "__all__":
                continue
            facts.exports.clear()
            value = get(assignment, "right")
            if not value or value.type not in {"list", "tuple"}:
                facts.expose(assignment, "__all__", "*", "dynamic")
                continue
            for entry in value.named_children:
                if entry.type == "string" and text(entry)[:1] in {"'", '"'}:
                    facts.expose(entry, text(entry)[1:-1])
                elif entry.type != "comment":
                    facts.expose(entry, text(entry), "*", "dynamic")


def parse(repo: int, source: FileView, budget: int) -> Facts:
    path = source.path
    grammar = GRAMMARS.get("TSX" if path.lower().endswith(".tsx") else source.language)
    file = File(
        id=identity(repo, path),
        path=path,
        language=source.language,
        module=path.rpartition("/")[0] or ".",
        status="unsupported" if source.category == "source" else "data",
    )
    facts = Facts(file)
    if not grammar:
        return facts
    if budget <= 0:
        file.status = "limit"
        return facts
    root = Parser(grammar).parse(source.content.encode()).root_node
    if root.descendant_count > 60000:
        file.status = "limit"
        return facts
    file.status = "partial" if root.has_error else "parsed"
    stack = [(root, file.id, "file", 0)]
    while stack:
        node, scope, parent_kind, depth = stack.pop()
        if depth > 256 or facts.count > budget:
            file.status = "limit"
            return Facts(file)
        if node.is_error or node.is_missing:
            continue
        if node.type in {"import_statement", "import_from_statement"}:
            handler = python_import if source.language == "Python" else js_import
            handler(facts, node, scope)
            continue
        if node.type == "export_statement":
            js_export(facts, node, scope)
        if node.type == "assignment_expression":
            left = text(get(node, "left"))
            if left == "module.exports" or left.startswith(("exports.", "module.exports.")):
                alias = "default" if left == "module.exports" else left.split(".")[-1]
                facts.expose(node, text(get(node, "right")), alias)
        if node.type in {"call", "call_expression"}:
            call(facts, node, scope)
        if symbol := declaration(facts, node, scope, parent_kind):
            if symbol.kind != "variable":
                scope, parent_kind = symbol.id, symbol.kind
        stack.extend(
            (child, scope, parent_kind, depth + 1) for child in reversed(node.named_children)
        )
    if source.language == "Python":
        python_exports(root, facts)
    if facts.count > budget:
        file.status = "limit"
        return Facts(file)
    return facts
