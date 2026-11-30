// 원본 wmock 성적표·추이·가져오기 함수 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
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
// ---- 원본 줄 ----
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const AREA_MAP = { 기: "기하", 조: "조합", 대: "대수", 물: "물리", 화: "화학", 생: "생명과학", 지: "지구과학" };
const safeName = (s) => String(s).replace(/[\\/:*?"<>|]/g, "_");
function fixNo(v) {
  if (typeof v === "number" && v >= 20000 && v < 80000 && Number.isInteger(v)) {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return `${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
  }
  const t = String(v ?? "").trim();
  return /^\d{5}$/.test(t) && +t >= 20000 && +t < 80000 ? fixNo(+t) : t;
}
function overScores(config, students) {
  const out = [];
  students.forEach((s, r) => [["math", "m", "수학"], ["sci", "s", "과학"]].forEach(([key, f, subj]) => (s[f] || []).forEach((v, i) => {
    const it = config[key].items[i];
    if (it && isNum(v) && v > (Number(it.max) || 0) + 1e-9) out.push({ s, f, i, max: Number(it.max) || 0, txt: `${s.name || r + 1 + "번 줄"} · ${subj} ${it.no}번: ${fmax(v)}점 (만점 ${fmax(it.max)})` });
  })));
  return out;
}
function normCenter(v) { const t = String(v ?? "").replace(/\s+/g, ""); return t !== "센터" ? t.replace(/센터$/, "") : t; }
const avgMsg = (L) => (L.length === 1 ? `${L[0].label}만 반영합니다.` : `${L.slice(0, -1).map((a) => a.label).join(", ")}과 ${L[L.length - 1].label}의 <${L.length}개> 평균을 반영합니다.`);
function reportHtml(ex, k, i) {
  const AVS = avgList(ex, k, i);
  const r = k.rows[i], c = ex.config;
  const mA = k.mA, sA = k.sA;
  const val = (key) => k.cols[key].v[i], pct = (key) => fp(k.cols[key].pct[i], "미응시"), rk = (key) => k.cols[key].rk[i];
  const head = `<tr><th rowspan="2" style="width:74px">구분</th><th colspan="${mA.length + 1}">수학</th><th colspan="${sA.length + 1}">과학</th><th rowspan="2">종합</th></tr>
    <tr>${mA.map((a) => `<th>${esc(a)}</th>`).join("")}<th>수학 계</th>${sA.map((a) => `<th>${esc(a)}</th>`).join("")}<th>과학 계</th></tr>`;
  const line = (label, arr, cls = "") => `<tr class="${cls}"><th class="rh">${label}</th>${arr.map((x) => `<td>${x}</td>`).join("")}</tr>`;
  const mKeys = mA.map((_, j) => "m" + j), sKeys = sA.map((_, j) => "s" + j);
  const allKeys = [...mKeys, "mt", ...sKeys, "st", "tot"];
  const maxes = [...k.max.m, k.max.mt, ...k.max.s, k.max.st, k.max.tot].map(fmax);
  const mine = allKeys.map((key) => f1(val(key)));
  const pcts = allKeys.map(pct);
  const cm = r.cm, cs = r.cs;
  const cutRows = k.cuts.map((x) => `<tr><th class="rh" rowspan="2">${esc(x.name)}</th><th class="rh">점수</th><td>${f1(x.math)}</td><td>${f1(x.sci)}</td><td>${f1(x.tot)}</td></tr>
     <tr><th class="rh">백분위</th><td>${fp(x.pm)}</td><td>${fp(x.ps)}</td><td>${fp(x.pt)}</td></tr>`).join("");
  const kpi = (label, v, unit, cls = "") => `<div class="kp ${cls}"><div class="k">${label}</div><div class="v">${v}${unit ? `<small>${unit}</small>` : ""}</div></div>`;
  return `<div class="rp">
   <div class="hd"><img src="${WZ_LOGO}" alt="와이즈만">
     <div class="tt"><div class="t1">${ex.year}학년도 영재학교 대비</div><div class="t2">${esc(c.title)} <b>${ex.round}차</b> 결과표</div></div></div>
   <div class="who">
     <div class="id"><div class="k">학생명</div><div class="v">${esc(r.name)}</div><div class="c">${esc(r.center)} 센터</div></div>
     ${kpi("환산 총점", f1(val("conv")), "/ " + fmax(k.max.ct), "hl")}
     ${kpi("환산 백분위", pct("conv"), "")}
     ${kpi("종합 점수", f1(val("tot")), "/ " + fmax(k.max.tot))}
   </div>
   <div class="sec">성취도 점수 <span>영역별 원점수</span></div>
   <table><thead>${head}</thead><tbody>${line("만점", maxes)}${AVS.map((a) => line(a.label, [...a.A.m, a.A.mt, ...a.A.s, a.A.st, a.A.tot].map(f1))).join("")}${line("개인 점수", mine, "me")}${line("백분위", pcts)}</tbody></table>
   <div class="note">▷ 수학 점수는 ${mA.join(", ")}, 과학 점수는 ${sA.join(", ")} 각 영역 점수를 합한 점수입니다. 종합 점수는 수학·과학 점수의 합이며, 1개 과목만 응시한 경우 응시 과목 점수만 나타납니다.</div>
   <div class="two">
     <div><div class="sec">환산 점수</div>
       <table><thead><tr><th>구분</th><th>수학 환산</th><th>과학 환산</th><th>환산 총점</th></tr></thead><tbody>
       ${line("만점", [fmax(k.max.cm), fmax(k.max.cs), fmax(k.max.ct)])}
       ${AVS.map((a) => line(a.label, [f1(a.A.cm), f1(a.A.cs), f1(a.A.ct)])).join("")}
       ${line("개인 점수", [f1(cm), f1(cs), f1(val("conv"))], "me")}
       ${line("백분위", [pct("mt"), pct("st"), pct("conv")])}</tbody></table>
       <div class="note">▷ 환산 점수는 수학과 과학의 비율을 조정한 점수입니다.</div></div>
     <div><div class="sec">학교별 합격 커트라인 <span>예상 · 환산 점수 기준</span></div>
       <table><thead><tr><th colspan="2">구분</th><th>수학 환산</th><th>과학 환산</th><th>환산 총점</th></tr></thead><tbody>${cutRows || `<tr><td colspan="5">-</td></tr>`}</tbody></table>
       <div class="note">▷ 최근 5개년 2단계 지필 통과 실적 기준의 '합격 안전선'입니다. 환산 총점과 수학 환산 점수를 함께 넘으면 안전권이며, 다소 못 미쳐도 합격 가능합니다. 서류·캠프·면접은 반영하지 않아 최종 합격을 보장하지 않습니다.</div></div>
   </div>
   <div class="sec">성취도 그래프 <span>환산 점수 기준</span></div>
   <div class="chartbox"><canvas width="688" height="228"></canvas></div>
   <div class="foot"><span><b>WEIZMANN</b>&nbsp; 와이즈만 영재교육 · ${esc(c.title)} ${ex.round}차</span><span>${esc(r.center)} · ${esc(r.name)} · 1/2</span></div>
  </div>${reportPage2(ex, k, i)}`;
}
function reportPage2(ex, k, i) {
  const AVS = avgList(ex, k, i), r = k.rows[i], c = ex.config, st = k.stu[i], PER = AVS.length >= 3 ? 19 : AVS.length === 2 ? 16 : 13; // 평균 줄이 많으면 한 줄에 문항을 더 넣어 표 수를 줄임
  const block = (key, label) => {
    const items = c[key].items, my = (key === "math" ? st.m : st.s) || [], avL = AVS.map((a) => ({ label: a.label, v: key === "math" ? a.itemAvg.m : a.itemAvg.s }));
    const took = my.some(isNum);
    if (!items.length) return `<div class="sec">${label} 문항별 점수</div><div class="note">문항 정보가 없습니다.</div>`;
    const nb = Math.ceil(items.length / PER), per = Math.ceil(items.length / nb);
    const tbls = [];
    for (let b = 0; b < nb; b++) {
      const ids = items.map((_, j) => j).slice(b * per, b * per + per);
      const pad = (row) => Array(per - ids.length).fill(row ? `<td class="pad"></td>` : `<th class="pad"></th>`).join("");
      tbls.push(`<table class="qt"><thead><tr><th class="rh" style="background:#1e293b;color:#fff">문항</th>${ids.map((j) => `<th>${esc(items[j].no)}</th>`).join("")}${pad(false)}</tr></thead><tbody>
        <tr><th class="rh">영역</th>${ids.map((j) => `<td class="ar">${esc(PER > 13 ? items[j].area.replace(/^(생명|지구)과학$/, "$1") : items[j].area)}</td>`).join("")}${pad(true)}</tr>
        <tr><th class="rh">만점</th>${ids.map((j) => `<td>${fmax(items[j].max)}</td>`).join("")}${pad(true)}</tr>
        ${avL.map((a) => `<tr><th class="rh">${a.label}</th>${ids.map((j) => `<td>${f1(a.v[j])}</td>`).join("")}${pad(true)}</tr>`).join("")}
        <tr class="me"><th class="rh">개인 점수</th>${ids.map((j) => { const x = my[j]; return `<td>${isNum(x) ? fmax(x) : took ? "-" : "미응시"}</td>`; }).join("")}${pad(true)}</tr></tbody></table>`);
    }
    const sum = key === "math" ? r.mt : r.st, mx = key === "math" ? k.max.mt : k.max.st, aa = AVS.map((a) => `${a.label} ${f1(key === "math" ? a.A.mt : a.A.st)}`).join(" · ");
    return `<div class="sec p2sec">${label} 문항별 점수 <span>${items.length}문항 · 개인 ${isNum(sum) ? fmax(sum) : "미응시"} / 만점 ${fmax(mx)} · ${aa}</span></div>${tbls.join("")}`;
  };
  return `<div class="rp">
   <div class="hd sm"><img src="${WZ_LOGO}" alt="와이즈만">
     <div class="tt"><div class="t1">${ex.year}학년도 영재학교 대비</div><div class="t2">${esc(c.title)} <b>${ex.round}차</b> 문항별 상세 점수</div></div></div>
   <div class="who2"><span><b>${esc(r.name)}</b>${esc(r.center)} 센터</span><span>응시 ${k.N}명 기준</span></div>
   ${block("math", "수학")}
   ${block("sci", "과학")}
   <div class="note">▷ ${AVS.map((a) => a.key === "all" ? `전체 평균은 이 시험 응시자 전체(${a.N}명)` : `${a.label}은 이 시험 ${a.key} 응시자(${a.N}명)`).join(", ")}의 문항별 평균입니다. '-'는 해당 문항 점수가 입력되지 않은 경우입니다.</div>
   <div class="foot"><span><b>WEIZMANN</b>&nbsp; 와이즈만 영재교육 · ${esc(c.title)} ${ex.round}차</span><span>${esc(r.center)} · ${esc(r.name)} · 2/2</span></div>
  </div>`;
}
function drawChart(el, k, i, ex) {
  Chart.defaults.font.family = '"WZP","Pretendard","Malgun Gothic",sans-serif';
  const r = k.rows[i], AVS = avgList(ex, k, i), AVC = ["#67e8f9", "#a5b4fc", "#fcd34d", "#f9a8d4", "#86efac"];
  const cv = el.querySelector("canvas");
  const box = cv.parentElement; // 남은 공간을 그래프가 채우도록 크기 맞춤
  if (box.clientHeight > 50) { cv.width = box.clientWidth - 16; cv.height = box.clientHeight - 12; }
  const z = (x) => (isNum(x) ? Math.round(x * 10) / 10 : 0);
  return new Chart(cv, {
    type: "bar",
    data: { labels: ["수학 환산", "과학 환산", "환산 총점"], datasets: [
      { label: "만점", data: [k.max.cm, k.max.cs, k.max.ct].map(z), backgroundColor: "#e2e8f0", borderRadius: 4, barPercentage: .78, categoryPercentage: .7 },
      ...AVS.map((a, n) => ({ label: a.label, data: [a.A.cm, a.A.cs, a.A.ct].map(z), backgroundColor: AVC[n % AVC.length], borderRadius: 4, barPercentage: .78, categoryPercentage: .7 })),
      { label: "개인 점수", data: [r.cm, r.cs, r.conv].map(z), backgroundColor: "#059669", borderRadius: 4, barPercentage: .78, categoryPercentage: .7 }] },
    options: { responsive: false, animation: false, devicePixelRatio: 2, layout: { padding: { top: 24 } },
      plugins: { legend: { position: "bottom", labels: { color: "#334155", font: { size: 11 }, boxWidth: 12, boxHeight: 12, padding: 14 } } },
      scales: { x: { ticks: { color: "#0f172a", font: { size: 12, weight: "bold" } }, grid: { display: false }, border: { color: "#e2e8f0" } },
        y: { beginAtZero: true, ticks: { color: "#94a3b8", font: { size: 10 } }, grid: { color: "#f1f5f9" }, border: { display: false } } } },
    plugins: [{ id: "vals", afterDatasetsDraw(ch) { const g = ch.ctx; g.save(); g.textAlign = "center";
      ch.data.datasets.forEach((d, di) => ch.getDatasetMeta(di).data.forEach((b, j) => { const me = di === ch.data.datasets.length - 1; g.font = (me ? "bold " : "") + "10.5px WZP, Pretendard, Malgun Gothic, sans-serif"; g.fillStyle = me ? "#047857" : "#64748b"; g.fillText(d.data[j].toFixed(1), b.x, b.y - 9); })); g.restore(); } }],
  });
}
const pdfName = (ex, r) => safeName(`${ex.config.title} [${ex.round}차] 결과표 [${r.center}] ${r.name}.pdf`);
function parseTool(wb, file) {
  const names = wb.SheetNames;
  const inName = names.find((n) => n.includes("성적입력"));
  if (!inName) throw new Error("'성적입력' 탭을 찾지 못했습니다.");
  const rpName = names.find((n) => n.includes("성적표 출력"));
  const aoa = (n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "" });
  const A = aoa(inName), RP = rpName ? aoa(rpName) : [];
  const flat = RP.slice(0, 3).flat().map(String).join(" ");
  const roundM = (inName + " " + file).match(/\[?(\d+)\s*차\]?/), yearM = (flat + " " + file).match(/(20\d\d)\s*학년도/);
  if (!roundM) throw new Error("차수를 알 수 없습니다(탭 이름에 [N차]가 없음).");
  if (!yearM) throw new Error("학년도를 알 수 없습니다(성적표 제목에 'OOOO학년도'가 없음).");
  const r2 = A[1] || [], r3 = A[2] || [], r4 = A[3] || [], r5 = A[4] || [];
  const cM = r2.findIndex((x) => String(x).trim() === "수학"), cS = r2.findIndex((x) => String(x).trim() === "과학");
  if (cM < 0 || cS < 0) throw new Error("성적입력 탭 2행에서 '수학'/'과학' 제목을 찾지 못했습니다.");
  let cEndM = r2.findIndex((x, i) => i > cM && String(x).trim() === "이름"); if (cEndM < 0) cEndM = cS;
  let cEndS = r2.findIndex((x, i) => i > cS && /영역별|자동/.test(String(x))); if (cEndS < 0) cEndS = r2.length;
  const cAuto = (A[0] || []).findIndex((x) => /자동 산출/.test(String(x))); if (cAuto > cS && cAuto < cEndS) cEndS = cAuto;
  const cols = (a, b) => { const out = []; for (let c = a; c < b; c++) if (String(r3[c] ?? "").trim() !== "") out.push(c); return out; };
  const mC = cols(cM, cEndM), sC = cols(cS, cEndS);
  const item = (c) => ({ no: fixNo(r3[c]), area: AREA_MAP[String(r4[c]).trim()[0]] || String(r4[c]).trim(), max: Number(r5[c]) || 0 });
  const num = (x) => { if (x === "" || x == null) return null; const n = typeof x === "number" ? x : Number(String(x).replace(/,/g, "")); return Number.isFinite(n) ? n : null; };
  const students = [];
  for (let r = 6; r < A.length; r++) {
    const row = A[r] || [], name = String(row[1] ?? "").trim();
    if (!name) continue;
    students.push({ name, center: String(row[2] ?? "").trim(), m: mC.map((c) => num(row[c])), s: sC.map((c) => num(row[c])) });
  }
  const cutoffs = [];
  RP.forEach((row) => { if (String(row[7] ?? "").trim() === "점수" && String(row[5] ?? "").trim()) cutoffs.push({ name: String(row[5]).trim(), math: num(row[8]), sci: num(row[9]) }); });
  const t2 = RP.slice(0, 3).map((r) => String(r[0] ?? "")).find((s) => /결과표/.test(s)) || "";
  const title = t2.replace(/\[\s*\d+\s*차\s*\]/, "").replace(/결과표/, "").trim() || "와이즈만 전국 모의고사";
  return { file, year: Number(yearM[1]), round: Number(roundM[1]),
    config: { title, date: "", math: { areas: ["기하", "조합", "대수"], items: mC.map(item) }, sci: { areas: ["물리", "화학", "생명과학", "지구과학"], items: sC.map(item) }, conv: { math: "1.2", sci: "2/3" }, cutoffs, memo: "" },
    students };
}
// ---- 감싸는 함수: 추이(viewTrend L1507·L1517~L1519 + 표 L1521~L1524, 그래프 값 L1535~L1537·L1541) ----
export function trendOrig(data, key) {
  const year = 0;
  const keyOf = (r) => r.name.trim() + "\u0001" + r.center.trim();
  const rows = data.map((d) => { const i = d.k.rows.findIndex((r) => keyOf(r) === key); return i < 0 ? null : { round: d.round, k: d.k, i }; }).filter(Boolean);
  const G = [["conv", "환산 점수", (k) => k.max.ct], ["tot", "총점", (k) => k.max.tot], ["mt", "수학", (k) => k.max.mt], ["st", "과학", (k) => k.max.st]];
  const cell = (r, g) => { const c = r.k.cols[g]; return c.v[r.i] == null ? `<td class="b0 muted">미응시</td><td class="muted">-</td><td class="muted">-</td>` : `<td class="b0 big">${f1(c.v[r.i])}</td><td>${c.rk[r.i]} <span class="muted">/ ${r.k.N}</span></td><td>${fp(c.pct[r.i])}</td>`; };
  const table = `<div class="tw" style="margin-bottom:16px"><table class="v"><thead>
      <tr><th rowspan="2">차수</th>${G.map(([, l]) => `<th colspan="3" class="b0">${l}</th>`).join("")}</tr>
      <tr class="subrow">${G.map(() => `<th class="b0">점수</th><th>석차</th><th>백분위</th>`).join("")}</tr></thead>
      <tbody>${rows.length ? rows.map((r) => `<tr><td><b>${r.round}차</b></td>${G.map(([g]) => cell(r, g)).join("")}</tr>`).join("") : `<tr><td colspan="13" class="muted">응시 기록이 없습니다.</td></tr>`}</tbody></table></div>`;
  const chart = (gg, tt) => {
    const cv = { dataset: { g: gg, t: tt } };
    const g = cv.dataset.g, t = cv.dataset.t, gi = G.find((x) => x[0] === g);
    const raw = rows.map((r) => { const c = r.k.cols[g]; return t === "점수" ? c.v[r.i] : t === "석차" ? c.rk[r.i] : (isNum(c.pct[r.i]) ? Math.round(c.pct[r.i] * 1000) / 10 : null); });
    const maxY = t === "점수" ? Math.max(...rows.map((r) => gi[2](r.k))) : t === "석차" ? Math.max(...rows.map((r) => r.k.N)) : 100;
    const fmt = (y) => (t === "점수" ? f1(y) : t === "석차" ? y + "등" : y.toFixed(1) + "%"); // L1541 의 fmt 식 그대로
    return { raw, maxY, fmt };
  };
  return { rows, table, chart, G };
}
// ---- 감싸는 함수: 성적표 평균 칩(viewReport L1698~L1701) ----
export function avgBarOrig(ex, k) {
  return `<div class="row noprint avgbar"><span class="sub">성적표 평균</span><label class="chip def ${S.avgMode === "default" ? "on" : ""}" title="학생마다 자기 학년 평균 + 윗학년 평균(학년이 없으면 전체 평균)"><input type="checkbox" data-avg="default" ${S.avgMode === "default" ? "checked" : ""}>기본값</label><span class="sep2"></span>${[["all", "전체 평균", k.N], ...GRADES.map((g) => [g, `${g} 평균`, ex.students.filter((s) => s.name && s.grade === g).length])].filter(([key, , n]) => key === "all" || n)
      .map(([key, label, n]) => { const off = key !== "all" && n < GRADE_MIN, on = !off && avgList(ex, k, S.stu).some((a) => a.key === key);
        return `<label class="chip ${on ? "on" : ""} ${off ? "off" : ""}" ${off ? `title="응시 ${GRADE_MIN}명 미만이라 평균에서 제외합니다"` : ""}><input type="checkbox" data-avg="${key}" ${on ? "checked" : ""} ${off ? "disabled" : ""}>${label} <small>${n}명</small></label>`; }).join("")}
      <span class="avgmsg">${esc((S.avgMode === "default" ? `기본값: 이 학생${k.rows[S.stu]?.grade ? `(${k.rows[S.stu].grade})` : "(학년 없음)"}은 ` : "직접 선택: ") + avgMsg(avgList(ex, k, S.stu)))}</span><span class="hint">※ 응시 ${GRADE_MIN}명 미만인 학년은 평균에서 제외합니다(${GRADE_MIN}명부터 가능).</span></div>`;
}
export { esc, AREA_MAP, safeName, fixNo, overScores, normCenter, avgMsg, reportHtml, reportPage2, drawChart, pdfName, parseTool, S, avgList, calc };
