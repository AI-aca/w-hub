// 수업 › 평가 › 학생 리포트: 차수(실전특강 평가 3회마다)별 3쪽 리포트. 총평(고칠 수 있음)·평가 흐름·강점/보완·실전특강 평가 성적표·지원 가능 학교·과목별 성취·학습 태도·사후관리 한 줄·실행 계획.
// 참고사이트 '학생 리포트'와 같은 구성·문안(서버 lib/weekly_report.ts 가 계산, '모의고사' 말만 EV 로 — 문서 61). 인쇄(PDF 로 저장)는 브라우저 인쇄 창을 쓴다.
// 화면 = 학생 목록(반·차수 = 조건 줄, 화면_기준 3-0). 이름을 누르면 출력물 보기 창(shared/ui/paper_viewer.ts, 화면_기준 4-8)에서 읽고 인쇄한다
//   (앞·뒤 학생 ← →, 인쇄, PDF로 저장 = 인쇄 창, 고치러 가기 = 총평 옆 창). 창 아래(인쇄 안 됨)에 그 학생의 작업공간 A 모의고사 성적(mockread.ts, 읽기만).
// 머리 주 단추 [고른 학생 인쇄](체크한 학생, 학생마다 새 쪽) · 보조 [반 전체 인쇄·PDF]. 총평은 줄의 [총평 고치기] 옆 창(공용 칸 저장 줄 log.ts cellSave — from · 충돌 창 · 담당 강사 403 안내 · 저장 표시).
// 종이 머리·꼬리 = 출력물 공용 틀(paper.ts). 학원 이름은 코드에 적지 않고 서버가 준 작업공간 이름(wsName — 공개 저장소 규칙).
// 주소: #/weiz/class/<학기>/report/<반 id>/<차수 | nov>[?o=<학생> — 보기 창, 뒤로 가기 = 닫기, 새로 고침·공유 = 같은 창]
// 리포트 기간(0044): 차수 = 실전특강 설정 › 평가·경보 기준의 리포트 기간(이름 · 묶는 회차, 저장본이 없으면 3회씩). nov = 11월 진단(새학기 전 11월 모의고사로 두 쪽 —
//   모의고사 흐름 · 성적표 · 지원 가능 영재학교 · 새학기 실행 계획. 최종 종합점수 · 과목 막대 · 습관 · 조치 요약은 없음).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { live } from "lit-html/directives/live.js";
import { go, href, markQ, qChanged, withQ } from "../../shared/core/route";
import { ask, errMsg, openSheet, toast } from "../../shared/ui/ui";
import { kstDay } from "../../shared/core/kst";
import { failHere } from "../../shared/ui/net";
import { backToRow, closeViewer, openViewer, viewerKey, type ViewerSpec } from "../../shared/ui/paper_viewer";
import { type PaperMeta, paperSheet, printPapers } from "../../shared/ui/paper";
import type { App } from "../../shell/app";
import { can, wsName } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { frameBars, trendFromSeries } from "./charts";
import { actWord, carText, f1, partTag, sg, testWord } from "./evaltext";
import { cellSave, classLogButton, heldInv, heldRaw, dropKept, keptIn, keptNote, saveView } from "./log";
import { classes, dupName, mdText, S } from "./state";
import { classCond, condRow, EVC, setupGo, termGo } from "./cond";
import { weeklyDirty } from "./week_state";
import { mockFromScores } from "./mockread";
import { EV } from "../../shared/core/class_words";
import { grow } from "../../shared/ui/textbox";
import { viewTabs } from "./inner";
import { admTable, goodNone, hasK, kName, type KP, kpiCls, kRounds, kSeg, mockTable, NOV, novSheet, type Plan, type Rep, type Resp } from "./report_paper";
import { type Send, SEL_FIT, sendsEdit, sendsTable } from "./syllabus";
import { stuHref } from "../../shared/core/sturoute";
import { cameBack, newSeen } from "../../shell/fresh";


const R = { key: "", dirty: -1, data: null as Resp | null, err: "", sid: "", all: false };

