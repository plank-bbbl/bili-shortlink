<div align="center">

# 🔗 bili-shortlink

**B 站全域名短链生成与解析工具**

b23.tv · bili2233.cn · bili22/23/33.cn · bili.im

[![License: MIT](https://img.shields.io/github/license/plank-bbbl/bili-shortlink)](LICENSE)
[![Stars](https://img.shields.io/github/stars/plank-bbbl/bili-shortlink)](https://github.com/plank-bbbl/bili-shortlink/stargazers)
[![Last Commit](https://img.shields.io/github/last-commit/plank-bbbl/bili-shortlink)](https://github.com/plank-bbbl/bili-shortlink/commits)
[![TypeScript](https://img.shields.io/badge/TypeScript-React%2019-blue)](https://www.typescriptlang.org/)

</div>

---

粘贴视频链接、BV 号或任意 B 站短链，一键生成官方短链，或解析短链看完整跳转链。全部接口免登录、无签名。

## ✨ 功能

- 🎬 **视频短链** — BV / av / 视频链接 → b23.tv 分享短链 + 分享文案
- 🛒 **商业短链** — 会员购、活动页、直播、专栏等 `*.bilibili.com` 站内链接 → b23.tv
- 🌏 **国际版短链** — bilibili.tv 链接 → bili.im（接口逆向自 Bstation 国际版 APP）
- 🔁 **同码多域名** — 每条短链同时给出 b23.tv、bili2233.cn（微信版）、bili22/23/33.cn（镜像）版本
- 🔍 **短链解析** — 逐跳跟随重定向，展示完整跳转链、状态码与最终落地链接，自动识别类型
- 📱 **手机优先** — 移动端一屏操作，新结果置顶高亮，一键复制
- 🕘 **历史记录** — 生成/解析历史本地保存，可单删/清空

## 🚀 快速开始

本项目是 Muse TypeScript 空间源码。脱离 Muse 独立运行需要前置仓库 [muse-space-runtime](https://github.com/plank-bbbl/muse-space-runtime)（`@hatch/space-sdk` 兼容包 + 独立服务端）：

```bash
# 1. 拉前置环境和本仓库
git clone https://github.com/plank-bbbl/muse-space-runtime.git
git clone https://github.com/plank-bbbl/bili-shortlink.git

# 2. 把 @hatch/space-sdk 依赖换成前置仓库
cd bili-shortlink
#    编辑 package.json:
#    "@hatch/space-sdk": "file:/opt/hatch/skills/spaces/ts-runtime/dist/space-sdk.tgz"
#    改为:
#    "@hatch/space-sdk": "file:../muse-space-runtime"
bun install

# 3. 一条命令跑起来（自动编译前端 + 数据库迁移 + 起服务）
bun ../muse-space-runtime/bin/muse-space.ts dev . --port 3000
# → http://localhost:3000
```

> [!NOTE]
> 在 Muse 中导入本源码即可直接运行，无需前置仓库。独立运行时 `ctx.invalidateQueries()` 为 no-op，详见 [muse-space-runtime](https://github.com/plank-bbbl/muse-space-runtime) 的已知不兼容说明。

## 📖 接口说明

### 国内视频分享短链

```bash
curl -X POST 'https://api.bilibili.com/x/share/click' \
  -d 'buvid=cd960221&build=7915250&platform=web&share_channel=COPY&share_mode=3' \
  -d 'share_id=main.ugc-video-detail.0.0.pv&oid=<aid>'
# → data.content 中包含 https://b23.tv/xxxxxxx
```

### 商业 / 站内链接短链

同一个接口，换 `share_id`，`oid` 传完整站内链接：

```bash
curl -X POST 'https://api.bilibili.com/x/share/click' \
  -d 'buvid=cd960221&build=7915250&platform=web&share_channel=COPY&share_mode=3' \
  -d 'share_id=public.webview.0.0.pv&oid=https://mall.bilibili.com/'
# → https://b23.tv/xxxxxxx
```

> [!WARNING]
> `cm-cmt` / `cm-huahuo` 商业推广短链由广告主在高能建站 / 花火后台签发，没有公开生成接口，本工具生成不了。这类链接常被用于钓鱼跳转，解析时请留意最终落地域名。

### 国际版 bili.im 短链

逆向 Bstation 国际版 APP（`com.bstar.intl` 3.84.0）得到的分享接口：

```bash
curl -X POST 'https://app.biliintl.com/x/share/v1/click' \
  -d 'share_id=bstar-main.ugc-video-detail.0.0.pv&oid=<aid>' \
  -d 'feed_oid_type=0&share_channel=COPY&buvid=XY1234567890' \
  -d 'build=3840100&platform=android&mobi_app=bstar_a'
# → data.link = https://bili.im/xxxxxxx
```

| 类型 | share_id | oid |
| --- | --- | --- |
| UGC 视频 | `bstar-main.ugc-video-detail.0.0.pv` | aid |
| 番剧 | `bstar-main.pgc-video-detail.0.0.pv` | ep id |
| 用户空间 | `bstar-main.personal-space.0.0.pv` | mid |

> [!IMPORTANT]
> 带 `buvid` 时返回 `code` 仍是 `-400 Buvid required`，但 `data` 正常。判断成功看 `data.link`，别只看 `code`。内容不在国际版目录时 `code=-404`，`data.link` 退化为长链。

### 短链域名一览

| 域名 | 说明 | 生成方式 |
| --- | --- | --- |
| `b23.tv` | 国内主力短链 | 分享接口 |
| `bili2233.cn` | 微信分享版 | 同码换域名 |
| `bili22.cn` / `bili23.cn` / `bili33.cn` | 镜像域名 | 同码换域名 |
| `bili.im` | 国际版 Bstation | 国际版分享接口（另一套短码） |

## 🗂️ 项目结构

```
bili-shortlink/
├── client/          # 前端（React 19 + Tailwind CSS v4）
│   └── src/App.tsx  # 全部 UI：生成 / 解析 / 历史
├── server/          # 服务端 actions
│   └── src/
│       ├── actions.ts  # 生成 / 解析 / 历史的全部业务逻辑
│       └── schema.ts   # Drizzle 表定义
├── drizzle/         # SQLite 迁移
├── DATA-PLAN.md     # 接口实测记录与设计说明
└── LICENSE          # MIT
```

## 🤝 参与贡献

欢迎 Issue 和 Pull Request。提交前请确保：

- [ ] 改动在手机视口下可用
- [ ] 接口参数变更附实测结果
- [ ] 不引入任何账号凭据或密钥

## 📄 开源协议

[MIT License](LICENSE) © 2026 鈴木

---

<div align="center">

如果这个项目对你有帮助，点个 ⭐ Star 吧

</div>
