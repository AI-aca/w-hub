// 일일보고(위 메뉴, 영역 daily — 작업공간 B 운영실): 왼쪽 화면 목록 · 조건 줄(날짜) · 본문.
// 화면 넷: `일별 보고`(입력도 여기서) · `주별 보고`(week.ts) · `월별 보고`(month.ts) · `일일보고 설정`(settings.ts, 관리만 — 목록에도 관리만 보임).
// 주소: #/<작업공간>/daily/<day|week|month>?d=2026-12-10 — 세 화면이 같은 날짜를 이어 쓴다(주별 = 그 날이 든 주, 월별 = 그 날이 든 달).
//   날짜는 주소에 남아 새로 열어도 그대로. 날짜가 없으면 오늘(한국 시각). ◀ ▶ 는 일별 하루 · 주별 한 주 · 월별 한 달.
// 권한: 열람 = 보기만(칸·단추 잠김, 까닭이 보임) · 입력 = 줄·비용·가등록 · 관리 = 그 위에 '이 달 마감' / '마감 풀기' · 일일보고 설정.
// 서버: areas/daily/view.ts dailyDay · dailyWeek · dailyMonth · dailyLog(바뀐 내역) · entries/expenses/pre(저장) · settings(달 마감).
import { html, nothing, type TemplateResult } from "lit-html";
import "./daily.css";
import { href, markQ, qChanged, withQ } from "../../shared/core/route";
import { ask, every, mdw, ymd } from "../../shared/ui/ui";
import type { App, View } from "../../shell/app";
import { can } from "../../shell/app";
import { cf, condBar, head, screenNav, withHead } from "../../shell/layout";
import { deniedMain, unknownScreen } from "../../shell/denied";
import { cameBack, newSeen } from "../../shell/fresh";
import { pasteCellsOf } from "../../shared/core/paste_grid";
import { dayCountCard, deletedCard, parsePaste, pasteDialog, dailyPaperBtns, pendingCard, reopenedMonthsNote, reopenedNote } from "./cards";
import { monthTitle } from "./export";
import { openLog } from "./log";
import { monthMain } from "./month";
import { chainWhy, halfDay } from "./period";
import { ensureRange, monday, nextDay, nextOpen, type Scr, shift, STEP_KO } from "./range";
import { addEntryRow, addExpenseRow, entryGrid, expenseGrid } from "./rows";
import { closeMonth, onceBusy, openMonth, queueSize, resetSaveView, saveView, unsavedHere } from "./save";
import { setupMain } from "./settings";
import { keepCursor } from "./settings_row";
import { resetSetup } from "./setup";
import { addDays, D, isDay, loadDay, NAV, nowDay, todayKst, waitingE, waitingX } from "./state";
import { weekMain } from "./week";

export const DAILY_SCREENS = [
  { key: "day", label: "일별 보고", icon: "doc" },
  { key: "week", label: "주별 보고", icon: "calendar" },
  { key: "month", label: "월별 보고", icon: "bars" },
  { key: "settings", label: "일일보고 설정", icon: "gear" },
] as const;
const AREA = "daily";
/** 마지막으로 그린 화면 — 화면을 옮겨 오거나 다른 메뉴에 다녀올 때마다 그 보고를 다시 받는다(일별에서 고친 것 · 그사이 다른 분이 넣은 줄이 바로 보이게. 안 보이면 같은 줄을 또 넣는다 — 목록 124번) */
const SEEN = newSeen();
/** 휴대폰(767px 이하) 일별: 그날 줄·비용 지출을 학생수 표보다 먼저 그린다(총괄 결정 D2, 12-17 — 넣는 칸이 스크롤 한 번 안에).
 *  CSS order 로 뒤집으면 보이는 차례와 Tab 차례가 어긋나므로 그리는 차례 자체를 바꾼다. 넓은 화면은 그대로(학생수 먼저) */
const phoneMq = typeof matchMedia === "function" ? matchMedia("(max-width:767px)") : null;
let phoneApp: App | null = null;
phoneMq?.addEventListener("change", () => phoneApp?.redraw());

