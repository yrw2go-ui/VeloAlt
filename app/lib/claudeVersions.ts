import { CLAUDE_VERSIONS } from "./brainOptions";

/** 🅰️ The Claude model behind a character's pinned version ("claude-haiku" / "-sonnet" / "-opus"), or null when she isn't
 *  pinned to one. Ids can be changed in the environment (VELO_MODEL_HAIKU / _SONNET / _OPUS). */
export function claudeVersion(brain: unknown): { model: string; effort: boolean } | null {
  const b = String(brain || "");
  if (!(CLAUDE_VERSIONS as readonly string[]).includes(b)) return null;
  if (b === "claude-haiku") return { model: process.env.VELO_MODEL_HAIKU || "claude-haiku-5-5", effort: false };
  if (b === "claude-opus") return { model: process.env.VELO_MODEL_OPUS || "claude-opus-5-5", effort: true };
  return { model: process.env.VELO_MODEL_SONNET || "claude-sonnet-5-5", effort: true };
}
