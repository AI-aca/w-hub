// 수업 › 평가 › 과목 경보: 저장된 기록으로 회차마다 자동 계산(서버 lib/weekly_alerts.ts, 참고사이트 computeAlerts 와 같은 규칙).
// 교사별(로그인한 강사가 기본) · 반별(담임) · 전체 현황(관리 권한). 조치 기록을 남기면 상태가 바뀐다. 성적 입력 화면에도 이번 회 경보를 띄운다.
// 교사·반 = 무엇을 볼지 → 조건 줄(화면_기준 3-0), 요약 복사 = 머리 오른쪽 보조 단추, 상태(처리할 경보·조치 완료·전체)는 목록 바로 위 거르기. 학생 이름 → 학생 상세.
import { html, nothing, type TemplateResult } from "lit-html";
import { stuHref } from "../../shared/core/sturoute";
import { api } from "../../shared/core/api";
import { href, markQ, parseRoute, qChanged } from "../../shared/core/route";
import { errMsg, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { type Fu, fuDirty, fuForm, logLines, md } from "./followup";
import { classes, className, S, staffName, subjName, subjects } from "./state";
import { classCond } from "./cond";
import { weeklyDirty } from "./weekly";
import { EV } from "../../shared/core/class_words";
const ver = () => `${weeklyDirty.n}:${fuDirty.n}`;

export interface Alert {
  id: string; student_id: string; name: string; class_id: number; subject_id: number; staff_id: string | null; week: number; week_label: string;
  date: string; due: string; rs: { t: string; x: string }[]; st: "wait" | "over" | "done" | "late"; days: number | null; left: number | null; logs: Fu[];
}
interface Cfg { drop: number; gap: number; rep: number; days: number }
interface Resp { alerts: Alert[]; cfg: Cfg; today: string; assign: { class_id: number; subject_id: number; staff_id: string }[]; me_staff: string | null }

const A = { key: "", dirty: "", data: null as Resp | null, err: "", mode: "t" as "t" | "c" | "a", t: null as string | null, c: 0, f: "open" as "open" | "done" | "all", open: "" };
export const isOpen = (a: Alert) => a.st === "wait" || a.st === "over";

async function load(app: App, key: string): Promise<void> {
  A.key = key; A.dirty = ver(); A.err = "";
  try { const d = await api<Resp>("alertsTerm", { term_id: S.termId }); if (A.key === key) A.data = d; }
  catch (e) { if (A.key === key) A.err = errMsg(e); }
  app.redraw();
}
function ensure(app: App): Resp | null {
  const key = String(S.termId);
  if (A.key !== key) A.data = null;
  if (A.key !== key || A.dirty !== ver()) void load(app, key);
  return A.data;
}
const mine = (d: Resp) => d.me_staff && d.assign.some((x) => x.staff_id === d.me_staff) ? d.me_staff : null;

/** 왼쪽 메뉴 숫자: 내 담당(강사 계정이면) 또는 전체의 처리할 경보 수 */
export function alertBadge(app: App): string {
  if (!S.termId || !can(app, "scores_weekly", "viewer")) return "";
  const d = ensure(app);
  if (!d) return "";
  const me = mine(d);
  const n = d.alerts.filter((a) => isOpen(a) && (!me || a.staff_id === me)).length;
  return n ? String(n) : "";
}

export const stChip = (a: Alert) => a.st === "wait" ? html`<span class="chip info">대응 대기 · D-${Math.max(0, a.left ?? 0)}</span>`
  : a.st === "over" ? html`<span class="chip bad">기한 경과 +${-(a.left ?? 0)}일</span>`
  : a.st === "done" ? html`<span class="chip ok">조치 완료 · ${a.days}일</span>` : html`<span class="chip warn">늦은 조치 · ${a.days}일</span>`;
export const reasons = (a: Alert) => html`<div class="al-rs">${a.rs.map((r) => html`<span class="al-r al-${r.t}">${r.x}</span>`)}</div>`;

function stats(L: Alert[]) {
  const done = L.filter((a) => !isOpen(a)), inT = done.filter((a) => a.st === "done"), judged = L.filter((a) => a.st !== "wait").length;
  const days = done.map((a) => a.days ?? 0);
  return { n: L.length, open: L.filter(isOpen).length, over: L.filter((a) => a.st === "over").length, wait: L.filter((a) => a.st === "wait").length,
    done: done.length, rate: done.length && judged ? inT.length / judged * 100 : null, avg: days.length ? days.reduce((x, y) => x + y, 0) / days.length : null };
}
const tiles = (s: ReturnType<typeof stats>, cfg: Cfg) => html`<div class="kpis">
  <div class="kpi"><div class="k">처리할 경보</div><div class="v" style=${s.open ? "color:var(--bad)" : ""}>${s.open}<small>건</small></div><div class="s">대응 대기 ${s.wait} · 기한 경과 ${s.over}</div></div>
  <div class="kpi"><div class="k">조치 완료</div><div class="v">${s.done}<small>/ ${s.n}건</small></div><div class="s">늦은 조치 포함</div></div>
  <div class="kpi"><div class="k">기한 내 대응률</div><div class="v">${s.rate == null ? "-" : s.rate.toFixed(0)}<small>%</small></div><div class="s">기한 ${cfg.days}일 안에 조치 기록</div></div>
  <div class="kpi"><div class="k">평균 대응 일수</div><div class="v">${s.avg == null ? "-" : s.avg.toFixed(1)}<small>일</small></div><div class="s">경보 뒤 첫 조치까지</div></div></div>`;

function summary(L: Alert[], title: string, today: string): string {
  const O = L.filter(isOpen);
  return `[과목 경보] ${title} · 처리할 경보 ${O.length}건 (${md(today)} 기준)\n` + O.map((a) =>
    `- ${md(a.date)} ${className(a.class_id)} ${a.name} ${subjName(a.subject_id)}: ${a.rs.map((r) => r.x).join(", ")} [${a.st === "over" ? "기한 경과" : `D-${Math.max(0, a.left ?? 0)}`}]`).join("\n");
}
async function copy(text: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast("경보 요약을 복사했습니다. 메신저에 붙여넣으세요.", "ok"); }
  catch { toast("복사하지 못했습니다. 브라우저 권한을 확인하세요.", "bad"); }
}

