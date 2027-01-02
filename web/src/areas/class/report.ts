// 수업 › 평가 › 학생 리포트: 만든 리포트(고른 범위 · 고른 모의고사)마다 3쪽 리포트. 총평(고칠 수 있음)·평가 흐름·강점/보완·실전특강 평가 성적표·지원 가능 학교·과목별 성취·학습 태도·사후관리 한 줄·실행 계획.
// 참고사이트 '학생 리포트'와 같은 구성·문안(서버 lib/weekly_report.ts 가 계산, '모의고사' 말만 EV 로 — 문서 61). 인쇄(PDF 로 저장)는 브라우저 인쇄 창을 쓴다.
// 화면 = 학생 목록(반·리포트 = 조건 줄, 화면_기준 3-0). 이름을 누르면 출력물 보기 창(shared/ui/paper_viewer.ts, 화면_기준 4-8)에서 읽고 인쇄한다
//   (앞·뒤 학생 ← →, 인쇄, PDF로 저장 = 파일, 고치러 가기 = 총평 옆 창). 창 아래(인쇄 안 됨)에 그 학생의 작업공간 A 모의고사 성적(mockread.ts, 읽기만).
// 머리 주 단추 [고른 학생 인쇄](체크한 학생, 학생마다 새 쪽) · 보조 [반 전체 인쇄·PDF]. 총평은 줄의 [총평 고치기] 옆 창(공용 칸 저장 줄 log.ts cellSave — from · 충돌 창 · 담당 강사 403 안내 · 저장 표시).
// 종이 머리·꼬리 = 출력물 공용 틀(paper.ts). 학원 이름은 코드에 적지 않고 서버가 준 작업공간 이름(wsName — 공개 저장소 규칙).
// 주소: #/weiz/class/<학기>/report/<반 id>/<리포트 번호 | nov>[?o=<학생> — 보기 창, 뒤로 가기 = 닫기, 새로 고침·공유 = 같은 창]
// 리포트 = [리포트 만들기]로 고른 범위(0052 report_sets — 목록 · 만들기 창은 report_make.ts). 번호가 없는 주소는 목록이다. nov = 전에 저장한 11월 진단, 모의고사만으로 만든 리포트도 같은 두 쪽 종이를 쓴다
//   (모의고사 흐름 · 성적표 · 지원 가능 영재학교 · 실행 계획. 최종 종합점수 · 과목 막대 · 습관 · 조치 요약은 없음).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { live } from "lit-html/directives/live.js";
import { go, href, markQ, qChanged, withQ } from "../../shared/core/route";
import { errMsg, nw, openSheet, toast } from "../../shared/ui/ui";
import { kstDay } from "../../shared/core/kst";
import { failHere } from "../../shared/ui/net";
import { backToRow, closeViewer, openViewer, viewerKey, type ViewerSpec } from "../../shared/ui/paper_viewer";
import { type PaperMeta, paperSheet } from "../../shared/ui/paper";
import { savePapers } from "../../shared/ui/paper_pdf";
import type { App } from "../../shell/app";
import { can, wsName } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { frameBars, trendFromSeries } from "./charts";
import { ACT_WORD, carPaper, f1, MOCK_OFF, pvPaper, testWord } from "./evaltext";
import { cellSave, classLogButton, heldInv, dropKept, keptIn, keptNote, liveRaw, saveView } from "./log";
import { classes, className, dupName, mdText, S } from "./state";
import { kidCol, schoolTd } from "./kid_name";
import { type ColSort, colSorted, colTh } from "./col_sort";
import { classCond, condRow, EVC, setupGo } from "./cond";
import { tagDirty, weeklyDirty } from "./week_state";
import { mockFromScores } from "./mockread";
import { EV } from "../../shared/core/class_words";
import { oddBanner, ratioBanner } from "./ratio_bad";
import { grow } from "../../shared/ui/textbox";
import { viewTabs } from "./inner";
import { admTable, barsOf, flowFull, goodNone, habitRow, hasK, kName, kpiBox, kTitle, type KP, kRounds, kSeg, mockPages, noCutOf, NOV, novSheet, novWord, ourPick, type Rep, repClass, repName, type Resp } from "./report_paper";
import { ALL, type Draw, type Now, printAll, printReps, repJob } from "./report_out";
import { rangeText, reportListMain, setAt, setsErr, setsOf } from "./report_make";
import { freshNames } from "./out_ready";
import type { FreshSend } from "./send_extra";
import { SEL_FIT, type Send, sendsEdit, sendsTable } from "./syllabus";
import { stuHref } from "../../shared/core/sturoute";
import { cameBack, newSeen } from "../../shell/fresh";
import { E, extraAgain, extraLate, extraOk, extraReady, linesOf, loadExtra, PLAN_F, type PlanF, planOf } from "./report_extra";
import { changedCells, goneRows, openWas, twoWords, type Was, wasBand, wasHead, wasKey, wasSpec } from "./report_sent";
import { setsBack } from "./report_make";
import { clsSelect, firstReport, lostNote, reportClass } from "./kept_pick";

const R = { key: "", dirty: -1, tag: 0, data: null as Resp | null, err: "", sid: "", all: false, seq: 0, got: 0, wait: Promise.resolve(), again: () => Promise.resolve() };

