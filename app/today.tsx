"use client";
// ☀️ Today: upcoming reminders and the to-do list (Velo adds to both in chat; you can too).
import { useEffect, useState } from "react";
import { api, data } from "./lib/api";
import { confirmAsk } from "./lib/dialog";

type Reminder = { id: string; text: string; remind_at: string; status: string };
type Ongoing = { characterId: string; kind: string; who: string; title: string; portrait: string | null };
type Task = { id: string; text: string; due_date: string | null; done: boolean };
// 🧭 Where everyone is right now, worked out from her shift and her classes in her own time zone.
type Out = { id: string; name: string; portrait_url: string | null; where: string; place: string; placeId: string; emoji: string; until: string; local: boolean };
const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

type Ev = { id: string; source: "event" | "plan"; title: string; details: string; day: string; time: string; who: { id: string; name: string; portrait: string | null }[]; shoot?: boolean };
type EvForm = { id: string; source: "event" | "plan"; title: string; day: string; time: string; details: string; ids: string[]; orig: string };
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const timeLabel = (t: string) => (t ? new Date(`2000-01-01T${t}:00`).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "");
const formKey = (f: { title: string; day: string; time: string; details: string; ids: string[] }) => JSON.stringify([f.title.trim(), f.day, f.time, f.details.trim(), [...f.ids].sort()]);

