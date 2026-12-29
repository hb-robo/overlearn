/**
 * Readers for single fields of OverFast's answers. Its interfaces are only a
 * claim about the JSON, so each value is checked here before it is saved.
 */

/** A usable string, or undefined (leave the column alone) when OverFast sent none */
export function text(
  value: unknown
) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/** An https address, or undefined */
export function httpsUrl(
  value: unknown
) {
  return typeof value === "string" && value.startsWith("https://") ? value : undefined;
}

/** A list of keys as the JSON the database keeps */
export function jsonList(
  value: unknown
) {
  return Array.isArray(value) ? JSON.stringify(value) : undefined;
}
