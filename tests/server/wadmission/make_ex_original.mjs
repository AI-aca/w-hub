// 품질 고치기 1차(점수표 6절 중간 '원본 함수와 비교하지 않은 계산') — 대조용 원본 함수 떼어 오기. 두 파일을 만든다.
//   ex_original.js   ← 생기부분석 서버 함수 api 배포본 v33 index.ts(make_originals.mjs 와 같은 사본·같은 sha256, 이 저장소에는 넣지 않는다)
//                      exemplarExtract 의 '근거 뽑기 결과 → 사례 후보' 부분 · 두 번째 거르기의 '보낼 문장·번호 목록·답 적용' 부분 · addExemplars 의 '저장할 줄 고르기' 부분.
//                      AI 를 부르는 줄과 지시문 글은 가져오지 않는다(잘라 낸 부분에 그런 글자가 있으면 멈춘다).
//   bulk_original.js ← 생기부분석 화면 index.html(GitHub 7f88baf) 의 sch(433줄)·nm(677줄)·일괄 업로드 파일 이름 → 학생 연결(820~824줄).
//                      (이 식은 서버 v33 에는 없고 화면에만 있다.)
// 끼운 것: 감싸는 함수 머리·export, 원본이 DB·AI 에서 받던 값을 인자로 받는 자리(아래 '바꿔 끼움' 표) 뿐. 나머지는 손대지 않는다.
// 쓰는 법(저장소 맨 위에서): node tests/server/wadmission/make_ex_original.mjs <api index.ts> <생기부분석 index.html>
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { transformSync } from "esbuild";

const SHA = {
  api: "f2f132621a229b7003f5559f950e1b202d0ee8d34fd891b0beeba7261b9821be",
  html: "c1960629c1a3925f1a333c1e07fd1e2950eae5ee338df25cd9166078f7308b34",
};
const [apiPath, htmlPath] = process.argv.slice(2);
if (!apiPath || !htmlPath) { console.error("쓰는 법: node make_ex_original.mjs <api index.ts> <index.html>"); process.exit(2); }
const read = (p, key) => {
  const buf = readFileSync(p), sha = createHash("sha256").update(buf).digest("hex");
  if (sha !== SHA[key]) { console.error(`${p}: sha256 이 다릅니다 ${sha} (기대 ${SHA[key]})`); process.exit(1); }
  return buf.toString("utf8").replace(/\r\n/g, "\n");
};
const stop = (m) => { console.error(m); process.exit(1); };
const cut = (s, from, to, name) => {
  const a = s.indexOf(from); if (a < 0) stop(`${name}: '${from.slice(0, 40)}' 를 찾지 못했습니다.`);
  const b = s.indexOf(to, a); if (b < 0) stop(`${name}: '${to.slice(0, 40)}' 를 찾지 못했습니다.`);
  return s.slice(a, b);
};
const BAD = ["gemini", "prompt", "Deno.env", "createClient", "SUPABASE", "exemplars_default", "다음은", "await"];
const clean = (seg, name) => { for (const w of BAD) if (seg.includes(w)) stop(`${name}: 잘라 낸 부분에 '${w}' 가 있습니다. 멈춥니다.`); return seg; };
const here = new URL(".", import.meta.url);

// ---- 서버 v33 ----
const fmt = transformSync(read(apiPath, "api"), { loader: "ts", format: "esm", charset: "utf8" }).code;
const ex = fmt.slice(fmt.indexOf('case "exemplarExtract": {'), fmt.indexOf('case "exemplarExtractStatus": {'));
const add = fmt.slice(fmt.indexOf('case "addExemplars": {'), fmt.indexOf('case "addExemplars": {') + 3000);
// ① 근거 뽑기 결과 → 사례 후보: 'let strs = ' ~ 'let plainDropped = 0;' 앞
const A = clean(cut(ex, "let strs = (v) =>", "let plainDropped = 0;", "추출"), "추출");
// ② 두 번째 거르기: 보낼 문장(texts) · 번호 목록(list) · 답 적용(if (Array.isArray(keep) ...) { ... })
const T = clean(cut(ex, "let texts = items.map(", "\n", "보낼 문장"), "보낼 문장");
const L = clean(cut(ex, "let list = texts.map(", ", { text: kr }", "번호 목록"), "번호 목록");
const K = clean(cut(ex, "if (Array.isArray(keep) &&", "\n            }\n          } catch", "답 적용"), "답 적용");
// ③ addExemplars: 'let list = ' 문장(DB 읽기 자리만 바꿔 끼움) + 'for (let it of list)' ~ 'if (rows.length)' 앞
const HAVE = '{ data: have } = await db.from("exemplars").select("category,content")';
const S0 = cut(add, "let list = Array.isArray(b.items)", "\n", "저장 준비");
if (!S0.includes(HAVE)) stop("저장 준비: DB 읽기 자리를 찾지 못했습니다.");
const S = clean(S0.replace(HAVE, "have = HAVE"), "저장 준비");
const F = clean(cut(add, "for (let it of list) {", "if (rows.length) {", "저장 줄"), "저장 줄");
// 상수: exNorm(341줄) · EX_OUT·EX_TEXT·EX_NAME(309줄의 배열 글자만)
const exNorm = clean(cut(fmt, "var exNorm = ", "\n", "exNorm"), "exNorm");
const arr = (k) => { const m = fmt.match(new RegExp(`${k} = (\\[[^\\]]*\\])`)); if (!m) stop(`${k} 없음`); return `var ${k} = ${m[1]};`; };

