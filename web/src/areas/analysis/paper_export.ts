// 문항 리포트 · 출제 통계의 종이 한 벌: 장으로 나눈 공용 종이(paperSheet)를 만들어 [보기·인쇄] · [이미지로 저장](PNG 2배) · [PDF로 저장](A4, 공용 shared/ui/paper_pdf)이 같은 것을 쓴다(원장님 12-29 — 전에는 저장 그림을 다른 모양으로 따로 그렸다).
//   장 나누기: 화면 밖에 한 장으로 그려 높이를 잰 뒤 '그 외' 목록의 줄 사이 · 문항 줄 사이 · 총평 줄 사이에서 나눈다. 장마다 같은 머리 · 꼬리(쪽 번호) · 표 머리.
import { html, nothing, render, type TemplateResult } from "lit-html";
import { brandSettled } from "../../shared/core/brand";
import { krFontCss } from "../../shared/core/font_kr";
import { noPicText } from "../../shared/core/nopic";
import { download, pageImage, safeName } from "../../shared/core/pdf";
import { onlyHere } from "../../shared/core/route";
import { type PaperMeta, paperSheet } from "../../shared/ui/paper";
import { openPaperOne } from "../../shared/ui/paper_one";
import { errMsg, every, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import APP_CSS from "../../shared/styles/app.css?inline";
import PAPER_CSS from "../../shared/styles/paper.css?inline";
import ANA_CSS from "./analysis.css?inline";
import type { PaperPart } from "./paper_view";

const PAGE_W = 794, PAGE_H = 1123, SCALE = 2;
const sheet = (m: PaperMeta, body: TemplateResult, page: number, pages: number) => paperSheet(m, body, { page, pages, cls: "ana-paper" });

/** 화면 밖 자리에 그려 fn 을 부른 뒤 치운다(로고 · 글꼴을 다 받은 뒤 — 보기 창과 저장 그림이 같은 글꼴) */
async function onStage<T>(t: TemplateResult | TemplateResult[], fn: (el: HTMLElement, font: string) => T | Promise<T>): Promise<T> {
  await brandSettled();
  const font = await krFontCss(), stage = document.createElement("div");
  stage.className = "an-stage";
  document.body.appendChild(stage);
  try {
    render(t, stage);
    await Promise.all([...stage.querySelectorAll("img")].map((i) => i.decode().catch(() => undefined)));
    return await fn(stage, font);
  } finally { render("", stage); stage.remove(); }
}

/** 글 칸(줄바꿈 그대로 보이는 p)의 보이는 줄마다 첫 글자 자리 */
function lineStarts(p: HTMLElement): { at: number[]; h: number } {
  const node = [...p.childNodes].find((n) => n.nodeType === 3 && n.textContent), h = parseFloat(getComputedStyle(p).lineHeight), top = p.getBoundingClientRect().top;
  const at: number[] = Array.from({ length: Math.round(p.offsetHeight / h) }), r = document.createRange(), n = node?.textContent?.length ?? 0;
  for (let i = 0; i < n; i++) {
    r.setStart(node!, i); r.setEnd(node!, i + 1);
    const b = r.getBoundingClientRect(), k = Math.floor((b.top + b.height / 2 - top) / h);
    if (b.height && k < at.length) at[k] ??= i;
  }
  for (let k = at.length - 1; k >= 0; k--) at[k] ??= at[k + 1] ?? n;
  return { at, h };
}

/** 한 장으로 그린 종이를 재어 장마다의 몫으로 나눈다. 문항 줄은 쪼개지 않고, 총평은 남은 자리에 다 못 들면 다음 장으로(한 장보다 길면 줄 사이에서 이어짐) */
function split(root: HTMLElement, comment: string): PaperPart[] {
  const box = root.querySelector<HTMLElement>(".paper-b")!, room = box.clientHeight - 2, y0 = box.getBoundingClientRect().top;
  const y = (e: Element | null, side: "top" | "bottom") => (e ? e.getBoundingClientRect()[side] - y0 : 0);
  const trs = [...box.querySelectorAll(".rp-q tbody tr")], body = box.querySelector(".rp-body"), cm = box.querySelector(".rp-comment"), p = cm?.querySelector<HTMLElement>("p");
  const out: PaperPart[] = [], head = y(trs[0] ?? null, "top") - y(body, "top"), lines = [...box.querySelectorAll(".rp-rest .rl")];
  let used = 0, end = 0, from = 0, restFrom = 0, restTo = 0;
  const push = (to: number, text = "", more = false) => { out.push({ first: !out.length, rest: [restFrom, restTo], rows: [from, to], comment: text, more }); from = to; restFrom = restTo; };
  for (const l of lines) { // '그 외' 목록: end = 앞 줄의 아래(앞 줄과의 틈에는 다음 목록의 제목도 든다)
    const h = y(l, "bottom") - y(l, "top"), gap = y(l, "top") - end;
    if (used + gap + h > room) { push(0); used = y(l, "top") - y(l.closest(".rp-rest"), "top") + h; } else used += gap + h;
    end = y(l, "bottom"); restTo++;
  }
  used += y(trs[0] ?? null, "top") - end;
  trs.forEach((tr, i) => {
    const h = tr.getBoundingClientRect().height;
    if (used + h > room && (i > from || !i)) { push(i); used = head; }
    used += h;
  });
  if (!cm || !p) { push(trs.length); return out; }
  const { at, h } = lineStarts(p), frame = cm.getBoundingClientRect().bottom - y0 - y(body, "bottom") - p.offsetHeight; // 총평 상자의 여백 · 제목
  const fit = () => Math.floor((room - used - frame) / h);
  let k = 0;
  if (fit() < at.length && (fit() < 5 || frame + at.length * h <= room)) { push(trs.length); used = 0; }
  while (k < at.length) {
    const to = k + Math.max(1, fit());
    push(trs.length, comment.slice(at[k], at[to]), k > 0);
    k = to; used = 0;
  }
  return out;
}

/** 종이 한 벌(장마다 하나). body = 그 몫의 본문. 문항 표 · 총평이 없는 종이(출제 통계)는 '그 외' 목록만 나뉜다 */
export async function paperSet(m: PaperMeta, body: (part?: PaperPart) => TemplateResult, comment = ""): Promise<TemplateResult[]> {
  const parts = await onStage(sheet(m, body(), 1, 1), (el) => split(el, noPicText(comment).trim()));
  return parts.map((x, i) => sheet(m, body(x), i + 1, parts.length));
}

const shots = <T>(sheets: TemplateResult[], one: (cv: HTMLCanvasElement) => Promise<T>): Promise<T[]> => onStage(sheets, async (el, font) => {
  const css = APP_CSS + PAPER_CSS + ANA_CSS + font, out: T[] = [];
  for (const p of el.querySelectorAll<HTMLElement>(".paper")) {
    p.classList.add("shot"); // 화면에서 종이를 띄워 보이는 테두리만 뺌(인쇄와 같게)
    out.push(await one(await pageImage(p, css, PAGE_W, PAGE_H, SCALE)));
  }
  return out;
});
const pause = (ms: number) => new Promise<void>((res) => { every(ms, () => { res(); return false; }); });

/** 이미지로 저장: 장마다 PNG 하나(여러 장이면 이름 끝에 _1쪽 …). 돌려줌 = 장 수 */
export async function savePaperPng(sheets: TemplateResult[], base: string): Promise<number> {
  const png = await shots(sheets, async (cv) => {
    const b = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/png"));
    if (!b) throw new Error("그림을 만들지 못했습니다.");
    return new Uint8Array(await b.arrayBuffer());
  });
  for (const [i, b] of png.entries()) { if (i) await pause(400); download(b, safeName(`${base}${png.length > 1 ? `_${i + 1}쪽` : ""}.png`), "image/png"); }
  return png.length;
}

export interface PaperJob { title: string; info: string; base: string; sheets: () => Promise<TemplateResult[]> }
/** 머리의 [보기·인쇄](주 단추) · [PDF로 저장](pdf 를 줄 때만) · [이미지로 저장](문항 리포트 · 출제 통계가 같은 부품 — 어느 화면 머리든 이 차례, 총괄 12-31). head 의 primary 칸에 넣는다. why = 꺼진 까닭(본문 whyId 에 글로도), st.busy = 만드는 중 */
export function paperBtns(app: App, st: { busy: boolean }, job: (what: "보기" | "저장") => Promise<PaperJob | null>, why: string, whyId: string, off = !!why, pdf?: () => unknown): TemplateResult {
  const run = async (what: "보기" | "저장", f: (p: PaperJob, sheets: TemplateResult[]) => unknown) => {
    if (st.busy) return;
    const here = onlyHere(); // 종이를 만드는 사이(새로 받기 · 글꼴 · 그림) 다른 화면으로 옮겼으면 그 위에 종이 창을 열지 않는다. 저장은 끝까지
    st.busy = true; app.redraw();
    try { const p = await job(what), sheets = await p?.sheets(); if (p && sheets && (what === "저장" || here())) await f(p, sheets); } catch (e) { toast(errMsg(e), "bad"); } finally { st.busy = false; app.redraw(); }
  };
  const btn = (label: string, go: () => unknown, cls = "btn") => html`<button class=${cls} ?disabled=${st.busy || off} title=${why || nothing} aria-describedby=${why ? whyId : nothing} @click=${() => void go()}>${label}</button>`;
  return html`${btn("보기·인쇄", () => run("보기", (p, sheets) => openPaperOne({ title: p.title, label: p.info, pages: () => html`${sheets}`, file: p.base, css: krFontCss })), "btn pri")}
    ${pdf ? btn("PDF로 저장", pdf) : nothing}
    ${btn("이미지로 저장", () => run("저장", async (p, sheets) => { const n = await savePaperPng(sheets, p.base); toast(n > 1 ? `이미지 ${n}장을 저장했습니다.` : "이미지를 저장했습니다.", "ok"); }))}`;
}
