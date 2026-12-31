// 모의고사 › 종합성적(원본 L1252~L1310)·순위별 정리(원본 L1313~L1359). 숫자는 모두 계산 파일(서버와 같은 파일, 원본과 차이 0).
// 결과를 보여 주는 표라 목록 표(table.t, 화면_기준 4-3). 센터·학년·과거 자료 보기는 조건 줄(cond.ts)에서 고르고 보이는 줄만 거른다:
// 석차·백분위는 늘 시험 전체(전 센터, 보존용 기록 포함) 기준이고, 센터를 고르면 그 센터 학생만 보이며 번호는 그 안에서 다시 매긴다(C-22).
// 종합성적의 반(지금 수강 중인 반)도 보이는 줄만 거른다(class_pick.ts).
// 백분위 = 석차 ÷ 응시자 수(작을수록 상위, Q-11 그대로 — 화면에 '상위 몇 %' 설명).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { stuHref } from "../../shared/core/sturoute";
import { calc, f1, fmax, fp, gradeRank, isNum, scoredN } from "../../shared/core/mock_calc";
import { type Cell, downloadXlsx, numFmt } from "../../shared/core/xlsx";
/** 엑셀 백분위 칸: 숫자 칸(엑셀에서 3.0% 로 보임 — 화면 fp 와 같은 자리). 값이 없으면 화면과 같은 글자 */
const pctCell = (v: number | null | undefined, dash: string): Cell => (v == null || !Number.isFinite(v) ? dash : numFmt(v, "0.0%"));
import type { App } from "../../shell/app";
import { type Sort, sortBy, sortTh } from "../../shared/ui/sort_rows";
import { calcOf, GRADES, isPast, labelOf, M, maxText, nameIn, type Sheet, shown, type Taker, toCalc } from "./state";
import { stuSees } from "../../shell/studentreg";
import { stuName } from "../../shared/ui/stuname";
import { openDialog } from "../../shared/ui/ui";
import { classReady, classWait, classText, inClass } from "./class_pick";
import { convNa } from "./conv_bad";
import { otherExam } from "./cond";
import { putXls } from "./xls_btn";

const R = { foldM: false, foldS: false, by: "conv", sort: null as Sort | null };
/** 종합성적의 정렬(순위별 정리와 따로) */
const T = { sort: null as Sort | null };
/** 학년 칸의 차례: 초6 → 중3, 미입력은 빈 값 */
export const gradeAt = (g: string): number | null => { const n = GRADES.indexOf(g); return n < 0 ? null : n; };
type Part = "v" | "rk" | "pct";
/** 점수 칸 셋의 머리(점수 · 석차 · 상위 %). 정렬 열쇠 = "과목.칸" */
const head3 = (app: App, st: { sort: Sort | null }, key: string) => ([["v", "점수"], ["rk", "석차"], ["pct", "상위 %"]] as [Part, string][]).map(([f, l]) => sortTh(app, st, `${key}.${f}`, l, { num: true, big: f === "v" }));
/** 정렬에서 부르는 칸 이름: 영역은 과목 + 영역 이름, 합계 넷은 그대로 */
const sortKey = (key: string, name: string): string => (/^[ms]\d+$/.test(key) ? `${key[0]}:${name}` : key);
const PCT_NOTE = "상위 %(백분위)는 석차 ÷ 응시자 수입니다(예: 3.0% = 상위 3%, 작을수록 잘한 것).";
const gradeTag = () => (M.grade ? "_" + (M.grade === "none" ? "학년미입력" : M.grade) : "");
/** 학생 이름: 명부 학생이면 학생 요약 옆 창를 여는 링크(보존용 기록·센터 밖 학생은 글자만) */
export const nameLink = (app: App, t: Taker): TemplateResult | string => stuName(nameIn(t), t.student_id && stuSees(app, t.center_id) ? stuHref(app.ws, "mock", t.student_id) : "", { sheet: t.student_id ?? undefined });
/** 응시자가 없는 시험(종합성적 · 순위별 정리 · 성적표): 까닭 + 응시자가 있는 시험으로 가는 단추 */
export const noTakers = (app: App, s: Sheet, tab: string): TemplateResult => html`<div class="content"><div class="card"><div class="empty">${s.exam.round}차 시험에 입력된 학생이 없습니다. [성적 입력]에서 + 학생 넣기로 응시자를 넣고 점수를 입력하세요.${otherExam(app, s.exam.id, tab)}</div></div></div>`;