writeFileSync(new URL("ex_original.js", here), `// 생기부분석(School-Record) 서버 함수 api 배포본 v33 index.ts(sha256 ${SHA.api}) 의 합격 사례 거르기 부분 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용).
// 원본은 한 줄 압축이라 esbuild 로 줄만 나눴다(뜻은 같음). 만든 것: tests/server/wadmission/make_ex_original.mjs.
// AI 를 부르는 줄·지시문 글·접속 코드는 들어 있지 않다(만드는 스크립트가 검사). 끼운 것: 함수 머리·export, 아래 '바꿔 끼움' 한 곳.
//   바꿔 끼움: addExemplars 의 '${HAVE}' → 'have = HAVE'(이미 저장된 사례 줄을 인자로 받음) · 번호 목록 줄의 'let ' 만 뺌(목록 글을 돌려주려고)
// deno-lint-ignore-file
import { cleanCase } from "./record_original.js";
${exNorm}
${arr("EX_OUT")}
${arr("EX_TEXT")}
${arr("EX_NAME")}
/** exemplarExtract: 근거 뽑기 결과(ex)·생기부 글(doc) → 사례 후보 */
export function extractItems(ex, doc) {
  ${A.trimEnd()}
  return { items, dropped };
}
/** exemplarExtract: 두 번째 거르기에 보낼 문장 번호·번호 목록 글, 답(keep) 적용 */
export function keepO(items, keep) {
  let plainDropped = 0, list = "";
  ${T.trimEnd()}
  if (texts.length) {
    ${L.trim().replace(/^let /, "")}; // 바꿔 끼움: 'let ' 만 뺌(번호 목록 글을 돌려주려고)
    ${K.trim()}
  }
  return { items, plainDropped, sent: texts.map((x) => x.i), list };
}
/** addExemplars: 저장할 줄 고르기(b = 화면이 보낸 몸통, HAVE = 이미 저장된 사례 줄) */
export function addO(b, HAVE) {
  ${S.trimEnd()}
  ${F.trimEnd()}
  return { rows, skipped };
}
`);

// ---- 화면 index.html(7f88baf) ----
const H = read(htmlPath, "html").split("\n");
const line = (n, starts) => { const t = H[n - 1]; if (!t.trimStart().startsWith(starts)) stop(`index.html ${n}줄이 '${starts}' 로 시작하지 않습니다.`); return t.trim(); };
const sch = line(433, "const sch = (v) =>"), nm = line(677, "const nm = (s) =>");
const M = [line(820, "const fn = nm(file.name);"), line(821, "const mx = Math.max("), line(822, "let hint = c.length ?"), line(823, "if (c.length > 1) {"), line(824, "return { file, sid:")];
writeFileSync(new URL("bulk_original.js", here), `// 생기부분석 화면 index.html(GitHub 7f88baf, sha256 ${SHA.html}) 의 일괄 업로드 파일 이름 → 학생 연결 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용).
//   433줄 sch · 677줄 nm · 820~824줄(build 안 files.map 의 몸통). 만든 것: tests/server/wadmission/make_ex_original.mjs.
//   끼운 것: 감싸는 함수 머리·export, 원본이 화면 상태에서 읽던 BULK.students 를 인자로 받는 자리.
// deno-lint-ignore-file
${sch}
${nm}
export function matchO(students, file) {
  const BULK = { students };
  ${M.join("\n  ")}
}
`);
console.log("만듦: ex_original.js · bulk_original.js");
