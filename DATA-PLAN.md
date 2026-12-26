# Data Plan

## Context provenance
- `帮我做个b站短链生成的空间 这个利用b站视频分享接口` (verbatim build request)
- Parent handoff: 已实测可用的 B 站视频分享接口 POST https://api.bilibili.com/x/share/click，参数 buvid/build/platform/share_channel/share_mode/share_id/oid=aid，返回 data.content 含 b23.tv 短链与分享文案；BV 号先经 GET https://api.bilibili.com/x/web-interface/view?bvid= 换 aid/title/pic；输入可能是完整链接、裸 BV、裸 av、b23.tv 短链；功能含标题/封面/短链/分享文案一键复制、历史列表可复制可删除、中文 UI 手机适配、失败中文报错并给兜底 https://b23.tv/<BV号>；服务端发请求带浏览器 UA 与 Referer。

## Tested sources
### B 站分享接口 POST /x/share/click
**Used by**: generate action
**Test command**: `curl -s -X POST 'https://api.bilibili.com/x/share/click' -H 'User-Agent: Mozilla/5.0 ... Chrome/131' -H 'Referer: https://www.bilibili.com/' --data 'buvid=cd960221&build=7915250&platform=web&share_channel=COPY&share_mode=3&share_id=main.ugc-video-detail.0.0.pv&oid=2'`
**Sample output**: `{"code":0,"message":"OK","data":{"content":"【字幕君交流场所-哔哩哔哩】 https://b23.tv/sVxXgQW","count":0}}`
**Processing**: 正则提取 `https://b23.tv/\S+` 为短链；content 全文为分享文案；从 `【(.*)-哔哩哔哩】` 解析标题（详情接口不可用时的标题来源）。

### B 站视频详情 GET /x/web-interface/view?bvid=
**Used by**: generate action（BV→aid、标题、封面）
**Test command**: `curl -s -H 'User-Agent: Mozilla/5.0 ... Chrome/131' -H 'Referer: https://www.bilibili.com/' 'https://api.bilibili.com/x/web-interface/view?bvid=BV1xx411c7mD'`
**Sample output**: 当前出口 IP 返回 412 拦截 HTML（出错啦页面），非 JSON。aid 参数形式同样 412。
**Processing**: 先尝试该接口拿 aid/title/pic；失败时本地 BV↔av 经典换算算法兜底（已用 bun 验证 BV1xx411c7mD→2、av170001→BV17x411w7KC 往返正确），标题改从分享文案解析，封面缺失则不显示。封面拿到时下载字节存入 ctx.blobs 再渲染，不直引 CDN。

### b23.tv 短链重定向
**Used by**: generate action（输入为 b23.tv 时解析）
**Test command**: `curl -sI -H 'User-Agent: Mozilla/5.0 ...' 'https://b23.tv/sVxXgQW'`
**Sample output**: `302 Found`，`Location: https://www.bilibili.com/video/BV1xx411c7mD?buvid=...&unique_k=sVxXgQW...`
**Processing**: 服务端 fetch 不跟随重定向，读 Location 提取 BV/av 再走正常流程。

## Long-term data behavior
- **Refresh policy**: 无外部数据刷新；每次生成实时调用分享接口。
- **Growth**: 历史表 links 每次成功生成加一行（同短链去重更新时间），列表取最近 50 条，可单删/清空。
- **Ordering**: 历史按生成时间倒序。
- **Time semantics**: created_at 为生成时刻，viewer 本地渲染。

## Rejected approaches
- **Tried**: 浏览器端直接请求 B 站接口
  **Why rejected**: CORS 拦截，父级交接亦明确要求服务端发请求。
- **Tried**: 只靠 view 接口换 aid
  **Why rejected**: 实测当前 IP 被 412 拦截；加本地 BV↔av 换算兜底，分享接口本身可用，标题可从分享文案解析。