function table(app: App, L: Alert[], showT: boolean): TemplateResult {
  if (!L.length) return html`<div class="card"><div class="empty">해당하는 경보가 없습니다.</div></div>`;
  const ed = can(app, "scores_weekly", "editor");
  const toStudent = can(app, "students", "viewer"); // 학생 이름 → 학생 상세(화면_기준 1-8)
  const after = () => { A.dirty = ""; A.open = ""; app.redraw(); };
  return html`<div class="card tbox" style="overflow:auto"><table class="t fu"><thead><tr><th>회차</th><th>학생</th><th>과목</th><th>경보 사유</th><th class="c">상태</th><th>조치 기록</th><th></th></tr></thead>
    <tbody>${L.map((a) => html`<tr class=${a.st === "over" ? "warnrow" : ""}>
      <td style="white-space:nowrap"><b>${md(a.date)}</b> <span class="note">${a.week_label === a.date ? `${a.week}회` : a.week_label}</span></td>
      <td style="white-space:nowrap"><b>${toStudent ? html`<a href=${stuHref(app.ws, "class", a.student_id)} title="학생 상세로">${a.name}</a>` : a.name}</b> <span class="note">${className(a.class_id)}</span></td>
      <td style="white-space:nowrap">${subjName(a.subject_id)}${showT ? html` <span class="note">${staffName(a.staff_id)}</span>` : nothing}</td>
      <td>${reasons(a)}</td><td class="c">${stChip(a)}</td><td>${logLines(app, a.logs.slice(0, 2), after)}</td>
      <td class="c">${ed ? html`<button class="btn sm" @click=${() => { A.open = A.open === a.id ? "" : a.id; app.redraw(); }}>+ 조치</button>` : nothing}</td></tr>
      ${A.open === a.id ? fuForm({ student_id: a.student_id, subject_id: a.subject_id, staff_id: a.staff_id, from: a.date, alert_key: a.id, hint: "내용 (예: 오답 유형 보충 40분, 학부모 전화 15분)" }, 7,
        () => { A.open = ""; app.redraw(); }, after) : nothing}`)}</tbody></table></div>`;
}

