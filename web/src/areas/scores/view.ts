// 모의고사(위 메뉴, 영역 scores_mock): 왼쪽 = 화면 목록 [입력] 2 · [성적 보기] 4 + 아래 칸 '모의고사 설정'(화면_기준 1-2), 조건 줄 = cond.ts, 본문 = 고른 화면.
// 주소: #/weiz/mock/<시험 id>/<화면>?c=센터&g=학년&p=1&s=학생
//   화면 = input(성적 입력) · total(종합성적 — 머리 탭 이 시험 | 두 시험 합산 · 비교(pair.ts, 주소 w=sum · b=견줄 시험)) · rank(순위별 정리) · report(성적표) · trend(성적 추이, 학년도 전체) ·
//          manage(시험 목록 — 엑셀 가져오기·내보내기 포함, 가져오기는 관리) · settings(모의고사 설정, 입력)
//   [바뀐 내역]은 왼쪽 화면이 아니라 성적 입력·모의고사 설정 머리의 보조 단추 → 공용 옆 창(내신과 같은 자리, 총괄 결정 1).
//   옛 주소 …/log 는 성적 입력을 열고 바뀐 내역 옆 창을 띄운다(입력 권한). 옛 주소 #/weiz/scores/… 는 shared/core/route.ts legacyRoute 가 옮긴다.
// 권한(Q-03): 보기 = 열람, 점수 입력·시험 만들기·설정·칸 되돌리기 = 입력, 시험 삭제·엑셀 가져오기 = 관리. 서버가 같은 규칙으로 막는다.
//   권한이 없는 화면 주소로 들어오면 말없이 다른 화면으로 보내지 않고 까닭과 갈 곳을 보인다(화면_기준 5-4).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { go, href, markQ, onlyHere, qChanged, withQ } from "../../shared/core/route";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { refused } from "../../shared/ui/save_state";
import { errMsg, openDialog, savingLeave, toast, ymd } from "../../shared/ui/ui";
import { badNum } from "../../shared/ui/numguard";
import { failHere } from "../../shared/ui/net";
import type { App, View } from "../../shell/app";
import { deniedMain, unknownScreen } from "../../shell/denied";
import { can, wsName } from "../../shell/app";
import { settle } from "../../shell/settle";
import { head, screenNav, type Tab } from "../../shell/layout";
import { applyQ, dropSheet, ensureWatch, goneText, isPast, listBack, listing, listSync, loadList, loadSheet, M, qOf, reset, type Sheet, visible, WHOLE } from "./state";
import { classPick, ensureClasses } from "./class_pick";
import { carryExam, examYears, firstExam, mockCond, mockHref } from "./cond";
import { mockSchoolYear, pickYear } from "../../shared/core/year_pick";
import { newOut, yearSpan } from "../../shared/core/mock_year";
import { inputMain, inputTabs } from "./input";
import { clearQueue, mockSave } from "./input_save";
import { rankMain, totalMain } from "./results";
import { settingsMain } from "./settings";
import { clearSetupQueue, setupSave } from "./setup_save";
import { openMockLog } from "./log";
import { yearText } from "./year_text";
import { openRestore } from "./restore";
import { clearXls, xlsBtn } from "./xls_btn";
import { reportActions, reportCond, reportMain, reportPrimary } from "./report";
import { trendCond, trendMain, trendTabs } from "./trend";
import { manageMain } from "./manage";
import { pairCond, pairMain, pairTabs } from "./pair";
import { convBanner } from "./conv_bad";
import "./mock.css";

