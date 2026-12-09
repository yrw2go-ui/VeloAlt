/** 📜 A "before" paging cursor: the created_at text the server itself handed out — anything else is ignored. */
export function cleanCursor(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  return /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)?$/.test(s) ? s : null;
}
