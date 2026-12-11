// 모의고사 › 종합성적(원본 L1252~L1310)·순위별 정리(원본 L1313~L1359). 숫자는 모두 계산 파일(서버와 같은 파일, 원본과 차이 0).
// 석차·백분위는 늘 시험 전체(전 센터, 보존용 기록 포함) 기준. 센터를 고르면 그 센터 학생만 보이고 번호는 그 안에서 다시 매긴다(C-22).
// 백분위 = 석차 ÷ 응시자 수(작을수록 상위, Q-11 그대로 — 화면에 '상위 몇 %' 설명).
import { html, nothing, type TemplateResult } from "lit-html";
import { f1, fmax, fp, GRADES, gradeRank } from "../../shared/core/mock_calc";
import { downloadXlsx } from "../../shared/core/xlsx";
import type { App } from "../../shell/app";
import { calcOf, labelOf, M, type Sheet, visible } from "./state";

const R = { foldM: false, foldS: false, by: "conv", grade: "", sort: null as null | { key: string; f: "v" | "rk" | "pct"; asc: boolean } };
const PCT_NOTE = "백분위는 석차 ÷ 응시자 수입니다(작을수록 상위, 예: 3.0% = 상위 3%).";

function centerPick(app: App, s: Sheet): TemplateResult {
  const names = [...new Set(s.takers.filter(visible).map((t) => t.center).filter(Boolean))];
  if (M.center && !names.includes(M.center)) M.center = "";
  return html`<select class="sel" style="width:auto" aria-label="센터" @change=${(e: Event) => { M.center = (e.target as HTMLSelectElement).value; app.redraw(); }}>
    <option value="">전체 센터</option>${names.map((n) => html`<option ?selected=${n === M.center}>${n}</option>`)}</select>`;
}
const pastToggle = (app: App, s: Sheet) => s.takers.some((t) => t.keep || t.center_kind === "past")
  ? html`<label class="note" style="display:flex;gap:4px;align-items:center"><input type="checkbox" .checked=${M.showPast} @change=${(e: Event) => { M.showPast = (e.target as HTMLInputElement).checked; app.redraw(); }}> 과거 자료용 센터 보기</label>` : nothing;

