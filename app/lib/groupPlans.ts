// 📅 Plans for a whole group (a shoot with several of them): a day, a time, in person or video.
import { sql } from "./db";
import { scrub } from "./secrets";
import type { DmPlan } from "./picaPlans";
import { PlanError } from "./picaPlans";

let ready: Promise<void> | null = null;
const ensure = () => (ready ??= (async () => {
  await sql()`create table if not exists chat_group_plans (id uuid primary key default gen_random_uuid(), user_id uuid not null, group_id uuid not null, title text not null, details text not null default '', day date not null, at_time text not null default '', kind text not null default 'person', status text not null default 'planned', created_at timestamptz not null default now())`;
})().catch(() => { ready = null; }));

const row = (r: Record<string, unknown>): DmPlan => ({ id: String(r.id), title: String(r.title), details: String(r.details), day: String(r.day), time: String(r.at_time), kind: r.kind === "video" ? "video" : "person" });

export async function groupPlans(userId: string, groupId: string): Promise<DmPlan[]> {
  await ensure();
  const rows = await sql()`select id, title, details, day::text as day, at_time, kind from chat_group_plans where user_id = ${userId} and group_id = ${groupId} and status = 'planned' order by day, at_time limit 10`.catch(() => []);
  return rows.map(row);
}

export async function addGroupPlan(userId: string, groupId: string, a: { title: string; details?: string; day: string; time?: string; kind?: string }, today: string): Promise<DmPlan> {
  await ensure();
  const title = scrub(String(a.title || "")).replace(/\s+/g, " ").trim().slice(0, 120);
  const details = scrub(String(a.details || "")).replace(/\s+/g, " ").trim().slice(0, 600);
  const day = String(a.day || "").trim();
  const at = /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(String(a.time || "").trim()) ? String(a.time).trim() : "";
  if (!title) throw new PlanError("Give the plan a short name.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new PlanError("Pick a day.");
  const max = new Date(Date.parse(today) + 366 * 86400_000).toISOString().slice(0, 10);
  if (day < today || day > max) throw new PlanError("Pick a day from today on.");
  const [{ n }] = await sql()`select count(*)::int as n from chat_group_plans where user_id = ${userId} and group_id = ${groupId} and status = 'planned'`;
  if (n >= 10) throw new PlanError("That's plenty of plans already — finish or cancel one first.");
  const [r] = await sql()`insert into chat_group_plans (user_id, group_id, title, details, day, at_time, kind) values (${userId}, ${groupId}, ${title}, ${details}, ${day}, ${at}, ${a.kind === "video" ? "video" : "person"}) returning id, title, details, day::text as day, at_time, kind`;
  return row(r);
}

export async function setGroupPlan(userId: string, planId: string, status: "done" | "skipped"): Promise<boolean> {
  await ensure();
  const r = await sql()`update chat_group_plans set status = ${status} where id = ${planId} and user_id = ${userId} and status = 'planned' returning id`;
  return r.length > 0;
}