/** 주소의 보기 칸 ↔ 보기(한 화면 안의 갈래라 머리 탭 줄, 미리 훑기 ⑥) */
const MODE_KEY = { t: "teacher", c: "class", a: "all" } as const;
const MODE_OF: Record<string, typeof A.mode> = { teacher: "t", class: "c", all: "a" };
/** 화면 안에서 교사·상태를 바꾸면 주소 조건도 그 값으로 — 홈 카드를 다시 누르면(다른 조건) 홈이 센 범위로 다시 연다 */
const Q_KEY = "class-alerts";
const keepQ = () => markQ(Q_KEY, A.mode === "t" ? { t: A.t ?? "", f: A.f } : { f: A.f });

export function alertsMain(app: App, mPart?: string): TemplateResult {
  const d = ensure(app);
  const adm = can(app, "scores_weekly", "admin");
  const want = MODE_OF[mPart ?? ""];
  if (want && A.mode !== want) { A.mode = want; A.open = ""; }
  // 홈에서 연 길(주소 ?t=교사&f=상태 — home/go.ts)은 이 창이 기억한 고름보다 앞선다. 왼쪽 목록·탭(조건 없음)으로 들어오면 기억 그대로(항목 117 누름 점검 #10)
  const q = parseRoute().q, qq = Object.fromEntries(Object.entries({ t: q.t ?? "", f: q.f ?? "" }).filter(([, v]) => v));
  if (qChanged(Q_KEY, qq)) {
    if (q.t) { A.t = q.t; A.open = ""; }
    if (q.f === "open" || q.f === "done" || q.f === "all") A.f = q.f;
  }
  // 전체 현황(읽기)은 실전특강 경보를 볼 수 있는 계정 모두(총괄 결정: 교사별 보기에서 교사를 하나씩 골라 모든 교사의 경보를 이미 읽음 — 서버 alertsTerm 은 열람부터 전부 줌).
  // 조치 기록 단추·경보 기준 안내는 지금 권한 그대로(편집·관리)
  const modes: [typeof A.mode, string][] = [["t", "교사별"], ["c", "반별 (담임)"], ["a", "전체 현황"]];
  // 고른 보기에서 무엇을 볼지(교사·반)와 요약 복사 단추를 먼저 정한다 → 머리(조건 줄·오른쪽 단추)에 놓음
  let L: Alert[] = [], title = "", more: { summary: string; body: TemplateResult } | undefined, copyBtn: TemplateResult | typeof nothing = nothing, pickFirst = "";
  if (d && A.mode === "t") {
    const staffIds = [...new Set(d.assign.map((x) => x.staff_id))].sort((a, b) => staffName(a).localeCompare(staffName(b), "ko"));
    const T = A.t && staffIds.includes(A.t) ? A.t : mine(d);
    more = { summary: T ? staffName(T) : "교사 고르기", body: cf(html`<select class="sel" style="width:auto" aria-label="교사"
      @change=${(e: Event) => { A.t = (e.target as HTMLSelectElement).value || null; A.open = ""; keepQ(); app.redraw(); }}><option value="" ?selected=${!T}>교사 고르기</option>
      ${staffIds.map((id) => html`<option value=${id} ?selected=${id === T}>${staffName(id)}</option>`)}</select>`, "교사") };
    L = T ? d.alerts.filter((a) => a.staff_id === T) : [];
    title = T ? staffName(T) : "";
    if (!T) pickFirst = "교사를 고르면 담당 반·과목 경보만 모아 보여 줍니다(조건 줄의 ‘교사’). 강사 계정과 연결된 선생님은 자동으로 고릅니다.";
  } else if (d && A.mode === "c") {
    const cls = classes();
    const k = cls.find((x) => x.id === A.c) ?? cls[0];
    if (k) {
      const hr = staffName(k.homeroom_staff_id) || "미정";
      more = { summary: `${k.name} · 담임 ${hr}`, body: html`${cf(html`<div class="seg" role="tablist" aria-label="반">${cls.map((x) => html`<button role="tab" class=${x.id === k.id ? "on" : ""}
        aria-selected=${x.id === k.id ? "true" : "false"} @click=${() => { A.c = x.id; A.open = ""; app.redraw(); }}>${x.name}</button>`)}</div>`)}<span class="note">담임 ${hr}</span>` };
      L = d.alerts.filter((a) => a.class_id === k.id);
      title = `${k.name} (담임 ${hr})`;
    } else pickFirst = "반이 없습니다. 실전특강 설정 › 과정·반에서 반을 먼저 넣으세요.";
  }
  if (d && A.mode !== "a" && !pickFirst) copyBtn = html`<button class="btn" ?disabled=${!L.some(isOpen)} @click=${() => copy(summary(L, title, d.today))}>경보 요약 복사</button>`;
  if (d && A.mode === "a") copyBtn = html`<button class="btn" ?disabled=${!d.alerts.some(isOpen)} @click=${() => copy(summary(d.alerts, "전체", d.today))}>전체 요약 복사</button>`;
  const hd = head({ cond: classCond(app, more), title: "과목 경보", actions: copyBtn === nothing ? undefined : copyBtn,
    tabs: modes.map(([v, l]) => ({ key: v, label: l, href: href(app.ws, "class", String(S.termId), "alerts", MODE_KEY[v]) })), tab: A.mode });
  if (A.err) return html`${hd}<div class="content">${failHere(A.err, () => { A.key = ""; A.err = ""; app.redraw(); })}</div>`;
  if (!d) return html`${hd}<div class="content"><div class="loading">계산 중…</div></div>`;
  const c = d.cfg;
  const rule = html`<p class="lead note">점수를 저장할 때마다 회차별로 자동 계산합니다. 경보 조건: ${EV} 반 평균 대비 위치가 직전 ${EV}보다 ${c.drop}점 이상 내려가거나 반 평균보다 ${c.gap}점 이상 낮음(100점 환산, 시험 난이도 영향 제외)
    · 테스트 ${c.rep}회 연속 하락 · 과제 C·D ${c.rep}회 연속 · 노트 미흡 ${c.rep}회 연속 · 결석·지각 최근 3회 중 ${c.rep}회. 수업일부터 ${c.days}일 안에 조치 기록이 없으면 기한 경과로 바뀝니다.
    ${adm ? "경보 기준은 실전특강 설정 › 평가·경보 기준에서 바꿉니다." : ""}</p>`;
  if (A.mode === "a") return html`${hd}<div class="content">${overall(app, d, rule)}</div>`;
  if (pickFirst) return html`${hd}<div class="content">${rule}<div class="card"><div class="empty">${pickFirst}</div></div></div>`;
  const s = stats(L);
  const filt = A.f === "open" ? L.filter(isOpen) : A.f === "done" ? L.filter((a) => !isOpen(a)) : L;
  return html`${hd}<div class="content">${rule}${tiles(s, c)}
    <div class="pickbar"><div class="seg" role="tablist" aria-label="상태">${([["open", `처리할 경보 ${s.open}`], ["done", `조치 완료 ${s.done}`], ["all", `전체 ${s.n}`]] as [typeof A.f, string][])
      .map(([v, l]) => html`<button role="tab" class=${A.f === v ? "on" : ""} aria-selected=${A.f === v ? "true" : "false"} @click=${() => { A.f = v; keepQ(); app.redraw(); }}>${l}</button>`)}</div></div>
    ${table(app, filt, A.mode === "c")}</div>`;
}