## 解析任意 b23.tv 短链（2026-12-26 新增）
- 用户要求：`添加个功能 它可以解析b23.tv任何短链 不限于商业短链和视频分享短链`
- 方式：服务端从 `https://b23.tv/<code>` 起手动逐跳跟随重定向（redirect: manual，最多 15 跳，浏览器 UA，简单 cookie 罐续跳，内网地址拦截），记录每一跳 URL+状态码；最终 URL 原样展示（含追踪参数）；按最终 URL 特征识别类型（视频/番剧/专栏/动态/直播间/用户空间/音频/漫画/游戏/票务/课程/商业外链/App 唤起/其他链接）。
- 实测：`b23.tv/sVxXgQW` 302 到视频页（带 buvid/unique_k 等追踪参数）；`b23.tv/BV1xx411c7mD`、`b23.tv/av170001`、`b23.tv/ep123456` 均 302 到对应页面；失效短码 `b23.tv/zzzznotreal123` 返回 HTTP 200 + JSON `{"code":-404,"message":"啥都木有"}`，须单独判失效。落地页 403/412/429 视为拦截但跳转已完成（注明停在哪一跳），404/410 判失效。
- 存储：parse_history 表按 code 去重，存最终 URL、类型、跳转链 JSON；可复制/展开链/删除/清空。视频类型可一键跳回生成流程。

## 商业/站内链接短链生成（2026-12-26 新增）
- 用户要求：`短链生成添加商业短链生存 这个你去找接口`
- 接口：同 POST https://api.bilibili.com/x/share/click，share_id=public.webview.0.0.pv、oid=完整站内链接，其余参数同视频分享。实测成功：`https://mall.bilibili.com/` → content 仅短链本身；专栏 read/cv、视频页、直播间、用户空间链接均返回 code 0 + b23.tv 短链。
- 范围：只接受 *.bilibili.com 域名（会员购 mall、活动页 blackboard、直播、番剧、专栏、动态、空间等）；非 bilibili 域名中文报错，不做外站包装/跳转嵌套。b23.tv 输入按落地页分流：站内非视频页去掉分享追踪参数后生成商业短链，跳外站则报错。
- UI：生成区加「视频短链 / 商业·站内链接」切换，同时自动识别（视频模式粘站内非视频链接自动走商业；商业模式裸 BV/av 拼视频页链接走商业）。结果卡与历史标注类型，商业项显示目标链接；content 只有短链时不显示分享文案块。
- 存储：links 表加 kind（video/site）与 target_url，aid 改可空（迁移 0004 重建表）。

## bili2233.cn 微信版双域名（2026-12-26 新增）
- 用户要求：`bili2233.cn接口安排`
- 结论：没有单独生成接口，bili2233.cn 与 b23.tv 共用同一套短码，同码换域名即可。实测 `https://bili2233.cn/BV1xx411c7mD` 302 到视频页；失效短码 `https://bili2233.cn/zzzznotreal123` 返回与 b23.tv 相同的 200 + JSON `{"code":-404,"message":"啥都木有"}`。
- 实现：生成结果卡与历史同时展示 b23.tv 版和 bili2233.cn 微信版（服务端由短码派生 shortUrl2233/shareText2233，不存新列）；分享文案另有 bili2233 版复制（文案内 b23.tv 换 bili2233.cn）；解析与生成输入都接受 bili2233.cn 链接，逐跳从用户粘贴的域名起跳，解析结果与历史同时给出双域名。

