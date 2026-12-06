#!/usr/bin/env node
// 화면 기준 검사(docs/화면_기준.md): 코드 글자만 보고 기준 위반을 잡는다. 화면을 띄워 보는 검사는 tests/e2e/uiux.spec.ts.
//   node tools/ui-check.mjs            검사(위반이 기준 파일보다 늘면 실패)
//   node tools/ui-check.mjs --self     규칙마다 위반 표본은 걸리고 정상 표본은 안 걸리는지 확인
//   node tools/ui-check.mjs --write    위반을 고친 뒤 기준 파일(tools/ui-baseline.json)을 지금 수로 다시 쓴다(줄어든 것만 커밋)
// 규칙
//   unit  (엄격) CSS 길이는 px(+ %, vh·vw, fr, 인쇄용 mm). rem·em·pt 등 글자 기준 단위는 쓰지 않는다(전역 규칙 5).
//   color (늘리지 않기) 색은 app.css 의 :root·body.yonsei 토큰(var(--…))으로만. 그 밖의 색 글자(#hex·rgb()·hsl())는 파일별 개수가 기준보다 늘면 실패.
//   word  (늘리지 않기) 화면 글자에서 같은 뜻의 다른 말을 하나로: 표(WORDS)의 '안 쓰는 말'이 파일별 개수보다 늘면 실패. 주석은 보지 않는다.
// 지금 있는 위반은 tools/ui-baseline.json 에 적혀 있다(고칠 목록: docs/화면_기준.md 7절). 기준 파일은 줄이기만 한다.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BASE = join(ROOT, "tools/ui-baseline.json");
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const rel = (p) => relative(ROOT, p).split(sep).join("/");

const BAD_UNIT = /(?<![\w.-])-?\d*\.?\d+(rem|em|pt|ex|ch|cm|in|pc|vmin|vmax)\b/g;
const COLOR = /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}\b|\b(?:rgba?|hsla?)\(\s*\d[^)]*\)/g;
/** 같은 뜻의 다른 말: bad(정규식) → good(쓸 말). 근거는 docs/화면_기준.md 3절 */
const WORDS = [
  { bad: /선택하세요|선택해 ?주세요|선택하십시오/g, good: "고르세요", why: "화면 안내는 '고르세요'(쉬운 말). 지금 코드의 다수(66곳)가 '고르'" },
  { bad: /주말반/g, good: "실전특강", why: "57번 6절 이름: 주말반 → 실전특강" },
  { bad: /(?<![A-Za-z0-9])[PQTV]반/g, good: "W1반·W2반…", why: "57번 6절 이름: P·T·Q·V반 → W1~W4반" },
  { bad: /새로고침/g, good: "새로 고침", why: "지금 코드는 모두 '새로 고침'(띄어 씀)" },
  { bad: /저장되었습니다/g, good: "저장했습니다", why: "지금 코드는 '저장했습니다'(27곳)" },
  { bad: /에러|로딩|(?<![A-Za-z])(?:Loading|Error:)/g, good: "오류 · 불러오는 중…", why: "개발 용어 대신 쉬운 말" },
  { bad: /[가-힣]\.\.\.(?![.\w])/g, good: "…", why: "말줄임은 '…' 한 글자(지금 '불러오는 중…' 34곳)" },
  { bad: /관리자에게/g, good: "원장님께", why: "권한 요청 안내는 '원장님께'(지금 5곳)" },
  { bad: /지우기|지울까요|지웠습니다/g, good: "삭제", why: "원장님 결정(2026-12-05): 지우는 단추·확인 창·알림 말은 '삭제' 하나로" },
  { bad: /이미지 저장/g, good: "이미지로 저장", why: "그림 내려받기 단추는 '이미지로 저장'(엑셀로 내보내기·PDF로 저장과 같은 모양)" },
  { bad: /\+(?:\d+|\$\{[^}]+\})(?:줄|문항)/g, good: "+ 1줄 (띄어 씀)", why: "줄 더하기 단추는 '+ 1줄'·'+ 5문항'처럼 + 뒤를 띄어 씀" },
];