function overall(app: App, d: Resp, rule: TemplateResult): TemplateResult {
  const all = d.alerts, s = stats(all);
  const staffIds = [...new Set(d.assign.map((x) => x.staff_id))].sort((a, b) => staffName(a).localeCompare(staffName(b), "ko"));
  const subs = subjects().filter((x) => all.some((a) => a.subject_id === x.id) || d.assign.some((y) => y.subject_id === x.id));
  const open = all.filter(isOpen).sort((a, b) => (a.st === "over" ? 0 : 1) - (b.st === "over" ? 0 : 1) || a.due.localeCompare(b.due));
  return html`${rule}${tiles(s, d.cfg)}
  <div class="card" style="margin-bottom:12px;overflow:auto"><div class="ch"><b>교사별 대응 현황</b><span class="note">줄을 누르면 그 교사의 경보 목록</span></div>
    <div class="tbox"><table class="t"><thead><tr><th>교사</th><th>담당</th><th class="num">경보</th><th class="num">대응 대기</th><th class="num">기한 경과</th><th class="num">조치 완료</th><th class="num">기한 내 대응률</th><th class="num">평균 대응</th></tr></thead>
    <tbody>${staffIds.map((id) => { const t = stats(all.filter((a) => a.staff_id === id)); return html`<tr class="click ${t.over ? "warnrow" : ""}" @click=${() => { A.t = id; A.f = "open"; location.hash = href(app.ws, "class", String(S.termId), "alerts", "teacher"); }}>
      <td><b>${staffName(id)}</b></td><td>${d.assign.filter((x) => x.staff_id === id).map((x) => `${className(x.class_id)} ${subjName(x.subject_id)}`).join(" · ")}</td>
      <td class="num">${t.n}</td><td class="num">${t.wait}</td><td class="num" style=${t.over ? "color:var(--bad);font-weight:800" : ""}>${t.over}</td><td class="num">${t.done}</td>
      <td class="num">${t.rate == null ? "-" : t.rate.toFixed(0) + "%"}</td><td class="num">${t.avg == null ? "-" : t.avg.toFixed(1) + "일"}</td></tr>`; })}</tbody></table></div></div>
  <div class="card" style="margin-bottom:12px;overflow:auto"><div class="ch"><b>과목·반별 경보 수</b><span class="note">학기 전체 · 괄호는 지금 처리할 경보</span></div>
    <div class="tbox"><table class="t"><thead><tr><th>반</th>${subs.map((x) => html`<th class="c">${x.name}</th>`)}<th class="c">합계</th></tr></thead>
    <tbody>${classes().map((k) => { const r = all.filter((a) => a.class_id === k.id); return html`<tr><td><b>${k.name}</b></td>${subs.map((x) => {
      const q = r.filter((a) => a.subject_id === x.id), o = q.filter(isOpen).length;
      return html`<td class="c">${q.length}${o ? html` <b style="color:var(--bad)">(${o})</b>` : nothing}</td>`; })}<td class="c"><b>${r.length}</b></td></tr>`; })}</tbody></table></div></div>
  <h3 style="margin:16px 0 8px">지금 처리할 경보 <span class="note">기한 경과 먼저</span></h3>${table(app, open, true)}`;
}

