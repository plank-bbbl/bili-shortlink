CREATE TABLE parse_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  input TEXT NOT NULL,
  code TEXT NOT NULL,
  short_url TEXT NOT NULL,
  final_url TEXT NOT NULL,
  link_type TEXT NOT NULL,
  type_detail TEXT,
  bvid TEXT,
  aid INTEGER,
  chain_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
