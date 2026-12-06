// Run: npx tsx tests/jealousy.test.ts
// 💚 Low trust and a jealous streak; and how much each one brings up your Picagram.
import { jealousyNote, habitNote, picaHabit, jealousType } from "../app/lib/jealousy.ts";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };
const ids = Array.from({ length: 300 }, (_, i) => `char-${i}`);
const jealous = ids.find(jealousType)!, calm = ids.find(i => !jealousType(i))!;

ok(jealousyNote({ id: jealous, romantic: true }, 39).includes("jealous"), "under 40 trust, a jealous type: the note is there");
ok(jealousyNote({ id: jealous, romantic: true }, 40) === "", "40 or more: none");
ok(jealousyNote({ id: jealous, romantic: true }, null) === "", "no trust reading: none");
ok(jealousyNote({ id: calm, romantic: true }, 10) === "", "not a jealous type: none, however low");
ok(jealousyNote({ id: jealous, romantic: false }, 10) === "", "not a romantic woman: none");
const man = jealousyNote({ id: jealous, voice_kind: "male" }, 10);
ok(/LITTLE jealous of the attention women give/.test(man) && !/other women|less pretty|bashing/.test(man), "a man: only a little jealous of the attention women give them");
ok(jealousyNote({ id: calm, voice_kind: "male" }, 10) === "" && jealousyNote({ id: jealous, voice_kind: "male" }, 60) === "", "…and only when it applies (jealous type, trust under 40)");
ok(/ever stops the relationship/.test(jealousyNote({ id: jealous, romantic: true }, 10)), "…and it never ends anything");
ok(jealousyNote({ id: jealous, romantic: true }, 10) === jealousyNote({ id: jealous, romantic: true }, 10), "she's the same every time");
const share = (f: (i: string) => boolean) => ids.filter(f).length / ids.length;
ok(share(jealousType) > 0.4 && share(jealousType) < 0.7, "a bit over half are the jealous type");
for (const h of ["rarely", "sometimes", "indifferent"] as const) ok(share(i => picaHabit(i) === h) > 0.2, `some ${h} bring up your posts`);
ok(ids.every(i => habitNote(i).startsWith("YOUR POSTS AND COMMENTS")), "every one sees your posts and comments");
process.exit(bad ? 1 : 0);