export function totalMain(app: App, s: Sheet): TemplateResult {
  const k = calcOf(s);
  const shownIdx = s.takers.map((_, i) => i).filter((i) => visible(s.takers[i]) && (!M.center || s.takers[i].center === M.center));
  if (!k.N) return html`<div class="content"><div class="card"><div class="empty">입력된 학생이 없습니다.</div></div></div>`;
  const keys: [string, string, number][] = [...k.mA.map((a, i) => ["m" + i, a, k.max.m[i]] as [string, string, number]), ["mt", "수학 합계", k.max.mt],
    ...k.sA.map((a, i) => ["s" + i, a, k.max.s[i]] as [string, string, number]), ["st", "과학 합계", k.max.st], ["tot", "총점", k.max.tot], ["conv", "환산 점수", k.max.ct]];
  const avgOf = (key: string) => (key === "mt" ? k.A.mt : key === "st" ? k.A.st : key === "tot" ? k.A.tot : key === "conv" ? k.A.ct : k.cols[key].avg);
  const shown = keys.filter(([key]) => (key[0] === "m" && key !== "mt" ? !R.foldM : key[0] === "s" && key !== "st" ? !R.foldS : true));
  const sumCls = (key: string) => (["mt", "st", "tot", "conv"].includes(key) ? "sum" : "");
  const xls = () => {
    const rows: (string | number)[][] = [["No", "이름", "센터", "학년", ...keys.flatMap(([, l]) => [l, l + " 석차", l + " 백분위"])]];
    shownIdx.forEach((i, n) => { const t = s.takers[i]; rows.push([n + 1, labelOf(t), t.center, t.grade || "", ...keys.flatMap(([key]) => { const c = k.cols[key]; return [c.v[i] == null ? "-" : +f1(c.v[i]), c.rk[i] ?? "미응시", fp(c.pct[i], "미응시")]; })]); });
    downloadXlsx(`${s.exam.school_year}학년도 ${s.exam.round}차 종합성적${M.center ? "_" + M.center : ""}.xlsx`, [{ name: "종합성적", rows }]);
  };
  return html`<div class="content">
    <div class="pickbar">${centerPick(app, s)}${pastToggle(app, s)}<span class="note">석차·백분위는 전체(전 센터) 기준입니다. ${PCT_NOTE}</span><div class="sp"></div><button class="btn sm" @click=${xls}>엑셀로 내보내기</button></div>
    <div class="card" style="margin-bottom:14px"><div class="ch"><h3>백분위 구간별 환산 점수 평균</h3></div><div class="cb tbox">
      <table class="t mk-band"><thead><tr><th>구분</th>${k.bands.map((b) => html`<th>${Math.round(b.lo * 100)}~${Math.round(b.hi * 100)}%</th>`)}</tr></thead>
      <tbody><tr><td>수학 환산</td>${k.bands.map((b) => html`<td class="num">${f1(b.m)}</td>`)}</tr><tr><td>과학 환산</td>${k.bands.map((b) => html`<td class="num">${f1(b.s)}</td>`)}</tr></tbody></table></div></div>
    <div class="pickbar"><span class="note">머리글의 [수학]·[과학]을 누르면 영역별 점수를 접거나 펼칩니다.</span><div class="sp"></div>
      <button class="btn sm" @click=${() => { const f = !(R.foldM || R.foldS); R.foldM = R.foldS = f; app.redraw(); }}>${R.foldM || R.foldS ? "전체 펼치기" : "전체 접기"}</button></div>
    <div class="gridwrap tbox"><table class="g mk res">
      <thead>
        <tr><th class="fx" rowspan="3" style="left:0;width:40px;min-width:40px;box-sizing:border-box">번호</th><th class="fx" rowspan="3" style="left:40px">이름</th><th rowspan="3">센터</th><th rowspan="3">학년</th>
          <th class="click" colspan=${(R.foldM ? 1 : k.mA.length + 1) * 3} @click=${() => { R.foldM = !R.foldM; app.redraw(); }}>수학 ${R.foldM ? "▸" : "▾"}</th>
          <th class="click" colspan=${(R.foldS ? 1 : k.sA.length + 1) * 3} @click=${() => { R.foldS = !R.foldS; app.redraw(); }}>과학 ${R.foldS ? "▸" : "▾"}</th>
          <th colspan="6">합계</th></tr>
        <tr>${shown.map(([key, l, mx]) => html`<th colspan="3" class=${sumCls(key)}>${l} <span class="note">(만점 ${fmax(mx)} · 평균 ${f1(avgOf(key))})</span></th>`)}</tr>
        <tr>${shown.map(() => html`<th>점수</th><th>석차</th><th>백분위</th>`)}</tr>
      </thead>
      <tbody>${shownIdx.map((i, n) => { const t = s.takers[i]; return html`<tr class=${t.keep || t.center_kind === "past" ? "past" : ""}>
        <td class="fx c" style="left:0">${n + 1}</td><td class="fx" style="left:40px">${labelOf(t)}</td><td>${t.center || "-"}</td><td class="c">${t.grade || "-"}</td>
        ${shown.map(([key]) => { const c = k.cols[key]; return html`<td class="num ${sumCls(key)}">${f1(c.v[i])}</td><td class="num note">${c.rk[i] ?? "미응시"}</td><td class="num note">${fp(c.pct[i], "미응시")}</td>`; })}</tr>`; })}
      </tbody></table></div></div>`;
}