// ── 0044: 손으로 적는 실행 계획(학생 × 차수마다 최대 3줄) · 리포트 발송 기록 ──────────────────────
interface PlanRow { student_id: string; line: number; title: string; academy: string; home: string; goal: string; ver: number }
type PlanF = "title" | "academy" | "home" | "goal";
const PLAN_F: [PlanF, string, number][] = [["title", "제목", 40], ["academy", "학원에서 할 일", 300], ["home", "가정에서 할 일", 300], ["goal", "목표", 120]];
const E = { key: "", ok: false, guide: "", plans: [] as PlanRow[], sends: [] as Send[], err: "", wait: Promise.resolve() };
function loadExtra(app: App, k: number): Promise<void> {
  if (E.key !== `${S.termId}:${k}`) { E.plans = []; E.sends = []; } // 앞 차수의 계획 · 보낸 날을 이 차수 것처럼 보이지 않게
  return E.wait = getExtra(app, k);
}
async function getExtra(app: App, k: number): Promise<void> {
  const key = `${S.termId}:${k}`;
  E.key = key; E.ok = false; E.err = "";
  try { const x = await api<{ plans: PlanRow[]; guide: string; sends: Send[] }>("reportExtra", { term_id: S.termId, k }); if (E.key === key) { E.plans = x.plans; E.sends = x.sends; E.guide = x.guide; E.ok = true; } }
  catch (e) { if (E.key === key) E.err = errMsg(e); }
  app.redraw();
}
const extraOk = (k: number) => E.ok && E.key === `${S.termId}:${k}`;
/** 계획 · 보낸 날이 올 때까지 기다린다(받는 중이면 그것을, 못 받았으면 다시). 고치기 창과 인쇄가 빈 계획으로 그려지지 않게(저장 걷기 12-23) */
async function extraReady(app: App, k: number): Promise<boolean> {
  if (!extraOk(k)) await (E.key === `${S.termId}:${k}` && !E.err ? E.wait : loadExtra(app, k));
  return extraOk(k);
}
const linesOf = (sid: string) => E.plans.filter((p) => p.student_id === sid);
/** 종이의 실행 계획: 자동 문안 줄(서버 actionPlan) 위에 손으로 적은 칸을 덮는다(적은 칸만). 손으로만 적은 줄은 더한다(3줄까지) */
function planOf(r: Rep): Plan[] {
  const out = r.plan.slice(0, 3).map((x) => ({ ...x }));
  for (const p of linesOf(r.student_id)) {
    const i = p.line - 1;
    const base = out[i] ?? { t: "", tag: "학원", a: "", h: "", goal: "" };
    out[i] = { ...base, t: p.title || base.t, a: p.academy || base.a, h: p.home || base.h, goal: p.goal || base.goal };
  }
  return out.filter(Boolean);
}

const SEEN = newSeen();
async function load(app: App, key: string, classId: number, k: KP): Promise<void> {
  const same = R.key === key; // 같은 반·차수를 다시 불러올 때는 지금 화면을 그대로 둔다
  R.key = key; R.dirty = weeklyDirty.n; if (!same) R.data = null; R.err = "";
  try { const d = await api<Resp>("reportData", { term_id: S.termId, class_id: classId, k: k === NOV ? 0 : k || null }); if (R.key === key) R.data = { ...d, students: d.students.map((s) => ({ ...s, name: dupName(s), plain: s.name })) }; }
  catch (e) { if (R.key === key) R.err = errMsg(e); }
  app.redraw();
}

/** 보기 창 ↔ 주소(?o=<학생>): 연 학생 · 이 화면에서 열었는지(닫을 때 뒤로 가기) · 닫은 뒤 돌아갈 줄 · 인쇄용으로 고른 학생 */
const V = { open: "", pushed: false, after: "", pick: new Set<string>(), pickKey: "" };
const reportHref = (app: App, cid: number, k: KP, o = "") => withQ(href(app.ws, "class", String(S.termId), "report", String(cid), ...kSeg(k)), { o });

/** 리포트 종이(한 학생 3쪽)들만 인쇄 창으로. PDF 는 인쇄 창의 'PDF로 저장'(기존 방법) */
const printReps = async (app: App, d: Resp, cname: string, reps: Rep[]): Promise<void> => {
  if (hasK(d) && !(await extraReady(app, d.k))) { toast(`적어 둔 실행 계획을 받지 못해 인쇄하지 않았습니다. 다시 눌러 주세요. ${E.err}`, "bad"); return; }
  return printPapers(() => html`${reps.map((r) => d.nov ? novSheet(app, r, cname, d, planOf(r)) : sheet(app, r, cname, d))}`, undefined,
  `[학습 성취 분석 리포트] ${reps.length === 1 ? `${reps[0].name}(${cname})` : `${cname} ${reps.length}명`}`);
};

export function reportMain(app: App, cPart?: string, kPart?: string): TemplateResult {
  const cls = classes();
  const c = cls.find((x) => x.id === Number(cPart)) ?? cls.find((x) => x.id === EVC.cls) ?? cls[0];
  if (!c) return html`${head({ cond: classCond(app), title: "학생 리포트" })}<div class="content"><div class="empty">반이 없습니다.${setupGo(app, "반")}</div></div>`;
  EVC.cls = c.id;
  const kq: KP = kPart === "nov" ? NOV : Number(kPart) || 0;
  const key = `${S.termId}:${c.id}:${kq}`;
  if (cameBack(SEEN, "report")) R.dirty = -1, E.key = ""; // 다시 열면 새로 받음(실행 계획 · 보낸 날도)
  if (R.key !== key || R.dirty !== weeklyDirty.n) void load(app, key, c.id, kq);
  if (R.data && R.key === key && hasK(R.data) && !extraOk(R.data.k) && E.key !== `${S.termId}:${R.data.k}`) void loadExtra(app, R.data.k);
  const d = R.key === key ? R.data : null;
  if (V.pickKey !== key) { V.pickKey = key; V.pick.clear(); }
  if (qChanged("classReport", app.route.q)) V.open = app.route.q.o ?? "";
  if (!V.open && V.after) { R.sid = V.after; V.after = ""; }
  const to = (cid: number, k: KP = 0) => go(app.ws, "class", String(S.termId), "report", String(cid), ...kSeg(k));
  // 반이 바뀌어 없는 학생일 때만 첫 학생으로(목록에서 마지막에 본 줄 표시용)
  if (d && !d.students.some((s) => s.student_id === R.sid)) R.sid = d.reports[0]?.student_id ?? d.students[0]?.student_id ?? "";
  // 반 · 차수 = 무엇을 볼지(조건 줄). 학생은 목록에서 고른다(줄을 누르면 보기 창)
  const more = d ? kSelect(d, (k) => to(c.id, k)) : nothing;
  const summary = [c.name, d && hasK(d) ? `리포트 ${kName(d)}` : ""].filter(Boolean).join(" · ");
  const reload = () => { R.dirty = -1; app.redraw(); };
  const picked = d ? d.reports.filter((r) => V.pick.has(r.student_id)) : [];
  if (d) syncViewer(app, d, c.name);
  return html`${head({ cond: classCond(app, { summary, lead: viewTabs(app, "report", "report"), body: condRow(html`${clsSelect(c.id, (id) => to(id, kq))}${more}`) }), title: "학생 리포트", save: saveView(app, "report"), chips: d?.nov ? html`<span class="hfacts">${`새학기 전 ${d.title ?? ""} ${EV}`}</span>` : d?.win ? html`<span class="hfacts">${`기간 ${mdText(d.win.label)}`}</span>` : undefined,
    primary: d?.reports.length ? html`<button class="btn pri" ?disabled=${!picked.length} title="체크한 학생 리포트를 한 번에 인쇄(학생마다 새 쪽, 인쇄 창에서 PDF로 저장도 됨)"
      @click=${() => d && printReps(app, d, c.name, picked)}>고른 학생 인쇄${picked.length ? ` (${picked.length}명)` : ""}</button>` : undefined,
    actions: html`${d?.reports.length ? html`<button class="btn" @click=${() => d && printReps(app, d, c.name, d.reports)}>반 전체 인쇄</button>` : nothing}${classLogButton(app, "report", reload, { extra: c.name })}` })}
  <div class="content">${R.err ? failHere(R.err, () => { R.key = ""; R.err = ""; app.redraw(); }) : !d ? html`<div class="loading">계산 중…</div>` : body(app, d, c.id, kq)}</div>`;
}