const SEEN = newSeen();
const load = (app: App, key: string, classId: number, k: KP): Promise<void> => R.wait = read(app, key, classId, k);
async function read(app: App, key: string, classId: number, k: KP): Promise<void> {
  const same = R.key === key, my = ++R.seq; // 같은 반·차수를 다시 불러올 때는 지금 화면을 그대로 둔다
  R.key = key; R.dirty = weeklyDirty.n; R.tag = tagDirty.n; if (!same) R.data = null; R.err = ""; R.again = () => load(app, key, classId, k);
  try { const d = await api<Resp>("reportData", { term_id: S.termId, class_id: classId, k: k === NOV ? 0 : k || null }); if (my === R.seq) R.data = { ...d, students: d.students.map((s) => ({ ...s, name: dupName(s), plain: s.name })), sent_gone: d.sent_gone?.map((s) => ({ ...s, name: dupName(s) })) }; }
  catch (e) { if (my === R.seq) R.err = errMsg(e); }
  if (my === R.seq) R.got = my;
  app.redraw(); OPEN?.fresh();
}
/** 열린 [고치기] 옆 창의 총평: 앞 창(닫은 창)의 저장이 늦게 끝나도 지금 열린 창이 쥔 리포트를 고친다. fresh = 리포트를 새로 받으면 쓰는 중이 아닌 총평만 새 값으로 */
let OPEN: { key: string; r: Rep; fresh: () => void } | null = null;
/** 보기 창 ↔ 주소(?o=<학생>): 연 학생 · 이 화면에서 열었는지(닫을 때 뒤로 가기) · 닫은 뒤 돌아갈 줄 · 인쇄용으로 고른 학생 */
const V = { open: "", /** 보낸 때 것을 보는 중(?was=1) */ was: false, wasPushed: false, pushed: false, after: "", pick: new Set<string>(), pickKey: "", sort: { by: "name", desc: false } as ColSort };
/** 목록의 줄 차례(보기 창의 앞 · 다음 학생도 같은 차례). 리포트가 없는 학생은 늘 아래 */
function rowsOf(d: Resp): Resp["students"] {
  const rep = new Map(d.reports.map((r) => [r.student_id, r]));
  const val = (s: Resp["students"][number], by: string): string | number | null | undefined => { const r = rep.get(s.student_id);
    return by === "sent" ? E.sends.find((x) => x.student_id === s.student_id)?.sent_on : !r ? null : by === "avg" ? r.kpi[0]?.v : by === "sum" ? (r.summary.saved ? "고침" : "자동") : linesOf(s.student_id).length; };
  const L = colSorted(V.sort, d.students, val);
  return [...L.filter((s) => rep.has(s.student_id)), ...L.filter((s) => !rep.has(s.student_id))];
}
/** 인쇄할 리포트: 목록에 보이는 차례대로 */
const repsIn = (d: Resp): Rep[] => rowsOf(d).flatMap((s) => d.reports.find((r) => r.student_id === s.student_id) ?? []);
const reportHref = (app: App, cid: number, k: KP, o = "") => withQ(href(app.ws, "class", String(S.termId), "report", String(cid), ...kSeg(k)), { o });

/** 학생 하나의 종이(11월 진단 · 모의고사만의 리포트는 두 쪽) */
const draw: Draw = (app, r, cname, d) => d.nov ? novSheet(app, r, cname, d, planOf(r)) : sheet(app, r, cname, d);
/** 내보낼 때 쓸 지금 반의 리포트(report_out.ts) */
const nowOf = (app: App, was: string): Now => { const key = R.key, cname = () => className(Number(key.split(":")[1])) || was; return { kept: R, stale: () => R.dirty !== weeklyDirty.n, here: () => R.key === key && app.route.menu === "class" && app.route.parts[1] === "report", cname, draw }; };
const idsOf = (reps: Rep[]): string[] => reps.map((r) => r.student_id);

export function reportMain(app: App, cPart?: string, kPart?: string): TemplateResult {
  if (!kPart) return reportListMain(app);
  const kq: KP = kPart === "nov" ? NOV : Number(kPart) || 0;
  const cls = clsOf(app, kq), made = typeof kq === "number" ? setAt(app, kq) : undefined;
  const at = reportClass(cls, cPart, `${S.termId}:${kq}`, !!made);
  if (!at) return html`${head({ cond: classCond(app), title: "학생 리포트" })}<div class="content"><div class="empty">반이 없습니다.${setupGo(app, "반")}</div></div>`;
  const c = at.c, key = `${S.termId}:${c.id}:${kq}`;
  EVC.cls = c.id;
  if (cameBack(SEEN, "report")) R.dirty = -1, E.key = "", setsBack(); // 다시 열면 새로 받음(실행 계획 · 보낸 날도)
  const to = (cid: number, k: KP = 0) => go(app.ws, "class", String(S.termId), "report", String(cid), ...kSeg(k));
  if (at.why) { shutViewer(); return html`${head({ cond: classCond(app, { summary: c.name, lead: viewTabs(app, "report", "report"), body: condRow(clsSelect(cls, c, (id) => to(id, kq))) }), title: "학생 리포트" })}<div class="content">${lostNote(c, at.why)}</div>`; }
  if (R.key !== key || R.dirty !== weeklyDirty.n || R.tag !== tagDirty.n) void load(app, key, c.id, kq);
  if (R.data && R.key === key && hasK(R.data) && !extraOk(R.data.k) && E.key !== `${S.termId}:${R.data.k}`) void loadExtra(app, R.data.k);
  if (R.data && R.key === key) extraLate(app, R.data.k);
  const d = R.key === key ? R.data : null;
  if (V.pickKey !== key) { V.pickKey = key; V.pick.clear(); }
  if (qChanged("classReport", app.route.q)) V.open = app.route.q.o ?? "", V.was = app.route.q.was === "1";
  if (!V.open && V.after) { R.sid = V.after; V.after = ""; }
  // 반이 바뀌어 없는 학생일 때만 첫 학생으로(목록에서 마지막에 본 줄 표시용)
  if (d && !d.students.some((s) => s.student_id === R.sid)) R.sid = d.reports[0]?.student_id ?? d.students[0]?.student_id ?? "";
  // 반 · 차수 = 무엇을 볼지(조건 줄). 학생은 목록에서 고른다(줄을 누르면 보기 창)
  const more = cf(html`<a class="btn sm" href=${href(app.ws, "class", String(S.termId), "report")}>만든 리포트 목록</a>`);
  const summary = [c.name, d && hasK(d) ? kTitle(d) : ""].filter(Boolean).join(" · ");
  const reload = () => { R.dirty = -1; app.redraw(); };
  const picked = d ? repsIn(d).filter((r) => V.pick.has(r.student_id)) : [];
  if (d) syncViewer(app, d, c.name);
  return html`${head({ cond: classCond(app, { summary, lead: viewTabs(app, "report", "report"), body: condRow(html`${clsSelect(cls, c, (id) => to(id, kq))}${more}`) }), title: "학생 리포트", save: saveView(app, "report"), chips: d?.set ? html`<span class="hfacts">${`${repName(d.set.name)} · ${rangeText(d.set)}`}</span>` : d?.nov ? html`<span class="hfacts">${`새학기 전 ${d.title ?? ""} ${EV}`}</span>` : undefined,
    primary: d?.reports.length ? html`<button class="btn pri" ?disabled=${!picked.length} title="체크한 학생 리포트를 한 번에 인쇄(학생마다 새 쪽, 인쇄 창에서 PDF로 저장도 됨)"
      @click=${() => printReps(app, nowOf(app, c.name), idsOf(picked))}>고른 학생 인쇄${picked.length ? ` (${picked.length}명)` : ""}</button>` : undefined,
    actions: html`${classLogButton(app, "report", reload, { extra: c.name })}${d?.reports.length ? html`<button class="btn" @click=${() => printReps(app, nowOf(app, c.name), idsOf(repsIn(d)))}>반 전체 인쇄${` (${d.reports.length}명)`}</button>` : nothing}${made && made.classes.length > 1 ? html`<button class="btn" ?disabled=${ALL.busy} @click=${() => void printAll(app, made, draw)}>${ALL.busy ? "모으는 중…" : `리포트 전체 인쇄 (${made.n}명)`}</button>` : nothing}` })}
  <div class="content">${R.err ? failHere(R.err, () => { R.key = ""; R.err = ""; app.redraw(); }) : !d ? html`<div class="loading">계산 중…</div>` : body(app, d, c.id, kq)}</div>`;
}

