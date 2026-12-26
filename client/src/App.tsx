import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type Link = ApiResponse<typeof api, "listHistory">["links"][number];
type GenerateResult = ApiResponse<typeof api, "generate">;
type Parse = ApiResponse<typeof api, "listParseHistory">["parses"][number];
type ParseResult = ApiResponse<typeof api, "parseShortLink">;
type Hop = Parse["chain"][number];

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  }
}

function domainLabel(url: string): string {
  if (url.includes("bili.im")) return "bili.im 国际版";
  if (url.includes("bili2233.cn")) return "bili2233.cn 微信版";
  if (url.includes("bili22.cn")) return "bili22.cn 镜像";
  if (url.includes("bili23.cn")) return "bili23.cn 镜像";
  if (url.includes("bili33.cn")) return "bili33.cn 镜像";
  return "b23.tv 版";
}

// 解析落地到 bilibili.tv 视频/番剧/空间时，可一键生成 bili.im。
function isIntlTargetUrl(url: string): boolean {
  return /(?:www\.|m\.)?bilibili\.tv\/(?:[a-z]{2}\/)?(?:video|play|space|episode)\//i.test(url);
}

function intlKindLabel(link: Link): string {
  if (link.intlType === "pgc") return "国际版·番剧";
  if (link.intlType === "space") return "国际版·空间";
  return "国际版·视频";
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"generate" | "parse">("generate");
  const [genMode, setGenMode] = useState<"video" | "site" | "intl">("video");
  const [intlType, setIntlType] = useState<"video" | "pgc" | "space">("video");
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState("");
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [parseInput, setParseInput] = useState("");
  const [parseInputError, setParseInputError] = useState("");
  const [parseResult, setParseResult] = useState<ParseResult | null>(null);
  const [notice, setNotice] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmClearParse, setConfirmClearParse] = useState(false);
  const [expandedParseId, setExpandedParseId] = useState<number | null>(null);

  const history = useQuery({
    queryKey: ["history"],
    queryFn: () => api.listHistory({}),
  });
  const parseHistory = useQuery({
    queryKey: ["parseHistory"],
    queryFn: () => api.listParseHistory({}),
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["history"] });
  const invalidateParse = () => queryClient.invalidateQueries({ queryKey: ["parseHistory"] });

  const generate = useMutation({
    mutationFn: (vars: {
      value: string;
      mode: "video" | "site" | "intl";
      intlType?: "video" | "pgc" | "space";
    }) => api.generate({ input: vars.value, mode: vars.mode, intlType: vars.intlType }),
    onSuccess: (data) => {
      setResult(data);
      if (data.ok) setNotice("");
    },
    onError: () => {
      setResult({
        ok: false,
        message: "请求没发出去，检查网络后再试一次。",
        fallbackUrl: null,
        link: null,
      });
    },
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: number) => api.deleteHistory({ id }),
    onError: () => setNotice("删除失败，再试一次。"),
    onSettled: invalidate,
  });

  const clear = useMutation({
    mutationFn: () => api.clearHistory({}),
    onSuccess: () => {
      setConfirmClear(false);
      setNotice("历史已清空。");
    },
    onError: () => setNotice("清空失败，再试一次。"),
    onSettled: invalidate,
  });

  const parse = useMutation({
    mutationFn: (value: string) => api.parseShortLink({ input: value }),
    onSuccess: (data) => {
      setParseResult(data);
      if (data.ok) setNotice("");
    },
    onError: () => {
      setParseResult({
        ok: false,
        message: "请求没发出去，检查网络后再试一次。",
        finalUrl: null,
        chain: [],
        parse: null,
      });
    },
    onSettled: invalidateParse,
  });

  const removeParse = useMutation({
    mutationFn: (id: number) => api.deleteParseHistory({ id }),
    onError: () => setNotice("删除失败，再试一次。"),
    onSettled: invalidateParse,
  });

  const clearParse = useMutation({
    mutationFn: () => api.clearParseHistory({}),
    onSuccess: () => {
      setConfirmClearParse(false);
      setNotice("解析历史已清空。");
    },
    onError: () => setNotice("清空失败，再试一次。"),
    onSettled: invalidateParse,
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const value = input.trim();
    if (!value) {
      setInputError(
        genMode === "site"
          ? "先粘贴 *.bilibili.com 站内链接。"
          : genMode === "intl"
            ? "先粘贴 bilibili.tv 链接，或填 aid/ep/mid。"
            : "先粘贴视频链接、BV 号或 av 号。",
      );
      return;
    }
    setInputError("");
    if (/(?:https?:\/\/)?(?:www\.)?bili\.im\/[0-9A-Za-z_-]+/i.test(value)) {
      setTab("parse");
      setParseInput(value);
      setParseInputError("");
      setNotice("这已经是 bili.im 国际版短链了，已帮你切过来解析它跳到哪。");
      parse.mutate(value);
      return;
    }
    generate.mutate({ value, mode: genMode, intlType });
  };

  const onParseSubmit = (e: FormEvent) => {
    e.preventDefault();
    const value = parseInput.trim();
    if (!value) {
      setParseInputError("先粘贴短链（b23.tv / bili2233.cn / 镜像域名 / bili.im）或短码。");
      return;
    }
    setParseInputError("");
    parse.mutate(value);
  };

  const pasteInto = async (setter: (v: string) => void, clearError: () => void) => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        setter(text.trim());
        clearError();
      } else {
        setNotice("剪贴板是空的。");
      }
    } catch {
      setNotice("读不到剪贴板，长按输入框手动粘贴。");
    }
  };

  const copy = async (text: string, label: string) => {
    setNotice((await copyText(text)) ? `${label}已复制。` : "复制失败，长按文字手动复制。");
  };

  const generateFromVideo = (bvid: string) => {
    setTab("generate");
    setGenMode("video");
    setInput(bvid);
    setInputError("");
    generate.mutate({ value: bvid, mode: "video" });
  };

  const generateIntlFromUrl = (url: string) => {
    setTab("generate");
    setGenMode("intl");
    setInput(url);
    setInputError("");
    generate.mutate({ value: url, mode: "intl", intlType });
  };

  const links = history.data?.links ?? [];
  const parses = parseHistory.data?.parses ?? [];
  const latest = result?.ok ? result.link : null;
  const latestParse = parseResult?.ok ? parseResult.parse : null;

  return (
    <div className="min-h-dvh-safe bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-xl px-4 pb-32">
        <section className="pt-3">
          <h1 className="text-xl font-bold">
            B站短链 <span className="text-[var(--accent)]">b23.tv</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--dim)]">
            生成视频分享短链、商业/站内链接短链和国际版 bili.im 短链：国内每条同时给 b23.tv 版、同码 bili2233.cn 微信版和镜像域名版，视频还会顺带尝试 bili.im 版；也能解析任意短链看它最终跳到哪。
          </p>

          <div
            role="tablist"
            aria-label="功能切换"
            className="mt-4 flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "generate"}
              onClick={() => setTab("generate")}
              className={`flex-1 rounded-full px-4 py-2 text-base font-bold ${
                tab === "generate" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"
              }`}
            >
              生成短链
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "parse"}
              onClick={() => setTab("parse")}
              className={`flex-1 rounded-full px-4 py-2 text-base font-bold ${
                tab === "parse" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"
              }`}
            >
              解析短链
            </button>
          </div>

          {notice && (
            <p role="status" className="mt-3 text-sm text-[var(--blue)]">
              {notice}
            </p>
          )}
        </section>

        {tab === "generate" && (
          <>
            <section>
              <div
                role="group"
                aria-label="短链类型"
                className="mt-4 flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-1"
              >
                <button
                  type="button"
                  aria-pressed={genMode === "video"}
                  onClick={() => setGenMode("video")}
                  className={`flex-1 rounded-full px-2 py-1.5 text-sm font-bold ${
                    genMode === "video" ? "bg-[var(--blue)] text-white" : "text-[var(--dim)]"
                  }`}
                >
                  视频短链
                </button>
                <button
                  type="button"
                  aria-pressed={genMode === "site"}
                  onClick={() => setGenMode("site")}
                  className={`flex-1 rounded-full px-2 py-1.5 text-sm font-bold ${
                    genMode === "site" ? "bg-[var(--blue)] text-white" : "text-[var(--dim)]"
                  }`}
                >
                  商业·站内
                </button>
                <button
                  type="button"
                  aria-pressed={genMode === "intl"}
                  onClick={() => setGenMode("intl")}
                  className={`flex-1 rounded-full px-2 py-1.5 text-sm font-bold ${
                    genMode === "intl" ? "bg-[var(--blue)] text-white" : "text-[var(--dim)]"
                  }`}
                >
                  国际版 bili.im
                </button>
              </div>
              {genMode === "intl" && (
                <div role="group" aria-label="国际版内容类型" className="mt-2.5 flex gap-1.5">
                  {(
                    [
                      { value: "video", label: "视频 aid" },
                      { value: "pgc", label: "番剧 ep" },
                      { value: "space", label: "空间 mid" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      aria-pressed={intlType === item.value}
                      onClick={() => setIntlType(item.value)}
                      className={`rounded-full border px-3.5 py-1 text-sm font-bold ${
                        intlType === item.value
                          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-2 text-xs leading-relaxed text-[var(--dim)]">
                {genMode === "site"
                  ? "粘贴会员购、活动页、直播、番剧、专栏、动态、空间等 *.bilibili.com 链接，生成商业短链。外站链接不支持。"
                  : genMode === "intl"
                    ? "粘贴 bilibili.tv 链接（视频、番剧、空间，带 /en/ 等语言前缀都认），或直接填 aid/ep/mid 并选好上面的类型，生成国际版 bili.im 短链。BV 号/av 号也可以。"
                    : "视频链接、BV 号、av 号、b23.tv / bili2233.cn / 镜像域名短链都行，生成后顺带尝试国际版 bili.im 版；站内非视频链接自动走商业短链，bilibili.tv 链接自动走国际版。"}
              </p>
              <form onSubmit={onSubmit} className="mt-3">
                <label htmlFor="video-input" className="sr-only">
                  {genMode === "site"
                    ? "站内链接"
                    : genMode === "intl"
                      ? "bilibili.tv 链接或 aid/ep/mid"
                      : "视频链接或 BV 号"}
                </label>
                <textarea
                  id="video-input"
                  {...FIELDS.generate.input}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    genMode === "site"
                      ? "例如 https://mall.bilibili.com/ 或活动页、直播间、专栏链接"
                      : genMode === "intl"
                        ? "例如 https://www.bilibili.tv/en/video/200000000，或直接填 aid/ep/mid"
                        : "例如 BV1xx411c7mD、av170001、视频链接或 b23.tv / 镜像域名短链"
                  }
                  rows={2}
                  className="w-full resize-none rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-base outline-none focus:border-[var(--accent)]"
                />
                {inputError && (
                  <p role="alert" className="mt-1 text-sm text-[var(--accent-strong)]">
                    {inputError}
                  </p>
                )}
                <div className="mt-3 flex gap-2">
                  <button
                    type="submit"
                    disabled={generate.isPending}
                    className="flex-1 rounded-full bg-[var(--accent)] px-5 py-3 text-base font-bold text-[var(--on-accent)] disabled:opacity-60"
                  >
                    {generate.isPending
                      ? "生成中…"
                      : genMode === "site"
                        ? "生成商业短链"
                        : genMode === "intl"
                          ? "生成 bili.im 短链"
                          : "生成短链"}
                  </button>
                  <button
                    type="button"
                    onClick={() => pasteInto(setInput, () => setInputError(""))}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-3 text-base font-medium"
                  >
                    粘贴
                  </button>
                  {input && (
                    <button
                      type="button"
                      onClick={() => {
                        setInput("");
                        setInputError("");
                      }}
                      className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-base font-medium"
                    >
                      清空
                    </button>
                  )}
                </div>
              </form>

              {result && !result.ok && (
                <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                  <p role="alert" className="text-sm leading-relaxed">
                    {result.message}
                  </p>
                  {result.fallbackUrl && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-base font-bold break-all">{result.fallbackUrl}</span>
                      <button
                        type="button"
                        onClick={() => copy(result.fallbackUrl ?? "", "兜底链接")}
                        className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-sm font-bold text-[var(--on-accent)]"
                      >
                        复制
                      </button>
                    </div>
                  )}
                  {result.fallbackUrl?.includes("b23.tv/") && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-base font-bold break-all">
                        {result.fallbackUrl.replace("b23.tv/", "bili2233.cn/")}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          copy(
                            (result.fallbackUrl ?? "").replace("b23.tv/", "bili2233.cn/"),
                            "bili2233.cn 兜底链接",
                          )
                        }
                        className="rounded-full border border-[var(--border)] px-4 py-1.5 text-sm font-medium"
                      >
                        复制微信版
                      </button>
                    </div>
                  )}
                </div>
              )}

              {latest && (
                <article className="mt-4 overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
                  {latest.coverUrl && (
                    <img
                      src={latest.coverUrl}
                      alt={latest.title ? `${latest.title} 的封面` : "视频封面"}
                      className="aspect-video w-full object-cover"
                    />
                  )}
                  <div className="p-4">
                    <span className="inline-block rounded-full bg-[var(--blue)] px-2.5 py-0.5 text-xs font-bold text-white">
                      {latest.kind === "site"
                        ? "商业·站内链接"
                        : latest.kind === "intl"
                          ? intlKindLabel(latest)
                          : "视频"}
                    </span>
                    {latest.title && (
                      <h2 className="mt-2 text-base font-bold leading-snug">{latest.title}</h2>
                    )}
                    <p className="mt-1 font-mono text-xs break-all text-[var(--dim)]">
                      {latest.kind === "video"
                        ? `${latest.bvid ?? ""}${latest.aid ? ` · av${latest.aid}` : ""}`
                        : (latest.targetUrl ?? latest.input)}
                    </p>
                    <div className="mt-3 space-y-2.5">
                      {(latest.kind === "intl"
                        ? [{ url: latest.shortUrl, label: "bili.im 国际版" }]
                        : [
                            { url: latest.shortUrl, label: "b23.tv 版" },
                            { url: latest.shortUrl2233, label: "bili2233.cn 微信版" },
                          ]
                      ).map((item) => (
                        <div key={item.label}>
                          <p className="text-xs font-bold text-[var(--dim)]">{item.label}</p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2">
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-mono text-xl font-bold break-all text-[var(--accent-strong)]"
                          >
                            {item.url.replace("https://", "")}
                          </a>
                          <button
                            type="button"
                            aria-label={`复制${item.label}短链 ${item.url}`}
                            onClick={() => copy(item.url, `${item.label}短链`)}
                            className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-sm font-bold text-[var(--on-accent)]"
                          >
                            复制
                          </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    {latest.mirrors.length > 0 && (
                    <details className="mt-3">
                      <summary className="cursor-pointer text-xs font-bold text-[var(--dim)]">
                        镜像域名（同码可用）
                      </summary>
                      <ul className="mt-2 space-y-1.5">
                        {latest.mirrors.map((m) => (
                          <li key={m.host} className="flex flex-wrap items-center gap-2">
                            <a
                              href={m.url}
                              target="_blank"
                              rel="noreferrer"
                              className="font-mono text-sm font-bold break-all text-[var(--blue)]"
                            >
                              {m.url.replace("https://", "")}
                            </a>
                            <button
                              type="button"
                              aria-label={`复制镜像域名短链 ${m.url}`}
                              onClick={() => copy(m.url, `${m.host} 镜像短链`)}
                              className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium"
                            >
                              复制
                            </button>
                          </li>
                        ))}
                      </ul>
                    </details>
                    )}
                    {latest.shareText !== latest.shortUrl && (
                      <div className="mt-4 rounded-lg bg-[var(--bg)] p-3">
                        <p className="text-sm leading-relaxed break-all">{latest.shareText}</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => copy(latest.shareText, "分享文案")}
                            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-sm font-medium"
                          >
                            复制分享文案
                          </button>
                          {latest.kind !== "intl" && (
                            <button
                              type="button"
                              onClick={() => copy(latest.shareText2233, "bili2233 版文案")}
                              className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-sm font-medium"
                            >
                              复制 bili2233 版文案
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                    {latest.kind === "video" && result?.intl && (
                      <div className="mt-4 rounded-lg bg-[var(--bg)] p-3">
                        <p className="text-xs font-bold text-[var(--dim)]">
                          国际版 bili.im 版（这个视频也在国际版目录）
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <a
                            href={result.intl.shortUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="font-mono text-lg font-bold break-all text-[var(--blue)]"
                          >
                            {result.intl.shortUrl.replace("https://", "")}
                          </a>
                          <button
                            type="button"
                            aria-label={`复制 bili.im 国际版短链 ${result.intl.shortUrl}`}
                            onClick={() => copy(result.intl?.shortUrl ?? "", "bili.im 国际版短链")}
                            className="rounded-full bg-[var(--blue)] px-4 py-1.5 text-sm font-bold text-white"
                          >
                            复制
                          </button>
                          {result.intl.shareText !== result.intl.shortUrl && (
                            <button
                              type="button"
                              onClick={() => copy(result.intl?.shareText ?? "", "国际版分享文案")}
                              className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-1.5 text-sm font-medium"
                            >
                              复制国际版文案
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              )}
            </section>

            <section className="mt-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">生成历史</h2>
                {links.length > 0 &&
                  (confirmClear ? (
                    <span className="flex items-center gap-2 text-sm">
                      确定清空？
                      <button
                        type="button"
                        onClick={() => clear.mutate()}
                        disabled={clear.isPending}
                        className="rounded-full bg-[var(--accent)] px-3 py-1 font-bold text-[var(--on-accent)] disabled:opacity-60"
                      >
                        清空
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1"
                      >
                        取消
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="text-sm text-[var(--dim)]"
                    >
                      清空历史
                    </button>
                  ))}
              </div>

              {history.isPending && <p className="mt-3 text-sm text-[var(--dim)]">加载中…</p>}
              {history.error && (
                <p className="mt-3 text-sm text-[var(--accent-strong)]">
                  历史没加载出来。
                  <button type="button" onClick={() => history.refetch()} className="ml-2 underline">
                    重试
                  </button>
                </p>
              )}
              {!history.isPending && !history.error && links.length === 0 && (
                <p className="mt-3 text-sm text-[var(--dim)]">还没有生成记录，生成一条就会出现在这里。</p>
              )}

              <ul className="mt-2 space-y-1.5">
                {links.map((link) => (
                  <HistoryItem
                    key={link.id}
                    link={link}
                    onCopy={copy}
                    onDelete={() => remove.mutate(link.id)}
                    deleting={remove.isPending}
                  />
                ))}
              </ul>
            </section>
          </>
        )}

        {tab === "parse" && (
          <>
            <section>
              <form onSubmit={onParseSubmit} className="mt-4">
                <label htmlFor="parse-input" className="sr-only">
                  短链或短码（b23.tv / bili2233.cn / 镜像域名 / bili.im）
                </label>
                <textarea
                  id="parse-input"
                  {...FIELDS.parseShortLink.input}
                  value={parseInput}
                  onChange={(e) => setParseInput(e.target.value)}
                  placeholder="粘贴任意短链：b23.tv、bili2233.cn、bili22.cn 等镜像域名、bili.im 国际版，或裸短码"
                  rows={2}
                  className="w-full resize-none rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-base outline-none focus:border-[var(--accent)]"
                />
                {parseInputError && (
                  <p role="alert" className="mt-1 text-sm text-[var(--accent-strong)]">
                    {parseInputError}
                  </p>
                )}
                <div className="mt-3 flex gap-2">
                  <button
                    type="submit"
                    disabled={parse.isPending}
                    className="flex-1 rounded-full bg-[var(--accent)] px-5 py-3 text-base font-bold text-[var(--on-accent)] disabled:opacity-60"
                  >
                    {parse.isPending ? "解析中…" : "解析短链"}
                  </button>
                  <button
                    type="button"
                    onClick={() => pasteInto(setParseInput, () => setParseInputError(""))}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-5 py-3 text-base font-medium"
                  >
                    粘贴
                  </button>
                  {parseInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setParseInput("");
                        setParseInputError("");
                      }}
                      className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-base font-medium"
                    >
                      清空
                    </button>
                  )}
                </div>
              </form>

              {parseResult && !parseResult.ok && (
                <div className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                  <p role="alert" className="text-sm leading-relaxed break-all">
                    {parseResult.message}
                  </p>
                  {parseResult.chain.length > 0 && (
                    <>
                      <h3 className="mt-4 text-sm font-bold">跳转链（停在最后一跳）</h3>
                      <ChainList chain={parseResult.chain} />
                    </>
                  )}
                </div>
              )}

              {latestParse && (
                <article className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[var(--accent)] px-3 py-1 text-sm font-bold text-[var(--on-accent)]">
                      {latestParse.linkType}
                    </span>
                    {latestParse.typeDetail && (
                      <span className="text-sm text-[var(--dim)]">{latestParse.typeDetail}</span>
                    )}
                  </div>
                  <div className="mt-2.5 space-y-1.5">
                    {latestParse.variants.slice(0, 2).map((v) => (
                      <div key={v.host}>
                        <p className="text-xs font-bold text-[var(--dim)]">{v.label}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold break-all text-[var(--accent-strong)]">
                          {v.url.replace("https://", "")}
                        </span>
                        <button
                          type="button"
                          aria-label={`复制${v.label}短链 ${v.url}`}
                          onClick={() => copy(v.url, `${v.label}短链`)}
                          className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium"
                        >
                          复制
                        </button>
                        </div>
                      </div>
                    ))}
                    {latestParse.variants.length > 2 && (
                      <details>
                        <summary className="cursor-pointer text-xs font-bold text-[var(--dim)]">
                          镜像域名（同码可用）
                        </summary>
                        <ul className="mt-1.5 space-y-1.5">
                          {latestParse.variants.slice(2).map((v) => (
                            <li key={v.host} className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm font-bold break-all text-[var(--blue)]">
                                {v.url.replace("https://", "")}
                              </span>
                              <button
                                type="button"
                                aria-label={`复制${v.label}短链 ${v.url}`}
                                onClick={() => copy(v.url, `${v.label}短链`)}
                                className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium"
                              >
                                复制
                              </button>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>

                  {parseResult?.message && (
                    <p role="status" className="mt-3 text-sm leading-relaxed text-[var(--accent-strong)]">
                      {parseResult.message}
                    </p>
                  )}
                  <h3 className="mt-4 text-sm font-bold">最终落地链接</h3>
                  <p className="mt-1 font-mono text-sm leading-relaxed break-all">{latestParse.finalUrl}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => copy(latestParse.finalUrl, "最终链接")}
                      className="rounded-full bg-[var(--accent)] px-4 py-1.5 text-sm font-bold text-[var(--on-accent)]"
                    >
                      复制最终链接
                    </button>
                    {/^https?:\/\//.test(latestParse.finalUrl) && (
                      <a
                        href={latestParse.finalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-[var(--border)] px-4 py-1.5 text-sm font-medium leading-6"
                      >
                        打开落地页
                      </a>
                    )}
                    {latestParse.bvid && (
                      <button
                        type="button"
                        onClick={() => generateFromVideo(latestParse.bvid ?? "")}
                        className="rounded-full border border-[var(--border)] px-4 py-1.5 text-sm font-medium"
                      >
                        用这个视频生成短链
                      </button>
                    )}
                    {isIntlTargetUrl(latestParse.finalUrl) && (
                      <button
                        type="button"
                        onClick={() => generateIntlFromUrl(latestParse.finalUrl)}
                        className="rounded-full border border-[var(--border)] px-4 py-1.5 text-sm font-medium"
                      >
                        生成 bili.im 国际版
                      </button>
                    )}
                  </div>

                  <h3 className="mt-5 text-sm font-bold">跳转链（共 {latestParse.chain.length} 跳）</h3>
                  <ChainList chain={latestParse.chain} />
                </article>
              )}
            </section>

            <section className="mt-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold">解析历史</h2>
                {parses.length > 0 &&
                  (confirmClearParse ? (
                    <span className="flex items-center gap-2 text-sm">
                      确定清空？
                      <button
                        type="button"
                        onClick={() => clearParse.mutate()}
                        disabled={clearParse.isPending}
                        className="rounded-full bg-[var(--accent)] px-3 py-1 font-bold text-[var(--on-accent)] disabled:opacity-60"
                      >
                        清空
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearParse(false)}
                        className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1"
                      >
                        取消
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearParse(true)}
                      className="text-sm text-[var(--dim)]"
                    >
                      清空历史
                    </button>
                  ))}
              </div>

              {parseHistory.isPending && <p className="mt-3 text-sm text-[var(--dim)]">加载中…</p>}
              {parseHistory.error && (
                <p className="mt-3 text-sm text-[var(--accent-strong)]">
                  历史没加载出来。
                  <button type="button" onClick={() => parseHistory.refetch()} className="ml-2 underline">
                    重试
                  </button>
                </p>
              )}
              {!parseHistory.isPending && !parseHistory.error && parses.length === 0 && (
                <p className="mt-3 text-sm text-[var(--dim)]">还没有解析记录，解析一条就会出现在这里。</p>
              )}

              <ul className="mt-2 space-y-1.5">
                {parses.map((item) => (
                  <ParseHistoryItem
                    key={item.id}
                    item={item}
                    expanded={expandedParseId === item.id}
                    onToggle={() => setExpandedParseId(expandedParseId === item.id ? null : item.id)}
                    onCopy={copy}
                    onDelete={() => removeParse.mutate(item.id)}
                    deleting={removeParse.isPending}
                    onGenerate={generateFromVideo}
                    onGenerateIntl={generateIntlFromUrl}
                  />
                ))}
              </ul>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function ChainList({ chain }: { chain: Hop[] }) {
  return (
    <ol className="mt-2 space-y-2">
      {chain.map((hop, i) => (
        <li key={`${i}-${hop.url}`} className="flex gap-2.5">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg)] text-xs font-bold text-[var(--dim)]">
            {i + 1}
          </span>
          <div className="min-w-0 flex-1">
            <span
              className={`inline-block rounded px-1.5 py-0.5 font-mono text-xs font-bold ${
                hop.status === 0 || hop.status >= 400
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "bg-[var(--bg)] text-[var(--blue)]"
              }`}
            >
              {hop.status === 0 ? "失败" : hop.status}
            </span>
            <p className="mt-1 font-mono text-xs leading-relaxed break-all">{hop.url}</p>
            {hop.error && <p className="mt-0.5 text-xs text-[var(--accent-strong)]">{hop.error}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

function HistoryItem({
  link,
  onCopy,
  onDelete,
  deleting,
}: {
  link: Link;
  onCopy: (text: string, label: string) => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  return (
    <li className="flex gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-2.5">
      {link.coverUrl && (
        <img
          src={link.coverUrl}
          alt={link.title ? `${link.title} 的封面` : "视频封面"}
          className="h-14 w-24 shrink-0 rounded-lg object-cover"
        />
      )}
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <span className="shrink-0 rounded-full bg-[var(--blue)] px-2 py-0.5 text-xs font-bold text-white">
            {link.kind === "site" ? "商业" : link.kind === "intl" ? intlKindLabel(link) : "视频"}
          </span>
          <span className="truncate">
            {link.title ??
              (link.kind === "video"
                ? (link.bvid ?? (link.aid ? `av${link.aid}` : link.input))
                : (link.targetUrl ?? link.input))}
          </span>
        </p>
        <a
          href={link.shortUrl}
          target="_blank"
          rel="noreferrer"
          className="block font-mono text-sm font-bold break-all text-[var(--accent-strong)]"
        >
          {link.shortUrl.replace("https://", "")}
        </a>
        {link.kind !== "intl" && (
          <a
            href={link.shortUrl2233}
            target="_blank"
            rel="noreferrer"
            className="block font-mono text-sm font-bold break-all text-[var(--blue)]"
          >
            {link.shortUrl2233.replace("https://", "")}
            <span className="ml-1.5 font-sans text-xs font-medium text-[var(--dim)]">微信版</span>
          </a>
        )}
        <p className="text-xs text-[var(--dim)]">{formatTime(link.createdAt)}</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <button
            type="button"
            aria-label={
              link.kind === "intl"
                ? `复制 bili.im 国际版短链 ${link.shortUrl}`
                : `复制 b23.tv 版短链 ${link.shortUrl}`
            }
            onClick={() =>
              onCopy(link.shortUrl, link.kind === "intl" ? "bili.im 国际版短链" : "b23.tv 版短链")
            }
            className="rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)]"
          >
            {link.kind === "intl" ? "复制 bili.im" : "复制 b23 版"}
          </button>
          {link.kind !== "intl" && (
            <button
              type="button"
              aria-label={`复制 bili2233.cn 微信版短链 ${link.shortUrl2233}`}
              onClick={() => onCopy(link.shortUrl2233, "bili2233.cn 微信版短链")}
              className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium"
            >
              复制微信版
            </button>
          )}
          {link.shareText !== link.shortUrl && (
            <button
              type="button"
              aria-label={`复制分享文案 ${link.title ?? link.shortUrl}`}
              onClick={() => onCopy(link.shareText, "分享文案")}
              className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium"
            >
              复制文案
            </button>
          )}
          {link.kind !== "intl" && link.shareText2233 !== link.shortUrl2233 && (
            <button
              type="button"
              aria-label={`复制 bili2233 版文案 ${link.title ?? link.shortUrl2233}`}
              onClick={() => onCopy(link.shareText2233, "bili2233 版文案")}
              className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium"
            >
              复制微信版文案
            </button>
          )}
          <button
            type="button"
            aria-label={`删除历史 ${link.title ?? link.shortUrl}`}
            onClick={onDelete}
            disabled={deleting}
            className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--dim)] disabled:opacity-60"
          >
            删除
          </button>
        </div>
      </div>
    </li>
  );
}

function ParseHistoryItem({
  item,
  expanded,
  onToggle,
  onCopy,
  onDelete,
  deleting,
  onGenerate,
  onGenerateIntl,
}: {
  item: Parse;
  expanded: boolean;
  onToggle: () => void;
  onCopy: (text: string, label: string) => void;
  onDelete: () => void;
  deleting: boolean;
  onGenerate: (bvid: string) => void;
  onGenerateIntl: (url: string) => void;
}) {
  return (
    <li className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-xs font-bold text-[var(--on-accent)]">
          {item.linkType}
        </span>
        <span className="font-mono text-sm font-bold break-all text-[var(--accent-strong)]">
          {item.shortUrl.replace("https://", "")}
        </span>
        <span className="text-xs text-[var(--dim)]">{formatTime(item.createdAt)}</span>
      </div>
      {item.altShortUrl !== item.shortUrl && (
        <p className="mt-1 font-mono text-xs break-all text-[var(--blue)]">
          {item.altShortUrl.replace("https://", "")}
          <span className="ml-1.5 font-sans font-medium text-[var(--dim)]">
            {domainLabel(item.altShortUrl)}
          </span>
        </p>
      )}
      <p className="mt-1.5 font-mono text-xs leading-relaxed break-all">{item.finalUrl}</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button
          type="button"
          aria-label={`复制最终链接 ${item.shortUrl}`}
          onClick={() => onCopy(item.finalUrl, "最终链接")}
          className="rounded-full bg-[var(--accent)] px-3 py-1 text-xs font-bold text-[var(--on-accent)]"
        >
          复制最终链接
        </button>
        {item.altShortUrl !== item.shortUrl && (
          <button
            type="button"
            aria-label={`复制${domainLabel(item.altShortUrl)}短链 ${item.altShortUrl}`}
            onClick={() => onCopy(item.altShortUrl, `${domainLabel(item.altShortUrl)}短链`)}
            className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium"
          >
            复制{domainLabel(item.altShortUrl)}
          </button>
        )}
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={`${expanded ? "收起" : "展开"}跳转链 ${item.shortUrl}`}
          onClick={onToggle}
          className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium"
        >
          {expanded ? "收起跳转链" : `跳转链 ${item.chain.length} 跳`}
        </button>
        {item.bvid && (
          <button
            type="button"
            aria-label={`用这个视频生成短链 ${item.bvid}`}
            onClick={() => onGenerate(item.bvid ?? "")}
            className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium"
          >
            生成短链
          </button>
        )}
        {isIntlTargetUrl(item.finalUrl) && (
          <button
            type="button"
            aria-label={`生成 bili.im 国际版短链 ${item.finalUrl}`}
            onClick={() => onGenerateIntl(item.finalUrl)}
            className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium"
          >
            生成 bili.im
          </button>
        )}
        <button
          type="button"
          aria-label={`删除解析历史 ${item.shortUrl}`}
          onClick={onDelete}
          disabled={deleting}
          className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-medium text-[var(--dim)] disabled:opacity-60"
        >
          删除
        </button>
      </div>
      {expanded && <ChainList chain={item.chain} />}
    </li>
  );
}
