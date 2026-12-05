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
  // Shorthand the quick log accepts, by slug, on top of names, initials and
  // loose spelling (src/lib/match.js). Display-only, so no seed needed.
  aliases: {
    heroes: {
      dva: ["diva", "hana"], domina: ["dom"], doomfist: ["doom"], hazard: ["haz"], "junker-queen": ["jq", "queen"],
      orisa: ["ori"], ramattra: ["ram", "rama"], reinhardt: ["rein"], roadhog: ["hog"], sigma: ["sig"],
      winston: ["monkey", "winnie"], "wrecking-ball": ["ball", "hammond", "hamster", "wb"], zarya: ["zar"],
      bastion: ["bast"], cassidy: ["cass", "mccree", "cowboy"], junkrat: ["junk", "rat"], pharah: ["phara", "rocket"],
      sojourn: ["soj", "sojo"], "soldier-76": ["soldier", "76", "s76"], symmetra: ["sym", "symm"], torbjorn: ["torb"],
      vendetta: ["vend"], widowmaker: ["widow"], baptiste: ["bap", "bapt"], brigitte: ["brig"],
      "jetpack-cat": ["jpc", "cat", "jetpack"], kiriko: ["kiri"], lifeweaver: ["lw", "weaver"], lucio: ["lu"],
      wuyang: ["wu"], zenyatta: ["zen"],
    },
    maps: {
      colosseo: ["colo"], esperanca: ["esp"], "new-queen-street": ["nqs"], runasapi: ["runa"], "blizzard-world": ["bw"],
      eichenwalde: ["eich", "eichen"], hollywood: ["holly"], "kings-row": ["kr", "kings"], "circuit-royal": ["cr", "circuit"],
      junkertown: ["jt"], "route-66": ["r66", "route"], "shambali-monastery": ["shambali"],
      "watchpoint-gibraltar": ["gib", "wpg", "gibraltar"], "antarctic-peninsula": ["ap", "antarctic"],
      "lijiang-tower": ["lij", "lijiang"], "new-junk-city": ["njc"], suravasa: ["sura"],
    },
  },
};
