from datetime import UTC, datetime
from uuid import UUID

import pytest

from app.intelligence.graph import analyze
from app.schemas import FileView, SnapshotView
from app.services.files import classify


def make_snapshot(sources):
    files = []
    for path, content in sources.items():
        category, language = classify(path)
        files.append(
            FileView(
                path=path,
                category=category,
                language=language,
                blob_sha="a" * 40,
                size_bytes=len(content.encode()),
                content=content,
            )
        )
    return SnapshotView(
        id=UUID(int=1),
        owner="example",
        name="test",
        github_id=99,
        description=None,
        primary_language=None,
        size_kib=4,
        default_branch="main",
        commit_sha="b" * 40,
        created_at=datetime(2025, 1, 1, tzinfo=UTC),
        files=files,
    )


def inspect_sources(sources):
    result = analyze(make_snapshot(sources))
    ids = {f.id for f in result.files} | {s.id for s in result.symbols}

    def check(proof):
        assert 1 <= proof.start_line <= proof.end_line <= len(sources[proof.path].split("\n"))

    for tech in result.technologies:
        proofs = tech.referenced + tech.configured + tech.declared
        assert proofs
        for proof in proofs:
            check(proof)
    for symbol in result.symbols:
        check(symbol.evidence)
        assert symbol.parent_id in ids
    for edge in result.calls + result.imports + result.exports:
        assert edge.source in ids
        assert (edge.target in ids) != bool(edge.unresolved)
        check(edge.evidence)
    for edge in result.file_dependencies + result.module_dependencies:
        assert edge.evidence
        for proof in edge.evidence:
            check(proof)
    return result


@pytest.fixture
def frontend():
    return {
        "package.json": '{"description":"express", "dependencies":{\n"react":"19",\n"next":"16"},'
        '"devDependencies":{"stripe":"1"}}',
        "app/page.tsx": """import React from "react";
import Link from "next/link";
import { title as heading } from "../lib/title.js";
export default function Page() {
  return <Link href="/">{heading("Welcome")}</Link>;
}""",
        "lib/title.ts": """export interface Props { label: string }
export type Label = string;
export const title = (name: Label) => name.trim();""",
        "README.md": "PostgreSQL Express MongoDB Django",
    }


def test_next_react(frontend):
    report = inspect_sources(frontend)
    tech = {t.name: t for t in report.technologies}
    assert set(tech) == {"React", "Next.js", "Stripe"}
    assert not tech["Stripe"].referenced
    assert tech["React"].declared[0].start_line == 2
    assert tech["Next.js"].referenced[0].start_line == 2
    symbols = {s.name: s for s in report.symbols}
    assert symbols["Props"].kind == "interface" and symbols["Label"].kind == "type"
    assert symbols["title"].parameters == ["name: Label"]
    assert symbols["Page"].evidence.end_line == 6
    assert report.exports[0].name == "default" and report.exports[0].target == symbols["Page"].id
    assert report.calls[0].target == symbols["title"].id
    assert report.calls[0].source == symbols["Page"].id
    assert report.calls[1].target is None
    assert len(report.file_dependencies) == 1
    edge = report.module_dependencies[0]
    assert (edge.source, edge.target) == ("app", "lib")
    assert edge.evidence[0].start_line == 3


def test_express_commonjs():
    report = inspect_sources(
        {
            "server.js": """const express = require("express");
const { start: boot } = require("./service");
const app = express();
boot(app);
require(other);""",
            "service/index.js": """function start(app) { app.listen(80); }
exports.start = start;""",
            "compose.yaml": "services:\n  cache:\n    image: redis:7\n  db:\n    image: postgres",
        }
    )
    assert {t.name for t in report.technologies} == {"Express", "Docker", "Redis", "PostgreSQL"}
    assert report.imports[-1].unresolved == "dynamic"
    assert report.calls[1].target == report.symbols[0].id
    assert not report.calls[2].target
    assert report.file_dependencies[0].evidence[0].start_line == 2


def test_fastapi_python():
    report = inspect_sources(
        {
            "requirements.txt": "fastapi>=0.100\nPyJWT[crypto]\n# redis\n",
            "pyproject.toml": '[project]\ndependencies = [\n "SQLAlchemy>=2",\n]\n',
            "api/main.py": """from fastapi import FastAPI
from .service import run as execute
import jwt
app = FastAPI()
@app.get("/")
def handler(value: int = 3):
    return execute(value)""",
            "api/service.py": "type Result = int\ndef run(value):\n    return value",
        }
    )
    tech = {t.name: t for t in report.technologies}
    assert set(tech) == {"FastAPI", "JWT", "SQLAlchemy"}
    assert tech["JWT"].declared and tech["JWT"].referenced
    assert tech["SQLAlchemy"].declared[0].start_line == 3
    assert not tech["SQLAlchemy"].referenced
    symbols = {s.name: s for s in report.symbols}
    assert symbols["handler"].decorators == ['@app.get("/")']
    assert symbols["handler"].parameters == ["value: int = 3"]
    assert symbols["Result"].kind == "type"
    assert report.calls[-1].target == symbols["run"].id
    assert report.calls[-1].evidence.start_line == 7


