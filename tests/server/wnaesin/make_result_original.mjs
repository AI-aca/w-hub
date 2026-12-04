// 원본 wnaesin index.html 에서 '성적 결과' 화면(통계·학교별 추이·학생별 추이·우수자) 줄을 그대로 떼어 result_original.js 를 만든다(손으로 옮겨 적지 않음).
// 쓰는 법: node tests/server/wnaesin/make_result_original.mjs <받은 wnaesin index.html> tests/server/wnaesin/result_original.js
// 원본 파일의 git blob 이 아래 BLOB(2385805 판)과 다르면 멈춘다(원본이 바뀌었으면 대조표 53번부터 다시 맞춘다).
// 5-A 의 calc_original.js(de72860 판)와 따로 둔다: 2385805 는 527줄 색 규칙 하나만 바뀌어 계산 줄은 같고, 그 생성기는 옛 판만 받는다(문서 59 8절).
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
const expect = { 851: "const esc", 2123: "const rExamName", 2131: "const rValid", 2133: "function maskName", 2593: "function rFilt", 2607: "function rRenderStats",
  2642: "const rExamsOf", 2643: "function rLine", 2650: "async function rRenderTSchool", 2673: "const pKey", 2674: "async function rRenderTStudent",
  2722: "function rSpark", 2731: "const HO =", 2732: "function rHonorData", 2739: "function rHonorHtml" };
for (const [n, s] of Object.entries(expect)) if (!L[Number(n) - 1].trimStart().startsWith(s)) { console.error(`L${n} 이 '${s}' 로 시작하지 않습니다.`); process.exit(1); }
const parts = [
`// 원본 wnaesin '성적 결과' 화면 함수 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
// 출처: GitHub AI-aca/wnaesin main 2385805 index.html (git blob ${BLOB}, 실제 사이트와 같음 문서 59 4절)
//   L851 esc · L2123~L2128 rExamName·rShort·rOrd·rDisp·rSplit·rBand · L2131 rValid · L2133~L2141 maskName ·
//   L2593~L2604 rFilt·rStat·f1·pc·rKillCharts·RC · L2607~L2633 rRenderStats(통계) · L2642~L2647 rExamsOf·rLine ·
//   L2650~L2670 rRenderTSchool(학교별 추이) · L2673~L2726 pKey·rRenderTStudent·rSpark(학생별 추이) · L2731~L2752 HO·rHonorData·rHonorHtml(우수자).
// 줄은 tests/server/wnaesin/make_result_original.mjs 가 원본에서 그대로 복사한다. 끼운 것은 아래 표시한 대역(stub)·export 뿐.
// deno-lint-ignore-file
// ---- 대역(원본 화면 밖의 것): 화면 상태 S·R, 칸 찾기 $(받은 HTML 을 모아 둠), 그래프(받은 설정을 모아 둠), 서버(resultQuery 자료), 안내 ----
export const S = { subject: "수학", year: 2026, role: "owner", region: "청라" };
export const R = { sem: 1, term: "중간", school: "", level: "", grade: 0, yearRows: [], allRows: null, allKey: "", person: null, charts: [] };
export const OUT = { html: {}, charts: [] };
export const DATA = { all: [] };
export const NAME = { rn: "청라센터" };
const RN = () => NAME.rn;
const HO_WREATH = "WREATH";
const el = (id) => ({ set innerHTML(v) { OUT.html[id] = v; }, get innerHTML() { return OUT.html[id] ?? ""; }, querySelectorAll: () => [], set onclick(_) {}, set onchange(_) {} });
const $ = (id) => el(id);
class Chart { constructor(cv, cfg) { OUT.charts.push(cfg); } destroy() {} }
const window = { Chart };
const api = async () => ({ rows: DATA.all });
const rNum = (r) => r;
const toast = () => {};
const rNeedW = () => "";
const rNeed = () => "";
// ---- 원본 줄 ----`,
take(851), take(2123, 2128), take(2131), take(2133, 2141), take(2593, 2604), take(2607, 2633), take(2636, 2647),
take(2650, 2670), take(2673, 2726), take(2731, 2752),
`export { HO, esc, rFilt, rStat, f1, pc, rExamsOf, pKey, rRenderStats, rRenderTSchool, rRenderTStudent, rHonorData, rHonorHtml, rSpark };
`];
writeFileSync(out, parts.join("\n"));
console.log(`만듦: ${out}`);
