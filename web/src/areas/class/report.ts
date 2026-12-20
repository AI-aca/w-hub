// 수업 › 평가 › 학생 리포트: 차수(실전특강 평가 3회마다)별 3쪽 리포트. 총평(고칠 수 있음)·평가 흐름·강점/보완·실전특강 평가 성적표·지원 가능 학교·과목별 성취·학습 태도·사후관리 한 줄·실행 계획.
// 참고사이트 '학생 리포트'와 같은 구성·문안(서버 lib/weekly_report.ts 가 계산, '모의고사' 말만 EV 로 — 문서 61). 인쇄(PDF 로 저장)는 브라우저 인쇄 창을 쓴다.
// 화면 = 학생 목록(반·차수 = 조건 줄, 화면_기준 3-0). 이름을 누르면 출력물 보기 창(shared/ui/paper_viewer.ts, 화면_기준 4-8)에서 읽고 인쇄한다
//   (앞·뒤 학생 ← →, 인쇄, PDF로 저장 = 인쇄 창, 고치러 가기 = 총평 옆 창). 창 아래(인쇄 안 됨)에 그 학생의 작업공간 A 모의고사 성적(mockread.ts, 읽기만).
// 머리 주 단추 [고른 학생 인쇄](체크한 학생, 학생마다 새 쪽) · 보조 [반 전체 인쇄·PDF]. 총평은 줄의 [총평 고치기] 옆 창(공용 칸 저장 줄 log.ts cellSave — from · 충돌 창 · 담당 강사 403 안내 · 저장 표시).
// 종이 머리·꼬리 = 출력물 공용 틀(paper.ts). 학원 이름은 코드에 적지 않고 서버가 준 작업공간 이름(wsName — 공개 저장소 규칙).
// 주소: #/weiz/class/<학기>/report/<반 id>/<차수>[?o=<학생> — 보기 창, 뒤로 가기 = 닫기, 새로 고침·공유 = 같은 창]
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { live } from "lit-html/directives/live.js";
import { go, href, markQ, qChanged, withQ } from "../../shared/core/route";
import { errMsg, openSheet, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { backToRow, closeViewer, openViewer, viewerKey, type ViewerSpec } from "../../shared/ui/paper_viewer";
import { type PaperMeta, paperSheet, printPapers } from "../../shared/ui/paper";
import type { App } from "../../shell/app";
import { can, wsName } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { barsChart, trendFromSeries } from "./charts";
import { type Adm, f1, partTag, pvClass, schoolLabel, sg } from "./evaltext";
import { cellSave, classLogButton, saveView } from "./log";
import { classes, mdText, S } from "./state";
import { classCond, condRow, EVC, setupGo } from "./cond";
import { weeklyDirty } from "./week_state";
import { mockFromScores } from "./mockread";
import { EV } from "../../shared/core/class_words";
import { grow } from "../../shared/ui/textbox";
import { viewTabs } from "./inner";
import { type Send, SEL_W, sendsTable } from "./syllabus";

interface MockCell { v: number | null; max: number | null; avg: number | null; pct: number | null }
interface MockTable { round: number; date: string; rows: { label: string; sum: boolean; c: MockCell }[]; conv: MockCell; miss?: string[] | null }
interface Plan { t: string; tag: string; a: string; h: string; goal: string }
interface Rep {
  student_id: string; name: string; rank: number; n: number; hope1: string; hope2: string;
  summary: { text: string; auto: string; saved: boolean };
  kpi: { l: string; v: number | null; c: number | null; part?: number[] }[];
  chart: { rounds: number[]; from: number; to: number; me: { round: number; comp: number }[]; avg: { round: number; comp: number }[]; cut: { round: number; value: number }[] };
  chartNote: string; good: string[]; bad: string[]; mock: MockTable[]; adm: Adm[]; rec: { gname: string; pv: string | null } | null;
  bars: { name: string; v: number; avg: number | null }[];
  habit: { att: number | null; attAvg: number | null; hw: number | null; hwAvg: number | null; hwL: string; act: number; actAvg: number | null; test: number | null; testAvg: number | null; ntM: number; ntMAvg: number | null; ntS: number; ntSAvg: number | null };
  care: string | null; plan: Plan[]; hopeG: [number | null, number | null];
}
interface Win { k: number; upto: number; from: string; to: string; label: string }
interface Resp { wins: Win[]; k: number; win: Win | null; students: { student_id: string; name: string; has: boolean }[]; reports: Rep[]; groups: string[]; schools: [string, number][]; mockCount: number }

const R = { key: "", dirty: -1, data: null as Resp | null, err: "", sid: "", all: false };

// ── 0044: 손으로 적는 실행 계획(학생 × 차수마다 최대 3줄) · 리포트 발송 기록 ──────────────────────
interface PlanRow { student_id: string; line: number; title: string; academy: string; home: string; goal: string; ver: number }
type PlanF = "title" | "academy" | "home" | "goal";
const PLAN_F: [PlanF, string, number][] = [["title", "제목", 40], ["academy", "학원에서 할 일", 300], ["home", "가정에서 할 일", 300], ["goal", "목표", 120]];
const E = { key: "", plans: [] as PlanRow[], sends: [] as Send[], err: "" };
async function loadExtra(app: App, k: number): Promise<void> {
  const key = `${S.termId}:${k}`;
  E.key = key; E.err = "";
  try { const x = await api<{ plans: PlanRow[]; sends: Send[] }>("reportExtra", { term_id: S.termId, k }); if (E.key === key) { E.plans = x.plans; E.sends = x.sends; } }
  catch (e) { if (E.key === key) E.err = errMsg(e); }
  app.redraw();
}
const extraOk = (k: number) => E.key === `${S.termId}:${k}`;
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

async function load(app: App, key: string, classId: number, k: number): Promise<void> {
  const same = R.key === key; // 같은 반·차수를 다시 불러올 때는 지금 화면을 그대로 둔다
  R.key = key; R.dirty = weeklyDirty.n; if (!same) R.data = null; R.err = "";
  try { const d = await api<Resp>("reportData", { term_id: S.termId, class_id: classId, k }); if (R.key === key) R.data = d; }
  catch (e) { if (R.key === key) R.err = errMsg(e); }
  app.redraw();
}

/** 보기 창 ↔ 주소(?o=<학생>): 연 학생 · 이 화면에서 열었는지(닫을 때 뒤로 가기) · 닫은 뒤 돌아갈 줄 · 인쇄용으로 고른 학생 */
const V = { open: "", pushed: false, after: "", pick: new Set<string>(), pickKey: "" };
const reportHref = (app: App, cid: number, k: number, o = "") => withQ(href(app.ws, "class", String(S.termId), "report", String(cid), ...(k ? [String(k)] : [])), { o });

/** 리포트 종이(한 학생 3쪽)들만 인쇄 창으로. PDF 는 인쇄 창의 'PDF로 저장'(기존 방법) */
const printReps = (app: App, d: Resp, cname: string, reps: Rep[]) => printPapers(() => html`${reps.map((r) => sheet(app, r, cname, d.k, false, d.schools))}`, undefined,
  `[학습 성취 분석 리포트] ${reps.length === 1 ? `${reps[0].name}(${cname})` : `${cname} ${reps.length}명`}`);

export function reportMain(app: App, cPart?: string, kPart?: string): TemplateResult {
  const cls = classes();
  const c = cls.find((x) => x.id === Number(cPart)) ?? cls.find((x) => x.id === EVC.cls) ?? cls[0];
  if (!c) return html`${head({ cond: classCond(app), title: "학생 리포트" })}<div class="content"><div class="empty">반이 없습니다.${setupGo(app, "반")}</div></div>`;
  EVC.cls = c.id;
  const kq = Number(kPart) || 0;
  const key = `${S.termId}:${c.id}:${kq}`;
  if (R.key !== key || R.dirty !== weeklyDirty.n) void load(app, key, c.id, kq);
  if (R.data && R.key === key && R.data.k && !extraOk(R.data.k) && E.key !== `${S.termId}:${R.data.k}`) void loadExtra(app, R.data.k);
  const d = R.key === key ? R.data : null;
  if (V.pickKey !== key) { V.pickKey = key; V.pick.clear(); }
  if (qChanged("classReport", app.route.q)) V.open = app.route.q.o ?? "";
  if (!V.open && V.after) { R.sid = V.after; V.after = ""; }
  const to = (cid: number, k = 0) => go(app.ws, "class", String(S.termId), "report", String(cid), ...(k ? [String(k)] : []));
  // 반이 바뀌어 없는 학생일 때만 첫 학생으로(목록에서 마지막에 본 줄 표시용)
  if (d && !d.students.some((s) => s.student_id === R.sid)) R.sid = d.reports[0]?.student_id ?? d.students[0]?.student_id ?? "";
  // 반 · 차수 = 무엇을 볼지(조건 줄). 학생은 목록에서 고른다(줄을 누르면 보기 창)
  const more = d && d.wins.length ? kSelect(d.wins, d.k, (k) => to(c.id, k)) : nothing;
  const summary = [c.name, d?.wins.length ? `리포트 ${d.k}차` : ""].filter(Boolean).join(" · ");
  const reload = () => { R.dirty = -1; app.redraw(); };
  const picked = d ? d.reports.filter((r) => V.pick.has(r.student_id)) : [];
  if (d) syncViewer(app, d, c.name);
  return html`${head({ cond: classCond(app, { summary, lead: viewTabs(app, "report", "report"), body: condRow(html`${clsSelect(c.id, (id) => to(id, kq))}${more}`) }), title: "학생 리포트", save: saveView(app, "report"), chips: d?.win ? html`<span class="note">${`기간 ${mdText(d.win.label)}`}</span>` : undefined,
    primary: d?.reports.length ? html`<button class="btn pri" ?disabled=${!picked.length} title="체크한 학생 리포트를 한 번에 인쇄(학생마다 새 쪽, 인쇄 창에서 PDF로 저장도 됨)"
      @click=${() => d && printReps(app, d, c.name, picked)}>고른 학생 인쇄${picked.length ? ` (${picked.length}명)` : ""}</button>` : undefined,
    actions: html`${d?.reports.length ? html`<button class="btn" @click=${() => d && printReps(app, d, c.name, d.reports)}>반 전체 인쇄·PDF</button>` : nothing}${classLogButton(app, "report", reload, { extra: c.name })}` })}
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
    load: (sid) => { const r = repOf(sid); if (!r) throw new Error(`${EV} 성적이 없어 리포트가 없습니다.`); return sheet(app, r, cname, d.k, false, d.schools); },
    print: (sid) => { const r = repOf(sid); return r ? printReps(app, d, cname, [r]) : undefined; },
    pdf: (sid) => { const r = repOf(sid); if (!r) return; toast("인쇄 창이 열리면 대상(프린터)에서 ‘PDF로 저장’을 고르세요."); return printReps(app, d, cname, [r]); },
    // 고치러 가기 = 총평 옆 창(리포트에서 사람이 쓰는 칸은 총평뿐 — 점수는 성적 입력에서). 연 기록을 되돌린 뒤에 연다(옆 창은 주소가 바뀌면 닫힘)
    edit: ed ? (sid) => {
      const r = repOf(sid), pushed = V.pushed;
      V.pushed = false; closeViewer(); V.open = "";
      if (!r) return;
      const edit = () => summaryEditor(app, r, d.k);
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

function body(app: App, d: Resp, cid: number, kq: number): TemplateResult {
  if (!d.wins.length) return html`<div class="card"><div class="empty">리포트는 ${EV} 회차가 3회 이상 정해지면(시간표 › 날짜별 회차의 ‘${EV} 회차’ 표시) 3회마다 한 차수씩 만들어집니다. 지금 ${EV} 회차는 ${d.mockCount}개입니다.</div></div>`;
  const w = d.win!, k = d.k;
  const ed = can(app, "scores_weekly", "editor");
  if (!d.students.length) return html`<div class="card"><div class="empty">이 반에 수강생이 없습니다.${can(app, "class", "editor") ? html` <a href=${href(app.ws, "class", String(S.termId), "roster")}>학생·반편성</a>에서 반에 넣습니다.` : nothing}</div></div>`;
  const open = (sid: string) => { V.open = sid; V.pushed = true; location.hash = reportHref(app, cid, kq, sid); };
  const toggle = (sid: string, on: boolean) => { if (on) V.pick.add(sid); else V.pick.delete(sid); app.redraw(); };
  const allOn = d.reports.length > 0 && d.reports.every((r) => V.pick.has(r.student_id));
  void w;
  return html`  <div class="card"><div class="tbox"><table class="t rp-list" aria-label="학생 리포트 목록">
    <thead><tr><th class="c" style="width:64px;text-align:center">선택 <input type="checkbox" aria-label="모두 고르기" .checked=${allOn} ?disabled=${!d.reports.length}
        @change=${(e: Event) => { const on = (e.target as HTMLInputElement).checked; for (const r of d.reports) toggle(r.student_id, on); }}></th>
      <th>학생</th><th>모의 평균</th><th>총평</th><th>실행 계획</th><th>보낸 날</th><th>고치기</th></tr></thead>
    <tbody>${[...d.students].sort((a, b) => Number(!d.reports.some((x) => x.student_id === a.student_id)) - Number(!d.reports.some((x) => x.student_id === b.student_id)) || a.name.localeCompare(b.name, "ko")).map((s) => { const r = d.reports.find((x) => x.student_id === s.student_id);
      const n = linesOf(s.student_id).length, sent = E.sends.find((x) => x.student_id === s.student_id)?.sent_on;
      return html`<tr data-stu=${s.student_id} class=${s.student_id === R.sid ? "pick" : ""}>
        <td class="c">${r ? html`<input type="checkbox" aria-label=${`${s.name} 고르기`} .checked=${V.pick.has(s.student_id)} @change=${(e: Event) => toggle(s.student_id, (e.target as HTMLInputElement).checked)}>` : "-"}</td>
        <td>${r ? html`<button class="pv-open" @click=${() => open(s.student_id)}>${s.name}</button>` : s.name}</td>
        <td class="num">${r ? f1(r.kpi[0]?.v ?? null) : `${EV} 점수 없음`}</td>
        <td>${r ? (r.summary.saved ? "고침" : "자동") : "-"}</td>
        <td>${r ? `${n} / 3` : "-"}</td>
        <td>${sent ?? "-"}</td>
        <td>${ed && r ? html`<button class="btn sm" aria-label=${`${s.name} 리포트 고치기`} @click=${() => summaryEditor(app, r, k)}>고치기</button>` : "-"}</td></tr>`; })}</tbody>
  </table></div></div>`;
}

/** 총평 고치기(옆 창): 칸을 바꾸면 바로 저장(공용 칸 저장 줄 — from · 충돌 창 · 담당 강사 403 안내 · 저장 표시) */
function summaryEditor(app: App, r: Rep, k: number): void {
  const key = `report:${S.termId}:${r.student_id}:${k}`;
  let typed: string | null = null; // 칸에 쓰는 중인 글(바꿈 change 로 저장을 보내기 전). 닫거나 옮기면 고친 것으로 묻는다
  // 총평 칸 저장. from = 보던 저장본(저장본이 없으면 "" — 자동 문안은 저장본이 아님). 빈 글 = 저장본을 지워 자동 문안으로
  const save = (text: string, reset = false, redraw?: () => void): boolean => {
    // 3000자 넘으면 보내지 않고 알림. 칸의 글은 그대로 두어 줄여서 다시 저장할 수 있게(서버도 거절)
    if (!reset && text.trim().length > 3000) { toast(`총평은 3000자까지 쓸 수 있습니다. 지금 ${text.trim().length}자입니다. 줄여 주세요.`, "bad"); return false; }
    const body = reset ? "" : text;
    void cellSave({
      app, screen: "report", key, label: `${r.name} 리포트 ${k}차 총평`, raw: body, before: r.summary.saved ? r.summary.text : "",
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
      drop: () => { weeklyDirty.n++; app.redraw(); redraw?.(); }, // 서버가 막음(담당 강사의 남의 반 학생 등) → 서버 값으로 다시 읽고 칸도 되돌림
    });
    return true;
  };
  openSheet(`${r.name} 리포트 ${k}차 고치기`, (_close, redraw) => html`<div class="db"><div class="rp-sum">
      <textarea ${grow()} aria-label="총평" .value=${live(r.summary.text)} @input=${(e: Event) => { typed = (e.target as HTMLTextAreaElement).value; }}
        @change=${(e: Event) => { if (save((e.target as HTMLTextAreaElement).value, false, redraw)) typed = null; }}></textarea>
      <div class="rp-tools"><span class="note">${r.summary.saved ? "저장된 총평 · 고치면 바로 저장" : "자동 문안 · 고치면 바로 저장"}</span>
        <button class="btn sm" @click=${() => { typed = null; save("", true, redraw); }}>자동 문안 다시 넣기</button></div></div>
      <p class="note">리포트 1쪽 맨 위 총평 칸에 들어갑니다. 비우고 저장하면 자동 문안으로 돌아갑니다.</p>
      ${planEditor(app, r, k, redraw)}</div>`,
    { subtitle: () => `${r.name} · 리포트 ${k}차`, dirty: () => typed !== null && typed !== r.summary.text, leave: null }); // 칸 저장 실패는 창 없이도 알림·저장 표시로 보임(dialog.ts leave 주석) — 학생 상세(dash)와 같게
}

const kpiCls = (v: number | null, c: number | null) => v == null || c == null ? "" : v - c >= 0 ? "p" : "n";

function sheet(app: App, r: Rep, cname: string, k: number, _editable: boolean, _schools: [string, number][]): TemplateResult {
  const a = 3 * k - 2, b = 3 * k;
  const term = S.meta?.terms.find((t) => t.id === S.termId)?.name ?? "";
  const course = S.meta?.courses.find((x) => x.id === S.courseId)?.name ?? "";
  const org = wsName(app); // 학원 이름은 서버가 준 작업공간 이름(코드에 적지 않음)
  // 머리·꼬리 = 출력물 공용 틀(shared/ui/paper.ts): 출력물 로고 · 기관 이름 · 제목 · 한 줄 정보 / 만든 날 · 쪽 · 작업공간 이름
  const meta: PaperMeta = { ws: app.ws, org, title: "학습 성취 분석 리포트", info: `${course} · ${term} · 리포트 ${k}차 (${EV} ${a}~${b}회차) · ${r.name}` };
  const page = (n: number, inner: TemplateResult) => paperSheet(meta, inner, { page: n, pages: 3, cls: "rp-page" });
  const h = r.habit;
  return html`<div class="rp-sheet">
  ${page(1, html`
    <div class="rp-id"><span class="namebox">${r.name}</span><span class="pill t">${cname}</span>
      <span class="pill">${term} · <span class="nw">리포트 ${k}차</span> <span class="nw">(${EV} ${a}~${b}회차)</span></span>${r.hope1 ? html`<span class="pill">1지망 ${r.hope1}</span>` : nothing}${r.hope2 ? html`<span class="pill">2지망 ${r.hope2}</span>` : nothing}</div>
    <div class="rp-sum"><p>${r.summary.text}</p>
      <div class="rp-kpi">${r.kpi.map((x) => html`<div><span>${x.l}${partTag(x.part)}</span><b>${f1(x.v)}</b> <em class=${kpiCls(x.v, x.c)}>${x.v != null && x.c != null ? sg(x.v - x.c) : ""}</em><small>반 평균 ${f1(x.c)}</small></div>`)}</div></div>
    <h3 class="rp-h"><span class="dot">1</span>${EV} 흐름 <small>환산 총점 200점 · 학생 / 반 평균 / 1지망 합격 안전선 · 연한 칸이 이번 기간</small></h3>
    <div class="rp-card">${trendFromSeries(r.name, r.chart)}</div>
    <div class="rp-call"><b>이 차트에서 보이는 것</b>${r.chartNote}</div>
    <div class="two rp-two"><div class="rp-box g"><b>이번 기간 강점</b><ul>${r.good.length ? r.good.map((x) => html`<li>${x}</li>`) : html`<li>반 평균 수준에서 고르게 유지</li>`}</ul></div>
      <div class="rp-box b"><b>보완할 점</b><ul>${r.bad.length ? r.bad.map((x) => html`<li>${x}</li>`) : html`<li>반 평균보다 크게 낮은 항목 없음</li>`}</ul></div></div>
  `)}
  ${page(2, html`
    <h3 class="rp-h"><span class="dot">2</span>${EV} 성적표 <small>${a}~${b}회차 · 과목별 원점수 · 평균 · 상위 %</small></h3>
    ${mockTable(r.mock)}
    <h3 class="rp-h"><span class="dot">3</span>지원 가능 영재학교 <small>최근 ${EV} 3개 회차 · 우리 판단 ${r.rec ? `${r.rec.gname} (${r.rec.pv})` : "-"}</small></h3>
    ${admTable(r)}
    <p class="note">커트라인은 합격 안전선(합격률 80% 이상)입니다. 안전선에 못 미쳐도 합격할 수 있습니다. 안전: 안전선 이상 · 근접: −10점 이내 · 소신: −20점 이내 · 도전: 그 아래</p>
    <h3 class="rp-h"><span class="dot">4</span>과목별 성취 <small>과목 종합점수 · 점선 반 평균</small></h3>
    <div class="rp-card fill">${barsChart(r.bars)}</div>
  `)}
  ${page(3, html`
    <h3 class="rp-h"><span class="dot">5</span>학습 태도 · 과제</h3>
    <div class="tbox"><table class="t rp-t"><thead><tr><th>출결 점수</th><th>과제 평균</th><th>발표</th><th>위클리테스트</th><th>오답노트 미흡</th><th>이론노트 미흡</th></tr></thead>
      <tbody><tr><td>${f1(h.att)} <span class="note">반 ${f1(h.attAvg)}</span></td><td>${h.hwL} <span class="note">${f1(h.hw)}점 · 반 ${f1(h.hwAvg)}</span></td>
        <td>${h.act}회 <span class="note">반 ${f1(h.actAvg)}회</span></td><td>${f1(h.test)} <span class="note">반 ${f1(h.testAvg)}</span></td>
        <td>${h.ntM}회 <span class="note">반 ${f1(h.ntMAvg)}회</span></td><td>${h.ntS}회 <span class="note">반 ${f1(h.ntSAvg)}회</span></td></tr></tbody></table></div>
    ${r.care ? html`<div class="rp-care"><b>학원 사후관리</b><span>${mdText(r.care)}</span></div>` : nothing}
    <h3 class="rp-h"><span class="dot">6</span>다음 리포트까지 실행 계획 <small>학원에서 할 일 · 가정에서 함께해 주실 일</small></h3>
    <div class="rp-plan">${planOf(r).map((x, i) => html`<div class="pl"><span class="pn">${i + 1}</span><div class="pt"><b>${x.t}</b><span class="pill ${x.tag === "학원" ? "t" : ""}">${x.tag}</span></div>
      <div class="pd"><p><b>학원</b>${x.a}</p><p><b>가정</b>${x.h}</p></div><div class="pg"><span>목표</span>${x.goal}</div></div>`)}</div>
  `)}</div>`;
}

function mockCell(c: MockCell, sum: boolean, conv = false): TemplateResult {
  if (c.v == null) return html`<td class="c" colspan="3">-</td>`;
  return html`<td class="num ${sum ? "b" : ""}" style=${conv ? "color:var(--accent)" : ""}>${conv ? f1(c.v) : c.v}<small>${c.max != null ? `/${c.max}` : ""}</small></td><td class="num">${f1(c.avg)}</td><td class="num pc">${c.pct == null ? "-" : `${c.pct}%`}</td>`;
}
function mockTable(ms: MockTable[]): TemplateResult {
  if (!ms.length) return html`<p class="note">이 기간에는 원점수가 입력된 ${EV}가 없습니다.</p>`;
  const rows = ms[0].rows;
  return html`<div class="tbox"><table class="t rp-t rk"><thead><tr><th rowspan="2">과목</th>${ms.map((m) => html`<th colspan="3" class="c"><span class="nw">${m.round}회차</span> · <span class="nw">${mdText(m.date)}</span>${m.miss ? html` <span class="chip warn" title=${`안 본 과목: ${m.miss.join("·")} — 본 과목만으로 계산`}>일부 과목</span>` : nothing}</th>`)}</tr>
    <tr>${ms.map(() => html`<th class="num">원점수</th><th class="num">평균</th><th class="num">상위 %</th>`)}</tr></thead>
    <tbody>${rows.map((row, i) => html`<tr class=${row.sum ? "sumr" : ""}><td>${row.sum ? html`<b>${row.label}</b>` : row.label}</td>${ms.map((m) => mockCell(m.rows[i].c, row.sum))}</tr>`)}
      <tr class="sumr cv"><td><b>환산 총점</b></td>${ms.map((m) => mockCell(m.conv, true, true))}</tr></tbody></table></div>
    <p class="note">환산 총점 = 수학 100환산 × 비율 + 과학 100환산 × 비율 (200점 만점, 기본 수학 60 : 과학 40) · 평균·상위 %는 그 회차를 본 학생 모두 기준(상위 % = 석차 ÷ 본 학생 수, 작을수록 잘함) · 합계·만점은 그 학생의 반이 그 회차에 본 과목만(반마다 과목이 다르면 상위 %는 만점 대비 백분율로)${ms.some((m) => m.miss) ? html` · <b>일부 과목</b>: 그 회차에 안 본 과목(${ms.filter((m) => m.miss).map((m) => `${m.round}회 ${m.miss!.join("·")}`).join(", ")})은 빼고 본 과목만으로 합계·환산 총점을 냈습니다` : nothing}</p>`;
}
/** 종이 한 쪽에 맞게: 그 기간에 커트라인이 있는 학교 + 1·2지망 학교만(학교 8곳 모두 커트라인이 없으면 한 줄 안내) */
function admTable(r: Rep): TemplateResult {
  const rows = r.adm.filter((a) => a.cut != null || r.hopeG[0] === a.gi || r.hopeG[1] === a.gi);
  if (!rows.length) return html`<p class="note">이 기간의 모의고사에 커트라인이 없어 지원 가능 판단을 하지 않았습니다.</p>`;
  return html`<div class="tbox"><table class="t rp-t"><thead><tr><th>영재학교</th><th class="num">안전선 평균</th><th class="num">학생 평균</th><th class="num">차이</th><th>판단</th><th>지망</th></tr></thead>
    <tbody>${rows.map((a) => html`<tr><td><b>${schoolLabel(a.gname)}</b></td><td class="num">${a.cut == null ? html`<span class="note">커트라인 없음</span>` : f1(a.cut)}</td><td class="num" style="white-space:nowrap">${f1(a.stu)}${partTag(a.part)}</td>
      <td class="num" style=${a.m == null ? "" : a.m >= 0 ? "color:var(--ok);font-weight:800" : "color:var(--warn);font-weight:800"}>${a.m == null ? "-" : sg(a.m)}</td>
      <td>${a.pv ? html`<span class="chip ${pvClass(a.pv)}">${a.pv}</span>` : html`<span class="note">-</span>`}</td>
      <td style="white-space:nowrap">${r.hopeG[0] === a.gi ? html`<span class="chip info">1지망</span>` : nothing} ${r.hopeG[1] === a.gi ? html`<span class="chip">2지망</span>` : nothing}</td></tr>`)}</tbody></table></div>`;
}

/** 리포트 차수 고르기(조건 줄) */
function kSelect(wins: Win[], k: number, on: (k: number) => void): TemplateResult {
  return cf(html`<select class="sel" style=${SEL_W} aria-label="리포트 차수" @change=${(e: Event) => on(Number((e.target as HTMLSelectElement).value))}>
    ${wins.map((x) => html`<option value=${String(x.k)} ?selected=${x.k === k}>${`리포트 ${x.k}차 · ${3 * x.k - 2}~${3 * x.k}회`}</option>`)}</select>`);
}

/** 학생 리포트 › 발송 기록(보기 탭): 반 · 차수마다 학생별 보낸 날 · 보낸 사람 · 메모(칸 하나씩 저장 — 안내장 발송 기록과 같은 표) */
export function reportSendMain(app: App, cPart?: string, kPart?: string): TemplateResult {
  const cls = classes();
  const c = cls.find((x) => x.id === Number(cPart)) ?? cls.find((x) => x.id === EVC.cls) ?? cls[0];
  const hd0 = (body?: TemplateResult, summary = "") => head({ cond: classCond(app, { summary, lead: viewTabs(app, "report", "reportsend"), body }), title: "학생 리포트", save: saveView(app, "plan") });
  if (!c) return html`${hd0()}<div class="content"><div class="empty">반이 없습니다.${setupGo(app, "반")}</div></div>`;
  EVC.cls = c.id;
  const kq = Number(kPart) || 0;
  const key = `${S.termId}:${c.id}:${kq}`;
  if (R.key !== key || R.dirty !== weeklyDirty.n) void load(app, key, c.id, kq);
  const d = R.key === key ? R.data : null;
  const to = (cid: number, k = 0) => go(app.ws, "class", String(S.termId), "reportsend", String(cid), ...(k ? [String(k)] : []));
  if (d && d.k && E.key !== `${S.termId}:${d.k}`) void loadExtra(app, d.k);
  const body = condRow(html`${clsSelect(c.id, (id) => to(id, kq))}${d && d.wins.length ? kSelect(d.wins, d.k, (k) => to(c.id, k)) : nothing}${E.sends && d?.k ? sentNote(d.students.length) : nothing}`);
  const hd = hd0(body, [c.name, d?.k ? `리포트 ${d.k}차` : ""].filter(Boolean).join(" · "));
  if (R.err) return html`${hd}<div class="content">${failHere(R.err, () => { R.key = ""; R.err = ""; app.redraw(); })}</div>`;
  if (!d || (d.k && !extraOk(d.k))) return html`${hd}<div class="loading">불러오는 중…</div>`;
  if (!d.wins.length) return html`${hd}<div class="content"><div class="card"><div class="empty">아직 리포트 차수가 없습니다(${EV} 회차 3회마다 한 차수).</div></div></div>`;
  return html`${hd}<div class="content">${sendsTable(app, { kind: "report", k: d.k, cls: c.id, sends: E.sends })}</div>`;
}

/** 고치기 옆 창의 실행 계획(3줄 × 제목 · 학원 · 가정 · 목표). 칸을 옮기면 그 칸만 저장. 빈 칸은 종이에 자동 문안이 그대로 나간다 */
function planEditor(app: App, r: Rep, k: number, redraw: () => void): TemplateResult {
  const auto = r.plan;
  const val = (line: number, f: PlanF) => E.plans.find((p) => p.student_id === r.student_id && p.line === line)?.[f] ?? "";
  const put = (line: number, f: PlanF, v: string) => {
    const cur = E.plans.find((p) => p.student_id === r.student_id && p.line === line);
    if (cur) cur[f] = v; else E.plans.push({ student_id: r.student_id, line, title: "", academy: "", home: "", goal: "", ver: 0, [f]: v });
    E.plans = E.plans.filter((p) => p.title || p.academy || p.home || p.goal);
  };
  const autoOf = (line: number, f: PlanF) => { const a = auto[line - 1]; return a ? (f === "title" ? a.t : f === "academy" ? a.a : f === "home" ? a.h : a.goal) : ""; };
  const save = (line: number, f: PlanF, label: string, v: string, before: string) => void cellSave({
    app, screen: "report", key: `rplan:${S.termId}:${r.student_id}:${k}:${line}:${f}`, label: `${r.name} 실행 계획 ${line} ${label}`, raw: v, before,
    put: async (from) => {
      const x = await api<{ conflict?: boolean; value: unknown }>("reportPlanSave", { term_id: S.termId, student_id: r.student_id, k, line, field: f, value: v, from: String(from ?? "") });
      if (x.conflict) return { conflict: x.value };
      put(line, f, String(x.value ?? "")); redraw(); app.redraw();
      return { value: x.value };
    },
    show: (x) => String(x ?? "") || "(빈칸)",
    set: (x) => { put(line, f, String(x ?? "")); redraw(); },
  });
  return html`<h3 style="margin:var(--sp-5) 0 var(--sp-2)">실행 계획</h3>
    <p class="note">비운 칸은 리포트에 자동 문안이 나갑니다(흐린 글).</p>
    ${[1, 2, 3].map((line) => html`<fieldset class="card" style="padding:var(--sp-3);margin-bottom:var(--sp-3)"><legend class="note">${`${line}줄`}</legend><div class="form">
      ${PLAN_F.map(([f, label, max]) => { const v = val(line, f); return html`<label class="fld full"><span>${label}</span>
        <textarea ${grow()} maxlength=${max} aria-label=${`실행 계획 ${line} ${label}`} placeholder=${autoOf(line, f)} .value=${live(v)}
          @change=${(e: Event) => save(line, f, label, (e.target as HTMLTextAreaElement).value, v)}></textarea></label>`; })}
    </div></fieldset>`)}`;
}

/** 반 고르기(조건 줄 — 보기 탭과 모양이 겹치지 않게 고르기) */
function clsSelect(cur: number, on: (id: number) => void): TemplateResult {
  return cf(html`<select class="sel" style=${SEL_W} aria-label="반" @change=${(e: Event) => on(Number((e.target as HTMLSelectElement).value))}>
    ${classes().map((c) => html`<option value=${String(c.id)} ?selected=${c.id === cur}>${c.name}</option>`)}</select>`);
}

/** 조건 줄 끝 작은 글: 보낸 학생 수(이 반 · 이 차수) */
function sentNote(n: number): TemplateResult {
  const sent = E.sends.filter((x) => x.sent_on && R.data?.students.some((s) => s.student_id === x.student_id)).length;
  return html`<span class="note" style="margin-left:auto">${`보낸 학생 ${sent} / ${n}명`}</span>`;
}
