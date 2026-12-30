// The game a page is about: the one with this slug, or the first one added.
export async function currentGame(db, slug) {
  const sql = slug ? "SELECT * FROM games WHERE slug = ?" : "SELECT * FROM games ORDER BY created_at, slug LIMIT 1";
  const stmt = db.prepare(sql);
  return (slug ? stmt.bind(slug) : stmt).first();
}
