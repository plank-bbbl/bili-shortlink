# B站短链生成 — 源码包

Muse 空间「B站短链生成」（slug: `bzhan-duan-lian-sheng-cheng`）的完整源码。
功能：生成 b23.tv 视频分享短链、商业/站内链接短链、国际版 bili.im 短链，
以及解析任意 B 站短链看完整跳转链。

本包不含任何密钥、个人数据和历史记录数据（没有数据库文件、没有生成/解析历史）；
接口调用全部免登录、无签名，代码里也没有账号凭据。

## 目录结构

```
bzhan-duan-lian-sheng-cheng/
├── README.md                  # 本文件
├── DATA-PLAN.md               # 各接口的实测记录与设计说明
├── space.json                 # 空间元信息（名称/描述/运行时）
├── package.json / bun.lock    # 依赖与脚本（Bun + React 19 + Drizzle + Zod）
├── bunfig.toml
├── tsconfig.base.json
├── client/                    # 前端（React + Tailwind CSS v4，手机优先）
│   ├── index.html
│   ├── build.mjs              # 调用 @hatch/space-sdk 的 buildClient 打包
│   ├── tsconfig.json
│   └── src/
│       ├── App.tsx            # 全部 UI：生成（视频/商业/国际版三模式）、解析、历史列表
│       ├── api.ts             # 类型化 RPC 客户端，类型直引 server/src/actions.ts
│       ├── main.tsx           # 入口
│       ├── theme.css          # 主题色（B 站粉 #fb7299，含深色模式）
│       └── globals.d.ts
├── server/                    # 服务端 actions（唯一的客户端↔服务端边界）
│   ├── tsconfig.json
│   └── src/
│       ├── actions.ts         # 全部业务逻辑：生成/解析/历史，见下「接口说明」
│       └── schema.ts          # Drizzle 表定义：links、parse_history
└── drizzle/                   # SQLite 迁移（按顺序执行）
    ├── 0001_initial.sql
    ├── 0002_links_table.sql
    ├── 0003_add_parse_history_table.sql
    ├── 0004_links_kind_and_target_url.sql
    ├── 0005_cover_bytes_in_db_remove_external_storage.sql
    └── meta/_journal.json
```

未包含：`app.db`（历史数据）、`node_modules`、构建产物 `dist/`、审计截图、空间图标。

## 运行环境说明

这是 Muse 的 TypeScript 空间源码，依赖 `@hatch/space-sdk`
（`package.json` 里指向平台本地的 tgz）。在 Muse 里导入即可运行；
脱离 Muse 自行部署时，需要自己替换这一层：`defineAction`/`ctx.db`（Drizzle SQLite）/
`ctx.invalidateQueries` 等是平台提供的运行时 API，前端 `api.ts` 的
`createActionClient` 同理。业务逻辑本身（`server/src/actions.ts` 里的接口调用、
输入识别、跳转链跟随）不依赖平台，可以直接搬到任何能发 HTTP 请求的后端。

所有对 B 站的请求都在服务端发（浏览器直连会被 CORS 拦），带浏览器 UA 与
`Referer: https://www.bilibili.com/`。

## 接口说明（server/src/actions.ts）

服务端对外暴露 8 个 action：`generate`、`listHistory`、`deleteHistory`、
`clearHistory`、`parseShortLink`、`listParseHistory`、`deleteParseHistory`、
`clearParseHistory`。核心是下面四组上游接口调用：

### 1. 国内视频分享短链

```
POST https://api.bilibili.com/x/share/click
Content-Type: application/x-www-form-urlencoded

buvid=cd960221&build=7915250&platform=web&share_channel=COPY
&share_mode=3&share_id=main.ugc-video-detail.0.0.pv&oid=<aid>
```

返回 `data.content` 是分享文案全文，正则提取其中的 `https://b23.tv/\S+` 为短链，
标题可从文案的 `【<标题>-哔哩哔哩】` 解析。

BV 号换 aid：先试 `GET https://api.bilibili.com/x/web-interface/view?bvid=<BV>`
（顺带拿标题和封面图 pic）；该接口对部分出口 IP 返回 412 拦截，失败时用本地
BV↔av 经典换算算法兜底（`bvToAid`/`aidToBv`，码表 + 异或常量都在 actions.ts 里）。

