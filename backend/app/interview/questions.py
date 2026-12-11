"""Deterministic questions. Design prompts never imply that a feature is deployed."""

from app.intelligence.parser import identity
from app.interview.schema import Bank, Question
from app.learning.context import Course, label
from app.learning.schema import Fact

# The last two elements give a checkable concept and a concrete way to explain it.
TOPICS = {
    "Project overview": (
        "How would you introduce this part of the project?",
        "scope",
        "Describe its scope using the indexed structure. A directory alone cannot establish "
        "the full product purpose.",
    ),
    "Technology fundamentals": (
        "What does this technology contribute here?",
        "dependency",
        "Trace the dependency from its source or configuration. A declaration alone does "
        "not prove execution.",
    ),
    "Implementation details": (
        "Where is this behavior defined and how would you check it?",
        "test",
        "Read the definition, then write a focused test with a normal and a boundary input.",
    ),
    "Architecture": (
        "Which boundary does this relationship cross?",
        "boundary",
        "Name the boundary between the two items. Distinguish a static dependency from "
        "an observed runtime call.",
    ),
    "Database": (
        "What persistence evidence is present and how would you verify integrity?",
        "constraint",
        "Inspect the schema for a constraint and test an invalid write. A driver "
        "import by itself cannot establish a table or its keys.",
    ),
    "Authentication": (
        "What does this tell you about identity checks?",
        "authorization",
        "Verify how identity is established and check authorization separately. A library "
        "reference cannot prove that every endpoint is protected.",
    ),
    "APIs": (
        "How would you verify the request contract?",
        "response",
        "Compare the request method and path with the handler, then check the response for "
        "both valid and invalid inputs. A static match cannot establish what ran.",
    ),
    "Security": (
        "What security check would you add at this boundary?",
        "validation",
        "Identify the untrusted input, define validation rules and test rejection. "
        "Treat this as a proposed check, not an observed vulnerability.",
    ),
    "Performance": (
        "How would you investigate a suspected slowdown here?",
        "baseline",
        "Measure a baseline on repeatable inputs, profile the hot path and compare the "
        "same workload after one change. Do not claim a speedup without measurements.",
    ),
    "Scalability": (
        "How would you test this under increasing load?",
        "throughput",
        "Increase concurrency gradually and measure throughput, tail latency and errors. "
        "Locate saturation before proposing a scaling change.",
    ),
    "Engineering trade-offs": (
        "What alternative would you consider for this design?",
        "coupling",
        "Compare the current boundary with an adapter. An adapter can reduce "
        "coupling at the cost of another interface to maintain.",
    ),
}
LEVELS = {
    "Beginner": ("Explain in plain language.", "", ""),
    "Intermediate": (
        "Give a verification step.",
        "verification",
        "For verification, compare the cited source with the corresponding caller or test.",
    ),
    "Advanced": (
        "Describe a failure mode and the evidence needed to distinguish it.",
        "failure",
        "A failure could follow a change to this boundary. Reproduce it with a "
        "controlled case, compare before and after, and rule out unrelated changes.",
    ),
}


def bank(course: Course) -> Bank:
    roadmap = course.roadmap
    result = Bank(
        snapshot_id=roadmap.snapshot_id,
        repository=roadmap.repository,
        provider=roadmap.provider,
        questions=[],
    )
    if not course.chapters:
        return result
    chapters = roadmap.chapters
    contexts = {c.id: course.context(c.id, "revision") for c in chapters}
    areas = {course.nodes[c.id].category: c for c in chapters}
    root = chapters[0]
    source = next(
        (
            c
            for c in sorted(chapters, key=lambda item: item.title.endswith(".d.ts"))
            if course.nodes[c.id].kind == "file"
            and contexts[c.id].facts["E1"].relationship == "defines"
        ),
        root,
    )
    tech = next(
        (
            c
            for c in chapters
            if contexts[c.id].facts["E1"].relationship
            in {"uses", "referenced", "configured", "declared"}
        ),
        None,
    )
    api = next(
        (e for e in course.edges if e.type == "requests" and course.nodes[e.source].kind == "file"),
        None,
    )
    for category, (prompt, concept, explanation) in TOPICS.items():
        chapter = source
        if category == "Project overview":
            chapter = root
        elif category == "Technology fundamentals":
            if not tech:
                continue
            chapter = tech
        elif category in {"Database", "Authentication"}:
            if category not in areas:
                continue
            chapter = areas[category]
        elif category == "APIs":
            if not api and "External APIs" not in areas and not course.flows:
                continue
            chapter = areas.get("Backend", areas.get("External APIs", source))
        elif category == "Architecture":
            chapter = areas.get("Backend", areas.get("Frontend", root))
        elif category == "Security":
            chapter = areas.get("Authentication", areas.get("Backend", source))
        elif category == "Implementation details" and source == root:
            continue
        context = contexts[chapter.id]
        fact = context.facts["E1"]
        if category == "Project overview" and source != root:
            definition = contexts[source.id].facts["E1"]
            fact = Fact(
                source=label(course.snapshot.name),
                relationship="includes",
                target=definition.target,
                evidence=definition.evidence,
                excerpt=definition.excerpt,
            )
            explanation = (
                f"I would start in {definition.source}, where this definition "
                "illustrates the scope of the code. I would check its callers before "
                "describing the wider application."
            )
        elif category == "Implementation details":
            explanation = (
                f"I would test {fact.target} through its public interface, starting "
                "with one ordinary input and one edge case. I would compare the actual "
                "result with the contract before changing the implementation."
            )
        elif category == "Technology fundamentals":
            explanation = (
                f"The dependency is visible in {fact.evidence.path}. I would inspect "
                "the imported names or configuration to distinguish a tooling dependency "
                "from an application dependency."
            )
        elif category == "Database":
            key = next((edge for edge in course.edges if edge.type == "foreign key"), None)
            if key:
                fact = course.describe(key)
                fact.relationship = "references"
                explanation = (
                    f"The foreign key constraint maps {key.label}. I would test a "
                    "valid reference and a missing parent in an isolated database."
                )
        elif category == "APIs" and api:
            fact = course.describe(api)
            fact = fact.model_copy(
                update={"relationship": "requests " + label(api.label) + " from"}
            )
        elif category == "APIs" and course.flows:
            flow = course.flows[0]
            fact = Fact(
                source=flow.method,
                relationship="path",
                target=label(flow.path),
                evidence=flow.steps[0].evidence,
                excerpt="",
            )
        elif category == "Architecture":
            fact = next((f for f in context.facts.values() if f.relationship == "imports"), fact)
            if fact.relationship == "imports":
                explanation = (
                    f"The module boundary means a change to the exports of {fact.target} "
                    f"could break {fact.source}. An import alone cannot prove execution."
                )
        anchor = f"{fact.source} {fact.relationship} {fact.target}"
        for level, (task, extra, detail) in LEVELS.items():
            concepts = list(
                dict.fromkeys([fact.source, fact.target, concept] + ([extra] if extra else []))
            )
            result.questions.append(
                Question(
                    id=identity(roadmap.commit_sha, chapter.id, category, level),
                    category=category,
                    difficulty=level,
                    chapter_id=chapter.id,
                    chapter_title=chapter.title,
                    prompt=f"{prompt} Use {fact.source} and {fact.target} as your example. {task}",
                    expected_concepts=concepts,
                    reference_answer=f"{anchor}. {explanation} {detail}".strip(),
                    fact=fact,
                )
            )
    return result
