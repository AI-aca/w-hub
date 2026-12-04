// 원본 내신 사이트 index.html 에서 '문항 분석' 계산·그리기 줄을 그대로 떼어 paper_original.js 를 만든다(손으로 옮겨 적지 않음). 5-D.
// 쓰는 법: node tests/server/wnaesin/make_paper_original.mjs <받은 wnaesin index.html> tests/server/wnaesin/paper_original.js
// 원본 파일의 git blob 이 아래 BLOB(2385805 판)과 다르면 멈춘다(원본이 바뀌었으면 대조표 53번부터 다시 맞춘다).
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const BLOB = "e6137e0e66ff0b0e63811edbc71c5c534baa8d0e";
const [src, out] = process.argv.slice(2);
const buf = Buffer.from(readFileSync(src, "utf8").replace(/\r\n/g, "\n"), "utf8");
const blob = createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");
if (blob !== BLOB) { console.error(`원본 blob 이 다릅니다: ${blob} (기대 ${BLOB})`); process.exit(1); }
const L = buf.toString("utf8").split("\n");
const take = (a, b = a) => L.slice(a - 1, b).join("\n");
// 줄 범위가 맞는지 첫 글자로 확인(줄이 밀리면 멈춤)
const expect = { 791: "const LVNAME", 798: "const KIND_LABEL", 799: "const FIELD", 805: "const QF", 808: "function subjLayout", 810: "function layout", 814: "function chartPlan",
  821: "const PALETTE", 851: "const esc", 879: "const codesOf", 880: "const schoolById", 881: "const regionSchools", 882: "const regionInfo", 884: "const RNAME", 885: "const RN",
  886: "const centerName", 1206: "const curOf", 1209: "function unitOptions", 1215: "function sortUnits", 1230: "function addRows", 1248: "function spellTargets",
  1267: "function spCtx", 1397: "const upRequired", 1399: "function extractExam", 1486: "function parseTSV", 1503: "const HEADERS", 1515: "function parseSem",
  1523: "function normValue", 1534: "function countBy", 1538: "function orderBy", 1544: "const cleanUnit", 1546: "function diffRank", 1551: "const rpPal",
  1553: "function rpDonut", 1636: "function renderReport", 1747: "function renderStatsShell", 1758: "function fillStatSchools", 1764: "let statSeq", 1765: "async function loadStats",
  1787: "function statsImageHtml", 2007: "function classify", 2047: "function buildImport" };
for (const [n, s] of Object.entries(expect)) if (!L[Number(n) - 1].trimStart().startsWith(s)) { console.error(`L${n} 이 '${s}' 로 시작하지 않습니다.`); process.exit(1); }
const parts = [
`// 원본 내신 사이트 '문항 분석' 계산·그리기 함수 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
// 출처: GitHub AI-aca/wnaesin main 2385805 index.html (git blob ${BLOB}, 실제 사이트와 같음 문서 59 4절)
//   L791 LVNAME · L798~L821 KIND_LABEL·FIELD·QF·EXAMS4·subjLayout·layout·chartPlan·PALETTE · L851 esc · L879~L886 codesOf·schoolById·regionSchools·RN ·
//   L1206~L1218 curOf·unitOptions·sortUnits · L1230~L1241 addRows · L1248~L1260 spellTargets · L1267~L1271 spCtx · L1397~L1445 upRequired·extractExam ·
//   L1486~L1526 parseDelimited·HEADERS·headerMap·parseSem·normTerm·normValue · L1534~L1561 countBy·orderBy·cleanUnit·diffRank·rpPal·rpDonut ·
//   L1636~L1731 renderReport(문항 리포트 화면·저장 그림) · L1758~L1785 fillStatSchools·loadStats(출제 통계) · L1787~L1817 statsImageHtml · L2007~L2014 classify · L2047~L2068 buildImport.
// 줄은 tests/server/wnaesin/make_paper_original.mjs 가 원본에서 그대로 복사한다. 끼운 것은 아래 표시한 대역(stub)·export 뿐.
// deno-lint-ignore-file
// ---- 대역(원본 화면 밖의 것): 화면 상태 S, 칸 찾기 $(값·HTML 을 모아 둠), 서버(stats 응답), 그래프(받은 자료를 모아 둠) ----
export const S = { region: "청라", subject: "수학", level: "중", schoolId: 1, grade: 2, sem: 1, term: "중간", year: 2026, rows: [], subjects: [], schools: [], codes: [], regions: [], statYear: 2026, charts: [] };
export const OUT = { el: {}, charts: [], stats: null };
export const imFilesBox = { v: [] };
const $ = (id) => (OUT.el[id] ??= { id, value: "", innerHTML: "", textContent: "", set onchange(_) {}, classList: { toggle() {}, add() {}, remove() {} } });
const api = async () => OUT.stats;
const toast = () => {};
const window = { Chart: true };
function makeChart(canvas, type, data, total) { OUT.charts.push({ type, data: data.map((d) => [...d]), total }); return { destroy() {} }; }
const spellOk = new Set();
let reportChart = null;
// ---- 원본 줄 ----`,
take(791), take(798, 806), take(808, 821), take(851), take(879, 886), take(1206, 1218), take(1230, 1241), take(1248, 1260), take(1267, 1271),
take(1397, 1445), take(1486, 1526), take(1534, 1561), take(1636, 1731), take(1758, 1761), take(1764, 1785), take(1787, 1817), take(2007, 2014),
`let imFiles = imFilesBox.v;
export const setImFiles = (v) => { imFiles = v; };`,
take(2047, 2068),
`export { LVNAME, RN, centerName, subjLayout, KIND_LABEL, FIELD, QF, layout, chartPlan, PALETTE, esc, curOf, unitOptions, sortUnits, addRows, spellTargets, spCtx, upRequired, extractExam,
  parseDelimited, headerMap, rowFromHeader, parseSem, normTerm, normValue, countBy, orderBy, cleanUnit, diffRank, rpPal, rpDonut, renderReport, loadStats, statsImageHtml, classify, buildImport };
`];
writeFileSync(out, parts.join("\n"));
console.log(`만듦: ${out}`);
