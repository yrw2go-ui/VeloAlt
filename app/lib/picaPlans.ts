// 📅 Plans inside Picagram DMs: set a day (and time) with someone who isn't one of your characters yet.
// They're kept here, shown in the thread, and move over to her character card if you befriend her.
import { sql } from "./db";
import { scrub } from "./secrets";

export type DmPlan = { id: string; title: string; details: string; day: string; time: string; kind: "video" | "person" };
export class PlanError extends Error {}

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= (async () => {
  await sql()`create table if not exists pica_dm_plans (id uuid primary key default gen_random_uuid(), user_id uuid not null, account_id uuid not null, title text not null, details text not null default '', day date not null, at_time text not null default '', kind text not null default 'person', status text not null default 'planned', created_at timestamptz not null default now())`;
})().catch(() => { ready = null; }));

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const row = (r: Record<string, unknown>): DmPlan => ({ id: String(r.id), title: String(r.title), details: String(r.details), day: String(r.day), time: String(r.at_time), kind: r.kind === "video" ? "video" : "person" });

/** What's still planned with this person, soonest first. */
export async function dmPlans(userId: string, accountId: string): Promise<DmPlan[]> {
  await ensure();
  const rows = await sql()`select id, title, details, day::text as day, at_time, kind from pica_dm_plans where user_id = ${userId} and account_id = ${accountId} and status = 'planned' order by day, at_time limit 10`.catch(() => []);
  return rows.map(row);
}

export async function addDmPlan(userId: string, accountId: string, a: { title: string; details?: string; day: string; time?: string; kind?: string }, today: string): Promise<DmPlan> {
  await ensure();
  const title = scrub(String(a.title || "")).replace(/\s+/g, " ").trim().slice(0, 120);
  const details = scrub(String(a.details || "")).replace(/\s+/g, " ").trim().slice(0, 600);
  const day = String(a.day || "").trim();
  const at = /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(String(a.time || "").trim()) ? String(a.time).trim() : "";
  const kind = a.kind === "video" ? "video" : "person";
  if (!title) throw new PlanError("Give the plan a short name.");
  if (!DAY.test(day) || Number.isNaN(Date.parse(day))) throw new PlanError("Pick a day.");
  const max = new Date(Date.parse(today) + 366 * 86400_000).toISOString().slice(0, 10);
  if (day < today || day > max) throw new PlanError("Pick a day from today on.");
  const [acc] = await sql()`select id from pica_accounts where id = ${accountId} and user_id = ${userId} and character_id is null`;
  if (!acc) throw new PlanError("That account wasn't found.");
  const [{ n }] = await sql()`select count(*)::int as n from pica_dm_plans where user_id = ${userId} and account_id = ${accountId} and status = 'planned'`;
  if (n >= 10) throw new PlanError("That's plenty of plans already — finish or cancel one first.");
  const [r] = await sql()`insert into pica_dm_plans (user_id, account_id, title, details, day, at_time, kind) values (${userId}, ${accountId}, ${title}, ${details}, ${day}, ${at}, ${kind}) returning id, title, details, day::text as day, at_time, kind`;
  return row(r);
}

/** ✅ Done or ✖ cancelled. */
export async function setDmPlan(userId: string, planId: string, status: "done" | "skipped"): Promise<boolean> {
  await ensure();
  const r = await sql()`update pica_dm_plans set status = ${status} where id = ${planId} and user_id = ${userId} and status = 'planned' returning id`;
  return r.length > 0;
}

/** 🤝 You befriended her: her plans come with her. */
export async function carryDmPlans(userId: string, accountId: string, characterId: string): Promise<void> {
  await ensure();
  await sql()`insert into chat_plans (user_id, character_id, title, details, day, at_time, kind)
    select user_id, ${characterId}, title, details, day, at_time, kind from pica_dm_plans where user_id = ${userId} and account_id = ${accountId} and status = 'planned'`.catch(() => {});
  await sql()`update pica_dm_plans set status = 'skipped' where user_id = ${userId} and account_id = ${accountId} and status = 'planned'`.catch(() => {});
}
