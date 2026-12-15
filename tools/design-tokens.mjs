// 기본 규격 검사(docs/화면_기준.md 4-1): CSS 파일의 간격·글자·굵기·줄 높이·둥글기·그림자·색·겹침·화면 폭·움직임 시간 값이 app.css :root 의 토큰 한 벌 밖이면 걸린다.
// arch-check.mjs 의 규칙 design-tokens 가 이 함수를 부른다. 기준선(지금 위반 수 묶어 두기)은 없다 — 예외는 아래 ALLOW 한곳에 까닭과 함께.
// 입력 칸(input·select·textarea·.sel) 테두리는 사이트 어디서나 var(--input-line) 하나(옅은 구분선 --line 등을 쓰면 바탕에서 안 보임 — #154 검수 M-1). 화면 코드 style= 쪽은 arch-check 의 input-line 규칙.
// 대상: web/src 의 .css 파일. 화면 코드(TS) 안 style="…" 은 아직 대상이 아니다(옮기는 차례: 화면_기준 4-1 '남은 일').

/** 예외(한곳에). files = 파일 경로 정규식, sel = 규칙 머리(선택자) 정규식. 둘 중 맞는 것이 있으면 그 안은 보지 않는다 */
export const ALLOW = [
  { files: /^web\/src\/areas\/admission\//, why: "입시: 뼈대 차례 3 에서 옮김(다른 일꾼이 고치는 중이라 이번에 손대지 않음)" },
  { sel: /^(?::root|body\.yonsei)\b/, why: "토큰을 정하는 곳(값이 여기에만 있다)" },
  { sel: /^\.mrp(?![\w-])|^\.mrp-stage\b/, why: "모의고사 성적표 종이(A4·PDF·이미지): 원본 성적표 모양 그대로(D-12). 종이 전용 토큰 --rp-* 만 쓴다" },
  { sel: /^\.ana-paper\b/, why: "문항 분석 저장 그림(PNG·PDF): 원본 리포트 모양 그대로(D-13). 종이 전용 변수(.ana-paper 안)만 쓴다" },
  { sel: /^\.rs(?![\w-])/, why: "문항 리포트 화면 카드: 원본 배치·크기 그대로 옮김(D-13, 저장 그림과 같은 크기여야 함)" },
  { sel: /^@(?:keyframes|property|font-face|page)\b/, why: "움직임·글꼴·인쇄 쪽 정의(간격·색 규격과 무관)" },
  { sel: /^@media\s+print\b/, why: "인쇄 전용(종이 크기 기준)" },
  { sel: /^@media\s*\(prefers-reduced-motion/, why: "움직임 줄이기: 모든 움직임을 1ms 로 끄는 한곳(값이 아니라 끄기)" },
];
const SPACE = /^(gap|row-gap|column-gap|padding(?:-[a-z]+)?|margin(?:-[a-z]+)?)$/;
const COLOR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/;
/** 이름 색(red·white…, #154 검수 L-2). transparent·currentColor 는 토큰이 아니어도 된다. 따옴표 글·url(…) 안은 보지 않는다 */
const NAMED = new RegExp(String.raw`(?<![\w-])(?:aliceblue|antiquewhite|aqua|aquamarine|azure|beige|bisque|black|blanchedalmond|blue|blueviolet|brown|burlywood|cadetblue|chartreuse|chocolate|coral|cornflowerblue|cornsilk|crimson|cyan|darkblue|darkcyan|darkgoldenrod|darkgray|darkgreen|darkgrey|darkkhaki|darkmagenta|darkolivegreen|darkorange|darkorchid|darkred|darksalmon|darkseagreen|darkslateblue|darkslategray|darkslategrey|darkturquoise|darkviolet|deeppink|deepskyblue|dimgray|dimgrey|dodgerblue|firebrick|floralwhite|forestgreen|fuchsia|gainsboro|ghostwhite|gold|goldenrod|gray|green|greenyellow|grey|honeydew|hotpink|indianred|indigo|ivory|khaki|lavender|lavenderblush|lawngreen|lemonchiffon|lightblue|lightcoral|lightcyan|lightgoldenrodyellow|lightgray|lightgreen|lightgrey|lightpink|lightsalmon|lightseagreen|lightskyblue|lightslategray|lightslategrey|lightsteelblue|lightyellow|lime|limegreen|linen|magenta|maroon|mediumaquamarine|mediumblue|mediumorchid|mediumpurple|mediumseagreen|mediumslateblue|mediumspringgreen|mediumturquoise|mediumvioletred|midnightblue|mintcream|mistyrose|moccasin|navajowhite|navy|oldlace|olive|olivedrab|orange|orangered|orchid|palegoldenrod|palegreen|paleturquoise|palevioletred|papayawhip|peachpuff|peru|pink|plum|powderblue|purple|rebeccapurple|red|rosybrown|royalblue|saddlebrown|salmon|sandybrown|seagreen|seashell|sienna|silver|skyblue|slateblue|slategray|slategrey|snow|springgreen|steelblue|tan|teal|thistle|tomato|turquoise|violet|wheat|white|whitesmoke|yellow|yellowgreen)(?![\w-])`, "i");
const NO_NAMED_PROP = /^(?:font-family|content|grid(?:-[a-z-]+)?|animation(?:-name)?|transition(?:-property)?|will-change|counter-[a-z]+|list-style(?:-type)?|quotes)$/;
/** 입력 칸 선택자 · 입력 칸에 쓰면 안 되는 옅은 선 토큰 */
export const INPUT_SEL = /(?:^|[\s,>+~(])(?:input|select|textarea)\b|\.sel\b/;
export const FAINT_LINE = /var\(--(?:line2?|tr-line|brand-line)\)/;
const OK_W = new Set(["400", "600", "700", "normal", "inherit"]);
const OK_LH = new Set(["0", "1", "1.25", "1.45", "1.7", "normal", "inherit"]);
const OK_MQ = new Set([359, 360, 767, 768, 1099, 1100, 1399, 1400]);
const noVar = (v) => v.replace(/var\([^()]*(?:\([^()]*\))?[^()]*\)/g, "");

function decl(prop, v) {
  const p = prop.toLowerCase(); const val = v.replace(/\s*!important$/, "").trim(); const bare = noVar(val);
  if (COLOR.test(val)) return "색 글자(#·rgb·hsl) → 토큰 var(--…)";
  if (!NO_NAMED_PROP.test(p) && NAMED.test(bare.replace(/url\([^)]*\)|"[^"]*"|'[^']*'/g, ""))) return "이름 색(red·white…) → 토큰 var(--…)(transparent·currentColor 만 그대로)";
  if (SPACE.test(p) && /\d*\.?\d+px/.test(bare)) return "간격 px → var(--sp-1~7)·var(--sp-hair)·var(--sp-dense)";
  if (p === "font-size" && !/^(?:var\(--fs-[a-z]+\)|0|inherit|100%)$/.test(val)) return "글자 크기 → var(--fs-xs·s·m·l·xl·xxl·num)";
  if (p === "font-weight" && !OK_W.has(val)) return "굵기는 400·600·700 셋";
  if (p === "line-height" && !OK_LH.has(val) && !/^var\(--/.test(val)) return "줄 높이는 1·1.25·1.45·1.7";
  if (p === "border-radius" && val.split(/\s+/).some((x) => !/^(?:var\(--r(?:-[a-z]+)?\)|0|50%|inherit)$/.test(x))) return "둥글기 → var(--r-s·m·l·xl·pill)·50%";
  if (p === "z-index" && !/^(?:var\(--z-[a-z]+\)|[0-3]|auto|-1)$/.test(val)) return "겹침 순서 → var(--z-sticky·top·pop·modal) 또는 0~3(칸 안)";
  if (p === "box-shadow" && !/^(?:none|var\(--sh-[a-z0-9]+\)|inset\b.*)$/.test(val)) return "그림자 → var(--sh-1·pop·ring)·none·inset(테두리 대신)";
  if (p === "font" && /\d/.test(bare)) return "font 줄임 글에 크기·굵기 숫자를 쓰지 않는다(따로 토큰으로)";
  if (/^(transition|animation)(-duration|-delay)?$/.test(p) && /(?<![\w.-])\d*\.?\d+m?s\b/.test(bare)) return "움직임 시간 → var(--dur-fast·mid·slow), 곡선 var(--ease-out·in)";
  if (/^(transition|animation)(-timing-function)?$/.test(p) && /cubic-bezier\(/.test(bare)) return "움직임 곡선 → var(--ease-out·in)";
  return "";
}

/** CSS 글 하나를 보고 걸린 것 ["선택자 { 속성: 값 } — 까닭"] */
export function tokenHits(src, file) {
  if (ALLOW.some((a) => a.files?.test(file))) return [];
  const hits = []; const stack = []; let buf = ""; let i = 0;
  const allowed = () => stack.some((s) => ALLOW.some((a) => a.sel?.test(s)));
  const flush = () => {
    const sel = stack[stack.length - 1] ?? "";
    const m = buf.replace(/\/\*[\s\S]*?\*\//g, "").match(/^\s*([a-zA-Z-]+)\s*:\s*([\s\S]+?)\s*$/);
    if (m && sel && !/^@/.test(sel) && !m[1].startsWith("--") && !allowed()) {
      const why = INPUT_SEL.test(sel) && /^border(?:-(?:top|right|bottom|left))?(?:-color)?$/i.test(m[1]) && FAINT_LINE.test(m[2])
        ? "입력 칸 테두리 → var(--input-line)(흰·회색·고른 줄 바탕 모두 3:1)" : decl(m[1], m[2]);
      if (why) hits.push(`${sel.slice(0, 60)} { ${m[1]}:${m[2].slice(0, 60)} } — ${why}`);
    }
    buf = "";
  };
  while (i < src.length) {
    if (src.startsWith("/*", i)) { const j = src.indexOf("*/", i) + 2; i = j > 1 ? j : src.length; continue; }
    const c = src[i];
    if (c === '"' || c === "'") { const j = src.indexOf(c, i + 1) + 1; buf += src.slice(i, j); i = j; continue; }
    if (c === "{") {
      const pre = buf.trim(); buf = ""; stack.push(pre);
      const mq = pre.match(/^@media\b(.*)$/);
      if (mq && !allowed()) for (const w of mq[1].matchAll(/(?:max|min)-width\s*:\s*(\d+)px/g)) if (!OK_MQ.has(+w[1])) hits.push(`${pre} — 화면 폭 기준은 359·767·1099·1399(min 은 +1)`);
      i++; continue;
    }
    if (c === "}") { flush(); stack.pop(); i++; continue; }
    if (c === ";") { if (stack.length) flush(); else buf = ""; i++; continue; } // 맨 바깥 ; (@import 등)는 다음 규칙 머리에 섞이지 않게 버림
    buf += c; i++;
  }
  return hits;
}
