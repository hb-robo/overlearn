/**
 * Checks single fields of OverFast's answers before we save them, because the
 * interfaces in api.ts only claim what the JSON holds.
 */

/** Returns a trimmed string, or undefined (leave the column alone) when OverFast sent none */
export function text(
  value: unknown
) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** Returns an https address, or undefined */
export function httpsUrl(
  value: unknown
) {
  return typeof value === "string" && value.startsWith("https://") ? value : undefined;
}

/** Turns a list of keys into JSON for the database, or returns undefined if it isn't a list */
export function jsonList(
  value: unknown
) {
  return Array.isArray(value) ? JSON.stringify(value) : undefined;
}