/** 성적 입력 화면: 고른 칸(회차 × 반)의 이번 회 그 과목 경보 */
const IN = { cell: "", key: "", list: [] as Alert[] };
export function inputAlerts(app: App, sid: number, cid: number, dirty: number): TemplateResult {
  const cell = `${S.termId}:${sid}:${cid}`, key = `${cell}:${dirty}`;
  if (IN.cell !== cell) { IN.cell = cell; IN.list = []; }
  if (IN.key !== key) {
    IN.key = key;
    void api<Resp>("alertsTerm", { term_id: S.termId, session_id: sid, class_id: cid })
      .then((d) => { if (IN.key === key) { IN.list = d.alerts; app.redraw(); } }).catch(() => { /* 경보는 보조 정보: 실패해도 입력은 계속 */ });
  }
  const L = IN.list;
  if (!L.length) return html``;
  return html`<div class="callout warn al-in"><b>이번 회 ${subjName(L[0].subject_id)} 경보 ${L.length}명</b>
    ${L.map((a) => html`<span class="al-p"><b>${a.name}</b> ${a.rs.map((r) => r.x).join(", ")}</span>`)}
    <a class="btn sm" style="margin-left:auto" href=${href(app.ws, "class", String(S.termId), "alerts")}>조치 기록하러 가기</a></div>`;
}
