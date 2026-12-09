// 🧠 A character's brain choices (client + server). '' = same as Velo; the Atlas ones need their model set up.
export const BRAIN_OPTIONS = [
  { id: "claude", label: "Claude", atlas: false, about: "Always Claude, whatever Velo uses." },
  { id: "claude-haiku", label: "Claude Haiku", atlas: false, about: "Anthropic's smallest — the quickest and cheapest Claude." },
  { id: "claude-sonnet", label: "Claude Sonnet", atlas: false, about: "Anthropic's middle one — a good balance of smart and quick." },
  { id: "claude-opus", label: "Claude Opus", atlas: false, about: "Anthropic's biggest — the smartest, and the dearest." },
  { id: "qwen", label: "Qwen (fast)", atlas: true, about: "Through Atlas Cloud — quick and cheap." },
  { id: "qwen2", label: "Qwen (big)", atlas: true, about: "Through Atlas Cloud — smarter, follows the details better." },
  { id: "deepseek", label: "DeepSeek", atlas: true, about: "Through Atlas Cloud." },
  { id: "kimi", label: "Kimi K2.6", atlas: true, about: "Through Atlas Cloud — Moonshot K2.6." },
  { id: "llama", label: "Llama", atlas: true, about: "Meta's Llama through a hosted provider — cheap or free tier." },
  { id: "qwen-chain", label: "Qwen chain: fast → big → Claude", atlas: true, about: "Qwen (fast) first; if it fails, Qwen (big); if both fail, Claude." },
] as const;
/** The Claude versions a character can be pinned to (always Claude, whatever Velo uses). */
export const CLAUDE_VERSIONS = ["claude-haiku", "claude-sonnet", "claude-opus"] as const;
export const brainLabel = (id: string | undefined) => BRAIN_OPTIONS.find(o => o.id === id)?.label || "";
