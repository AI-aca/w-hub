// 원본 내신 사이트 '문항 분석' 계산·그리기 함수 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
// 출처: GitHub AI-aca/wnaesin main 2385805 index.html (git blob e6137e0e66ff0b0e63811edbc71c5c534baa8d0e, 실제 사이트와 같음 문서 59 4절)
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
// ---- 원본 줄 ----
const LVNAME = (l) => ({ 중:"중학교", 고:"고등학교" })[l] || `${l}학교`;
const KIND_LABEL = {form:"형태",source:"출처",qtype:"유형",unit:"단원",difficulty:"난이도",variant:"변형 유무"};
const FIELD = {
  no:{label:"번호",cls:"w-no"}, form:{label:"형태",code:"form",cls:"w-sm"}, source:{label:"출처",code:"source",cls:"w-sel"},
  qtype:{label:"유형",code:"qtype",cls:"w-sel"}, unit:{label:"단원",code:"unit",free:true,cls:"w-unit"},
  difficulty:{label:"난이도",code:"difficulty",cls:"w-sm"}, variant:{label:"변형 유무",code:"variant",cls:"w-sel"},
  content:{label:"문항 내용",cls:"w-content"}, note:{label:"비고",cls:"w-note"}
};
const QF = ["no","form","source","qtype","unit","difficulty","variant","content","note"];
const EXAMS4 = [[1,"중간"],[1,"기말"],[2,"중간"],[2,"기말"]];
function subjLayout(subject, region=S.region){ const x = S.subjects.find((s) => s.region === region && s.name === subject); return x ? x.layout : (subject === "영어" ? "english" : "basic"); }
function regionSubjects(region=S.region, activeOnly=false){ return S.subjects.filter((s) => s.region === region && (!activeOnly || s.active)).map((s) => s.name); }
function layout(subject, level){
  if (subjLayout(subject) === "english") return level === "고" ? ["no","form","source","qtype","variant","content","note"] : ["no","form","source","qtype","difficulty","content","note"];
  return ["no","form","qtype","unit","difficulty","content","note"];
}
function chartPlan(subject, level){
  if (subjLayout(subject) === "english") {
    const d = level === "고" ? "variant" : "difficulty";
    return [["form","doughnut"],["source","doughnut"],[d,"doughnut"],["qtype","doughnut"],["qtype","bar"],["source","bar"]];
  }
  return [["form","doughnut"],["unit","doughnut"],["difficulty","doughnut"],["qtype","doughnut"],["unit","bar"],["difficulty","bar"]];
}
const PALETTE = ["#8b7cff","#45d4c8","#e6c27a","#f472b6","#60a5fa","#a3e635","#fb923c","#c084fc","#2dd4bf","#f87171","#94a3b8","#facc15","#34d399","#818cf8","#fda4af"];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const codesOf = (kind, subject=S.subject, level=S.level, region=S.region) => S.codes.filter((c) => c.region === region && c.kind === kind && c.subject === subject && c.level === level).map((c) => c.name);
const schoolById = (id) => S.schools.find((s) => s.id === Number(id));
const regionSchools = (region=S.region) => S.schools.filter((s) => s.region === region);
const regionInfo = (r=S.region) => S.regions.find((x) => x.name === r) || { name:r, center_name:"" };
// 지역(내부 키)별 학원 이름. 화면의 'OO센터' 자리에는 학원 이름을 씀
const RNAME = { 청라:"청라와이즈만", 송도:"송도와이즈만", 한강:"김포한강 와이즈만", 배곧:"시흥배곧 와이즈만", 산본:"산본와이즈만", 세종:"연세국제영어" };
const RN = (r=S.region) => String(regionInfo(r).center_name || "").trim() || RNAME[r] || `${r}센터`;   // 관리 화면의 '학원(센터) 이름'이 우선
const centerName = (r=S.region) => RN(r);
const curOf = (year, grade) => (Number(year) - Number(grade) >= 2024 ? "22개정" : "15개정");
// 단원 선택: 선택한 학년(예: [중2]) + 그 학년도에 맞는 교육과정((15개정)/(22개정)) 단원만, 교과서 순서대로.
// 이미 저장된 다른 값은 그대로 보여 줌
function unitOptions(units, v){
  const tag = `[${S.level}${S.grade}]`, cur = `(${curOf(S.year, S.grade)})`;
  const list = units.filter((u) => u.startsWith(tag) && u.endsWith(cur));
  if (v && !list.includes(v)) list.push(v);
  return list.map((u) => `<option value="${esc(u)}" ${u === v ? "selected" : ""}>${esc(u)}</option>`).join("");
}
function sortUnits(list){
  const tag = `[${S.level}${S.grade}]`;
  return [...list].sort((a,b) => (b.startsWith(tag) - a.startsWith(tag)));
}
function addRows(n, mark=true){
  for (let k = 0; k < n; k++) {
    const prev = S.rows[S.rows.length - 1];
    const row = Object.fromEntries(QF.map((f) => [f, ""]));
    if (prev) {
      for (const f of ["form","source","qtype","unit","difficulty","variant"]) row[f] = prev[f] || "";
      const pn = parseInt(prev.no, 10); row.no = Number.isFinite(pn) ? String(pn + 1) : "";
    } else row.no = "1";
    S.rows.push(row);
  }
  if (mark) { S.dirty = true; renderTable(); }
}
function spellTargets(){
  const out = [];
  const cols = layout(S.subject, S.level);
  S.rows.forEach((r, i) => ["content","note"].forEach((f) => {
    if (!cols.includes(f)) return;
    const t = String(r[f] ?? "");
    if (t.trim()) out.push({ id:`r${i}.${f}`, text:t, label:`${r.no || i + 1}번 문항 · ${FIELD[f].label}`, get:() => String(S.rows[i][f] ?? ""), set:(v) => { S.rows[i][f] = v; } });
  }));
  for (const [el, label] of [["inComment","문항 분석 총평"],["inMemo","비고 (내부 메모)"]]) {
    const t = $(el).value; if (t.trim()) out.push({ id:el, text:t, label, honor:el === "inComment", get:() => $(el).value, set:(v) => { $(el).value = v; } });
  }
  return out.filter((x) => /[가-힣]/.test(x.text) && !spellOk.has(x.text));
}
function spCtx(text, wrong, right){
  const i = text.indexOf(wrong); if (i < 0) return esc(wrong);
  const a = text.slice(Math.max(0, i - 28), i), z = text.slice(i + wrong.length, i + wrong.length + 28);
  return `${i > 28 ? "…" : ""}${esc(a)}<del>${esc(wrong)}</del> → <ins>${esc(right)}</ins>${esc(z)}${i + wrong.length + 28 < text.length ? "…" : ""}`;
}
const upRequired = () => layout(S.subject, S.level).filter((f) => f !== "note" && !(f === "content" && subjLayout(S.subject) === "english"));   // 수학·과학: 번호·형태·유형·단원·난이도·문항 내용 / 영어: 번호·형태·출처·유형·난이도(고: 변형 유무) — 영어 문항 내용·비고는 선택
const LABEL_C = /^(문항\s*분석\s*)?(총평|코멘트)/, LABEL_A = /^(코멘트\s*)?(작성자|담당자)/;
function extractExam(sheets){
  const req = upRequired(), sc = schoolById(S.schoolId);
  const out = { qs:[], comment:"", author:"", used:[], errors:[] };
  const sameExam = (o) => {
    if (o.school !== undefined && o.school && sc && o.school !== sc.name) return false;
    if (o.grade !== undefined && o.grade && Number(o.grade) !== S.grade) return false;
    if (o.term !== undefined && o.term && normTerm(o.term) !== S.term) return false;
    if (o.semtext !== undefined && o.semtext) { const p = parseSem(o.semtext); if (p && (p.semester !== S.sem || p.year !== S.year)) return false; if (!p && !new RegExp(`${S.sem}\\s*학기`).test(o.semtext)) return false; }
    return true;
  };
  for (const { name, grid } of sheets) {
    let hi = -1, m = {};
    for (let i = 0; i < Math.min(grid.length, 15); i++) { const mm = headerMap(grid[i]); if (Object.keys(mm).filter((k) => QF.includes(k) || k === "comment").length >= 1 && (req.some((k) => k in mm) || "comment" in mm)) { hi = i; m = mm; break; } }
    const qCols = req.filter((k) => k in m);
    let qs = [], comment = "", author = "";
    // 표 아래 '총평'·'작성자' 행 (헤더가 없어도 찾음)
    const labelAt = (r) => { const c = r.findIndex((x) => String(x).trim()); return c < 0 ? null : { c, t:String(r[c]).trim() }; };
    const labelRows = new Set();
    grid.forEach((r, i) => {
      if (i === hi) return;
      const L = labelAt(r); if (!L) return;
      const rest = r.slice(L.c + 1).map((x) => String(x).trim()).filter(Boolean).join(" ");
      if (LABEL_C.test(L.t) && L.t.length <= 12) {
        labelRows.add(i); let txt = rest || L.t.replace(LABEL_C, "").replace(/^[\s:：]+/, "");
        if (!txt) { const lines = []; for (let j = i + 1; j < grid.length; j++) { const t = grid[j].map((x) => String(x).trim()).filter(Boolean).join(" "); if (!t) break; const L2 = labelAt(grid[j]); if (L2 && LABEL_A.test(L2.t)) break; lines.push(t); labelRows.add(j); } txt = lines.join("\n"); }
        if (txt && !comment) comment = txt;
      } else if (LABEL_A.test(L.t) && L.t.length <= 10) { labelRows.add(i); if (rest && !author) author = rest; }
    });
    if (hi >= 0) {
      const rows = grid.slice(hi + 1).map((r, k) => ({ i:hi + 1 + k, o:rowFromHeader(r, m) })).filter(({ i }) => !labelRows.has(i)).filter(({ o }) => sameExam(o));
      if (qCols.length) {
        const miss = req.filter((k) => !(k in m));
        if (miss.length) { out.errors.push(`'${name}' 시트에 ${miss.map((k) => FIELD[k].label).join(", ")} 열이 없습니다.`); continue; }
        qs = rows.map(({ o }) => o).filter((o) => QF.some((f) => o[f]));
      }
      if ("comment" in m && !comment) comment = (rows.find(({ o }) => o.comment) || {}).o?.comment || "";
      if ("author" in m && !author) author = (rows.find(({ o }) => o.author) || {}).o?.author || "";
    }
    if (qs.length || comment || author) {
      out.used.push(`${name}${qs.length ? ` (문항 ${qs.length})` : ""}${comment ? " (총평)" : ""}`);
      if (qs.length && !out.qs.length) out.qs = qs;
      if (comment && !out.comment) out.comment = comment;
      if (author && !out.author) out.author = author;
    }
  }
  return out;
}
function parseTSV(text){ return parseDelimited(text, "\t"); }
function parseDelimited(text, D){
  const out = []; let row = [], cell = "", q = false;
  text = String(text || "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i+1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === D) { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); out.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((c) => c.trim() !== ""));
}
const HEADERS = [
  [/^학교$/, "school"], [/^학기$/, "semtext"], [/^(중간\/기말|구분|시험)$/, "term"], [/^학년$/, "grade"],
  [/^(문항번호|번호)$/, "no"], [/^(문항형태|형태|문제 ?형태)$/, "form"], [/^출처$/, "source"], [/^유형$/, "qtype"],
  [/^단원$/, "unit"], [/^난이도$/, "difficulty"], [/^변형 ?유무$/, "variant"], [/^(문항 ?내용|세부 ?내용)$/, "content"],
  [/^비고/, "note"], [/(작성자|담당자)/, "author"], [/(총평|코멘트\(|시험 특징)/, "comment"]
];
function headerMap(row){
  const m = {};
  row.forEach((h, i) => { const t = String(h).trim(); for (const [re, k] of HEADERS) if (re.test(t) && !(k in m)) { m[k] = i; break; } });
  return m;
}
function rowFromHeader(r, m){ const o = {}; for (const k in m) o[k] = String(r[m[k]] ?? "").trim(); return o; }
function parseSem(t){
  const s = String(t || "");
  const y = s.match(/(\d{4}|\d{2})\s*(년|학년도)?/); const m = s.match(/([12])\s*학기/);
  if (!y || !m) return null;
  let year = Number(y[1]); if (year < 100) year += 2000;
  return { year, semester:Number(m[1]) };
}
const normTerm = (t) => /기말/.test(t) ? "기말" : /중간/.test(t) ? "중간" : null;
function normValue(subject, f, v){
  if (subjLayout(subject) === "basic" && f === "difficulty" && v === "특별") return "특상";
  return v;
}
function countBy(list, f){
  const m = new Map(); for (const q of list) { const k = q[f] || "(미입력)"; m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()];
}
function orderBy(entries, kind){
  const order = codesOf(kind);
  return entries.sort((a,b) => { const ia = order.indexOf(a[0]), ib = order.indexOf(b[0]);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || b[1] - a[1]; });
}
// ===== 리포트·통계 이미지 공용 =====
const cleanUnit = (u) => String(u || "").replace(/^\[[^\]]+\]\s*/, "").replace(/\s*\((15|22)개정\)$/, "");
// 난이도 단계(0=가장 어려움 … 4=가장 쉬움). 글자로 먼저 판단, 아니면 선택 목록 순서
function diffRank(v, order=[]){
  const k = { "특":0, "상":1, "중":3, "하":4, "유":1, "무":3 }[String(v || "").trim()[0]];
  if (k !== undefined) return k;
  const i = order.indexOf(v); return i < 0 ? 4 : Math.min(4, Math.round(i * 4 / Math.max(order.length - 1, 1)));
}
const rpPal = (k, i) => k === "그 외" && i === 5 ? "#9aa1b5" : PALETTE[i % PALETTE.length];
// 도넛(SVG): 항목이 6개를 넘으면 상위 5개 + 그 외
function rpDonut(label, entries, colorOf, nameOf=(k) => k){
  let list = entries.filter(([k, c]) => c > 0 && k !== "(미입력)");
  if (list.length > 6) { const rest = list.slice(5).reduce((t, e) => t + e[1], 0); list = [...list.slice(0, 5), ["그 외", rest]]; }
  const tot = list.reduce((t, e) => t + e[1], 0), C = 2 * Math.PI * 15.5;
  let off = 0;
  const segs = list.map(([k, c], i) => { const len = c / (tot || 1) * C; const seg = `<circle r="15.5" cx="21" cy="21" fill="none" style="stroke:${colorOf(k, i)}" stroke-width="6" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>`; off += len; return seg; }).join("");
  return `<h4 class="rp-sec">${esc(label)}</h4><div class="dn"><svg viewBox="0 0 42 42"><g transform="rotate(-90 21 21)"><circle r="15.5" cx="21" cy="21" fill="none" style="stroke:var(--ring)" stroke-width="6"/>${segs}</g><text x="21" y="21.2" text-anchor="middle" dominant-baseline="middle">${tot}</text></svg>
    <div class="lg">${list.map(([k, c], i) => `<span><i style="background:${colorOf(k, i)}"></i><em>${esc(nameOf(k))}</em><b>${c}</b><small>${Math.round(c * 100 / (tot || 1))}%</small></span>`).join("") || `<span style="color:var(--mute)">기록 없음</span>`}</div></div>`;
}
function renderReport(exam, qs){
  const sc = schoolById(S.schoolId);
  const paper = $("reportPaper");
  if (reportChart) { reportChart.destroy(); reportChart = null; }
  const eng = subjLayout(S.subject) === "english", dkey = eng && S.level === "고" ? "variant" : "difficulty";
  const curTxt = !eng ? `${curOf(S.year, S.grade) === "22개정" ? "2022" : "2015"} 개정 교육과정` : "";
  // 난이도 색: 선택 목록 순서(특상→하 등)대로 진하게→연하게
  const dOrder = codesOf(dkey);
  const dIdx = (v) => diffRank(v, dOrder);
  const dPill = (v) => v ? `<span class="pill d${dIdx(v)}">${esc(v)}</span>` : "";
  const dDot = (v) => v ? `<span class="dd"><i style="background:var(--s${dIdx(v)})"></i>${esc(v)}</span>` : "";
  const diffEntries = countBy(qs, dkey).sort((a, b) => dIdx(a[0]) - dIdx(b[0]));
  const n = qs.length;
  const pct = (k) => n ? Math.round(k * 100 / n) : 0;
  // 표
  // 열 너비: 실제 들어간 값의 글자 길이로 계산 (과목마다 첫 행 구성이 달라도 맞게)
  const txtW = (v, fs) => [...String(v || "")].reduce((a, c) => a + (/[\u3131-\uD79D]/.test(c) ? 1 : /[\s()·\/.,]/.test(c) ? 0.42 : 0.62), 0) * fs;
  const colW = (f, label, fs, extra, min, max) => Math.round(Math.min(max, Math.max(min, txtW(label, fs * 0.9) + extra, ...qs.map((q) => q[f] ? txtW(q[f], fs) + extra : 0))));
  const dP = (q) => dPill(q[dkey]);
  const fP = (q) => q.form ? `<span class="pill f">${esc(q.form)}</span>` : "";
  let rows;
  if (!eng) {
    rows = `<colgroup><col style="width:30px"><col style="width:${colW(dkey, "난이도", 9, 30, 40, 110)}px"><col style="width:${colW("form", "형태", 9, 30, 40, 100)}px"><col style="width:${colW("qtype", "유형", 9, 30, 44, 120)}px"><col><col style="width:150px"></colgroup>
      <thead><tr><th class="no">No.</th><th>난이도</th><th>형태</th><th>유형</th><th>세부 내용</th><th>단원</th></tr></thead><tbody>` +
      qs.map((q) => `<tr><td class="no">${esc(q.no)}</td><td class="nw">${dP(q)}</td><td class="nw">${fP(q)}</td><td class="nw">${q.qtype ? `<span class="pill g">${esc(q.qtype)}</span>` : ""}</td><td>${esc(q.content)}</td><td class="u">${esc(cleanUnit(q.unit))}</td></tr>`).join("");
  } else {
    rows = `<colgroup><col style="width:30px"><col style="width:${colW(dkey, FIELD[dkey].label, 9, 30, 40, 130)}px"><col style="width:${colW("form", "형태", 9, 30, 40, 100)}px"><col style="width:${colW("source", "출처", 9.5, 14, 36, 130)}px"><col style="width:${colW("qtype", "유형", 9.5, 14, 36, 140)}px"><col></colgroup>
      <thead><tr><th class="no">No.</th><th>${FIELD[dkey].label}</th><th>형태</th><th>출처</th><th>유형</th><th>세부 내용</th></tr></thead><tbody>` +
      qs.map((q) => `<tr><td class="no">${esc(q.no)}</td><td class="nw">${dP(q)}</td><td class="nw">${fP(q)}</td><td class="nw u">${esc(q.source)}</td><td class="nw">${esc(q.qtype)}</td><td>${esc(q.content)}</td></tr>`).join("");
  }
  rows += "</tbody>";
  // 오른쪽: 막대 + 난이도 분포
  const bars = (label, entries) => {
    const max = Math.max(1, ...entries.map((e) => e[1]));
    return `<div><h4 class="rp-sec">${label}</h4><div class="bars">${entries.map(([k, c]) => `<div><span>${esc(eng ? k : cleanUnit(k))}</span><b>${c}</b><i><em style="width:${Math.round(c * 100 / max)}%"></em></i></div>`).join("") || "-"}</div></div>`;
  };
  const byN = (f) => countBy(qs, f).sort((a, b) => b[1] - a[1]);
  const panels = [rpDonut(`${FIELD[dkey].label} 분포`, diffEntries, (k) => `var(--s${dIdx(k)})`),
    eng ? rpDonut("유형", byN("qtype"), rpPal) : rpDonut("단원 구성", byN("unit"), rpPal, cleanUnit),
    eng ? rpDonut("출처", byN("source"), rpPal) : rpDonut("유형", byN("qtype"), rpPal)];
  // 요약 수치
  const forms = countBy(qs, "form").filter(([k]) => k !== "(미입력)");
  const formTxt = forms.map(([k, c]) => `${k} ${c}`).join(" · ") || "-";
  const isVar = dkey === "variant";
  const hard = isVar ? qs.filter((q) => String(q.variant || "").startsWith("유")).length : dOrder.length ? qs.filter((q) => q[dkey] && dIdx(q[dkey]) <= 1).length : 0;
  const unitsN = new Set(qs.map((q) => q.unit).filter(Boolean)).size;
  const kpis = `<div class="rp-kpis">
    <div class="rp-kpi dark"><b>${n}<em>문항</em></b><span>총 문항 수</span></div>
    <div class="rp-kpi"><b style="font-size:13px;line-height:1.5">${esc(formTxt)}</b><span>문항 형태</span></div>
    <div class="rp-kpi"><b>${pct(hard)}<em>%</em></b><span>${isVar ? "변형 문항 비율" : "상위 난이도 비율"} (${hard}문항)</span></div>
    <div class="rp-kpi"><b>${eng ? new Set(qs.map((q) => q.qtype).filter(Boolean)).size : unitsN}<em>개</em></b><span>${eng ? "출제 유형 수" : "출제 단원 수"}</span></div></div>`;
  const today = new Date().toLocaleDateString("ko-KR");
  const comment = String(exam?.comment || "").trim();
  // 화면용 (사이트 디자인)
  const kv = (cls, big, unit, label) => `<div class="rs-kpi ${cls}"><b>${big}${unit ? `<em>${unit}</em>` : ""}</b><span>${label}</span></div>`;
  let srows;
  if (!eng) {
    srows = `<colgroup><col style="width:52px"><col style="width:${colW(dkey, "난이도", 12.5, 46, 64, 190)}px"><col style="width:${colW("form", "형태", 12.5, 46, 64, 160)}px"><col style="width:${colW("qtype", "유형", 12.5, 46, 70, 190)}px"><col style="width:200px"><col></colgroup><thead><tr><th class="no">번호</th><th>난이도</th><th>형태</th><th>유형</th><th>단원</th><th>세부 내용</th></tr></thead><tbody>` +
      qs.map((q) => `<tr><td class="no">${esc(q.no)}</td><td class="nw">${dP(q)}</td><td class="nw">${fP(q)}</td><td class="nw">${q.qtype ? `<span class="pill g">${esc(q.qtype)}</span>` : ""}</td><td class="u">${esc(cleanUnit(q.unit))}</td><td class="c">${q.content ? esc(q.content) : `<span class="empty-c">-</span>`}</td></tr>`).join("") + "</tbody>";
  } else {
    srows = `<colgroup><col style="width:52px"><col style="width:${colW(dkey, FIELD[dkey].label, 12.5, 46, 64, 200)}px"><col style="width:${colW("form", "형태", 12.5, 46, 64, 160)}px"><col style="width:${colW("source", "출처", 13.5, 26, 56, 180)}px"><col style="width:${colW("qtype", "유형", 13.5, 26, 60, 200)}px"><col></colgroup><thead><tr><th class="no">번호</th><th>${FIELD[dkey].label}</th><th>형태</th><th>출처</th><th>유형</th><th>세부 내용</th></tr></thead><tbody>` +
      qs.map((q) => `<tr><td class="no">${esc(q.no)}</td><td class="nw">${dP(q)}</td><td class="nw">${fP(q)}</td><td class="nw s">${esc(q.source)}</td><td class="nw">${esc(q.qtype)}</td><td class="c">${q.content ? esc(q.content) : `<span class="empty-c">-</span>`}</td></tr>`).join("") + "</tbody>";
  }
  paper.innerHTML = `<div class="rs">
    <div class="rs-head">
      <h2>${esc(sc?.name || "")} ${S.grade}학년 ${S.sem}학기 ${esc(S.term)}고사<small>${S.year}학년도</small></h2>
      <div class="rs-meta"><span class="tag on">${esc(S.subject)}</span>${curTxt ? `<span class="tag">${esc(curTxt)}</span>` : ""}<span class="muted" style="font-size:12.5px">${esc(centerName())}</span></div>
    </div>
    ${n ? `<div class="rs-grid">
      <aside class="rs-left">
        <div class="rs-card rs-sum">
          <div class="big"><b>${n}</b><span>문항</span></div>
          <dl><div><dt>${isVar ? "변형 문항 비율" : "상위 난이도 비율"}</dt><dd>${pct(hard)}% <small>(${hard}문항)</small></dd></div>
            <div><dt>${eng ? "출제 유형 수" : "출제 단원 수"}</dt><dd>${eng ? new Set(qs.map((q) => q.qtype).filter(Boolean)).size : unitsN}개</dd></div>
            <div><dt>문항 형태</dt><dd>${esc(formTxt)}</dd></div></dl>
        </div>
        <div class="rs-card rs-charts">${panels.map((x) => `<div class="rs-ch">${x}</div>`).join("")}</div>
        ${comment ? `<div class="rs-card rs-comment"><h3>총평</h3><p>${esc(comment)}</p>${exam?.author ? `<div class="by">작성 ${esc(exam.author)}</div>` : ""}</div>` : ""}
      </aside>
      <section class="rs-right">
        <div class="rs-card"><h3>문항별 분석 <small>${n}문항</small></h3><div class="rs-qwrap"><table class="rs-q">${srows}</table></div></div>
      </section>
    </div>` : `<div class="rs-card" style="text-align:center;padding:40px;color:var(--muted)">이 시험은 아직 입력된 문항이 없습니다.</div>`}
  </div>`;
  // 저장 이미지용 (흰/검은 배경 카드형 리포트)
  S.rpExport = `
    <div class="rp-head">
      <div><div class="rp-title">${esc(sc?.name || "")} ${S.grade}학년 ${S.sem}학기 ${esc(S.term)}고사 분석 <small>(${S.year}학년도)</small></div>
        <div class="rp-tags"><span class="on">${esc(S.subject)}</span>${curTxt ? `<span>${esc(curTxt)}</span>` : ""}</div></div>
      <div class="rp-brand"><b>${esc(centerName())}</b><i>Exam Analysis Report</i></div>
    </div>
    ${n ? kpis + `<div class="rp-panels">${panels.map((x) => `<div class="rp-panel">${x}</div>`).join("")}</div><div class="rp-body"><h4 class="rp-sec">문항별 분석</h4><table class="rp-q">${rows}</table></div>`
        : `<p class="rp-empty">이 시험은 아직 입력된 문항이 없습니다.</p>`}
    ${String(exam?.comment || "").trim() ? `<div class="rp-comment"><h4 class="rp-sec">총평</h4><p>${esc(String(exam.comment).trim())}</p>${exam?.author ? `<div class="by">작성 <b>${esc(exam.author)}</b></div>` : ""}</div>` : ""}
    <div class="rp-foot"><span>${esc(centerName())}</span><span>학교 내신분석 기록관리</span></div>`;
}
function fillStatSchools(sel){
  const lv = $("stLevel").value;
  $("stSchool").innerHTML = `<option value="">${esc(RN())} 전체</option>` + regionSchools().filter((s) => s.level === lv && (s.active || s.id === sel)).map((s) => `<option value="${s.id}" ${s.id === sel ? "selected" : ""}>${esc(s.name)}</option>`).join("");
}
let statSeq = 0;
async function loadStats(){
  const my = ++statSeq;
  const level = $("stLevel").value;
  const args = { year:S.statYear, subject:S.subject, region:S.region, level, school_id:$("stSchool").value || null, grade:$("stGrade").value || null, semester:$("stSem").value || null, term:$("stTerm").value || null };
  $("stKpis").innerHTML = `<div class="kpi"><span>불러오는 중…</span></div>`;
  let r; try { r = await api("stats", args); } catch(e) { toast(e.message, true); return; }
  if (my !== statSeq) return;
  S.lastStats = { r, args };
  $("stKpis").innerHTML = `<div class="kpi"><b>${r.exams}</b><span>시험 수</span></div><div class="kpi"><b>${r.total}</b><span>총 문항 수</span></div><div class="kpi"><b class="gradtext">${esc(S.subject)}</b><span>${esc(RN())} · ${S.statYear}학년도 · ${LVNAME(level)}</span></div>`;
  S.charts.forEach((c) => c.destroy()); S.charts = [];
  const plan = chartPlan(S.subject, level);
  $("stCharts").innerHTML = plan.map(([f, t], i) => `<div class="chart-card" style="animation:rise .5s var(--ease) ${i * 60}ms both"><h3>${KIND_LABEL[f]}${t === "bar" ? "별 문항수" : " 비율"}</h3><div class="cv">${r.total ? `<canvas id="sc${i}"></canvas>` : `<div class="empty">기록이 없습니다</div>`}</div></div>`).join("");
  if (!r.total || !window.Chart) return;
  plan.forEach(([f, t], i) => {
    let data = (r.by[f] || []).map((x) => [x.name, x.n]);
    if (f === "difficulty" || f === "variant") data = orderBy(data, f);
    if (t === "doughnut" && data.length > 10) { const rest = data.slice(9).reduce((a, x) => a + x[1], 0); data = [...data.slice(0, 9), ["기타(나머지)", rest]]; }
    if (t === "bar") data = data.slice(0, 15);
    S.charts.push(makeChart($("sc" + i), t, data, r.total));
  });
}
function statsImageHtml(){
  const { r, args } = S.lastStats;
  const eng = subjLayout(S.subject) === "english", dkey = eng && args.level === "고" ? "variant" : "difficulty";
  const by = (f) => (r.by[f] || []).map((x) => [x.name, x.n]).filter(([k]) => k !== "(미입력)");
  const sc = args.school_id ? schoolById(Number(args.school_id)) : null;
  const who = sc ? sc.name : `${RN()} 전체 ${LVNAME(args.level)}`;
  const scope = [args.grade ? `${args.grade}학년` : "전 학년", args.semester ? `${args.semester}학기` : "", args.term ? `${args.term}고사` : ""].filter(Boolean).join(" ");
  const dOrder = codesOf(dkey, S.subject, args.level);
  const dEntries = by(dkey).sort((a, b) => diffRank(a[0], dOrder) - diffRank(b[0], dOrder));
  const hardN = dEntries.filter(([k]) => diffRank(k, dOrder) <= 1).reduce((t, e) => t + e[1], 0);
  const pct = r.total ? Math.round(hardN * 100 / r.total) : 0;
  const panels = [
    rpDonut("문항 형태", by("form").sort((a, b) => b[1] - a[1]), rpPal),
    eng ? rpDonut("출처", by("source").sort((a, b) => b[1] - a[1]), rpPal) : rpDonut("단원 구성", by("unit").sort((a, b) => b[1] - a[1]), rpPal, cleanUnit),
    rpDonut(`${FIELD[dkey].label} 분포`, dEntries, (k) => `var(--s${diffRank(k, dOrder)})`),
    rpDonut("유형", by("qtype").sort((a, b) => b[1] - a[1]), rpPal)];
  return `
    <div class="rp-head">
      <div><div class="rp-title">${esc(who)} ${esc(scope)} ${esc(S.subject)} 출제 통계 <small>(${args.year}학년도)</small></div>
        <div class="rp-tags"><span class="on">${esc(S.subject)}</span><span>시험 ${r.exams}회분 분석</span></div></div>
      <div class="rp-brand"><b>${esc(centerName())}</b><i>Exam Statistics Report</i></div>
    </div>
    <div class="rp-kpis">
      <div class="rp-kpi dark"><b>${r.exams}<em>회</em></b><span>분석한 시험 수</span></div>
      <div class="rp-kpi"><b>${r.total}<em>문항</em></b><span>총 문항 수</span></div>
      <div class="rp-kpi"><b>${pct}<em>%</em></b><span>${dkey === "variant" ? "변형 문항 비율" : "상위 난이도 비율"} (${hardN}문항)</span></div>
      <div class="rp-kpi"><b>${eng ? by("qtype").length : by("unit").length}<em>개</em></b><span>${eng ? "출제 유형 수" : "출제 단원 수"}</span></div>
    </div>
    <div class="rp-panels two">${panels.map((x) => `<div class="rp-panel">${x}</div>`).join("")}</div>
    <div class="rp-foot"><span>${esc(centerName())}</span><span>학교 내신분석 기록관리</span></div>`;
}
function classify(grid){
  if (!grid.length) return null;
  const m = headerMap(grid[0]);
  const base = "school" in m && "semtext" in m && "term" in m && "grade" in m;
  if (base && "comment" in m) return "comment";
  if (base && "no" in m) return "question";
  return null;
}
let imFiles = imFilesBox.v;
export const setImFiles = (v) => { imFiles = v; };
function buildImport(){
  const sources = imFiles.filter((f) => f.kind).map((f) => ({ ...f }));
  if (!sources.length) throw new Error("가져올 CSV 파일을 먼저 고르세요.");
  const groups = new Map(); const skipped = []; const newSchools = new Set(); const known = new Set(regionSchools().map((s) => s.name));
  let qn = 0, cn = 0;
  sources.sort((a, b) => (a.kind === "comment") - (b.kind === "comment"));
  for (const src of sources) {
    const m = headerMap(src.grid[0]);
    src.grid.slice(1).forEach((r, i) => {
      const o = rowFromHeader(r, m);
      const sem = parseSem(o.semtext), term = normTerm(o.term), grade = Number(o.grade);
      if (!o.school || !sem || !term || ![1,2,3].includes(grade)) { if (Object.values(o).some(Boolean)) skipped.push(`${src.name} ${i + 2}행`); return; }
      if (!known.has(o.school)) newSchools.add(o.school);
      const k = [src.subject, o.school, sem.year, sem.semester, term, grade].join("|");
      if (!groups.has(k)) groups.set(k, { subject:src.subject, school:o.school, year:sem.year, semester:sem.semester, term, grade });
      const g = groups.get(k);
      if (src.kind === "question") { (g.questions ||= []).push(Object.fromEntries(QF.map((f) => [f, normValue(src.subject, f, o[f] || "")]))); qn++; }
      else { g.comment = o.comment || ""; if ("author" in m) g.author = o.author || ""; cn++; }
    });
  }
  return { groups:[...groups.values()], qn, cn, skipped, newSchools:[...newSchools] };
}
export { LVNAME, RN, centerName, subjLayout, KIND_LABEL, FIELD, QF, layout, chartPlan, PALETTE, esc, curOf, unitOptions, sortUnits, addRows, spellTargets, spCtx, upRequired, extractExam,
  parseDelimited, headerMap, rowFromHeader, parseSem, normTerm, normValue, countBy, orderBy, cleanUnit, diffRank, rpPal, rpDonut, renderReport, loadStats, statsImageHtml, classify, buildImport };
