"use client";
// Velo — the app shell: sign-in, the four tabs (💬 Chat, ☀️ Today, 🧠 Memory,
// ⚙️ Settings), the 📞 call screen, and due-reminder pop-ups.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { readPlace, savePlace, type Place } from "./lib/place";
import { useBack } from "./lib/back";
import { api, data } from "./lib/api";
import { VersionCard, UpdateBanner } from "./version";
import { confirmAsk, currentAsk, subscribeAsk } from "./lib/dialog";
import { VeloLogo, VeloLookPicker, applyVeloLook, useVeloLook } from "./avatar";
import VeloCall, { canCallVelo, primeSpeech } from "./call";
import Chat, { type ChatAdd } from "./chat";
type DropIn = { id: string; characterId: string; who: string; portrait: string | null; kind: "door" | "back" | "over"; line: string; hosting: { id: string; name: string } | null; away: { name: string } | null };
import { CallMedia, type Media } from "./media";
import Picagram from "./picagram";
import { CharacterStrip, CharacterEditor, CharacterFace, NewCharacterSheet, type Character } from "./characters";
import Gifts from "./gifts";
import { GroupChat, GroupMaker, type Group } from "./groups";
import { Boundary } from "./boundary";
import Gallery from "./gallery";
import AboutCard from "./about";
import CheckinsCard from "./notify";
import Today from "./today";
import { EarnedHost } from "./earned";
import Memory from "./memory";
import { timeZone } from "./lib/tz";
import ProCard, { AdminCard, PauseCard, GiftsAdminCard, BrainCard, PersonalityCard, ReplyLengthCard, PictureCard, VideoCard, WordingCard, CommentsCard, PlacesCard, UsageCard, type Profile } from "./pro";

type Tab = "chat" | "pica" | "gifts" | "today" | "memory" | "settings";
const TABS: { id: Tab; icon: string; label: string }[] = [
  { id: "chat", icon: "💬", label: "Chat" },
  { id: "pica", icon: "📸", label: "Picagram" },
  { id: "gifts", icon: "🎁", label: "Gifts" },
  { id: "today", icon: "☀️", label: "Today" },
  { id: "memory", icon: "🧠", label: "Memory" },
  { id: "settings", icon: "⚙️", label: "Settings" },
];
type User = { id: string; email: string };

export default function Home() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    api<{ user: User | null }>("/api/auth", { action: "me" }).then(r => setUser(r.user)).catch(() => setUser(null));
    const out = () => setUser(null);
    window.addEventListener("velo:signed-out", out);
    return () => window.removeEventListener("velo:signed-out", out);
  }, []);
  if (user === undefined) return <Center><VeloLogo size={96} /></Center>;
  if (!user) return <SignIn onIn={setUser} />;
  return <Main key={user.id} userId={user.id} onOut={() => setUser(null)} />;
}

function Center({ children }: { children: React.ReactNode }) {
  return <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>{children}</div>;
}

function SignIn({ onIn }: { onIn: (u: User) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signUp, setSignUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && password.length >= 8;
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true); setMsg("");
    try {
      const r = await api<{ user: User }>("/api/auth", { action: signUp ? "signup" : "signin", email: email.trim().toLowerCase(), password });
      onIn(r.user);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Couldn't sign in.");
      setBusy(false);
    }
  };
  return (
    <Center>
      <form onSubmit={go} style={{ width: "100%", maxWidth: 380, display: "flex", flexDirection: "column", gap: 12, alignItems: "stretch" }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, marginBottom: 8 }}>
          <VeloLogo size={128} />
          <h1 style={{ margin: 0, fontSize: 32 }}>Velo 2</h1>
          <div className="muted" style={{ textAlign: "center" }}>Your personal assistant and companion.</div>
        </div>
        <input type="email" inputMode="email" autoCapitalize="none" autoComplete="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} aria-label="Email" />
        <input type="password" autoComplete={signUp ? "new-password" : "current-password"} placeholder="Password (8+ characters)" value={password} onChange={e => setPassword(e.target.value)} aria-label="Password" />
        <button className="btn" disabled={!valid || busy}>{busy ? "…" : signUp ? "Create account" : "Sign in"}</button>
        {msg && <div style={{ color: "var(--muted)", fontSize: 14, textAlign: "center" }}>{msg}</div>}
        <button type="button" className="ghost" onClick={() => { setSignUp(s => !s); setMsg(""); }}>{signUp ? "I have an account — sign in" : "New here? Create an account"}</button>
      </form>
    </Center>
  );
}

type DueReminder = { id: string; text: string };

const urlParam = (k: string) => (typeof location === "undefined" ? null : new URLSearchParams(location.search).get(k));