@pytest.mark.parametrize(
    ("path", "content"),
    [
        ("test.ts", "@service export class Thing { @log run(){this.done()} done(){} }"),
        (
            "test.py",
            "@service\nclass Thing:\n @log\n def run(self): self.done()\n def done(self): pass",
        ),
    ],
)
def test_method_scope(path, content):
    report = inspect_sources({path: content})
    cls, run, done = report.symbols
    assert cls.decorators == ["@service"] and run.decorators == ["@log"]
    assert run.kind == "method" and done.parent_id == cls.id
    assert report.calls[0].source == run.id and report.calls[0].target == done.id


def test_no_guesses():
    report = inspect_sources(
        {
            "main.py": "import fastapi\ndef run(): pass\ndef f(run): run()\nobj.run()",
            "fastapi.py": "# import psycopg\nname = 'from django import views'",
            "main.ts": 'import { run } from "./missing"; run(); other.run()',
            "Other.java": "import express; class Other {}",
            "package.json": '{"scripts":{"react":"next"},"description":"express"}',
        }
    )
    assert not report.technologies
    assert len(report.calls) == 4 and all(c.unresolved for c in report.calls)
    assert len(report.file_dependencies) == 1
    assert report.files[0].status == "unsupported"
    assert report.imports[-1].unresolved == "missing"


def test_determinism(frontend):
    first = inspect_sources(frontend)
    assert first == inspect_sources(dict(reversed(list(frontend.items()))))
    frontend["app/page.tsx"] = "\n" + frontend["app/page.tsx"]
    updated = inspect_sources(frontend)
    assert [s.id for s in first.symbols] == [s.id for s in updated.symbols]
    assert updated.calls[0].evidence.start_line == 6


def test_partial_and_data_only():
    report = inspect_sources({"broken.py": "def foo(:", "package.json": "{", "README.md": "React"})
    assert {f.status for f in report.files} == {"partial", "data"}
    assert not report.technologies and not report.calls


def test_anonymous_callback_and_ambiguous_modules():
    report = inspect_sources(
        {
            "entry.js": """import action from './action.js';
import { duplicate } from './lib';
items.map(action => action());
action();
duplicate();""",
            "action.js": "export default () => 42;",
            "lib.js": "export function duplicate() {}",
            "lib.ts": "export function duplicate() {}",
        }
    )
    assert report.imports[1].unresolved == "ambiguous"
    assert report.calls[1].unresolved and report.calls[3].unresolved
    assert report.calls[2].target == report.symbols[0].id
    assert report.calls[1].source == report.symbols[1].id


def test_python_package_and_repeated_dependencies():
    report = inspect_sources(
        {
            "pkg/__init__.py": "",
            "pkg/a.py": "from . import b\nfrom .b import run\nb.run()\nrun()",
            "pkg/b.py": "def run(): pass",
        }
    )
    assert len(report.file_dependencies) == 1
    assert len(report.file_dependencies[0].evidence) == 2
    assert all(call.target == report.symbols[0].id for call in report.calls)


def test_deep_code_has_explicit_limit():
    report = inspect_sources({"nested.js": "(" * 300 + "hello()" + ")" * 300})
    assert report.files[0].status == "limit"
    assert not report.calls


def test_explicit_python_exports():
    report = inspect_sources(
        {"lib.py": "def internal(): pass\ndef _public(): pass\n__all__ = ['_public']"}
    )
    assert [x.name for x in report.exports] == ["_public"]
    assert report.exports[0].target == report.symbols[1].id
    assert report.exports[0].evidence.start_line == 3


def test_shadowed_require_and_non_callable_namespace():
    report = inspect_sources(
        {
            "entry.js": """import * as lib from './lib';
function check(require) { require('express'); }
lib();""",
            "lib.js": "export default function run() {}",
        }
    )
    assert not report.technologies and len(report.imports) == 1
    assert {c.expression for c in report.calls} == {"lib", "require"}
    assert all(c.unresolved for c in report.calls)


def test_integration_import_and_type_only_binding():
    report = inspect_sources(
        {
            "index.ts": """import Stripe from 'stripe';
import type { run } from './actions';
run();""",
            "actions.ts": "export function run() {}",
        }
    )
    assert report.technologies[0].category == "integration"
    assert report.technologies[0].referenced[0].start_line == 1
    assert report.calls[0].unresolved
