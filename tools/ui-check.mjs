#!/usr/bin/env node
// 화면 기준 검사(docs/화면_기준.md): 코드 글자만 보고 기준 위반을 잡는다. 화면을 띄워 보는 검사는 tests/e2e/uiux.spec.ts.
//   node tools/ui-check.mjs            검사(위반이 기준 파일보다 늘면 실패)
//   node tools/ui-check.mjs --self     규칙마다 위반 표본은 걸리고 정상 표본은 안 걸리는지 확인
//   node tools/ui-check.mjs --write    위반을 고친 뒤 기준 파일(tools/ui-baseline.json)을 지금 수로 다시 쓴다(줄어든 것만 커밋)
// 규칙
//   unit  (엄격) CSS 길이는 px(+ %, vh·vw, fr, 인쇄용 mm). rem·em·pt 등 글자 기준 단위는 쓰지 않는다(전역 규칙 5).
//   color (늘리지 않기) 색은 app.css 의 :root·body.yonsei 토큰(var(--…))으로만. 그 밖의 색 글자(#hex·rgb()·hsl())는 파일별 개수가 기준보다 늘면 실패.
//   word  (늘리지 않기) 화면 글자에서 같은 뜻의 다른 말을 하나로: 표(WORDS)의 '안 쓰는 말'이 파일별 개수보다 늘면 실패. 주석은 보지 않는다.
//         WORDS 는 코드 글자 전체, 낱말 통일 26묶음(tools/ui-words.mjs)은 화면에 보이는 글자 토막(tools/ui-text.mjs)만 본다 — 저장 값을 견주는 곳은 걸리지 않는다.
//   ban   (엄격, 예외 0) 화면_기준 6-2 1·4: 글 칸(textarea)은 공용 부품 grow() 하나로(손잡이 없이 글 길이만큼) · CSS resize 는 none 만 ·
//         아직 안 된 것을 드러내는 말('N단계'·'옮기는 중'·'준비 중')을 화면에 쓰지 않는다(인쇄 성적표처럼 원본 글자 그대로인 곳만 keep).
//         html`…` 의 정적 글자(${…}·<…> 뺀 것)에 개발 글자(ver·ID·null·undefined·NaN) · 브라우저 기본 파일 칸 · 메일 앞부분을 이름 대신 쓰기(화면_기준 2-3).
//   live  (늘리지 않기) 사람이 고치는 칸의 값 묶음 .value=${…}·.checked=${…} 는 live(…) 로. lit 는 마지막으로 넣은 값과만 견줘서, 상태를 되돌려도(버리기·취소·다시 불러오기)
//         그 값이 전과 같으면 칸을 고치지 않아 버린 글이 남아 보이고 그대로 저장될 수 있다(#163 검사에서 드러남). 지금 있는 것은 파일별 개수가 기준보다 늘면 실패.
//   규칙 옵션: keep(일부러 남긴 파일 → 이유) · only(이 경로에서만 보는 규칙, 정규식) · html(html`…` 정적 글자만 본다)
// 지금 있는 위반은 tools/ui-baseline.json 에 적혀 있다(고칠 차례: docs/계획서.md 14장 '화면 다시 만들기'). 기준 파일은 줄이기만 한다.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isLabel, shownText } from "./ui-text.mjs";
import { isServer, SEEN_WORDS, seenHit, seenKey, srvSkip } from "./ui-words.mjs";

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
  { bad: /지우기|지울까요|지웠습니다/g, good: "삭제", why: "원장님 결정(2026-12-05): 지우는 단추·확인 창·알림 말은 '삭제' 하나로" },
  { bad: /이미지 저장/g, good: "이미지로 저장", why: "그림 내려받기 단추는 '이미지로 저장'(엑셀로 내보내기·PDF로 저장과 같은 모양)" },
  { bad: /\+(?:\d+|\$\{[^}]+\})(?:줄|문항)/g, good: "+ 1줄 (띄어 씀)", why: "줄 더하기 단추는 '+ 1줄'·'+ 5문항'처럼 + 뒤를 띄어 씀" },
  // 화면 고치기 2차(총괄 결정 2026-12-06): 같은 뜻을 두 말로 섞지 않게
  { bad: /(?<![가-힣])고등(?![가-힣]|\s*:)/g, good: "고등학교", why: "학교급은 '중학교·고등학교'(내신·분석 같은 말, 한 단추 묶음 안에서 섞지 않음)" },
  { bad: /(?:수학|과학|\})\s?계(?![가-힣])/g, good: "수학 합계·과학 합계", why: "'수학 계'·'수학계'는 줄인 말 — '수학 합계'(모의 입력·종합성적·수업 모의고사 칸 같은 말)",
    keep: { "web/src/areas/scores/report_view.ts": "학생에게 주는 모의고사 성적표(인쇄 2쪽)는 원본과 글자까지 같게 맞춘 화면(mock_report 시험이 원본과 대조) — 일부러 '수학 계' 그대로" } },
  { bad: /코멘트 작성자/g, good: "총평 작성자", why: "분석 화면은 '총평'(목록 머리·입력 칸 같은 말)" },
  { bad: /수업태도|적극성/g, good: "태도 점수·발표 점수", why: "평가 › 반 명단 값은 성적 입력의 '태도 지적'·'발표'를 100점으로 바꾼 점수 — 어디서 온 값인지 보이게" },
  { bad: /(?<![가-힣]\s?)대시보드|수업\s?대시보드/g, good: "수업 현황 · 평가", why: "'대시보드'만·'수업 대시보드'는 어느 화면인지 모름 — 왼쪽 목록 이름은 '수업 현황'·'평가'" },
  { bad: /(?<=[>"'`])(?:실전|영과)(?=[<"'`])/g, good: "실전특강·영재학교·과학고", why: "학생 목록 칩은 줄이지 않은 이름(좁으면 칩 모양·줄바꿈으로 맞춤)" },
  { bad: /toLocaleDateString|toLocaleTimeString|toLocaleString\(\s*["'`]ko|new Date\([^)]*\)\.toLocaleString\(\)|getMonth\(\)\s*\+\s*1\s*\}\s*\/|slice\(5,\s*7\)\}\//g, good: "ymd() · mdw() · ymdhm() · hm() (2026-12-05 (토) · 좁은 칸 12-05 (토))", why: "날짜 모양은 하나 — 손으로 날짜를 만들지 말고 shared/ui/ui.ts 의 ymd·mdw·ymdhm·hm 을 씀(화면_기준 1-13). 숫자 자리 쉼표는 인자 없는 toLocaleString()" },
  { bad: /<th\b[^>]*>\s*(?:No\.?|#)\s*<\/th>/g, good: "번호 · 순서", why: "표 머리는 기호·영어 대신 말: 학생 번호 칸 '번호', 줄 순서 칸 '순서'(화면_기준 1-5)",
    keep: { "web/src/areas/analysis/paper_view.ts": "문항 리포트 그림은 원본과 글자까지 같게 맞춘 화면(paper_compare 시험이 원본과 대조) — 일부러 'No.' 그대로" } },
  { bad: /엑셀로? 저장/g, good: "엑셀로 내보내기", why: "엑셀 파일 내려받기 단추는 '엑셀로 내보내기' 하나(이미지로 저장·PDF로 저장과 구분)" },
  { bad: /<button\b(?:(?!<\/button>)[\s\S])*?(?![◀▶])\p{Extended_Pictographic}/gu, good: "글자 단추(그림 문자 없이)", why: "단추에 그림 문자(📋·🗑 등)를 넣지 않음 — 글자만(✕·★·↑·◀·▶ 같은 기호 단추는 aria-label 과 함께 허용)" },
  // 보강 8번(2026-12-12, 화면_기준 1-2·2-1·3-0): 화면 이름 통일
  { bad: /시험지\s*분석/g, good: "내신 기출 분석", why: "화면 이름은 '내신 기출 분석'(화면_기준 2-1)" },
  { bad: /칸\s*기록/g, good: "바뀐 내역", why: "고친 기록 화면은 '바뀐 내역'(화면_기준 1-2) — 옛 이름 '칸 기록'을 화면 글에 쓰지 않음" },
  { bad: /(?:왼쪽|사이드)\s*탭|(?:성적 입력|종합성적|순위별 정리|시험 목록|시험 설정|바뀐 내역|문항 입력|문항 리포트|출제 통계|기출 시험 목록|내신 설정|수업 현황|입력 현황|평가 대시보드|학생 리포트|집중관리|과목 경보)\s*탭/g,
    good: "화면(왼쪽 화면 목록 이름 그대로)", why: "왼쪽 화면 목록의 항목은 '탭'이 아니라 '화면'(화면_기준 3-0). '탭'은 한 화면 안의 갈래(선생님용 탭·학부모용 탭)와 엑셀 시트에만" },
  { bad: /(?<!(?:실전특강|모의고사|학생|평가|\})\s?)성적표/g, good: "모의고사 성적표 · 학생 리포트", only: /^web\/src\/areas\/class\//,
    why: "실전특강 화면에서 '성적표'만 쓰면 어느 종이인지 모름 — '모의고사 성적표'·'학생 리포트'(화면_기준 2-1)" },
];

/** 사람이 고치는 칸의 값 묶음인데 live(…) 를 쓰지 않은 것 */
const LIVE = /\.(?:value|checked)=\$\{(?!\s*live\()/g;

/** 엄격 규칙(예외 0, 기준 파일 없음) */
const BANS = [
  { bad: /<textarea\b(?![^>]*\$\{grow\(\)\})/g, ts: true, why: "글 칸은 <textarea ${grow()} …> — 손잡이 없이 글 길이만큼 늘고 줄어드는 공용 부품(shared/ui/textbox.ts)" },
  { bad: /resize\s*:\s*(?!none)[a-z-]+/g, css: true, ts: true, why: "글 칸 크기 손잡이는 두지 않는다(resize:none 만, 높이는 grow() 가 맞춤)" },
  { bad: /\d+\s?단계/g, ts: true, why: "'N단계'는 만드는 차례 말 — 화면에 쓰지 않는다",
    keep: { "web/src/areas/scores/report_view.ts": "학생에게 주는 모의고사 성적표(인쇄)는 원본과 글자까지 같게 맞춘 화면 — '2단계 지필'은 입시 전형 이름" } },
  { bad: /옛\s|예전|\(구\)/g, ts: true, why: "화면 글에 '옛·예전·(구)'를 쓰지 않는다 — 선생님은 무엇이 옛 것인지 모름. '옮겨 온 채점 결과'·'이전 버전'·'지금 문항에 없음'처럼 무엇인지 말로(항목 117 2절 표 11~17)",
    keep: { "web/src/areas/scores/guide_text.ts": "모의고사 옛 사용법 글은 원본 본문을 한 글자도 바꾸지 않고 옮긴 것(검수 Cf164 H1 총괄 결정, guide.spec 이 원본 글과 대조) — '예전에'는 그 본문 글자" } },
  { bad: /옮기는 중|준비 중/g, ts: true, why: "아직 안 된 것은 숨긴다(화면_기준 1-6) — '옮기는 중'·'준비 중'을 화면에 쓰지 않는다" },
  { bad: /(?<![A-Za-z_])DB(?![A-Za-z_])/g, ts: true, why: "개발 약어 'DB'를 화면에 쓰지 않는다(화면_기준 2-3) — '저장된 자료'처럼 쉬운 말로(확인 창 글은 화면 시험이 열지 않아 여기서 막는다)" },
  { bad: /(?<!<div class="[^"]*\btbox\b[^"]*"(?: style="[^"]*")?>\s*)<table\b/g, ts: true, why: "표는 공용 표 상자 <div class=\"tbox\"> 바로 안에 둔다(화면_기준 4-3) — 좁은 화면에서 표가 그 상자 안에서만 옆으로 밀리고 본문·카드 밖으로 나가지 않게" },
  { bad: /<input\b(?:=>|[^>])*?\btype\s*=\s*["']?file\b|\.type\s*=\s*["'`]file["'`]|setAttribute\(\s*["'`]type["'`]\s*,\s*["'`]file["'`]/g, ts: true,
    keep: { "web/src/shared/ui/file_pick.ts": "공용 한국어 파일 고르기 부품(filePick) — 브라우저 기본 칸은 여기서만 숨겨서 쓴다" },
    why: "브라우저 기본 파일 칸은 영어('Choose Files')로 보인다 — 공용 filePick()(shared/ui/file_pick.ts)을 쓴다(화면_기준 2-3·4-2)" },
  { bad: /\.split\(\s*["'`]@["'`]\s*\)\s*(?:\[\s*0\s*\]|\.(?:shift|at)\(\s*0?\s*\))|\.(?:slice|substring|substr)\(\s*0\s*,\s*[\w.?]*indexOf\(\s*["'`]@["'`]\s*\)\s*\)|\.replace\(\s*\/@(?:\.\*|\.\+|\[\^@?\]\*|\\S\*)\$?\/[a-z]*\s*,\s*(["'`])\1\s*\)/g, ts: true,
    why: "메일 앞부분(…@ 앞)을 사람 이름 대신 보이지 않는다 — 이름(user.name)을 쓴다(화면_기준 2-3)" },
  { bad: /(?<![A-Za-z_])(?:ver|ID|null|undefined|NaN)(?![A-Za-z_])/g, ts: true, html: true,
    why: "화면 글자에 개발 글자(ver·ID·null·undefined·NaN)를 쓰지 않는다 — 번호·빈칸·'-'·한글 상태로(화면_기준 2-3). 값은 ${…} 안에서 바꿔 보인다" },
  { bad: /\\u00a0|&nbsp;|\u00a0/g, ts: true, css: true, why: "줄이 안 나뉘는 띄어쓰기 글자(U+00A0)를 값에 넣지 않는다 — 복사·내려받기·검색에 섞임. 줄바꿈 막기는 그릴 때 nw·dt·dtcell 로" },
  { bad: /:has\(\s*>\s*(?:tbody|thead|tr)\s*>/g, css: true, why: "표 전체에 거는 :has(>tbody>tr>…) 는 줄 수의 제곱으로 느려진다(학생 1,000줄에서 탭이 멈춤) — :has(td.empty:only-child) 처럼 자손으로 적는다" },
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
/** 글자열 하나 건너뛰기('…'·"…"): 끝 따옴표 다음 자리 */
const skipStr = (s, i, q) => { for (i++; i < s.length && s[i] !== q; i++) if (s[i] === "\\") i++; return i + 1; };
/** 정규식 리터럴 하나 건너뛰기(/…/, [ ] 안의 / 와 \ 이스케이프 포함): 끝 / 다음 자리. 그 줄 안에서 안 닫히면 -1(나눗셈으로 본다) */
const skipRegex = (s, i) => {
  for (let k = i + 1, cls = false; k < s.length && s[k] !== "\n"; k++) {
    if (s[k] === "\\") k++;
    else if (s[k] === "[") cls = true;
    else if (s[k] === "]") cls = false;
    else if (s[k] === "/" && !cls) return k + 1;
  }
  return -1;
};
/** / 앞이 이것이면 정규식 리터럴의 시작(아니면 나눗셈): 연산자·여는 괄호·식의 맨 앞, 또는 return 등 낱말 */
const REGEX_AFTER = /[(,=:[!&|?{};+\-*%<>~^]/;
const REGEX_AFTER_WORD = /\b(return|typeof|case|in|of|void|delete|instanceof|new|throw|yield|await)\s*$/;
/** ${ … } 건너뛰기(안의 글자열·정규식·템플릿·중괄호 짝 맞춤): 닫는 } 다음 자리
 *  정규식 안의 따옴표·중괄호(/"/g, /}/g)를 글자열·식 끝으로 잘못 보지 않는다(PR #102 검수 낮음 2) */
function skipExpr(s, i) {
  const from = i;
  for (let d = 1, prev = "{"; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") i = skipStr(s, i, c) - 1;
    else if (c === "`") i = tplParts(s, i + 1).end - 1;
    else if (c === "/" && (REGEX_AFTER.test(prev) || REGEX_AFTER_WORD.test(s.slice(from, i)))) { const e = skipRegex(s, i); if (e > 0) i = e - 1; }
    else if (c === "{") d++;
    else if (c === "}" && --d === 0) return i + 1;
    if (!/\s/.test(c)) prev = c;
  }
  return i;
}
/** 템플릿 하나(여는 ` 다음 자리부터): 정적 글자(${…} 자리는 \u0000) · 닫는 ` 다음 자리 */
function tplParts(s, i) {
  let t = "";
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") { t += s[i + 1] ?? ""; i++; }
    else if (c === "`") return { text: t, end: i + 1 };
    else if (c === "$" && s[i + 1] === "{") { i = skipExpr(s, i + 2) - 1; t += "\u0000"; }
    else t += c;
  }
  return { text: t, end: i };
}
/** html`…` 마다(안에 든 html`…` 도 따로) 화면에 그대로 보이는 정적 글자만: ${…}·<…> 태그·<style> 은 뺀다 */
const htmlText = (s) => [...s.matchAll(/\bhtml`/g)].map((m) => tplParts(s, m.index + 5).text
  .replace(/<style\b[\s\S]*?<\/style>/g, " ").replace(/<[^>]*>/g, " ")).join("\n");

/** 서버가 보내는 글(오류·할 일·알림·내보내기 머리 글): 낱말 규칙만, 글자 토막에서만 본다. 늘리지 않기가 아니라 0(기준 파일에 적지 않음) */
function scanServer(file, src) {
  const hits = { unit: {}, color: {}, word: {}, ban: {}, live: {} };
  const inc = (k) => { hits.word[k] = (hits.word[k] ?? 0) + 1; };
  for (const x of shownText(src)) {
    if (srvSkip(x.t)) continue;
    for (const w of WORDS) if (!w.only) for (const m of x.t.matchAll(w.bad)) { void m; inc(`${w.bad.source} → ${w.good}`); }
    for (const w of SEEN_WORDS) if (seenHit(w, file, x, isLabel)) inc(seenKey(w));
  }
  return hits;
}
function scan(file, src) {
  if (isServer(file)) return scanServer(file, src);
  const css = file.endsWith(".css");
  const s = strip(src, css);
  const hits = { unit: {}, color: {}, word: {}, ban: {}, live: {} };
  const inc = (r, k) => { hits[r][k] = (hits[r][k] ?? 0) + 1; };
  for (const m of (css ? s : styleParts(s)).matchAll(BAD_UNIT)) inc("unit", m[0].trim());
  for (const m of (css ? dropTokens(s) : s).matchAll(COLOR)) {
    if (!css && /&#/.test(s.slice(Math.max(0, m.index - 2), m.index + 1))) continue;
    inc("color", m[0].toLowerCase().replace(/\s+/g, ""));
  }
  // keep: 일부러 남긴 파일(원본 글자 대조 대상 등)은 그 규칙에서 뺀다 — 이유는 규칙의 keep 에 적는다
  const ht = css ? "" : htmlText(s);
  for (const b of BANS) { if ((css ? !b.css : !b.ts) || b.keep?.[file] || (b.only && !b.only.test(file))) continue; for (const m of (b.html ? ht : s).matchAll(b.bad)) inc("ban", `${m[0]} → ${b.why}`); }
  if (!css) for (const m of s.matchAll(LIVE)) { void m; inc("live", ".value·.checked 묶음에 live 없음"); }
  if (!css) for (const w of WORDS) { if (w.keep?.[file] || (w.only && !w.only.test(file))) continue; for (const m of s.matchAll(w.bad)) { void m; inc("word", `${w.bad.source} → ${w.good}`); } }
  if (!css) for (const x of shownText(src)) for (const w of SEEN_WORDS) if (seenHit(w, file, x, isLabel)) inc("word", seenKey(w));
  return hits;
}

function collect() {
  const files = [...walk(join(ROOT, "web/src")).map(rel).filter((f) => /\.(ts|css)$/.test(f)), ...walk(join(ROOT, "supabase/functions")).map(rel).filter((f) => f.endsWith(".ts"))];
  const all = { unit: {}, color: {}, word: {}, ban: {}, live: {} };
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
    ["a.ts", 'html`<label>코멘트 작성자</label>`', "word", 1], ["a.ts", 'const L = ["수업태도", "적극성"];', "word", 1], ["a.ts", '{ label: "대시보드" }', "word", 1], ["a.ts", 'html`<span class="chip warn">집중</span>`', "word", 1], ["a.ts", 'html`<p>서류 준비에 집중하세요.</p>`', "word", 0],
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
    ["a.ts", 'html`<span>옛 과학고 채점</span>`', "ban", 1], ["a.ts", 'const t = "(구) 항목"', "ban", 1], ["a.ts", '// 옛 사이트와 같게', "ban", 0],
    ["a.ts", 'html`<span>옮기는 중</span>`', "ban", 1], ["a.ts", 'html`<p>준비 중입니다</p>`', "ban", 1],
    ["a.ts", 'html`<textarea ${grow()} .value=${v}></textarea>` // 5단계 준비 중', "ban", 0], ["a.css", "textarea{resize:none}", "ban", 0],
    ["a.css", "table.t:has(>tbody>tr>td.empty:only-child) th{width:auto}", "ban", 1], ["a.css", "table.t:has(td.empty:only-child) th{width:auto}", "ban", 0], ["a.css", ".x:has(>.card){gap:0}", "ban", 0],
    ["web/src/areas/scores/report_view.ts", 'html`<p>2단계 지필</p>`', "ban", 0],
    ["a.ts", 'ask("시험 삭제", "점수는 DB 에 남습니다")', "ban", 1], ["a.ts", 'const DBX = 1; // DB 에 남김', "ban", 0],
    ["a.ts", 'html`<div class="card"><table class="t"></table></div>`', "ban", 1], ["a.ts", 'html`<div class="card" style="overflow:auto">\n  <table class="g"></table></div>`', "ban", 1],
    ["a.ts", 'html`<div class="tbox"><table class="t"></table></div><div class="gridwrap tbox" style="x">\n <table class="g"></table></div>`', "ban", 0],
    ["a.ts", 'const s = `12-05\\u00a0(토)`;', "ban", 1], ["a.ts", 'html`<b>&nbsp;</b>`', "ban", 1], ["a.ts", 'const s = "12-05\u00a0(토)";', "ban", 1], ["a.ts", 'const s = `12-05 (토)`;', "ban", 0],
    ["a.ts", 'html`<b>고등학교 · 수학 합계 · 총평 작성자 · 태도 점수 · 수업 현황 · 실전특강 · ${ymd(d)} · ${n.toLocaleString()}</b>`', "word", 0],
    // 보강 8번: 걸려야 하는 표본 8 · 안 걸려야 하는 표본 6(설계안 2-3 D) + 경계 표본 8
    ["a.ts", 'html`<h1>시험지 분석</h1>`', "word", 1], ["a.ts", 'html`<h3>칸 기록</h3>`', "word", 1], ["a.ts", 'html`<p>왼쪽 탭에서 성적 입력 탭을 누르세요</p>`', "word", 1], ["a.ts", 'html`<p>사이드 탭을 누르세요</p>`', "word", 1],
    ["a.ts", 'html`<input type="file" accept=".pdf">`', "ban", 1], ["a.ts", 'const name = email.split("@")[0];', "ban", 1], ["a.ts", 'html`<span>학생 ID</span>`', "ban", 1],
    ["a.ts", 'html`<p>상태: null</p>`', "ban", 1], ["a.ts", 'html`<small>ver 2</small>`', "ban", 1],
    ["web/src/shared/ui/file_pick.ts", 'html`<input type="file" accept=${o.accept}>`', "ban", 0], ["a.ts", "const ok = x != null && s.ver > 0;", "ban", 0],
    ["a.ts", 'html`<button ?disabled=${x == null}>저장</button>`', "ban", 0], ["a.ts", 'throw new Error("성적입력 탭 2행 오류");', "word", 0],
    ["a.ts", 'html`<p>진단지 위쪽 선생님용 탭을 누릅니다.</p>`', "word", 0], ["a.ts", 'html`<h3>내신 기출 분석 · 바뀐 내역</h3>`', "word", 0],
    ["a.ts", 'html`<b>${ok ? html`<i>NaN</i>` : nothing}</b>`', "ban", 1], ["a.ts", 'const f = document.createElement("input"); f.type = "file";', "ban", 1],
    ["a.ts", 'html`<input class="x" @change=${(e) => go(e)} type="file">`', "ban", 1], ["a.ts", 'const who = u.email.slice(0, u.email.indexOf("@"));', "ban", 1],
    ["a.ts", 'const css = CSS.replace(/@media print\\{[\\s\\S]*$/, ""); html`<b title="ID">${v ?? "-"} · ${"null"} · ${`${n} ver`}</b>`', "ban", 0],
    ["web/src/areas/class/x.ts", 'html`<h3>성적표</h3>`', "word", 1], ["web/src/areas/class/x.ts", 'html`<h3>${EV} 성적표 · 모의고사 성적표</h3>`', "word", 0],
    ["web/src/areas/scores/x.ts", 'html`<h3>성적표</h3>`', "word", 0],
    // 저장되는 동작 이름: 옛 말이면 lib/action_names.ts 표에 있어야 통과(표의 새 이름도 낱말 규칙에 걸림)
    ["supabase/functions/api/areas/x.ts", 'await log(tx, me.email, "강사 변경", {}, ws);', "word", 0], ["supabase/functions/api/areas/x.ts", 'await log(tx, by, `예상질문 초기화(${ko})`, {}, ws);', "word", 0],
    ["supabase/functions/api/areas/x.ts", 'await log(tx, me.email, "가상 표 지우기", {}, ws);', "word", 1], ["supabase/functions/api/areas/x.ts", 'await log(tx, me.email, "가상 줄 지움", {}, ws);', "word", 1],
    ["supabase/functions/api/lib/action_names.ts", 'const A = {\n  "강사 변경": "강사 저장",\n};', "word", 1],
    ["a.ts", "html`<h3>시험지 분석</h3>`", "word", 1], ["a.ts", "html`<h3>일일보고서</h3>`", "word", 1], ["a.ts", "html`<h3>업무 일정</h3>`", "word", 1], ["a.ts", "html`<h3>새학기 반 나누기</h3>`", "word", 1],
    // 낱말 통일 26묶음(ui-words.mjs): 묶음마다 걸리는 표본 하나 이상 · 뜻이 달라 안 걸리는 표본
    ["a.ts", "toast(\"다른 선생님이 먼저 저장했습니다.\")", "word", 1],
    ["a.ts", "html`<option>교사 선택</option>`", "word", 1],
    ["a.ts", "html`<button>교사용</button>`", "word", 1],
    ["a.ts", "html`<h1>생활기록부 진단</h1>`", "word", 1],
    ["a.ts", "const KO = { a: \"생기부 분석만\" };", "word", 1],
    ["web/src/areas/admission/x.ts", "html`<h3>AI 종합 평가 리포트</h3>`", "word", 1],
    ["web/src/areas/scores/x.ts", "html`<th>회차</th>`", "word", 1],
    ["web/src/areas/class/x.ts", "html`<th>${n}회 석차</th>`", "word", 0],
    ["a.ts", "html`<select aria-label=\"리포트 차수\">`", "word", 1],
    ["a.ts", "html`<option>${m ? \"과목별 보기\" : \"학급별 보기\"}</option>`", "word", 1],
    ["a.ts", "html`<button>보기·PDF</button>`", "word", 1],
    ["a.ts", "html`<button>결과 엑셀 내보내기</button>`", "word", 1],
    ["a.ts", "html`<button>저장하기</button>`", "word", 1],
    ["a.ts", "html`<p>점수도 함께 지워집니다.</p>`", "word", 1],
    ["a.ts", "html`<button>기간 더하기</button>`", "word", 1],
    ["a.ts", "html`<button>고친 것 취소</button>`", "word", 1],
    ["a.ts", "html`<button>수정</button>`", "word", 1],
    ["a.ts", "html`<button>새로 불러오기</button>`", "word", 1],
    ["a.ts", "html`<h3>진단 이력</h3>`", "word", 1],
    ["a.ts", "html`<button>뒤 학생 ▶</button>`", "word", 1],
    ["a.ts", "html`<input placeholder=\"이름 찾기\">`", "word", 1],
    ["a.ts", "html`<b>${n}명 선택</b>`", "word", 1],
    ["a.ts", "toast(\"편집 권한이 있어야 합니다.\")", "word", 1],
    ["a.ts", "html`<th>기준 순위</th>`", "word", 1],
    ["a.ts", "html`<p>아래 버튼을 누르세요</p>`", "word", 1],
    ["a.ts", "html`<th>글자수</th>`", "word", 1],
    ["a.ts", "const s = { v: \"최종제출\" };", "word", 1],
    ["a.ts", "html`<label>비고 (내부 메모)</label>`", "word", 1],
    ["web/src/areas/admin/x.ts", "html`<th>명단 학생</th>`", "word", 1],
    ["a.ts", "html`<p>왼쪽 목록의 [평가 대시보드]를 누릅니다</p>`", "word", 1],
    ["web/src/areas/students/x.ts", "html`<small>수학 ${a} · 최근 모의 ${n}</small>`", "word", 1],
    ["web/src/areas/class/x.ts", "html`<th>${EV} 환산</th>`", "word", 1],
    ["web/src/areas/class/x.ts", "html`<div>${EV} 환산 총점 평균</div>`", "word", 1],
    ["web/src/areas/class/x.ts", "html`<th>최근 모의고사 평균(200점)</th><th>환산 총점</th><th>모의 평균</th>`", "word", 0],
    ["a.ts", "if (e.status === \"최종제출\") go(); // 저장하기 · 버튼", "word", 0],
    ["a.ts", "html`<b class=\"수정\">${s === \"이력\" ? 1 : 0}</b>`", "word", 0],
    ["a.ts", "html`<p>다른 분이 고친 내용을 반영했습니다. 과목(선택)은 비워도 됩니다.</p>`", "word", 0],
    ["a.ts", "html`<p>다른 분이 수정한 내용을 반영했습니다. 다시 불러오세요.</p>`", "word", 1], ["a.ts", "html`<p>다른 분이 이 줄을 먼저 변경해 다시 불러옵니다.</p>`", "word", 1],
    ["web/src/areas/class/x.ts", "html`<p>뺀 회는 셈에서 빠집니다. 3회는 그대로입니다.</p>`", "word", 1], ["a.ts", "html`<p>빈칸은 평균·순위에서 빠집니다.</p>`", "word", 1], ["a.ts", "html`<b>모의 시험 만들기</b>`", "word", 1], ["a.ts", "html`<h3>사후관리 기록</h3>`", "word", 1], ["a.ts", "html`<th>담당 교사</th>`", "word", 1],
    ["a.ts", "html`<h3>변경 기록</h3><th>마지막 수정</th><p>3회 연속 하락</p>`", "word", 0],
    ["web/src/areas/class/x.ts", "html`<th>회차</th>`", "word", 0],
    ["web/src/areas/admission/report.ts", "html`<button>선생님용</button><option>생기부 진단만</option>`", "word", 0],
    ["web/src/areas/scores/report_view.ts", "html`<b>직접 선택:</b>`", "word", 0],
    // 서버 글: 사람에게 보이는 글은 걸리고, 저장되는 동작 이름·상태 값·AI 지시문·주석·견주는 값은 안 걸린다
    ["supabase/functions/api/areas/a.ts", 'fail("다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 하세요.");', "word", 1], ["supabase/functions/api/areas/a.ts", 'fail("원장님께 요청하세요.");', "word", 1],
    ["supabase/functions/api/areas/a.ts", 'const c = { title: "집중관리 미조치" };', "word", 1], ["supabase/functions/api/areas/a.ts", 'const c = { title: "처리할 과목 경보" };', "word", 1],
    ["supabase/functions/api/areas/a.ts", 'const h = ["과제", "적극성"];', "word", 1], ["supabase/functions/api/areas/a.ts", 'const t = "결시";', "word", 1],
    ["supabase/functions/api/areas/a.ts", 'const h = ["관리 대상 미조치", "처리할 경보", "수업 참여", "미응시"];', "word", 0], ["supabase/functions/api/areas/a.ts", 'fail("학교를 선택하세요.");', "word", 1],
    ["supabase/functions/api/areas/mock/a.ts", 'fail("없는 회차입니다.");', "word", 1], ["supabase/functions/api/areas/class/a.ts", 'fail("없는 회차입니다.");', "word", 0],
    ["supabase/functions/api/areas/a.ts", 'await log(tx, by, "강사 변경", {}); if (st === "최종제출") x = "최종제출"; // 새로 불러온 뒤', "word", 0],
    ["supabase/functions/api/areas/a.ts", 'const p = `[생활기록부 글자]\\n${t}`; fail("다른 분이 먼저 고쳤습니다. 다시 불러온 뒤 해 주세요.");', "word", 0],
    ["a.ts", "html`<button>저장</button><button>삭제</button><button>다시 불러오기</button><button>다음 학생 ▶</button><h3>평가 · 관리 대상</h3>`", "word", 0],
    // 항목 172 나머지(28~33 묶음)
    ["web/src/areas/admission/x.ts", "html`<h1>자기소개서 쓰기</h1>`", "word", 1],
    ["web/src/areas/admission/studentpage.ts", "const M = [[\"ps\", \"자기소개서\"]];", "word", 1],
    ["web/src/areas/admission/essayview.ts", "const p = { title: \"자기소개서\" };", "word", 0],
    ["web/src/areas/admission/essayview.ts", "html`<h2>${n} 학생의 자기소개서</h2>`", "word", 1],
    ["a.ts", "html`<a>답변 확인</a>`", "word", 1],
    ["a.ts", "html`<a>답 확인</a>`", "word", 0],
    ["supabase/functions/api/areas/a.ts", "fail(`학생 답변이 ${n}개 있습니다.`);", "word", 1],
    ["web/src/areas/class/x.ts", "html`<th>${n}회차</th>`", "word", 1],
    ["web/src/areas/class/x.ts", "html`<th>${n}회</th><p>안 본 회차는 빠집니다. 최근 3개 회차만 봅니다.</p>`", "word", 0],
    ["web/src/areas/class/x.ts", "html`<option>복습 테스트 차수</option>`", "word", 1],
    ["web/src/areas/class/x.ts", "html`<option>복습 차수</option><b>복습 ${n}차</b>`", "word", 0],
    ["web/src/areas/admission/x.ts", "html`<h3>종합 의견</h3>`", "word", 1],
    ["web/src/areas/admission/x.ts", "html`<h3>종합 총평</h3>`", "word", 1],
    ["web/src/areas/admission/x.ts", "html`<h3>종합 평가(영역 점수·총평)</h3>`", "word", 0],
    ["supabase/functions/api/lib/admission_x.ts", "const r = \"🔍 행동특성 및 종합의견\";", "word", 0],
    ["web/src/areas/scores/x.ts", "html`<h3>코멘트</h3>`", "word", 1],
    ["web/src/areas/diag/x.ts", "html`<h3>코멘트</h3>`", "word", 0],
    ["web/src/areas/diag/x.ts", "html`<h3>총평</h3>`", "word", 1],
    ["web/src/areas/class/x.ts", "html`<h3>총평</h3>`", "word", 0],
    ["web/src/areas/class/x.ts", "html`<b>휴원</b>`", "word", 1],
    ["web/src/areas/class/x.ts", "html`<b>휴회</b>`", "word", 0],
    ["web/src/areas/daily/x.ts", "html`<b>휴회</b>`", "word", 1],
    ["web/src/areas/daily/x.ts", "html`<b>휴원</b>`", "word", 0],
    ["supabase/functions/api/areas/a.ts", "fail(\"없는 줄입니다. 다시 불러온 뒤 다시 하세요.\");", "word", 1],
    ["a.ts", "toast(\"다시 불러온 뒤 저장하세요.\")", "word", 0],
    // live: 값 묶음은 live(…) 로(주석 안의 글은 보지 않음)
    ["a.ts", 'html`<textarea ${grow()} .value=${S.text}></textarea>`', "live", 1], ["a.ts", 'html`<input type="checkbox" .checked=${on}>`', "live", 1],
    ["a.ts", 'html`<select .value=${k}></select>`', "live", 1],
    ["a.ts", 'html`<textarea ${grow()} .value=${live(S.text)}></textarea><input .checked=${ live(on) }>` // .value=${x}', "live", 0],
    // PR #102 검수 낮음 2: ${…} 안 정규식 리터럴의 따옴표·중괄호 — 뒤 정적 글자를 놓치거나(누락) 정규식 안을 화면 글자로 보지(오탐) 않는다. 나눗셈은 정규식으로 보지 않는다
    ["a.ts", 'html`<b>${s.replace(/"/g, "")}</b><p>상태: null</p>`', "ban", 1], ["a.ts", "html`<b>${s.replace(/'/g, '')}</b><p>상태: null</p>`", "ban", 1],
    ["a.ts", 'html`<b>${s.split(/["\']/)[0]}</b><p>상태: null</p>`', "ban", 1], ["a.ts", 'html`<i>${a / b}</i><p>상태: null</p>`', "ban", 1],
    ["a.ts", 'html`<b>${v.replace(/}/g, " ID ")} · ${(n / 2) / 3}</b>`', "ban", 0], ["a.ts", 'html`<b>${(() => { return /"/.test(v) ? "-" : v; })()}</b>`', "ban", 0],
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
  writeFileSync(BASE, JSON.stringify({ color: now.color, word: now.word, live: now.live }, null, 1) + "\n");
  console.log("tools/ui-baseline.json 을 지금 수로 다시 썼습니다. git diff 로 늘어난 줄이 없는지 확인하세요.");
  process.exit(0);
}
const base = JSON.parse(readFileSync(BASE, "utf8"));
const errs = [], fewer = [];
for (const [f, h] of Object.entries(now.ban)) for (const [k, n] of Object.entries(h)) errs.push(`[ban] ${f}: ${k} (${n}곳, 예외 없음)`);
for (const [f, h] of Object.entries(now.unit)) for (const [k, n] of Object.entries(h)) errs.push(`[unit] ${f}: ${k} ${n}곳 → px 로(rem·em·pt 등 글자 기준 단위 금지, 전역 규칙 5)`);
for (const r of ["color", "word", "live"]) {
  for (const [f, h] of Object.entries(now[r])) for (const [k, n] of Object.entries(h)) {
    const b = base[r]?.[f]?.[k] ?? 0;
    if (n > b) errs.push(`[${r}] ${f}: ${k} ${b} → ${n}곳 ` + (r === "color" ? "→ app.css 의 색 토큰 var(--…) 을 쓰세요(새 색이 꼭 필요하면 :root 에 토큰으로 더하고 docs/화면_기준.md 1절에 적기)" : r === "live" ? "→ .value=${live(…)} 처럼 live 로(입력 처리기가 상태를 늘 같이 고치는지 먼저 확인 — 아니면 live 가 쓰던 글을 지운다)" : `→ '${k.split(" → ")[1]}' 로(${(SEEN_WORDS.find((w) => seenKey(w) === k) ?? WORDS.find((w) => k.startsWith(w.bad.source)))?.why})`));
  }
  for (const [f, h] of Object.entries(base[r] ?? {})) for (const [k, b] of Object.entries(h)) if ((now[r][f]?.[k] ?? 0) < b) fewer.push(`[${r}] ${f}: ${k} ${b} → ${now[r][f]?.[k] ?? 0}`);
}
if (fewer.length) console.log(`화면 기준: 줄어든 위반 ${fewer.length}건 — node tools/ui-check.mjs --write 로 기준 파일을 줄여 커밋하세요.\n  ${fewer.join("\n  ")}`);
for (const e of errs) console.error("✗ " + e);
if (errs.length) { console.error(`화면 기준 검사 실패 ${errs.length}건 (기준: docs/화면_기준.md)`); process.exit(1); }
console.log("화면 기준 검사 통과");