const AREA = "scores_mock";
type Need = "viewer" | "editor" | "admin";
/** group = 왼쪽 묶음('' = 바닥에 붙은 아래 칸). 차례는 왼쪽에 보이는 차례 */
const TABS: { key: string; label: string; need: Need; icon: string; group: string }[] = [
  { key: "input", label: "성적 입력", need: "viewer", icon: "pencil", group: "입력" },
  { key: "manage", label: "시험 목록", need: "viewer", icon: "list", group: "입력" },
  { key: "total", label: "종합성적", need: "viewer", icon: "grid", group: "성적 보기" }, // 시험 목록(list)과 그림이 겹치지 않게(총괄 판정 072532 새 G)
  { key: "rank", label: "순위별 정리", need: "viewer", icon: "bars", group: "성적 보기" },
  { key: "report", label: "성적표", need: "viewer", icon: "doc", group: "성적 보기" },
  { key: "trend", label: "성적 추이", need: "viewer", icon: "trend", group: "성적 보기" },
  { key: "settings", label: "모의고사 설정", need: "editor", icon: "gear", group: "" },
];
/** 옛 주소의 화면 키(왼쪽 목록에는 없음): log = 바뀐 내역(성적 입력 + 옆 창) */
const OLD_KEYS = ["log"];
let relisted = 0;

/** 센터끼리 견준 통계(자리는 성적 추이 › 센터 탭 그대로)로 가는 길 — 성적 보기 첫 화면들에서(찾기 시험 A20: 종합성적 · 순위별 정리를 거쳐 찾음) */
const centerBtn = (app: App, id: number) => html`<a class="btn" data-act="to-center-trend" href=${withQ(href(app.ws, "mock", String(id), "trend"), { ...qOf(), m: "center", w: "", b: "" })} title="성적 추이 › 센터 탭: 센터마다 평균을 차수별로 견줍니다">센터 평균 보러 가기</a>`;
const logBtn = (app: App, s: Sheet | null) => s && can(app, AREA, "editor") ? html`<button class="btn" @click=${() => openMockLog(app, s.exam.id)}>바뀐 내역</button>` : nothing;
/** 시험 목록에서는 주 단추, 성적 입력에서는 보조 단추(옛 사이트처럼 두 번에 — 찾기 시험 A17) */
const makeBtn = (app: App, cls = "btn pri") => can(app, AREA, "editor") ? html`<button class=${cls} @click=${() => createDialog(app)}>+ 새 시험 만들기</button>` : undefined;

