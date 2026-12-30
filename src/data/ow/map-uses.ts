/**
 * Where players can play a map (ow_maps.uses): "standard", "stadium", "arcade",
 * "training" or "workshop".
 */

/** The uses in the main queues: Quick Play and Competitive ("standard"), and Stadium */
export const MAIN_QUEUE_USES: Array<string> = ["standard", "stadium"];

/** Checks whether any of a map's uses is in the main queues */
export function isInMainQueues(uses: Array<string>): boolean {
  return uses.some((use) => MAIN_QUEUE_USES.includes(use));
}