/** 보기 창 열고 닫기(주소 o 와 맞춤). 그리는 중에는 창을 열지 않게 다음 틈에 */
function syncViewer(app: App, d: Resp, cname: string): void {
  const rep = V.open ? d.reports.find((r) => r.student_id === V.open) : undefined;
  queueMicrotask(() => {
    if (rep) openViewer(viewerSpec(app, d, cname), rep.student_id);
    else if (viewerKey()) closeViewer();
  });
}
function viewerSpec(app: App, d: Resp, cname: string): ViewerSpec {
  const repOf = (sid: string) => d.reports.find((r) => r.student_id === sid);
  const ed = can(app, "scores_weekly", "editor");
  return {
    title: "학생 리포트",
    list: () => d.students.filter((s) => repOf(s.student_id)).map((s) => ({ key: s.student_id, label: s.name })),
    load: (sid) => { const r = repOf(sid); if (!r) throw new Error(`${EV} 성적이 없어 리포트가 없습니다.`); return d.nov ? novSheet(app, r, cname, d, planOf(r)) : sheet(app, r, cname, d); },
    print: (sid) => { const r = repOf(sid); return r ? printReps(app, d, cname, [r]) : undefined; },
    pdf: (sid) => { const r = repOf(sid); if (!r) return; toast("인쇄 창이 열리면 대상(프린터)에서 ‘PDF로 저장’을 고르세요."); return printReps(app, d, cname, [r]); },
    // 고치러 가기 = 총평 옆 창(리포트에서 사람이 쓰는 칸은 총평뿐 — 점수는 성적 입력에서). 연 기록을 되돌린 뒤에 연다(옆 창은 주소가 바뀌면 닫힘)
    edit: ed ? (sid) => {
      const r = repOf(sid), pushed = V.pushed;
      V.pushed = false; closeViewer(); V.open = "";
      if (!r) return;
      const edit = () => summaryEditor(app, r, d.k, kName(d));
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

/** 리포트 기간이 없을 때 가는 길: 실전특강 설정 › 평가·경보 기준(모의고사 학기에 잇기 · 리포트 기간 직접 정하기) — 설정 권한만 */
const rulesGo = (app: App): TemplateResult | string => (can(app, "class", "admin")
  ? html` ${termGo(app, "rules", "평가·경보 기준")}에서 ${EV}를 학기에 잇거나 기간을 직접 정합니다.` : "");

/** 리포트가 셈한 마지막 날('11-14') = 그 기간 마지막 시험 날, 아직 안 온 날이면 오늘(서버 evalData 의 기준일과 같음). 평가 화면은 오늘까지라 같은 학생 점수가 다를 수 있음 */
const countDay = (upto: string): string => { const t = kstDay(new Date()); return (upto && upto < t ? upto : t).slice(5); };

/** 시험을 1 · 2회만 본 학기: 지금까지 본 시험으로 '1차' 기간을 저장해 리포트를 연다(관리 권한 — reportPeriodSave). 저장하면 3회씩 저절로 묶기가 멈추므로 먼저 묻는다 */
const MK = { busy: false };
async function makeNow(app: App): Promise<void> {
  if (MK.busy) return;
  MK.busy = true; app.redraw();
  try {
    const t = S.termId, p = await api<{ ready: boolean; saved: boolean; periods: { no: number; ver: number }[]; rounds: { round: number; date: string; assessment_id: number }[] }>("reportPeriods", { term_id: t });
    const day = kstDay(new Date()), rs = p.rounds.filter((r) => r.date && r.date <= day);
    if (!p.ready) { toast("리포트 기간을 저장할 곳이 아직 준비되지 않았습니다.", "bad"); return; }
    if (p.saved || p.periods.length) { R.dirty = -1; toast("그사이 리포트 기간이 생겨 다시 불러왔습니다."); return; }
    if (!rs.length) { toast(`시험 날이 지난 ${EV}가 아직 없습니다. 시험을 본 뒤 다시 눌러 주세요.`, "bad"); return; }
    if (!(await ask("지금까지로 리포트 만들기", `지금까지 본 ${rs.map((r) => `${r.round}회(${r.date.slice(5)})`).join(" · ")}로 '1차' 리포트를 만듭니다. 이 뒤로는 이 학기 리포트가 3회씩 저절로 묶이지 않습니다. 시험을 더 보면 실전특강 설정 › 평가·경보 기준의 '리포트 기간'에서 회차를 넣거나 [3회씩으로 되돌리기]를 누르세요.`, "만들기"))) return;
    const x = await api<{ conflict?: boolean }>("reportPeriodSave", { term_id: t, from: [], periods: [{ no: 1, name: "1차", ids: rs.map((r) => r.assessment_id) }] });
    weeklyDirty.n++;
    toast(x.conflict ? "그사이 다른 분이 리포트 기간을 정해 다시 불러왔습니다." : "리포트를 만들었습니다.", x.conflict ? "bad" : "ok");
  } catch (e) { toast(errMsg(e), "bad"); } finally { MK.busy = false; app.redraw(); }
}
/** 리포트 기간이 없을 때의 빈 자리 */
function noPeriod(app: App, d: Resp): TemplateResult {
  const ad = can(app, "scores_weekly", "admin");
  return html`<div class="card"><div class="empty">아직 리포트 기간이 없습니다. 학기에 이은 ${EV} 3회마다 한 기간이 저절로 생깁니다(지금 ${d.mockCount}회).${rulesGo(app)}
    ${d.mockCount ? ad ? html`<div style="margin-top:var(--sp-3)"><button class="btn pri" ?disabled=${MK.busy} @click=${() => void makeNow(app)}>지금까지로 리포트 만들기</button></div>`
      : html`<p class="note">3회 전에 리포트가 필요하면 관리자에게 요청하세요.</p>` : nothing}</div></div>`;
}

function body(app: App, d: Resp, cid: number, kq: KP): TemplateResult {
  if (!hasK(d)) return noPeriod(app, d);
  const k = d.k, kn = kName(d);
  const ed = can(app, "scores_weekly", "editor"), stuOk = can(app, "students", "viewer");
  if (!d.students.length) return html`<div class="card"><div class="empty">이 반에 수강생이 없습니다.${can(app, "class", "editor") ? html` <a href=${href(app.ws, "class", String(S.termId), "roster")}>학생·반편성</a>에서 반에 넣습니다.` : nothing}</div></div>`;
  const open = (sid: string) => { V.open = sid; V.pushed = true; location.hash = reportHref(app, cid, kq, sid); };
  const toggle = (sid: string, on: boolean) => { if (on) V.pick.add(sid); else V.pick.delete(sid); app.redraw(); };
  const allOn = d.reports.length > 0 && d.reports.every((r) => V.pick.has(r.student_id));
  return html`  <div class="card"><div class="tbox"><table class="t rp-list" aria-label="학생 리포트 목록">
    <thead><tr><th class="c" style="width:64px;text-align:center"><input type="checkbox" aria-label="모두 고르기" .checked=${allOn} ?disabled=${!d.reports.length}
        @change=${(e: Event) => { const on = (e.target as HTMLInputElement).checked; for (const r of d.reports) toggle(r.student_id, on); }}></th>
      <th>학생</th>${stuOk ? html`<th>상세</th>` : nothing}<th>모의 평균</th><th>총평</th><th>실행 계획</th><th>보낸 날</th>${ed ? html`<th>고치기</th>` : nothing}</tr></thead>
    <tbody>${[...d.students].sort((a, b) => Number(!d.reports.some((x) => x.student_id === a.student_id)) - Number(!d.reports.some((x) => x.student_id === b.student_id)) || a.name.localeCompare(b.name, "ko")).map((s) => { const r = d.reports.find((x) => x.student_id === s.student_id);
      const n = linesOf(s.student_id).length, sent = E.sends.find((x) => x.student_id === s.student_id)?.sent_on;
      return html`<tr data-stu=${s.student_id} class=${s.student_id === R.sid ? "pick" : ""}>
        <td class="c">${r ? html`<input type="checkbox" aria-label=${`${s.name} 고르기`} .checked=${V.pick.has(s.student_id)} @change=${(e: Event) => toggle(s.student_id, (e.target as HTMLInputElement).checked)}>` : "-"}</td>
        <td>${r ? html`<button class="pv-open" @click=${() => open(s.student_id)}>${s.name}</button>` : s.name}</td>${stuOk ? html`<td class="det"><a class="lnk" data-name=${s.name} href=${stuHref(app.ws, "class", s.student_id)} data-sheet=${s.student_id} title="학생 요약 보기" aria-label=${`${s.name} 상세`}>상세</a></td>` : nothing}
        <td class="num">${r ? f1(r.kpi[0]?.v ?? null) : d.nov ? `11월 ${EV} 안 봄` : `${EV} 점수 없음`}</td>
        <td>${r ? (r.summary.saved ? "고침" : "자동") : "-"}</td>
        <td>${r ? `${n} / 3` : "-"}</td>
        <td>${sent ?? "-"}</td>
        ${ed ? html`<td>${r ? html`<button class="btn sm" aria-label=${`${s.name} 리포트 고치기`} @click=${() => summaryEditor(app, r, k, kn)}>고치기</button>` : "-"}</td>` : nothing}</tr>`; })}</tbody>
  </table></div></div>`;
}

/** 고치기 옆 창의 쓰던 글: 다른 칸의 저장이 끝나 창을 다시 그려도 쓰는 중 · 보내는 중 · 못 보낸 글을 저장된 값으로 되돌리지 않는다(저장 걷기 12-23).
 *  dirty = 바꿈(change)으로 아직 보내지 않은 글이 있는가(닫을 때 물음) */
function typing() {
  const T = new Map<string, string>(), un = new Map<string, string>();
  const forget = (key: string) => { T.delete(key); un.delete(key); };
  return {
    forget,
    /** empty = 못 보낸 값이 빈 글일 때 보일 글(총평은 비우면 자동 문안) */
    value: (key: string, saved: string, empty = ""): string => T.get(key) ?? ((heldRaw(key) ?? saved) || empty),
    input: (key: string, saved: string) => (e: Event) => { const v = (e.target as HTMLTextAreaElement).value; T.set(key, v); un.set(key, saved); },
    blur: (key: string, saved: string) => () => { if (T.get(key) === saved) forget(key); },
    sent: (key: string) => { un.delete(key); },
    done: (key: string, v: string) => { if (T.get(key) === v) T.delete(key); },
    dirty: (): boolean => [...un].some(([key, saved]) => T.get(key) !== saved),
  };
}

/** 총평 고치기(옆 창): 칸을 바꾸면 바로 저장(공용 칸 저장 줄 — from · 충돌 창 · 담당 강사 403 안내 · 저장 표시) */
function summaryEditor(app: App, r: Rep, k: number, kn: string): void {
  const key = `report:${S.termId}:${r.student_id}:${k}`;
  const T = typing(), mine = [key, `rplan:${S.termId}:${r.student_id}:${k}:`]; // 칸에 쓰는 중인 글(총평 · 실행 계획) · 이 창의 칸들
  // 총평 칸 저장. from = 보던 저장본(저장본이 없으면 "" — 자동 문안은 저장본이 아님). 빈 글 = 저장본을 지워 자동 문안으로
  const save = (text: string, reset = false, redraw?: () => void): boolean => {
    // 3000자 넘으면 보내지 않고 알림. 칸의 글은 그대로 두어 줄여서 다시 저장할 수 있게(서버도 거절)
    if (!reset && text.trim().length > 3000) { toast(`총평은 3000자까지 쓸 수 있습니다. 지금 ${text.trim().length}자입니다. 줄여 주세요.`, "bad"); return false; }
    const body = reset ? "" : text;
    void cellSave({
      app, screen: "report", key, label: `${r.name} 리포트 ${kn} 총평`, raw: body, before: r.summary.saved ? r.summary.text : "",
      put: async (from) => {
        const x = await api<{ saved: boolean; body?: string; conflict?: boolean }>("reportTextSave", { term_id: S.termId, student_id: r.student_id, k, body, from: from ?? "" });
        if (x.conflict) return { conflict: x.body ?? "" };
        weeklyDirty.n++; // 다시 불러와 '저장된 총평' 표시와 문안을 서버 값으로
        { const t = x.body ?? body; r.summary.text = t || r.summary.auto; r.summary.saved = !!t; redraw?.(); } // 옆 창은 연 때의 리포트를 쥐고 있어 바로 고쳐 다시 그림
        if (reset) toast("자동 문안으로 되돌렸습니다.", "ok");
        return { value: x.body ?? body };
      },
      show: (v) => { const t = String(v ?? ""); return !t ? "자동 문안" : t.length > 60 ? `${t.slice(0, 60)}…` : t; },
      set: (v) => { const t = String(v ?? ""); r.summary.text = t || r.summary.auto; r.summary.saved = !!t; redraw?.(); },
      ok: () => { T.done(key, body); redraw?.(); },
      keep: !reset, drop: () => { T.done(key, body); weeklyDirty.n++; app.redraw(); redraw?.(); }, // 서버가 막음(담당 강사의 남의 반 학생 등) → 서버 값으로 다시 읽음. 쓴 글은 칸에 남긴다(log.ts keep)
    }).then(() => redraw?.()); // 보관 중이면 창의 칸에도 빨간 바깥선(옆 창은 app.redraw 로 다시 그려지지 않음)
    return true;
  };
  const who = R.data?.students.find((s) => s.student_id === r.student_id)?.name ?? r.name; // 창 제목은 같은 이름을 가른 이름으로(종이의 이름은 그대로)
  const h = openSheet(`${who} 리포트 ${kn} 고치기`, (_close, redraw) => html`<div class="db"><div class="rp-sum">
      <textarea ${grow()} aria-label="총평" aria-invalid=${heldInv(key)} .value=${live(T.value(key, r.summary.text, r.summary.auto))} @input=${T.input(key, r.summary.text)} @blur=${T.blur(key, r.summary.text)}
        @change=${(e: Event) => { if (save((e.target as HTMLTextAreaElement).value, false, redraw)) T.sent(key); }}></textarea>${keptNote(key)}
      <div class="rp-tools"><span class="note">${r.summary.saved ? "저장된 총평 · 고치면 바로 저장" : "자동 문안 · 고치면 바로 저장"}</span>
        <button class="btn sm" @click=${() => { T.forget(key); save("", true, redraw); }}>자동 문안 다시 넣기</button></div></div>
      <p class="note">리포트 1쪽 맨 위 총평 칸에 들어갑니다. 비우고 저장하면 자동 문안으로 돌아갑니다.</p>
      ${planEditor(app, r, k, T, redraw)}</div>`,
    { subtitle: () => `${who} · 리포트 ${kn}`, dirty: () => T.dirty() || keptIn(...mine), onClose: () => { dropKept(...mine); app.redraw(); }, leave: null }); // 칸 저장 실패는 창 없이도 알림·저장 표시로 보임(dialog.ts leave 주석) — 학생 상세(dash)와 같게
  if (!extraOk(k)) void extraReady(app, k).then(h.redraw); // 창은 app.redraw 로 다시 그려지지 않는다 — 계획이 창보다 늦게 오면 적어 둔 칸이 빈칸으로 남았다
}


function sheet(app: App, r: Rep, cname: string, d: Resp): TemplateResult {
  const rl = kRounds(d), kn = kName(d);
  const term = S.meta?.terms.find((t) => t.id === S.termId)?.name ?? "";
  const course = S.meta?.courses.find((x) => x.id === S.courseId)?.name ?? "";
  const org = wsName(app); // 학원 이름은 서버가 준 작업공간 이름(코드에 적지 않음)
  // 머리·꼬리 = 출력물 공용 틀(shared/ui/paper.ts): 출력물 로고 · 기관 이름 · 제목 · 한 줄 정보 / 만든 날 · 쪽 · 작업공간 이름
  const meta: PaperMeta = { ws: app.ws, org, title: "학습 성취 분석 리포트", info: `${course} · ${term} · 리포트 ${kn} (${EV} ${rl}회) · ${r.name}` };
  const page = (n: number, inner: TemplateResult) => paperSheet(meta, inner, { page: n, pages: 3, cls: "rp-page" });
  const h = r.habit!;
  return html`<div class="rp-sheet">
  ${page(1, html`
    <div class="rp-id"><span class="namebox">${r.name}</span><span class="pill t">${cname}</span>
      <span class="pill">${term} · <span class="nw">리포트 ${kn}</span> <span class="nw">(${EV} ${rl}회)</span></span>${r.hope1 ? html`<span class="pill">1지망 ${r.hope1}</span>` : nothing}${r.hope2 ? html`<span class="pill">2지망 ${r.hope2}</span>` : nothing}</div>
    <div class="rp-sum"><p>${r.summary.text}</p>
      <div class="rp-kpi">${r.kpi.map((x) => html`<div><span>${x.l}${partTag(x.part)}</span><b>${f1(x.v)}</b> <em class=${kpiCls(x.v, x.c)}>${x.v != null && x.c != null ? sg(x.v - x.c) : ""}</em><small>${x.l.startsWith(EV) ? "본 회차 반 평균" : "반 평균"} ${f1(x.c)}</small>${x.l === "최종 종합점수" && d.win ? html`<small data-testid="rp-upto">${countDay(d.win.upto)} 까지</small>` : nothing}</div>`)}</div></div>
    <h3 class="rp-h"><span class="dot">1</span>${EV} 흐름 <small>환산 총점 200점 · 학생 / 반 평균 / 1지망 합격 안전선 · 연한 칸이 이번 기간</small></h3>
    <div class="rp-card">${trendFromSeries(r.name, r.chart)}</div>
    <div class="rp-call"><b>이 차트에서 보이는 것</b>${r.chartNote}</div>
    <div class="two rp-two"><div class="rp-box g"><b>이번 기간 강점</b><ul>${r.good.length ? r.good.map((x) => html`<li>${x}</li>`) : html`<li>${goodNone(r)}</li>`}</ul></div>
      <div class="rp-box b"><b>보완할 점</b><ul>${r.bad.length ? r.bad.map((x) => html`<li>${x}</li>`) : html`<li>반 평균보다 크게 낮은 항목 없음</li>`}</ul></div></div>
    <p class="note rp-avg"><b>본 회차 반 평균</b>(위 숫자 칸) = 이번 기간에 이 학생이 본 회차마다의 반 평균을 다시 평균한 값 · 강점 · 보완할 점의 <b>반 평균</b> = 학기 첫 회부터 이 기간 끝 회까지 학생마다 낸 평균을 반 학생들끼리 평균한 값</p>
  `)}
  ${page(2, html`
    <h3 class="rp-h"><span class="dot">2</span>${EV} 성적표 <small>${rl}회 · 과목별 원점수 · 평균 · 상위 %</small></h3>
    ${mockTable(r.mock, undefined, r.mockGap)}
    <h3 class="rp-h"><span class="dot">3</span>지원 가능 영재학교 <small>최근 ${EV} 3개 회차 · 우리 판단 ${r.rec ? `${r.rec.gname} (${r.rec.pv})` : "-"}</small></h3>
    ${admTable(r)}
    <p class="note">커트라인은 합격 안전선(합격률 80% 이상)입니다. 안전선에 못 미쳐도 합격할 수 있습니다. 안전: 안전선 이상 · 근접: −10점 이내 · 소신: −20점 이내 · 도전: 그 아래</p>
    <h3 class="rp-h"><span class="dot">4</span>과목별 성취 <small>과목 종합점수 · 학생 / 반 평균</small></h3>
    <div class="rp-card fill">${frameBars(r.bars ?? [])}</div>
  `)}
  ${page(3, html`
    <h3 class="rp-h"><span class="dot">5</span>학습 태도 · 과제</h3>
    <div class="tbox"><table class="t rp-t"><thead><tr><th>출결 점수</th><th>과제 평균</th><th>${actWord(d)}</th><th>${testWord(d)}</th><th>오답노트 미흡</th><th>이론노트 미흡</th></tr></thead>
      <tbody><tr><td>${f1(h.att)} <span class="note">반 ${f1(h.attAvg)}</span></td><td>${h.hwL} <span class="note">${f1(h.hw)}점 · 반 ${f1(h.hwAvg)}</span></td>
        <td>${f1(h.act)} <span class="note">반 ${f1(h.actAvg)}</span></td><td>${f1(h.test)} <span class="note">반 ${f1(h.testAvg)}</span></td>
        <td>${h.ntM}회 <span class="note">반 ${f1(h.ntMAvg)}회</span></td><td>${h.ntS}회 <span class="note">반 ${f1(h.ntSAvg)}회</span></td></tr></tbody></table></div>
    ${r.carried?.length ? html`<p class="note" data-testid="rp-carried"><b>옮겨 온 횟수</b>(날짜 없이 횟수만 옮긴 지난 기록 · 점수에 들어 있음): ${r.carried.map((c) => `${c.name} ${carText(c)}`).join(" / ")}</p>` : nothing}
    ${r.care ? html`<div class="rp-care"><b>학원 사후관리</b><span>${mdText(r.care)}</span></div>` : nothing}
    <h3 class="rp-h"><span class="dot">6</span>다음 리포트까지 실행 계획 <small>학원에서 할 일 · 가정에서 함께해 주실 일</small></h3>
    <div class="rp-plan">${planOf(r).map((x, i) => html`<div class="pl"><span class="pn">${i + 1}</span><div class="pt"><b>${x.t}</b><span class="pill ${x.tag === "학원" ? "t" : ""}">${x.tag}</span></div>
      <div class="pd"><p><b>학원</b>${x.a}</p><p><b>가정</b>${x.h}</p></div><div class="pg"><span>목표</span>${x.goal}</div></div>`)}</div>
  `)}</div>`;
}

/** 리포트 기간 고르기(조건 줄): 11월 진단(있으면 맨 앞) · 기간 이름 · 회차 */
function kSelect(d: Resp, on: (k: KP) => void): TemplateResult | typeof nothing {
  const nov = d.periods?.find((p) => p.no === 0);
  if (!d.wins.length && !nov) return nothing;
  const cur = d.nov ? "nov" : String(d.k);
  return cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="리포트 기간" @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value; on(v === "nov" ? NOV : Number(v)); }}>
    ${nov ? html`<option value="nov" .selected=${live(cur === "nov")}>${nov.name}</option>` : nothing}
    ${d.wins.map((x) => html`<option value=${String(x.k)} .selected=${live(String(x.k) === cur)}>${`리포트 ${d.periods?.find((p) => p.no === x.k)?.name ?? `${x.k}차`} · ${kRounds(d, x.k)}회`}</option>`)}</select>`);
}

/** 학생 리포트 › 발송 기록(보기 탭): 반 · 차수마다 학생별 보낸 날 · 보낸 사람 · 메모(칸 하나씩 저장 — 안내장 발송 기록과 같은 표) */
export function reportSendMain(app: App, cPart?: string, kPart?: string): TemplateResult {
  const cls = classes();
  const c = cls.find((x) => x.id === Number(cPart)) ?? cls.find((x) => x.id === EVC.cls) ?? cls[0];
  const hd0 = (body?: TemplateResult, summary = "") => head({ cond: classCond(app, { summary, lead: viewTabs(app, "report", "reportsend"), body }), title: "학생 리포트", save: saveView(app, "plan", sendsEdit(app)) }); // 발송 기록 칸 저장 권한(sendsTable 과 같게)
  if (!c) return html`${hd0()}<div class="content"><div class="empty">반이 없습니다.${setupGo(app, "반")}</div></div>`;
  EVC.cls = c.id;
  const kq: KP = kPart === "nov" ? NOV : Number(kPart) || 0;
  const key = `${S.termId}:${c.id}:${kq}`;
  if (cameBack(SEEN, "send")) R.dirty = -1, E.key = ""; // 다시 열면 새로 받음(실행 계획 · 보낸 날도)
  if (R.key !== key || R.dirty !== weeklyDirty.n) void load(app, key, c.id, kq);
  const d = R.key === key ? R.data : null;
  const to = (cid: number, k: KP = 0) => go(app.ws, "class", String(S.termId), "reportsend", String(cid), ...kSeg(k));
  if (d && hasK(d) && E.key !== `${S.termId}:${d.k}`) void loadExtra(app, d.k);
  const body = condRow(html`${clsSelect(c.id, (id) => to(id, kq))}${d ? kSelect(d, (k) => to(c.id, k)) : nothing}${E.sends && d && hasK(d) ? sentNote(d.students.length) : nothing}`);
  const hd = hd0(body, [c.name, d && hasK(d) ? `리포트 ${kName(d)}` : ""].filter(Boolean).join(" · "));
  if (R.err) return html`${hd}<div class="content">${failHere(R.err, () => { R.key = ""; R.err = ""; app.redraw(); })}</div>`;
  if (d && hasK(d) && E.err) return html`${hd}<div class="content">${failHere(E.err, () => { void loadExtra(app, d.k); app.redraw(); })}</div>`;
  if (!d || (hasK(d) && !extraOk(d.k))) return html`${hd}<div class="loading">불러오는 중…</div>`;
  if (!hasK(d)) return html`${hd}<div class="content">${noPeriod(app, d)}</div>`;
  return html`${hd}<div class="content">${sendsTable(app, { kind: "report", k: d.k, cls: c.id, sends: E.sends, kids: d.students, guide: { tpl: E.guide, 리포트: kName(d), 범위: d.nov ? kName(d) : `모의 ${kRounds(d)}회` } })}</div>`;
}

/** 고치기 옆 창의 실행 계획(3줄 × 제목 · 학원 · 가정 · 목표). 칸을 옮기면 그 칸만 저장. 빈 칸은 종이에 자동 문안이 그대로 나간다 */
function planEditor(app: App, r: Rep, k: number, T: ReturnType<typeof typing>, redraw: () => void): TemplateResult {
  const auto = r.plan;
  const val = (line: number, f: PlanF) => E.plans.find((p) => p.student_id === r.student_id && p.line === line)?.[f] ?? "";
  const put = (line: number, f: PlanF, v: string) => {
    const cur = E.plans.find((p) => p.student_id === r.student_id && p.line === line);
    if (cur) cur[f] = v; else E.plans.push({ student_id: r.student_id, line, title: "", academy: "", home: "", goal: "", ver: 0, [f]: v });
    E.plans = E.plans.filter((p) => p.title || p.academy || p.home || p.goal);
  };
  const autoOf = (line: number, f: PlanF) => { const a = auto[line - 1]; return a ? (f === "title" ? a.t : f === "academy" ? a.a : f === "home" ? a.h : a.goal) : ""; };
  const keyOf = (line: number, f: PlanF) => `rplan:${S.termId}:${r.student_id}:${k}:${line}:${f}`;
  const save = (line: number, f: PlanF, label: string, v: string, before: string) => void cellSave({
    app, screen: "report", key: keyOf(line, f), label: `${r.name} 실행 계획 ${line} ${label}`, raw: v, before,
    put: async (from) => {
      const x = await api<{ conflict?: boolean; value: unknown }>("reportPlanSave", { term_id: S.termId, student_id: r.student_id, k, line, field: f, value: v, from: String(from ?? "") });
      if (x.conflict) return { conflict: x.value };
      put(line, f, String(x.value ?? "")); redraw(); app.redraw();
      return { value: x.value };
    },
    show: (x) => String(x ?? "") || "(빈칸)",
    set: (x) => { put(line, f, String(x ?? "")); redraw(); },
    ok: () => { T.done(keyOf(line, f), v); redraw(); },
    keep: true, drop: () => { T.done(keyOf(line, f), v); redraw(); },
  }).then(redraw);
  const hd = html`<h3 style="margin:var(--sp-5) 0 var(--sp-2)">실행 계획</h3>`;
  if (!extraOk(k)) return html`${hd}${E.err ? failHere(E.err, () => { void extraReady(app, k).then(redraw); redraw(); }) : html`<div class="loading">불러오는 중…</div>`}`;
  return html`${hd}
    <p class="note">비운 칸은 리포트에 자동 문안이 나갑니다(흐린 글).</p>
    ${[1, 2, 3].map((line) => html`<fieldset class="card" style="padding:var(--sp-3);margin-bottom:var(--sp-3)"><legend class="note">${`${line}줄`}</legend><div class="form">
      ${PLAN_F.map(([f, label, max]) => { const v = val(line, f), key = keyOf(line, f); return html`<label class="fld full"><span>${label}</span>
        <textarea ${grow()} maxlength=${max} aria-label=${`실행 계획 ${line} ${label}`} aria-invalid=${heldInv(key)} placeholder=${autoOf(line, f)} .value=${live(T.value(key, v))}
          @input=${T.input(key, v)} @blur=${T.blur(key, v)} @change=${(e: Event) => { T.sent(key); save(line, f, label, (e.target as HTMLTextAreaElement).value, v); }}></textarea>${keptNote(key)}</label>`; })}
    </div></fieldset>`)}`;
}

/** 반 고르기(조건 줄 — 보기 탭과 모양이 겹치지 않게 고르기) */
function clsSelect(cur: number, on: (id: number) => void): TemplateResult {
  return cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="반" @change=${(e: Event) => on(Number((e.target as HTMLSelectElement).value))}>
    ${classes().map((c) => html`<option value=${String(c.id)} .selected=${live(c.id === cur)}>${c.name}</option>`)}</select>`);
}

/** 조건 줄 끝 작은 글: 보낸 학생 수(이 반 · 이 차수) */
function sentNote(n: number): TemplateResult {
  const sent = E.sends.filter((x) => x.sent_on && R.data?.students.some((s) => s.student_id === x.student_id)).length;
  return html`<span class="note" style="margin-left:auto">${`보낸 학생 ${sent} / ${n}명`}</span>`;
}
