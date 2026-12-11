from test_intelligence import make_snapshot

from app.visualization.graph import visualize

SOURCES = {
    "web/page.tsx": """import React from 'react';
export function load(){return fetch('/users')}""",
    "api/index.js": """import express from 'express';
import { read } from './store';
const app = express();
function auth(req,res,next){ next() }
function list(req,res){
  if (!req.user) return res.status(401).json({});
  read();
  return res.status(200).json([]);
}
app.get('/users', auth, list);""",
    "api/store.js": """import pg from 'pg';
const pool = new pg.Pool();
export function read(){ return pool.query('select * from users') }""",
    "migrations/001.sql": """CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name VARCHAR(100)
);
CREATE TABLE posts (
  id INT, user_id INTEGER,
  PRIMARY KEY(id),
  FOREIGN KEY(user_id) REFERENCES users(id)
);""",
    "compose.yml": "services:\n  cache:\n    image: redis:7",
    ".github/workflows/test.yaml": "jobs:\n  test: {}",
    "tests/check.py": "import jwt\nimport stripe",
    "web/other.js": "fetch('https://example.net/data')",
}


def test_projection():
    graph = visualize(make_snapshot(SOURCES))
    assert graph == visualize(make_snapshot(dict(reversed(list(SOURCES.items())))))
    ids = {n.id for n in graph.nodes}
    assert len(ids) == len(graph.nodes)
    assert len({e.id for e in graph.edges}) == len(graph.edges)
    assert {n.category for n in graph.nodes if n.kind == "architecture"} == {
        "Application",
        "Frontend",
        "Backend",
        "Database",
        "CI/CD",
        "Testing",
        "Caching",
        "Infrastructure",
        "External APIs",
        "Authentication",
        "Integrations",
    }
    for item in graph.nodes + graph.edges:
        assert item.evidence
        for ref in item.evidence:
            assert 1 <= ref.start_line <= ref.end_line <= len(SOURCES[ref.path].splitlines())
    for edge in graph.edges:
        assert edge.source in ids and edge.target in ids and edge.type
    assert {"calls", "imports", "foreign key", "requests", "defines", "queries"} <= {
        e.type for e in graph.edges
    }
    posts = next(n for n in graph.nodes if n.title == "posts")
    assert posts.fields[0].primary and posts.fields[1].references == "users.id"
    flow = next(f for f in graph.flows if f.path == "/users")
    assert [s.type for s in flow.steps] == [
        "request",
        "route",
        "middleware",
        "controller",
        "response",
        "service",
        "database",
        "response",
    ]
    assert {s.branch for s in flow.steps} == {"main", "success", "failure"}
    assert all(s.evidence.path in SOURCES for s in flow.steps)
    assert graph.flows[0].partial


def test_orm_migrations_and_unresolved_key():
    graph = visualize(
        make_snapshot(
            {
                "models.py": """from sqlalchemy import Column, Integer
class User(Base):
    __tablename__ = 'users'
    id = Column(Integer, primary_key=True)""",
                "versions/add.py": """from alembic import op
import sqlalchemy as sa
def upgrade():
    op.create_table("posts",sa.Column("user_id",sa.Integer,sa.ForeignKey("users.id")))""",
                "db.sql": "-- CREATE TABLE f(id INT);\nCREATE TABLE e(x INT REFERENCES gone(id));",
            }
        )
    )
    assert {n.title for n in graph.nodes if n.kind == "entity"} == {"posts", "users", "e"}
    assert len([e for e in graph.edges if e.type == "foreign key"]) == 1


def test_fastapi_and_ambiguous_matches():
    files = {
        "client.ts": "fetch('/ping', {method:'POST'})",
        "routes.py": """from fastapi import FastAPI, HTTPException
app = FastAPI()
@app.post('/ping')
def ping():
    raise HTTPException(status_code=404)""",
    }
    result = visualize(make_snapshot(files))
    assert len(result.flows) == 1
    assert result.flows[0].steps[-1].branch == "failure"
    files["other.py"] = files["routes.py"]
    result = visualize(make_snapshot(files))
    assert len(result.flows) == 3 and all(f.partial for f in result.flows)
    assert not any(e.type == "requests" for e in result.edges)


def test_no_phantom_architecture():
    result = visualize(
        make_snapshot(
            {
                "package.json": '{"dependencies":{"pg":"1","express":"1"}}',
                "page.js": "// fetch('/api')\nconst msg = 'CREATE TABLE users(id int)'",
                "README.md": "PostgreSQL, Next.js, Redis",
            }
        )
    )
    assert [n.category for n in result.nodes if n.kind == "architecture"] == ["Application"]
    assert not result.flows and not any(n.kind == "entity" for n in result.nodes)
    assert not visualize(make_snapshot({})).nodes


def test_shadowed_fetch_and_unrelated_operations():
    graph = visualize(
        make_snapshot(
            {
                "local.ts": "function fetch(key: string) {}\nfetch('https://example.com');",
                "server.js": """import express from 'express';
import pg from 'pg';
const app = express();
app.get('/demo', (req,res) => {
  items.add(1);
  res.status(201).end();
});""",
            }
        )
    )
    assert len(graph.flows) == 1
    assert [s.type for s in graph.flows[0].steps] == ["route", "controller", "response"]
    assert not any(n.category == "External APIs" for n in graph.nodes)
