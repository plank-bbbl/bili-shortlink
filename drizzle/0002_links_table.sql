DROP TABLE IF EXISTS entry_details;
--> statement-breakpoint
DROP TABLE IF EXISTS entries;
--> statement-breakpoint
CREATE TABLE links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  input TEXT NOT NULL,
  bvid TEXT,
  aid INTEGER NOT NULL,
  title TEXT,
  cover_blob_key TEXT,
  short_url TEXT NOT NULL,
  share_text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