function Main({ userId, onOut }: { userId: string; onOut: () => void }) {
  // Back from Stripe checkout / billing: open Settings. A tapped notification opens that chat. Otherwise: right where they were.
  const [place] = useState<Place>(() => (typeof window === "undefined" ? {} : readPlace(userId)));
  const [tab, setTab] = useState<Tab>(() => (urlParam("tab") === "settings" ? "settings" : urlParam("chat") ? "chat" : urlParam("dm") ? "pica" : place.tab && TABS.some(t => t.id === place.tab) ? place.tab : "chat"));
  const [name, setName] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileTick, setProfileTick] = useState(0);
  const [calling, setCalling] = useState(false);
  const [firstCall, setFirstCall] = useState(false);
  const [due, setDue] = useState<DueReminder[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [chatAdd, setChatAdd] = useState<ChatAdd | null>(null);
  const look = useVeloLook();
  // 🎭 Their characters: a chip row above the chat; the open chat is Velo (null) or one character.
  const [chars, setChars] = useState<Character[]>([]);
  const [portraits, setPortraits] = useState(false);
  const [brains, setBrains] = useState<string[]>([]);
  const [brainModels, setBrainModels] = useState<{ id: string; model: string }[]>([]);
  const [admin, setAdmin] = useState(false);
  // ⬅️ Back from any other tab goes to Chat first, and only then out of the app.
  useBack(tab !== "chat", () => setTab("chat"));
  // A tapped notification opens that chat (?chat=<character id>, or "velo").
  // 🔔 A notification about a DM: open her thread.
  const [picaDm, setPicaDm] = useState<string | null>(() => urlParam("dm"));
  const [withId, setWithId] = useState<string | null>(() => { const c = urlParam("chat"); return c ? (c !== "velo" ? c : null) : place.withId || null; });
  const [editing, setEditing] = useState<Character | "new" | null>(null);
  // 🗂️ Her card holds the long writing the list no longer carries, so it is fetched when you open
  // her. If that fails the card stays shut on purpose: opening it with empty boxes would save
  // blank over her personality and backstory the moment you touched anything.
  const openCard = async (c: Character) => {
    try {
      const r = await api<{ character: Character }>("/api/characters", { action: "get", id: c.id });
      setEditing({ ...c, ...r.character });
    } catch { await confirmAsk(`Couldn't open ${c.name}'s card just now — her details didn't load, and opening it without them could wipe them. Try again in a moment.`, { yes: "OK" }); }
  };
  // ✨ ＋ New first asks: make one for me (a filled-in draft), or start from scratch.
  const [newChar, setNewChar] = useState(false);
  const [draft, setDraft] = useState<Partial<Character> | null>(null);
  // 🖼️ The gallery: this chat's pictures, "me" for every picture of you, "all" for the lot, or a
  // group's own pictures.
  type GalleryWant = false | true | "me" | "all" | { group: string; title: string };
  const [gallery, setGallery] = useState<GalleryWant>(false);
  const [chatTick, setChatTick] = useState(0);
  useEffect(() => {
    api<{ characters: Character[]; portraits: boolean; admin: boolean; brains?: string[]; brainModels?: { id: string; model: string }[] }>("/api/characters", { action: "list" })
      .then(r => { setChars(r.characters); setPortraits(r.portraits); setAdmin(r.admin); setBrains(r.brains || []); setBrainModels(r.brainModels || []); }).catch(() => {});
  }, [userId, refresh]);
  const withChar = chars.find(c => c.id === withId) || null;
  // 👥 Group chats (you and 2–6 characters).
  const [groups, setGroups] = useState<Group[]>([]);
  const [groupId, setGroupId] = useState<string | null>(() => (urlParam("chat") ? null : place.groupId || null));
  const [groupsLoaded, setGroupsLoaded] = useState(false);
  const [makingGroup, setMakingGroup] = useState(false);
  // ⏱️ The group screen waits on this list, and the normal chat stands aside while it's coming —
  // so a request that never answers (rather than failing) left the app on its loading screen for
  // ever, with nothing on screen and nothing in the log. Fifteen seconds and we carry on without
  // it: the chat comes back, and a group you had open says it couldn't be reached.
  useEffect(() => {
    if (!userId) return;
    const give = setTimeout(() => setGroupsLoaded(true), 15_000);
    api<{ groups: Group[] }>("/api/groups", { action: "list" })
      .then(r => setGroups(r.groups)).catch(() => {})
      .finally(() => { clearTimeout(give); setGroupsLoaded(true); });
    return () => clearTimeout(give);
  }, [userId]);
  // 📍 Remember where they are.
  useEffect(() => { savePlace(userId, { tab, withId, groupId }); }, [userId, tab, withId, groupId]);
  // …and how far down they'd scrolled (Today, Memory, Settings): put back once the page has loaded after a reload.
  const mainRef = useRef<HTMLElement>(null);
  const scrollSave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restoring = useRef(true);
  const onMainScroll = () => {
    if (tab === "chat" || restoring.current) return;
    if (scrollSave.current) clearTimeout(scrollSave.current);
    scrollSave.current = setTimeout(() => { const y = mainRef.current?.scrollTop || 0; savePlace(userId, { scroll: { ...readPlace(userId).scroll, [tab]: y } }); }, 250);
  };
  useEffect(() => {
    const y = tab !== "chat" ? place.scroll?.[tab] || 0 : 0;
    if (!y) { restoring.current = false; return; }
    const started = Date.now();
    const t = setInterval(() => {
      const el = mainRef.current;
      if (el && el.scrollHeight - el.clientHeight >= y - 4) el.scrollTop = y;
      if ((el && Math.abs(el.scrollTop - y) < 4) || Date.now() - started > 4000) { clearInterval(t); restoring.current = false; }
    }, 100);
    return () => { clearInterval(t); restoring.current = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const inGroup = tab === "chat" && groups.find(g => g.id === groupId) || null;
  const pickChat = (id: string | null) => { setGroupId(null); setWithId(id); };
  // 👈👉 Swiping across a chat moves along the same list the dropdown shows: Velo, then everyone by
  // name, then the groups. It stops at either end rather than looping round.
  const hopChat = (dir: 1 | -1) => {
    const ids = ["velo", ...[...chars].sort((a, b) => a.name.localeCompare(b.name)).map(c => c.id), ...groups.map(g => g.id)];
    const i = ids.indexOf(groupId || withId || "velo");
    const next = i < 0 ? null : ids[i + dir];
    if (!next) return;
    if (groups.some(g => g.id === next)) { setWithId(null); setGroupId(next); }
    else pickChat(next === "velo" ? null : next);
  };
  // 🔴 Unread counts per chat ("velo" or character id). The open chat is marked read as it updates.
  const [unread, setUnread] = useState<Record<string, number>>({});
  // 🕒 When each chat's newest unread arrived, so the busiest one sits at the top of the list.
  const [newest, setNewest] = useState<Record<string, string>>({});
  const [picaNew, setPicaNew] = useState(0);
  const [picaOpen, setPicaOpen] = useState<string | null>(null); // a Picagram profile to open
  // 👆 One tap on a tab is the tab. 👆👆 Two on Picagram, quickly, is "take me back to the top" —
  // the way it works everywhere else — so you can get out of a profile or a thread without
  // backing out of each one. Anything you'd opened is closed and the feed is reloaded.
  const lastTap = useRef<{ id: Tab; at: number } | null>(null);
  const [picaHome, setPicaHome] = useState(0);
  // 📋 Bumped to drop the who-list open from here (two taps on the Chat tab).
  const [whoOpen, setWhoOpen] = useState(0);
  const tapTab = (id: Tab) => {
    const now = Date.now(), prev = lastTap.current;
    const twice = !!prev && prev.id === id && now - prev.at < 500;
    lastTap.current = { id, at: now };
    setTab(id);
    // 👆👆 Two taps on Chat: the list of who you can talk to drops down, the same as tapping the
    // name at the top. One tap is still just the tab.
    if (twice && id === "chat") setWhoOpen(n => n + 1);
    if (twice && id === "pica") {
      setPicaOpen(null); setPicaHome(n => n + 1);
      // Back to the top, and forget how far down you'd got, so it stays there.
      if (mainRef.current) mainRef.current.scrollTop = 0;
      if (userId) savePlace(userId, { scroll: { ...readPlace(userId).scroll, pica: 0 } });
    }
  };
  useEffect(() => {
    const key = withId || "velo";
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      if (tab === "chat") await data("chats.read", withId ? { characterId: withId } : {}).catch(() => {});
      // 📸 New Picagram posts since they last looked (the tab clears it).
      if (tab !== "pica") api<{ n: number; dms?: number }>("/api/pica", { action: "new" }).then(x => setPicaNew(x.n + (x.dms || 0))).catch(() => {});
      else setPicaNew(0);
      const r = await data<{ unread: Record<string, number>; newest?: Record<string, string> }>("chats.unread").catch(() => null);
      if (!r) return;
      const u = { ...r.unread };
      if (tab === "chat") delete u[key];
      setUnread(u);
      setNewest(r.newest || {});
      try { const total = Object.values(u).reduce((a, b) => a + b, 0); const n = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }; if (total) n.setAppBadge?.(total); else n.clearAppBadge?.(); } catch { /* no app badge */ }
    };
    tick();
    const t = setInterval(tick, 20000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, [userId, withId, tab, refresh]);
  const savedChar = (c: Character) => {
    setChars(cs => (cs.some(x => x.id === c.id) ? cs.map(x => (x.id === c.id ? { ...x, ...c } : x)) : [...cs, c]));
    setWithId(c.id);
    // Her chip also shows things the server works out (at work, in class, home) — ask for those again.
    api<{ characters: Character[] }>("/api/characters", { action: "list" }).then(r => setChars(r.characters)).catch(() => {});
  };
  const bump = useCallback(() => setRefresh(r => r + 1), []);

  // Their profile: name, look, and the time zone they're in now.
  useEffect(() => {
    (async () => {
      const p = await data<Profile & { timeZone: string | null; hadCall: boolean }>("profile.get");
      setProfile(p);
      setName(p.name);
      applyVeloLook(p.look, p.customFace || "");
      setFirstCall(!p.hadCall);
      if (p.timeZone !== timeZone()) await data("profile.update", { timeZone: timeZone() });
    })().catch(() => {});
  }, [userId, profileTick]);
  // Clean the Stripe return params off the address bar.
  // 🔔 Tapped a notification while the app was already open: the worker can't always steer the
  // window itself, so it passes the address here and we go there.
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return;
    const go = (e: MessageEvent) => { const d = e.data as { type?: string; url?: string } | null; if (d && d.type === "velo:open" && typeof d.url === "string") location.href = d.url; };
    navigator.serviceWorker.addEventListener("message", go);
    return () => navigator.serviceWorker.removeEventListener("message", go);
  }, []);
  useEffect(() => { if (location.search) history.replaceState(null, "", "/"); }, []);

  // ⏰ Due reminders pop up (checked every 30s and when the app comes back).
  useEffect(() => {
    const check = async () => {
      const { due: now } = await data<{ due: DueReminder[] }>("reminders.due").catch(() => ({ due: [] as DueReminder[] }));
      if (!now.length) return;
      setDue(d => [...d, ...now.filter(r => !d.some(x => x.id === r.id))]);
      bump();
      try { navigator.vibrate?.([120, 80, 120]); } catch { /* no vibration */ }
    };
    check();
    const t = setInterval(check, 30_000);
    const onVis = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [userId, bump]);

  // 🔔 Neighbours. While you're marked home, someone a few doors down might knock, or spot your
  // car and ask you over. Checked every minute; leaving it costs nothing with her.
  const [dropIn, setDropIn] = useState<DropIn | null>(null);
  const hasNeighbor = chars.some(c => c.neighbor && !c.live_in);
  useEffect(() => {
    if (!hasNeighbor) return;
    let stop = false;
    const check = async () => {
      const r = await data<{ dropIn: DropIn | null }>("dropin.check").catch(() => ({ dropIn: null }));
      if (!stop && r.dropIn) setDropIn(d => d || r.dropIn);
    };
    check();
    const t = setInterval(check, 60_000);
    const onVis = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [userId, hasNeighbor]);
  // ⏰ A plan whose time has come: start it here, whichever tab you're on.
  type PlanNow = { id: string; title: string; details: string; time?: string; kind: "video" | "person"; character_id?: string; who?: string; portrait?: string | null };
  const [planNow, setPlanNow] = useState<PlanNow | null>(null);
  useEffect(() => {
    let stop = false;
    const check = async () => {
      const r = await data<{ plan: PlanNow | null }>("plan.now").catch(() => ({ plan: null }));
      if (!stop && r.plan) setPlanNow(p => p || r.plan);
    };
    check();
    const t = setInterval(check, 60_000);
    const onVis = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [userId]);
  const startPlan = async () => {
    const p = planNow; setPlanNow(null);
    // ✅ Started from the pop-up: it doesn't come back (the plan itself is marked done once the event really begins).
    if (p) await data("plan.later", { id: p.id }).catch(() => {});
    if (!p?.character_id) return;
    setTab("chat"); setGroupId(null); setWithId(p.character_id); setChatTick(t => t + 1);
    setStartPlan({ id: p.id, kind: p.kind, title: p.title, details: p.details });
  };
  const planLater = async () => {
    const p = planNow; setPlanNow(null);
    if (p) await data("plan.later", { id: p.id }).catch(() => {});
  };
  // What the chat should open once it's on screen: the scene sheet, or the in-person one.
  const [startingPlan, setStartPlan] = useState<{ id: string; kind: "video" | "person"; title: string; details: string } | null>(null);

  const answerDoor = async () => {
    if (!dropIn) return;
    const d = dropIn; setDropIn(null);
    const r = await data<{ characterId: string; groupId?: string }>("dropin.answer", { id: d.id }).catch(() => null);
    if (!r) return;
    setTab("chat");
    // 👥 The two of them met in the doorway: everyone carries on together.
    if (r.groupId) {
      // The group was only just made on the server, so the list on screen doesn't have it yet: fetch it first, or the screen can't find it.
      const fresh = await api<{ groups: Group[] }>("/api/groups", { action: "list" }).catch(() => null);
      if (fresh) setGroups(fresh.groups);
      bump(); setWithId(null); setGroupId(r.groupId); return;
    }
    setGroupId(null); setWithId(r.characterId); setChatTick(t => t + 1);
  };
  const leaveIt = async () => {
    const d = dropIn; setDropIn(null);
    if (d) await data("dropin.ignore", { id: d.id }).catch(() => {});
  };

  const doneDue = async (id: string) => {
    setDue(d => d.filter(x => x.id !== id));
    await data("reminders.dismiss", { id }).catch(() => {});
    bump();
  };

  // 📞 Calls whoever's chat is open: Velo, or that character (in their own voice, with their own memory).
  const [callWith, setCallWith] = useState<Character | null>(null);
  const [callMini, setCallMini] = useState(false);
  // 🎨 Photos/videos sent during the call: shown on the call screen, and saved to that chat.
  const [callMedia, setCallMedia] = useState<Media[]>([]);
  // 📞 She doesn't always pick up: at work, in class, or she just can't talk — then she texts back
  // instead, and the call never starts. (Velo always answers.)
  const [ringing, setRinging] = useState(false);
  const startCall = async () => {
    const who = tab === "chat" ? withChar : null;
    primeSpeech();
    if (who) {
      setRinging(true);
      try {
        const r = await data<{ ok: boolean; say?: string }>("call.try", { characterId: who.id, timeZone: timeZone() });
        if (!r.ok) { setRinging(false); setChatTick(t => t + 1); await confirmAsk(`${who.name} didn't pick up.\n\n"${r.say}"`, { yes: "OK" }); return; }
      } catch { /* if the check itself fails, let the call through */ }
      setRinging(false);
    }
    setCallOpener(null); setCallWith(who); setCallMedia([]); setCallMini(false); setCallBrain(null); setCalling(true);
  };
  // 📞↩ Continue in call: the call picks up the chat — her first line follows on from the last 12 messages.
  const chatHistory = useRef<{ role: "user" | "assistant"; content: string }[]>([]);
  const [historyCount, setHistoryCount] = useState(0);
  const [callOpener, setCallOpener] = useState<string | null>(null);
  const [continuing, setContinuing] = useState(false);
  const CONTINUE_MIN = 12;
  const continueCall = async () => {
    if (continuing || chatHistory.current.length < CONTINUE_MIN) return;
    primeSpeech(); setContinuing(true);
    const who = tab === "chat" ? withChar : null;
    const context = chatHistory.current.slice(-CONTINUE_MIN);
    try {
      // Her chat with them comes along on every call; here she just picks up where the last 12 messages left off.
      const r = await api<{ reply: string }>("/api/velo", { mode: "talk", messages: [...context, { role: "user", content: "(They just called you to keep talking — you're on the phone now. Say your first line: pick up naturally right where the chat left off, short and warm. Don't mention apps or that you were told to.)" }], timeZone: timeZone(), name, ...(who ? { characterId: who.id } : {}) });
      setCallOpener(r.reply || null);
      setCallWith(who); setCallMedia([]); setCallMini(false); setCallBrain(null); setCalling(true);
    } catch (e) { await confirmAsk(e instanceof Error ? e.message : "Couldn't start the call.", { yes: "OK" }); }
    finally { setContinuing(false); }
  };
  // Unfinished photos/videos keep getting finished in the background while the app is open.
  useEffect(() => {
    const sweep = () => { if (document.visibilityState === "visible") data("media.sweep").catch(() => {}); };
    const t = setInterval(sweep, 30_000);
    sweep();
    return () => clearInterval(t);
  }, [userId]);
  const [callBrain, setCallBrain] = useState<"👍" | "⏰" | null>(null);
  const callRequest = async (turns: { role: "user" | "assistant"; content: string }[], mode: "talk" | "recap" | "remember") => {
    const thread = callWith ? { characterId: callWith.id } : {};
    // (The server gives every call her text chat with them, so the call only sends its own turns.)
    const r = await api<{ reply: string; changed?: boolean; media?: Media[]; by?: "claude" | "alt" }>("/api/velo", { mode, messages: turns, timeZone: timeZone(), name, ...thread });
    // 👍 her own brain (Qwen / DeepSeek) answered, ⏰ Claude stepped in.
    if (mode === "talk" && callWith?.brain && callWith.brain !== "claude" && r.by) setCallBrain(r.by === "alt" ? "👍" : "⏰");
    if (r.changed) bump();
    const sent = (r.media || []).filter(m => m.status !== "failed");
    if (sent.length) setCallMedia(list => [...list, ...sent]);
    return r.reply;
  };
  const fetchVoice = async (text: string, _voice: string, lookId: string) => {
    try {
      const res = await fetch("/api/voice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, look: lookId, ...(callWith ? { characterId: callWith.id } : {}) }) });
      return res.ok ? await res.blob() : null;
    } catch { return null; }
  };

  // 🔴 The red number on the bottom bar: everything unread, bar the thread you're reading now.
  const here = groupId || withChar?.id || "velo";
  const chatNew = Object.entries(unread).reduce((n, [id, x]) => n + (tab === "chat" && id === here ? 0 : x), 0);
  const tabBadge = { position: "absolute" as const, top: -6, right: -13, minWidth: 18, height: 18, padding: "0 5px", borderRadius: 999, background: "#ef4444", color: "#fff", fontSize: 11, fontWeight: 800, lineHeight: "18px", textAlign: "center" as const };

  return (
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column", width: "100%", minWidth: 0, maxWidth: "min(720px, 100%)", margin: "0 auto" }}>
      {calling && callMini && <div aria-hidden style={{ height: "calc(max(8px, env(safe-area-inset-top)) + 50px)", flexShrink: 0 }} />}

      <UpdateBanner />
      {due.length > 0 && (
        <div data-testid="due-reminders" style={{ padding: "10px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
          {due.map(r => (
            <div key={r.id} className="card row" style={{ padding: 12, borderColor: "var(--accent)" }}>
              <span style={{ fontSize: 22 }}>⏰</span>
              <div style={{ flex: 1 }}><div className="muted" style={{ fontSize: 12 }}>Reminder</div><div style={{ fontWeight: 700 }}>{r.text}</div></div>
              <button className="btn" onClick={() => doneDue(r.id)} style={{ padding: "8px 14px" }}>Done</button>
            </div>
          ))}
        </div>
      )}

        {planNow && (
        <div role="dialog" aria-modal="true" data-testid="plan-now" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, zIndex: 4000 }}>
            <div className="card" style={{ maxWidth: 380, width: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ fontWeight: 800, fontSize: 17 }}>{planNow.kind === "person" ? "🧍" : "🎥"} It&apos;s time{planNow.time ? ` — ${planNow.time}` : ""}</div>
              <div style={{ fontSize: 15 }}>{planNow.title}{planNow.who ? ` with ${planNow.who}` : ""}</div>
              {planNow.details && <div className="muted" style={{ fontSize: 13 }}>{planNow.details}</div>}
              <div className="muted" style={{ fontSize: 12 }}>It&apos;s time to start your event.</div>
              <div className="row" style={{ gap: 8 }}>
                <button className="ghost" onClick={planLater} data-testid="plan-now-later" style={{ flex: 1, padding: "10px 14px" }}>Not now</button>
                <button className="btn" onClick={startPlan} data-testid="plan-now-start" style={{ flex: 1, padding: "10px 14px" }}>Start the event</button>
              </div>
            </div>
          </div>
        )}
      {dropIn && (
        <div role="dialog" aria-modal="true" data-testid="dropin" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 18, zIndex: 2700 }}>
          <div className="card" style={{ width: "100%", maxWidth: 420, display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="row" style={{ gap: 12 }}>
              {dropIn.portrait
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={dropIn.portrait} alt="" width={52} height={52} style={{ width: 52, height: 52, borderRadius: "50%", objectFit: "cover" }} />
                : <span style={{ fontSize: 34 }}>{dropIn.kind === "door" ? "🔔" : "🏡"}</span>}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 17 }}>{dropIn.away ? `${dropIn.who} called by` : dropIn.kind === "over" ? `${dropIn.who} saw your car` : dropIn.kind === "back" ? `${dropIn.who} is at your back door` : `${dropIn.who} is at your door`}</div>
                <div className="muted" style={{ fontSize: 12 }}>{dropIn.away ? "Nobody was home to answer." : dropIn.kind === "over" ? "She's asking you over." : dropIn.kind === "back" ? "Round the back, where nobody sees her." : "She lives a few doors down."}</div>
              </div>
            </div>
            {/* Away: her "saw your car / come over" line would contradict being out, so it isn't shown. */}
            {!dropIn.away && <div data-testid="dropin-line" style={{ fontSize: 15, padding: "10px 12px", borderRadius: 12, background: "var(--surface2)" }}>{dropIn.line}</div>}
            {dropIn.hosting && dropIn.kind !== "over" && (
              <div data-testid="dropin-hosting" style={{ fontSize: 12, padding: "8px 10px", borderRadius: 10, background: "rgba(245,158,11,.15)", border: "1px solid rgba(245,158,11,.45)" }}>
                ⚠️ {dropIn.hosting.name} is here with you. Open that door and they might end up meeting.
              </div>
            )}
            {/* 🚶 You're round at someone else's: you can't answer your own door from there. */}
            {dropIn.away && (
              <div data-testid="dropin-away" style={{ fontSize: 12, padding: "8px 10px", borderRadius: 10, background: "rgba(96,165,250,.15)", border: "1px solid rgba(96,165,250,.45)" }}>
                🚶 You&apos;re round at {dropIn.away.name}&apos;s — you&apos;re not home to answer it.
              </div>
            )}
            <div className="row" style={{ gap: 8 }}>
              <button className="ghost" onClick={leaveIt} data-testid="dropin-no" style={{ flex: 1, padding: "10px 14px" }}>{dropIn.away ? "OK" : "Not right now"}</button>
              {!dropIn.away && <button className="btn" onClick={answerDoor} data-testid="dropin-yes" style={{ flex: 1, padding: "10px 14px" }}>{dropIn.kind === "over" ? "🚶 Head over" : "🚪 Answer the door"}</button>}
            </div>
            <div className="muted" style={{ fontSize: 11, textAlign: "center" }}>{dropIn.away ? `${dropIn.who} will text to say she called by.` : "Leaving it is fine — she never knows you were standing there."}</div>
          </div>
        </div>
      )}

      <main ref={mainRef} onScroll={onMainScroll} style={{ flex: 1, width: "100%", minWidth: 0, maxWidth: "100%", minHeight: 0, overflowX: "hidden", overflowY: tab === "chat" ? "hidden" : "auto", display: "flex", flexDirection: "column" }}>
        {tab === "chat" && <CharacterStrip characters={chars} active={withChar?.id || null} admin={admin} openTick={whoOpen} onPick={pickChat} onNew={() => setNewChar(true)} onEdit={c => void openCard(c)} onGallery={() => setGallery(true)} unread={unread} newest={newest}
          onTheirGallery={c => { pickChat(c.id); setGallery(true); }} onVeloGallery={() => { pickChat(null); setGallery(true); }} onAllPictures={() => setGallery("all")} onGroupGallery={g => setGallery({ group: g.id, title: g.title })}
          groups={groups} activeGroup={inGroup?.id || null} onPickGroup={setGroupId} onNewGroup={() => setMakingGroup(true)} />}
        {/* 🚪 The list never arrived, so the group you tapped can't be found: say so instead of
            quietly dropping you into the normal chat as though you'd never opened it. */}
        {tab === "chat" && groupId && groupsLoaded && !inGroup && (
          <div data-testid="group-missing" className="muted" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10, alignItems: "flex-start" }}>
            <b style={{ fontSize: 15 }}>⚠️ That group didn&apos;t open</b>
            <div style={{ fontSize: 13 }}>Velo couldn&apos;t reach your groups just now. Nothing is lost — try again in a moment.</div>
            <button className="ghost" onClick={() => setGroupId(null)} style={{ padding: "6px 14px" }}>Back to the chat</button>
          </div>
        )}
        {inGroup && <Boundary what="This group chat"><GroupChat key={inGroup.id} group={inGroup} chars={chars} name={name} brains={brains} onDeleted={id => { setGroups(gs => gs.filter(g => g.id !== id)); setGroupId(null); }}
          onSwitch={g => { setGroups(gs => [g, ...gs.filter(x => x.id !== g.id)]); setGroupId(g.id); }} /></Boundary>}
        {tab === "chat" && !inGroup && !groupId && <Chat key={`${withChar?.id || "velo"}-${chatTick}`} calls={{ can: canCallVelo() && !calling && !inGroup, ringing, continuing, have: historyCount, need: CONTINUE_MIN, onCall: startCall, onContinue: continueCall }} startPlan={startingPlan} onPlanStarted={() => setStartPlan(null)} onSwipe={hopChat} brains={brains} userId={userId} name={name} onChanged={bump} added={chatAdd} onAdded={() => setChatAdd(null)} character={withChar} adult={!!profile?.adultConfirmed} onAdult={() => setProfileTick(t => t + 1)} onHistory={h => { chatHistory.current = h; setHistoryCount(h.length); }}
          onNewCharacter={() => api<{ characters: Character[] }>("/api/characters", { action: "list" }).then(r => setChars(r.characters)).catch(() => {})}
          others={chars.map(c => ({ id: c.id, name: c.name, pica_handle: c.pica_handle || null }))} onSocial={id => { setPicaOpen(id); setTab("pica"); }} onGroup={g => { setGroups(gs => [g, ...gs.filter(x => x.id !== g.id)]); setGroupId(g.id); }} />}
        {tab === "pica" && <Picagram name={name} userId={userId} home={picaHome} openProfile={picaOpen} onProfileOpened={() => setPicaOpen(null)} openDm={picaDm} onDmOpened={() => setPicaDm(null)} onChat={id => api<{ characters: Character[] }>("/api/characters", { action: "list" }).then(r => { setChars(r.characters); setTab("chat"); pickChat(id); }).catch(() => {})} />}
        {tab === "gifts" && <Gifts />}
        {tab === "today" && <Today refresh={refresh} onChat={id => { setTab("chat"); pickChat(id); setChatTick(t => t + 1); }} onGroup={id => { setTab("chat"); setWithId(null); setGroupId(id); setChatTick(t => t + 1); bump(); }} />}
        {tab === "memory" && <Memory refresh={refresh} />}
        {tab === "settings" && <Settings name={name} setName={setName} onOut={onOut} profile={profile} onProfile={() => setProfileTick(t => t + 1)} onMyPictures={() => setGallery("me")}
          chars={chars} admin={admin} brains={brains} brainModels={brainModels} onCharChange={c => setChars(cs => cs.map(x => (x.id === c.id ? { ...x, brain: c.brain } : x)))} />}
      </main>

      <nav style={{ display: "flex", width: "100%", minWidth: 0, maxWidth: "100%", flexShrink: 0, borderTop: "1px solid var(--nav-border)", paddingBottom: "env(safe-area-inset-bottom)", background: "var(--nav-bg)" }}>
        {TABS.map(t => (
          <button key={t.id} onClick={() => tapTab(t.id)} aria-current={tab === t.id ? "page" : undefined}
            style={{ flex: "1 1 0", minWidth: 0, maxWidth: "100%", overflow: "hidden", background: "none", border: "none", padding: "10px 0 12px", color: tab === t.id ? "var(--nav-active)" : "var(--nav-muted)", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 2, fontSize: 12, fontWeight: 700 }}>
            <span style={{ fontSize: 20, position: "relative" }}>{t.icon}
              {/* 🔴 What's waiting behind each tab: unread texts, and new Picagram posts and DMs. */}
              {t.id === "pica" && picaNew > 0 && tab !== "pica" && <span data-testid="pica-badge" aria-label={`${picaNew} new on Picagram`} style={tabBadge}>{picaNew > 99 ? "99+" : picaNew}</span>}
              {t.id === "chat" && chatNew > 0 && <span data-testid="chat-badge" aria-label={`${chatNew} unread`} style={tabBadge}>{chatNew > 99 ? "99+" : chatNew}</span>}
            </span>{t.label}
          </button>
        ))}
      </nav>

      {calling && (
        <VeloCall key={look + (callWith?.id || "")} name={name} firstCall={!callWith && firstCall} request={callRequest} fetchVoice={fetchVoice} brainBadge={callBrain}
          brainPick={callWith && admin ? { value: callWith.brain || "", available: brains, onPick: (v: string) => {
            const id = callWith.id;
            setCallBrain(null);
            setCallWith(c => (c ? { ...c, brain: v } : c));
            setChars(cs => cs.map(x => (x.id === id ? { ...x, brain: v } : x)));
            void api("/api/characters", { action: "brain.set", id, brain: v }).catch(() => {});
          } } : undefined}
          voice={callWith ? callWith.voice_kind : undefined}
          opener={callOpener || (callWith ? `Hey${name ? ` ${name.split(" ")[0]}` : ""}, it's ${callWith.name}! What's going on?` : undefined)}
          who={callWith ? { name: callWith.name, face: (size: number) => <CharacterFace c={callWith} size={size} /> } : undefined}
          mini={callMini} onMinimize={() => setCallMini(true)} onExpand={() => setCallMini(false)}
          onEnd={(recap) => {
            setCalling(false); setCallMini(false); if (!callWith) setFirstCall(false);
            // Photos/videos from the call are in the chat: show them right away.
            if (!recap) setChatTick(t => t + 1);
            if (recap) { setChatAdd({ msg: { role: "assistant", content: recap }, cid: callWith?.id || null }); setWithId(callWith?.id || null); setTab("chat"); }
          }} />
      )}
      {calling && <CallMedia items={callMedia} name={callWith?.name || "Velo"} />}
      {gallery && <Gallery
        key={typeof gallery === "object" ? `group-${gallery.group}` : gallery === true ? withChar?.id || "velo" : gallery}
        mine={gallery === "me"} all={gallery === "all"} groupId={typeof gallery === "object" ? gallery.group : null}
        characterId={gallery === true ? withChar?.id || null : null}
        name={gallery === "me" ? "you" : gallery === "all" ? "everything" : typeof gallery === "object" ? gallery.title : withChar?.name || "Velo"}
        onClose={() => setGallery(false)} />}
      {editing && (
        <CharacterEditor key={editing === "new" ? `new-${draft?.name || ""}` : editing.id} initial={editing === "new" ? null : editing} draft={editing === "new" ? draft : null} portraits={portraits} brains={brains} brainModels={brainModels}
          onClose={() => setEditing(null)} onSaved={savedChar}
          onSocial={id => { setEditing(null); setPicaOpen(id); setTab("pica");
            api<{ characters: Character[] }>("/api/characters", { action: "list" }).then(r => setChars(r.characters)).catch(() => {}); }}
          onDeleted={id => { setChars(cs => cs.filter(c => c.id !== id)); setWithId(null); setEditing(null); }}
          onDuplicated={c => { setChars(cs => [...cs, c]); setEditing(c); }} />
      )}
      {makingGroup && <GroupMaker chars={chars} name={name} onClose={() => setMakingGroup(false)} onMade={g => { setGroups(gs => [g, ...gs]); setGroupId(g.id); setMakingGroup(false); }} />}
      {newChar && <NewCharacterSheet onClose={() => setNewChar(false)} onBlank={() => { setDraft(null); setNewChar(false); setEditing("new"); }} onDraft={d => { setDraft(d); setNewChar(false); setEditing("new"); }} />}
      <ConfirmHost />
      <EarnedHost />
    </div>
  );
}

function Settings({ name, setName, onOut, profile, onProfile, onMyPictures, chars = [], admin = false, brains = [], brainModels = [], onCharChange }: { name: string; setName: (n: string) => void; onOut: () => void; profile: Profile | null; onProfile: () => void; onMyPictures?: () => void; chars?: Character[]; admin?: boolean; brains?: string[]; brainModels?: { id: string; model: string }[]; onCharChange?: (c: { id: string; brain?: string }) => void }) {
  const [draft, setDraft] = useState(name);
  const [saved, setSaved] = useState(false);
  useEffect(() => setDraft(name), [name]);
  // 👋 Everyone they haven't talked with in 3 days texts first (and one sends a photo).
  const [reaching, setReaching] = useState(false);
  const [reached, setReached] = useState("");
  const reachOut = async () => {
    setReaching(true); setReached("");
    try {
      const r = await data<{ reached: string[]; pic: string | null }>("reachout.all");
      setReached(r.reached.length ? `${r.reached.join(", ")} reached out${r.pic ? ` — ${r.pic} sent a photo too 📸` : ""}.` : "Everyone's talked with you in the last 3 days.");
    } catch (e) { setReached(e instanceof Error ? e.message : "Couldn't do that."); }
    setReaching(false);
  };
  const dirty = draft.trim() !== name.trim();
  const save = async () => {
    const n = draft.trim().slice(0, 80);
    const ok = await data("profile.update", { name: n }).then(() => true, () => false);
    if (ok) { setName(n); setSaved(true); setTimeout(() => setSaved(false), 1500); }
  };
  return (
    <div style={{ width: "100%", minWidth: 0, maxWidth: "100%", padding: 16, display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="card">
        <button className="btn" onClick={reachOut} disabled={reaching} data-testid="reach-out" style={{ width: "100%" }}>{reaching ? "Reaching out…" : "👋 Have everyone reach out"}</button>
        <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>Anyone you haven&apos;t talked with in 3 days texts you first, in their own way — and one of them sends a photo too.</div>
        {reached && <div style={{ fontSize: 13.5, marginTop: 6 }} data-testid="reach-out-result">{reached}</div>}
      </div>
      <div className="card">
        <div style={{ fontWeight: 700, marginBottom: 8 }}>What should Velo call you?</div>
        <div className="row">
          <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="Your name" aria-label="Your name" maxLength={80} />
          <button className="btn" disabled={!dirty} onClick={save}>{saved ? "Saved ✓" : "Save"}</button>
        </div>
      </div>
      <div className="card">
        <div style={{ fontWeight: 700 }}>🧑 Velo&apos;s look</div>
        <div className="muted" style={{ fontSize: 13, margin: "2px 0 12px" }}>Each face has her own voice on calls. You can also upload your own picture (she keeps the default voice).</div>
        <VeloLookPicker />
      </div>
      {profile && <AboutCard profile={profile} onChange={onProfile} onGallery={onMyPictures} />}
      {profile && <PauseCard profile={profile} onChange={onProfile} />}
      {profile && <CheckinsCard profile={profile} onChange={onProfile} />}
      {profile && <PersonalityCard profile={profile} onChange={onProfile} />}
      {profile && <BrainCard profile={profile} onChange={onProfile} chars={chars} admin={admin} brains={brains} brainModels={brainModels} onCharChange={onCharChange} />}
      {profile && <ReplyLengthCard profile={profile} onChange={onProfile} />}
      {profile && <PictureCard profile={profile} onChange={onProfile} />}
      {profile && <VideoCard profile={profile} onChange={onProfile} />}
      <WordingCard />
      {admin && <GiftsAdminCard />}
      {admin && <UsageCard />}
      {admin && <CommentsCard />}
      {admin && <PlacesCard />}
      {admin && <AdminCard />}
      {profile && <ProCard profile={profile} onChange={onProfile} />}
      <button className="ghost" onClick={() => api("/api/auth", { action: "signout" }).finally(onOut)}>Sign out</button>
      <VersionCard />
    </div>
  );
}

function ConfirmHost() {
  const ask = useSyncExternalStore(subscribeAsk, currentAsk, () => null);
  useBack(!!ask, () => ask?.resolve(false)); // back is the same as Cancel
  if (!ask) return null;
  return (
    <div role="dialog" aria-modal="true" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, zIndex: 5000 }}>
      <div className="card" style={{ maxWidth: 360, width: "100%" }}>
        <div style={{ fontWeight: 700, marginBottom: 14 }}>{ask.text}</div>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="ghost" onClick={() => ask.resolve(false)}>Cancel</button>
          <button className="btn" style={ask.danger ? { background: "var(--bad)" } : undefined} onClick={() => ask.resolve(true)}>{ask.yes}</button>
        </div>
      </div>
    </div>
  );
}