/** 고를 수 있는 반: 만든 리포트면 그 리포트를 받는 학생이 있는 반만 */
const clsOf = (app: App, k: KP) => { const s = typeof k === "number" ? setAt(app, k) : undefined, all = classes(); return s?.classes.length ? all.filter((c) => s.classes.some((x) => x.id === c.id)) : all; };

/** 보던 반이 빠져 알림만 보일 때: 열려 있던 그 반 학생의 보기 창도 닫는다 */
const shutViewer = (): void => queueMicrotask(() => { if (viewerKey()) closeViewer(); });
/** 보기 창 열고 닫기(주소 o 와 맞춤). 그리는 중에는 창을 열지 않게 다음 틈에 */
function syncViewer(app: App, d: Resp, cname: string): void {
  const rep = V.open && !V.was ? d.reports.find((r) => r.student_id === V.open) : undefined;
  queueMicrotask(() => {
    const want = V.open ? V.was ? wasKey(V.open) : V.open : "", cur = viewerKey(), p = V.pushed;
    if (cur && cur.startsWith("was:") !== V.was) { closeViewer(); V.pushed = p; } // 지금 것 ↔ 보낸 때 것은 다른 창(제목 · 단추)
    if (V.was && V.open) openViewer(wasSpec(V, app, d.k, (r, cn, x, was) => x.nov ? novSheet(app, r, cn, x, r.plan, was) : sheet(app, r, cn, x, was)), want);
    else if (rep) openViewer(viewerSpec(app, d, cname), rep.student_id);
    else if (viewerKey()) closeViewer();
  });
}
/** 보기 창이 그린 자료의 번호: 점수(d) · 실행 계획(E.plans)을 새로 받으면 달라진다 */
const VER = { d: null as Resp | null, p: E.plans, n: 0 };
const verOf = (d: Resp): string => { if (VER.d !== d || VER.p !== E.plans) { VER.d = d; VER.p = E.plans; VER.n++; } return String(VER.n); };
function viewerSpec(app: App, d: Resp, cname: string): ViewerSpec {
  const repOf = (sid: string) => d.reports.find((r) => r.student_id === sid);
  const ed = can(app, "scores_weekly", "editor");
  return {
    title: "학생 리포트", ver: verOf(d),
    list: () => rowsOf(d).filter((s) => repOf(s.student_id)).map((s) => ({ key: s.student_id, label: s.name })),
    load: (sid) => { const r = repOf(sid); if (!r) throw new Error(`${EV} 성적이 없어 리포트가 없습니다.`); return html`${d.sent_changed?.includes(sid) ? wasBand(openWas(V, app, sid)) : nothing}${d.nov ? novSheet(app, r, cname, d, planOf(r)) : sheet(app, r, cname, d)}`; },
    print: (sid) => { const r = repOf(sid); return r ? printReps(app, nowOf(app, cname), [sid]) : undefined; },
    pdf: async (sid) => { const r = repOf(sid), j = r ? await repJob(app, nowOf(app, cname), [sid], "저장") : null; if (j) await savePapers(j); },
    editName: WRITE,
    // 총평·계획 쓰기 = 총평 옆 창(리포트에서 사람이 쓰는 칸은 총평뿐 — 점수는 성적 입력에서). 연 기록을 되돌린 뒤에 연다(옆 창은 주소가 바뀌면 닫힘)
    edit: ed ? (sid) => {
      const r = repOf(sid), pushed = V.pushed;
      V.pushed = false; closeViewer(); V.open = "";
      if (!r) return;
      const edit = () => summaryEditor(app, r, d.k, kTitle(d));
      if (pushed) { addEventListener("hashchange", edit, { once: true }); history.back(); } else { markQ("classReport", {}); app.redraw(); edit(); }
    } : undefined,
    below: (sid) => { const s = d.students.find((x) => x.student_id === sid); return s ? html`<div class="card"><div class="cb">${mockFromScores(app, s.student_id, s.name)}</div></div>` : html``; },
    moved: (sid) => { V.open = sid; R.sid = sid; markQ("classReport", { o: sid }); },
    onClose: (sid, byUser) => {
      V.after = sid;
      if (byUser && V.pushed) history.back(); // 연 기록을 되돌려 주소가 목록으로(o 없음)
      else if (byUser) { V.open = ""; markQ("classReport", {}); app.redraw(); }
      V.pushed = false;
      backToRow(`tr[data-stu="${CSS.escape(sid)}"]`);
    },
  };
}

