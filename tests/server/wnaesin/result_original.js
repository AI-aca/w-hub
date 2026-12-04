// 원본 wnaesin '성적 결과' 화면 함수 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
// 출처: GitHub AI-aca/wnaesin main 2385805 index.html (git blob e6137e0e66ff0b0e63811edbc71c5c534baa8d0e, 실제 사이트와 같음 문서 59 4절)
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
// ---- 원본 줄 ----
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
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
function rFilt(rows, { exam=true, school=true, grade=true } = {}){
  return rows.filter((r) => (!exam || (r.semester === R.sem && r.term === R.term)) && (!school || !R.school || r.school_name === R.school) && (!grade || !R.grade || r.grade === R.grade) && (!R.level || r.level === R.level));
}
function rStat(rows){
  const v = rows.filter(rValid).map((r) => Number(r.score));
  const n = v.length, sum = v.reduce((a, b) => a + b, 0);
  return { n, all:rows.length, avg:n ? sum / n : null, full:v.filter((x) => x >= 100).length, p90:v.filter((x) => x >= 90).length, max:n ? Math.max(...v) : null, min:n ? Math.min(...v) : null };
}
const f1 = (x) => x === null || x === undefined ? "-" : (Math.round(x * 10) / 10).toString();
const pc = (a, b) => b ? Math.round(a * 1000 / b) / 10 + "%" : "-";
function rKillCharts(){ R.charts.forEach((c) => c.destroy()); R.charts = []; }
const RC = ["#8b7cff","#45d4c8","#f472b6","#60a5fa","#e6c27a","#a3e635","#fb923c","#c084fc","#2dd4bf","#f87171"];
function rRenderStats(){
  rKillCharts();
  if (rNeedW(true)) { $("rSt").innerHTML = rNeed(rNeedW(true)); return; }
  const rows = rFilt(R.yearRows), st = rStat(rows);
  const bands = ["만점","90점대","80점대","70점대","70점 미만"].map((b) => [b, rows.filter(rValid).filter((r) => rBand(r.score) === b).length]);
  const bySch = {}; rows.forEach((r) => { (bySch[r.school_name + "|" + r.grade] ||= []).push(r); });
  const byT = {}; rows.forEach((r) => { (byT[r.teacher || "(미입력)"] ||= []).push(r); });
  $("rSt").innerHTML = `
    <div class="ptitle"><h2>${esc(S.subject)} 성적 통계</h2><span class="muted">${rExamName(S.year, R.sem, R.term)} · ${esc(RN())}${R.school ? " · " + esc(R.school) : ""}${R.grade ? " · " + R.grade + "학년" : ""}</span></div>
    <div class="rkpis">
      <div class="rkpi"><b>${st.n}</b><span>응시 인원 (입력 ${st.all}명)</span></div>
      <div class="rkpi"><b>${f1(st.avg)}</b><span>평균</span></div>
      <div class="rkpi"><b>${st.full}</b><span>만점 인원</span></div>
      <div class="rkpi"><b>${st.p90}</b><span>90점 이상 (${pc(st.p90, st.n)})</span></div>
      <div class="rkpi"><b>${st.max ?? "-"} / ${st.min ?? "-"}</b><span>최고 / 최저</span></div>
    </div>
    <div class="rgrid2">
      <div class="card"><h3>점수 범위 분포</h3><div class="rchart"><canvas id="rcBand"></canvas></div></div>
      <div class="card"><h3>학교·학년별</h3><div style="max-height:320px;overflow:auto"><table class="rt"><thead><tr><th>학교</th><th>학년</th><th>응시</th><th>평균</th><th>만점</th><th>90점 이상</th></tr></thead><tbody>
        ${Object.entries(bySch).sort().map(([k, v]) => { const [s, g] = k.split("|"), x = rStat(v); return `<tr><td class="l">${esc(s)}</td><td>${g}</td><td>${x.n}</td><td>${f1(x.avg)}</td><td>${x.full}</td><td>${x.p90} (${pc(x.p90, x.n)})</td></tr>`; }).join("") || `<tr><td colspan="6" class="muted">기록이 없습니다</td></tr>`}
      </tbody></table></div></div>
    </div>
    ${S.role === "owner" ? `<div class="card" style="margin-top:14px"><h3>담당자별 <small class="muted">관리자만 보임</small></h3><table class="rt"><thead><tr><th>담당자</th><th>응시</th><th>평균</th><th>만점</th><th>90점 이상</th></tr></thead><tbody>
      ${Object.entries(byT).sort().map(([t, v]) => { const x = rStat(v); return `<tr><td class="l">${esc(t)}</td><td>${x.n}</td><td>${f1(x.avg)}</td><td>${x.full}</td><td>${x.p90} (${pc(x.p90, x.n)})</td></tr>`; }).join("")}
    </tbody></table></div>` : ""}`;
  if (window.Chart && st.n) R.charts.push(new Chart($("rcBand"), { type:"doughnut", data:{ labels:bands.map((b) => b[0]), datasets:[{ data:bands.map((b) => b[1]), backgroundColor:["#f472b6","#8b7cff","#45d4c8","#60a5fa","#8b93a8"], borderWidth:0 }] }, options:{ maintainAspectRatio:false, plugins:{ legend:{ position:"right", labels:{ color:"#cbd5e1" } } } } }));
}
async function rLoadAll(){
  const key = `${S.region}|${S.subject}`;
  if (R.allKey === key && R.allRows) return R.allRows;
  const r = await api("resultQuery", { region:S.region, subject:S.subject });
  r.rows.forEach(rNum); R.allRows = r.rows; R.allKey = key; return R.allRows;
}
const rExamsOf = (rows) => [...new Map(rows.map((r) => [rOrd(r), r])).values()].sort((a, b) => rOrd(a) - rOrd(b)).map((r) => ({ year:r.year, semester:r.semester, term:r.term, ord:rOrd(r) }));
function rLine(canvas, labels, sets, yMax=100){
  if (!window.Chart) return;
  R.charts.push(new Chart(canvas, { type:"line", data:{ labels, datasets:sets.map((s, i) => ({ label:s.label, data:s.data, borderColor:s.color || RC[i % RC.length], backgroundColor:s.color || RC[i % RC.length], borderDash:s.dash || [], spanGaps:true, tension:.25, pointRadius:3 })) },
    options:{ maintainAspectRatio:false, scales:{ y:{ suggestedMin:Math.max(0, yMax - 50), max:yMax, ticks:{ color:"#94a3b8" }, grid:{ color:"rgba(255,255,255,.06)" } }, x:{ ticks:{ color:"#94a3b8" }, grid:{ display:false } } }, plugins:{ legend:{ labels:{ color:"#cbd5e1" } } } } }));
}
async function rRenderTSchool(){
  rKillCharts();
  if (rNeedW(false)) { $("rTs").innerHTML = rNeed(rNeedW(false)); return; }
  $("rTs").innerHTML = `<div class="muted" style="padding:30px">불러오는 중…</div>`;
  let all; try { all = await rLoadAll(); } catch(e) { toast(e.message, true); return; }
  const rows = all.filter((r) => (!R.grade || r.grade === R.grade) && (!R.level || r.level === R.level));
  const exams = rExamsOf(rows), labels = exams.map((e) => rShort(e.year, e.semester, e.term));
  const schools = R.school ? [R.school] : [...new Set(rows.map((r) => r.school_name))].sort((a, b) => rows.filter((r) => r.school_name === b).length - rows.filter((r) => r.school_name === a).length).slice(0, 8);
  const pick = (s, e) => rows.filter((r) => r.school_name === s && rOrd(r) === e.ord);
  const cen = exams.map((e) => rStat(rows.filter((r) => rOrd(r) === e.ord)));
  $("rTs").innerHTML = `
    <div class="ptitle"><h2>학교별 재원생 평균 추이</h2><span class="muted">${esc(S.subject)} · ${esc(RN())}${R.grade ? " · " + R.grade + "학년" : " · 전 학년"}${R.school ? "" : " · 기록 많은 학교 8곳"}</span></div>
    ${exams.length ? `<div class="card"><h3>평균 점수</h3><div class="rchart"><canvas id="rcTs1"></canvas></div></div>
    <div class="card" style="margin-top:14px"><h3>90점 이상 비율 (%)</h3><div class="rchart"><canvas id="rcTs2"></canvas></div></div>
    <div class="card" style="margin-top:14px"><h3>회차별 표 ${R.school ? `<small class="muted">${esc(R.school)}</small>` : `<small class="muted">센터 전체</small>`}</h3><div style="overflow:auto"><table class="rt"><thead><tr><th>회차</th><th>응시</th><th>평균</th><th>만점</th><th>90점 이상</th><th>최고</th><th>최저</th></tr></thead><tbody>
      ${exams.map((e, i) => { const x = R.school ? rStat(pick(R.school, e)) : cen[i]; return `<tr><td>${rExamName(e.year, e.semester, e.term)}</td><td>${x.n}</td><td>${f1(x.avg)}</td><td>${x.full}</td><td>${x.p90} (${pc(x.p90, x.n)})</td><td>${x.max ?? "-"}</td><td>${x.min ?? "-"}</td></tr>`; }).join("")}
    </tbody></table></div></div>` : `<div class="card muted" style="padding:30px;text-align:center">기록이 없습니다</div>`}`;
  if (!exams.length) return;
  rLine($("rcTs1"), labels, [...schools.map((s) => ({ label:s, data:exams.map((e) => { const x = rStat(pick(s, e)); return x.n ? Math.round(x.avg * 10) / 10 : null; }) })), ...(R.school ? [] : [{ label:"센터 전체", data:cen.map((x) => x.n ? Math.round(x.avg * 10) / 10 : null), color:"#e2e8f0", dash:[6, 4] }])]);
  rLine($("rcTs2"), labels, schools.map((s) => ({ label:s, data:exams.map((e) => { const x = rStat(pick(s, e)); return x.n ? Math.round(x.p90 * 1000 / x.n) / 10 : null; }) })), 100);
}
const pKey = (r) => `${r.school_name}|${r.student_name}|${r.name_no}|${r.entry_year}`;
async function rRenderTStudent(){
  rKillCharts();
  if (rNeedW(false)) { $("rTp").innerHTML = rNeed(rNeedW(false)); return; }
  let all; try { all = await rLoadAll(); } catch(e) { toast(e.message, true); return; }
  const people = [...new Map(all.map((r) => [pKey(r), r])).values()].map((r) => ({ key:pKey(r), name:rDisp(r), school:r.school_name, entry:r.entry_year, grade:S.year - r.entry_year }));
  const inSchool = people.filter((p) => (!R.school || p.school === R.school) && (!R.grade || p.grade === R.grade)).sort((a, b) => a.school.localeCompare(b.school) || a.name.localeCompare(b.name));
  if (R.person && !people.some((p) => p.key === R.person)) R.person = null;
  const me = people.find((p) => p.key === R.person);
  // 위쪽: 이름 검색 → 학교 → 학생 → ◀ ▶ (모의고사 관리와 같은 구성)
  const list = inSchool.length ? inSchool : people;
  const idx = me ? list.findIndex((p) => p.key === me.key) : -1;
  let html = `<div class="ptitle"><h2>학생별 점수 추이</h2><span class="muted">${esc(S.subject)} · ${esc(RN())}</span></div>
    <div class="card" style="margin-bottom:14px"><div class="row">
      <input id="tpSearch" placeholder="학생 이름 검색 (센터 전체)" style="width:220px" list="tpNames"><datalist id="tpNames">${people.map((p) => `<option value="${esc(p.name)} · ${esc(p.school)} ${p.grade >= 1 && p.grade <= 3 ? p.grade + "학년" : `${p.entry}입학`}">`).join("")}</datalist>
      <select id="tpPick" style="min-width:240px"><option value="">학생 선택 (${list.length}명)</option>${list.map((p) => `<option value="${esc(p.key)}" ${me && p.key === me.key ? "selected" : ""}>${esc(p.name)} (${esc(p.school)} ${p.grade >= 1 && p.grade <= 3 ? p.grade + "학년" : p.entry + "입학"})</option>`).join("")}</select>
      <button id="tpPrev">◀</button><button id="tpNext">▶</button><span class="muted" style="font-size:12.5px">왼쪽 사이드바에서 학교·학년을 고르면 목록이 좁혀집니다</span>
    </div></div>`;
  if (!me) {
    // 학교 안 학생 × 회차 표
    if (!R.school) html += `<div class="card muted" style="padding:24px;text-align:center">왼쪽에서 <b>학교</b>를 고르면 그 학교 학생들의 회차별 점수 표가 나옵니다. 또는 위에서 학생을 고르세요.</div>`;
    else {
      const rows = all.filter((r) => r.school_name === R.school && inSchool.some((p) => p.key === pKey(r)));
      const exams = rExamsOf(rows);
      html += `<div class="card"><h3>${esc(R.school)} ${R.grade ? R.grade + "학년(올해 기준)" : "전체"} 학생별 점수 <small class="muted">${inSchool.length}명 · 이름을 누르면 개인 추이</small></h3><div style="overflow:auto;max-height:calc(100vh - 320px)"><table class="rt"><thead><tr><th>이름</th><th>학년</th>${exams.map((e) => `<th>${rShort(e.year, e.semester, e.term)}</th>`).join("")}<th>추이</th><th>직전 대비</th></tr></thead><tbody>
        ${inSchool.map((p) => { const mine = rows.filter((r) => pKey(r) === p.key); const sc = exams.map((e) => { const x = mine.find((r) => rOrd(r) === e.ord); return x && rValid(x) ? Number(x.score) : null; });
          const got = sc.filter((v) => v !== null); const d = got.length > 1 ? got[got.length - 1] - got[got.length - 2] : null;
          return `<tr><td class="l"><a data-p="${esc(p.key)}">${esc(p.name)}</a></td><td>${p.grade >= 1 && p.grade <= 3 ? p.grade : "-"}</td>${sc.map((v) => `<td class="${v === null ? "" : v >= 100 ? "sc100" : v >= 90 ? "sc90" : ""}">${v ?? ""}</td>`).join("")}<td>${rSpark(sc)}</td><td class="${d > 0 ? "up" : d < 0 ? "dn" : ""}">${d === null ? "-" : d > 0 ? "↑" + f1(d) : d < 0 ? "↓" + f1(-d) : "→"}</td></tr>`; }).join("")}
      </tbody></table></div></div>`;
    }
    $("rTp").innerHTML = html;
  } else {
    const mine = all.filter((r) => pKey(r) === me.key).sort((a, b) => rOrd(a) - rOrd(b));
    const avgOf = (r) => rStat(all.filter((x) => x.school_name === r.school_name && x.grade === r.grade && rOrd(x) === rOrd(r))).avg;
    html += `<div class="card"><h3>${esc(me.name)} <small class="muted">${esc(me.school)} · ${me.grade >= 1 && me.grade <= 3 ? `지금 ${me.grade}학년` : me.entry + "입학"} · ${esc(S.subject)}</small></h3>
      <div class="rchart"><canvas id="rcTp"></canvas></div>
      <div style="overflow:auto;margin-top:12px"><table class="rt"><thead><tr><th>회차</th><th>학년</th><th>점수</th><th>점수 범위</th><th>같은 학교·학년 평균</th><th>성취도</th><th>등급</th><th>상태</th><th>담당자</th><th>비고</th></tr></thead><tbody>
      ${mine.map((r) => `<tr><td>${rExamName(r.year, r.semester, r.term)}</td><td>${r.grade}</td><td class="${rValid(r) ? (r.score >= 100 ? "sc100" : r.score >= 90 ? "sc90" : "") : ""}">${r.score ?? "-"}</td><td>${rBand(r.score) || "-"}</td><td>${f1(avgOf(r))}</td><td>${esc(r.achievement || "-")}</td><td>${esc(r.rank_grade || "-")}</td><td>${esc(r.status)}</td><td>${esc(r.teacher || "-")}</td><td class="l">${esc(r.memo || "")}</td></tr>`).join("")}
      </tbody></table></div><div class="row" style="margin-top:10px"><button id="tpBack">← 학교 표로</button></div></div>`;
    $("rTp").innerHTML = html;
    rLine($("rcTp"), mine.map((r) => rShort(r.year, r.semester, r.term)), [{ label:me.name, data:mine.map((r) => rValid(r) ? Number(r.score) : null), color:"#8b7cff" }, { label:"같은 학교·학년 평균", data:mine.map((r) => { const a = avgOf(r); return a === null ? null : Math.round(a * 10) / 10; }), color:"#94a3b8", dash:[6, 4] }]);
    $("tpBack").onclick = () => { R.person = null; rRenderTStudent(); };
  }
  $("tpPick").onchange = (e) => { R.person = e.target.value || null; rRenderTStudent(); };
  const go = (d) => { if (!list.length) return; const i = idx < 0 ? (d > 0 ? 0 : list.length - 1) : idx + d; if (i < 0 || i >= list.length) { toast(d < 0 ? "첫 번째 학생입니다." : "마지막 학생입니다."); return; } R.person = list[i].key; rRenderTStudent(); };
  $("tpPrev").onclick = () => go(-1); $("tpNext").onclick = () => go(1);
  $("tpSearch").onchange = (e) => { const v = e.target.value; const p = people.find((x) => v.startsWith(x.name + " · " + x.school)); if (p) { R.person = p.key; rRenderTStudent(); } };
  $("rTp").querySelectorAll("a[data-p]").forEach((a) => a.onclick = () => { R.person = a.dataset.p; rRenderTStudent(); });
}
function rSpark(vals){
  const v = vals.map((x, i) => [i, x]).filter(([, x]) => x !== null); if (v.length < 2) return "";
  const W = 70, H = 20, n = vals.length - 1 || 1, lo = Math.min(...v.map(([, x]) => x)), hi = Math.max(...v.map(([, x]) => x)), sp = hi - lo || 1;
  return `<svg width="${W}" height="${H}"><polyline fill="none" stroke="#8b7cff" stroke-width="1.6" points="${v.map(([i, x]) => `${(i / n * (W - 4) + 2).toFixed(1)},${(H - 2 - (x - lo) / sp * (H - 4)).toFixed(1)}`).join(" ")}"/></svg>`;
}
const HO = { cut:90, groups:{ 중1:true, 중2:true, 중3:true, 고등:true }, t1:"", t2a:"", t2b:"내신우수", t3:"", show:false, theme:"dark", save:"both" };
function rHonorData(){
  const rows = R.yearRows.filter((r) => r.semester === R.sem && r.term === R.term && rValid(r) && Number(r.score) >= HO.cut);
  const g = { 중1:[], 중2:[], 중3:[], 고등:[] };
  rows.forEach((r) => { const k = r.level === "고" ? "고등" : `중${r.grade}`; g[k]?.push(r); });
  for (const k in g) g[k].sort((a, b) => Number(b.score) - Number(a.score) || a.school_name.localeCompare(b.school_name) || a.student_name.localeCompare(b.student_name));
  return Object.entries(g).filter(([k, v]) => HO.groups[k] && v.length);
}
function rHonorHtml(theme, real=false){
  const groups = rHonorData();
  const cols = [[], []], h = [0, 0];
  groups.forEach(([k, v]) => { const c = h[0] <= h[1] ? 0 : 1; cols[c].push([k, v]); h[c] += v.length + 2; });
  const nm = RN();
  return `<div class="hof ${theme}">
    <div class="t1">${esc(HO.t1 || nm + " 명예의 전당")}</div>
    <div class="wreath"><img src="${HO_WREATH}" alt="">
      <div><div class="t2"><span class="a">${esc(HO.t2a || nm)}</span>${esc(HO.t2b || "내신우수")}</div></div></div>
    <div class="ribbon"><span class="ln"></span><span class="bd">${esc(HO.t3 || `${S.year}학년도 ${R.sem}학기 ${R.term}고사`)}</span><span class="ln"></span></div>
    <div class="cols"${groups.length === 1 ? ' style="grid-template-columns:minmax(0,600px);justify-content:center"' : ""}>${cols.filter((c) => c.length).map((c) => `<div>${c.map(([k, v]) => `<div class="grp"><div class="gh">${k}</div>${v.map((r) => `<div class="gr"><span>${esc(r.level === "고" ? r.school_name + r.grade : r.school_name)}</span><span>${esc(real ? rDisp(r) : maskName(r.student_name))}</span><span>${f1(Number(r.score))}</span></div>`).join("")}</div>`).join("")}</div>`).join("")}</div>
    <div class="foot"><span>${esc(nm)}</span></div>
  </div>`;
}
export { HO, esc, rFilt, rStat, f1, pc, rExamsOf, pKey, rRenderStats, rRenderTSchool, rRenderTStudent, rHonorData, rHonorHtml, rSpark };