/** 새 시험 기본 제목 — 서버 기본값(lib/mock_data.ts defaultTitle)과 같게: 작업공간 이름 + 전국 모의고사, 이름이 비면 '전국 모의고사' */
const defaultTitle = (app: App): string => { const n = app.me.workspaces.find((w) => w.id === app.ws)?.name?.trim(); return n ? `${n} 전국 모의고사` : "전국 모의고사"; };
export function mockView(app: App): View {
  if (!can(app, AREA, "viewer")) return { main: html`${head({ title: "모의고사" })}<div class="content"><div class="empty">모의고사를 볼 권한이 없습니다. 관리자에게 요청하세요.</div></div>` };
  if (M.ws !== app.ws) { if (M.ws) { clearQueue("작업공간을 바꿔"); clearSetupQueue("작업공간을 바꿔"); } reset(app.ws); qChanged("mock", {}); }
  M.org = wsName(app);
  if (qChanged("mock", app.route.q)) applyQ(app.route.q);
  const [idPart, want0] = app.route.parts;
  const id = Number(idPart) || 0;
  // 메뉴 첫 화면: 입력 권한이면 성적 입력, 아니면(열람) 보는 화면 종합성적 — 주소에 화면이 있으면 그대로
  const home = can(app, AREA, "editor") ? "input" : "total";
  const tab = want0 === "log" ? "input" : want0 || home;
  listBack(app, tab, id);
  if (!M.list && !M.err) { void loadList(app); return { main: html`<div class="loading">불러오는 중…</div>` }; }
  // 시험 목록을 못 받았으면 '시험이 없습니다'로 보이지 않게 까닭과 [다시 시도](화면_기준 4-10)
  if (M.err && !M.list?.length) return { main: html`${head({ title: "모의고사" })}<div class="content">${failHere(M.err, () => { M.err = ""; M.list = null; app.redraw(); })}</div>` };
  listSync();
  const list = M.list ?? [];
  const back = { href: href(app.ws, "mock"), label: `‘${can(app, AREA, "editor") ? "성적 입력" : "종합성적"}’ 화면으로 가기` }; // 메뉴 첫 화면(열람은 종합성적)
  const missing = unknownScreen("모의고사", want0, [...TABS.map((t) => t.key), ...OLD_KEYS], back)
    ?? (idPart && !/^\d+$/.test(idPart) ? unknownScreen("모의고사", idPart, [], back) : null);
  if (missing) return { side: nav(app, "", id), main: missing };
  // 권한이 없는 화면 주소: 까닭과 갈 곳(열람의 메뉴 첫 화면 = 종합성적 — 막히는 것은 열람뿐)
  const def = want0 === "log" ? { label: "바뀐 내역", need: "editor" as Need } : TABS.find((t) => t.key === want0);
  if (def && !can(app, AREA, def.need)) {
    return { side: nav(app, "", id), main: deniedMain({ kind: "perm", msg: `‘${def.label}’ 화면은 입력 권한이 있어야 열 수 있습니다. 필요하면 관리자에게 권한을 요청하세요.`,
      go: { href: mockHref(app, id, "total"), label: "‘종합성적’ 화면으로 가기" } }) };
  }
  const ex = list.find((e) => e.id === id);
  // 처음 학년도: 지금 모의고사 학년도(2026-09 ~ 2027-07 = 2028)에 시험이 있으면 그것, 없으면 그보다 앞의 가장 가까운 학년도(빈 화면이 되지 않게 — shared/core/year_pick.ts, 첫 화면 카드와 같음)
  if (!M.year) M.year = ex?.school_year ?? pickYear(mockSchoolYear(), examYears(tab));
  if (!ex && id && relisted !== id) { relisted = id; void loadList(app); return { side: nav(app, tab, id), main: html`<div class="loading">불러오는 중…</div>` }; } // 다른 분이 방금 만든 시험이면 목록을 한 번 새로 받음
  if (!ex && id && listing()) return { side: nav(app, tab, id), main: html`<div class="loading">불러오는 중…</div>` };
  if (!ex && id && !WHOLE.has(tab)) return goneExam(app, tab, id);
  if (!ex) {
    const first = firstExam(M.year, tab);
    // 메뉴 주소만(#/<ws>/mock)이면 첫 시험으로 바꿔 넣는다 — 방문 기록을 쌓으면 [뒤로]가 다시 여기로 와 갇힌다(미리 훑기 ①)
    if (first) { M.auto = first.id === firstExam(M.year, "input")?.id ? 0 : first.id; settle(app, mockHref(app, first.id, want0 || home)); return { side: nav(app, tab, id), main: html`<div class="loading">불러오는 중…</div>` }; }
    return noExam(app, tab);
  }
  if (M.year !== ex.school_year) M.year = ex.school_year;
  if (M.loadingId !== id) void loadSheet(app, id); // 가장 나중에 부른 시험이 지금 주소의 것이 아니면(다른 시험을 눌렀다 답이 오기 전에 돌아온 때도)
  else ensureWatch(app, id); // 다른 메뉴에 다녀오면 멈춘 5초 확인·함께 보는 중을 다시 켬
  const s = M.id === id ? M.sheet : null;
  // 옛 주소 …/log: 성적 입력 + 바뀐 내역 옆 창(한 번만)
  // 주소를 …/input 으로 바꿔 둔다(이벤트 없이) → 닫은 뒤 조건 줄을 바꿔도 옆 창이 다시 열리지 않는다
  if (want0 === "log" && s) { history.replaceState(history.state, "", mockHref(app, id, "input")); queueMicrotask(() => openMockLog(app, id)); }
  const centers = s ? [...new Set(s.takers.filter(visible).map((t) => t.center).filter(Boolean))] : [];
  const past = !!s?.takers.some(isPast);
  clearXls();
  const body: TemplateResult = tab === "trend" ? trendMain(app) : tab === "manage" ? manageMain(app)
    : M.sheetErr && M.loadingId === id ? html`<div class="content">${failHere(M.sheetErr, () => { M.loadingId = 0; M.sheetErr = ""; app.redraw(); })}</div>`
    : !s ? html`<div class="loading">불러오는 중…</div>`
    : tab === "total" ? (M.pair ? pairMain(app, s) : totalMain(app, s)) : tab === "rank" ? rankMain(app, s) : tab === "report" ? reportMain(app, s) : tab === "settings" ? settingsMain(app, s) : inputMain(app, s);
  const label = TABS.find((t) => t.key === tab)!.label;
  const rc = tab === "report" && s ? reportCond(app, s) : null, tc = tab === "trend" ? trendCond(app) : null;
  const byCls = tab === "total" && s ? (ensureClasses(app, s), classPick(app, s)) : undefined; // 반 고르기는 종합성적('이 시험' · '두 시험 합산 · 비교')에만
  const cond = tab === "manage" ? undefined : tab === "trend" ? mockCond(app, { tab, id, centers: tc!.centers, extra: tc!.extra, stuLabel: tc!.label })
    : mockCond(app, { tab, id, centers, past, extra: byCls ?? rc?.extra, stuLabel: byCls ? M.cls : rc?.label });
  const tt: { tabs: Tab[]; on: string } | undefined = tab === "input" && s ? inputTabs(app) : tab === "trend" ? trendTabs(app) : tab === "total" && s ? pairTabs(app, id) : undefined;
  const examChips = tab !== "trend" && tab !== "manage";
  const date = s ? s.exam.date : ex.date, inTotal = s ? s.exam.in_mock_total : ex.in_mock_total; // 칸 저장 직후에도 맞게(시험 한 장이 목록보다 새것)
  const view: View = {
    side: nav(app, tab, id),
    main: html`${head({
      title: label, // 제목 = 화면 이름. 학년도·차수·시험 이름은 조건 줄이 보인다(화면_기준 3장 3번)
      // 모의고사 설정은 시험 하나의 설정 — 어느 시험인지 제목 옆에 늘(덧붙임 9-2)
      chips: html`${tab === "settings" ? html`<span class="chip info mk-name" data-testid="setup-exam" title=${`${ex.school_year}학년도 ${ex.round}차 · ${ex.title}`}>${ex.school_year}학년도 ${ex.round}차 · ${ex.title}</span>` : nothing}${examChips && date ? html`<span class="chip">시험 본 날 ${ymd(date)}</span>` : nothing}${examChips && !inTotal ? html`<span class="chip warn">모의 평균에서 뺀 시험</span>` : nothing}
        ${examChips && M.viewers.length ? html`<span class="chip info" title="이 시험을 지금 열어 둔 분">지금 같이 보는 분: ${M.viewers.join(", ")}</span>` : nothing}`,
      primary: tab === "manage" ? makeBtn(app) : tab === "report" && s ? reportPrimary(app, s) : undefined,
      actions: html`${tab === "report" && s ? reportActions(app, s) : nothing}${tab === "input" ? makeBtn(app, "btn") ?? nothing : nothing}${tab === "input" && s && can(app, AREA, "editor") ? html`<button class="btn" @click=${() => openRestore(app)}>점수 한꺼번에 되돌리기</button>` : nothing}${tab === "input" || tab === "settings" ? logBtn(app, s) : nothing}${tab === "total" || tab === "rank" ? html`${xlsBtn()}${centerBtn(app, id)}` : nothing}`,
      save: tab === "input" && s ? mockSave(app) : tab === "settings" && s ? setupSave(app) : undefined,
      cond, tabs: tt?.tabs, tab: tt?.on, tabEnd: tab === "total" && M.pair && s ? pairCond(app, s) : undefined,
    })}${tab !== "manage" && tab !== "trend" ? convBanner(s?.exam) : nothing}${body}`,
  };
  markQ("mock", qOf());
  return view;
}