/** 리포트가 셈한 마지막 날('11-14') = 그 기간 마지막 시험 날, 아직 안 온 날이면 오늘(서버 evalData 의 기준일과 같음). 평가 화면은 오늘까지라 같은 학생 점수가 다를 수 있음 */
const countDay = (upto: string): string => { const t = kstDay(new Date()); return (upto && upto < t ? upto : t).slice(5); };

/** 그 번호의 리포트가 없음(삭제했거나 옛 주소) */
const goneCard = (app: App): TemplateResult => html`<div class="card"><div class="empty" data-testid="rp-gone">이 리포트는 없습니다. 삭제됐거나 주소가 바뀌었습니다. <a href=${href(app.ws, "class", String(S.termId), "report")}>만든 리포트 목록</a>에서 다시 고르세요.</div></div>`;
const real = (d: Resp): boolean => hasK(d) && (!!d.set || !!d.saved);

const WRITE = "총평·계획 쓰기", MEAN = `넣은 ${EV} 평균`;
function body(app: App, d: Resp, cid: number, kq: KP): TemplateResult {
  if (!real(d)) return goneCard(app);
  const k = d.k, kn = kTitle(d);
  const ed = can(app, "scores_weekly", "editor"), stuOk = can(app, "students", "viewer");
  if (!d.students.length && !d.sent_gone?.length) return html`<div class="card"><div class="empty">이 반에 수강생이 없습니다.${can(app, "class", "editor") ? html` <a href=${href(app.ws, "class", String(S.termId), "roster")}>학생·반편성</a>에서 반에 넣습니다.` : nothing}</div></div>`;
  const open = (sid: string) => { V.open = sid; V.pushed = true; location.hash = reportHref(app, cid, kq, sid); };
  const toggle = (sid: string, on: boolean) => { if (on) V.pick.add(sid); else V.pick.delete(sid); app.redraw(); };
  const mean = d.odd_rounds?.length ? MEAN : `${MEAN}(200점)`, allOn = d.reports.length > 0 && d.reports.every((r) => V.pick.has(r.student_id));
  const th = (by: string, label: string) => colTh(V.sort, by, label, app.redraw, "", by === "avg"); // 평균은 높은 것부터
  return html`${ratioBanner(d.bad_rounds)}${oddBanner(d.odd_rounds)}  <div class="card"><div class="tbox"><table class="t rp-list" aria-label="학생 리포트 목록">
    <thead><tr><th class="c" style="width:64px;text-align:center"><input type="checkbox" aria-label="모두 고르기" .checked=${allOn} ?disabled=${!d.reports.length}
        @change=${(e: Event) => { const on = (e.target as HTMLInputElement).checked; for (const r of d.reports) toggle(r.student_id, on); }}></th>
      ${th("name", "학생")}${th("school", "학교")}<th>리포트</th>${th("avg", mean)}${th("sum", "총평")}${th("plan", "실행 계획")}${th("sent", "보낸 날")}${wasHead(d)}${ed ? html`<th>${WRITE}</th>` : nothing}</tr></thead>
    <tbody>${rowsOf(d).map((s) => { const r = d.reports.find((x) => x.student_id === s.student_id);
      const got = extraOk(d.k), n = linesOf(s.student_id).length, sent = E.sends.find((x) => x.student_id === s.student_id)?.sent_on;
      return html`<tr data-stu=${s.student_id} class=${s.student_id === R.sid ? "pick" : ""}>
        <td class="c">${r ? html`<input type="checkbox" aria-label=${`${s.name} 고르기`} .checked=${V.pick.has(s.student_id)} @change=${(e: Event) => toggle(s.student_id, (e.target as HTMLInputElement).checked)}>` : "-"}</td>
        <td class="nw">${kidCol(s, stuOk ? stuHref(app.ws, "class", s.student_id) : null)}</td>${schoolTd(s.student_id)}<td class="det">${r ? html`<button class="lnk pv-open" aria-label=${`${s.name} 리포트 보기`} @click=${() => open(s.student_id)}>리포트 보기</button>` : "-"}</td>
        <td class="num">${r ? f1(r.kpi[0]?.v ?? null) : s.none === "ratio" ? "환산 점수 없음" : s.none === "absent" ? `${EV} 안 봄` : d.nov && !d.set ? `11월 ${EV} 안 봄` : d.set && !d.mockCount ? "수업 기록 없음" : `${EV} 점수 없음`}</td>
        <td>${r ? nw(r.summary.saved ? "직접 씀" : "자동 글") : "-"}</td>
        <td>${!r ? "-" : got ? html`${nw("3줄 가운데")} ${nw(`${n}줄 씀`)}` : "…"}</td>
        <td>${sent ? nw(sent) : !r ? "-" : got ? "안 보냄" : "…"}</td>${changedCells(V, app, d, s)}
        ${ed ? html`<td>${r ? html`<button class="btn sm" aria-label=${`${s.name} ${WRITE}`} @click=${() => summaryEditor(app, r, k, kn)}>${twoWords("총평·계획", "쓰기")}</button>` : "-"}</td>` : nothing}</tr>`; })}
      ${goneRows(V, app, d, ed)}</tbody>
  </table></div>
    <p class="note" style="margin:0;padding:var(--sp-2) var(--sp-3)" data-testid="rep-mean">${mean}: 수학과 과학 점수를 그 시험의 환산 비율(처음 값 수학 60% + 과학 40%)로 바꾼 점수의 평균입니다.</p></div>`;
}

/** 고치기 옆 창의 쓰던 글: 다른 칸의 저장이 끝나 창을 다시 그려도 쓰는 중 · 보내는 중 · 못 보낸 글을 저장된 값으로 되돌리지 않는다(저장 걷기 12-23).
 *  dirty = 바꿈(change)으로 아직 보내지 않은 글이 있는가(닫을 때 물음) */
