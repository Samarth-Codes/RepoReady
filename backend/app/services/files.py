"""Select text inputs without checking out or interpreting repository code."""

import re
import unicodedata
from pathlib import PurePosixPath

MAX_FILE_BYTES = 256 * 1024
MAX_TOTAL_BYTES = 4 * 1024 * 1024
MAX_FILES = 200
MAX_ENTRIES = 10_000

EXCLUDED = {
    ".git",
    "node_modules",
    "vendor",
    "dist",
    "build",
    "target",
    "coverage",
    "generated",
    "__generated__",
    "__pycache__",
    ".next",
    ".nuxt",
    ".venv",
    "venv",
    "out",
    "bin",
    "obj",
    "third_party",
    "third-party",
    ".cache",
    ".terraform",
    ".gradle",
    ".yarn",
    "bower_components",
}
MANIFESTS = {
    "package.json",
    "pyproject.toml",
    "setup.py",
    "setup.cfg",
    "pipfile",
    "go.mod",
    "cargo.toml",
    "pom.xml",
    "build.gradle",
    "build.gradle.kts",
    "composer.json",
    "gemfile",
    "mix.exs",
    "pubspec.yaml",
    "deno.json",
    "pnpm-workspace.yaml",
    "environment.yml",
    "podfile",
}
LANGUAGES = {
    ".py": "Python",
    ".pyi": "Python",
    ".js": "JavaScript",
    ".jsx": "JavaScript",
    ".mjs": "JavaScript",
    ".cjs": "JavaScript",
    ".ts": "TypeScript",
    ".tsx": "TypeScript",
    ".mts": "TypeScript",
    ".cts": "TypeScript",
    ".java": "Java",
    ".kt": "Kotlin",
    ".go": "Go",
    ".rs": "Rust",
    ".c": "C",
    ".h": "C",
    ".cpp": "C++",
    ".hpp": "C++",
    ".cc": "C++",
    ".cs": "C#",
    ".rb": "Ruby",
    ".php": "PHP",
    ".swift": "Swift",
    ".sh": "Shell",
    ".bash": "Shell",
    ".sql": "SQL",
    ".html": "HTML",
    ".css": "CSS",
    ".scss": "SCSS",
    ".vue": "Vue",
    ".svelte": "Svelte",
    ".dart": "Dart",
    ".ex": "Elixir",
    ".scala": "Scala",
    ".lua": "Lua",
    ".r": "R",
    ".proto": "Protocol Buffers",
    ".graphql": "GraphQL",
    ".tf": "Terraform",
    ".ps1": "PowerShell",
    ".sol": "Solidity",
}
CONFIG = {
    ".json": "JSON",
    ".jsonc": "JSON",
    ".yml": "YAML",
    ".yaml": "YAML",
    ".toml": "TOML",
    ".ini": "INI",
    ".cfg": "INI",
    ".xml": "XML",
    ".conf": "Config",
    ".properties": "Config",
}
DOCS = {".md": "Markdown", ".mdx": "MDX", ".rst": "reStructuredText", ".adoc": "AsciiDoc"}

PRIVATE_KEY = re.compile(
    r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----.*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|\Z)", re.S
)
SECRET = re.compile(
    r"(?i)(?:github_pat_[\w]+|gh[pousr]_[\w]{12,}|(?:AKIA|ASIA)[A-Z0-9]{16}|"
    r"sk-[\w-]{12,}|sk_(?:live|test)_[\w]+|xox[baprs]-[\w-]+|AIza[\w-]{30,}|"
    r"eyJ[\w-]+\.[\w-]+\.[\w-]+|(?:bearer|basic)\s+[\w.+/=-]+|"
    r"[a-z][a-z0-9+.-]{1,20}://[^\s/]+@[^\s]+)"
)
ASSIGNMENT = re.compile(
    r"""(?i)(?:password|passwd|pwd|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|"""
    r"""authorization|credential|auth[_-]?key|client[_-]?secret)[\w.-]{0,64}["']?\s*[:=]"""
)


def redact(text: str) -> str:
    text = PRIVATE_KEY.sub("[REDACTED]", text)
    lines = []
    secret_indent = None
    for line in text.split("\n"):
        indent = len(line) - len(line.lstrip())
        if secret_indent is not None:
            if not line.strip() or indent > secret_indent:
                continue
            secret_indent = None
        match = ASSIGNMENT.search(line)
        if match:
            if line[match.end() :].strip() in {"", "|", ">", "|-", ">-", "|+", ">+"}:
                secret_indent = indent
            line = line[: match.end()] + " [REDACTED]"
        lines.append(SECRET.sub("[REDACTED]", line))
    return "\n".join(lines)


def classify(path: str) -> tuple[str, str] | None:
    if not path or len(path.encode()) > 1000 or "\\" in path or ":" in path:
        return None
    if any(unicodedata.category(c) in {"Cc", "Cf", "Cs"} for c in path):
        return None
    parts = path.casefold().split("/")
    if any(part in {"", ".", ".."} or part in EXCLUDED for part in parts):
        return None
    name = parts[-1]
    if name.startswith((".env", "credentials.", "secrets.", "id_rsa", "service-account")):
        return None
    if name in {
        "package-lock.json",
        "npm-shrinkwrap.json",
        "pnpm-lock.yaml",
        "yarn.lock",
        "composer.lock",
        "bun.lock",
        "go.sum",
        "flake.lock",
        "cargo.lock",
    }:
        return None
    if any(marker in name for marker in (".min.", ".generated.", ".gen.", ".bundle.", ".pb.")):
        return None
    if redact(path) != path:
        return None
    suffix = PurePosixPath(name).suffix
    if (
        name in MANIFESTS
        or (name.startswith("requirements") and suffix == ".txt")
        or suffix == ".csproj"
    ):
        return "manifest", CONFIG.get(suffix, LANGUAGES.get(suffix, "Text"))
    if (
        suffix in DOCS
        or name in {"readme", "license", "changelog", "contributing"}
        or (
            suffix == ".txt"
            and (name.startswith(("readme", "license", "changelog")) or "docs" in parts)
        )
    ):
        return "documentation", DOCS.get(suffix, "Text")
    if name.startswith("dockerfile") or name in {
        "makefile",
        ".gitignore",
        ".dockerignore",
        ".editorconfig",
    }:
        return "configuration", "Dockerfile" if name.startswith("dockerfile") else "Config"
    if suffix in CONFIG:
        return "configuration", CONFIG[suffix]
    if suffix in LANGUAGES:
        return "source", LANGUAGES[suffix]
    return None


def safe_text(content: bytes) -> str | None:
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        return None
    if re.search(r"[\x00-\x08\x0b\x0e-\x1f\x7f]", text):
        return None
    if text.startswith("version https://git-lfs.github.com/spec/"):
        return None
    if re.search(r"(?i)@generated|auto[- ]generated|code generated .*do not edit", text[:1024]):
        return None
    return redact(text)
