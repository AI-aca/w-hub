// 출력물 공용 틀(docs/화면_기준.md 4-8 '출력물'). 성적표·리포트·분석표처럼 종이로 나가는 것은 이 틀을 쓴다.
//   paperSheet: 종이 한 장 = 머리(그 작업공간의 출력물 로고 · 기관 이름 · 제목 · 한 줄 정보) + 본문(부르는 쪽) + 꼬리(만든 날 · 쪽 · 작업공간 이름)
//   printPapers: 넘긴 종이들만 인쇄(화면의 목록·창은 인쇄에 나오지 않음). 쪽 나누기·표 머리 되풀이·여백은 paper.css 한곳
//   chart*(chart.ts, CSS 없이 — 원본 대조 시험이 브라우저 없이 불러 씀): 차트 색 차례(--chart-1..6 남색·금색·…), 흑백 인쇄에서도 구별(밝기 + 선 모양·점 모양·막대 무늬), 축 값 표시
// 모양(paper.css)은 main.ts 가 한 번 불러 모든 화면에 있다(차트 색 변수 --chart-* 도 거기서).
// 기관 이름·작업공간 이름은 코드에 적지 않는다 — 부르는 쪽이 서버가 준 이름(wsName)을 넘긴다(공개 저장소 규칙). 로고는 서버(brandGet)가 준 것.
import { html, nothing, render, type TemplateResult } from "lit-html";
import { brandSettled, paperLogo } from "../core/brand";
import { safeName } from "../core/pdf";
import { errMsg, toast } from "./ui";
export * from "./chart";

export interface PaperMeta {
  /** 작업공간 id(로고 자리) */ ws: string;
  /** 기관 이름(서버가 준 이름) */ org: string;
  /** 꼬리에 적는 작업공간 이름 */ wsLabel?: string;
  title: string;
  /** 머리 한 줄 정보(학생·기간 등) */ info?: TemplateResult | string;
  /** 만든 날(없으면 오늘) */ made?: Date;
  /** 학생 한 명짜리 종이면 그 학생의 센터(머리 로고 = 센터 로고 → 공통). 여러 센터 학생이 섞인 표 종이는 넘기지 않는다(공통 로고) */ center?: number | null;
  /** 로고 자리째 뺌(로고를 모르는 화면 — 학생 링크: 빈 네모·글자 W 도 남기지 않음) */ noLogo?: boolean;
}

/** 만든 날 글(서울 날짜, 2026.12.15) */
export const madeText = (d = new Date()): string => new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" })
  .format(d).replace(/\s/g, "").replace(/\.$/, "");

/** 출력물 로고: 센터 로고 → 작업공간 doc 자리 로고 → 글자 W(brand.ts paperLogo 한 차례). PDF·그림 안에서도 보이게 data: 주소 */
export function docLogo(ws: string, cls = "paper-logo", center?: number | null): TemplateResult {
  const lg = paperLogo(ws, center);
  return lg ? html`<img class=${cls} src=${lg.url} alt="">` : html`<span class="paper-mark" aria-hidden="true">W</span>`;
}
export function paperHead(m: PaperMeta): TemplateResult {
  return html`<header class="paper-h">${m.noLogo ? nothing : docLogo(m.ws, "paper-logo", m.center)}${m.org ? html`<span class="paper-org">${m.org}</span>` : nothing}
    <div class="paper-tt"><h2 class="paper-title">${m.title}</h2>${m.info ? html`<div class="paper-info">${m.info}</div>` : nothing}</div></header>`;
}
/** 꼬리. pages = 0 이면 쪽 번호 칸을 비운다(흐르는 종이 — 인쇄에서 쪽마다 번호를 따로 찍음, flowPages) */
export function paperFoot(m: PaperMeta, page: number, pages: number): TemplateResult {
  return html`<footer class="paper-f"><span>만든 날 ${madeText(m.made)}</span><span class="paper-pg">${pages ? `${page} / ${pages}` : ""}</span><span>${m.wsLabel ?? m.org}</span></footer>`;
}
/** 종이 한 장. cls = 그 출력물 class(예: rp-page), land = A4 가로. cls 에 flow(이어지는 종이)가 있으면 꼬리의 쪽 번호는 비운다 —
 *  한 장이 인쇄에서 몇 쪽이 될지 화면에서는 모르므로('1 / 1' 이 마지막 쪽에만 찍히던 틀린 글, 둘러보기 12-17 결정 1) 인쇄 때 쪽마다 찍는다(flowPages) */
export function paperSheet(m: PaperMeta, body: TemplateResult, o: { page: number; pages: number; cls?: string; land?: boolean }): TemplateResult {
  const flow = (o.cls ?? "").split(" ").includes("flow");
  return html`<section class=${["paper", o.land ? "land" : "", o.cls ?? ""].filter(Boolean).join(" ")}>${paperHead(m)}<div class="paper-b">${body}</div>${paperFoot(m, o.page, flow ? 0 : o.pages)}</section>`;
}

