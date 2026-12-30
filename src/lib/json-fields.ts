/**
 * Checks single fields of JSON from an outside API before we save them, because
 * nothing makes it match the types we give it.
 */

/** Returns a trimmed string, or undefined (leave the column alone) when there is none */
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

/** Turns a list or object into JSON for the database, or returns undefined if it is neither */
export function json(
  value: unknown
) {
  return value && typeof value === "object" ? JSON.stringify(value) : undefined;
}

/** Returns a whole number, or undefined */
export function int(
  value: unknown
) {
  return typeof value === "number" && Number.isInteger(value) ? value : undefined;
}

/** Returns the list, or an empty one if it isn't a list */
export function list<Item>(
  value: Array<Item> | null | undefined
): Array<Item> {
  return Array.isArray(value) ? value : [];
}
