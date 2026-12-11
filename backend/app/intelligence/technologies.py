"""Exact package signals, separated by ecosystem and evidence channel."""

import json
import re
import tomllib
from pathlib import PurePosixPath

from app.intelligence.schema import Evidence, Technology

# Display name, category, npm packages, Python distributions/import roots.
RULES = [
    ("React", "library", "react react-dom", ""),
    ("AVA", "library", "ava", ""),
    ("tsd", "library", "tsd", ""),
    ("Axios", "library", "axios", ""),
    ("Requests", "library", "", "requests"),
    ("Pydantic", "library", "", "pydantic"),
    ("Next.js", "framework", "next", ""),
    ("Express", "framework", "express", ""),
    ("Vue", "framework", "vue", ""),
    ("FastAPI", "framework", "", "fastapi"),
    ("Django", "framework", "", "django"),
    ("Flask", "framework", "", "flask"),
    ("SQLAlchemy", "library", "", "sqlalchemy"),
    ("Prisma", "library", "@prisma/client prisma", ""),
    ("PostgreSQL", "database", "pg postgres", "psycopg psycopg2 psycopg2-binary asyncpg"),
    ("MongoDB", "database", "mongodb mongoose", "pymongo motor"),
    ("MySQL", "database", "mysql mysql2", "pymysql mysqlclient"),
    ("SQLite", "database", "sqlite3 better-sqlite3", "sqlite3 aiosqlite"),
    ("Redis", "database", "redis ioredis", "redis"),
    ("JWT", "authentication", "jsonwebtoken jose", "pyjwt jwt"),
    ("Passport", "authentication", "passport", ""),
    ("Auth.js", "authentication", "next-auth @auth/core", ""),
    ("OAuth", "authentication", "passport-oauth2", "oauthlib requests-oauthlib"),
    ("Stripe", "integration", "stripe @stripe/stripe-js", "stripe"),
    ("OpenAI", "integration", "openai", "openai"),
    ("AWS SDK", "integration", "aws-sdk", "boto3"),
    ("Celery", "infrastructure", "", "celery"),
    ("Docker", "infrastructure", "", ""),
    ("GitHub Actions", "infrastructure", "", ""),
]
CATEGORIES = {name: category for name, category, _, _ in RULES}
NPM = {pkg: name for name, _, packages, _ in RULES for pkg in packages.split()}
PYTHON = {pkg: name for name, _, _, packages in RULES for pkg in packages.split()}
IMAGES = {"postgres": "PostgreSQL", "redis": "Redis", "mongo": "MongoDB", "mysql": "MySQL"}
SECTIONS = {"dependencies", "devDependencies", "peerDependencies", "optionalDependencies"}


def npm_declarations(content):
    # Walk tokens after validating JSON, retaining the exact key line even in compact files.
    try:
        data = json.loads(content)
    except (ValueError, RecursionError):
        return
    if not isinstance(data, dict):
        return
    depth = 0
    section = None
    line = 1
    for match in re.finditer(r'"(?:[^"\\]|\\.)*"|[{}\[\]\n]', content):
        token = match[0]
        if token == "\n":
            line += 1
        elif token in "{[":
            depth += 1
        elif token in "}]":
            depth -= 1
        elif content[match.end() : match.end() + 1024].lstrip().startswith(":"):
            key = json.loads(token)
            if depth == 1:
                section = key
            elif depth == 2 and section in SECTIONS and isinstance(data.get(section), dict):
                if isinstance(data[section].get(key), str):
                    yield NPM.get(key), line


def python_declarations(content, toml):
    if toml:
        try:
            data = tomllib.loads(content)
        except (ValueError, RecursionError):
            return
        project = data.get("project")
        deps = project.get("dependencies") if isinstance(project, dict) else None
        if not isinstance(deps, list):
            return
        available = {v for v in deps if isinstance(v, str)}
    active = False
    in_dependencies = False
    for i, line in enumerate(content.split("\n"), 1):
        if toml:
            clean = line.partition("#")[0].strip()
            if clean.startswith("["):
                active = clean == "[project]"
                in_dependencies = False
            if not active:
                continue
            if re.match(r"^dependencies\s*=\s*\[", clean):
                in_dependencies = True
            if not in_dependencies:
                continue
            if clean.endswith("]"):
                in_dependencies = False
            specs = [s for s in re.findall(r"""["']([^'"]+)["']""", clean) if s in available]
        else:
            specs = [line.strip()]
        for spec in specs:
            match = re.match(r"([\w.-]+)(?=[\s\[<>=!~;@]|$)", spec)
            if match:
                yield PYTHON.get(match[1].lower().replace("_", "-")), i


def configuration(path, content):
    name = PurePosixPath(path).name.lower()
    for i, line in enumerate(content.split("\n"), 1):
        if name.startswith("dockerfile") and re.match(r"(?i)^\s*FROM\s+\S+", line):
            yield "Docker", i
        if name in {"compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"}:
            if re.match(r"^services:\s*(#.*)?$", line):
                yield "Docker", i
            image = re.match(
                r"""^\s+image:\s*["']?(?:docker.io/)?(?:library/)?([\w-]+)(?=[:@'"\s]|$)""", line
            )
            if image:
                yield IMAGES.get(image[1]), i
        if path.startswith(".github/workflows/") and name.endswith((".yml", ".yaml")):
            if re.match(r"^jobs:\s*(#.*)?$", line):
                yield "GitHub Actions", i


def detect(files, imports):
    found = {}
    languages = {f.path: f.language for f in files}

    def record(name, channel, proof):
        if name:
            found.setdefault(name, {}).setdefault(channel, {})[proof] = None

    for ref in imports:
        if ref.unresolved != "external":
            continue
        if languages[ref.evidence.path] == "Python":
            name = PYTHON.get(ref.module.split(".")[0].replace("_", "-"))
        else:
            parts = ref.module.split("/")
            package = "/".join(parts[:2]) if ref.module.startswith("@") else parts[0]
            name = NPM.get(package)
            if package.startswith("@aws-sdk/client-"):
                name = "AWS SDK"
        record(name, "referenced", ref.evidence)
    for file in sorted(files, key=lambda f: f.path):
        name = PurePosixPath(file.path).name.lower()
        channel = "declared"
        if name == "package.json":
            signals = npm_declarations(file.content)
        elif name == "pyproject.toml" or (
            name.startswith("requirements") and name.endswith(".txt")
        ):
            signals = python_declarations(file.content, name == "pyproject.toml")
        elif file.category == "configuration":
            channel = "configured"
            signals = configuration(file.path, file.content)
        else:
            continue
        for tech, line in signals:
            record(tech, channel, Evidence(path=file.path, start_line=line, end_line=line))
    return [
        Technology(
            name=name,
            category=CATEGORIES[name],
            **{key: list(proofs) for key, proofs in channels.items()},
        )
        for name, channels in sorted(found.items())
    ]
