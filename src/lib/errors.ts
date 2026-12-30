/** Anything can be thrown, so a caught value may not be an Error */
export function errorMessage(
  e: unknown
) {
  return e instanceof Error ? e.message : String(e);
}
