// [PDF로 저장]: 종이(paperSheet)를 인쇄 창 없이 바로 PDF 파일로(총괄 12-30 — 같은 이름의 단추는 어디서나 파일이 저장됨).
//   화면 밖에 종이를 그려 쪽마다 그림 한 장(A4 288dpi = 화면 크기의 3배)으로 찍는다 — 모의고사 성적표 PDF 와 같은 방식이라 글자를 긁어 복사할 수는 없다.
//   쪽이 정해진 종이(.paper)는 한 장이 한 쪽. 이어지는 종이(.paper.flow)는 인쇄와 같은 쪽 여백(위 14mm · 아래 12mm)으로 나누고(core/page_cut.ts),
//   여백에 인쇄와 같은 글(둘째 쪽부터 짧은 머리 · 쪽마다 만든 날 · n / 전체 쪽 · 작업공간)을 적는다(paper.ts flowPages 와 같은 글).
//   모양은 지금 창이 아니라 인쇄 규칙 · 종이 폭으로(core/paper_media.ts) — 화면과 떨어진 자리(그림자 뿌리)에 그 모양만 넣어 재고, 같은 모양으로 찍는다.
//   아직 쓰지 않는 종이: 온라인 진단 성적표(쪽마다 되풀이하는 배너 · 두 단 글이 인쇄할 때만 나뉨).
import { render } from "lit-html";
import { brandSettled } from "../core/brand";
import { type Cut, cutPages } from "../core/page_cut";
import { paperMedia } from "../core/paper_media";
import { download, jpegOf, pdfOfJpegs, safeName } from "../core/pdf";
import type { PaperJob } from "./paper";
import { errMsg, toast } from "./ui";

/** 그림 배수: 794px 종이 → 2382px(A4 288dpi). 모의고사 성적표(2배 · 192dpi)보다 촘촘해 인쇄해도 흐리지 않다 */
export const PDF_SCALE = 3;
const MM = 96 / 25.4, TOP = Math.round(14 * MM), BOTTOM = Math.round(12 * MM);
/** 가운데서 쪽을 나누지 않는 것(paper.css 인쇄 규칙과 같게 + 자소서 문항 하나(essay.css .ev-q) · 기출 요약 칸 · 그래프) */
const KEEP = "tr, .p-keep, .rp-card, .rp-box, .rp-plan .pl, .chart-box, .daily-paper > .card, .rp-kpis, .rp-panels, .ev-q";

/** 종이에 쓰이는 모양 글. @media 는 인쇄 · 종이 폭(width)에 맞는 것만 풀어 넣는다. 바깥 파일을 부르는 글꼴(@font-face)과 쪽 규칙(@page)은 뺀다 */
function paperCss(width: number): string {
  const walk = (rules: CSSRuleList): string => [...rules].map((r) => {
    if (r instanceof CSSMediaRule) return paperMedia(r.media.mediaText, width, (q) => matchMedia(q).matches) ? walk(r.cssRules) : "";
    if (r instanceof CSSSupportsRule) return CSS.supports(r.conditionText) ? walk(r.cssRules) : "";
    return r instanceof CSSFontFaceRule || r instanceof CSSPageRule ? "" : r.cssText;
  }).join("\n");
  return [...document.styleSheets].map((s) => { try { return walk(s.cssRules); } catch { return ""; } }).join("\n"); // 다른 곳에서 온 모양(읽을 수 없음)은 이 사이트에 없음
}

