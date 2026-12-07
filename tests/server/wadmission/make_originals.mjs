// 6-2 계산 대조용 원본 함수 떼어 오기. 두 파일을 만든다(손대지 않고 그대로 복사, 끼운 것은 대역·감싸는 함수 머리·export 뿐).
//   record_original.js ← 생기부분석 서버 함수 api 배포본 v33 index.ts(GitHub 에 없음 — 총괄이 읽기 전용으로 받은 사본, 이 저장소에는 넣지 않는다)
//                         scoreByStage·gateByStage·bandFor·buildPlan·mergePlan·selectExamples·cleanCase·adviceItemList 와 그 상수.
//                         원본이 한 줄로 압축돼 있어 esbuild(저장소 node_modules, 잠금 파일 판)로 줄만 나눈 뒤 'var CUTOFFS' ~ 'var ADVICE_PROMPT_V5' 앞까지 자른다.
//                         그 뒤(합격 사례 기본 자료·AI 지시문·접속 코드)는 가져오지 않는다 — 잘라 낸 부분에 그런 글자가 있으면 멈춘다.
//   sci_original.js    ← GitHub AI-aca/2027SCI master eb11e38 의 backend_logic.js·script.js 에서 줄 번호로 떼어 옴(아래 표).
// 쓰는 법(저장소 맨 위에서):
//   node tests/server/wadmission/make_originals.mjs <api index.ts> <backend_logic.js> <script.js>
//   과학고 두 파일은: gh api "repos/AI-aca/2027SCI/contents/<파일>?ref=eb11e38919ce1eda57b9dd6239eecf8ac737fb60" -H "Accept: application/vnd.github.raw"
// 파일 sha256 이 아래와 다르면 멈춘다(52번 1절·카드 시작 조건 3의 판).
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { transformSync } from "esbuild";

const SHA = {
  api: "f2f132621a229b7003f5559f950e1b202d0ee8d34fd891b0beeba7261b9821be",
  be: "05376f4957ba912b72efe53cbff69d5fa57d0809a261ac0a1702086a8b6fcd49",
  sc: "49d173674a40de357d4ebee19713fb89761c9a267cd1379541e02326d4131f95",
};
const [apiPath, bePath, scPath] = process.argv.slice(2);
if (!apiPath || !bePath || !scPath) { console.error("쓰는 법: node make_originals.mjs <api index.ts> <backend_logic.js> <script.js>"); process.exit(2); }
const read = (p, key) => {
  const buf = readFileSync(p), sha = createHash("sha256").update(buf).digest("hex");
  if (sha !== SHA[key]) { console.error(`${p}: sha256 이 다릅니다 ${sha} (기대 ${SHA[key]})`); process.exit(1); }
  return buf.toString("utf8").replace(/\r\n/g, "\n");
};
const here = new URL(".", import.meta.url);

// ---- 생기부분석 서버 함수 ----
const fmt = transformSync(read(apiPath, "api"), { loader: "ts", format: "esm", charset: "utf8" }).code;
const a = fmt.indexOf("var CUTOFFS = "), b = fmt.indexOf("var ADVICE_PROMPT_V5");
if (a < 0 || b < 0 || b < a) { console.error("자를 표시(var CUTOFFS / var ADVICE_PROMPT_V5)를 찾지 못했습니다."); process.exit(1); }
let seg = fmt.slice(a, b);
// 맨 끝의 stageNote(AI 지시문 글)·DEFAULT_CENTERS 는 계산이 아니라서 뺀다: 'var stageNote' 부터 자름
const sn = seg.indexOf("var stageNote");
if (sn >= 0) seg = seg.slice(0, sn);
for (const bad of ["exemplars_default", "Deno.env", "createClient", "SUPABASE", "gemini", "prompt"]) {
  if (seg.includes(bad)) { console.error(`잘라 낸 부분에 '${bad}' 가 있습니다. 멈춥니다.`); process.exit(1); }
}
for (const need of ["function scoreByStage(", "function gateByStage(", "function buildPlan(", "function mergePlan(", "function selectExamples(", "function adviceItemList(", "function cleanCase(", "function bandFor("]) {
  if (!seg.includes(need)) { console.error(`'${need}' 가 없습니다.`); process.exit(1); }
}
writeFileSync(new URL("record_original.js", here), `// 생기부분석(School-Record) 서버 함수 api 배포본 v33 index.ts(sha256 ${SHA.api}) 의 계산 부분 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용).
// 원본은 한 줄 압축이라 esbuild 로 줄만 나눴다(뜻은 같음). 'var CUTOFFS' ~ 'var stageNote' 앞까지. 만든 것: tests/server/wadmission/make_originals.mjs.
// 합격 사례 기본 자료·AI 지시문·접속 코드는 들어 있지 않다(만드는 스크립트가 검사).
// deno-lint-ignore-file
${seg.trimEnd()}
export { CUTOFFS, STAGES, bandFor, scoreByStage, gateMessage, gateByStage, remainingTerms, buildPlan, mergePlan, adviceItemList, selectExamples, cleanCase, ITEM_CATS, CAT_LABEL };
`);

