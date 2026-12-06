// Run: npx tsx tests/weekly-dates.test.ts
// 🍷 Below 55 happy, and only if she sees other people: one date a week, the same all week.
import { weeklyDate, weeklyDateNote } from "../app/lib/weeklyDates.ts";
import { cleanActivities } from "../app/lib/activities.ts";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };
const z = "America/Chicago", c = { id: "abc", name: "Lila", sees_others: true };
const wed = Date.UTC(2026, 11, 9, 15), thu = Date.UTC(2026, 11, 10, 15), nextWeek = Date.UTC(2026, 11, 17, 15);

ok(weeklyDate(c, 54, [], z, wed) !== null, "54 happy: she has a date");
ok(weeklyDate(c, 55, [], z, wed) === null, "55 or more: none");
ok(weeklyDate({ ...c, sees_others: false }, 20, [], z, wed) === null, "box not checked: none, however unhappy");
ok(weeklyDate(c, null, [], z, wed) === null, "no happiness reading: none");
const a = weeklyDate(c, 30, ["Zoe"], z, wed), b = weeklyDate(c, 30, ["Zoe"], z, thu);
ok(JSON.stringify(a) === JSON.stringify(b), "the same date all week");
ok(JSON.stringify(a) !== JSON.stringify(weeklyDate(c, 30, ["Zoe"], z, nextWeek)), "a new one next week");
ok(/with \S+/.test(weeklyDateNote(a, "u", z, wed)) && !/undefined/.test(weeklyDateNote(a, "u", z, wed)), "the note names who and when");
const items = cleanActivities([{ name: "Choir", kind: "event", start: "18:00", end: "19:30", recurring: true, days: [2, 4, 9] }, { name: "" }, { name: "Game", start: "7pm", end: "9" }]);
ok(items.length === 2 && items[0].days.join() === "2,4" && items[0].kind === "event", "practices: bad days dropped, blank names skipped");
ok(items[1].start === "" && !items[1].recurring && items[1].days.length === 0, "…bad times cleared, sporadic has no days");
process.exit(bad ? 1 : 0);
