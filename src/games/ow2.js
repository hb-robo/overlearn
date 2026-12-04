// Overwatch 2: the vocabulary that differs between games. The shared schema
// stores these as rows in the game_* lookup tables; scripts/gen-reference-seed.mjs
// writes them from this file. Adding a game = a new module here plus a seed,
// not a schema change.
export default {
  slug: "ow2",
  name: "Overwatch 2",
  // Replay codes die on patches that wipe them (game_patches.wipes_replays).
  replay: { policy: "patch_wipe", ttlDays: null },
  // Role queue names; heroes join them through role hero_groups.
  roles: ["Tank", "Damage", "Support"],
  modes: ["escort", "hybrid", "control", "push", "flashpoint", "clash", "stadium"],
  formats: [
    { slug: "5v5_role", name: "5v5 role queue" },
    { slug: "6v6_open", name: "6v6 open queue" },
    { slug: "6v6_role", name: "6v6 role queue" },
  ],
  // OW has no per-match position beyond the hero's role, so none are seeded.
  positions: [],
  // Largest party the game allows; the quick log caps stack_size with it.
  maxStack: 6,
};
