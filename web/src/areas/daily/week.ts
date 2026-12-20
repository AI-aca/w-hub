// 일일보고 › 주별 보고: 그 날이 든 주(월~일).
// 카드 '학생수'(일별과 같은 세 덩어리: 주 시작 전 학생수 · 이번 주 변화 · 주 끝 학생수) + 카드 '요일별'(원본 주간 변화 탭과 같은 모양).
// 요일 열은 월~토, 일요일은 기록이 있을 때만 더한다(대조표 2-4). 요일 머리를 누르면 그 날 일별 보고. 숫자는 모두 서버가 셈.
import { html, nothing, type TemplateResult } from "lit-html";
import { href, withQ } from "../../shared/core/route";
import { mdw, nw, openHelp, ymd } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { head, withHead } from "../../shell/layout";
import { countCard, openDailyPaper, reopenedMonthsNote, saveImage } from "./cards";
import { exportWeek, weekDays } from "./export";
import { type DayRow, loadRange, R, weekOf, type WeekResp } from "./range";
import { type Counts, D } from "./state";

const n = (v: number) => v.toLocaleString();
const KINDS: [keyof Counts, string][] = [["regular", "정규"], ["special", "특강"], ["separate", "별도"], ["total", "계"]];

/** 카드 '요일별': 줄 = 신규 및 재등록(유형별·계) · 퇴원 및 휴원(유형별·계) · 진단 · 가등록 · 비용 지출, 칸 = 요일 + 계 */
function weekdayCard(app: App, w: WeekResp): TemplateResult {
  const days = weekDays(w); // 일요일은 기록이 있을 때만(엑셀과 같은 요일)
  const r = w.report;
  const dayLink = (d: DayRow) => html`<a href=${withQ(href(app.ws, "daily", "day"), { d: d.day })} title="이 날 일별 보고">${nw(mdw(d.day))}</a>`;
  const span = days.length + 2;
  const grp = (label: string) => html`<tr class="grp"><td>${label}</td><td colspan=${span - 1}></td></tr>`; // 이름은 구분 칸에(좁은 화면에서도 보이게)
  const counts = (pick: (d: DayRow | null) => Counts) => KINDS.map(([k, l]) => html`<tr class=${k === "total" ? "sum" : ""}><td>${l}</td>
    ${days.map((d) => html`<td>${n(pick(d)[k])}</td>`)}<td><b>${n(pick(null)[k])}</b></td></tr>`);
  const one = (label: string, v: (d: DayRow | null) => number, unit: string) => html`<tr><td>${label}${unit ? html` <small class="note">(${unit})</small>` : nothing}</td>
    ${days.map((d) => html`<td>${n(v(d))}</td>`)}<td><b>${n(v(null))}</b></td></tr>`;
  return html`<div class="card"><div class="ch"><h3>요일별</h3><span class="note"><span class="noprint">요일을 누르면 그 날 일별 보고로 갑니다 · </span>일요일은 넣은 줄이 있을 때만 보입니다</span></div>
    <div class="cb"><div class="tbox"><table class="t rep daily-wk" aria-label="요일별">
      <thead><tr><th>구분</th>${days.map((d) => html`<th>${dayLink(d)}</th>`)}<th>계</th></tr></thead>
      <tbody>
        ${grp("신규 및 재등록")}${counts((d) => (d ? d.inc : r.inc))}
        ${grp("퇴원 및 휴원")}${counts((d) => (d ? d.dec : r.dec))}
        ${grp("그 밖")}
        ${one("진단", (d) => (d ? d.diag : r.diag), "건")}
        ${one("가등록", (d) => (d ? d.pre : r.pre), "명")}
        ${one("비용 지출", (d) => (d ? d.expense : r.expense), "원")}
      </tbody></table></div></div></div>`;
}

function weekHelp(): void {
  openHelp("주별 보고 사용법", () => html`<div class="db" style="max-width:720px;line-height:1.7">
    <p style="margin:0 0 8px"><b>그 날이 든 한 주(월요일 ~ 일요일).</b> 위 날짜 칸의 ◀ ▶ 로 한 주씩 넘기고, ‘오늘’로 이번 주를 봅니다.</p>
    <ul style="margin:0 0 8px;padding-left:20px">
      <li>‘학생수’는 일별 보고와 같은 세 덩어리입니다: 주 시작 전(월요일 아침) · 이번 주 변화 · 주 끝(일요일 끝).</li>
      <li>‘요일별’은 날마다 신규 및 재등록 · 퇴원 및 휴원(유형별) · 진단 · 가등록 · 비용 지출입니다. 요일을 누르면 그 날 일별 보고로 갑니다.</li>
      <li>숫자는 일별 보고에 넣은 줄로 저절로 셉니다. 고칠 것은 그 날 일별 보고에서 고칩니다.</li>
      <li>일요일 열은 일요일에 넣은 줄이 있을 때만 보입니다.</li>
      <li>‘엑셀로 내보내기’는 이 주의 학생수와 요일별 숫자를 엑셀 파일 하나(총계 · 요일별)로 받습니다. 숫자는 화면과 같습니다.</li>
    </ul></div>`);
}

/** 주별 보고 본문(머리 포함). cond = 조건 줄(날짜) */
export function weekMain(app: App, cond: TemplateResult): TemplateResult {
  const w = weekOf(app.ws, D.day);
  const range = w ? `${ymd(w.from)} ~ ${ymd(w.to)}` : "";
  const hd = head({
    title: "주별 보고", cond,
    primary: html`<button class="btn pri" ?disabled=${!w} @click=${() => w && exportWeek(w)}>엑셀로 내보내기</button>`,
    actions: html`<button class="btn" ?disabled=${!w} @click=${() => void saveImage("daily-week", `주별 보고_${w?.from ?? D.day}`, `주별 보고 · ${range}`)}>이미지로 저장</button>
      <button class="btn" ?disabled=${!w} title="보고를 종이 모양으로 보고 인쇄(인쇄 창에서 PDF로 저장도 됨)" @click=${() => openDailyPaper(app, { title: "주별 보고", info: range, id: "daily-week", base: `주별 보고_${w?.from ?? D.day}` })}>보기·인쇄</button>
      <button class="btn" @click=${weekHelp}>사용법 안내</button>`,
  });
  const reload = () => void loadRange(app, "week", D.day);
  if (R.err && !w) return withHead(hd, html`<div class="content">${failHere(R.err, reload)}</div>`);
  if (!w) return withHead(hd, html`<div class="loading">불러오는 중…</div>`);
  return withHead(hd, html`<div class="content daily">${R.err ? failHere(R.err, reload, true) : nothing}${reopenedMonthsNote(app, w.reopened_months, [])}<div id="daily-week">
    ${countCard({ report: w.report, needs_start: w.needs_start, start: w.start, labels: ["주 시작 전 학생수", "이번 주 변화", "주 끝 학생수"], what: "이 주는", range, sum: true }, "daily-week-count")}
    ${weekdayCard(app, w)}</div></div>`);
}