/** 종이를 담는 바깥 상자: html · body 의 이름표(작업공간 · 색 안)를 그대로 옮겨 그 이름표에 걸린 색 규칙도 먹게 한다. 글꼴 · 줄 높이처럼 body 에서 물려받는 것도 적는다 */
function shellOf(): { top: HTMLElement; style: HTMLStyleElement; shot: HTMLElement } {
  const b = getComputedStyle(document.body);
  const base = ["font-family", "font-size", "line-height", "letter-spacing", "word-break", "color"].map((k) => `${k}:${b.getPropertyValue(k)}`).join(";");
  const top = document.documentElement.cloneNode(false) as HTMLElement, body = document.body.cloneNode(false) as HTMLElement;
  for (const e of [top, body]) e.style.cssText = "display:block;position:static;width:auto;height:auto;min-height:0;margin:0;padding:0;overflow:visible;background:none";
  const style = document.createElement("style"), shot = document.createElement("div");
  shot.className = "paper-shot"; shot.style.cssText = base;
  body.append(style, shot); top.append(body);
  return { top, style, shot };
}
/** 종이 하나를 그림(SVG)으로 */
async function pictureOf(p: HTMLElement, w: number, h: number, css: string): Promise<HTMLImageElement> {
  const { top, style, shot } = shellOf();
  style.textContent = css; shot.append(p.cloneNode(true));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${w}" height="${h}">${new XMLSerializer().serializeToString(top)}</foreignObject></svg>`;
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); // blob: 주소는 그림을 꺼내지 못하게 막음(core/pdf.ts 와 같음)
  await img.decode();
  return img;
}

/** 이어지는 종이를 나눌 자리: 글 줄 · 그림 · 표 줄 · 카드 가운데는 피하고, 제목은 아래 글과 떨어지지 않게 */
function cutsOf(p: HTMLElement, height: number, page: number): { cuts: Cut[]; heads: { top: number; bottom: number }[] } {
  const y0 = p.getBoundingClientRect().top, at = (e: Element) => { const r = e.getBoundingClientRect(); return [r.top - y0, r.bottom - y0] as [number, number]; };
  const tops: number[] = [], keep: [number, number][] = [], lines: [number, number][] = [];
  const all = [...p.querySelectorAll("*")].filter((e) => !e.parentElement?.closest("svg"));
  for (const e of all) {
    const [a, b] = at(e);
    if (b - a <= 0) continue;
    tops.push(Math.floor(a), Math.ceil(b));
    if (e.matches("svg, img")) lines.push([a, b]);
    else if (e.matches(KEEP)) keep.push([a, b]);
    else if (/^H[1-6]$/.test(e.tagName)) keep.push([a, b + 32]);
  }
  const texts = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), range = document.createRange();
  while (texts.nextNode()) {
    if (!texts.currentNode.textContent?.trim()) continue;
    range.selectNodeContents(texts.currentNode);
    for (const r of range.getClientRects()) if (r.height > 2) lines.push([r.top - y0, r.bottom - y0]);
  }
  const heads = [...p.querySelectorAll("table")].flatMap((t) => { if (!t.tHead) return []; const [top, bottom] = at(t.tHead); return [{ top, bottom, end: at(t)[1] }]; });
  const fit = (xs: [number, number][]) => xs.filter(([a, b]) => b - a <= page);
  return { cuts: cutPages({ height, page, tops, keep: fit(keep), lines: fit(lines), heads }), heads };
}

