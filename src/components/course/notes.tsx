"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Bookmark, BookOpen, Copy, Download, FilePenLine, Plus, Search, Star } from "lucide-react";
import { lessonPath, revisionNotes } from "@/data/learning";
import type { Flashcard, PersonalNote } from "@/data/learning-model";
import { sourceFile } from "@/data/files";
import { Code } from "../code";
import { useStudy } from "../progress";
import { Button } from "../ui/button";
import { PageHeading } from "./shell";

const levels = ["Quick revision", "Detailed notes", "Source-linked notes"] as const;
const flashcards: Flashcard[] = revisionNotes.map((note) => ({ id: note.id, prompt: note.title, answer: note.quick }));

export function NotesPage() {
  const notes = useStudy((state) => state.notes);
  const bookmarks = useStudy((state) => state.bookmarks);
  const revision = useStudy((state) => state.revision);
  const saveNote = useStudy((state) => state.saveNote);
  const toggleBookmark = useStudy((state) => state.toggleBookmark);
  const toggleRevision = useStudy((state) => state.toggleRevision);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "bookmarked" | "revision">("all");
  const [selected, setSelected] = useState(revisionNotes[0].id);
  const [chosenLevel, setLevel] = useState<typeof levels[number]>();
  const depth = useStudy((state) => state.depth);
  const level = chosenLevel ?? (depth === "Technical" ? "Detailed notes" : "Quick revision");
  const [editing, setEditing] = useState<PersonalNote | "new" | null>(null);
  const [flashOpen, setFlashOpen] = useState(false);
  const [flashIndex, setFlashIndex] = useState(0);
  const [reveal, setReveal] = useState(false);
  const [message, setMessage] = useState("");

  const visible = revisionNotes.filter((note) => {
    const searchable = [note.title, note.category, note.quick, note.detailed, note.source?.file].join(" ").toLowerCase();
    return searchable.includes(query.trim().toLowerCase()) && (filter === "all" || (filter === "bookmarked" ? bookmarks[note.id] : revision[note.chapter]));
  });
  const note = visible.find((entry) => entry.id === selected) ?? visible[0];
  const source = note?.source && sourceFile(note.source.file);
  const cards = flashcards.filter((card) => visible.some((entry) => entry.id === card.id));
  const card = cards[flashIndex % (cards.length || 1)];

  function exportMarkdown() {
    const generated = revisionNotes.map((note) => [
      "### " + note.title, "", note.quick, "", note.detailed,
      ...(note.source ? ["", "Source: `" + note.source.file + ":" + note.source.line + "`"] : []),
    ].join("\n"));
    const personal = notes.map((entry) => "### " + entry.title + "\n\n" + entry.body);
    const markdown = ["# Trackline revision notebook", "## Repository notes", ...generated, "## Personal notes", ...personal].join("\n\n") + "\n";
    const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "trackline-revision-notes.md";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 200);
    setMessage("Markdown export prepared.");
  }

  async function copyNote() {
    if (!note) return;
    const content = level === "Quick revision" ? note.quick : note.detailed;
    const citation = level === "Source-linked notes" && note.source ? "\n" + note.source.file + ":" + note.source.line : "";
    try {
      await navigator.clipboard.writeText(note.title + "\n" + content + citation);
      setMessage("Section copied.");
    } catch { setMessage("Clipboard access is unavailable. You can select the section text to copy it."); }
  }

  function submitPersonal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const body = String(form.get("body") ?? "").trim();
    if (!title || !body) { setMessage("Add a title and some note text."); return; }
    const id = editing && editing !== "new" ? editing.id : globalThis.crypto.randomUUID();
    saveNote({ id, title, body, updatedAt: new Date().toISOString() });
    setEditing(null);
    setMessage("Personal note saved.");
  }

  return <>
    <PageHeading title="Revision notebook" description="Recall the decisions, concepts, and source that explain how Trackline works.">
      <Button variant="outline" onClick={exportMarkdown}><Download /> Export Markdown</Button>
    </PageHeading>
    <p className="notebook-status" role="status">{message}</p>
    <div className="notebook">
      <div className="notebook-bar">
        <h2>Repository notes</h2>
        {card && <Button variant="outline" size="small" onClick={() => { setFlashOpen(!flashOpen); setReveal(false); }} aria-expanded={flashOpen}><BookOpen /> {flashOpen ? "Read notes" : "Review flashcards"}</Button>}
      </div>
      <aside className="notebook-index" aria-label="Repository notes index">
        <label className="notebook-search"><Search size={16} /><input aria-label="Search notes" placeholder="Search notes" value={query} onChange={(event) => { setQuery(event.target.value); setFlashIndex(0); setReveal(false); }} /></label>
        <label className="sr-only" htmlFor="note-filter">Filter notes</label>
        <select id="note-filter" value={filter} onChange={(event) => { setFilter(event.target.value as typeof filter); setFlashIndex(0); setReveal(false); }}>
          <option value="all">All repository notes</option><option value="bookmarked">Bookmarked notes</option><option value="revision">Marked for revision</option>
        </select>
        <div className="notebook-topics">
          {visible.map((entry) => <button key={entry.id} aria-pressed={entry.id === note?.id} onClick={() => { setSelected(entry.id); setFlashOpen(false); }}>
            <span><small>{entry.category}</small>{entry.title}</span>{bookmarks[entry.id] && <Bookmark size={14} />}
          </button>)}
          {!visible.length && <p>No repository notes match.</p>}
        </div>
      </aside>
      <section className="notebook-reading" aria-label="Repository notes">
        {flashOpen && card ? <div className="flashcard">
          <span className="flashcard-count">{flashIndex % cards.length + 1} of {cards.length}</span>
          <h2>{card.prompt}</h2>{reveal && <p>{card.answer}</p>}
          <Button onClick={() => setReveal(!reveal)}>{reveal ? "Hide answer" : "Reveal answer"}</Button>
          <div className="flashcard-nav">
            <Button variant="ghost" onClick={() => { setFlashIndex((flashIndex + cards.length - 1) % cards.length); setReveal(false); }}><ArrowLeft /> Previous</Button>
            <Button variant="ghost" onClick={() => { setFlashIndex((flashIndex + 1) % cards.length); setReveal(false); }}>Next <ArrowRight /></Button>
          </div>
        </div> : note && <>
          <div className="notebook-title"><h2>{note.title}</h2><Button size="icon" variant="outline" aria-pressed={!!bookmarks[note.id]} aria-label="Bookmark note" title="Bookmark note" onClick={() => toggleBookmark(note.id)}><Bookmark /></Button></div>
          <span className="note-category">{note.category}</span>
          <div className="segmented note-levels" aria-label="Note detail">{levels.map((item) => <button key={item} aria-pressed={level === item} onClick={() => setLevel(item)}>{item}</button>)}</div>
          <p className="note-text">{level === "Quick revision" ? note.quick : note.detailed}</p>
          {level === "Source-linked notes" && (source && note.source ? <Code file={source} line={note.source.line} length={note.source.length} /> : <p className="muted">This overview links to the related chapter for source examples.</p>)}
          <div className="notebook-actions">
            <Button variant="outline" size="small" onClick={() => void copyNote()}><Copy /> Copy section</Button>
            <Button variant="outline" size="small" aria-pressed={!!revision[note.chapter]} onClick={() => toggleRevision(note.chapter)}><Star /> {revision[note.chapter] ? "Marked for revision" : "Mark for revision"}</Button>
            <Link className="text-control" href={lessonPath(note.chapter)}>Open related chapter <ArrowRight size={14} /></Link>
          </div>
        </>}
        {!note && <p className="muted">Try another search or filter.</p>}
      </section>
    </div>
    <section className="personal-notes course-section">
      <div className="section-heading"><div><h2>Personal notes</h2><p>Your writing is saved in this browser.</p></div><Button variant="outline" onClick={() => setEditing("new")}><Plus /> Add personal note</Button></div>
      {editing && <form className="personal-form" key={editing === "new" ? "new" : editing.id} onSubmit={submitPersonal}>
        <label>Title<input name="title" required autoComplete="off" defaultValue={editing === "new" ? "" : editing.title} /></label>
        <label>Note<textarea name="body" required defaultValue={editing === "new" ? "" : editing.body} rows={5} /></label>
        <div className="inline-actions"><Button type="submit">Save note</Button><Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button></div>
      </form>}
      {notes.filter((entry) => (entry.title + " " + entry.body).toLowerCase().includes(query.trim().toLowerCase())).map((entry) => <article key={entry.id} className="personal-entry">
        <div><h3>{entry.title}</h3><p>{entry.body}</p></div><Button variant="ghost" size="small" onClick={() => setEditing(entry)}><FilePenLine /> Edit</Button>
      </article>)}
      {!notes.length && !editing && <p className="muted">Add an observation or an explanation in your own words.</p>}
    </section>
  </>;
}