export function dailyView(app: App): View {
  const want = app.route.parts[0] ?? "";
  const scr = (want || "day") as Scr;
  const admin = can(app, AREA, "admin");
  NAV.setup = admin ? href(app.ws, "daily", "settings") : "";
  // 왼쪽 줄은 고른 날짜(?d=)를 이어 간다. 설정 화면은 날짜를 읽지 않으므로, 거기서 새로 고쳐도 주소의 날짜를 그대로 잇는다(누름 점검 '새로 고침 다름')
  const navDay = D.day || (isDay(app.route.q.d) ? app.route.q.d : "");
  const item = (s: (typeof DAILY_SCREENS)[number]) => ({ href: withQ(href(app.ws, "daily", s.key), navDay ? { d: navDay } : {}), label: s.label, icon: s.icon, on: s.key === scr });
  // 설정은 왼쪽 아래 칸(bottom) — 다른 메뉴(관리 설정 · 내신 설정)와 같은 자리(항목 117 흠 7). 관리 권한만 보임
  const nav = screenNav([{ items: DAILY_SCREENS.filter((s) => s.key !== "settings").map(item) }], { bottom: admin ? DAILY_SCREENS.filter((s) => s.key === "settings").map(item) : [], label: "일일보고 화면" });
  const missing = unknownScreen("일일보고", want, DAILY_SCREENS.map((s) => s.key), { href: href(app.ws, "daily"), label: "‘일별 보고’ 화면으로 가기" });
  if (missing) return { side: nav, main: missing };
  if (want === "settings") {
    cameBack(SEEN, "settings");
    if (!admin) return { side: nav, main: deniedMain({ kind: "perm", msg: "‘일일보고 설정’은 관리 권한이 있어야 열 수 있습니다. 필요하면 관리자에게 권한을 요청하세요.", go: { href: href(app.ws, "daily", "day"), label: "‘일별 보고’ 화면으로 가기" } }) };
    resetSetup(app.ws);
    return { side: nav, main: setupMain(app) };
  }
  // 날짜: 주소(?d=)가 바뀌었을 때만 읽는다(화면 안에서 바꾼 날짜를 옛 주소로 되돌리지 않게)
  const enter = cameBack(SEEN, scr);
  let loaded = false;
  if (qChanged("daily", app.route.q) || D.ws !== app.ws || !D.day) {
    const q = app.route.q.d;
    const day = isDay(q) ? q : D.ws === app.ws && D.day ? D.day : todayKst();
    if (day !== D.day || D.ws !== app.ws || !D.data) { resetSaveView(); void loadDay(app, day); loaded = true; }
  }
  // 다른 화면(주별·월별)이나 다른 메뉴에서 일별로 들어오면 그 날을 다시 받는다(그사이 바뀐 줄·달 마감이 바로 보이게 — 내 고침은 남김)
  if (scr === "day" && enter && !loaded && D.day) void loadDay(app, D.day);
  if (D.day) markQ("daily", { d: D.day });
  if (scr !== "day" && D.day) ensureRange(app, scr, D.day, enter);
  const c = cond(app, scr);
  return { side: nav, main: scr === "week" ? weekMain(app, c) : scr === "month" ? monthMain(app, c) : dayMain(app, c) };
}

/** 날짜를 옮긴다(주소에 남김). 일별에서 이 날 아직 저장되지 않은 줄이 있으면 먼저 묻는다(취소하면 그대로).
 *  옮겨도 그 줄은 버리지 않는다 — 그 날로 돌아오면 그대로 보이고, 끊겨 보관 중인 줄은 연결되면 들어간다 */
async function goDay(app: App, day: string, scr: Scr, el?: HTMLInputElement): Promise<void> {
  if (!isDay(day) || day === D.day) { if (el) el.value = D.day; return; }
  const n = scr === "day" ? unsavedHere() : 0;
  if (n && !(await ask("저장 안 된 줄", `이 날에 아직 저장되지 않은 줄이 ${n}개 있습니다(칸이 비었거나 0원이거나 한도를 넘었거나 연결이 끊김). 날짜를 옮겨도 그 줄은 화면에 남아 이 날로 돌아오면 이어서 고칠 수 있지만, 저장되기 전까지는 학생수에 들어가지 않습니다. 날짜를 옮길까요?`, "옮기기"))) {
    if (el) el.value = D.day;
    return;
  }
  resetSaveView();
  markQ("daily", { d: day });
  void loadDay(app, day);
  app.redraw();
}

