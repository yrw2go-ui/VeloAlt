// Run: node --experimental-strip-types tests/picalook.test.ts
import { pointsAtPost } from "../app/lib/picaLookWords.ts";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) bad++; };
for (const t of ["did you see my post on pica?", "go check out my new pic", "look at Mia's latest post", "I posted dinner, tell me what you think"]) ok(pointsAtPost(t), `points at a post: ${t}`);
for (const t of ["hey how was work", "what's a post office", "I'm going to the gym"]) ok(!pointsAtPost(t), `does not: ${t}`);
if (bad) process.exit(1);
