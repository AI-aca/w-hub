// 원본 wmock 계산 함수 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
// 출처: GitHub AI-aca/wmock main ca6513d index.html (git blob 6bdfa58454d5e1c31e0ebe204118284d119d37ab, 실제 사이트와 같음 2026-11-30 확인)
//   L401~L470 계산·표시 · L1553~L1570 avgList·GRADE_MIN · L1318~L1320 학년 석차(viewRank 안 gRk). 줄 사이에 끼운 것은 export·감싸는 함수뿐.
// deno-lint-ignore-file
export const S = { avgMode: "default", avgSel: [] };
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const GRADES = ["초6", "중1", "중2", "중3"]; // 학년 (빈칸 = 미입력)
function parseRatio(s) {
  const t = String(s ?? "").trim();
  const m = t.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (m) return Number(m[1]) / Number(m[2]);
  const n = Number(t); return Number.isFinite(n) ? n : 0;
}
const R9 = (x) => Math.round(x * 1e9) / 1e9;
function rankOf(vals) { // RANK.EQ(내림차순), 숫자만. 반환: 순위 배열(숫자 아님은 null)
  const nums = vals.filter(isNum).map(R9);
  return vals.map((v) => (isNum(v) ? 1 + nums.filter((x) => x > R9(v)).length : null));
}
const avg = (a) => { const n = a.filter(isNum); return n.length ? n.reduce((x, y) => x + y, 0) / n.length : null; };
function sumOrDash(arr) { const n = arr.filter(isNum); return n.length ? n.reduce((x, y) => x + y, 0) : null; }

