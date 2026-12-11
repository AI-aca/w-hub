#!/usr/bin/env node
// 화면 기준 검사(docs/화면_기준.md): 코드 글자만 보고 기준 위반을 잡는다. 화면을 띄워 보는 검사는 tests/e2e/uiux.spec.ts.
//   node tools/ui-check.mjs            검사(위반이 기준 파일보다 늘면 실패)
//   node tools/ui-check.mjs --self     규칙마다 위반 표본은 걸리고 정상 표본은 안 걸리는지 확인
//   node tools/ui-check.mjs --write    위반을 고친 뒤 기준 파일(tools/ui-baseline.json)을 지금 수로 다시 쓴다(줄어든 것만 커밋)
// 규칙
//   unit  (엄격) CSS 길이는 px(+ %, vh·vw, fr, 인쇄용 mm). rem·em·pt 등 글자 기준 단위는 쓰지 않는다(전역 규칙 5).
//   color (늘리지 않기) 색은 app.css 의 :root·body.yonsei 토큰(var(--…))으로만. 그 밖의 색 글자(#hex·rgb()·hsl())는 파일별 개수가 기준보다 늘면 실패.
//   word  (늘리지 않기) 화면 글자에서 같은 뜻의 다른 말을 하나로: 표(WORDS)의 '안 쓰는 말'이 파일별 개수보다 늘면 실패. 주석은 보지 않는다.
//   ban   (엄격, 예외 0) 화면_기준 6-2 1·4: 글 칸(textarea)은 공용 부품 grow() 하나로(손잡이 없이 글 길이만큼) · CSS resize 는 none 만 ·
//         아직 안 된 것을 드러내는 말('N단계'·'옮기는 중'·'준비 중')을 화면에 쓰지 않는다(인쇄 성적표처럼 원본 글자 그대로인 곳만 keep).
// 지금 있는 위반은 tools/ui-baseline.json 에 적혀 있다(고칠 차례: docs/계획서.md 14장 '화면 다시 만들기'). 기준 파일은 줄이기만 한다.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BASE = join(ROOT, "tools/ui-baseline.json");
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const rel = (p) => relative(ROOT, p).split(sep).join("/");