export function totalMain(app: App, s: Sheet): TemplateResult {
  const k = calcOf(s);
  if (!k.N) return noTakers(app, s, "total");
  // 처음 차례 = 성적 입력의 학생 차례. 고른 칸이 이 시험에 없으면(시험마다 영역이 다름) 처음 차례
  const first = s.takers.map((_, i) => i).filter((i) => shown(s.takers[i]) && inClass(s.takers[i]));
  const keys: [string, string, number][] = [...k.mA.map((a, i) => ["m" + i, a, k.max.m[i]] as [string, string, number]), ["mt", "수학 합계", k.max.mt],
    ...k.sA.map((a, i) => ["s" + i, a, k.max.s[i]] as [string, string, number]), ["st", "과학 합계", k.max.st], ["tot", "총점", k.max.tot], ["conv", "환산 총점", k.max.ct]];
  // 정렬은 영역 이름으로 기억한다(칸 차례로 기억하면 다른 시험에서 다른 영역으로 정렬됨)
  const at = (T.sort?.key ?? "").lastIndexOf("."), sk = at < 0 ? T.sort?.key ?? "" : T.sort!.key.slice(0, at), sf = at < 0 ? undefined : T.sort!.key.slice(at + 1) as Part;
  const col = sf ? keys.find(([key, name]) => sortKey(key, name) === sk)?.[0] : undefined;
  const by: ((i: number) => string | number | null | undefined) | null = sf ? (col ? (i) => k.cols[col][sf][i] : null)
    : sk === "name" ? (i) => labelOf(s.takers[i]) : sk === "center" ? (i) => s.takers[i].center : sk === "school" ? (i) => s.takers[i].school : sk === "grade" ? (i) => gradeAt(s.takers[i].grade || "") : sk === "cls" ? (i) => classText(s.takers[i]) : null;
  const shownIdx = by ? sortBy(first, by, T.sort!.asc) : first;
  // 구간별 평균은 창으로 연다: 표 위에 카드로 두면 표 상자에 남는 높이가 모자라 본문째 굴러가고, 표 머리 세 줄이 지나가 버린다(총괄 12-25)
  const bands = () => openDialog("상위 % 구간별 환산 총점 평균", () => html`<div class="db"><div class="tbox">
      <table class="t mk-band"><thead><tr><th>구분</th>${k.bands.map((b) => html`<th>${Math.round(b.lo * 100)}~${Math.round(b.hi * 100)}%</th>`)}</tr></thead>
      <tbody><tr><td class="l">수학 환산</td>${k.bands.map((b) => html`<td class="num">${f1(b.m)}</td>`)}</tr><tr><td>과학 환산</td>${k.bands.map((b) => html`<td class="num">${f1(b.s)}</td>`)}</tr></tbody></table></div></div>`, { leave: null });
  // 반을 고르면 평균 · 응시 수는 그 반의 것(같은 계산 파일에 그 반 학생만 넣어 셈). 석차 · 백분위는 시험 전체(k)
  const byCls = !!M.cls && classReady(), ak = byCls ? calc({ ...toCalc(s), students: toCalc(s).students.filter((_, i) => inClass(s.takers[i])) }) : k;
  const avgOf = (key: string) => (key === "mt" ? ak.A.mt : key === "st" ? ak.A.st : key === "tot" ? ak.A.tot : key === "conv" ? ak.A.ct : ak.cols[key].avg);
  const vis = keys.filter(([key]) => (key[0] === "m" && key !== "mt" ? !R.foldM : key[0] === "s" && key !== "st" ? !R.foldS : true));
  /** 머리 아래 만점 · 평균 줄(성적 입력 표와 같은 이름 · 색 · 자리). 숫자는 점수 칸 아래에만 */
  const sumRow = (cls: string, name: string, of: string, v: (x: (typeof vis)[number]) => string) => html`<tr class=${cls}><th class="mk-rl">${name}</th><th class="stk"></th><th></th><th></th><th></th><th>${of}</th>${vis.map((x) => html`<th class="num">${v(x)}</th><th></th><th></th>`)}</tr>`;
  const sumCls = (key: string) => (["mt", "st", "tot", "conv"].includes(key) ? "sum" : "");
  const xls = () => {
    const rows: Cell[][] = [["번호", "이름", "센터", "학교", "학년", "반(지금)", ...keys.flatMap(([, l]) => [l, l + " 석차", l + " 상위 %"])]];
    shownIdx.forEach((i, n) => { const t = s.takers[i]; rows.push([n + 1, nameIn(t), t.center, t.school || "", t.grade || "", classText(t), ...keys.flatMap(([key]) => { const c = k.cols[key], na = key === "conv" ? convNa(s.exam, "미응시") : "미응시"; return [isNum(c.v[i]) ? numFmt(c.v[i], "0.0") : "-", c.rk[i] ?? na, pctCell(c.pct[i], na)]; })]); });
    downloadXlsx(`${s.exam.school_year}학년도 ${s.exam.round}차 종합성적${M.center ? "_" + M.center : ""}${gradeTag()}${M.cls ? "_" + M.cls : ""}.xlsx`, [{ name: "종합성적", rows, head: 1 }]);
  };
  putXls(xls, classWait() ? "반을 받은 뒤에 내보낼 수 있습니다." : "");
  return html`<div class="content">
    <div class="pickbar">${byCls ? html`<span class="note" data-testid="cls-avg">${M.cls} 응시 <b>${scoredN(ak)}명</b> · 환산 총점 평균 <b>${f1(ak.A.ct)}</b> (만점 ${fmax(k.max.ct)})</span>` : nothing}
      ${by ? html`<button class="btn sm" @click=${() => { T.sort = null; app.redraw(); }}>처음 차례로</button>` : nothing}<div class="sp"></div>
      <button class="btn sm" @click=${bands}>구간별 환산 평균</button>
      <button class="btn sm" @click=${() => { const f = !(R.foldM || R.foldS); R.foldM = R.foldS = f; app.redraw(); }}>${R.foldM || R.foldS ? "전체 펼치기" : "전체 접기"}</button></div>
    <div class="gridwrap tbox tbox-wide"><table class="t mkr res" aria-label="종합성적">
      <thead>
        <tr><th rowspan="3">번호</th>${sortTh(app, T, "name", "이름", { cls: "stk", span: 3 })}${sortTh(app, T, "center", "센터", { span: 3 })}${sortTh(app, T, "school", "학교", { span: 3 })}${sortTh(app, T, "grade", "학년", { span: 3 })}${sortTh(app, T, "cls", "반(지금)", { span: 3 })}
          <th class="grp click" colspan=${(R.foldM ? 1 : k.mA.length + 1) * 3} @click=${() => { R.foldM = !R.foldM; app.redraw(); }}>수학 ${R.foldM ? "▸" : "▾"}</th>
          <th class="grp click" colspan=${(R.foldS ? 1 : k.sA.length + 1) * 3} @click=${() => { R.foldS = !R.foldS; app.redraw(); }}>과학 ${R.foldS ? "▸" : "▾"}</th>
          <th class="grp" colspan="6">합계</th></tr>
        <tr class="r2">${vis.map(([key, l]) => html`<th colspan="3" class="grp ${sumCls(key)}">${l}</th>`)}</tr>
        <tr class="r3">${vis.map(([key, name]) => head3(app, T, sortKey(key, name)))}</tr>
        ${sumRow("mx", "만점", "", ([, , mx]) => maxText(mx))}${sumRow("av", "평균", byCls ? M.cls : "", ([key]) => f1(avgOf(key)))}
      </thead>
      <tbody>${shownIdx.length ? shownIdx.map((i, n) => { const t = s.takers[i]; return html`<tr class=${isPast(t) ? "past" : ""}>
        <td class="num">${n + 1}</td><td class="nw stk">${nameLink(app, t)}</td><td class="nw">${t.center || "-"}</td><td class="nw">${t.school || "-"}</td><td class="nw">${t.grade || "-"}</td><td class="nw">${classText(t)}</td>
        ${vis.map(([key]) => { const c = k.cols[key], na = key === "conv" ? convNa(s.exam, "미응시") : "미응시"; return html`<td class="num ${sumCls(key)}">${f1(c.v[i])}</td><td class="num note">${c.rk[i] ?? na}</td><td class="num note">${fp(c.pct[i], na)}</td>`; })}</tr>`; })
        : html`<tr><td colspan=${6 + vis.length * 3} class="empty">고른 센터·학년·반에 해당하는 학생이 없습니다. 제목 옆에서 [전체 센터]를, 조건 줄에서 [전체 학년]·[전체 반]을 고르세요.</td></tr>`}
      </tbody></table></div>
    <p class="note" style="margin:var(--sp-2) 0 0">석차·상위 %는 전체 센터 기준입니다. ${byCls ? `평균은 ${M.cls} 학생의 평균입니다. ` : ""}반은 지금 수강 중인 실전특강 반 기준입니다(시험 날의 반이 아님). 머리글의 [수학]·[과학]을 누르면 영역별 점수를 접거나 펼칩니다. ${PCT_NOTE}</p></div>`;
}

