CREATE TABLE links_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  input TEXT NOT NULL,
  bvid TEXT,
  aid INTEGER,
  kind TEXT NOT NULL DEFAULT 'video',
  target_url TEXT,
  title TEXT,
  cover_data BLOB,
  cover_type TEXT,
  short_url TEXT NOT NULL,
  share_text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
INSERT INTO links_new (id, input, bvid, aid, kind, target_url, title, cover_data, cover_type, short_url, share_text, created_at)
SELECT id, input, bvid, aid, kind, target_url, title, NULL, NULL, short_url, share_text, created_at FROM links;
--> statement-breakpoint
DROP TABLE links;
--> statement-breakpoint
ALTER TABLE links_new RENAME TO links;
