// B站短链生成：服务端调用 B 站分享接口 POST /x/share/click 生成 b23.tv 短链。
// 视频短链 share_id=main.ugc-video-detail.0.0.pv、oid=aid；
// 商业/站内链接短链 share_id=public.webview.0.0.pv、oid=完整站内链接（仅 *.bilibili.com）。
// 输入支持完整链接、裸 BV 号、裸 av 号、b23.tv / bili2233.cn 短链，按输入自动识别类型。
// bili2233.cn（微信版）与 b23.tv 共用同一套短码，同一短码换域名即可，没有单独的生成接口。
// bili22.cn / bili23.cn / bili33.cn 是 b23.tv 镜像域名，同码可用；b23.net 实测 404 不支持。
// bili.im 是东南亚 Bstation（bilibili.tv）短链，与国内短码不是同一套。
// 逆向国际版 APP（com.bstar.intl 3.84.0）得生成接口 POST app.biliintl.com/x/share/v1/click，
// 无登录无签名：share_id 按类型（ugc 视频/pgc 番剧/个人空间）+ oid，成功看 data.link 是否为 bili.im。

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const HEADERS = { "User-Agent": UA, Referer: "https://www.bilibili.com/" };

const linkSchema = z.object({
  id: z.number(),
  input: z.string(),
  bvid: z.string().nullable(),
  aid: z.number().nullable(),
  kind: z.enum(["video", "site", "intl"]),
  intlType: z.enum(["video", "pgc", "space"]).nullable(),
  targetUrl: z.string().nullable(),
  title: z.string().nullable(),
  coverUrl: z.string().nullable(),
  shortUrl: z.string(),
  shortUrl2233: z.string(),
  mirrors: z.array(z.object({ host: z.string(), url: z.string() })),
  shareText: z.string(),
  shareText2233: z.string(),
  createdAt: z.string(),
});
type LinkOut = z.infer<typeof linkSchema>;

