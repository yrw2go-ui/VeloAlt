// The visit odds are the numbers the person asked for.
import { WALK_IN, KNOCK } from "../app/lib/studioVisit";
if (WALK_IN !== 0.07 || KNOCK !== 0.04) { console.error("odds changed"); process.exit(1); }
console.log("ok");
