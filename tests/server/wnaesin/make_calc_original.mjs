// 원본 wnaesin index.html 에서 줄 범위를 그대로 떼어 calc_original.js 를 만든다(손으로 옮겨 적지 않음).
// 쓰는 법: node tests/server/wnaesin/make_calc_original.mjs <받은 wnaesin index.html> tests/server/wnaesin/calc_original.js
// 원본 파일의 git blob 이 아래 BLOB 과 다르면 멈춘다(원본이 바뀌었으면 대조표 53번부터 다시 맞춘다).
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const BLOB = "018a04a9b10fdac8ca098b0b036c04eafdfbf7dd";
const [src, out] = process.argv.slice(2);
// 줄 끝은 LF 로 맞춰 셈(Windows 에서 받으면 CRLF 일 수 있음 — git blob 은 LF 기준)
const buf = Buffer.from(readFileSync(src, "utf8").replace(/\r\n/g, "\n"), "utf8");
const blob = createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");
if (blob !== BLOB) { console.error(`원본 blob 이 다릅니다: ${blob} (기대 ${BLOB})`); process.exit(1); }
const L = buf.toString("utf8").split("\n");
const take = (a, b = a) => L.slice(a - 1, b).join("\n");
// L2512 는 저장 함수 안의 한 줄이라 줄 전체를 쓸 수 없다. 그 줄에서 점수 검사 조건 글자만 그대로 꺼낸다.
const scoreLine = take(2512);
const cond = scoreLine.match(/r\.f\.score !== "" && (!\(\/\^\\d\{1,3\}\(\\\.\\d\)\?\$\/\.test\(r\.f\.score\) && Number\(r\.f\.score\) <= 100\))/);
if (!cond) { console.error("L2512 에서 점수 검사 조건을 찾지 못했습니다."); process.exit(1); }
const parts = [
`// 원본 wnaesin 계산 함수 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
// 출처: GitHub AI-aca/wnaesin main de72860 index.html (git blob ${BLOB}, 실제 사이트와 같음 2026-12-01 확인)
//   L1206 curOf · L1522~L1526 normTerm·normValue · L1544~L1550 cleanUnit·diffRank · L2123~L2128 rExamName·rShort·rOrd·rDisp·rSplit·rBand ·
//   L2131 rValid · L2133~L2141 maskName · L2596~L2602 rStat·f1·pc · L2512 점수 검사 조건(줄 안의 글자) · L2732~L2738 rHonorData ·
//   L2741~L2742 우수자 두 단 나누기(rHonorHtml 안).
// 줄은 tests/server/wnaesin/make_calc_original.mjs 가 원본에서 그대로 복사한다. 끼운 것은 아래 표시한 대역(stub)·감싸는 함수·export 뿐.
// deno-lint-ignore-file
// ---- 대역(원본 화면 밖의 것): 과목 형식, 우수자 화면 상태 ----
export const LAYOUT = {};
const subjLayout = (s) => LAYOUT[s] || "basic";
export const R = { yearRows: [], sem: 1, term: "중간" };
export const HO = { cut: 90, groups: { 중1: true, 중2: true, 중3: true, 고등: true } };
// ---- 원본 줄 ----`,
take(1206), take(1522, 1526), take(1544, 1550), take(2123, 2128), take(2131), take(2133, 2141), take(2596, 2602), take(2732, 2738),
`// ---- 감싸는 함수: 점수 검사(L2512 의 조건 글자 그대로) ----
export function scoreBad(v) { const r = { f: { score: v } }; return r.f.score !== "" && ${cond[1]}; }
// ---- 감싸는 함수: 우수자 두 단 나누기(L2741~L2742) ----
export function honorCols(groups) {
${take(2741, 2742)}
  return cols;
}
export { curOf, normTerm, normValue, cleanUnit, diffRank, rExamName, rShort, rOrd, rDisp, rSplit, rBand, rValid, maskName, rStat, f1, pc, rHonorData };
`];
writeFileSync(out, parts.join("\n"));
console.log(`만듦: ${out}`);