function calc(ex) {
  const c = ex.config, st = ex.students.filter((s) => s.name);
  const km = parseRatio(c.conv?.math ?? "1.2"), ks = parseRatio(c.conv?.sci ?? "2/3");
  const mA = c.math.areas, sA = c.sci.areas;
  const areaIdx = (items, area) => items.map((it, i) => (it.area === area ? i : -1)).filter((i) => i >= 0);
  const mIdx = mA.map((a) => areaIdx(c.math.items, a)), sIdx = sA.map((a) => areaIdx(c.sci.items, a));
  const areaScore = (vals, idx) => { const v = idx.map((i) => vals[i]).filter(isNum); return v.length ? v.reduce((x, y) => x + y, 0) : null; };
  const max = {
    m: mIdx.map((ix) => ix.reduce((x, i) => x + (Number(c.math.items[i].max) || 0), 0)),
    s: sIdx.map((ix) => ix.reduce((x, i) => x + (Number(c.sci.items[i].max) || 0), 0)),
  };
  max.mt = max.m.reduce((x, y) => x + y, 0); max.st = max.s.reduce((x, y) => x + y, 0); max.tot = max.mt + max.st;
  max.cm = max.mt * km; max.cs = max.st * ks; max.ct = max.cm + max.cs;
  const rows = st.map((s) => {
    const m = mIdx.map((ix) => areaScore(s.m, ix)), sc = sIdx.map((ix) => areaScore(s.s, ix));
    const mt = sumOrDash(m), stt = sumOrDash(sc), tot = sumOrDash([mt, stt]);
    const conv = tot === null ? null : (isNum(mt) ? mt * km : 0) + (isNum(stt) ? stt * ks : 0);
    return { name: s.name, center: s.center, grade: s.grade || "", m, s: sc, mt, st: stt, tot, conv, cm: isNum(mt) ? mt * km : null, cs: isNum(stt) ? stt * ks : null };
  });
  // 순위·백분위 (백분위 = 석차 / 응시자 수)
  const cols = {};
  const addCol = (key, get) => {
    const v = rows.map(get), rk = rankOf(v), n = v.filter(isNum).length;
    cols[key] = { v, rk, n, pct: rk.map((r) => (r == null ? null : r / n)), avg: avg(v) };
  };
  mA.forEach((_, i) => addCol("m" + i, (r) => r.m[i]));
  sA.forEach((_, i) => addCol("s" + i, (r) => r.s[i]));
  addCol("mt", (r) => r.mt); addCol("st", (r) => r.st); addCol("tot", (r) => r.tot); addCol("conv", (r) => r.conv);
  // 평균 (시트: 과목 평균 = 영역 평균의 합)
  const A = { m: mA.map((_, i) => cols["m" + i].avg), s: sA.map((_, i) => cols["s" + i].avg) };
  A.mt = sumOrDash(A.m); A.st = sumOrDash(A.s); A.tot = sumOrDash([A.mt, A.st]);
  A.cm = isNum(A.mt) ? A.mt * km : null; A.cs = isNum(A.st) ? A.st * ks : null;
  A.ct = A.tot > 0 ? (A.mt || 0) * km + (A.st || 0) * ks : null;
  // 백분위 구간별 환산 평균 (5~10% … 25~30%)
  const bands = [[.05, .10], [.10, .15], [.15, .20], [.20, .25], [.25, .30]].map(([lo, hi]) => {
    const pick = (k, f) => avg(rows.map((r, i) => { const p = cols[k].pct[i]; return p != null && p >= lo - 1e-12 && p < hi - 1e-12 ? r[k] : null; }));
    const am = pick("mt"), as = pick("st");
    return { lo, hi, m: am == null ? null : am * km, s: as == null ? null : as * ks };
  });
  // 커트라인 백분위
  const cuts = (c.cutoffs || []).map((x) => {
    const pm = isNum(x.math) ? cutPct(cols.mt.v, x.math / km) : null;
    const ps = isNum(x.sci) ? cutPct(cols.st.v, x.sci / ks) : null;
    const t = (isNum(x.math) || isNum(x.sci)) ? (x.math || 0) + (x.sci || 0) : null;
    const pt = t != null ? cutPct(cols.conv.v, t) : null;
    return { name: x.name, math: x.math, sci: x.sci, tot: t, pm, ps, pt };
  });
  const itemAvg = { m: c.math.items.map((_, i) => avg(st.map((s) => s.m[i]))), s: c.sci.items.map((_, i) => avg(st.map((s) => s.s[i]))) };
  return { rows, cols, A, max, bands, cuts, km, ks, mA, sA, N: rows.length, itemAvg, stu: st };
}
function cutPct(vals, cut) { const n = vals.filter(isNum); if (!n.length) return null; return Math.min(1, (n.filter((v) => R9(v) > R9(cut)).length + 1) / n.length); }
const f1 = (v) => (isNum(v) ? (Math.round(v * 10 + 1e-9) / 10).toFixed(1) : "-");
const fp = (v, dash = "-") => (isNum(v) ? (Math.round(v * 1000 + 1e-9) / 10).toFixed(1) + "%" : dash);
const fmax = (v) => (isNum(v) ? (Number.isInteger(R9(v)) ? String(R9(v)) : f1(v)) : "-");
// 성적표에 넣을 평균들 (i: 학생 번호). 순서는 전체 → 초6 → 중1 → 중2 → 중3. 응시 10명 미만 학년은 뺌
function avgList(ex, k, i) {
  k._g = k._g || {};
  const all = { key: "all", label: "전체 평균", A: k.A, itemAvg: k.itemAvg, N: k.N };
  const gAvg = (g) => { if (!k._g[g]) k._g[g] = calc({ ...ex, students: ex.students.filter((s) => s.name && s.grade === g) });
    const kg = k._g[g]; return kg.N >= GRADE_MIN ? { key: g, label: `${g} 평균`, A: kg.A, itemAvg: kg.itemAvg, N: kg.N } : null; };
  if (S.avgMode === "default") { // 기본값: 자기 학년 + 바로 윗학년
    const g = k.rows[i]?.grade, gi = GRADES.indexOf(g);
    if (gi < 0) return [all];
    const out = [gAvg(g), gi + 1 < GRADES.length ? gAvg(GRADES[gi + 1]) : null].filter(Boolean);
    return out.length ? out : [all];
  }
  const out = [];
  if (S.avgSel.includes("all")) out.push(all);
  GRADES.forEach((g) => { if (S.avgSel.includes(g)) { const a = gAvg(g); if (a) out.push(a); } });
  return out.length ? out : [all];
}
const GRADE_MIN = 10; // 학년 평균은 응시 10명 이상인 학년만 (적은 인원은 개인 점수가 드러남)
export function gradeRankOrig(k, col) {
  // 학년 석차: 기준 항목 점수로 같은 학년(전 센터) 안에서 순위. 학년 미입력은 "-"
  const gRk = (() => { const out = k.rows.map(() => null); [...new Set(k.rows.map((r) => r.grade).filter(Boolean))].forEach((g) => {
    const rk = rankOf(k.rows.map((r, i) => (r.grade === g ? col.v[i] : null))); rk.forEach((x, i) => { if (x != null) out[i] = x; }); }); return out; })();
  return gRk;
}
export { isNum, GRADES, parseRatio, R9, rankOf, avg, sumOrDash, calc, cutPct, f1, fp, fmax, avgList, GRADE_MIN };
