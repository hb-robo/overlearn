// What OverFast's API answers, one interface per endpoint. Only the fields we
// read are listed. OverFast can change its answers without notice and nothing
// checks them against these types, so keep the runtime guards where they're used.

/** One entry of /heroes. */
export interface OverfastHero {
  key: string;
  name: string;
  role: string;
  subrole?: string | null;
}

/** One entry of /maps */
export interface OverfastMap {
  key: string;
  name: string;
  gamemodes?: Array<string>;
}

/** One entry of /gamemodes */
export interface OverfastGameMode {
  key: string;
  name: string;
}