const BY: Record<string, string> = { mt: "수학 석차", st: "과학 석차", tot: "총점(종합) 석차", conv: "환산 석차" };
export function rankMain(app: App, s: Sheet): TemplateResult {
  const k = calcOf(s);
  if (!k.N) return html`<div class="content"><div class="card"><div class="empty">입력된 학생이 없습니다.</div></div></div>`;
  const col = k.cols[R.by], gRk = gradeRank(k, col);
  const gN = (g: string) => k.rows.filter((r, i) => r.grade === g && col.rk[i] != null).length;
  const grs = GRADES.filter((g) => k.rows.some((r) => r.grade === g));
  if (R.grade && R.grade !== "none" && !grs.includes(R.grade)) R.grade = "";
  const idx = k.rows.map((_, i) => i).filter((i) => col.rk[i] != null && visible(s.takers[i]) && (!M.center || s.takers[i].center === M.center)
    && (!R.grade || (R.grade === "none" ? !k.rows[i].grade : k.rows[i].grade === R.grade)))
    .sort((a, b) => col.rk[a]! - col.rk[b]! || labelOf(s.takers[a]).localeCompare(labelOf(s.takers[b]), "ko"));
  const sr = R.sort;
  if (sr) {
    const base = new Map(idx.map((i, n) => [i, n]));
    idx.sort((a, b) => { const x = k.cols[sr.key][sr.f][a], y = k.cols[sr.key][sr.f][b];
      if (x == null && y == null) return base.get(a)! - base.get(b)!; if (x == null) return 1; if (y == null) return -1;
      return (sr.asc ? x - y : y - x) || base.get(a)! - base.get(b)!; });
  }
  const sh = (key: string, f: "v" | "rk" | "pct", label: string) => html`<th class="click" @click=${() => { R.sort = sr && sr.key === key && sr.f === f ? { ...sr, asc: !sr.asc } : { key, f, asc: f !== "v" }; app.redraw(); }}>${label}${sr && sr.key === key && sr.f === f ? (sr.asc ? " ▲" : " ▼") : ""}</th>`;
  const c3 = (key: string, i: number) => html`<td class="num">${f1(k.cols[key].v[i])}</td><td class="num note">${k.cols[key].rk[i] ?? "-"}</td><td class="num note">${fp(k.cols[key].pct[i])}</td>`;
  const xls = () => downloadXlsx(`${s.exam.school_year}학년도 ${s.exam.round}차 ${BY[R.by]}${M.center ? "_" + M.center : ""}${R.grade ? "_" + (R.grade === "none" ? "학년미입력" : R.grade) : ""}.xlsx`, [{ name: "순위", rows: [
    ["기준 순위", "학년 석차", "이름", "센터", "학년", "수학", "수학 순위", "수학 백분위", "과학", "과학 순위", "과학 백분위", "총점", "총점 순위", "총점 백분위", "환산", "환산 순위", "환산 백분위"],
    ...idx.map((i) => [col.rk[i] ?? "", gRk[i] ?? "-", labelOf(s.takers[i]), s.takers[i].center, k.rows[i].grade || "-",
      ...["mt", "st", "tot", "conv"].flatMap((key) => [k.cols[key].v[i] == null ? "-" : +f1(k.cols[key].v[i]), k.cols[key].rk[i] ?? "-", fp(k.cols[key].pct[i])])])] }]);
  return html`<div class="content">
    <div class="pickbar"><span class="note">기준</span>
      <select class="sel" style="width:auto" aria-label="기준" @change=${(e: Event) => { R.by = (e.target as HTMLSelectElement).value; R.sort = null; app.redraw(); }}>${Object.entries(BY).map(([key, l]) => html`<option value=${key} ?selected=${key === R.by}>${l}</option>`)}</select>
      ${centerPick(app, s)}
      <select class="sel" style="width:auto" aria-label="학년" @change=${(e: Event) => { R.grade = (e.target as HTMLSelectElement).value; app.redraw(); }}>
        <option value="">전체 학년</option>${grs.map((g) => html`<option ?selected=${g === R.grade}>${g}</option>`)}<option value="none" ?selected=${R.grade === "none"}>학년 미입력</option></select>
      ${pastToggle(app, s)}
      ${sr ? html`<button class="btn sm" @click=${() => { R.sort = null; app.redraw(); }}>기준 순위로</button>` : nothing}
      <div class="sp"></div><button class="btn sm" @click=${xls}>엑셀로 내보내기</button></div>
    <p class="note" style="margin:0 0 8px">미응시 학생은 빠집니다. 순위는 전체 기준, 학년 석차는 같은 학년(전 센터) 안에서 기준 항목으로 매긴 순위입니다. ${PCT_NOTE}</p>
    <div class="gridwrap tbox"><table class="g mk res">
      <thead><tr><th rowspan="2">기준 순위</th><th rowspan="2">학년 석차</th><th rowspan="2">이름</th><th rowspan="2">센터</th><th rowspan="2">학년</th>
        <th colspan="3">수학</th><th colspan="3">과학</th><th colspan="3">총점</th><th colspan="3">환산 점수</th></tr>
        <tr>${["mt", "st", "tot", "conv"].map((key) => html`${sh(key, "v", "점수")}${sh(key, "rk", "순위")}${sh(key, "pct", "백분위")}`)}</tr></thead>
      <tbody>${idx.length ? idx.map((i) => html`<tr class=${s.takers[i].keep || s.takers[i].center_kind === "past" ? "past" : ""}>
        <td class="c"><b>${col.rk[i]}</b></td><td class="c" title=${k.rows[i].grade ? `${k.rows[i].grade} ${gN(k.rows[i].grade)}명 중` : "학년 미입력"}>${gRk[i] ?? "-"}</td>
        <td>${labelOf(s.takers[i])}</td><td>${s.takers[i].center || "-"}</td><td class="c">${k.rows[i].grade || "-"}</td>
        ${c3("mt", i)}${c3("st", i)}${c3("tot", i)}${c3("conv", i)}</tr>`) : html`<tr><td colspan="17" class="empty">해당하는 학생이 없습니다.</td></tr>`}</tbody></table></div></div>`;
}