/** 주소의 시험이 새로 받은 목록에 없을 때(그사이 다른 분이 삭제): 다른 시험을 열지 않고 이 화면에 머문다 — 모르고 다른 시험에 점수를 넣지 않게(할 일 목록 143번) */
function goneExam(app: App, tab: string, id: number): View {
  dropSheet();
  const h = head({ title: TABS.find((t) => t.key === tab)?.label ?? "성적 입력", cond: mockCond(app, { tab, id }) });
  markQ("mock", qOf());
  return { side: nav(app, tab, id), main: html`${h}<div class="content"><div class="card"><div class="empty" role="alert" data-testid="exam-gone">없는 시험입니다. ${goneText(id)}</div></div></div>` };
}

/** 이 학년도에 시험이 없을 때: 시험 목록(엑셀로 첫 시험 가져오기)·성적 추이는 열리고, 다른 화면은 그 화면 이름 + 안내 */
function noExam(app: App, tab: string): View {
  const label = TABS.find((t) => t.key === tab)?.label ?? "성적 입력";
  const cond = tab === "manage" ? undefined : tab === "trend" ? (() => { const tc = trendCond(app); return mockCond(app, { tab, id: 0, centers: tc.centers, extra: tc.extra, stuLabel: tc.label }); })() : mockCond(app, { tab, id: 0 });
  const ed = can(app, AREA, "editor"), adm = can(app, AREA, "admin");
  const tt = tab === "trend" ? trendTabs(app) : undefined;
  const h = head({ title: label, cond, tabs: tt?.tabs, tab: tt?.on, primary: tab !== "trend" ? makeBtn(app) : undefined });
  markQ("mock", qOf());
  if (tab === "manage" || tab === "trend") return { side: nav(app, tab, 0), main: html`${h}${tab === "trend" ? trendMain(app) : manageMain(app)}` };
  return { side: nav(app, tab, 0), main: html`${h}<div class="content"><div class="card"><div class="empty">
    ${M.year}학년도 시험이 없습니다.${adm ? html` 오른쪽 위 <b>+ 새 시험 만들기</b>로 만들거나 <a href=${mockHref(app, 0, "manage")}>시험 목록</a>에서 엑셀로 가져오세요.` : ed ? html` 오른쪽 위 <b>+ 새 시험 만들기</b>로 만드세요.` : " 시험은 입력 권한이 있는 분이 만듭니다."}</div></div></div>` };
}

