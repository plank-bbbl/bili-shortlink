import { blob, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// One row per generated short link (deduped by short_url).
// kind "video": 视频分享短链 (aid/bvid set); kind "site": 商业/站内链接短链
// via public.webview share_id, target_url holds the *.bilibili.com page;
// kind "intl": 国际版 bili.im 短链 via app.biliintl.com 分享接口,
// aid holds the oid (aid/ep/mid), target_url holds the bilibili.tv page.
// 封面字节直接存本表 cover_data（空间自带数据库），不用外部对象存储，
// 这样空间才能发布成公开链接分享。
export const links = sqliteTable("links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  input: text("input").notNull(),
  bvid: text("bvid"),
  aid: integer("aid"),
  kind: text("kind", { enum: ["video", "site", "intl"] })
    .notNull()
    .default("video"),
  targetUrl: text("target_url"),
  title: text("title"),
  coverData: blob("cover_data", { mode: "buffer" }),
  coverType: text("cover_type"),
  shortUrl: text("short_url").notNull(),
  shareText: text("share_text").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// One row per parsed b23.tv short link (deduped by code). chain_json holds
// the full redirect chain: [{ url, status, location }].
export const parseHistory = sqliteTable("parse_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  input: text("input").notNull(),
  code: text("code").notNull(),
  shortUrl: text("short_url").notNull(),
  finalUrl: text("final_url").notNull(),
  linkType: text("link_type").notNull(),
  typeDetail: text("type_detail"),
  bvid: text("bvid"),
  aid: integer("aid"),
  chainJson: text("chain_json").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