const NOT_YET: Record<Scr, string> = { day: "오늘보다 뒤 날에는 넣을 수 없습니다", week: "다음 주는 아직 오지 않았습니다", month: "다음 달은 아직 오지 않았습니다" };
/** 조건 줄: [전날] 날짜(요일) [다음 날] [오늘] — 주별·월별은 [지난주]·[지난달] 꼴, 옆에 보는 기간. 단추는 글자(기호만 단추 금지 — 항목 117 짜임 글 22) */
function cond(app: App, scr: Scr): TemplateResult {
  const day = D.day, today = nowDay();
  const [pl, nl] = STEP_KO[scr];
  const open = nextOpen(scr, day, today);
  const mon = monday(day);
  const period = scr === "week" ? `${mdw(mon)} ~ ${mdw(addDays(mon, 6))}` : scr === "month" ? monthTitle(day) : "";
  // 날짜가 이 화면의 조건 전부 = 첫째 조건(lead): 좁은 화면에서도 접지 않는다(덧붙임 9-10)
  // 못 보낸 줄 안내도 여기: 알림을 따로 띄우지 않으므로 표를 아래로 굴려도 보여야 하고, 날짜 줄은 어느 폭에서나 굴러가지 않아 표 머리와 겹치지 않는다
  const held = scr === "day" ? queueSize() : 0;
  return condBar(app, { summary: "", lead: html`${cf(html`<span class="daily-date">
    <button class="btn sm" @click=${() => void goDay(app, shift(scr, day, -1), scr)}>${pl}</button>
    <input class="sel" type="date" aria-label="날짜" .value=${day} max=${today} @blur=${(e: Event) => { const el = e.target as HTMLInputElement; if (halfDay(el.value)) el.value = D.day; }}
      @change=${(e: Event) => { const el = e.target as HTMLInputElement; if (!halfDay(el.value)) void goDay(app, el.value, scr, el); }}>
    <span class="daily-wd" aria-hidden="true">(${ymd(day).slice(-2, -1)})</span>
    <button class="btn sm" title=${open ? nothing : NOT_YET[scr]} ?disabled=${!open} @click=${() => void goDay(app, nextDay(scr, day, today), scr)}>${nl}</button>
    <button class="btn sm" ?disabled=${day === today} @click=${() => void goDay(app, today, scr)}>오늘</button>
    ${period ? html`<span class="daily-period" data-testid="daily-period">${scr === "week" ? "이 주" : "이 달"} ${period}</span>` : nothing}</span>`, "날짜")}${held ? html`<div class="daily-lock bad held" role="alert">저장하지 못한 줄 ${held}개를 이 화면에 보관하고 있습니다. 연결되면 저절로 다시 보냅니다(머리의 ‘저장 안 됨’을 누르면 바로 보냄).</div>` : nothing}` });
}

/** 칸이 잠긴 까닭(열람 · 마감된 달 · 앞날) — 보이는 한 줄. 뒤에 마감한 달은 학생수를 바꾸는 칸만 잠그므로 따로(chainNote) */
function lockWhy(app: App): string {
  const d = D.data!;
  if (!can(app, AREA, "editor")) return "보기만 할 수 있는 권한(열람)입니다. 줄을 넣거나 고치려면 관리자에게 입력 권한을 요청하세요.";
  if (d.closed) return d.can.admin ? "마감된 달이라 고칠 수 없습니다. 고치려면 머리의 ‘마감 풀기’를 먼저 누르세요." : "마감된 달이라 고칠 수 없습니다. 고쳐야 하면 관리자에게 마감 풀기를 요청하세요.";
  if (d.can.future) return "오늘보다 뒤 날에는 넣을 수 없습니다. ‘오늘’을 누르세요.";
  return "";
}

/** 이 날을 보기 시작한 때의 오늘 — 켜 둔 채 자정을 넘기면 어제 장부에 이어 치지 않게 알린다. 1분마다 날이 바뀌었는지만 본다(바뀌면 한 번 다시 그림) */
const SINCE = { day: "", on: "", seen: "", watch: false };
function rolled(app: App): TemplateResult | typeof nothing {
  if (SINCE.day !== D.day) Object.assign(SINCE, { day: D.day, on: nowDay() });
  const t = SINCE.seen = nowDay();
  if (!SINCE.watch) {
    SINCE.watch = true;
    every(60_000, () => {
      if (app.route.menu !== "daily") return SINCE.watch = false; // 메뉴를 나가면 멈추고, 다시 들어오면 새로 본다
      if (nowDay() !== SINCE.seen) app.redraw();
      return true;
    });
  }
  if (SINCE.on !== D.day || t <= D.day) return nothing;
  return html`<div class="daily-lock bad" role="alert" data-testid="daily-rolled">날짜가 바뀌었습니다. 오늘은 ${mdw(t)}이고, 지금 보는 날은 ${mdw(D.day)}입니다. 여기에 넣으면 ${mdw(D.day)} 줄로 들어갑니다.
    <button class="btn sm" @click=${() => void goDay(app, t, "day")}>오늘로 가기</button></div>`;
}

