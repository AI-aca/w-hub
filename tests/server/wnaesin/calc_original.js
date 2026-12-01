// 원본 wnaesin 계산 함수 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
// 출처: GitHub AI-aca/wnaesin main de72860 index.html (git blob 018a04a9b10fdac8ca098b0b036c04eafdfbf7dd, 실제 사이트와 같음 2026-12-01 확인)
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
// ---- 원본 줄 ----
const curOf = (year, grade) => (Number(year) - Number(grade) >= 2024 ? "22개정" : "15개정");
const normTerm = (t) => /기말/.test(t) ? "기말" : /중간/.test(t) ? "중간" : null;
function normValue(subject, f, v){
  if (subjLayout(subject) === "basic" && f === "difficulty" && v === "특별") return "특상";
  return v;
}
const cleanUnit = (u) => String(u || "").replace(/^\[[^\]]+\]\s*/, "").replace(/\s*\((15|22)개정\)$/, "");
// 난이도 단계(0=가장 어려움 … 4=가장 쉬움). 글자로 먼저 판단, 아니면 선택 목록 순서
function diffRank(v, order=[]){
  const k = { "특":0, "상":1, "중":3, "하":4, "유":1, "무":3 }[String(v || "").trim()[0]];
  if (k !== undefined) return k;
  const i = order.indexOf(v); return i < 0 ? 4 : Math.min(4, Math.round(i * 4 / Math.max(order.length - 1, 1)));
}
const rExamName = (y, s, t) => `${y}학년도 ${s}학기 ${t}고사`;
const rShort = (y, s, t) => `${String(y).slice(2)}-${s} ${t}`;
const rOrd = (r) => r.year * 10 + r.semester * 2 + (r.term === "기말" ? 1 : 0);
const rDisp = (r) => `${r.student_name}${Number(r.name_no) ? `${r.name_no}` : ""}`;
function rSplit(v){ const t = String(v || "").replace(/\s+/g, ""); const m = t.match(/^(.*?)(?:\((\d{1,2})\)|(\d{1,2}))$/); return m && m[1] ? [m[1], Number(m[2] ?? m[3])] : [t, 0]; }
function rBand(sc){ if (sc === null || sc === "" || sc === undefined) return ""; const n = Number(sc); return n >= 100 ? "만점" : n >= 90 ? "90점대" : n >= 80 ? "80점대" : n >= 70 ? "70점대" : "70점 미만"; }
const rValid = (r) => r.score !== null && r.score !== "" && r.score !== undefined && (r.status || "정상") === "정상";
function maskName(name){
  const n = String(name || "").replace(/\(\d+\)$/, "").replace(/\d+$/, "").replace(/\s+/g, "");
  const c = [...n];
  if (c.length <= 1) return c.length ? c[0] + "O" : "";
  if (!/^[가-힣]+$/.test(n)) return c[0] + "O".repeat(c.length - 1);
  if (c.length === 2) return c[0] + "O";
  if (c.length === 3) return c[0] + "O" + c[2];
  return c[0] + "O".repeat(c.length - 2) + c[c.length - 1];
}
function rStat(rows){
  const v = rows.filter(rValid).map((r) => Number(r.score));
  const n = v.length, sum = v.reduce((a, b) => a + b, 0);
  return { n, all:rows.length, avg:n ? sum / n : null, full:v.filter((x) => x >= 100).length, p90:v.filter((x) => x >= 90).length, max:n ? Math.max(...v) : null, min:n ? Math.min(...v) : null };
}
const f1 = (x) => x === null || x === undefined ? "-" : (Math.round(x * 10) / 10).toString();
const pc = (a, b) => b ? Math.round(a * 1000 / b) / 10 + "%" : "-";
function rHonorData(){
  const rows = R.yearRows.filter((r) => r.semester === R.sem && r.term === R.term && rValid(r) && Number(r.score) >= HO.cut);
  const g = { 중1:[], 중2:[], 중3:[], 고등:[] };
  rows.forEach((r) => { const k = r.level === "고" ? "고등" : `중${r.grade}`; g[k]?.push(r); });
  for (const k in g) g[k].sort((a, b) => Number(b.score) - Number(a.score) || a.school_name.localeCompare(b.school_name) || a.student_name.localeCompare(b.student_name));
  return Object.entries(g).filter(([k, v]) => HO.groups[k] && v.length);
}
// ---- 감싸는 함수: 점수 검사(L2512 의 조건 글자 그대로) ----
export function scoreBad(v) { const r = { f: { score: v } }; return r.f.score !== "" && !(/^\d{1,3}(\.\d)?$/.test(r.f.score) && Number(r.f.score) <= 100); }
// ---- 감싸는 함수: 우수자 두 단 나누기(L2741~L2742) ----
export function honorCols(groups) {
  const cols = [[], []], h = [0, 0];
  groups.forEach(([k, v]) => { const c = h[0] <= h[1] ? 0 : 1; cols[c].push([k, v]); h[c] += v.length + 2; });
  return cols;
}
export { curOf, normTerm, normValue, cleanUnit, diffRank, rExamName, rShort, rOrd, rDisp, rSplit, rBand, rValid, maskName, rStat, f1, pc, rHonorData };