function typing() {
  const T = new Map<string, string>(), un = new Map<string, string>(), base = new Map<string, string>(); // base = 쓰기 시작할 때 저장되어 있던 글
  const forget = (key: string) => { T.delete(key); un.delete(key); base.delete(key); };
  const shown = (key: string, saved: string) => liveRaw(key) ?? saved;
  return {
    forget, has: (key: string): boolean => T.has(key),
    /** empty = 못 보낸 값이 빈 글일 때 보일 글(총평은 비우면 자동 문안) */
    value: (key: string, saved: string, empty = ""): string => T.get(key) ?? (shown(key, saved) || empty),
    input: (key: string, saved: string) => (e: Event) => { const v = (e.target as HTMLTextAreaElement).value; T.set(key, v); un.set(key, shown(key, saved)); if (!base.has(key)) base.set(key, saved); },
    /** 쓰기 시작할 때 저장되어 있던 글: 치는 사이 새로 받은 다른 분의 글을 '고치기 전 값'으로 보내면 묻지 않고 덮는다 */
    seen: (key: string, saved: string): string => base.get(key) ?? saved,
    blur: (key: string, saved: string) => () => { if (T.get(key) === shown(key, saved)) forget(key); },
    sent: (key: string) => { un.delete(key); base.delete(key); },
    done: (key: string, v: string) => { if (T.get(key) === v) T.delete(key); },
    dirty: (): boolean => [...un].some(([key, saved]) => T.get(key) !== saved),
  };
}

/** 총평 고치기(옆 창): 칸을 바꾸면 바로 저장(공용 칸 저장 줄 — from · 충돌 창 · 담당 강사 403 안내 · 저장 표시) */
function summaryEditor(app: App, r: Rep, k: number, kn: string): void {
  const key = `report:${S.termId}:${r.student_id}:${k}`;
  const T = typing(), mine = [key, `rplan:${S.termId}:${r.student_id}:${k}:`]; // 칸에 쓰는 중인 글(총평 · 실행 계획) · 이 창의 칸들
  /** 저장된 총평을 이 창과 지금 열린 창에 넣는다(닫은 창의 저장이 늦게 끝날 수 있다) */
  const put = (t: string) => { for (const x of new Set([r, ...(OPEN?.key === key ? [OPEN.r] : [])])) { x.summary.text = t || x.summary.auto; x.summary.saved = !!t; } };
  // 총평 칸 저장. from = 보던 저장본(저장본이 없으면 "" — 자동 문안은 저장본이 아님). 빈 글 = 저장본을 지워 자동 문안으로
  const save = (text: string, reset = false): void => {
    const redraw = () => E.sheet?.();
    const body = reset ? "" : text;
    void cellSave({
      app, screen: "report", key, label: `${r.name} ${kn} 총평`, raw: body, before: r.summary.saved ? r.summary.text : "",
      put: async (from, at) => {
        const x = await api<{ saved: boolean; body?: string; conflict?: boolean }>("reportTextSave", { term_id: at.term, student_id: r.student_id, k, body, from: from ?? "" });
        if (x.conflict) return { conflict: x.body ?? "" };
        weeklyDirty.n++; // 다시 불러와 '저장된 총평' 표시와 문안을 서버 값으로
        put(x.body ?? body); redraw(); // 옆 창은 연 때의 리포트를 쥐고 있어 바로 고쳐 다시 그림
        if (reset) toast("처음 글로 되돌렸습니다.", "ok");
        return { value: x.body ?? body };
      },
      show: (v) => { const t = String(v ?? ""); return !t ? "처음 글" : t.length > 60 ? `${t.slice(0, 60)}…` : t; },
      set: (v) => { put(String(v ?? "")); redraw(); },
      ok: () => { T.done(key, body); redraw(); },
      // 3000자 넘으면 보내지 않고 알림. 칸의 글은 그대로 두어 줄여서 다시 저장할 수 있게(서버도 거절) — 줄여 저장하면 그 알림도 접힌다(log.ts cellSave)
      check: (v) => (v.trim().length > 3000 ? `총평은 3000자까지 쓸 수 있습니다. 지금 ${v.trim().length}자입니다. 줄여 주세요.` : ""),
      keep: !reset, noted: () => OPEN?.key === key, drop: () => { T.done(key, body); weeklyDirty.n++; app.redraw(); redraw(); }, // 서버가 막음(담당 강사의 남의 반 학생 등) → 서버 값으로 다시 읽음. 쓴 글은 칸에 남긴다(log.ts keep)
    }).then(redraw); // 보관 중이면 창의 칸에도 빨간 바깥선(옆 창은 app.redraw 로 다시 그려지지 않음)
  };
  const who = R.data?.students.find((s) => s.student_id === r.student_id)?.name ?? r.name; // 창 제목은 같은 이름을 가른 이름으로(종이의 이름은 그대로)
  const h = openSheet(`${who} ${kn} ${WRITE}`, (_close, redraw) => html`<div class="db"><div class="rp-sum">
      <textarea ${grow()} aria-label="총평" aria-invalid=${heldInv(key)} .value=${live(T.value(key, r.summary.text, r.summary.auto))} @input=${T.input(key, r.summary.text)} @blur=${T.blur(key, r.summary.text)}
        @change=${(e: Event) => { save((e.target as HTMLTextAreaElement).value); T.sent(key); }}></textarea>${keptNote(key)}
      <div class="rp-tools"><span class="note">${r.summary.saved ? "저장된 총평 · 고치면 바로 저장" : "처음 글 · 고치면 바로 저장"}</span>
        <button class="btn sm" @click=${() => { T.forget(key); save("", true); }}>처음 글로 되돌리기</button></div></div>
      <p class="note">리포트 1쪽 맨 위 총평 칸에 들어갑니다. 비우고 저장하면 처음 글로 돌아갑니다.</p>
      ${planEditor(app, r, k, T, redraw)}</div>`,
    { subtitle: () => `${who} · ${kn}`, dirty: () => T.dirty() || keptIn(...mine), onClose: () => { dropKept(...mine); if (OPEN?.r === r) OPEN = null; app.redraw(); }, leave: null }); // 칸 저장 실패는 창 없이도 알림·저장 표시로 보임(dialog.ts leave 주석) — 학생 상세(dash)와 같게
  E.sheet = h.redraw;
  OPEN = { key, r, fresh: () => {
    const n = R.data?.k === k && key === `report:${S.termId}:${r.student_id}:${k}` ? R.data.reports.find((x) => x.student_id === r.student_id) : undefined;
    if (n && !T.has(key) && liveRaw(key) === undefined) { r.summary = { ...n.summary }; h.redraw(); }
  } };
  if (!extraOk(k)) void extraReady(app, k).then(h.redraw); // 창은 app.redraw 로 다시 그려지지 않는다 — 계획이 창보다 늦게 오면 적어 둔 칸이 빈칸으로 남았다
}

