// 옛 과학고 원본에서 대조 시험용으로 더 떼어 오는 것(make_originals.mjs 는 생기부분석 서버 함수 사본이 있어야 돌아가므로 따로 둔다).
//   sci_more_original.js ← GitHub AI-aca/2027SCI master eb11e38 에서 줄 번호로 떼어 옴(손대지 않고 그대로, 끼운 것은 감싸는 함수 머리·꼬리·export 뿐).
//   script.js
//     · L2367~L2373 + L2376~L2387: AI 도움받기 전 '충분히 썼나' 검사(runAIFeedbackAction) — 문항 제한 고르기 + 60%·10자 검사
//     · L4704~L4710 + L4713~L4724: 항목별 체크리스트 전 같은 검사(generateChecklist) — 제한이 없으면 1자
//       원본의 alert(…); return; 은 그대로 두고, 감싸는 함수 안에서 alert 를 아무것도 안 하는 것으로 바꿔 부른다(막히면 undefined, 통과하면 true).
//     · L3779~L3795: 점수 근거 창(openScoreDetailsModal)의 보고서 다듬기(SYSTEM_DATA 지우기·영역 점수 바꿔 끼우기·ADMIN_ONLY 지우기) — 52번 P-3
//     · L3836~L3842: 점수 근거 카드(renderScoreBasisCards)의 역할별 근거 문장 거르기(관리자 말고는 '소계 N점', 교사는 '(-25점)' 지움) — 52번 P-3
//   backend_logic.js
//     · L1108~L1243: generateScoreCardsData(30항목 카드: 제목·배점·점수·설명·근거 문장) — 52번 P-3
// 쓰는 법(저장소 맨 위에서): node tests/server/wadmission/make_sci_more.mjs <script.js> <backend_logic.js>
//   두 파일은: gh api "repos/AI-aca/2027SCI/contents/<파일>?ref=eb11e38919ce1eda57b9dd6239eecf8ac737fb60" -H "Accept: application/vnd.github.raw"
// 파일 sha256 이 아래와 다르면 멈춘다(make_originals.mjs 와 같은 판).
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const SHA_SC = "49d173674a40de357d4ebee19713fb89761c9a267cd1379541e02326d4131f95", SHA_BE = "05376f4957ba912b72efe53cbff69d5fa57d0809a261ac0a1702086a8b6fcd49";
const [scPath, bePath] = process.argv.slice(2);
if (!scPath || !bePath) { console.error("쓰는 법: node make_sci_more.mjs <script.js> <backend_logic.js>"); process.exit(2); }
const read = (p, want) => {
  const buf = readFileSync(p), sha = createHash("sha256").update(buf).digest("hex");
  if (sha !== want) { console.error(`${p}: sha256 이 다릅니다 ${sha} (기대 ${want})`); process.exit(1); }
  return buf.toString("utf8").replace(/\r\n/g, "\n").split("\n");
};
const SC = read(scPath, SHA_SC), BE = read(bePath, SHA_BE);
const take = (x, y, L = SC) => L.slice(x - 1, y).join("\n");
const expect = (n, s, L = SC, name = "script.js") => { if (!L[n - 1].trimStart().startsWith(s)) { console.error(`${name} L${n} 이 '${s}' 로 시작하지 않습니다.`); process.exit(1); } };
for (const [n, s] of [[2367, "if (qData) {"], [2373, "}"], [2376, "const currentCount = getCharCount(rawVal, targetSchool);"], [2387, "}"],
  [4704, "if (qData) {"], [4710, "}"], [4713, "const currentCount = getCharCount(rawVal, targetSchool);"], [4724, "}"],
  [3779, "let cleanReport = res.report"], [3795, "cleanReport = cleanReport.replace(/\\n*<!-- ADMIN_ONLY_START"], [3836, "let displayQ = q;"], [3842, "}"]]) expect(n, s);
expect(1108, "function generateScoreCardsData(d, scores, role = '관리자') {", BE, "backend_logic.js");
expect(1243, "}", BE, "backend_logic.js");
const gate = (name, a, b, c, d) => `export function ${name}(qData, rawVal, targetSchool, getCharCount) {
  let totalLimit = 0;
  const alert = () => {};
${take(a, b)}
${take(c, d)}
  return true;
}`;

writeFileSync(new URL("sci_more_original.js", import.meta.url), `// 옛 과학고 원본 — GitHub AI-aca/2027SCI master eb11e38 에서 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
//   script.js(sha256 ${SHA_SC}): L2367~L2373 + L2376~L2387 AI 도움받기 전 검사 · L4704~L4710 + L4713~L4724 체크리스트 전 검사(막히면 undefined, 통과하면 true)
//     · L3779~L3795 점수 근거 보고서 다듬기(reportOf) · L3836~L3842 역할별 근거 문장 거르기(quoteOf)
//   backend_logic.js(sha256 ${SHA_BE}): L1108~L1243 generateScoreCardsData
//   만든 것: tests/server/wadmission/make_sci_more.mjs. 끼운 것: 감싸는 함수 머리·꼬리(totalLimit 시작값·alert 대역·return)·export 뿐.
// deno-lint-ignore-file
${gate("aiHelpGate", 2367, 2373, 2376, 2387)}

${gate("aiChecklistGate", 4704, 4710, 4713, 4724)}

export function reportOf(res) {
${take(3779, 3795)}
  return cleanReport;
}

export function quoteOf(q, role) {
${take(3836, 3842)}
  return displayQ;
}

export ${take(1108, 1243, BE)}
`);
console.log("sci_more_original.js 를 만들었습니다.");
