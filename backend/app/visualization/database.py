"""Read a conservative subset of CREATE TABLE and SQLAlchemy/Alembic declarations."""

import ast
import re
from bisect import bisect_right

from app.intelligence.parser import identity
from app.intelligence.schema import Evidence
from app.visualization.schema import FieldInfo, Node

TOKEN = re.compile(
    r"""--[^\n]*|/\*.*?(?:\*/|\Z)|'(?:''|[^'])*(?:'|\Z)|"(?:""|[^"])*"|"""
    r"""[A-Za-z_]\w*|\d+|[^\s]""",
    re.S,
)
IDENT = re.compile(r"^[A-Za-z_]\w*$")


def sql_tables(file):
    breaks = [m.start() for m in re.finditer("\n", file.content)]
    tokens = []
    for m in TOKEN.finditer(file.content):
        word = m[0]
        if word.startswith(("--", "/*")):
            continue
        tokens.append((word.strip('"'), 1 + bisect_right(breaks, m.start())))
    i = 0
    while i < len(tokens):
        if tokens[i][0].upper() != "CREATE":
            i += 1
            continue
        start = tokens[i][1]
        i += 1
        if i >= len(tokens) or tokens[i][0].upper() != "TABLE":
            continue
        i += 1
        if [w.upper() for w, _ in tokens[i : i + 3]] == ["IF", "NOT", "EXISTS"]:
            i += 3
        if i + 1 >= len(tokens) or tokens[i + 1][0] != "(" or not IDENT.fullmatch(tokens[i][0]):
            continue
        table = tokens[i][0]
        i += 2
        depth = 1
        parts = [[]]
        while depth and i < len(tokens):
            token = tokens[i]
            i += 1
            if token[0] == "," and depth == 1:
                parts.append([])
                continue
            depth += (token[0] == "(") - (token[0] == ")")
            if depth:
                parts[-1].append(token)
        if depth:
            break
        columns = {}
        primary = set()
        foreign = {}
        for part in parts:
            if not part:
                continue
            words = [w for w, _ in part]
            proof = Evidence(path=file.path, start_line=part[0][1], end_line=part[-1][1])
            if words[0].upper() == "CONSTRAINT":
                words = words[2:]
            if len(words) < 2 or not IDENT.fullmatch(words[0]):
                continue
            upper = [w.upper() for w in words]
            if upper[:2] == ["PRIMARY", "KEY"]:
                primary.update(words[3:-1:2])
                continue
            if upper[0] in {"CHECK", "UNIQUE", "EXCLUDE", "INDEX", "KEY"}:
                continue
            if upper[:2] == ["FOREIGN", "KEY"]:
                if len(words) < 6 or words[2] != "(" or words[4] != ")":
                    continue
                key = words[3]
            else:
                key = words[0]
                columns[key] = FieldInfo(
                    name=key,
                    type=words[1],
                    evidence=proof,
                    primary="PRIMARY KEY" in " ".join(upper),
                )
            if "REFERENCES" in upper:
                j = upper.index("REFERENCES")
                if len(words) > j + 4 and words[j + 2] == "(" and words[j + 4] == ")":
                    foreign[key] = (words[j + 1] + "." + words[j + 3], proof)
        for col in columns.values():
            col.primary |= col.name in primary
            if col.name in foreign:
                col.references, ref = foreign[col.name]
                col.evidence = col.evidence.model_copy(
                    update={
                        "end_line": max(ref.end_line, col.evidence.end_line),
                        "start_line": min(ref.start_line, col.evidence.start_line),
                    }
                )
        if columns:
            yield (
                table,
                list(columns.values()),
                Evidence(path=file.path, start_line=start, end_line=tokens[i - 1][1]),
            )


def literal(node):
    return node.value if isinstance(node, ast.Constant) and isinstance(node.value, str) else None


def name(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        return node.attr
    if isinstance(node, ast.Call):
        return name(node.func)
    return ""


def python_tables(file, tree):
    def proof(node):
        return Evidence(path=file.path, start_line=node.lineno, end_line=node.end_lineno)

    def column(call, label=""):
        if not isinstance(call, ast.Call) or name(call) not in {"Column", "mapped_column"}:
            return None
        args = list(call.args)
        if args and literal(args[0]):
            label = literal(args.pop(0))
        if not label:
            return None
        ref = next(
            (
                literal(a.args[0])
                for a in args
                if isinstance(a, ast.Call) and name(a) == "ForeignKey" and a.args
            ),
            None,
        )
        primary = any(
            k.arg == "primary_key" and isinstance(k.value, ast.Constant) and k.value.value is True
            for k in call.keywords
        )
        datatype = next((name(a) for a in args if name(a) and name(a) != "ForeignKey"), "unknown")
        return FieldInfo(
            name=label, type=datatype, primary=primary, references=ref, evidence=proof(call)
        )

    for item in ast.walk(tree):
        fields = []
        table = None
        if isinstance(item, ast.ClassDef):
            for stmt in item.body:
                if not isinstance(stmt, (ast.Assign, ast.AnnAssign)):
                    continue
                key = name(stmt.targets[0] if isinstance(stmt, ast.Assign) else stmt.target)
                if key == "__tablename__":
                    table = literal(stmt.value)
                elif field := column(stmt.value, key):
                    fields.append(field)
        elif isinstance(item, ast.Call) and name(item) in {"create_table", "Table"} and item.args:
            table = literal(item.args[0])
            fields = [f for arg in item.args[1:] if (f := column(arg))]
        if table and fields:
            yield table, fields, proof(item)


def entities(snapshot, report):
    sources = {
        r.evidence.path
        for r in report.imports
        if r.unresolved == "external" and r.module.split(".")[0] in {"sqlalchemy", "alembic"}
    }
    for file in sorted(snapshot.files, key=lambda f: f.path):
        if file.language == "SQL":
            tables = sql_tables(file)
        elif file.language == "Python" and file.path in sources:
            try:
                tree = ast.parse(file.content)
            except (SyntaxError, ValueError, RecursionError):
                continue
            tables = python_tables(file, tree)
        else:
            continue
        counts = {}
        for table, fields, proof in tables:
            counts[table] = counts.get(table, 0) + 1
            yield Node(
                id=identity(snapshot.github_id, "table", file.path, table, counts[table]),
                kind="entity",
                category="Table",
                title=table,
                description=file.path,
                evidence=[proof],
                fields=fields,
            )