const frame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));
/** 쪽 높이가 정해진 종이(.paper)에서 내용이 넘쳐 잘리면 그 종이에 표시(.over — 화면에서만 빨간 점선과 '잘림' 글). 말없이 잘려 보이지 않는 일이 없게(#158 검수 낮음 5).
 *  보기 창이 그린 뒤·인쇄 전에 부른다. 넘친 쪽 수를 돌려준다 */
export function markOver(root: HTMLElement): number {
  let n = 0;
  const cut = (e: Element | null) => !!e && e.scrollHeight > e.clientHeight + 1; // 종이 자신 또는 본문 칸(.paper-b, 남은 높이를 채우고 넘치면 자름)
  for (const p of root.querySelectorAll<HTMLElement>(".paper")) { const over = cut(p) || cut(p.querySelector(":scope > .paper-b")); p.classList.toggle("over", over); if (over) n++; }
  return n;
}
let mbox: boolean | undefined;
/** 이 브라우저가 쪽 여백 칸(@page 안 @top-left · @bottom-*)을 읽는지: 시험 쪽 규칙을 읽혀 여백 칸 규칙이 남는지 본다.
 *  2026-12-17 로컬 확인 — Chrome · Edge 159 는 남음(CSSMarginRule), Firefox 159 · Safari(WebKit 26.6)는 버림(@page 가 빈 채로 남음).
 *  못 읽는 브라우저에서는 종이 안 꼬리를 그대로 인쇄한다(여백 칸이 안 찍혀 꼬리가 통째로 사라지지 않게) */
export function marginBoxes(): boolean {
  if (mbox !== undefined) return mbox;
  try {
    const sh = new CSSStyleSheet();
    sh.replaceSync("@page{@bottom-center{content:counter(page)}}");
    mbox = ((sh.cssRules[0] as CSSRule & { cssRules?: CSSRuleList } | undefined)?.cssRules?.length ?? 0) > 0;
  } catch { mbox = false; }
  return mbox;
}
/** 흐르는 종이(.paper.flow)의 인쇄 쪽 꾸밈: 종이마다 이름 붙은 쪽(@page)을 만들어 여백 칸에 찍는다 — 둘째 쪽부터 위에 짧은 머리(출력물 이름 · 사실 줄),
 *  모든 쪽 아래에 만든 날 · n / 전체 쪽 · 작업공간(꼬리 글 그대로). 표 머리 줄은 쪽마다 되풀이(paper.css thead). 공용 틀 한곳(화면마다 따로 만들지 않음).
 *  여러 명을 한 번에 인쇄하면(흐르는 종이가 둘 이상 — 안내장 [모든 학생 인쇄]) 쪽 번호와 짧은 머리를 빼고, 쪽 번호 자리에 그 종이의 사실 줄(누구 것인지)을 쪽마다 적는다:
 *  브라우저의 쪽 번호와 '첫 쪽'은 학생마다가 아니라 전체에서 세어, 둘째 학생 종이에 '3 / 8'이 찍히고 큰 머리 위에 짧은 머리가 또 찍혔다(총괄 2027-01-01)
 *  돌려준 style 은 인쇄가 끝나면 지운다 */
export function flowPages(root: HTMLElement): HTMLStyleElement | null {
  const flows = [...root.querySelectorAll<HTMLElement>(".paper.flow")];
  if (!flows.length || !marginBoxes()) return null; // 여백 칸을 못 그리면 종이 안 꼬리 그대로(paper.css 는 .mbox 일 때만 꼬리를 뺌)
  const q = (v: string) => JSON.stringify(v.replace(/\s+/g, " ").trim()); // CSS 글자(따옴표·역빗금 처리는 JSON 과 같음)
  const txt = (e: Element | null | undefined) => e?.textContent ?? "";
  const box = "font-size:var(--p-fs-1);color:var(--p-mute);font-family:inherit";
  const many = flows.length > 1;
  const rules = flows.map((p, i) => {
    const name = `paper-flow-${i}`;
    p.style.setProperty("page", name);
    p.classList.add("mbox");
    const head = [txt(p.querySelector(".paper-title")), txt(p.querySelector(".paper-info"))].map((x) => x.trim()).filter(Boolean).join(" · ");
    const foot = [...p.querySelectorAll(":scope > .paper-f > span")].map((x) => txt(x));
    return `@page ${name}{size:A4 ${p.classList.contains("land") ? "landscape" : "portrait"};margin:14mm 0 12mm;`
      + (many ? "" : `@top-left{content:${q(head)};${box};padding-left:var(--p-pad-x);padding-bottom:6px;vertical-align:bottom}`)
      + `@bottom-left{content:${q(foot[0] ?? "")};${box};padding-left:var(--p-pad-x)}`
      + `@bottom-center{content:${many ? q(txt(p.querySelector(".paper-info"))) : 'counter(page) " / " counter(pages)'};${box}}`
      + `@bottom-right{content:${q(foot[2] ?? "")};${box};padding-right:var(--p-pad-x)}}`
      + `@page ${name}:first{@top-left{content:none}}`;
  });
  const st = document.createElement("style");
  st.textContent = `@media print{${rules.join("")}}`;
  document.head.appendChild(st);
  return st;
}
/** 인쇄에 내보낼 종이: t = 종이(그릴 때 부름), after = 그린 뒤 쪽 맞추기 등, name = 인쇄 창 'PDF로 저장' 파일 이름 */
export interface PaperJob { t: () => TemplateResult; after?: (root: HTMLElement) => void; name?: string }
/** 종이를 #paper-print 에 그린다(아직 인쇄 모양은 아님) */
function place(t: () => TemplateResult): HTMLElement {
  const root = document.createElement("div");
  root.id = "paper-print";
  document.body.appendChild(root);
  render(t(), root);
  return root;
}
/** 그린 종이를 인쇄 모양으로(넘침 표시 · 쪽 꾸밈 · body.pr-paper · 문서 제목). 되돌리는 함수를 돌려준다 */
function dress(root: HTMLElement, j: PaperJob): () => void {
  j.after?.(root);
  markOver(root);
  const pageCss = flowPages(root);
  const ot = document.title;
  document.body.classList.add("pr-paper");
  if (j.name) document.title = safeName(j.name);
  return () => { document.body.classList.remove("pr-paper"); root.remove(); pageCss?.remove(); document.title = ot; };
}
let printing = false;
let menuUndo: (() => void) | null = null;
/** 넘긴 종이만 인쇄 창으로(브라우저 인쇄 → 'PDF로 저장'도 여기서). after = 그린 뒤 쪽 맞추기 등.
 *  name = 인쇄하는 동안의 문서 제목(인쇄 창 'PDF로 저장'의 파일 이름 — 없으면 모든 종이가 'W-HUB.pdf' 로 저장됐다, 출력물 둘러보기 12-17). 끝나면 되돌린다
 *  종이는 함수로 받아 로고 받기가 끝난 뒤에 그린다(brandSettled — 머리 로고가 글자 W 로 찍히지 않게, #181 검수 1) */