// ---- 과학고(2027SCI eb11e38) ----
const BE = read(bePath, "be").split("\n"), SC = read(scPath, "sc").split("\n");
const take = (L, x, y) => L.slice(x - 1, y).join("\n");
const expect = (L, name, n, s) => { if (!L[n - 1].trimStart().startsWith(s)) { console.error(`${name} L${n} 이 '${s}' 로 시작하지 않습니다.`); process.exit(1); } };
const BEX = { 907: "function calculateRecordScore(data) {", 1106: "}", 629: "let suitability =", 633: "else if (totalScore >= 220)", 638: "const dedupeGrades", 645: "});",
  1423: "async function updatePassStatus(payload) {", 1453: "}", 1893: "async function calcPsStatusForSchool(", 1911: "}", 1704: "if (student) {", 1706: "const calcStatus = await calcPsStatusForSchool(", 1720: "}", 2225: "async function getAllPsProgress() {", 2286: "}" };
for (const [n, s] of Object.entries(BEX)) expect(BE, "backend_logic.js", Number(n), s);
const SCX = { 451: "window.findSchoolConfig = function(name, year) {", 460: "};", 1589: "function getCharCount(", 1596: "}", 826: "else if (col.key === 'psProgress') {", 888: "}",
  889: "else if (col.key === 'psTeacherEdit')", 3321: "let unwrittenQuestionLabel = null;", 3335: "}", 3337: "if (unwrittenQuestionLabel) {" };
for (const [n, s] of Object.entries(SCX)) expect(SC, "script.js", Number(n), s);

writeFileSync(new URL("sci_original.js", here), `// 옛 과학고 원본 함수 — GitHub AI-aca/2027SCI master eb11e38 에서 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
//   backend_logic.js(sha256 ${SHA.be}): L907~L1106 calculateRecordScore · L629~L633 점수 구간 · L638~L645 성적 누락(🚨)
//     · L1423~L1453 updatePassStatus · L1893~L1911 calcPsStatusForSchool · L1704~L1720 저장 뒤 상태 바꾸기(savePersonalStatement 3단계) · L2225~L2286 getAllPsProgress
//   script.js(sha256 ${SHA.sc}): L451~L460 findSchoolConfig · L1589~L1596 getCharCount · L826~L888 목록 '글자수 현황' 칸 · L3321~L3335 최종 제출 빈 문항 검사
// 만든 것: tests/server/wadmission/make_originals.mjs. 끼운 것은 아래 '대역'(window·supabase 흉내)과 감싸는 함수 머리·export 뿐.
// deno-lint-ignore-file
// ---- 대역: 원본이 쓰는 window·supabaseClient(시험이 db.rows 에 줄을 넣는다) ----
export const db = { rows: [], updates: [] };
const ord = (rows, col, asc) => rows.map((r, i) => [r, i]).sort((x, y) => {
  const a = new Date(x[0][col]).getTime(), b = new Date(y[0][col]).getTime();
  return (asc ? a - b : b - a) || (asc ? x[1] - y[1] : y[1] - x[1]); // 같은 시각: 넣은 순서(오름차순) · 거꾸로(내림차순) = order by 시각, id
}).map((p) => p[0]);
function q(table) {
  let rows = table === "personal_statements" ? db.rows.slice() : [], upd = null;
  const api = {
    select() { return api; },
    eq(k, v) { if (upd) { db.updates.push({ table, key: k, value: v, set: upd }); return Promise.resolve({ error: null }); } rows = rows.filter((r) => r[k] === v); return api; },
    order(col, o) { rows = ord(rows, col, !o || o.ascending !== false); return api; },
    range(x, y) { return Promise.resolve({ data: rows.slice(x, y + 1), error: null }); },
    update(u) { upd = u; return api; },
    then(res, rej) { return Promise.resolve({ data: rows, error: null }).then(res, rej); },
  };
  return api;
}
export const window = { supabaseClient: { from: q }, SCHOOL_QUESTIONS_MAP: null, PS_TEACHER_EDIT_MAP: {}, getActivePsStudentYear: () => "" };
const console = { error() {}, warn() {}, log() {} };
// ---- 원본 줄 ----
${take(BE, 907, 1106)}

export function suitabilityOf(totalScore) {
${take(BE, 629, 633)}
  return suitability;
}
export function isMissingOf(finalParsedData) {
${take(BE, 638, 645)}
  return isMissing;
}

${take(BE, 1423, 1453)}

${take(BE, 1893, 1911)}

// 저장 뒤 상태 바꾸기(savePersonalStatement 3단계): 바꾼 값은 db.updates 에 남는다
export async function statusAfterSave(student, studentId) {
${take(BE, 1704, 1720)}
}

${take(BE, 2225, 2286)}

${take(SC, 451, 460)}

${take(SC, 1589, 1596)}

// 목록 '글자수 현황' 칸: td.innerHTML 에 그린 글자를 돌려준다
export function psProgressCell(student, PS_PROGRESS_MAP) {
  const col = { key: "psProgress" }, td = { innerHTML: "" };
  if (false) {}
${take(SC, 826, 888)}
  return td.innerHTML;
}
// 최종 제출 빈 문항 검사: 처음 빈 문항 라벨(없으면 null)
export function unwrittenOf(matchedSchool, currentQNum, currentTextAreaVal, hData) {
${take(SC, 3321, 3335)}
  return unwrittenQuestionLabel;
}
export { calculateRecordScore, updatePassStatus, calcPsStatusForSchool, getAllPsProgress, getCharCount };
`);
console.log("record_original.js · sci_original.js 를 만들었습니다.");
