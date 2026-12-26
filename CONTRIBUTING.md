# 参与贡献

感谢你愿意改进 bili-shortlink。

## 开发环境

本项目是 Muse 空间源码。脱离 Muse 独立运行需要前置仓库
[muse-space-runtime](https://github.com/plank-bbbl/muse-space-runtime)，
按 README「快速开始」三步即可在本地编译启动。

## 提交前检查

- `bun run typecheck` 通过；
- 改动接口相关代码时，实测一次真实生成/解析（视频、商业、国际版至少各一条），
  并在 PR 描述里贴结果；
- 不要把任何 cookie、SESSDATA、API 密钥提交进仓库。

## 接口说明

- 国内短链：`POST https://api.bilibili.com/x/share/click`；
- 国际版 bili.im：`POST https://app.biliintl.com/x/share/v1/click`
  （注意 code 返回 -400 但 data 有效的怪癖，见 README）；
- `cm-cmt` / `cm-huahuo` 是广告主后台短链，无公开生成接口，
  不要尝试绕过，也不要在 Issue 里贴可疑的 cm-cmt 链接（可能是钓鱼）。

## 贡献者

- [鈴木](https://github.com/plank-bbbl) — 作者
- [Muse](https://github.com/museonplank) — 贡献者
