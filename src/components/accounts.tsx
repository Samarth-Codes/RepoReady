"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, loadProfile, personal, profile, type Profile } from "@/data/account";
import type { Card, StudyUnit } from "@/data/course-api";
import { Button } from "./ui/button";

const Account = createContext<Profile | undefined>(undefined);
export function useAccount() { return useContext(Account); }

export function AccountProvider({children}: {children: ReactNode}) {
  const [identity, setIdentity] = useState<Profile>();
  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    void profile().then((initial) => {
      if (!active) return;
      setIdentity(initial);
      if (initial.expires_at) timer = window.setTimeout(() => location.reload(), Math.max(1000, Date.parse(initial.expires_at) - Date.now()));
    });
    async function refresh() {
      try {
        const [before, after] = await Promise.all([profile(), loadProfile()]);
        if (active && before.csrf !== after.csrf) location.reload();
      } catch { /* An offline Trackline demo needs no account. */ }
    }
    const channel = new BroadcastChannel("repoready-account");
    channel.onmessage = () => location.reload();
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    return () => { active = false; channel.close(); clearTimeout(timer); window.removeEventListener("focus",refresh); window.removeEventListener("pageshow",refresh); };
  }, []);
  return <Account.Provider value={identity}>{children}</Account.Provider>;
}

export function SignIn() {
  const account = useAccount();
  if (!account) return null;
  if (account.user) return <Link className="text-control account-name" href="/dashboard/">@{account.user.login}</Link>;
  return account.enabled ? <a className="text-control" href={api + "/auth/github"}>Sign in with GitHub</a> : null;
}

type Repo = { snapshot_id: string; owner: string; name: string; commit_sha: string };
type History = { owner:string; name:string; id: string; snapshot_id: string; created_at: string; mode: string; turns: number; topics: string[] };
export type Entry = {chapter_id:string; note:string; completed:boolean; revision:boolean; bookmarked:boolean; flashcards:Card[]};

export function AccountLibrary() {
  const account = useAccount();
  const [repos,setRepos] = useState<Repo[]>();
  const [history,setHistory] = useState<History[]>([]);
  const [error,setError] = useState("");
  useEffect(() => {
    if (!account?.user) return;
    let active = true;
    void Promise.all([personal<Repo[]>("/me/library"),personal<History[]>("/me/interviews")]).then(([items,records]) => {
      if (active) {setRepos(items); setHistory(records);}
    }).catch(() => setError("Could not load your library. Reload to try again."));
    return () => {active=false;};
  }, [account]);
  const [loading,setLoading] = useState(false);
  const [end,setEnd] = useState({library:false,interviews:false});
  async function more(kind:"library"|"interviews") {
    if (loading) return;
    setLoading(true);
    setError("");
    try {
      if (kind==="library") {
        const page=await personal<Repo[]>("/me/library?offset="+(repos?.length ?? 0));
        setRepos([...(repos ?? []),...page]);
        setEnd({...end,library:page.length<25});
      } else {
        const page=await personal<History[]>("/me/interviews?offset="+history.length);
        setHistory([...history,...page]);
        setEnd({...end,interviews:page.length<25});
      }
    } catch {setError("Could not load more records. Please retry.");}
    finally {setLoading(false);}
  }
  async function change(path:string, warning?:string) {
    if (warning && !window.confirm(warning)) return;
    try {
      await personal(path,warning ? "DELETE":"POST");
      const channel = new BroadcastChannel("repoready-account");
      channel.postMessage("changed");
      channel.close();
      location.replace("/dashboard/");
    } catch {setError("Could not update your account. Reload to try again.");}
  }
  if (!account) return null;
  if (!account.user) return <p className="account-strip">{account.enabled ? "Sign in with GitHub to save repositories, notes and interview history." : "GitHub sign-in is unavailable. Trackline is open to everyone."}</p>;
  return <section className="account-panel" aria-label="My account">
    <div className="account-strip"><strong>{account.user.name || account.user.login}</strong>
      <button className="text-control" onClick={() => change("/auth/logout")}>Sign out</button></div>
    {error && <p role="alert">{error}</p>}
    {repos?.length === 0 && <p>Save a snapshot or start a chapter to add it here.</p>}
    {repos?.map(({snapshot_id:id,owner,name,commit_sha}) => <article key={id} className="library-item">
      <div className="library-item-caption"><span>Saved snapshot · {commit_sha.slice(0,10)}</span>
        <button onClick={() => change("/me/library/"+id,"Remove this snapshot and delete your notes, progress and interviews for it?")}>Remove</button></div>
      <div><h2><Link href={"/snapshot/?id="+id}>{owner}/{name}</Link></h2>
      <div className="account-strip"><Link className="text-control" href={"/learn/?id="+id}>Progress & notes</Link>
      <Link className="text-control" href={"/interview/?id="+id}>Practice</Link></div></div>
      <Button asChild variant="outline"><Link href={"/snapshot/?id="+id}>Open snapshot</Link></Button>
    </article>)}
    {!!repos && repos.length>=25 && !end.library && <Button variant="outline" disabled={loading} onClick={()=>more("library")}>More repositories</Button>}
    {history.length > 0 && <section><h2>Interview history</h2>{history.map(item => {
      return <Link key={item.id} className="account-strip" href={"/interview/?id="+item.snapshot_id+"&session="+item.id}>
        <strong>{item.owner}/{item.name} · {item.mode}</strong>
        <span>{new Date(item.created_at).toLocaleString()} · {item.turns} answers</span>
        <span>{item.topics.join(" · ")}</span>
      </Link>;
    })}</section>}
    {history.length>=25 && !end.interviews && <Button variant="outline" disabled={loading} onClick={()=>more("interviews")}>Older interviews</Button>}
    <details><summary>Privacy & deletion</summary>
      <p>Deleting study data removes your library, progress, bookmarks, notes, cards and interviews. Shared public source snapshots remain. If Gemini is enabled, selected public excerpts and submitted interview answers may be processed by Google. Personal notes stay in RepoReady.</p>
      <div className="account-strip"><button onClick={() => change("/me/data","Permanently delete all study data and interviews? Your account will remain.")}>Delete study data</button>
      <button onClick={() => change("/me/account","Permanently delete your account and all study data? This signs you out everywhere.")}>Delete account</button></div>
    </details>
  </section>;
}