export async function printPapers(t: () => TemplateResult, after?: (root: HTMLElement) => void, name?: string): Promise<void> {
  if (printing) return toast("앞의 인쇄를 준비하는 중입니다. 끝난 뒤 다시 눌러 주세요.", "warn"); // 둘째 누름을 말없이 버리지 않게(할 일 150번)
  printing = true;
  menuUndo?.(); menuUndo = null;
  // 끝: afterprint. 그것이 오지 않는 브라우저(인쇄 창을 못 연 경우 등)를 위해 인쇄 창이 닫힌 뒤 처음 화면을 다시 만지면(커서·누름·글쇠)도 끝으로 본다 —
  //   printing 이 true 로 남아 [인쇄]가 조용히 아무것도 안 하는 일이 없게(#158 검수 낮음 4). 끝은 한 번만
  const ENDS = ["afterprint", "focus", "pointerdown", "keydown"] as const;
  let root: HTMLElement | null = null;
  let undo: (() => void) | null = null;
  const done = () => { if (!root?.isConnected) return; for (const e of ENDS) removeEventListener(e, done, true); undo?.(); printing = false; };
  // 그리기·쪽 맞추기(after)에서 예외가 나도 잠금(printing)과 붙인 종이를 남기지 않는다 — 남으면 새로 고침 전까지 모든 [인쇄]가 무반응(UX 3차 점검 2)
  try {
    await brandSettled();
    root = place(t);
    await frame();
    undo = dress(root, { t, after, name });
    addEventListener("afterprint", done, true);
    window.print();
    for (const e of ENDS.slice(1)) addEventListener(e, done, true);
  } catch (e) {
    for (const ev of ENDS) removeEventListener(ev, done, true);
    undo?.(); root?.remove();
    printing = false;
    toast(errMsg(e), "bad");
  }
}
export const printJob = (j: PaperJob): Promise<void> => printPapers(j.t, j.after, j.name);

/** 브라우저 메뉴 인쇄(Ctrl+P · 파일 › 인쇄)도 [인쇄·PDF]와 같은 공용 종이로: sel 이 화면에 있는 동안 인쇄 창이 열리기 직전(beforeprint)에
 *  job() 의 종이를 그려 넣고 인쇄가 끝나면(afterprint) 치운다. 화면 글(목록 · 단추 · 위 띠)은 찍히지 않는다.
 *  화면을 그릴 때마다 불러도 된다(같은 sel 은 마지막 것으로 바뀜). job() 이 null 이면 화면 그대로 인쇄.
 *  beforeprint 안에서는 기다릴 수 없어 로고는 이미 받은 것을 쓴다(아직이면 글자 W) */
const menuJobs = new Map<string, () => PaperJob | null>();
export function menuPrint(sel: string, job: () => PaperJob | null): void {
  if (!menuJobs.size) {
    addEventListener("beforeprint", () => {
      if (printing) return; // [인쇄·PDF] 단추가 연 인쇄 창 — 종이는 이미 있음
      menuUndo?.(); menuUndo = null;
      for (const [s, f] of menuJobs) {
        if (!document.querySelector(s)) continue;
        const j = f();
        if (j) menuUndo = dress(place(j.t), j);
        return;
      }
    });
    addEventListener("afterprint", () => { if (!printing) { menuUndo?.(); menuUndo = null; } });
  }
  menuJobs.set(sel, job);
}