/** 📅 Everything coming up, soonest first: the events you add (with any characters in them) and the plans made in chat. */
function Events({ refresh, onChat, onGroup }: { refresh: number; onChat?: (id: string) => void; onGroup?: (id: string) => void }) {
  const [evs, setEvs] = useState<Ev[] | null>(null);
  const [chars, setChars] = useState<{ id: string; name: string }[]>([]);
  const [form, setForm] = useState<EvForm | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const today = new Date().toLocaleDateString("en-CA");
  useEffect(() => { data<{ events: Ev[] }>("events.list", { today }).then(r => setEvs(r.events || [])).catch(() => setEvs([])); }, [refresh, tick, today]);
  useEffect(() => { api<{ characters: { id: string; name: string }[] }>("/api/characters", { action: "list" }).then(r => setChars((r.characters || []).map(c => ({ id: c.id, name: c.name })))).catch(() => {}); }, []);
  // ▶ The shoot begins: everyone booked is brought together at the studio as a group.
  const [starting, setStarting] = useState("");
  const startShoot = async (e: Ev) => {
    if (starting) return;
    setStarting(e.id);
    try {
      const r = await data<{ groupId?: string; characterId?: string }>("events.start", { id: e.id });
      setTick(t => t + 1); // the event is gone from the list now
      if (r.groupId) onGroup?.(r.groupId); else if (r.characterId) onChat?.(r.characterId);
    } catch (x) {
      setTick(t => t + 1); void confirmAsk(x instanceof Error ? x.message : "Couldn't start it.", { yes: "OK" }); }
    setStarting("");
  };
  const blank: EvForm = { id: "", source: "event", title: "", day: today, time: "", details: "", ids: [], orig: "" };
  const edit = (e: Ev) => { const f = { id: e.id, source: e.source, title: e.title, day: e.day, time: e.time, details: e.details, ids: e.who.map(w => w.id) }; setErr(""); setForm({ ...f, orig: formKey(f) }); };
  const save = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!form || busy) return;
    setBusy(true); setErr("");
    try {
      const body = { source: form.source, id: form.id, title: form.title, day: form.day, time: form.time, details: form.details, characterIds: form.ids };
      await data(form.id ? "events.update" : "events.add", body);
      setForm(null); setTick(t => t + 1);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save it."); }
    setBusy(false);
  };
  const del = async (e: Ev) => {
    if (!(await confirmAsk(e.source === "plan" ? `Call off "${e.title}"? Are you sure?` : `Delete "${e.title}"? Are you sure?`))) return;
    await data("events.delete", { id: e.id, source: e.source }).catch(() => {});
    setTick(t => t + 1);
  };
  const dirty = !!form && !!form.title.trim() && !!form.day && formKey(form) !== form.orig;
  return (
    <div data-testid="todo-events" style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <span style={{ fontWeight: 700, fontSize: 14 }}>📅 Coming up</span>
        {!form && <button className="ghost" onClick={() => { setErr(""); setForm(blank); }} data-testid="event-add" style={{ padding: "4px 10px", fontSize: 13 }}>＋ Add event</button>}
      </div>
      {form && (
        <form onSubmit={save} data-testid="event-form" style={{ display: "grid", gap: 8, border: "1px solid var(--border)", borderRadius: 12, padding: 10, marginBottom: 10 }}>
          <input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="What's happening?" aria-label="Event name" maxLength={120} autoFocus />
          <div className="row" style={{ gap: 8 }}>
            <input type="date" value={form.day} onChange={e => setForm({ ...form, day: e.target.value })} aria-label="Date" style={{ flex: 1 }} />
            <input type="time" value={form.time} onChange={e => setForm({ ...form, time: e.target.value })} aria-label="Time (optional)" style={{ flex: 1 }} />
          </div>
          <textarea value={form.details} onChange={e => setForm({ ...form, details: e.target.value })} placeholder="Optional details — where, what to wear…" aria-label="Details" rows={2} maxLength={600} />
          {form.source === "event" ? (
            <div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>Who&apos;s in it (optional)</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {chars.map(c => {
                  const on = form.ids.includes(c.id);
                  return <button type="button" key={c.id} onClick={() => setForm({ ...form, ids: on ? form.ids.filter(x => x !== c.id) : [...form.ids, c.id] })} aria-pressed={on} data-testid={`event-who-${c.id}`}
                    style={{ padding: "4px 10px", borderRadius: 999, fontSize: 13, border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`, background: on ? "rgba(124,140,255,0.2)" : "var(--surface2)", color: "var(--text)", cursor: "pointer" }}>{on ? "✓ " : ""}{c.name}</button>;
                })}
                {!chars.length && <span className="muted" style={{ fontSize: 12 }}>No characters yet.</span>}
              </div>
            </div>
          ) : <div className="muted" style={{ fontSize: 12 }}>Planned in chat with {form.ids.length ? "them" : "a character"} — you can change the name, date, time and details.</div>}
          {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>⚠️ {err}</div>}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" disabled={!dirty || busy}>{busy ? "Saving…" : form.id ? "Save" : "Add event"}</button>
            <button type="button" className="ghost" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      )}
      {evs === null ? <div className="muted">Loading…</div> : !evs.length ? (
        <div className="muted" style={{ fontSize: 14 }}>Nothing coming up. Add an event, or make plans with someone in chat.</div>
      ) : evs.map(e => (
        <div key={`${e.source}:${e.id}`} data-testid="event-row" style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "8px 0", borderTop: "1px solid var(--border)" }}>
          <div style={{ minWidth: 74, fontSize: 12 }}>
            <div style={{ fontWeight: 700 }}>{e.day === today ? "Today" : dayLabel(e.day)}</div>
            <div className="muted">{timeLabel(e.time)}</div>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{e.title}</div>
            {e.details && <div className="muted" style={{ fontSize: 12 }}>{e.details}</div>}
            {e.shoot && e.day <= today && <button className="btn" onClick={() => void startShoot(e)} disabled={!!starting} data-testid="event-start" style={{ padding: "6px 16px", fontSize: 14, marginTop: 6 }}>{starting === e.id ? "Starting…" : "▶ Start"}</button>}
            {!!e.who.length && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
                {e.who.map(w => (
                  <button key={w.id} onClick={() => onChat?.(w.id)} style={{ display: "flex", alignItems: "center", gap: 4, padding: "2px 8px 2px 3px", borderRadius: 999, border: "1px solid var(--border)", background: "var(--surface2)", color: "var(--text)", fontSize: 12, cursor: onChat ? "pointer" : "default" }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {w.portrait ? <img src={w.portrait} alt="" width={18} height={18} style={{ width: 18, height: 18, borderRadius: "50%", objectFit: "cover" }} /> : <span aria-hidden>👤</span>}{w.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button onClick={() => edit(e)} aria-label={`Edit ${e.title}`} data-testid="event-edit" style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", fontSize: 16 }}>✏️</button>
          <button onClick={() => void del(e)} aria-label={`Delete ${e.title}`} style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", fontSize: 16 }}>🗑️</button>
        </div>
      ))}
    </div>
  );
}

export default function Today({ refresh, onChat, onGroup }: { refresh: number; onChat?: (characterId: string) => void; onGroup?: (groupId: string) => void }) {
  const [rems, setRems] = useState<Reminder[] | null>(null);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [draft, setDraft] = useState("");
  const [tick, setTick] = useState(0);
  const [out, setOut] = useState<Out[] | null>(null);

  useEffect(() => {
    data<{ reminders: Reminder[] }>("reminders.list").then(r => setRems(r.reminders)).catch(() => setRems([]));
    data<{ tasks: Task[] }>("tasks.list").then(r => setTasks(r.tasks)).catch(() => setTasks([]));
    api<{ out: Out[] }>("/api/characters", { action: "whereabouts" }).then(r => setOut(r.out)).catch(() => setOut([]));
  }, [refresh, tick]);

  const addTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim().slice(0, 300);
    if (!text) return;
    setDraft("");
    await data("tasks.add", { text }).catch(() => {});
    setTick(t => t + 1);
  };
  const toggle = async (t: Task) => {
    setTasks(ts => (ts || []).map(x => (x.id === t.id ? { ...x, done: !x.done } : x)));
    await data("tasks.toggle", { id: t.id, done: !t.done }).catch(() => setTick(x => x + 1));
  };
  const delTask = async (t: Task) => {
    if (!(await confirmAsk(`Delete "${t.text}"? Are you sure?`))) return;
    await data("tasks.delete", { id: t.id }).catch(() => {});
    setTick(x => x + 1);
  };
  const doneRem = async (r: Reminder) => {
    if (r.status === "pending" && !(await confirmAsk(`Cancel the reminder "${r.text}"? Are you sure?`))) return;
    await data("reminders.dismiss", { id: r.id }).catch(() => {});
    setTick(x => x + 1);
  };

  // 🛑 What is going on this minute — together in person, or on a video chat — and a way to
  // finish each one from here.
  const [ongoing, setOngoing] = useState<Ongoing[] | null>(null);
  const [ending, setEnding] = useState("");
  useEffect(() => { data<{ ongoing: Ongoing[] }>("ongoing").then(r => setOngoing(r.ongoing || [])).catch(() => setOngoing([])); }, [tick]);
  const end = async (o: Ongoing) => {
    const call = o.kind !== "person";
    if (!(await confirmAsk(call ? `End the video chat with ${o.who}?` : `Leave ${o.who}? You two are together right now.`,
      { yes: call ? "Hang up" : "Leave" }))) return;
    setEnding(o.characterId);
    await data(call ? "scene.end" : "inperson.end", { characterId: o.characterId }).catch(() => {});
    setEnding("");
    setTick(x => x + 1);
  };

  // 💬 Tapping anyone here opens their text thread.
  const go = (id: string) => onChat?.(id);
  const now = Date.now();
  return (
    <div style={{ width: "100%", minWidth: 0, maxWidth: "100%", padding: 16, display: "flex", flexDirection: "column", gap: 16 }}>
      {!!ongoing?.length && (
        <section className="card" data-testid="today-ongoing">
          <div style={{ fontWeight: 800, marginBottom: 10 }}>🟢 Going on right now</div>
          {ongoing.map(o => (
            <div key={`${o.kind}:${o.characterId}`} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0", borderTop: "1px solid var(--border)" }}>
              <button data-testid={`today-live-${o.characterId}`} onClick={() => go(o.characterId)}
                style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0, textAlign: "left", background: "none", border: "none", padding: 0, cursor: onChat ? "pointer" : "default", color: "inherit" }}>
                {o.portrait
                  ? <img src={o.portrait} alt="" width={34} height={34} style={{ width: 34, height: 34, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
                  : <span aria-hidden style={{ width: 34, height: 34, borderRadius: "50%", flexShrink: 0, background: "var(--surface2)", display: "grid", placeItems: "center", fontSize: 14, fontWeight: 700 }}>{o.who.slice(0, 1)}</span>}
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ fontWeight: 700, fontSize: 14 }}>{o.kind === "person" ? "🧍" : "🎥"} {o.who}</span>
                  <br />
                  <span className="muted" style={{ fontSize: 13 }}>{o.title || (o.kind === "person" ? "Together in person" : "On a video chat")}</span>
                </span>
              </button>
              <button className="ghost" data-testid={`today-end-${o.characterId}`} disabled={ending === o.characterId} onClick={() => void end(o)}
                style={{ flexShrink: 0, padding: "4px 10px", fontSize: 12, whiteSpace: "nowrap", color: "var(--bad)" }}>
                {ending === o.characterId ? "…" : o.kind === "person" ? "Leave" : "End call"}
              </button>
            </div>
          ))}
        </section>
      )}
      {/* 🧭 Who's out right now: on shift, in class, or away. Nobody here is guessing — it comes
          from her own hours in her own time zone, so it agrees with whatever she'd tell you. */}
      {!!out?.length && (
        <section className="card" data-testid="today-whereabouts">
          <div style={{ fontWeight: 800, marginBottom: 10 }}>🧭 Out right now</div>
          {out.map(o => (
            <button key={o.id} className="row" data-testid={`today-out-${o.id}`} onClick={() => go(o.id)}
              style={{ gap: 10, padding: "9px 0", borderTop: "1px solid var(--border)", alignItems: "center", width: "100%", textAlign: "left", background: "none", border: "none", borderTopStyle: "solid", cursor: onChat ? "pointer" : "default", color: "inherit" }}>
              {o.portrait_url
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={o.portrait_url} alt="" style={{ width: 32, height: 32, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
                : <span style={{ fontSize: 22 }}>{o.emoji}</span>}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{o.name}</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {o.emoji} {o.where === "work" ? (o.placeId ? `working at ${o.place}` : "at work") : o.where === "class" ? `in class${o.place && o.place !== "class" ? ` at ${o.place}` : ""}` : `away in ${o.place}`}
                  {o.until ? ` · until ${o.until}` : ""}
                </div>
              </div>
              {o.local && <span data-testid="out-local" className="muted" style={{ fontSize: 11, padding: "2px 8px", borderRadius: 999, border: "1px solid var(--border)" }}>nearby</span>}
            </button>
          ))}
        </section>
      )}
      <section className="card">
        <div style={{ fontWeight: 800, marginBottom: 10 }}>⏰ Reminders</div>
        {rems === null ? <div className="muted">Loading…</div> : !rems.length ? (
          <div className="muted" style={{ fontSize: 14 }}>Nothing coming up. Try telling Velo &quot;remind me to stretch at 3pm&quot;.</div>
        ) : rems.map(r => {
          const isDue = new Date(r.remind_at).getTime() <= now;
          return (
            <div key={r.id} className="row" style={{ padding: "8px 0", borderTop: "1px solid var(--border)" }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{r.text}</div>
                <div style={{ fontSize: 12, color: isDue ? "var(--accent)" : "var(--muted)" }}>{isDue ? "Due · " : ""}{when(r.remind_at)}</div>
              </div>
              <button className="ghost" onClick={() => doneRem(r)} style={{ padding: "6px 10px", fontSize: 13 }}>{isDue ? "Done" : "Cancel"}</button>
            </div>
          );
        })}
      </section>

      <section className="card">
        <div style={{ fontWeight: 800, marginBottom: 10 }}>✅ To-do</div>
        <Events refresh={refresh} onChat={onChat} />
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>Quick to-dos</div>
        <form onSubmit={addTask} className="row" style={{ marginBottom: 8 }}>
          <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="Add a to-do…" aria-label="Add a to-do" maxLength={300} />
          <button className="btn" disabled={!draft.trim()}>Add</button>
        </form>
        {tasks === null ? <div className="muted">Loading…</div> : !tasks.length ? (
          <div className="muted" style={{ fontSize: 14 }}>All clear. 🎉</div>
        ) : tasks.map(t => (
          <div key={t.id} className="row" style={{ padding: "8px 0", borderTop: "1px solid var(--border)" }}>
            <input type="checkbox" checked={t.done} onChange={() => toggle(t)} aria-label={`Done: ${t.text}`} style={{ width: 22, height: 22, flexShrink: 0, accentColor: "var(--accent)" }} />
            <div style={{ flex: 1, textDecoration: t.done ? "line-through" : undefined, color: t.done ? "var(--muted)" : undefined }}>
              {t.text}{t.due_date && <span className="muted" style={{ fontSize: 12 }}> · due {t.due_date}</span>}
            </div>
            <button onClick={() => delTask(t)} aria-label={`Delete ${t.text}`} style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", fontSize: 16 }}>🗑️</button>
          </div>
        ))}
      </section>
    </div>
  );
}