### 2. 商业/站内链接短链

同一个分享接口，换参数：

```
share_id=public.webview.0.0.pv&oid=<完整站内链接>
```

只接受 `*.bilibili.com` 域名（会员购 mall、活动页、直播、专栏、动态、空间等），
外站链接直接中文报错，不做外站包装。返回的 `data.content` 可能只有短链本身。

注意：`cm-cmt` / `cm-huahuo` 那种商业推广短链是广告主在高能建站/花火后台签发的，
没有公开生成接口，本工具生成不了。

### 3. 国际版 bili.im 短链

逆向 Bstation 国际版 APP（com.bstar.intl 3.84.0）得到的分享接口，无登录无签名：

```
POST https://app.biliintl.com/x/share/v1/click
Content-Type: application/x-www-form-urlencoded

share_id=<见下>&oid=<id>&feed_oid_type=0&share_channel=COPY
&buvid=XY1234567890&build=3840100&platform=android&mobi_app=bstar_a
```

| 类型     | share_id                                  | oid    |
|----------|-------------------------------------------|--------|
| UGC 视频 | `bstar-main.ugc-video-detail.0.0.pv`      | aid    |
| 番剧     | `bstar-main.pgc-video-detail.0.0.pv`      | ep id  |
| 用户空间 | `bstar-main.personal-space.0.0.pv`        | mid    |

坑：带 buvid 时返回 `code` 仍是 -400 "Buvid required"，但 `data` 正常；
判断成功要看 `data.link` 是否为 `https://bili.im/...`，别只看 code。
内容在国际版不存在（主要是 UGC 视频不在国际版目录）时 code=-404、
`data.link` 退化为 bilibili.tv 长链、content 为空 —— 这时提示生成不了。
番剧/空间 oid 不存在也会签发 bili.im（跳转到对应 play/space 页）。
国内视频生成时还会并行顺带试一次该 aid 的 bili.im 版，成功才展示、失败不报错。

### 4. 短链解析（逐跳跟随重定向）

支持域名：`b23.tv`、`bili2233.cn`（微信版）、`bili22.cn` / `bili23.cn` /
`bili33.cn`（镜像）、`bili.im`（国际版，另一套短码）。

逻辑（`followChain`）：从 `https://<host>/<code>` 起用 `redirect: "manual"`
逐跳跟随（最多 15 跳），记录每一跳的 URL + 状态码 + Location；
带简单 cookie 罐续跳（有些商业短链靠 cookie），拦截指向内网地址的跳转。
判定细节：

- 短链域名返回 HTTP 200 + JSON `{"code":-404,"message":"啥都木有"}` 表示短码失效；
- 落地页 404/410 判失效；403/412/429 多半是对方拦截服务器请求，跳转已完成，
  照样给出停住的地址并注明；
- 最终 URL 原样保留（含 buvid/unique_k 等追踪参数），并按 URL 特征识别类型
  （视频/番剧/专栏/动态/直播间/用户空间/音频/漫画/游戏/票务/课程/商业外链/
  App 唤起/国际版链接等，见 `classify`）。

### 同码换域名（无需接口）

`bili2233.cn`、`bili22.cn`、`bili23.cn`、`bili33.cn` 与 `b23.tv` 共用同一套短码，
同一短码换域名即可，没有单独的生成接口，代码里直接派生展示。
`bili.im` 是另一套短码，不能换域名套用。`b23.net` 实测 404，未支持。

## 数据存储

- `links` 表：生成历史，按 `short_url` 去重；`kind` 为 video/site/intl，
  封面图字节直接存 `cover_data` BLOB 列（hdslb 图床加 `@672w_378h_1c.jpg`
  缩放下载，单图上限 512KB），返回时转 data URL，不用外部对象存储。
- `parse_history` 表：解析历史，按完整短链去重，`chain_json` 存整条跳转链。
- 两个历史列表都取最近 50 条，可单删/清空。

## 开源协议

MIT License，见 [LICENSE](LICENSE)。