function sheet(app: App, r: Rep, cname: string, d: Resp, was?: Was): TemplateResult {
  const rl = kRounds(d), kn = repName(kName(d)), at = d.set?.label ?? "", what = [at && mdText(at), rl ? `${EV} ${rl}회` : ""].filter(Boolean).join(" · ");
  const term = was?.term ?? S.meta?.terms.find((t) => t.id === S.termId)?.name ?? "", course = was?.course ?? S.meta?.courses.find((x) => x.id === S.courseId)?.name ?? "";
  const org = wsName(app); // 학원 이름은 서버가 준 작업공간 이름(코드에 적지 않음)
  // 머리·꼬리 = 출력물 공용 틀(shared/ui/paper.ts): 출력물 로고 · 기관 이름 · 제목 · 한 줄 정보 / 만든 날 · 쪽 · 작업공간 이름
  const meta: PaperMeta = { ws: app.ws, org, title: "학습 성취 분석 리포트", info: `${course}${at ? "" : ` · ${term}`} · ${kn} (${what}) · ${r.name}` };
  const MT = mockPages(r.mock, undefined, r.mockGap), page = (n: number, inner: TemplateResult) => paperSheet(meta, inner, { page: n, pages: 3 + MT.more.length, cls: "rp-page" });
  const h = r.habit!, noCut = noCutOf(r, d.cut);
  return html`<div class="rp-sheet">
  ${page(1, html`
    <div class="rp-id"><span class="namebox">${r.name}</span><span class="pill t">${repClass(r, cname)}</span>
      <span class="pill">${at ? nothing : `${term} · `}<span class="nw">${kn}</span> <span class="nw">(${what})</span></span>${r.hope1 ? html`<span class="pill">1지망 ${r.hope1}</span>` : nothing}${r.hope2 ? html`<span class="pill">2지망 ${r.hope2}</span>` : nothing}</div>
    <div class="rp-sum"><p>${r.summary.text}</p>
      <div class="rp-kpi">${r.kpi.map((x) => html`<div>${kpiBox(x, x.l.startsWith(EV) ? "본 회차 반 평균" : "반 평균")}${x.l === "최종 종합점수" && d.win ? html`<small data-testid="rp-upto">${at ? `${mdText(at)} 기록으로 계산` : `${countDay(d.win.upto)} 까지`}</small>${d.mock_off ? html`<small data-testid="rp-mockoff">${MOCK_OFF}</small>` : nothing}` : nothing}</div>`)}</div></div>
    <h3 class="rp-h"><span class="dot">1</span>${EV} 흐름 <small>${flowFull(r)} · 학생 / 반 평균 / 1지망 합격 안전선${at ? "" : " · 연한 칸이 이번 기간"}</small></h3>
    <div class="rp-card">${trendFromSeries(r.name, r.chart)}</div>
    <div class="rp-call"><b>이 차트에서 보이는 것</b>${r.chartNote}</div>
    <div class="two rp-two"><div class="rp-box g"><b>이번 기간 강점</b><ul>${r.good.length ? r.good.map((x) => html`<li>${x}</li>`) : html`<li>${goodNone(r)}</li>`}</ul></div>
      <div class="rp-box b"><b>보완할 점</b><ul>${r.bad.length ? r.bad.map((x) => html`<li>${x}</li>`) : html`<li>반 평균보다 크게 낮은 항목 없음</li>`}</ul></div></div>
    <p class="note rp-avg"><b>본 회차 반 평균</b>(위 숫자 칸) = 이번 기간에 이 학생이 본 회차마다의 반 평균을 다시 평균한 값 · 강점 · 보완할 점의 <b>반 평균</b> = ${at ? "이 범위의 기록과 넣은 회차로" : "학기 첫 회차부터 이 기간 끝 회차까지"} 학생마다 낸 평균을 반 학생들끼리 평균한 값</p>
  `)}
  ${page(2, html`
    <h3 class="rp-h"><span class="dot">2</span>${EV} 성적표 <small>${rl ? `${rl}회 · ` : ""}과목별 원점수 · 평균 · 상위 %${MT.next}</small></h3>
    ${MT.first}
    <h3 class="rp-h"><span class="dot">3</span>지원 가능 영재학교 <small>최근 ${EV} 3개 회차${ourPick(r, noCut)}</small></h3>
    ${admTable(r, noCut)}
    ${r.rec ? html`<p class="note">커트라인은 합격 안전선(합격률 80% 이상)입니다. 안전선에 못 미쳐도 합격할 수 있습니다. ${pvPaper(r.adm)}</p>` : nothing}
    <h3 class="rp-h"><span class="dot">4</span>과목별 성취 <small>과목 종합점수 · 학생 / 반 평균</small></h3>
    <div class="rp-card fill">${frameBars(barsOf(r))}</div>
  `)}
  ${MT.more.map((x, i) => page(3 + i, x))}
  ${page(3 + MT.more.length, html`
    <h3 class="rp-h"><span class="dot">5</span>학습 태도 · 과제</h3>
    <div class="tbox"><table class="t rp-t"><thead><tr><th>출결 점수</th><th>과제 평균</th><th>${ACT_WORD}</th><th>${testWord(d)}</th><th>오답노트 미흡</th><th>이론노트 미흡</th></tr></thead>
      <tbody>${habitRow(h)}</tbody></table></div>
    ${r.carried?.length ? html`<p class="note" data-testid="rp-carried"><b>옮겨 온 횟수</b>(날짜 없이 횟수만 옮긴 지난 기록 · 점수에 들어 있음): ${r.carried.map((c) => `${c.name} ${carPaper(c)}`).join(" / ")}</p>` : nothing}
    ${r.notes?.length ? html`<p class="note" data-testid="rp-notes">${r.notes.join(" ")}</p>` : nothing}
    ${r.care ? html`<div class="rp-care"><b>학원 사후관리</b><span>${mdText(r.care)}</span></div>` : nothing}
    <h3 class="rp-h"><span class="dot">6</span>다음 리포트까지 실행 계획 <small>학원에서 할 일 · 가정에서 함께해 주실 일</small></h3>
    <div class="rp-plan">${(was ? r.plan : planOf(r)).map((x, i) => html`<div class="pl"><span class="pn">${i + 1}</span><div class="pt"><b>${x.t}</b><span class="pill ${x.tag === "학원" ? "t" : ""}">${x.tag}</span></div>
      <div class="pd"><p><b>학원</b>${x.a}</p><p><b>가정</b>${x.h}</p></div><div class="pg"><span>목표</span>${x.goal}</div></div>`)}</div>
  `)}</div>`;
}