export function SaveSnapshot({id}:{id:string}) {
  const account = useAccount();
  const [label,setLabel] = useState("Save repository");
  if (!account?.user) return null;
  return <button className="text-control" disabled={label==="Saved"} onClick={async () => {
    try { await personal("/me/library/"+id,"PUT"); setLabel("Saved"); }
    catch { setLabel("Could not save · Retry"); }
  }}>{label}</button>;
}

export function StudyNotes({unit}:{unit:StudyUnit}) {
  const account = useAccount();
  const [entry,setEntry] = useState<Entry>();
  const [note,setNote] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const path = "/me/study/"+unit.snapshot_id+"/"+encodeURIComponent(unit.chapter.id);
  useEffect(() => {
    if (!account?.user) return;
    let active = true;
    void personal<Entry>(path,"PATCH",{}).then(row => {
      if (active) { setEntry(row); setNote(row.note); }
    }).catch(() => setError("Could not open your notes. Reload to try again."));
    return () => {active=false;};
  },[path,account]);
  async function update(change:Partial<Entry>) {
    setBusy(true);
    setError("");
    try {setEntry(await personal<Entry>(path,"PATCH",change));}
    catch {setError("Changes could not be saved. Please try again.");}
    finally {setBusy(false);}
  }
  if (!account?.user) return <p>Sign in to save progress and private notes.</p>;
  return <section className="lesson-section private-study">
    <h2>Personal notes</h2>
    {error && <p role="alert">{error}</p>}
    {entry && <>
      <textarea aria-label="Personal notes" rows={4} maxLength={12000} value={note} onChange={e=>setNote(e.target.value)} />
      <div className="account-strip">
        <Button disabled={busy || note===entry.note} onClick={()=>update({note})}>{note===entry.note && note ? "Note saved":"Save note"}</Button>
        <Button variant="outline" disabled={busy} aria-pressed={entry.bookmarked} onClick={()=>update({bookmarked:!entry.bookmarked})}>{entry.bookmarked?"Bookmarked":"Bookmark"}</Button>
        <Button variant="outline" disabled={busy} aria-pressed={entry.revision} onClick={()=>update({revision:!entry.revision})}>{entry.revision?"In revision list":"Add to revision"}</Button>
        <Button variant="outline" disabled={busy} onClick={()=>update({flashcards:entry.flashcards.length ? []:unit.lesson.flashcards})}>{entry.flashcards.length?"Remove saved cards":"Save flashcards"}</Button>
      </div>
      {entry.flashcards.map((card,i)=><details key={i}><summary>{card.question}</summary><p>{card.answer}</p></details>)}
      <Button disabled={busy} aria-pressed={entry.completed} onClick={()=>update({completed:!entry.completed})}>{entry.completed?"Completed":"Mark complete"}</Button>
    </>}
  </section>;
}