/** 주석 지우기: CSS 는 블록 주석, TS 는 블록 주석과 줄 주석(주소의 // 는 남김) */
const strip = (src, css) => {
  let s = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  if (!css) s = s.replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, p) => p + " ".repeat(m.length - p.length));
  return s;
};
/** app.css 의 토큰 정의(:root{…}, body.yonsei{…})는 색 검사에서 뺀다 */
const dropTokens = (s) => s.replace(/(:root|body\.yonsei)\s*\{[^}]*\}/g, (m) => m.replace(/[^\n]/g, " "));
/** TS 에서 CSS 가 들어가는 곳만: style="…"·style=${…}·css 글자(.css 파일은 전부) */
const styleParts = (s) => [...s.matchAll(/style=\$?\{?\s*[`"']([^`"']*)[`"']/g)].map((m) => m[1]).join("\n");

function scan(file, src) {
  const css = file.endsWith(".css");
  const s = strip(src, css);
  const hits = { unit: {}, color: {}, word: {} };
  const inc = (r, k) => { hits[r][k] = (hits[r][k] ?? 0) + 1; };
  for (const m of (css ? s : styleParts(s)).matchAll(BAD_UNIT)) inc("unit", m[0].trim());
  for (const m of (css ? dropTokens(s) : s).matchAll(COLOR)) {
    if (!css && /&#/.test(s.slice(Math.max(0, m.index - 2), m.index + 1))) continue;
    inc("color", m[0].toLowerCase().replace(/\s+/g, ""));
  }
  if (!css) for (const w of WORDS) for (const m of s.matchAll(w.bad)) { void m; inc("word", `${w.bad.source} → ${w.good}`); }
  return hits;
}

function collect() {
  const files = walk(join(ROOT, "web/src")).map(rel).filter((f) => /\.(ts|css)$/.test(f));
  const all = { unit: {}, color: {}, word: {} };
  for (const f of files) {
    const h = scan(f, readFileSync(join(ROOT, f), "utf8"));
    for (const r of Object.keys(all)) if (Object.keys(h[r]).length) all[r][f] = h[r];
  }
  return all;
}

if (process.argv.includes("--self")) {
  const cases = [
    ["a.css", ".x{font-size:1.2rem}", "unit", 1], ["a.css", ".x{margin:2em 0}", "unit", 1], ["a.ts", 'html`<b style="padding:.5em">`', "unit", 1],
    ["a.css", ".x{width:calc(100% - 12px);height:90vh;grid-template-columns:1fr 2fr}", "unit", 0], ["a.ts", "const em = x.pt + y.ch; // 1rem", "unit", 0],
    ["a.css", ".x{color:#abc}", "color", 1], ["a.ts", 'html`<i style="color:rgba(0,0,0,.5)">`', "color", 1],
    ["a.css", ":root{--ink:#111} .x{color:var(--ink)}", "color", 0], ["a.ts", "// #fff 주석", "color", 0],
    ["a.ts", 'toast("학교를 선택하세요")', "word", 1], ["a.ts", 'html`<b>주말반</b>`', "word", 1], ["a.ts", 'const p = "P반";', "word", 1],
    ["a.ts", "const a = [...b]; // 주말반", "word", 0], ["a.ts", "S.termLoading = 0;", "word", 0], ["a.ts", 'html`<b>W1반 · 불러오는 중…</b>`', "word", 0],
    ["a.ts", 'html`<button>지우기</button>`', "word", 1], ["a.ts", 'html`<button>+${n}줄</button>`', "word", 1], ["a.ts", 'html`<button>이미지 저장</button>`', "word", 1],
    ["a.ts", 'html`<button>삭제</button><button>+ ${n}줄</button><button>이미지로 저장</button>`', "word", 0],
  ];
  let bad = 0;
  for (const [f, src, rule, want] of cases) {
    const n = Object.values(scan(f, src)[rule]).reduce((a, b) => a + b, 0);
    if ((n > 0) !== (want > 0)) { console.error(`표본 실패: [${rule}] ${src} → ${n}건(기대 ${want ? "걸림" : "안 걸림"})`); bad++; }
  }
  console.log(bad ? `화면 기준 표본 실패 ${bad}건` : `화면 기준 표본 ${cases.length}개 모두 기대대로`);
  process.exit(bad ? 1 : 0);
}

const now = collect();
if (process.argv.includes("--write")) {
  writeFileSync(BASE, JSON.stringify({ color: now.color, word: now.word }, null, 1) + "\n");
  console.log("tools/ui-baseline.json 을 지금 수로 다시 썼습니다. git diff 로 늘어난 줄이 없는지 확인하세요.");
  process.exit(0);
}
const base = JSON.parse(readFileSync(BASE, "utf8"));
const errs = [], fewer = [];
for (const [f, h] of Object.entries(now.unit)) for (const [k, n] of Object.entries(h)) errs.push(`[unit] ${f}: ${k} ${n}곳 → px 로(rem·em·pt 등 글자 기준 단위 금지, 전역 규칙 5)`);
for (const r of ["color", "word"]) {
  for (const [f, h] of Object.entries(now[r])) for (const [k, n] of Object.entries(h)) {
    const b = base[r]?.[f]?.[k] ?? 0;
    if (n > b) errs.push(`[${r}] ${f}: ${k} ${b} → ${n}곳 ` + (r === "color" ? "→ app.css 의 색 토큰 var(--…) 을 쓰세요(새 색이 꼭 필요하면 :root 에 토큰으로 더하고 docs/화면_기준.md 1절에 적기)" : `→ '${k.split(" → ")[1]}' 로(${WORDS.find((w) => k.startsWith(w.bad.source))?.why})`));
  }
  for (const [f, h] of Object.entries(base[r] ?? {})) for (const [k, b] of Object.entries(h)) if ((now[r][f]?.[k] ?? 0) < b) fewer.push(`[${r}] ${f}: ${k} ${b} → ${now[r][f]?.[k] ?? 0}`);
}
if (fewer.length) console.log(`화면 기준: 줄어든 위반 ${fewer.length}건 — node tools/ui-check.mjs --write 로 기준 파일을 줄여 커밋하세요.\n  ${fewer.join("\n  ")}`);
for (const e of errs) console.error("✗ " + e);
if (errs.length) { console.error(`화면 기준 검사 실패 ${errs.length}건 (기준: docs/화면_기준.md)`); process.exit(1); }
console.log("화면 기준 검사 통과");