let saving = false;
/** 화면 단추의 [PDF로 저장]: 저장하는 동안 또 누르면 둘째는 버리고 알림(다른 학생에서 누른 것이 말없이 사라지지 않게 — 할 일 150번) · 못 하면 알림 */
export async function savePdf(j: PaperJob & { name: string }): Promise<void> {
  if (saving) return toast("앞의 PDF를 만드는 중입니다. 끝난 뒤 다시 눌러 주세요.", "warn");
  saving = true;
  try { await savePapers(j); } catch (e) { toast(errMsg(e), "bad"); } finally { saving = false; }
}
/** 종이들을 PDF 파일로 저장. 돌려줌 = 쪽 수. css = 그림에 더 넣을 모양(저장소 안 글꼴 등) */
export async function savePapers(j: PaperJob & { name: string; css?: () => Promise<string> }): Promise<number> {
  await brandSettled(); // 로고를 받는 중이면 기다린다(글자 W 로 저장되지 않게)
  const more = j.css ? await j.css() : "";
  await document.fonts?.ready;
  const host = document.createElement("div"), { top, style, shot: root } = shellOf();
  host.style.cssText = "position:fixed;left:-10000px;top:0";
  host.attachShadow({ mode: "open" }).append(top);
  document.body.append(host);
  const cssBy = new Map<number, string>(); // 종이 폭마다 모양 글 하나
  const cssOf = (w: number) => { let s = cssBy.get(w); if (s == null) cssBy.set(w, s = `${paperCss(w)}\n${more}`); return s; };
  try {
    style.textContent = cssOf(794);
    render(j.t(), root);
    await new Promise<void>((res) => requestAnimationFrame(() => res()));
    j.after?.(root);
    const K = PDF_SCALE;
    // 쪽 수(n / 전체)를 적으려면 모두 나눈 뒤에 그린다
    const plan = [...root.querySelectorAll<HTMLElement>(".paper")].map((p) => {
      const land = p.classList.contains("land"), W = land ? 1123 : 794, H = land ? 794 : 1123, flow = p.classList.contains("flow");
      if (style.textContent !== cssOf(W)) style.textContent = cssOf(W); // 가로 종이는 그 폭으로
      const h = flow ? Math.ceil(p.getBoundingClientRect().height) : H;
      return { p, land, W, H, h, flow, ...(flow ? cutsOf(p, h, H - TOP - BOTTOM) : { cuts: [{ from: 0, to: H, head: -1 }], heads: [] }) };
    });
    const total = plan.reduce((n, x) => n + x.cuts.length, 0), jpgs: Uint8Array[] = [];
    for (const { p, W, H, h, flow, cuts, heads } of plan) {
      const img = await pictureOf(p, W, h, cssOf(W)), txt = (s: string) => (p.querySelector(s)?.textContent ?? "").replace(/\s+/g, " ").trim();
      const foot = p.querySelector<HTMLElement>(":scope > .paper-f"), fs = foot ? getComputedStyle(foot) : null, ps = getComputedStyle(p);
      const padL = parseFloat(ps.paddingLeft), marks = [txt(".paper-title"), txt(".paper-info")].filter(Boolean).join(" · ");
      for (const [i, c] of cuts.entries()) {
        const cv = document.createElement("canvas");
        cv.width = W * K; cv.height = H * K;
        const g = cv.getContext("2d");
        if (!g) throw new Error("그림을 만들지 못했습니다.");
        g.fillStyle = ps.backgroundColor; g.fillRect(0, 0, cv.width, cv.height);
        g.scale(K, K);
        let y = flow ? TOP : 0;
        const part = (a: number, b: number) => { g.drawImage(img, 0, a, W, b - a, 0, y, W, b - a); y += b - a; };
        if (c.head >= 0) part(heads[c.head].top, heads[c.head].bottom);
        part(c.from, c.to);
        if (flow && fs) { // 인쇄의 쪽 여백 글(flowPages)과 같은 자리 · 크기 · 색
          const say = (t: string, x: number, at: number, align: CanvasTextAlign) => {
            let s = t; const max = align === "center" ? W / 3 : i && at < TOP ? W - 2 * padL : W / 3;
            while (s.length > 1 && g.measureText(s).width > max) s = `${s.replace(/…$/, "").slice(0, -1)}…`;
            g.textAlign = align; g.fillText(s, x, at);
          };
          g.font = `${fs.fontSize} ${fs.fontFamily}`; g.fillStyle = fs.color; g.textBaseline = "middle";
          const [made, , ws] = [...foot!.children].map((e) => (e.textContent ?? "").trim());
          if (i) say(marks, padL, TOP - 12, "left");
          say(made ?? "", padL, H - BOTTOM / 2, "left");
          say(`${jpgs.length + 1} / ${total}`, W / 2, H - BOTTOM / 2, "center");
          say(ws ?? "", W - padL, H - BOTTOM / 2, "right");
        }
        jpgs.push(await jpegOf(cv));
        cv.width = cv.height = 0; // 쪽이 많을 때 휴대폰 메모리가 모자라지 않게 곧바로 비움
      }
    }
    const file = safeName(`${j.name}.pdf`);
    download(pdfOfJpegs(jpgs, plan.flatMap((x) => x.cuts.map(() => x.land))), file, "application/pdf");
    toast(`PDF를 저장했습니다. (${total}쪽) ${file}`, "ok");
    return total;
  } finally { render("", root); host.remove(); }
}
