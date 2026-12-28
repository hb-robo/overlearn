// keepEdited(), which every automatic writer of an ow_* fact table uses (the
// OverFast kit sync, rank images, season starts). It lives apart from
// fact-editor.js (the admin screens) so the sync jobs can use it without
// importing the screens. ow_fact_edits is migration 0083.
import { keepEditedIn } from "../fact-keep.js";

export const keepEdited = keepEditedIn("ow_fact_edits");
