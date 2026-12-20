// 일일보고 › 월별 보고: 그 날이 든 달. 원본 월 총계 탭을 손으로 복사해 붙이지 않고 그 달 줄로 바로 보인다(대조표 2-3).
// 카드: 학생수(전월 말일 · 당월 변화 · 당월 — 일별과 같은 세 덩어리) · 숫자 카드 4개 · 월별 수강료 가감액 · 날짜별 · 이 달 모든 줄(구분 거르기).
// 주 단추 '엑셀로 내보내기'(export.ts). 관리자는 '이 달 마감' / '마감 풀기'. 숫자는 모두 서버가 셈.
import { html, nothing, type TemplateResult } from "lit-html";
import { href, withQ } from "../../shared/core/route";
import { type Col, table } from "../../shared/ui/table";
import { mdw, nw, openHelp } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { head, withHead } from "../../shell/layout";
import { block, countCard, openDailyPaper, reopenedMonthsNote, reopenedNote, saveImage } from "./cards";
import { exportMonth, monthTitle } from "./export";
import { openLog } from "./log";
import { laterMsg } from "./period";
import { type DayRow, GROUP_TABS, loadRange, monthOf, type MonthResp, R } from "./range";
import { closeMonth, onceBusy, openMonth } from "./save";
import { COURSE_KO, D, type EntryOut, TYPE_KO } from "./state";

const n = (v: number) => v.toLocaleString();
const tot = (c: { total: number } | null) => (c ? n(c.total) : "-");