const BAD_UNIT = /(?<![\w.-])-?\d*\.?\d+(rem|em|pt|ex|ch|cm|in|pc|vmin|vmax)\b/g;
const COLOR = /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}\b|\b(?:rgba?|hsla?)\(\s*\d[^)]*\)/g;
/** 같은 뜻의 다른 말: bad(정규식) → good(쓸 말). 근거는 docs/화면_기준.md 2장 */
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
  // 화면 고치기 2차(총괄 결정 2026-12-06): 같은 뜻을 두 말로 섞지 않게
  { bad: /(?<![가-힣])고등(?![가-힣]|\s*:)/g, good: "고등학교", why: "학교급은 '중학교·고등학교'(내신·분석 같은 말, 한 단추 묶음 안에서 섞지 않음)" },
  { bad: /(?:수학|과학|\})\s?계(?![가-힣])/g, good: "수학 합계·과학 합계", why: "'수학 계'·'수학계'는 줄인 말 — '수학 합계'(모의 입력·종합성적·수업 모의고사 칸 같은 말)",
    keep: { "web/src/areas/scores/report_view.ts": "학생에게 주는 모의고사 성적표(인쇄 2쪽)는 원본과 글자까지 같게 맞춘 화면(mock_report 시험이 원본과 대조) — 일부러 '수학 계' 그대로" } },
  { bad: /코멘트 작성자/g, good: "총평 작성자", why: "분석 화면은 '총평'(목록 머리·입력 칸 같은 말)" },
  { bad: /수업태도|적극성/g, good: "태도 점수·발표 점수", why: "평가 대시보드 값은 성적 입력의 '태도 지적'·'발표'를 100점으로 바꾼 점수 — 어디서 온 값인지 보이게" },
  { bad: /(?<![가-힣]\s?)대시보드|수업\s?대시보드/g, good: "수업 현황 · 평가 대시보드", why: "'대시보드'만·'수업 대시보드'는 어느 화면인지 모름 — 수업 › 운영은 '수업 현황', 평가는 '평가 대시보드'" },
  { bad: /(?<=[>"'`])(?:실전|영과)(?=[<"'`])/g, good: "실전특강·영재학교·과학고", why: "학생 목록 칩은 줄이지 않은 이름(좁으면 칩 모양·줄바꿈으로 맞춤)" },
  { bad: /toLocaleDateString|toLocaleTimeString|toLocaleString\(\s*["'`]ko|new Date\([^)]*\)\.toLocaleString\(\)|getMonth\(\)\s*\+\s*1\s*\}\s*\/|slice\(5,\s*7\)\}\//g, good: "ymd() · mdw() · ymdhm() · hm() (2026-12-05 (토) · 좁은 칸 12-05 (토))", why: "날짜 모양은 하나 — 손으로 날짜를 만들지 말고 shared/ui/ui.ts 의 ymd·mdw·ymdhm·hm 을 씀(화면_기준 1-13). 숫자 자리 쉼표는 인자 없는 toLocaleString()" },
  { bad: /<th\b[^>]*>\s*(?:No\.?|#)\s*<\/th>/g, good: "번호 · 순서", why: "표 머리는 기호·영어 대신 말: 학생 번호 칸 '번호', 줄 순서 칸 '순서'(화면_기준 1-5)",
    keep: { "web/src/areas/analysis/paper_view.ts": "문항 리포트 그림은 원본과 글자까지 같게 맞춘 화면(paper_compare 시험이 원본과 대조) — 일부러 'No.' 그대로" } },
  { bad: /엑셀로? 저장/g, good: "엑셀로 내보내기", why: "엑셀 파일 내려받기 단추는 '엑셀로 내보내기' 하나(이미지로 저장·PDF로 저장과 구분)" },
  { bad: /<button\b(?:(?!<\/button>)[\s\S])*?(?![◀▶])\p{Extended_Pictographic}/gu, good: "글자 단추(그림 문자 없이)", why: "단추에 그림 문자(📋·🗑 등)를 넣지 않음 — 글자만(✕·★·↑·◀·▶ 같은 기호 단추는 aria-label 과 함께 허용)" },
];

/** 엄격 규칙(예외 0, 기준 파일 없음) */
const BANS = [
  { bad: /<textarea\b(?![^>]*\$\{grow\(\)\})/g, ts: true, why: "글 칸은 <textarea ${grow()} …> — 손잡이 없이 글 길이만큼 늘고 줄어드는 공용 부품(shared/ui/textbox.ts)" },
  { bad: /resize\s*:\s*(?!none)[a-z-]+/g, css: true, ts: true, why: "글 칸 크기 손잡이는 두지 않는다(resize:none 만, 높이는 grow() 가 맞춤)" },
  { bad: /\d+\s?단계/g, ts: true, why: "'N단계'는 만드는 차례 말 — 화면에 쓰지 않는다",
    keep: { "web/src/areas/scores/report_view.ts": "학생에게 주는 모의고사 성적표(인쇄)는 원본과 글자까지 같게 맞춘 화면 — '2단계 지필'은 입시 전형 이름" } },
  { bad: /옮기는 중|준비 중/g, ts: true, why: "아직 안 된 것은 숨긴다(화면_기준 1-6) — '옮기는 중'·'준비 중'을 화면에 쓰지 않는다" },
  { bad: /(?<![A-Za-z_])DB(?![A-Za-z_])/g, ts: true, why: "개발 약어 'DB'를 화면에 쓰지 않는다(화면_기준 2-3) — '저장된 자료'처럼 쉬운 말로(확인 창 글은 화면 시험이 열지 않아 여기서 막는다)" },
  { bad: /(?<!<div class="[^"]*\btbox\b[^"]*"(?: style="[^"]*")?>\s*)<table\b/g, ts: true, why: "표는 공용 표 상자 <div class=\"tbox\"> 바로 안에 둔다(화면_기준 4-3) — 좁은 화면에서 표가 그 상자 안에서만 옆으로 밀리고 본문·카드 밖으로 나가지 않게" },
  { bad: /\\u00a0|&nbsp;|\u00a0/g, ts: true, css: true, why: "줄이 안 나뉘는 띄어쓰기 글자(U+00A0)를 값에 넣지 않는다 — 복사·내려받기·검색에 섞임. 줄바꿈 막기는 그릴 때 nw·dt·dtcell 로" },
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
  const hits = { unit: {}, color: {}, word: {}, ban: {} };
  const inc = (r, k) => { hits[r][k] = (hits[r][k] ?? 0) + 1; };
  for (const m of (css ? s : styleParts(s)).matchAll(BAD_UNIT)) inc("unit", m[0].trim());
  for (const m of (css ? dropTokens(s) : s).matchAll(COLOR)) {
    if (!css && /&#/.test(s.slice(Math.max(0, m.index - 2), m.index + 1))) continue;
    inc("color", m[0].toLowerCase().replace(/\s+/g, ""));
  }
  // keep: 일부러 남긴 파일(원본 글자 대조 대상 등)은 그 규칙에서 뺀다 — 이유는 규칙의 keep 에 적는다
  for (const b of BANS) { if ((css ? !b.css : !b.ts) || b.keep?.[file]) continue; for (const m of s.matchAll(b.bad)) inc("ban", `${m[0]} → ${b.why}`); }
  if (!css) for (const w of WORDS) { if (w.keep?.[file]) continue; for (const m of s.matchAll(w.bad)) { void m; inc("word", `${w.bad.source} → ${w.good}`); } }
  return hits;
}

function collect() {
  const files = walk(join(ROOT, "web/src")).map(rel).filter((f) => /\.(ts|css)$/.test(f));
  const all = { unit: {}, color: {}, word: {}, ban: {} };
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
    ["a.ts", 'const L = [["고", "고등"]];', "word", 1], ["a.ts", 'html`<th>수학 계</th>`', "word", 1], ["a.ts", 'html`<th>${SUBJ_KO[sb]} 계</th>`', "word", 1],
    ["a.ts", 'html`<label>코멘트 작성자</label>`', "word", 1], ["a.ts", 'const L = ["수업태도", "적극성"];', "word", 1], ["a.ts", '{ label: "대시보드" }', "word", 1],
    ["a.ts", 'const SHORT = { a: "실전", b: "영과" };', "word", 1], ["a.ts", 'const t = new Date(v).toLocaleDateString("ko-KR");', "word", 1],
    ["a.ts", 'const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;', "word", 1],
    ["a.ts", 'html`<th>No</th>`', "word", 1], ["a.ts", 'html`<th class="c">#</th>`', "word", 1], ["a.ts", 'html`<button>엑셀로 저장</button>`', "word", 1],
    ["a.ts", 'html`<button class="btn" @click=${() => copy()}>📋 복사</button>`', "word", 1], ["a.ts", 'const t = d.toLocaleString("ko-KR");', "word", 1],
    ["a.ts", "const t = d.toLocaleTimeString();", "word", 1], ["a.ts", "const t = `${d.getMonth()+1}/${d.getDate()}`;", "word", 1],
    ["a.ts", 'html`<th>수학계</th>`', "word", 1], ["a.ts", 'html`<h3>수업 대시보드</h3>`', "word", 1],
    ["web/src/areas/scores/report_view.ts", 'html`<th>수학 계</th>`', "word", 0], ["web/src/areas/analysis/paper_view.ts", 'html`<th class="no">No.</th>`', "word", 0],
    ["a.ts", 'html`<button aria-label="앞">◀</button><button>🗑 삭제</button>`', "word", 1],
    ["a.ts", 'html`<button title="삭제" aria-label="삭제">✕</button><button aria-label="중요">★</button><button>↑</button><button aria-label="앞 학생">◀</button><button aria-label="다음 학생">▶</button><th>번호</th><th>순서</th><button>엑셀로 내보내기</button><b>수학 계열</b> ${n.toLocaleString()}`', "word", 0],
    ["a.ts", 'html`<textarea rows="3"></textarea>`', "ban", 1], ["a.css", ".x{resize:vertical}", "ban", 1], ["a.ts", 'html`<p>5단계 자료</p>`', "ban", 1],
    ["a.ts", 'html`<span>옮기는 중</span>`', "ban", 1], ["a.ts", 'html`<p>준비 중입니다</p>`', "ban", 1],
    ["a.ts", 'html`<textarea ${grow()} .value=${v}></textarea>` // 5단계 준비 중', "ban", 0], ["a.css", "textarea{resize:none}", "ban", 0],
    ["web/src/areas/scores/report_view.ts", 'html`<p>2단계 지필</p>`', "ban", 0],
    ["a.ts", 'ask("시험 삭제", "점수는 DB 에 남습니다")', "ban", 1], ["a.ts", 'const DBX = 1; // DB 에 남김', "ban", 0],
    ["a.ts", 'html`<div class="card"><table class="t"></table></div>`', "ban", 1], ["a.ts", 'html`<div class="card" style="overflow:auto">\n  <table class="g"></table></div>`', "ban", 1],
    ["a.ts", 'html`<div class="tbox"><table class="t"></table></div><div class="gridwrap tbox" style="x">\n <table class="g"></table></div>`', "ban", 0],
    ["a.ts", 'const s = `12-05\\u00a0(토)`;', "ban", 1], ["a.ts", 'html`<b>&nbsp;</b>`', "ban", 1], ["a.ts", 'const s = "12-05\u00a0(토)";', "ban", 1], ["a.ts", 'const s = `12-05 (토)`;', "ban", 0],
    ["a.ts", 'html`<b>고등학교 · 수학 합계 · 총평 작성자 · 태도 점수 · 평가 대시보드 · 수업 현황 · 실전특강 · ${ymd(d)} · ${n.toLocaleString()}</b>`', "word", 0],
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
for (const [f, h] of Object.entries(now.ban)) for (const [k, n] of Object.entries(h)) errs.push(`[ban] ${f}: ${k} (${n}곳, 예외 없음)`);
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
