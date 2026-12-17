// 원본 옛 온라인 진단 script.js 에서 줄 범위를 그대로 떼어 calc_original.js 를 만든다(손으로 옮겨 적지 않음).
// 쓰는 법: node tests/server/wdiag/make_calc_original.mjs <받은 script.js(9b987ec)> tests/server/wdiag/calc_original.js
// 원본 파일의 git blob 이 아래 BLOB 과 다르면 멈춘다(원본이 바뀌었으면 대조표 55·66번부터 다시 맞춘다).
// 줄마다 첫머리 글자를 확인한다(줄 번호가 어긋난 판을 잘못 떼지 않게).
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const BLOB = "47fc16145bae06a94ff5042f6f15718f9544ab12";
const [src, out] = process.argv.slice(2);
const buf = Buffer.from(readFileSync(src, "utf8").replace(/\r\n/g, "\n"), "utf8");
const blob = createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");
if (blob !== BLOB) { console.error(`원본 blob 이 다릅니다: ${blob} (기대 ${BLOB})`); process.exit(1); }
const L = buf.toString("utf8").split("\n");
/** a~b 줄. head 가 있으면 a 줄이 그 글자로 시작해야 한다(앞 빈칸 빼고) */
const take = (a, b = a, head = "") => {
  if (head && !L[a - 1].trimStart().startsWith(head)) { console.error(`L${a} 이 '${head}' 로 시작하지 않습니다: ${L[a - 1].slice(0, 60)}`); process.exit(1); }
  return L.slice(a - 1, b).join("\n");
};
const parts = [
`// 원본 옛 온라인 진단 계산 함수 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
// 출처: 옛 온라인 진단 저장소 master 9b987ec script.js (git blob ${BLOB}, 실제 사이트와 같음 — 66번 3절)
//   L4870~L4873 normalizeGrade · L4894~L4954 recalculateStudentReportShifts · L4972~L4977 getClassesForGrade · L4981~L4995 getSettingClassTotals ·
//   L4997~L5059 recommendClassByScore · L5062~L5097 computeClassAvg · L6363~L6390 getLowestClassAvg · L8333~L8342 _pctLabel · L15474~L15518 getRealClassAvgMap ·
//   감싸는 함수 안: L7537~L7561 제출 때 만점(submitExam) · L7865~L7870 + L7874~L7914 채점 1단계(runAIGradeAndVerify) · L7978~L7984 집계 ·
//   L8362 · L8367~L8368 · L8370~L8377 총점 백분위·성취 단계(generateOverallComment) · L8467~L8469 영역 백분위.
// 줄은 tests/server/wdiag/make_calc_original.mjs 가 원본에서 그대로 복사한다. 끼운 것은 아래 표시한 대역(stub)·감싸는 함수·export 뿐.
// deno-lint-ignore-file
// ---- 대역(원본 화면 밖의 것): 화면 전역 값(window·globalConfig)과 성적표 학급 고르기 칸(document) ----
export const window = { cachedStudentRecords: [], cachedClassAvgSettings: null };
export const globalConfig = { classes: [] };
export const DOC = { value: "" };
const document = { getElementById: () => (DOC.value === null ? null : { value: DOC.value }) };
// ---- 원본 줄 ----`,
take(4870, 4873, "function normalizeGrade"),
take(4894, 4954, "function recalculateStudentReportShifts"),
take(4972, 4977, "function getClassesForGrade"),
take(4981, 4995, "function getSettingClassTotals"),
take(4997, 5059, "function recommendClassByScore"),
take(5062, 5097, "function computeClassAvg"),
take(6363, 6390, "function getLowestClassAvg"),
take(8333, 8342, "function _pctLabel"),
take(15474, 15518, "function getRealClassAvgMap"),
`// ---- 감싸는 함수: 제출 때 만점(submitExam L7537~L7561, 매개변수 이름은 원본 전역 이름 그대로) ----
export function origSubmit(globalConfig, examSession) {
${take(7537, 7561, "const rawQuestions")}
  return { maxScore, sections, difficulties, questionScores };
}
// ---- 감싸는 함수: 채점 1단계(L7865~L7870 · L7874~L7914) ----
export function origGrade(questionScores) {
${take(7865, 7870, "const sections")}
${take(7874, 7914, "const aiNeeded")}
  return { questionScores, aiNeeded };
}
// ---- 감싸는 함수: 집계(L7865~L7866 · L7978~L7984) ----
export function origSum(questionScores) {
${take(7865, 7866, "const sections")}
${take(7978, 7984, "let total = 0, max = 0")}
  return { sections, difficulties, total, max };
}
// ---- 감싸는 함수: 총점 백분위·성취 단계(L8362 · L8367~L8368 · L8370~L8377) ----
export function origTotalPct(_allRecordsOA, totalScore) {
${take(8362, 8362, "const _allTotalScores")}
${take(8367, 8368, "const _oaAbove")}
${take(8370, 8377, "let totalLevel")}
  return { pct: oaUpperPercentile, level: totalLevel };
}
// ---- 감싸는 함수: 영역 백분위(L8467~L8469) ----
export function origSecPct(record, _allRecs, s, secMap) {
${take(8467, 8469, "const sScore")}
  return pct;
}
export { normalizeGrade, recalculateStudentReportShifts, getClassesForGrade, getSettingClassTotals, recommendClassByScore, computeClassAvg, getLowestClassAvg, _pctLabel, getRealClassAvgMap };
`];
writeFileSync(out, parts.join("\n"));
console.log(`만듦: ${out}`);