const BY: Record<string, string> = { mt: "수학", st: "과학", tot: "총점", conv: "환산 총점" };
export function rankMain(app: App, s: Sheet): TemplateResult {
  const k = calcOf(s);
  if (!k.N) return noTakers(app, s, "rank");
  const col = k.cols[R.by], gRk = gradeRank(k, col);
  const gN = (g: string) => k.rows.filter((r, i) => r.grade === g && col.rk[i] != null).length;
  const first = k.rows.map((_, i) => i).filter((i) => col.rk[i] != null && shown(s.takers[i]))
    .sort((a, b) => col.rk[a]! - col.rk[b]! || labelOf(s.takers[a]).localeCompare(labelOf(s.takers[b]), "ko"));
  const sr = R.sort, [sk, sf] = (sr?.key ?? "").split(".") as [string, Part], idx = sr ? sortBy(first, (i) => k.cols[sk][sf][i], sr.asc) : first;
  const c3 = (key: string, i: number) => { const c = k.cols[key], na = key === "conv" ? convNa(s.exam, "미응시") : "미응시"; return html`<td class="num">${f1(c.v[i])}</td><td class="num note">${c.rk[i] ?? na}</td><td class="num note">${fp(c.pct[i], na)}</td>`; };
  const xls = () => downloadXlsx(`${s.exam.school_year}학년도 ${s.exam.round}차 ${BY[R.by]} 석차${M.center ? "_" + M.center : ""}${gradeTag()}.xlsx`, [{ name: "석차", rows: [
    ["석차", "학년 석차", "이름", "센터", "학교", "학년", "수학", "수학 석차", "수학 상위 %", "과학", "과학 석차", "과학 상위 %", "총점", "총점 석차", "총점 상위 %", "환산", "환산 석차", "환산 상위 %"],
    ...idx.map((i) => [col.rk[i] ?? "", gRk[i] ?? "-", nameIn(s.takers[i]), s.takers[i].center, s.takers[i].school || "", k.rows[i].grade || "-",
      ...["mt", "st", "tot", "conv"].flatMap((key) => { const c = k.cols[key], na = key === "conv" ? convNa(s.exam, "-") : "-"; return [isNum(c.v[i]) ? numFmt(c.v[i], "0.0") : "-", c.rk[i] ?? na, pctCell(c.pct[i], na)]; })])], head: 1 }]);
  putXls(xls);
  return html`<div class="content">
    <div class="pickbar"><span class="note">석차 매길 점수</span>
      <select class="sel" style="width:auto" aria-label="석차 매길 점수" @change=${(e: Event) => { R.by = (e.target as HTMLSelectElement).value; R.sort = null; app.redraw(); }}>${Object.entries(BY).map(([key, l]) => html`<option value=${key} .selected=${live(key === R.by)}>${l}</option>`)}</select>
      ${sr ? html`<button class="btn sm" @click=${() => { R.sort = null; app.redraw(); }}>석차순으로</button>` : nothing}</div>
    <div class="gridwrap tbox tbox-wide"><table class="t mkr res rk" aria-label="순위별 정리">
      <thead><tr><th rowspan="2" class="num">석차</th><th rowspan="2" class="num">학년 석차</th><th rowspan="2" class="stk">이름</th><th rowspan="2">센터</th><th rowspan="2">학교</th><th rowspan="2">학년</th>
        <th class="grp" colspan="3">수학</th><th class="grp" colspan="3">과학</th><th class="grp" colspan="3">총점</th><th class="grp" colspan="3">환산 총점</th></tr>
        <tr class="r2">${["mt", "st", "tot", "conv"].map((key) => head3(app, R, key))}</tr></thead>
      <tbody>${idx.length ? idx.map((i) => html`<tr class=${isPast(s.takers[i]) ? "past" : ""}>
        <td class="num"><b>${col.rk[i]}</b></td><td class="num" title=${k.rows[i].grade ? `${k.rows[i].grade} ${gN(k.rows[i].grade)}명 중` : "학년 미입력"}>${gRk[i] ?? "-"}</td>
        <td class="nw stk">${nameLink(app, s.takers[i])}</td><td class="nw">${s.takers[i].center || "-"}</td><td class="nw">${s.takers[i].school || "-"}</td><td class="nw">${k.rows[i].grade || "-"}</td>
        ${c3("mt", i)}${c3("st", i)}${c3("tot", i)}${c3("conv", i)}</tr>`)
        : html`<tr><td colspan="18" class="empty">고른 센터·학년에 해당하는 학생이 없습니다. 제목 옆에서 [전체 센터]를, 조건 줄에서 [전체 학년]을 고르세요.</td></tr>`}</tbody></table></div>
    <p class="note" style="margin:var(--sp-2) 0 0">미응시 학생은 빠집니다. 석차는 전체 기준, 학년 석차는 같은 학년(전체 센터) 안에서 고른 점수로 매긴 석차입니다. ${PCT_NOTE}</p></div>`;
}