// 同一短码换域名：b23.tv <-> bili2233.cn（微信版）。
function to2233(url: string): string {
  return url.replace(/^(https?:\/\/)(?:www\.)?b23\.tv\//i, "$1bili2233.cn/");
}
function shareText2233(text: string): string {
  return text.replace(/b23\.tv\//g, "bili2233.cn/");
}

const MIRROR_HOSTS = ["bili22.cn", "bili23.cn", "bili33.cn"];
const DOMESTIC_HOSTS = ["b23.tv", "bili2233.cn", ...MIRROR_HOSTS];
const SHORT_HOSTS = [...DOMESTIC_HOSTS, "bili.im"];

function codeOf(url: string): string {
  try {
    return new URL(url).pathname.replace(/^\//, "").split("/")[0] ?? "";
  } catch {
    return "";
  }
}
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function toOut(row: typeof schema.links.$inferSelect): LinkOut {
  // 国际版 bili.im 与国内短码不通用：没有 bili2233/镜像版，派生字段原样回短链本身。
  const isIntl = row.kind === "intl";
  const intlType = !isIntl
    ? null
    : row.targetUrl?.includes("/play/")
      ? ("pgc" as const)
      : row.targetUrl?.includes("/space/")
        ? ("space" as const)
        : ("video" as const);
  return {
    id: row.id,
    input: row.input,
    bvid: row.bvid,
    aid: row.aid,
    kind: row.kind,
    intlType,
    targetUrl: row.targetUrl,
    title: row.title,
    // 封面字节存空间自带数据库，返回 data URL 渲染，不用外部对象存储。
    coverUrl: row.coverData
      ? `data:${row.coverType ?? "image/jpeg"};base64,${base64Encode(row.coverData)}`
      : null,
    shortUrl: row.shortUrl,
    shortUrl2233: isIntl ? row.shortUrl : to2233(row.shortUrl),
    mirrors: isIntl
      ? []
      : MIRROR_HOSTS.map((host) => ({ host, url: `https://${host}/${codeOf(row.shortUrl)}` })),
    shareText: row.shareText,
    shareText2233: isIntl ? row.shareText : shareText2233(row.shareText),
    createdAt: row.createdAt.toISOString(),
  };
}

// ---- BV <-> av 本地换算（详情接口被拦截时的兜底） ----
const BV_TABLE = "fZodR9XQDSUm21yCkr6zBqiveYah8bt4xsWpHnJE7jL5VG3guMTKNPAwcF";
const BV_POS = [11, 10, 3, 8, 4, 6];
const BV_XOR = 177451812n;
const BV_ADD = 8728348608n;

function bvToAid(bvid: string): number | null {
  let r = 0n;
  for (let i = 0; i < 6; i++) {
    const ch = bvid[BV_POS[i] ?? 0];
    const idx = ch ? BV_TABLE.indexOf(ch) : -1;
    if (idx < 0) return null;
    r += BigInt(idx) * 58n ** BigInt(i);
  }
  const aid = (r - BV_ADD) ^ BV_XOR;
  return aid > 0n && aid <= 9007199254740991n ? Number(aid) : null;
}

function aidToBv(aid: number): string {
  let x = (BigInt(aid) ^ BV_XOR) + BV_ADD;
  const bv = [..."BV1  4 1 7  "];
  for (let i = 0; i < 6; i++) {
    bv[BV_POS[i] ?? 0] = BV_TABLE[Number((x / 58n ** BigInt(i)) % 58n)] ?? "1";
  }
  void x;
  return bv.join("");
}

// ---- 输入解析 ----
function extractBvOrAv(text: string): { bvid: string | null; aid: number | null } {
  const bv = text.match(/BV[0-9A-Za-z]{10}/);
  if (bv) return { bvid: bv[0], aid: null };
  const av = text.match(/(?:^|[^0-9A-Za-z])av(\d{1,15})(?![0-9])/i);
  if (av?.[1]) return { bvid: null, aid: Number(av[1]) };
  if (/^\d{1,15}$/.test(text.trim())) return { bvid: null, aid: Number(text.trim()) };
  return { bvid: null, aid: null };
}

async function resolveShort(host: string, code: string): Promise<string | null> {
  try {
    const res = await fetch(`https://${host}/${code}`, {
      headers: HEADERS,
      redirect: "manual",
      signal: AbortSignal.timeout(10000),
    });
    return res.headers.get("location");
  } catch {
    return null;
  }
}

// 详情接口：拿 aid/title/pic。被 412 拦截或失败时返回 null，走本地兜底。
async function fetchView(
  bvid: string | null,
  aid: number | null,
): Promise<{ aid: number; title: string | null; pic: string | null } | null> {
  const qs = bvid ? `bvid=${encodeURIComponent(bvid)}` : `aid=${aid}`;
  try {
    const res = await fetch(`https://api.bilibili.com/x/web-interface/view?${qs}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(10000),
    });
    const json = (await res.json()) as {
      code?: number;
      data?: { aid?: number; title?: string; pic?: string };
    };
    if (json.code !== 0 || !json.data?.aid) return null;
    return {
      aid: json.data.aid,
      title: json.data.title ?? null,
      pic: json.data.pic ?? null,
    };
  } catch {
    return null;
  }
}

// 分享接口：返回分享文案全文（含 b23.tv 短链）。
// 视频：shareId=main.ugc-video-detail.0.0.pv、oid=aid。
// 商业/站内链接：shareId=public.webview.0.0.pv、oid=完整站内链接，content 可能只有短链本身。
async function fetchShare(oid: string, shareId: string): Promise<string | null> {
  const body = new URLSearchParams({
    buvid: "cd960221",
    build: "7915250",
    platform: "web",
    share_channel: "COPY",
    share_mode: "3",
    share_id: shareId,
    oid,
  });
  const res = await fetch("https://api.bilibili.com/x/share/click", {
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(10000),
  });
  const json = (await res.json()) as { code?: number; data?: { content?: string } };
  if (json.code !== 0 || !json.data?.content) return null;
  return json.data.content;
}

// Uint8Array 转 base64（分享包环境没有 Node 的 Buffer，用 btoa 分块编码）。
function base64Encode(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// cover_data 列的字节类型（分享包环境没有 Node 类型，不直接写 Buffer）。
type CoverBytes = NonNullable<typeof schema.links.$inferSelect["coverData"]>;
type Cover = { data: CoverBytes; type: string };

// 下载封面字节，存入空间自带数据库的 cover_data 列，不直引 CDN，
// 也不用外部对象存储（用了就不能发布成公开链接分享）。
// hdslb 图床支持 @宽x高 后缀缩放，取 672x378 控制体积；超过上限就放弃封面。
const COVER_MAX_BYTES = 512 * 1024;
async function fetchCover(pic: string): Promise<Cover | null> {
  try {
    let url = pic.startsWith("//") ? `https:${pic}` : pic.replace(/^http:/, "https:");
    if (/\.hdslb\.com\//i.test(url) && !url.includes("@")) {
      url = `${url.split("?")[0]}@672w_378h_1c.jpg`;
    }
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const type = (res.headers.get("content-type") ?? "image/jpeg").split(";")[0] ?? "image/jpeg";
    if (!type.startsWith("image/")) return null;
    const data = new Uint8Array(await res.arrayBuffer()) as CoverBytes;
    if (data.length === 0 || data.length > COVER_MAX_BYTES) return null;
    return { data, type };
  } catch {
    return null;
  }
}

const generateResponse = z.object({
  ok: z.boolean(),
  message: z.string().nullable(),
  fallbackUrl: z.string().nullable(),
  link: linkSchema.nullable(),
  // 国内视频生成时顺带尝试的国际版 bili.im 版（成功才有，不进历史）。
  intl: z
    .object({
      shortUrl: z.string(),
      shareText: z.string(),
      title: z.string().nullable(),
    })
    .nullable()
    .optional(),
});
type GenerateOut = z.infer<typeof generateResponse>;

// ---- 商业/站内链接识别：只接受 *.bilibili.com，外站链接不做包装 ----
function isBilibiliHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return h === "bilibili.com" || h.endsWith(".bilibili.com");
}

// 从输入里提取第一个链接；裸域名形式（mall.bilibili.com/...）补 https://。
function extractUrl(input: string): URL | null {
  const m = input.match(/https?:\/\/[^\s<>"'，。；、）】]+/i);
  const raw = m?.[0] ?? (/^[\w-]+\.bilibili\.com(?:\/\S*)?$/i.test(input.trim()) ? `https://${input.trim()}` : null);
  if (!raw) return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

// b23.tv 解析出的落地链接带一串分享追踪参数，生成新短链前去掉。
function stripShareParams(url: URL): string {
  const u = new URL(url.href);
  for (const key of [
    "buvid",
    "unique_k",
    "share_source",
    "share_medium",
    "share_plat",
    "share_session_id",
    "share_tag",
    "timestamp",
    "spmid",
    "from_spmid",
    "vd_source",
    "is_story_h5",
  ]) {
    u.searchParams.delete(key);
  }
  return u.href;
}

type SaveLinkArgs = {
  input: string;
  bvid: string | null;
  aid: number | null;
  kind: "video" | "site" | "intl";
  targetUrl: string | null;
  title: string | null;
  coverData: CoverBytes | null;
  coverType: string | null;
  shortUrl: string;
  shareText: string;
};

// 同短链去重：已有则更新并刷新时间。
async function saveLink(ctx: Ctx, args: SaveLinkArgs) {
  const db = ctx.db<typeof schema>();
  const existing = await db
    .select()
    .from(schema.links)
    .where(eq(schema.links.shortUrl, args.shortUrl))
    .limit(1);
  const row = existing[0];
  if (row) {
    const updated = await db
      .update(schema.links)
      .set({
        input: args.input,
        bvid: args.bvid,
        aid: args.aid,
        kind: args.kind,
        targetUrl: args.targetUrl,
        title: args.title ?? row.title,
        coverData: args.coverData ?? row.coverData,
        coverType: args.coverType ?? row.coverType,
        shareText: args.shareText,
        createdAt: new Date(),
      })
      .where(eq(schema.links.id, row.id))
      .returning();
    return updated[0] ?? row;
  }
  const inserted = await db.insert(schema.links).values(args).returning();
  return inserted[0] ?? null;
}

// 商业/站内链接短链：public.webview + oid=完整站内链接。
async function generateSiteLink(ctx: Ctx, input: string, targetUrl: string): Promise<GenerateOut> {
  let content: string | null = null;
  try {
    content = await fetchShare(targetUrl, "public.webview.0.0.pv");
  } catch {
    content = null;
  }
  const shortUrl = content?.match(/https:\/\/b23\.tv\/\S+/)?.[0] ?? null;
  if (!content || !shortUrl) {
    return {
      ok: false,
      message: "B 站分享接口没返回短链（可能链接不存在或接口暂时限流），先用下面的原链接。",
      fallbackUrl: targetUrl,
      link: null,
    };
  }
  const { bvid, aid } = extractBvOrAv(targetUrl);
  const title = content.match(/^【(.+)-哔哩哔哩】/)?.[1] ?? null;
  const row = await saveLink(ctx, {
    input,
    bvid,
    aid: aid ?? (bvid ? bvToAid(bvid) : null),
    kind: "site",
    targetUrl,
    title,
    coverData: null,
    coverType: null,
    shortUrl,
    shareText: content,
  });
  if (!row) {
    return { ok: false, message: "短链生成了但没存上，再试一次。", fallbackUrl: targetUrl, link: null };
  }
  ctx.invalidateQueries();
  return { ok: true, message: null, fallbackUrl: null, link: toOut(row) };
}

// ---- 国际版 bili.im 生成：逆向 com.bstar.intl 分享接口，无登录无签名 ----
type IntlType = "video" | "pgc" | "space";

const INTL_SHARE_ID: Record<IntlType, string> = {
  video: "bstar-main.ugc-video-detail.0.0.pv",
  pgc: "bstar-main.pgc-video-detail.0.0.pv",
  space: "bstar-main.personal-space.0.0.pv",
};

function intlTargetUrl(type: IntlType, oid: number): string {
  if (type === "pgc") return `https://www.bilibili.tv/en/play/${oid}`;
  if (type === "space") return `https://www.bilibili.tv/en/space/${oid}`;
  return `https://www.bilibili.tv/en/video/${oid}`;
}

type IntlShare = {
  code: number | null;
  link: string | null;
  content: string;
  title: string | null;
  picture: string | null;
};

// 注意：带 buvid 时 code 仍是 -400 "Buvid required" 但 data 正常，
// 判断成功看 data.link 是否为 bili.im 链接，别只看 code。
// oid 在国际版不存在（主要是 UGC 视频）时 code -404、link 退化为 bilibili.tv 长链、content 为空。
async function fetchIntlShare(type: IntlType, oid: number): Promise<IntlShare | null> {
  const body = new URLSearchParams({
    share_id: INTL_SHARE_ID[type],
    oid: String(oid),
    feed_oid_type: "0",
    share_channel: "COPY",
    buvid: "XY1234567890",
    build: "3840100",
    platform: "android",
    mobi_app: "bstar_a",
  });
  const res = await fetch("https://app.biliintl.com/x/share/v1/click", {
    method: "POST",
    headers: {
      "User-Agent": "Mozilla/5.0 (Linux; Android 13) Bstar/3.84.0",
      Referer: "https://www.bilibili.tv/",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    signal: AbortSignal.timeout(10000),
  });
  const json = (await res.json()) as {
    code?: number;
    data?: { content?: string; link?: string; picture?: string; title?: string };
  };
  if (!json.data) return null;
  return {
    code: json.code ?? null,
    link: json.data.link ?? null,
    content: json.data.content ?? "",
    title: json.data.title ? json.data.title : null,
    picture: json.data.picture ? json.data.picture : null,
  };
}

function isIntlShortLink(link: string | null): link is string {
  return !!link && /^https:\/\/bili\.im\/\S+$/.test(link);
}

// 识别国际版输入：bilibili.tv 链接（带 /en/ 等语言前缀）、space.bilibili.com 空间、
// BV/av（按视频 aid）、ep<id>、裸数字（按所选类型）。
function parseIntlInput(
  input: string,
  hint: IntlType,
): { type: IntlType; oid: number } | null {
  const tv = input.match(
    /(?:https?:\/\/)?(?:www\.|m\.)?bilibili\.tv(\/[^\s<>"'，。；、）】]*)?/i,
  );
  if (tv) {
    let segments: string[] = [];
    try {
      segments = new URL(`https://www.bilibili.tv${tv[1] ?? "/"}`).pathname
        .split("/")
        .filter(Boolean);
    } catch {
      segments = [];
    }
    const known = ["video", "play", "space", "episode"];
    if (segments[0] && !known.includes(segments[0].toLowerCase())) segments = segments.slice(1);
    const [head, first, second] = segments;
    const kind = head?.toLowerCase();
    if (kind === "video" && first) {
      if (/^\d+$/.test(first)) return { type: "video", oid: Number(first) };
      const { bvid, aid } = extractBvOrAv(first);
      const resolved = aid ?? (bvid ? bvToAid(bvid) : null);
      if (resolved) return { type: "video", oid: resolved };
    }
    if (kind === "play") {
      const ep = second && /^\d+$/.test(second) ? second : first;
      if (ep && /^\d+$/.test(ep)) return { type: "pgc", oid: Number(ep) };
    }
    if (kind === "episode" && first && /^\d+$/.test(first)) {
      return { type: "pgc", oid: Number(first) };
    }
    if (kind === "space" && first && /^\d+$/.test(first)) {
      return { type: "space", oid: Number(first) };
    }
    return null;
  }
  const space = input.match(/(?:https?:\/\/)?space\.bilibili\.com\/(\d+)/i);
  if (space?.[1]) return { type: "space", oid: Number(space[1]) };
  const ep = input.trim().match(/^ep(\d+)$/i);
  if (ep?.[1]) return { type: "pgc", oid: Number(ep[1]) };
  const { bvid, aid } = extractBvOrAv(input);
  const videoAid = aid ?? (bvid ? bvToAid(bvid) : null);
  if (videoAid && (bvid || /av\d+/i.test(input))) return { type: "video", oid: videoAid };
  if (/^\d{1,15}$/.test(input.trim())) return { type: hint, oid: Number(input.trim()) };
  return null;
}

async function generateIntlLink(
  ctx: Ctx,
  input: string,
  type: IntlType,
  oid: number,
): Promise<GenerateOut> {
  const targetUrl = intlTargetUrl(type, oid);
  let share: IntlShare | null = null;
  try {
    share = await fetchIntlShare(type, oid);
  } catch {
    share = null;
  }
  if (!share) {
    return {
      ok: false,
      message: "国际版分享接口没响应（可能暂时限流），稍后再试一次。",
      fallbackUrl: targetUrl,
      link: null,
    };
  }
  if (!isIntlShortLink(share.link)) {
    return {
      ok: false,
      message: "这个内容在国际版不存在，生成不了 bili.im。",
      fallbackUrl: targetUrl,
      link: null,
    };
  }
  const cover = share.picture ? await fetchCover(share.picture) : null;
  const row = await saveLink(ctx, {
    input,
    bvid: null,
    aid: oid,
    kind: "intl",
    targetUrl,
    title: share.title,
    coverData: cover?.data ?? null,
    coverType: cover?.type ?? null,
    shortUrl: share.link,
    shareText: share.content || share.link,
  });
  if (!row) {
    return { ok: false, message: "短链生成了但没存上，再试一次。", fallbackUrl: targetUrl, link: null };
  }
  ctx.invalidateQueries();
  return { ok: true, message: null, fallbackUrl: null, link: toOut(row) };
}

// ---- 解析任意 b23.tv 短链：逐跳跟随重定向，记录每一跳 ----
const hopSchema = z.object({
  url: z.string(),
  status: z.number(),
  location: z.string().nullable(),
  error: z.string().nullable(),
});
type Hop = z.infer<typeof hopSchema>;

const parseSchema = z.object({
  id: z.number(),
  input: z.string(),
  code: z.string(),
  shortUrl: z.string(),
  altShortUrl: z.string(),
  variants: z.array(z.object({ host: z.string(), label: z.string(), url: z.string() })),
  finalUrl: z.string(),
  linkType: z.string(),
  typeDetail: z.string().nullable(),
  bvid: z.string().nullable(),
  aid: z.number().nullable(),
  chain: z.array(hopSchema),
  createdAt: z.string(),
});
type ParseOut = z.infer<typeof parseSchema>;

function toParseOut(row: typeof schema.parseHistory.$inferSelect): ParseOut {
  let chain: Hop[] = [];
  try {
    const parsed = z.array(hopSchema).safeParse(JSON.parse(row.chainJson));
    if (parsed.success) chain = parsed.data;
  } catch {
    chain = [];
  }
  const host = hostOf(row.shortUrl);
  const labels: Record<string, string> = {
    "b23.tv": "b23.tv 版",
    "bili2233.cn": "bili2233.cn 微信版",
    "bili22.cn": "bili22.cn 镜像",
    "bili23.cn": "bili23.cn 镜像",
    "bili33.cn": "bili33.cn 镜像",
    "bili.im": "bili.im 国际版",
  };
  const variantHosts = host === "bili.im" ? ["bili.im"] : DOMESTIC_HOSTS;
  return {
    id: row.id,
    input: row.input,
    code: row.code,
    shortUrl: row.shortUrl,
    altShortUrl:
      host === "bili.im"
        ? row.shortUrl
        : host === "b23.tv"
          ? `https://bili2233.cn/${row.code}`
          : `https://b23.tv/${row.code}`,
    variants: variantHosts.map((h) => ({
      host: h,
      label: labels[h] ?? h,
      url: `https://${h}/${row.code}`,
    })),
    finalUrl: row.finalUrl,
    linkType: row.linkType,
    typeDetail: row.typeDetail,
    bvid: row.bvid,
    aid: row.aid,
    chain,
    createdAt: row.createdAt.toISOString(),
  };
}

// 输入可以是完整短链（b23.tv / bili2233.cn / 镜像域名 / bili.im 国际版）、
// 带短链的分享文案，或裸短码（默认 b23.tv）。
function extractCode(input: string): { code: string; host: string } | null {
  const m = input.match(
    /(?:https?:\/\/)?(?:www\.)?(b23\.tv|bili2233\.cn|bili22\.cn|bili23\.cn|bili33\.cn|bili\.im)\/([0-9A-Za-z_-]+)/i,
  );
  if (m?.[1] && m[2]) {
    return { code: m[2], host: m[1].toLowerCase() };
  }
  const bare = input.trim();
  if (/^[0-9A-Za-z_-]{3,64}$/.test(bare)) return { code: bare, host: "b23.tv" };
  return null;
}

function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h === "::1") return true;
  if (/^(fe80:|fc|fd)/.test(h)) return true;
  const v4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
  }
  return false;
}

// 简单 cookie 罐：有些商业短链的跳转链靠 cookie 续跳，只回送给匹配域名。
type JarCookie = { name: string; value: string; domain: string; path: string };

function collectCookies(res: Response, url: URL, jar: JarCookie[]): void {
  const headers = res.headers as Headers & { getSetCookie?: () => string[] };
  const rawList =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : res.headers.get("set-cookie")
        ? [res.headers.get("set-cookie") as string]
        : [];
  for (const raw of rawList) {
    const parts = raw.split(";");
    const first = parts[0]?.trim() ?? "";
    const eq = first.indexOf("=");
    if (eq <= 0) continue;
    let domain = url.hostname;
    let path = "/";
    for (const part of parts.slice(1)) {
      const [k, v] = part.split("=").map((s) => s.trim());
      if (k?.toLowerCase() === "domain" && v) domain = v.replace(/^\./, "");
      if (k?.toLowerCase() === "path" && v) path = v;
    }
    const name = first.slice(0, eq);
    const value = first.slice(eq + 1);
    const idx = jar.findIndex((c) => c.name === name && c.domain === domain && c.path === path);
    if (idx >= 0) jar[idx] = { name, value, domain, path };
    else jar.push({ name, value, domain, path });
  }
}

function cookieHeader(url: URL, jar: JarCookie[]): string | null {
  const matched = jar.filter(
    (c) =>
      (url.hostname === c.domain || url.hostname.endsWith(`.${c.domain}`)) &&
      url.pathname.startsWith(c.path),
  );
  return matched.length ? matched.map((c) => `${c.name}=${c.value}`).join("; ") : null;
}

type FollowResult = {
  ok: boolean;
  message: string | null;
  finalUrl: string | null;
  chain: Hop[];
};

async function followChain(host: string, code: string): Promise<FollowResult> {
  const chain: Hop[] = [];
  const jar: JarCookie[] = [];
  let current = `https://${host}/${code}`;
  const MAX_HOPS = 15;

  for (let i = 0; i < MAX_HOPS; i++) {
    let url: URL;
    try {
      url = new URL(current);
    } catch {
      return { ok: false, message: `第 ${i + 1} 跳的地址不合法，停在：${current}`, finalUrl: current, chain };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { ok: true, message: null, finalUrl: current, chain };
    }
    if (isPrivateHost(url.hostname)) {
      return {
        ok: false,
        message: `第 ${i + 1} 跳指向内网地址，已停止跟随：${current}`,
        finalUrl: current,
        chain,
      };
    }

    const headers: Record<string, string> = {
      "User-Agent": UA,
      Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
      "Accept-Language": "zh-CN,zh;q=0.9",
      Referer: "https://www.bilibili.com/",
    };
    const cookie = cookieHeader(url, jar);
    if (cookie) headers.Cookie = cookie;

    let res: Response;
    try {
      res = await fetch(current, {
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      chain.push({ url: current, status: 0, location: null, error: "请求失败或超时" });
      return {
        ok: false,
        message: `第 ${i + 1} 跳请求失败或超时，停在：${current}`,
        finalUrl: current,
        chain,
      };
    }
    collectCookies(res, url, jar);

    const location = res.headers.get("location");
    let resolved: string | null = null;
    if (location) {
      try {
        resolved = new URL(location, current).href;
      } catch {
        resolved = location;
      }
    }
    chain.push({ url: current, status: res.status, location: resolved, error: null });

    if (res.status >= 300 && res.status < 400 && resolved) {
      await res.body?.cancel().catch(() => undefined);
      current = resolved;
      continue;
    }
    if (res.status >= 400) {
      await res.body?.cancel().catch(() => undefined);
      // 404/410 是真失效；403/412/429 等多半是落地页拦截服务器请求，
      // 跳转本身已完成，地址照样给出并注明停在哪一跳。
      if (res.status === 404 || res.status === 410 || i === 0) {
        return {
          ok: false,
          message: `短链失效：第 ${i + 1} 跳返回 ${res.status}，停在：${current}`,
          finalUrl: current,
          chain,
        };
      }
      return {
        ok: true,
        message: `第 ${i + 1} 跳返回 ${res.status}（对方可能拦截了服务器请求），跳转停在这里，下面是停住的地址。`,
        finalUrl: current,
        chain,
      };
    }
    // 2xx 落地。短链域名本身返回 200 时多半是失效 JSON（code=-404「啥都木有」），要判失效。
    if (SHORT_HOSTS.includes(url.hostname)) {
      const text = await res.text().catch(() => "");
      try {
        const json = JSON.parse(text) as { code?: number; message?: string };
        if (typeof json.code === "number" && json.code !== 0) {
          return {
            ok: false,
            message: `短链失效：${url.hostname} 返回 ${json.code}${json.message ? `「${json.message}」` : ""}，停在第 ${i + 1} 跳：${current}`,
            finalUrl: current,
            chain,
          };
        }
      } catch {
        // 不是 JSON，是正常落地页
      }
      return { ok: true, message: null, finalUrl: current, chain };
    }
    await res.body?.cancel().catch(() => undefined);
    return { ok: true, message: null, finalUrl: current, chain };
  }
  return {
    ok: false,
    message: `跳转超过 ${MAX_HOPS} 跳还没落地，停在：${current}`,
    finalUrl: current,
    chain,
  };
}

// 按最终落地 URL 特征识别类型。
function classify(finalUrl: string): {
  linkType: string;
  typeDetail: string | null;
  bvid: string | null;
  aid: number | null;
} {
  let url: URL;
  try {
    url = new URL(finalUrl);
  } catch {
    return { linkType: "其他链接", typeDetail: null, bvid: null, aid: null };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { linkType: "App 唤起链接", typeDetail: url.protocol.replace(":", ""), bvid: null, aid: null };
  }
  const host = url.hostname;
  const path = url.pathname;
  const isIntl = host === "bilibili.tv" || host.endsWith(".bilibili.tv");
  const bv = path.match(/\/video\/(BV[0-9A-Za-z]{10})/) ?? (isIntl ? path.match(/(BV[0-9A-Za-z]{10})/) : null);
  if (bv?.[1]) return { linkType: "视频", typeDetail: bv[1], bvid: bv[1], aid: bvToAid(bv[1]) };
  const av = path.match(/\/video\/av(\d+)/i);
  if (av?.[1]) return { linkType: "视频", typeDetail: `av${av[1]}`, bvid: aidToBv(Number(av[1])), aid: Number(av[1]) };
  if (isIntl) {
    const intlVideo = path.match(/\/video\/(\d+)/);
    if (intlVideo?.[1]) {
      const intlAid = Number(intlVideo[1]);
      return { linkType: "视频", typeDetail: `aid ${intlAid}`, bvid: aidToBv(intlAid), aid: intlAid };
    }
    const intlPlay = path.match(/\/play\/(\d+)(?:\/(\d+))?/);
    if (intlPlay?.[1]) {
      return { linkType: "番剧单集", typeDetail: `ep${intlPlay[2] ?? intlPlay[1]}`, bvid: null, aid: null };
    }
    const intlSpace = path.match(/\/space\/(\d+)/);
    if (intlSpace?.[1]) {
      return { linkType: "用户空间", typeDetail: `UID ${intlSpace[1]}`, bvid: null, aid: null };
    }
  }
  const ep = path.match(/\/bangumi\/play\/ep(\d+)/) ?? (isIntl ? path.match(/\/episode\/(\d+)/) : null);
  if (ep?.[1]) return { linkType: "番剧单集", typeDetail: `ep${ep[1]}`, bvid: null, aid: null };
  const ss = path.match(/\/bangumi\/play\/ss(\d+)/);
  if (ss?.[1]) return { linkType: "番剧", typeDetail: `ss${ss[1]}`, bvid: null, aid: null };
  const cheese = path.match(/\/cheese\/play\/ep(\d+)/);
  if (cheese?.[1]) return { linkType: "课程", typeDetail: `ep${cheese[1]}`, bvid: null, aid: null };
  const cv = path.match(/\/read\/(?:cv|mobile\/)(\d+)/);
  if (cv?.[1]) return { linkType: "专栏", typeDetail: `cv${cv[1]}`, bvid: null, aid: null };
  const opus = path.match(/\/opus\/(\d+)/);
  if (opus?.[1]) return { linkType: "动态", typeDetail: opus[1], bvid: null, aid: null };
  if (host === "t.bilibili.com") {
    const id = path.match(/^\/(\d+)/);
    return { linkType: "动态", typeDetail: id?.[1] ?? null, bvid: null, aid: null };
  }
  if (host === "live.bilibili.com") {
    const room = path.match(/^\/(\d+)/);
    return { linkType: "直播间", typeDetail: room?.[1] ? `房间 ${room[1]}` : null, bvid: null, aid: null };
  }
  if (host === "space.bilibili.com") {
    const uid = path.match(/^\/(\d+)/);
    return { linkType: "用户空间", typeDetail: uid?.[1] ? `UID ${uid[1]}` : null, bvid: null, aid: null };
  }
  const au = path.match(/\/audio\/au(\d+)/);
  if (au?.[1]) return { linkType: "音频", typeDetail: `au${au[1]}`, bvid: null, aid: null };
  if (host === "manga.bilibili.com") return { linkType: "漫画", typeDetail: host, bvid: null, aid: null };
  if (host === "game.bilibili.com") return { linkType: "游戏", typeDetail: host, bvid: null, aid: null };
  if (host === "show.bilibili.com") return { linkType: "票务", typeDetail: host, bvid: null, aid: null };
  if (isIntl) {
    return { linkType: "国际版链接", typeDetail: host, bvid: null, aid: null };
  }
  if (host === "bilibili.com" || host.endsWith(".bilibili.com")) {
    return { linkType: "其他链接", typeDetail: host, bvid: null, aid: null };
  }
  return { linkType: "商业/外链", typeDetail: host, bvid: null, aid: null };
}

const parseResponse = z.object({
  ok: z.boolean(),
  message: z.string().nullable(),
  finalUrl: z.string().nullable(),
  chain: z.array(hopSchema),
  parse: parseSchema.nullable(),
});

export const Actions = {
  generate: defineAction({
    description:
      "通过 B 站分享接口生成短链并存入历史：视频链接/BV 号/av 号生成 b23.tv 视频分享短链（同时给同码 bili2233.cn 微信版和 bili22.cn/bili23.cn/bili33.cn 镜像版，并顺带尝试国际版 bili.im 版）；会员购、活动页、直播、专栏、动态、空间等 *.bilibili.com 站内链接生成商业短链（外站链接不支持）；mode=intl 或粘贴 bilibili.tv 链接时走国际版 APP 分享接口生成 bili.im 短链（视频 aid/番剧 ep/空间 mid，intlType 指定裸数字的类型，内容在国际版不存在时中文提示）；b23.tv / bili2233.cn / 镜像域名短链按落地页类型自动处理。",
    request: z.object({
      input: z.string().trim().min(1, "先粘贴链接、BV 号或 av 号").max(2000),
      mode: z.enum(["video", "site", "intl"]).optional(),
      intlType: z.enum(["video", "pgc", "space"]).optional(),
    }),
    response: generateResponse,
    async handler(ctx, args): Promise<GenerateOut> {
      const input = args.input.trim();
      const mode = args.mode ?? "video";
      if (/(?:https?:\/\/)?(?:www\.)?bili\.im\/[0-9A-Za-z_-]+/i.test(input)) {
        return {
          ok: false,
          message:
            "这已经是 bili.im 国际版短链了，不用再生成；想看它跳到哪，请到「解析短链」里粘贴解析。",
          fallbackUrl: null,
          link: null,
        };
      }
      // 国际版模式，或粘贴 bilibili.tv 链接：走国际版 APP 分享接口生成 bili.im。
      if (mode === "intl" || /(?:https?:\/\/)?(?:www\.|m\.)?bilibili\.tv\//i.test(input)) {
        const parsed = parseIntlInput(input, args.intlType ?? "video");
        if (!parsed) {
          return {
            ok: false,
            message:
              "没识别出国际版内容：请粘贴 bilibili.tv 链接（视频 /video/<aid>、番剧 /play/<ep>、空间 /space/<mid>），或直接填 aid/ep/mid 并选好类型；BV 号/av 号也可以。",
            fallbackUrl: null,
            link: null,
          };
        }
        return generateIntlLink(ctx, input, parsed.type, parsed.oid);
      }
      const url = extractUrl(input);
      let { bvid, aid } = extractBvOrAv(input);

      // 站内链接：视频页走视频流程，其余（会员购/活动/直播/专栏/动态/空间…）走商业短链
      if (url && isBilibiliHost(url.hostname)) {
        const isVideoPage = /^\/video\/(BV[0-9A-Za-z]{10}|av\d+)/i.test(url.pathname);
        if (!isVideoPage) return generateSiteLink(ctx, input, url.href);
        ({ bvid, aid } = extractBvOrAv(url.pathname));
      } else if (url && DOMESTIC_HOSTS.includes(url.hostname.toLowerCase())) {
        // b23.tv / bili2233.cn / 镜像域名短链先跟随重定向，按落地页类型分流
        const code = url.pathname.replace(/^\//, "").split("/")[0] ?? "";
        const location = code ? await resolveShort(url.hostname.toLowerCase(), code) : null;
        if (!location) {
          return {
            ok: false,
            message: `这个 ${url.hostname} 短链解析不出来，可能已失效，检查一下有没有抄错。`,
            fallbackUrl: null,
            link: null,
          };
        }
        let target: URL | null = null;
        try {
          target = new URL(location);
        } catch {
          target = null;
        }
        if (target && isBilibiliHost(target.hostname)) {
          if (!/^\/video\/(BV[0-9A-Za-z]{10}|av\d+)/i.test(target.pathname)) {
            return generateSiteLink(ctx, input, stripShareParams(target));
          }
          ({ bvid, aid } = extractBvOrAv(target.pathname));
        } else if (target) {
          return {
            ok: false,
            message: `这个短链最终跳到外站（${target.hostname}），商业短链只支持 *.bilibili.com 站内链接，外站链接生成不了。`,
            fallbackUrl: null,
            link: null,
          };
        } else {
          ({ bvid, aid } = extractBvOrAv(location));
        }
      }

      // 商业模式下裸 BV/av：拼成视频页链接走商业短链
      if (mode === "site" && !url && (bvid || aid)) {
        const pageBv = bvid ?? (aid ? aidToBv(aid) : null);
        if (pageBv) {
          return generateSiteLink(ctx, input, `https://www.bilibili.com/video/${pageBv}`);
        }
      }

      if (!bvid && !aid) {
        if (url) {
          return {
            ok: false,
            message: `这是外站链接（${url.hostname}）：商业短链只支持 *.bilibili.com 站内链接（会员购、活动页、直播、专栏、动态、空间等），外站链接生成不了。`,
            fallbackUrl: null,
            link: null,
          };
        }
        return {
          ok: false,
          message:
            mode === "site"
              ? "没识别出站内链接：请粘贴 *.bilibili.com 链接，例如会员购 mall.bilibili.com、活动页、直播间、专栏或空间链接。"
              : "没识别出视频：请粘贴 B 站视频链接、BV 号、av 号或 b23.tv / bili2233.cn / 镜像域名短链；站内非视频链接会自动生成商业短链，bilibili.tv 链接会自动生成国际版 bili.im。",
          fallbackUrl: null,
          link: null,
        };
      }

      // 详情接口拿 aid/标题/封面；失败则本地换算兜底
      const view = await fetchView(bvid, aid);
      let title: string | null = view?.title ?? null;
      let cover: Cover | null = null;
      if (view) {
        aid = view.aid;
        if (view.pic) cover = await fetchCover(view.pic);
      } else if (!aid && bvid) {
        aid = bvToAid(bvid);
      }
      if (!aid) {
        return {
          ok: false,
          message: "这个 BV 号解析不出视频编号，检查一下有没有抄错。",
          fallbackUrl: bvid ? `https://b23.tv/${bvid}` : null,
          link: null,
        };
      }
      if (!bvid) bvid = aidToBv(aid);
      const fallbackUrl = `https://b23.tv/${bvid}`;

      // 国内分享与国际版 bili.im 并行尝试：部分国内视频也在国际版目录，
      // 国际版成功才在结果卡展示，失败/不存在不报错打扰。
      const [content, intlShare] = await Promise.all([
        fetchShare(String(aid), "main.ugc-video-detail.0.0.pv").catch(() => null),
        fetchIntlShare("video", aid).catch(() => null),
      ]);
      const shortUrl = content?.match(/https:\/\/b23\.tv\/\S+/)?.[0] ?? null;
      if (!content || !shortUrl) {
        return {
          ok: false,
          message: "B 站分享接口没返回短链（可能视频不存在或接口暂时限流），先用下面的兜底链接。",
          fallbackUrl,
          link: null,
        };
      }
      if (!title) {
        title = content.match(/^【(.+)-哔哩哔哩】/)?.[1] ?? null;
      }

      const row = await saveLink(ctx, {
        input,
        bvid,
        aid,
        kind: "video",
        targetUrl: `https://www.bilibili.com/video/${bvid}`,
        title,
        coverData: cover?.data ?? null,
        coverType: cover?.type ?? null,
        shortUrl,
        shareText: content,
      });
      if (!row) {
        return { ok: false, message: "短链生成了但没存上，再试一次。", fallbackUrl, link: null };
      }
      ctx.invalidateQueries();
      return {
        ok: true,
        message: null,
        fallbackUrl: null,
        link: toOut(row),
        intl: isIntlShortLink(intlShare?.link ?? null)
          ? {
              shortUrl: intlShare?.link as string,
              shareText: intlShare?.content || (intlShare?.link as string),
              title: intlShare?.title ?? null,
            }
          : null,
      };
    },
  }),

  listHistory: defineAction({
    description: "列出最近生成的短链历史，最新在前。",
    request: z.object({}),
    response: z.object({ links: z.array(linkSchema) }),
    async handler(ctx) {
      const rows = await ctx
        .db<typeof schema>()
        .select()
        .from(schema.links)
        .orderBy(desc(schema.links.createdAt), desc(schema.links.id))
        .limit(50);
      return { links: rows.map(toOut) };
    },
  }),

  deleteHistory: defineAction({
    description: "删除一条短链历史记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await ctx.db<typeof schema>().delete(schema.links).where(eq(schema.links.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  clearHistory: defineAction({
    description: "清空全部短链历史记录。",
    request: z.object({}),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx) {
      await ctx.db<typeof schema>().delete(schema.links);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  parseShortLink: defineAction({
    description:
      "解析任意 B 站短链：b23.tv、bili2233.cn 微信版、bili22.cn/bili23.cn/bili33.cn 镜像域名，以及 bili.im 国际版（Bstation）短链。逐跳跟随重定向，返回完整跳转链、最终落地 URL 和识别出的类型（认 bilibili.tv 视频/番剧路径），并存入解析历史。",
    request: z.object({
      input: z.string().trim().min(1, "先粘贴短链（b23.tv / bili2233.cn / 镜像域名 / bili.im）或短码").max(2000),
    }),
    response: parseResponse,
    async handler(ctx, args): Promise<z.infer<typeof parseResponse>> {
      const input = args.input.trim();
      const extracted = extractCode(input);
      if (!extracted) {
        return {
          ok: false,
          message: "没识别出短链：请粘贴完整短链（b23.tv / bili2233.cn / bili22.cn 等镜像域名 / bili.im 国际版）、带短链的分享文案，或裸短码。",
          finalUrl: null,
          chain: [],
          parse: null,
        };
      }
      const { code, host } = extracted;
      const shortUrl = `https://${host}/${code}`;
      const followed = await followChain(host, code);
      if (!followed.ok || !followed.finalUrl) {
        return {
          ok: false,
          message: followed.message ?? "解析失败，再试一次。",
          finalUrl: followed.finalUrl,
          chain: followed.chain,
          parse: null,
        };
      }
      const { linkType, typeDetail, bvid, aid } = classify(followed.finalUrl);
      const chainJson = JSON.stringify(followed.chain);
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.parseHistory)
        .where(eq(schema.parseHistory.shortUrl, shortUrl))
        .limit(1);
      let row = existing[0];
      if (row) {
        const updated = await db
          .update(schema.parseHistory)
          .set({
            input,
            shortUrl,
            finalUrl: followed.finalUrl,
            linkType,
            typeDetail,
            bvid,
            aid,
            chainJson,
            createdAt: new Date(),
          })
          .where(eq(schema.parseHistory.id, row.id))
          .returning();
        row = updated[0] ?? row;
      } else {
        const inserted = await db
          .insert(schema.parseHistory)
          .values({
            input,
            code,
            shortUrl,
            finalUrl: followed.finalUrl,
            linkType,
            typeDetail,
            bvid,
            aid,
            chainJson,
          })
          .returning();
        row = inserted[0];
      }
      if (!row) {
        return {
          ok: false,
          message: "解析出来了但没存上，再试一次。",
          finalUrl: followed.finalUrl,
          chain: followed.chain,
          parse: null,
        };
      }
      ctx.invalidateQueries();
      return {
        ok: true,
        message: followed.message,
        finalUrl: followed.finalUrl,
        chain: followed.chain,
        parse: toParseOut(row),
      };
    },
  }),

  listParseHistory: defineAction({
    description: "列出最近解析过的 B 站短链历史（含 bili.im 国际版），最新在前。",
    request: z.object({}),
    response: z.object({ parses: z.array(parseSchema) }),
    async handler(ctx) {
      const rows = await ctx
        .db<typeof schema>()
        .select()
        .from(schema.parseHistory)
        .orderBy(desc(schema.parseHistory.createdAt), desc(schema.parseHistory.id))
        .limit(50);
      return { parses: rows.map(toParseOut) };
    },
  }),

  deleteParseHistory: defineAction({
    description: "删除一条短链解析历史记录。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await ctx
        .db<typeof schema>()
        .delete(schema.parseHistory)
        .where(eq(schema.parseHistory.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  clearParseHistory: defineAction({
    description: "清空全部短链解析历史记录。",
    request: z.object({}),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx) {
      await ctx.db<typeof schema>().delete(schema.parseHistory);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