function dayMain(app: App, c: TemplateResult): TemplateResult {
  const d = D.data && D.data.day === D.day ? D.data : null;
  const ed = !!d?.can.edit;
  const pasteFromGrid = (e: ClipboardEvent) => {
    const t = e.clipboardData?.getData("text/plain") ?? "";
    if (!ed || !pasteCellsOf(t)) return; // 한 칸 붙여넣기는 그 칸에 그대로
    e.preventDefault();
    if (parsePaste(t).length) pasteDialog(app, t);
  };
  const paper = dailyPaperBtns(app, d ? { title: "일별 보고", info: `${D.day} · 학생수`, id: "daily-count", base: `일별 보고_${D.day}` } : null, "학생수 표를", !ed); // 넣는 분에게는 [+ 그날 줄]이 주 단추
  const hd = head({
    title: "일별 보고", cond: c, save: saveView(app),
    chips: d?.closed ? html`<span class="chip warn" data-testid="daily-closed">마감된 달</span>` : undefined,
    primary: ed ? html`<button class="btn pri" @click=${() => addEntryRow(app)}>+ 그날 줄</button>` : paper,
    actions: html`${d?.closed && d.can.admin ? html`<button class="btn" ?disabled=${onceBusy()} @click=${() => void openMonth(app)}>마감 풀기</button>` : nothing}
      ${ed ? html`<button class="btn" @click=${() => pasteDialog(app)}>엑셀에서 붙여넣기</button>` : nothing}
      ${ed ? paper : nothing}
      <button class="btn" @click=${() => openLog({ day: D.day })}>바뀐 내역</button>`,
  });
  if (D.err && !d) return withHead(hd, html`<div class="content"><div class="card"><div class="empty" role="alert">${D.err}
    <div style="margin-top:10px"><button class="btn" @click=${() => void loadDay(app)}>다시 불러오기</button></div></div></div></div>`);
  if (!d) return withHead(hd, html`<div class="loading">불러오는 중…</div>`);
  const why = lockWhy(app);
  const chain = ed ? chainWhy(d.later_closed, can(app, "daily", "admin")) : ""; // 까닭 한마디는 권한별(period.ts unlockMsg)
  const other = [...new Set([...D.rows.filter(waitingE), ...D.exps.filter(waitingX)].map((r) => r.day).filter((x) => x !== D.day))].sort();
  phoneApp = app;
  keepCursor(); // 저장의 답으로 줄 자리가 바뀌거나 줄이 없어져도 쓰던 글이 말없이 사라지지 않게
  const work = html`<div class="card" data-testid="daily-rows-card"><div class="ch"><h3>그날 줄</h3><span class="chip">${D.rows.filter((r) => r.day === D.day).length}줄</span>
      <span class="note">구분이 진단이면 유형은 없음 · 금액은 진단비(기본 ${d.settings.diag_fee.toLocaleString()}원) · 가등록은 금액 없음 · 그 밖은 수강료</span></div>
      <div class="cb flush">${d.settings.type_help ? html`<div class="daily-typehelp" role="note" data-testid="daily-typehelp">${d.settings.type_help}</div>` : nothing}${entryGrid(app, ed)}</div></div>
    <div class="card"><div class="ch"><h3>비용 지출</h3>${ed ? html`<button class="btn sm" @click=${() => addExpenseRow(app)}>+ 지출 줄</button>` : nothing}</div>
      <div class="cb flush">${expenseGrid(app, ed)}</div></div>`;
  return withHead(hd, html`<div class="content daily" @paste=${pasteFromGrid}>
    ${rolled(app)}
    ${why ? html`<div class="daily-lock" role="note" data-testid="daily-lock">${why}</div>` : nothing}
    ${chain ? html`<div class="daily-lock" role="note" data-testid="daily-chain-lock">${chain} 신규·재등록·퇴원·휴원으로 바꾸기·유형·삭제·되살리기는 꺼 두었습니다. 진단·가등록 줄, 비용, 학생·학교·학년·학급·금액·기록 칸은 고칠 수 있습니다.</div>` : nothing}
    ${d.reopened ? reopenedNote(d.can.admin, () => void closeMonth(app, () => void loadDay(app))) : nothing}
    ${reopenedMonthsNote(app, d.reopened_months, [d.day.slice(0, 8) + "01"])}
    ${other.length ? html`<div class="daily-lock bad" role="note" data-testid="daily-wait-other">다른 날에 칸이 비었거나 0원이거나 한도를 넘어 아직 저장하지 않은 줄이 있습니다:
      ${other.map((x) => html`<button class="btn sm" @click=${() => void goDay(app, x, "day")}>${mdw(x)}</button> `)}</div>` : nothing}
    ${phoneMq?.matches ? html`${work}${dayCountCard(d)}` : html`${dayCountCard(d)}${work}`}
    ${pendingCard(app, d, ed)}
    ${deletedCard(app, d, ed)}
  </div>`);
}