/** 왼쪽 = 화면 목록 [입력]·[성적 보기] + 아래 칸 '모의고사 설정'(입력 권한). 시험이 없는 학년도에도 모두 보인다(누르면 그 화면 이름과 안내) */
function nav(app: App, tab: string, id: number): TemplateResult {
  const mine = TABS.filter((t) => can(app, AREA, t.need));
  const link = (t: (typeof TABS)[number]) => ({ href: mockHref(app, carryExam(id, t.key), t.key), label: t.label, icon: t.icon, on: t.key === tab });
  const groups = [...new Set(mine.map((t) => t.group).filter(Boolean))].map((g) => ({ title: g, items: mine.filter((t) => t.group === g).map(link) }));
  return screenNav(groups, { bottom: mine.filter((t) => !t.group).map(link), label: "모의고사 화면" });
}

/** 새 시험 만들기(입력 권한, 원본 L837~L865): 학년도·차수(다음 번호)·이름, 앞 차수의 문항 구성·영역·배점 복사 */
function createDialog(app: App): void {
  // 새 시험의 학년도는 지금 모의고사 학년도가 기본(지난 학년도를 보고 있어도 — 새 시험을 지난 학년도로 만들지 않게). 더 뒤 학년도를 보고 있으면 그 학년도
  const year = Math.max(mockSchoolYear(), M.year);
  /** 그 학년도의 마지막 차수 시험(= 복사할 시험). 학년도를 바꾸면 차수와 함께 그 학년도 것으로 바뀐다(총괄 결정 12-25) */
  const last = (y: number) => (M.list ?? []).filter((e) => e.school_year === y).sort((a, b) => b.round - a.round)[0];
  const next = (y: number) => (last(y)?.round ?? 0) + 1;
  // 같은 학년도에 앞 차수 시험이 있으면 복사 칸을 처음부터 켠다(모의고사 걷기 12-22, 총괄 결정 4) — 없으면 칸 자체가 없음
  const f = { year, round: next(year), title: defaultTitle(app), copy: true, err: "", busy: false }, keys = lostKeys(sendKeys());
  openDialog("새 시험 만들기", (close, redraw) => { const prev = last(f.year); return html`<div class="db">
      <div class="frm">
        <label>학년도 <input class="sel" type="number" aria-label="학년도" .value=${String(year)} @input=${(e: Event) => { if (badNum(e)) return; f.year = Number((e.target as HTMLInputElement).value); f.round = next(f.year); redraw(); }}></label>
        <label>차수 <input class="sel" type="number" aria-label="차수" .value=${live(String(f.round))} @input=${(e: Event) => { if (badNum(e)) return; f.round = Number((e.target as HTMLInputElement).value); }}></label>
        <label>시험 이름 <input class="sel" aria-label="시험 이름" .value=${f.title} @input=${(e: Event) => { f.title = (e.target as HTMLInputElement).value; }}></label>
      </div>
      <p class="note">${Number.isInteger(f.year) && f.year > 2000 ? yearText(`${yearSpan(f.year)}에 봅니다.`) : ""}</p>
      ${f.year > 2000 && newOut(f.year) ? html`<div class="callout al-in" role="status" data-testid="year-out"><span>${yearText(newOut(f.year))}</span></div>` : nothing}
      ${prev ? html`<label style="display:flex;gap:6px;align-items:center;margin-top:12px"><input type="checkbox" .checked=${f.copy} @change=${(e: Event) => { f.copy = (e.target as HTMLInputElement).checked; }}>
        ${prev.round}차 시험의 문항 구성·영역·배점·환산 비율 복사(커트라인 값·시행일은 비움)</label>` : nothing}
      <p class="note">문항 구성·배점·커트라인은 만든 뒤 [모의고사 설정]에서 입력합니다(칸마다 바로 저장).</p>
      ${f.err ? html`<div class="note" style="color:var(--bad)"><b>${f.err}</b></div>` : nothing}
    </div>
    <div class="df"><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" ?disabled=${f.busy} @click=${async () => {
        f.busy = true; redraw();
        const here = onlyHere(), b = { school_year: f.year, round: f.round, title: f.title, copy_from: f.copy && prev ? prev.id : null };
        try {
          const r = await api<{ id: number; about?: string[]; odd?: boolean }>("mockCreate", { ...b, ...keys.of(b) });
          keys.done(b);
          close();
          const moved = here(() => { M.year = f.year; go(app.ws, "mock", String(r.id), "settings"); }); // 다른 화면으로 갔으면 끌고 가지 않는다(틀109)
          const about = r.about?.length ? ` ${r.about.join(" ")}` : ""; // 앞 차수를 복사한 시험: 환산 만점이 몇 점인지. 200 이 아니거나 영역이 빈 문항이 있으면 닫을 때까지 둔다
          toast((moved ? `시험을 만들었습니다.${about ? "" : " 문항 구성을 입력하세요."}` : `${f.year}학년도 ${f.round}차 시험을 만들었습니다.${about ? "" : " 문항 구성은 [모의고사 설정]에서 입력하세요."}`) + about, "ok", { keep: !!r.odd });
          await loadList(app);
        } catch (e) { keys.lost(b, refused(e)); f.err = e instanceof ApiError && (e.code === "network" || e.code === "timeout") ? "" : errMsg(e); f.busy = false; redraw(); if (refused(e)) void loadList(app); } // 답을 못 받은 것은 창 위 붉은 줄('저장됐는지 알 수 없습니다')이 말한다 — 같은 뜻을 둘로 적지 않는다. 막힌 까닭(이미 있는 차수 등)이 목록에서도 보이게
      }}>만들기</button></div>`; }, { leave: savingLeave(() => f.busy), lock: () => f.busy });
}
