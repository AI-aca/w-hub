// 원본 wmock index.html 에서 줄 범위를 그대로 떼어 report_original.js 를 만든다(손으로 옮겨 적지 않음).
// 쓰는 법: node tests/server/wmock/make_report_original.mjs <받은 wmock index.html> tests/server/wmock/report_original.js
import { readFileSync, writeFileSync } from "node:fs";
const [src, out] = process.argv.slice(2);
const L = readFileSync(src, "utf8").split("\n");
const take = (a, b = a) => L.slice(a - 1, b).join("\n");
const parts = [
`// 원본 wmock 성적표·추이·가져오기 함수 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
// 출처: GitHub AI-aca/wmock main ca6513d index.html (git blob 6bdfa58454d5e1c31e0ebe204118284d119d37ab, 실제 사이트와 같음 2026-11-30 확인)
//   L321 esc · L326 AREA_MAP · L389 safeName · L391~L398 fixNo · L738~L745 overScores · L1413 normCenter · L1571 avgMsg ·
//   L1580~L1625 reportHtml · L1627~L1656 reportPage2 · L1657~L1677 drawChart · L1731 pdfName · L1927~L1961 parseTool ·
//   학생별 성적 추이(viewTrend) 안의 L1507·L1517~L1519·L1521~L1524(표) · L1535~L1537·L1541(그래프 값) · 성적표 평균 칩(viewReport 안 L1698~L1701).
// 줄은 tests/server/wmock/make_report_original.mjs 가 원본에서 그대로 복사한다. 끼운 것은 아래 표시한 대역(stub)·감싸는 함수·export 뿐.
// deno-lint-ignore-file
import { S, isNum, GRADES, calc, f1, fp, fmax, avgList, GRADE_MIN } from "./calc_original.js";
// ---- 대역(원본 화면 밖의 것): 로고 글자, 차트·엑셀 라이브러리 흉내(받은 설정을 그대로 돌려줌) ----
const WZ_LOGO = "LOGO";
export const CAP = { chart: null, sheets: null };
class Chart { constructor(cv, cfg) { CAP.chart = cfg; } destroy() {} }
Chart.defaults = { font: {} };
const XLSX = { utils: { sheet_to_json: (sh) => sh.aoa } };
// ---- 원본 줄 ----`,
take(321), take(326), take(389), take(391, 398), take(738, 745), take(1413), take(1571),
take(1580, 1625), take(1627, 1656), take(1657, 1677), take(1731), take(1927, 1961),
`// ---- 감싸는 함수: 추이(viewTrend L1507·L1517~L1519 + 표 L1521~L1524, 그래프 값 L1535~L1537·L1541) ----
export function trendOrig(data, key) {
  const year = 0;
${take(1507)}
${take(1517, 1519)}
  const table = \`${take(1521, 1524).replace(/^\s*/, "")}\`;
  const chart = (gg, tt) => {
    const cv = { dataset: { g: gg, t: tt } };
${take(1535, 1537)}
    const fmt = ${take(1541).slice(take(1541).indexOf("fmt: ") + 5, take(1541).indexOf(", borderColor"))}; // L1541 의 fmt 식 그대로
    return { raw, maxY, fmt };
  };
  return { rows, table, chart, G };
}
// ---- 감싸는 함수: 성적표 평균 칩(viewReport L1698~L1701) ----
export function avgBarOrig(ex, k) {
  return \`${take(1698, 1701).replace(/^\s*/, "")}\`;
}
export { esc, AREA_MAP, safeName, fixNo, overScores, normCenter, avgMsg, reportHtml, reportPage2, drawChart, pdfName, parseTool, S, avgList, calc };`,
];
writeFileSync(out, parts.join("\n") + "\n");