function kpis(m: MonthResp): TemplateResult {
  const r = m.report;
  const k = (label: string, v: number, unit: string) => html`<div class="kpi"><div class="k">${label}</div><div class="v num">${n(v)}<small>${unit}</small></div></div>`;
  return html`<div class="kpis" data-testid="daily-kpis">${k("진단 수", r.diag, "건")}${k("진단비", r.diagFee, "원")}${k("가등록 수", r.pre, "명")}${k("비용 지출", r.expense, "원")}</div>`;
}
function feeCard(m: MonthResp): TemplateResult {
  const r = m.report;
  return html`<div class="card"><div class="ch"><h3>월별 수강료 가감액</h3><span class="note">원 · 신규 및 재등록 줄의 수강료 합 − 퇴원 및 휴원 줄의 수강료 합</span></div>
    <div class="cb"><div class="daily-rep">${block("월별 수강료 가감액", [["신규 및 재등록", r.feeIn], ["퇴원 및 휴원", r.feeOut], ["계", r.feeNet]], "월별 수강료 가감액")}</div></div></div>`;
}
/** 카드 '날짜별': 줄 = 그 달 넣은 줄이 있는 날(기준값을 맞춘 날 포함), 날짜를 누르면 그 날 일별 보고 */
function daysCard(app: App, m: MonthResp): TemplateResult {
  const r = m.report;
  const link = (d: DayRow) => html`<a href=${withQ(href(app.ws, "daily", "day"), { d: d.day })} title="이 날 일별 보고">${nw(mdw(d.day))}</a>`;
  const body = m.days.length ? html`${m.days.map((d) => html`<tr><td>${link(d)}${d.baseline ? html` <span class="chip info" title="이 날 끝 학생수를 기준값으로 맞췄습니다">맞춤</span>` : nothing}</td>
      <td>${tot(d.prev)}</td><td>${n(d.inc.total)}</td><td>${n(d.dec.total)}</td><td>${tot(d.cur)}</td><td>${n(d.diag)}</td><td>${n(d.pre)}</td><td>${n(d.expense)}</td></tr>`)}
    <tr class="sum"><td>계</td><td>${tot(r.prev)}</td><td>${n(r.inc.total)}</td><td>${n(r.dec.total)}</td><td>${tot(r.cur)}</td><td>${n(r.diag)}</td><td>${n(r.pre)}</td><td>${n(r.expense)}</td></tr>`
    : html`<tr><td colspan="8" class="empty">${m.can.edit ? "이 달 넣은 줄이 없습니다. 일별 보고에서 줄을 넣으면 여기에 날마다 보입니다." : "이 달 기록이 없습니다."}</td></tr>`; // 넣는 길은 넣을 수 있는 분에게만(항목 117 흠 6)
  return html`<div class="card"><div class="ch"><h3>날짜별</h3><span class="note">학생수는 계(정규·특강·별도 합)<span class="noprint"> · 날짜를 누르면 그 날 일별 보고로 갑니다</span></span></div>
    <div class="cb"><div class="tbox"><table class="t rep" aria-label="날짜별">
      <thead><tr><th>날짜</th><th>전일</th><th>신규 및 재등록</th><th>퇴원 및 휴원</th><th>당일</th><th>진단</th><th>가등록</th><th>비용 지출</th></tr></thead>
      <tbody>${body}</tbody></table></div></div></div>`;
}
/** 카드 '이 달 모든 줄'(보기만): 구분 거르기 갈래 + 공용 목록 표. 날짜 칸 링크 = 그 날 일별 보고(고치는 곳). 줄 누르기는 없앰(항목 117 짜임 글 24) */
function rowsCard(app: App, m: MonthResp): TemplateResult {
  const kinds: Record<string, string[]> = { in: ["new", "re", "in"], out: ["quit", "pause", "out"], diag: ["diag"], pre: ["pre"] };
  const g = R.group;
  const rows = g === "all" ? m.rows : m.rows.filter((e) => kinds[g].includes(e.type));
  const cols: Col<EntryOut>[] = [
    { key: "day", label: "날짜", value: (e) => e.day, cell: (e) => html`<a class="lnk" href=${withQ(href(app.ws, "daily", "day"), { d: e.day })} title="이 날 일별 보고">${nw(mdw(e.day))}</a>` },
    { key: "type", label: "구분", value: (e) => TYPE_KO[e.type] },
    { key: "course", label: "유형", value: (e) => (e.course ? COURSE_KO[e.course] : "") },
    { key: "student_name", label: "학생", left: true, value: (e) => e.student_name },
    { key: "school_name", label: "학교", left: true, value: (e) => e.school_name },
    { key: "grade", label: "학년", value: (e) => e.grade, cell: (e) => (e.grade ? `${e.grade}학년` : "") },
    { key: "class_name", label: "학급", value: (e) => e.class_name },
    { key: "amount", label: "금액", value: (e) => e.amount, cell: (e) => (e.amount == null ? "" : n(e.amount)), num: true },
    { key: "memo", label: "기록", value: (e) => e.memo, wrap: true },
  ];
  const tabs = html`<div class="seg daily-seg" role="tablist" aria-label="구분 거르기">${GROUP_TABS.map(([k, l]) => html`<button role="tab" aria-selected=${g === k ? "true" : "false"} class=${g === k ? "on" : ""}
    @click=${() => { R.group = k; app.redraw(); }}>${l} ${n(m.group_counts[k] ?? 0)}</button>`)}</div>`;
  return html`<div class="card" data-testid="daily-month-rows"><div class="ch"><h3>이 달 모든 줄</h3><span class="note">${m.can.edit ? "보기만 · 날짜를 누르면 그 날 일별 보고에서 고칩니다" : "보기만 · 날짜를 누르면 그 날 일별 보고를 봅니다"}</span></div>
    <div class="cb">${tabs}${table(rows, cols, R.sort, { redraw: app.redraw, empty: "이 구분에 넣은 줄이 없습니다." })}</div></div>`;
}

