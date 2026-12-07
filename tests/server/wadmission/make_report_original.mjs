// 6-4 진단지 대조용 원본 화면 함수 떼어 오기 → report_original.js (손대지 않고 그대로 복사, 끼운 것은 대역·감싸는 함수·export 뿐).
//   원본: GitHub AI-aca/School-Record main 7f88baf 의 index.html(화면 파일 하나). 아래 줄 번호에서 떼어 온다.
//     284 esc · 286~287 TERM_UP·TERM_KO · 430 exList · 433 sch · 1391~1392 XCAT·xClean · 1408~1527 viewResult(진단지 3종)
//   서버 함수·AI 지시문·로고 그림·서버 주소는 가져오지 않는다(로고는 대역 글자, 화면 시험은 글자만 비교).
// 쓰는 법(저장소 맨 위에서):
//   gh api "repos/AI-aca/School-Record/contents/index.html?ref=7f88baf37eba87b6ebcfc2298fe99b20f80a0fc9" -H "Accept: application/vnd.github.raw" > <임시 폴더>/index.html
//   node tests/server/wadmission/make_report_original.mjs <임시 폴더>/index.html
// 파일 sha256 이 아래와 다르면 멈춘다(52번 1절 판).
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const SHA = "c1960629c1a3925f1a333c1e07fd1e2950eae5ee338df25cd9166078f7308b34";
const p = process.argv[2];
if (!p) { console.error("쓰는 법: node make_report_original.mjs <index.html>"); process.exit(2); }
const buf = readFileSync(p), sha = createHash("sha256").update(buf).digest("hex");
if (sha !== SHA) { console.error(`${p}: sha256 이 다릅니다 ${sha} (기대 ${SHA})`); process.exit(1); }
const L = buf.toString("utf8").replace(/\r\n/g, "\n").split("\n");
const take = (x, y = x) => L.slice(x - 1, y).join("\n");
const expect = (n, s) => { if (!L[n - 1].startsWith(s)) { console.error(`L${n} 이 '${s}' 로 시작하지 않습니다.`); process.exit(1); } };
const X = { 284: "const esc = ", 286: "const TERM_UP = ", 287: "const TERM_KO = ", 430: "const exList = ", 433: "const sch = ", 1391: "const XCAT = ", 1392: "const xClean = ",
  1408: "async function viewResult(aid, mode = 'parent') {", 1527: "}" };
for (const [n, s] of Object.entries(X)) expect(Number(n), s);
const seg = [take(284), take(286, 287), take(430), take(433), take(1391, 1392), take(1408, 1527)].join("\n");
for (const bad of ["supabase.co", "data:image", "prompt", "gemini"]) {
  if (seg.includes(bad)) { console.error(`떼어 온 부분에 '${bad}' 가 있습니다. 멈춥니다.`); process.exit(1); }
}
writeFileSync(new URL("report_original.js", import.meta.url), `// 생기부분석(School-Record) 화면 index.html(7f88baf, sha256 ${SHA}) 의 진단지 그리기 부분 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용).
// 284·286~287·430·433·1391~1392·1408~1527 줄. 만든 것: tests/server/wadmission/make_report_original.mjs.
// 대역: $('#main') = 글자를 받는 상자, api = 넘겨준 진단 한 건, centerLogo = 로고 대신 글자(그림은 비교하지 않음). 누르기 동작(단추)은 돌지 않는다.
// deno-lint-ignore-file
let __app = null, __data = null;
const $ = (s) => (s === "#main" ? __app : {});
const api = async () => __data;
const centerLogo = (n) => ["LOGO", String(n || "")];
${seg}
/** 원본 진단지 HTML: analysis = { student_id, stage, scores_json, advice_json }, student = { name, school, center_name } */
export async function viewResultHtml(analysis, student, mode) {
  __app = { innerHTML: "", querySelectorAll: () => [] };
  __data = { analysis, student };
  await viewResult(1, mode);
  return __app.innerHTML;
}
export { esc, exList, xClean, sch, XCAT, TERM_KO, TERM_UP };
`);
console.log("report_original.js 를 만들었습니다.");
