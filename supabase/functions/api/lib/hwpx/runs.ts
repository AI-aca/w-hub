// HWPX 본문 조각(문단 · 글 · 수식)과 글 폭 어림 — 기출분석 도구 hwpx_writer.py 의 본문 조각 부분을 그대로 옮긴 것.
import { convertChecked } from "./latex_hwp.ts";
import { measure as eqMeasure } from "./eq_measure.ts";
import { CP_NORMAL, CP_UNDER, PP_NORMAL, TEXT_W } from "./style.ts";

/** 개체 번호(표·그림·수식). 원본은 프로그램이 켜진 동안 계속 늘었지만, 여기서는 파일마다 처음부터(같은 자료 → 같은 파일) */
const ID = { n: 1000000 };
export const resetIds = () => { ID.n = 1000000; };
export const nid = () => String(++ID.n);

/** XML 1.0 에 넣을 수 없는 글자(탭·줄바꿈·CR 을 뺀 제어 문자 U+0000~001F, 짝 없는 서로게이트, U+FFFE·U+FFFF). 한글이 파일을 못 열 수 있어 지운다 */
export const xmlBadCode = (c: number): boolean => (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) || (c >= 0xd800 && c <= 0xdfff) || c === 0xfffe || c === 0xffff;
/** 글에서 XML 금지 글자를 지운다(for…of 는 코드 포인트 단위라 짝 맞은 서로게이트는 하나로, 짝 없는 것만 걸린다) */
export function stripXmlBad(s: string): string {
  let bad = false;
  for (const ch of s) if (xmlBadCode(ch.codePointAt(0) ?? 0)) { bad = true; break; }
  if (!bad) return s;
  let out = "";
  for (const ch of s) if (!xmlBadCode(ch.codePointAt(0) ?? 0)) out += ch;
  return out;
}
/** 파이썬 xml.sax.saxutils.escape 와 같게(& < > 만) + XML 금지 글자 지우기(원본에는 없음 — 검수 Rv264 중간 1) */
export const escape = (s: string) => stripXmlBad(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const SEG = (w: number) => '<hp:linesegarray><hp:lineseg textpos="0" vertpos="0" vertsize="1000" textheight="1000" ' +
  `baseline="850" spacing="600" horzpos="0" horzsize="${w}" flags="393216"/></hp:linesegarray>`;

export function para(runs: string[], pp = PP_NORMAL, width = TEXT_W, columnBreak = false, lh = 1000): string {
  const cb = columnBreak ? "1" : "0";
  const body = runs.length ? runs.join("") : `<hp:run charPrIDRef="${CP_NORMAL}"/>`;
  const seg = lh === 1000 ? SEG(width) : '<hp:linesegarray><hp:lineseg textpos="0" vertpos="0" ' +
    `vertsize="${lh}" textheight="${lh}" baseline="${Math.trunc(lh * 0.85)}" spacing="${Math.trunc(lh * 0.3)}" horzpos="0" ` +
    `horzsize="${width}" flags="393216"/></hp:linesegarray>`;
  return `<hp:p id="0" paraPrIDRef="${pp}" styleIDRef="0" pageBreak="0" columnBreak="${cb}" merged="0">${body}${seg}</hp:p>`;
}

/** 글 run. 글 속 줄바꿈은 줄 나눔(hp:lineBreak)으로(검수 Hx7Q 나중 4 — 시·영어 지문 줄이 붙지 않게. 한글에서 보이는 모습은 미확인) */
export const t = (text: string, cp = CP_NORMAL) => `<hp:run charPrIDRef="${cp}"><hp:t>${escape(text).replace(/\r\n?/g, "\n").replace(/\n/g, "<hp:lineBreak/>")}</hp:t></hp:run>`;

export function equation(script: string, cp = CP_NORMAL, fontPt = 10.0): string {
  const [w, h, base] = eqMeasure(script, fontPt); // 한글 실측에 맞춘 크기 (한글은 열 때 다시 재지 않는다)
  return `<hp:run charPrIDRef="${cp}"><hp:equation id="${nid()}" zOrder="0" numberingType="EQUATION" ` +
    'textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" ' +
    `version="Equation Version 60" baseLine="${base}" textColor="#000000" baseUnit="${Math.trunc(fontPt * 100)}" ` +
    'lineMode="CHAR" font="HancomEQN">' +
    `<hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/>` +
    '<hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" ' +
    'vertRelTo="PARA" horzRelTo="PARA" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/>' +
    '<hp:outMargin left="56" right="56" top="0" bottom="0"/><hp:shapeComment>수식입니다.</hp:shapeComment>' +
    `<hp:script>${escape(script)}</hp:script></hp:equation><hp:t/></hp:run>`;
}

/** 수식으로 읽기(기본 켬). 영어 시험지처럼 $ 가 돈 표시인 글은 끈다(HwpxDoc.math = false — buildHwpx 가 그 문서를 만드는 동안만) */
let mathOn = true;
export function withMath<T>(on: boolean, f: () => T): T {
  const was = mathOn;
  mathOn = on;
  try { return f(); } finally { mathOn = was; }
}
/** 만들면서 걸린 것(바꾸지 못한 수식 등) — 문항 번호와 함께. withIssues 가 모으는 동안만 쌓는다(내려받기 전에 알림) */
export interface HwpxIssue { number: string; kind: "math"; text: string; why: string[] }
let sink: HwpxIssue[] | null = null;
let where = "";
/** 지금 만드는 문항 번호(builder.question 이 정한다) */
export const setWhere = (n: string) => { where = n; };
export function withIssues<T>(f: () => T): { out: T; issues: HwpxIssue[] } {
  const was = sink, w = where;
  sink = [];
  try { const out = f(); return { out, issues: sink }; } finally { sink = was; where = w; }
}
// $…$ 하나짜리: 돈 표시('$5 and $10')는 수식으로 읽지 않는다 — 여는 $ 뒤가 숫자로 시작하고 닫는 $ 앞이 띄어쓰기이거나, 닫는 $ 뒤가 숫자면 수식 아님(검수 Hx7Q 나중 7)
const MATH_RE = () => (mathOn ? /\$\$([\s\S]+?)\$\$|\$(?!\d[^$]*\s\$)([^$]+?)\$(?!\d)|\\\(([\s\S]+?)\\\)/g : /(?!)/g);
/** 빈칸 기호(① ~ ⑳ · ㉠ ~ ㉭ · ⓐ ~ ⓩ · □)만 있는 사이 글 */
const BLANK_MID = /^\s*[\u2460-\u2473\u3260-\u326D\u24D0-\u24E9\u25A1]+\s*$/;
/** 괄호(( ) [ ]) 깊이: 끝 깊이와 가장 낮은 깊이 */
function depthOf(latex: string): { end: number; min: number } {
  let d = 0, min = 0;
  for (const ch of latex) {
    if (ch === "(" || ch === "[") d++;
    else if (ch === ")" || ch === "]") min = Math.min(min, --d);
  }
  return { end: d, min };
}
/** 원문이 빈칸 기호 앞뒤로 수식을 끊어 적은 것('$(x-$②$)^2=$③')을 한 수식으로 합친다 — 그대로 두면 괄호 짝이 깨진 수식 두 개('(x-' · ')^2=')가 된다.
 *  $…$ 두 개 사이가 빈칸 기호뿐이고, 앞 수식에 닫히지 않은 괄호가 있거나 뒤 수식에 짝 없는 닫는 괄호가 있을 때만. 짝이 맞는 수식('$a$ ② $b$')은 그대로 */
export function joinBlankMath(text: string): string {
  let s = text;
  for (let k = 0; k < 20; k++) {
    const ms = [...s.matchAll(MATH_RE())];
    let hit = false;
    for (let i = 0; i + 1 < ms.length && !hit; i++) {
      const a = ms[i], b = ms[i + 1];
      if (a[2] === undefined || b[2] === undefined) continue; // $…$ 하나짜리끼리만
      const aEnd = (a.index ?? 0) + a[0].length, mid = s.slice(aEnd, b.index);
      if (!BLANK_MID.test(mid) || (depthOf(a[2]).end <= 0 && depthOf(b[2]).min >= 0)) continue;
      // 앞뒤 공백은 뺀다('$2(x-$②$) $' 가 '$2(x-②) $' 로 돈 표시 제외에 걸려 수식이 풀리지 않게)
      s = s.slice(0, a.index) + "$" + (a[2] + mid + b[2]).trim() + "$" + s.slice((b.index ?? 0) + b[0].length);
      hit = true;
    }
    if (!hit) break;
  }
  return s;
}
/** 밑줄 표시 <u>…</u> (원본에 없던 것 — W-HUB 에서 더함) */
const UNDER_RE = /<u>([\s\S]*?)<\/u>/g;

// 수식 밖 글에 남은 LaTeX 명령을 실제 기호로
const TEXT_CMDS: Record<string, string> = { Box: "□", square: "□", box: "□", circ: "◦", bigcirc: "○", triangle: "△",
  angle: "∠", times: "×", div: "÷", cdots: "⋯", ldots: "…", dots: "…", rightarrow: "→",
  to: "→", Rightarrow: "⇒", therefore: "∴", because: "∵", pm: "±", le: "≤", leq: "≤",
  ge: "≥", geq: "≥", neq: "≠", ne: "≠", perp: "⊥", parallel: "//", degree: "°",
  quad: "  ", qquad: "    ", bullet: "•", star: "★", checkmark: "✓", "%": "%" };
const SYMBOL_ONLY: Record<string, string> = { "\\circ": "◦", "\\bigcirc": "○", "\\Box": "□", "\\square": "□", "\\bullet": "•",
  "\\cdot": "·", "\\star": "★", "\\triangle": "△", "\\blacksquare": "■" };
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

export const plainText = (s: string) => s.replace(/\\([A-Za-z]+|%)/g, (m, g: string) => (has(TEXT_CMDS, g) ? TEXT_CMDS[g] : m));

/** '글 $수식$ 글' -> run 목록 (원본 rich_runs) */
function mathRuns(text: string, cp: number): string[] {
  const runs: string[] = [];
  let pos = 0;
  for (const m of text.matchAll(MATH_RE())) {
    const st = m.index ?? 0;
    if (st > pos) runs.push(t(plainText(text.slice(pos, st)), cp));
    const latex = (m[1] || m[2] || m[3] || "").trim();
    const key = latex.replace(/ /g, "");
    if (has(SYMBOL_ONLY, key)) runs.push(t(SYMBOL_ONLY[key], cp)); // 기호 하나뿐이면 수식 말고 글자로 (글머리 ◦ · 빈칸 □ 등)
    else {
      // 바꾸지 못한 것이 있는 수식은 수식 개체로 넣지 않고 원래 글($…$) 그대로 남긴다(뜻이 바뀐 수식이 조용히 나가지 않게) — 문항 번호와 함께 알림
      const { script, bad } = convertChecked(latex);
      if (bad.length) {
        runs.push(t(m[0], cp));
        sink?.push({ number: where, kind: "math", text: latex.slice(0, 200), why: bad });
      } else if (script) runs.push(equation(script, cp));
    }
    pos = st + m[0].length;
  }
  if (pos < text.length) runs.push(t(plainText(text.slice(pos)), cp));
  return runs;
}

/** 글 -> run 목록. <u>…</u> 안은 밑줄 글자(cp 대신 CP_UNDER).
 *  수식($…$ 등) 안의 글자는 가린 채 밑줄 표시를 찾는다 — 밑줄 경계가 수식을 가로지르면(<u>a $x</u>+1$ b</u>) 수식을 자르지 않고 수식 바깥의 표시로 짝을 맞춘다 */
export function richRuns(text: unknown, cp = CP_NORMAL): string[] {
  const s = joinBlankMath(String(text || ""));
  const masked = s.replace(MATH_RE(), (m) => "\uE000".repeat(m.length));
  const runs: string[] = [];
  let pos = 0;
  for (const m of masked.matchAll(UNDER_RE)) {
    const st = m.index ?? 0;
    if (st > pos) runs.push(...mathRuns(s.slice(pos, st), cp));
    runs.push(...mathRuns(s.slice(st + 3, st + m[0].length - 4), CP_UNDER));
    pos = st + m[0].length;
  }
  if (pos < s.length) runs.push(...mathRuns(s.slice(pos), cp));
  return runs;
}

function wText(s: string): number {
  let w = 0;
  for (const ch of s) {
    const o = ch.codePointAt(0) ?? 0;
    w += o >= 0x1100 || "①②③④⑤⑥⑦⑧⑨⑩".includes(ch) ? 1000 : ch === " " ? 500 : 520;
  }
  return w;
}

/** 10pt 기준 눈에 보이는 폭(HWPUNIT)을 대략 */
export function textWidth(text: unknown): number {
  const s = joinBlankMath(String(text || "").replace(/<\/?u>/g, ""));
  let w = 0, pos = 0;
  for (const m of s.matchAll(MATH_RE())) {
    const st = m.index ?? 0;
    w += wText(s.slice(pos, st));
    const latex = m[1] || m[2] || m[3] || "";
    let vis = latex.replace(/\\(frac|dfrac)\{([^{}]*)\}\{([^{}]*)\}/g, (_x, _f, a: string, b: string) => (b.length > a.length ? b : a));
    vis = vis.replace(/\\[a-zA-Z]+|[{}\s^_]/g, "");
    w += Math.max(1, vis.length) * 700 + 900;
    pos = st + m[0].length;
  }
  return w + wText(s.slice(pos));
}

export const plainLen = (text: unknown) => textWidth(text) / 1000.0;

/** 표 칸 글 하나를 줄 목록으로. AI 가 가끔 쓰는 \begin{tabular}...\end{tabular} · \\ 도 줄바꿈으로 푼다 */
export function cellLines(text: unknown): string[] {
  let s = String(text || "");
  s = s.replace(/\\begin\{(?:tabular|array)\}\{[^}]*\}/g, "").replace(/\\end\{(?:tabular|array)\}/g, "");
  const lines = s.split(/\\\\|\n/).map((x) => x.trim()).filter((x) => x);
  return lines.length ? lines : [""];
}