function monthHelp(): void {
  openHelp("월별 보고 사용법", () => html`<div class="db" style="max-width:720px;line-height:1.7">
    <p style="margin:0 0 8px"><b>그 날이 든 한 달.</b> 위 날짜 칸의 ◀ ▶ 로 한 달씩 넘기고, ‘오늘’로 이번 달을 봅니다.</p>
    <ul style="margin:0 0 8px;padding-left:20px">
      <li>‘학생수’는 일별 보고와 같은 세 덩어리입니다: 전월 말일 · 당월 변화 · 당월(말일 끝).</li>
      <li>진단 수 · 진단비 · 가등록 수 · 비용 지출, 월별 수강료 가감액(신규 및 재등록 − 퇴원 및 휴원), 날짜별 숫자를 봅니다.</li>
      <li>‘이 달 모든 줄’은 그 달에 넣은 줄 전부입니다. 위 갈래로 구분을 거르고, 줄을 누르면 그 날 일별 보고로 가서 고칩니다.</li>
      <li>‘엑셀로 내보내기’는 총계 · 날짜별 · 모든 줄 · 비용 지출을 한 파일로 받습니다.</li>
      <li>관리자는 달이 끝나면 ‘이 달 마감’을 누릅니다. 마감한 달은 고칠 수 없고, 고쳐야 하면 ‘마감 풀기’를 누릅니다.</li>
    </ul></div>`);
}

/** 월별 보고 본문(머리 포함). cond = 조건 줄(날짜) */
export function monthMain(app: App, cond: TemplateResult): TemplateResult {
  const m = monthOf(app.ws, D.day);
  const reload = () => void loadRange(app, "month", D.day);
  const hd = head({
    title: "월별 보고", cond,
    chips: m?.closed ? html`<span class="chip warn" data-testid="daily-closed">마감된 달</span>` : undefined,
    primary: html`<button class="btn pri" ?disabled=${!m} @click=${() => m && exportMonth(m)}>엑셀로 내보내기</button>`,
    actions: html`<button class="btn" ?disabled=${!m} @click=${() => m && void saveImage("daily-month", `월별 보고_${D.day.slice(0, 7)}`, `월별 보고 · ${monthTitle(m.month)}`)}>이미지로 저장</button>
      <button class="btn" ?disabled=${!m} title="보고를 종이 모양으로 보고 인쇄(인쇄 창에서 PDF로 저장도 됨)" @click=${() => m && openDailyPaper(app, { title: "월별 보고", info: monthTitle(m.month), id: "daily-month", base: `월별 보고_${D.day.slice(0, 7)}` })}>보기·인쇄</button>
      ${m?.can.admin ? (m.closed ? html`<button class="btn" ?disabled=${onceBusy()} @click=${() => void openMonth(app, reload)}>마감 풀기</button>`
        : html`<button class="btn" ?disabled=${onceBusy()} @click=${() => void closeMonth(app, reload)}>이 달 마감</button>`) : nothing}
      <button class="btn" @click=${monthHelp}>사용법 안내</button><button class="btn" @click=${() => openLog({ month: D.day.slice(0, 7) })}>바뀐 내역</button>`,
  });
  // 못 받았으면 그 자리에 까닭과 [다시 시도] — 앞 자료가 있으면 앞 자료 위에(화면_기준 4-10)
  if (R.err && !m) return withHead(hd, html`<div class="content">${failHere(R.err, reload)}</div>`);
  if (!m) return withHead(hd, html`<div class="loading">불러오는 중…</div>`);
  return withHead(hd, html`<div class="content daily">${R.err ? failHere(R.err, reload, true) : nothing}
    ${m.closed ? html`<div class="daily-lock" role="note">${monthTitle(m.month)}은 마감된 달입니다. 이 달 줄은 고칠 수 없습니다${m.can.admin ? "(고치려면 머리의 ‘마감 풀기’)" : "(고쳐야 하면 원장님께 마감 풀기를 요청하세요)"}.</div>`
      : m.later_closed?.length ? html`<div class="daily-lock" role="note" data-testid="daily-later-closed">${laterMsg(m.later_closed, m.can.admin)}</div>` : nothing}
    ${m.reopened ? reopenedNote(m.can.admin, () => void closeMonth(app, reload)) : nothing}
    ${reopenedMonthsNote(app, m.reopened_months, [m.month])}
    <div id="daily-month">
      ${countCard({ report: m.report, needs_start: m.needs_start, start: m.start, labels: ["전월 말일 학생수", "당월 변화", "당월 학생수"], what: "이 달은", range: monthTitle(m.month) }, "daily-month-count")}
      ${kpis(m)}${feeCard(m)}${daysCard(app, m)}</div>
    ${rowsCard(app, m)}
  </div>`);
}