## bili.im 国际版与镜像域名（2026-12-26 新增）
- 用户要求：`bili.im`（上一条已安排 bili2233.cn，本次同类安排 bili.im 与镜像域名）。
- 实测（父级 2026-12-26 curl）：bili.im 是东南亚 Bstation（bilibili.tv）的短链域名，与国内 b23.tv 不是同一套短码：国内短码与 BV 号拼 bili.im 均 404，所以 bili.im 只能解析、不能用国内接口生成。bili22.cn、bili23.cn、bili33.cn 是 b23.tv 镜像域名，同一短码 302 到同一视频；b23.net 实测 404，未加。
- 实现：解析接受 bili.im 与三个镜像域名（完整链接/分享文案提取），逐跳解析照旧，类型识别认 bilibili.tv 视频/番剧路径，国际版其他页面标「国际版链接」；生成结果卡加可折叠「镜像域名」区（同码三域名各一键复制，服务端派生不存列），历史不展示镜像；生成输入粘贴镜像短链先解析再生成，粘贴 bili.im 自动切到解析 tab 并解析（服务端 generate 亦有中文拦截提示）。

## bili.im 国际版生成（2026-12-26 逆向 APP 新增）
- 用户要求：`那你就逆向APP`（此前结论 bili.im 只能在国际版 App 里分享生成）。
- 逆向 com.bstar.intl 3.84.0 得接口：POST https://app.biliintl.com/x/share/v1/click，application/x-www-form-urlencoded，无登录无签名。必需参数 share_id、oid、feed_oid_type=0、share_channel=COPY、buvid（任意非空字符串）、build=3840100、platform=android、mobi_app=bstar_a。
- share_id：UGC 视频 bstar-main.ugc-video-detail.0.0.pv（oid=aid）、番剧 bstar-main.pgc-video-detail.0.0.pv（oid=ep id）、用户空间 bstar-main.personal-space.0.0.pv（oid=mid）。
- 实测（本机 curl 复核）：oid=200000000 → bili.im/6cZ0OLv（302 到 bilibili.tv/en/video/200000000，带 title/picture/content）；番剧 oid=123456 → bili.im/mD50xN9；空间 oid=2 → bili.im/DX0pCME。带 buvid 时 code 仍 -400 "Buvid required" 但 data 正常，成功判断看 data.link 是否为 bili.im。UGC oid 不存在（如 aid=2）code -404、link 退化为 bilibili.tv 长链、content 空 → 中文提示「这个内容在国际版不存在，生成不了 bili.im」；番剧/空间 oid 不存在也会签发 bili.im（link 正常跳转到对应 play/space 页）。
- 实现：生成区加「国际版 bili.im」模式（视频 aid/番剧 ep/空间 mid 类型选择，认 bilibili.tv 带语言前缀链接、BV/av、ep<id>、裸数字），结果进历史标注国际版（links.kind='intl'，aid 存 oid，target_url 存 bilibili.tv 页，无 bili2233/镜像派生）；国内视频生成时并行顺带尝试 aid 的 bili.im 版，成功才在结果卡展示、不进历史、失败不报错；粘贴 bilibili.tv 链接在任何模式自动走国际版；解析落地 bilibili.tv 视频/番剧/空间可一键跳生成区生成 bili.im，类型识别认国际版数字路径，解析历史去重改按完整短链防 bili.im 与国内同码撞车。

## 移除外部存储集成以便分享（2026-12-26）
- 用户要求：`移除外部存储集成，我要分享这个空间`（发布公开链接时系统拦截：「这个空间使用了不支持的外部存储服务」）。
- 排查：空间唯一的外部存储是封面图走 `ctx.blobs` 对象存储；生成/解析历史本就存在空间自带数据库（links / parse_history 表）。无 localStorage/IndexedDB/第三方存储 SDK。
- 改动：封面字节改存 links 表新列 cover_data（BLOB）+ cover_type（迁移 0005 重建表，旧 cover_blob_key 列删除，旧历史封面不迁移、重新生成即可恢复）；actions 删除全部 ctx.blobs 调用，toOut 把 cover_data 以 data URL 返回，前端不变。hdslb 封面下载时加 @672w_378h_1c.jpg 缩放，单图上限 512KB，超限放弃封面。
- 功能不变：视频/商业/国际版 bili.im 生成、解析、双域名+镜像展示、历史记录照旧。