/** 보낸 날 적기에서 볼 리포트 고르기(이 학기에 저장된 것 · 전에 저장한 기간) */
function setSelect(L: NonNullable<ReturnType<typeof setsOf>>, k: KP, on: (k: KP) => void): TemplateResult {
  const xs: [string, string][] = [...L.sets.filter((s) => s.term_id === S.termId).map((s): [string, string] => [String(s.no), `${s.name} · ${rangeText(s)}`]), ...L.old.map((o): [string, string] => [o.no ? String(o.no) : "nov", novWord(o.name)])];
  if (!xs.some(([v]) => v === String(k))) xs.push([String(k), "없는 리포트"]);
  return cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="리포트" @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value; on(v === "nov" ? NOV : Number(v)); }}>
    ${xs.map(([v, t]) => html`<option value=${v} .selected=${live(v === String(k))}>${t}</option>`)}</select>`);
}

/** 안내 문구 틀에 넣을 것(학생마다 다른 이름 · 반은 표가 넣음) */
const guideOf = (d: Resp, tpl: string): FreshSend["guide"] => ({ tpl, 리포트: kName(d), 범위: d.set ? rangeText(d.set) : d.nov ? kName(d) : `모의 ${kRounds(d)}회` });
/** [글 복사]를 누를 때 이 학생의 이름 · 반 · 안내 문구를 새로 받는다(틀395). 화면의 것과 다르면 표도 새로 받는다 */
async function freshSend(app: App, d: Resp, cls: number, k: KP, sid: string): Promise<FreshSend | null> {
  const term_id = S.termId, [, n, x] = await Promise.all([freshNames(), api<Resp>("reportData", { term_id, class_id: cls, k: k === NOV ? 0 : k || null }), api<{ guide: string; sends: Send[] }>("reportExtra", { term_id, k: d.k })]);
  const kid = n.students.find((s) => s.student_id === sid), was = d.students.find((s) => s.student_id === sid), own = (L: Send[]): string | null => L.find((s) => s.student_id === sid)?.guide ?? null;
  if (S.termId === term_id && (kid?.name !== was?.plain || x.guide !== E.guide || own(x.sends) !== own(E.sends))) { R.dirty = -1; extraAgain(app, term_id); app.redraw(); }
  return kid && n.reports.some((r) => r.student_id === sid) ? { plain: kid.name, sci_class_id: kid.sci_class_id, own: own(x.sends), guide: guideOf(n, x.guide) } : null;
}

/** 학생 리포트 › 발송 기록(보기 탭): 반 · 차수마다 학생별 보낸 날 · 보낸 사람 · 메모(칸 하나씩 저장 — 안내장 발송 기록과 같은 표) */
export function reportSendMain(app: App, cPart?: string, kPart?: string): TemplateResult {
  const back = cameBack(SEEN, "send");
  if (back) R.dirty = -1, E.key = "", setsBack(); // 다시 열면 새로 받음(실행 계획 · 보낸 날도)
  const L = setsOf(app), kq: KP = kPart === "nov" ? NOV : Number(kPart) || firstReport(L?.sets, back);
  const cls = clsOf(app, kq), at = reportClass(cls, cPart, `${S.termId}:${kq}`, typeof kq === "number" && !!setAt(app, kq)), c = at?.c;
  const hd0 = (body?: TemplateResult, summary = "") => head({ cond: classCond(app, { summary, lead: viewTabs(app, "report", "reportsend"), body }), title: "학생 리포트", save: saveView(app, "plan", sendsEdit(app)) }); // 발송 기록 칸 저장 권한(sendsTable 과 같게)
  if (!c) return html`${hd0()}<div class="content"><div class="empty">반이 없습니다.${setupGo(app, "반")}</div></div>`;
  const lerr = setsErr(app);
  if (lerr || !L) return html`${hd0()}<div class="content">${lerr ?? html`<div class="loading">불러오는 중…</div>`}</div>`;
  if (!kq) return html`${hd0()}<div class="content"><div class="card"><div class="empty" data-testid="rp-none">이 학기에 만든 리포트가 없습니다. <a href=${href(app.ws, "class", String(S.termId), "report")}>학생 리포트</a>에서 리포트를 만들면 보낸 날을 적을 수 있습니다.</div></div></div>`;
  EVC.cls = c.id;
  const key = `${S.termId}:${c.id}:${kq}`;
  const to = (cid: number, k: KP = 0) => go(app.ws, "class", String(S.termId), "reportsend", String(cid), ...kSeg(k));
  if (at?.why) return html`${hd0(condRow(html`${clsSelect(cls, c, (id) => to(id, kq))}${setSelect(L, kq, (k) => to(c.id, k))}`), c.name)}<div class="content">${lostNote(c, at.why)}</div>`;
  if (R.key !== key || R.dirty !== weeklyDirty.n || R.tag !== tagDirty.n) void load(app, key, c.id, kq);
  const d = R.key === key ? R.data : null;
  if (d && hasK(d) && E.key !== `${S.termId}:${d.k}`) void loadExtra(app, d.k);
  if (d) extraLate(app, d.k);
  const body = condRow(html`${clsSelect(cls, c, (id) => to(id, kq))}${setSelect(L, kq, (k) => to(c.id, k))}${E.sends && d && hasK(d) ? sentNote(d) : nothing}`);
  const hd = hd0(body, [c.name, d && hasK(d) ? kTitle(d) : ""].filter(Boolean).join(" · "));
  if (R.err) return html`${hd}<div class="content">${failHere(R.err, () => { R.key = ""; R.err = ""; app.redraw(); })}</div>`;
  if (d && hasK(d) && E.err) return html`${hd}<div class="content">${failHere(E.err, () => { void loadExtra(app, d.k); app.redraw(); })}</div>`;
  if (!d || (hasK(d) && !extraOk(d.k))) return html`${hd}<div class="loading">불러오는 중…</div>`;
  if (!real(d)) return html`${hd}<div class="content">${goneCard(app)}</div>`;
  return html`${hd}<div class="content">${sendsTable(app, { kind: "report", k: d.k, cls: c.id, sends: E.sends, kids: d.students, none: (sid) => !d.reports.some((r) => r.student_id === sid), guide: guideOf(d, E.guide), fresh: (sid) => freshSend(app, d, c.id, kq, sid) })}</div>`;
}

/** 고치기 옆 창의 실행 계획(3줄 × 제목 · 학원 · 가정 · 목표). 칸을 옮기면 그 칸만 저장. 빈 칸은 종이에 자동 문안이 그대로 나간다 */
function planEditor(app: App, r: Rep, k: number, T: ReturnType<typeof typing>, redraw: () => void): TemplateResult {
  const auto = r.plan;
  const val = (line: number, f: PlanF) => E.plans.find((p) => p.student_id === r.student_id && p.line === line)?.[f] ?? "";
  const sheetKey = `report:${S.termId}:${r.student_id}:${k}`; // 이 칸들이 놓인 고치기 창
  const mine = `${S.termId}:${k}`; // 이 창을 연 학기 · 차수
  const put = (line: number, f: PlanF, v: string) => {
    if (E.key !== mine) return; // 다른 학기 · 차수로 옮긴 뒤 끝난 저장이 그쪽 계획에 섞이지 않게
    const cur = E.plans.find((p) => p.student_id === r.student_id && p.line === line);
    if (cur) cur[f] = v; else E.plans.push({ student_id: r.student_id, line, title: "", academy: "", home: "", goal: "", ver: 0, [f]: v });
    E.plans = E.plans.filter((p) => p.title || p.academy || p.home || p.goal); E.sheet?.(); // 닫은 창의 저장이 늦게 끝나도 지금 열린 창에 보이게
  };
  const autoOf = (line: number, f: PlanF) => { const a = auto[line - 1]; return a ? (f === "title" ? a.t : f === "academy" ? a.a : f === "home" ? a.h : a.goal) : ""; };
  const keyOf = (line: number, f: PlanF) => `rplan:${S.termId}:${r.student_id}:${k}:${line}:${f}`;
  const save = (line: number, f: PlanF, label: string, v: string, before: string) => void cellSave({
    app, screen: "report", key: keyOf(line, f), label: `${r.name} 실행 계획 ${line} ${label}`, raw: v, before,
    put: async (from, at) => {
      const x = await api<{ conflict?: boolean; value: unknown }>("reportPlanSave", { term_id: at.term, student_id: r.student_id, k, line, field: f, value: v, from: String(from ?? "") });
      if (x.conflict) return { conflict: x.value };
      put(line, f, String(x.value ?? "")); if (E.sends.some((s) => s.student_id === r.student_id && s.sent_on)) weeklyDirty.n++; app.redraw(); // 보낸 학생이면 '보낸 뒤 달라짐'을 다시 받는다
      return { value: x.value };
    },
    show: (x) => String(x ?? "") || "(빈칸)",
    set: (x) => put(line, f, String(x ?? "")),
    ok: () => { T.done(keyOf(line, f), v); E.sheet?.(); },
    keep: true, noted: () => OPEN?.key === sheetKey, drop: () => { T.done(keyOf(line, f), v); E.sheet?.(); }, again: (at) => extraAgain(app, at.term),
  }).then(() => E.sheet?.()); // 닫은 창의 저장이어도 지금 열린 창을 다시 그림
  const hd = html`<h3 style="margin:var(--sp-5) 0 var(--sp-2)">실행 계획</h3>`;
  if (!extraOk(k)) return html`${hd}${E.err ? failHere(E.err, () => { void extraReady(app, k).then(redraw); redraw(); }) : html`<div class="loading">불러오는 중…</div>`}`;
  return html`${hd}
    <p class="note">비운 칸은 리포트에 처음 글이 나갑니다(흐린 글).</p>
    ${[1, 2, 3].map((line) => html`<fieldset class="card" style="padding:var(--sp-3);margin-bottom:var(--sp-3)"><legend class="note">${`${line}줄`}</legend><div class="form">
      ${PLAN_F.map(([f, label]) => { const v = val(line, f), key = keyOf(line, f); return html`<label class="fld full"><span>${label}</span>
        <textarea ${grow()} aria-label=${`실행 계획 ${line} ${label}`} aria-invalid=${heldInv(key)} placeholder=${autoOf(line, f)} .value=${live(T.value(key, v))}
          @input=${T.input(key, v)} @blur=${T.blur(key, v)} @change=${(e: Event) => { const was = T.seen(key, v); T.sent(key); save(line, f, label, (e.target as HTMLTextAreaElement).value, was); }}></textarea>${keptNote(key)}</label>`; })}
    </div></fieldset>`)}`;
}

/** 조건 줄 끝 작은 글: 보낸 학생 수(이 반 · 이 차수) */
function sentNote(d: Resp): TemplateResult {
  const on = new Set(E.sends.filter((x) => x.sent_on).map((x) => x.student_id)), sent = d.students.filter((s) => on.has(s.student_id)).length, n = d.students.filter((s) => on.has(s.student_id) || d.reports.some((r) => r.student_id === s.student_id)).length; // 리포트가 없는 학생은 세지 않음
  return html`<span class="note" style="margin-left:auto">${`보낸 학생 ${sent} / ${n}명`}</span>`;
}
