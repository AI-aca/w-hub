// 실전특강 › 평가 › 관리 대상(짜임 글 2절 5번 · 4-2, 총괄 승인 12-20): 옛 집중관리(반별 하위 5명 · 교사별 과목 하위 3명)와 과목 경보를 한 표로.
//   묶음 반별 = 반 하위 5명 + 그 반 경보(담임이 봄) · 강사별 = 맡은 반·과목 하위 3명 + 그 강사 경보. 상태(처리할 것 · 조치함 · 전체)로 거름.
//   점수는 [반별 성적]과 같다(학기 처음 ~ 오늘 — 원장님 12-31, 전에는 리포트 차수로 끊어 두 화면의 하위 5명이 달랐다). 조치 기록도 학기 처음 ~ 오늘을 센다.
//   하는 일은 줄의 [조치 기록 쓰기] 하나(조치 기록 — followup.ts openFu). 서버는 그대로(focusData · alertsTerm — 숫자는 옛 두 화면과 같음).
// 주소: #/<ws>/class/<학기>/care/<class|teacher>/<반 id | 강사 id | all>?f=<open|done|all>. 옛 focus · alerts 주소는 view.ts 가 이리로 바꿔 적는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { stuHref } from "../../shared/core/sturoute";
import { FOCUS_RULE } from "../../shared/core/class_focus";
import { api } from "../../shared/core/api";
import { href, parseRoute, withQ } from "../../shared/core/route";
import { errMsg, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { cf, head } from "../../shell/layout";
import { f1 } from "./evaltext";
import { type Fu, fuDirty, fuRefocus, md, openFu, recentLogs } from "./followup";
import { classCols, classes, className, classText, dupName, metaDirty, S, staffName, subjName, subjects } from "./state";
import { kidCol, schoolLead, schoolTd } from "./kid_name";
import { type ColSort, colSorted, colTh } from "./col_sort";
import { condRow, classCond, dashPart, onPicked } from "./cond";
import { tagDirty, weeklyDirty } from "./week_state";
import { outReady } from "./out_ready";
import { type Alert, isOpen, stChip, stText } from "./alerts";
import { EV } from "../../shared/core/class_words";
import { SEL_FIT } from "./syllabus";

interface Item { student_id: string; name: string; sci_class_id?: number | null; score: number; avg: number | null; weak?: number | null; weakScore?: number | null; cause?: string; hope1?: string; h1pv?: string | null; h1part?: number[] | null }
interface Win { k: number; upto: number; from: string; to: string; label: string }
interface FClass { id: number; name: string; homeroom_staff_id: string | null; n: number; focus: Item[]; subjects: { subject_id: number; staff_id: string; items: Item[] }[] }
interface FResp { win: Win; classes: FClass[]; follows: Fu[]; me_staff: string | null }
interface Cfg { drop: number; gap: number; rep: number; days: number }
interface AResp { alerts: Alert[]; cfg: Cfg; today: string; assign: { class_id: number; subject_id: number; staff_id: string }[]; me_staff: string | null }

type By = "class" | "teacher";
type St = "open" | "done" | "all";
/** 표의 한 줄 = 학생 × 까닭 하나(반 하위 5 · 과목 하위 3 · 경보). 기록은 까닭마다 따로 센다(옛 두 화면 규칙 그대로) */
interface Row {
  kind: "low5" | "low3" | "alert"; student_id: string; name: string; class_id: number; /** 과목이 없는 줄의 과학 반(다를 때만) */ sci_class_id?: number | null; subject_id: number | null; staff_id: string | null;
  why: string; date: string; score: number | null; avg: number | null; logs: Fu[]; st: "over" | "wait" | "pend" | "late" | "done";
  chip: TemplateResult; fu: { from: string; alert_key?: string; win?: { from: string; to: string; logs: number } };
}
const KIND: Record<Row["kind"], string> = { low5: "반에서 아래 5명", low3: "과목에서 아래 3명", alert: "경보" };
const RANK: Record<Row["st"], number> = { over: 0, wait: 1, pend: 2, late: 3, done: 4 };
const open = (r: Row) => r.st === "over" || r.st === "wait" || r.st === "pend";

// 설정이 바뀌면(metaDirty — 반 담임 등) 다시 받는다: 왼쪽 [평가 기록 대시보드] 숫자가 어느 화면에서나 이 자료를 미리 받아 두므로, 담임을 바꾼 뒤 조치 기록 창의 작성 교사가 옛 담임(빈 값)으로 남던 것
const ver = () => `${weeklyDirty.n}:${fuDirty.n}:${metaDirty.n}`;
const C = { key: "", dirty: "", at: "", tag: 0, f: null as FResp | null, a: null as AResp | null, err: "", seq: 0, busy: "", got: 0, wait: Promise.resolve(), again: () => Promise.resolve() };
/** 이 학기의 자료 둘(집중관리 · 경보)을 같이 받는다.
 *  같은 자료(key)를 받는 중이면 새로 보내지 않는다 — 주간 기록 칸을 빨리 넣으면 저장마다 weeklyDirty 가 바뀌어 무거운 두 요청이 겹겹이 쌓였다
 *  (실전특강 걷기 12-22: 칸 15개에 요청 30개 넘게 · 하나에 16초). 받는 동안 바뀐 것은 끝난 뒤 다시 그릴 때 C.dirty 가 달라 한 번만 다시 받는다. */
const load = (app: App, key: string): Promise<void> => (C.busy === key ? C.wait : C.wait = read(app, key));
async function read(app: App, key: string): Promise<void> {
  const my = ++C.seq;
  C.again = () => load(app, key); C.key = key; C.dirty = ver(); C.err = ""; C.busy = key;
  try {
    const [f, a] = await Promise.all([api<FResp>("focusData", { term_id: S.termId }), api<AResp>("alertsTerm", { term_id: S.termId })]);
    if (C.seq !== my) return;
    C.f = f; C.a = a; N.by = null;
  } catch (e) { if (C.seq === my) C.err = errMsg(e); } finally { if (C.seq === my) { C.busy = ""; C.got = my; } }
  app.redraw();
  fuRefocus(); // 조치 기록 저장 뒤 다시 그린 표에서 커서를 저장한 줄 단추로
}
/** 이름 옆 구별 글은 쓸 때 붙인다: 그 글만 바뀐 때(S.same 이 갈림) 무거운 셈을 다시 시키지 않고 이름만 다시 붙이게 */
const N = { by: null as typeof S.same | null, out: null as { f: FResp; a: AResp } | null };
function named(f: FResp, a: AResp): { f: FResp; a: AResp } {
  if (N.out && N.by === S.same) return N.out;
  const nm = <T extends { student_id: string; name: string }>(L: T[]): T[] => L.map((r) => ({ ...r, name: dupName(r) })); // 받은 응답은 고치지 않고 복사(api.ts)
  N.by = S.same;
  return N.out = { f: { ...f, classes: f.classes.map((c) => ({ ...c, focus: nm(c.focus), subjects: c.subjects.map((s) => ({ ...s, items: nm(s.items) })) })) }, a: { ...a, alerts: nm(a.alerts) } };
}
/** 반 명단 · 관리 대상이 같이 쓰는 자료(반 명단 위 한 줄 '관리 대상 n건'도 같은 수) */
export function careData(app: App): { f: FResp; a: AResp } | null {
  const key = String(S.termId);
  if (C.key !== key) { C.f = null; C.a = null; }
  if (C.key !== key || C.dirty !== ver()) void load(app, key);
  return C.f && C.a ? named(C.f, C.a) : null;
}

/** 모든 줄(거르기 전) */
function allRows(d: { f: FResp; a: AResp }): Row[] {
  const { f, a } = d, out: Row[] = [];
  const pend = (n: number) => n ? html`<span class="chip ok">조치함 · ${n}건</span>` : html`<span class="chip bad">조치 전</span>`;
  for (const c of f.classes) {
    for (const r of c.focus) {
      const logs = f.follows.filter((x) => x.student_id === r.student_id);
      out.push({ kind: "low5", student_id: r.student_id, name: r.name, class_id: c.id, sci_class_id: r.sci_class_id, subject_id: null, staff_id: c.homeroom_staff_id, score: r.score, avg: r.avg, logs,
        st: logs.length ? "done" : "pend", chip: pend(logs.length), fu: { from: f.win.from, win: { from: f.win.from, to: f.win.to, logs: logs.length } }, date: "-", why: `가장 낮은 과목 ${subjName(r.weak ?? null) || "-"}` });
    }
    for (const s of c.subjects) for (const r of s.items) {
      const logs = f.follows.filter((x) => x.student_id === r.student_id && x.subject_id === s.subject_id);
      out.push({ kind: "low3", student_id: r.student_id, name: r.name, class_id: c.id, subject_id: s.subject_id, staff_id: s.staff_id, score: r.score, avg: r.avg, logs,
        st: logs.length ? "done" : "pend", chip: pend(logs.length), fu: { from: f.win.from, win: { from: f.win.from, to: f.win.to, logs: logs.length } }, date: "-", why: `낮은 항목 ${r.cause || "-"}` });
    }
  }
  for (const x of a.alerts) {
    out.push({ kind: "alert", student_id: x.student_id, name: x.name, class_id: x.class_id, subject_id: x.subject_id, staff_id: x.staff_id, score: null, avg: null, logs: x.logs,
      st: x.st === "done" ? "done" : x.st, chip: stChip(x), fu: { from: x.date, alert_key: x.id }, date: md(x.date), why: x.rs.map((y) => y.x).join(" · ") });
  }
  return out;
}

/** 강사 목록(경보 담당 + 과목 하위 3 담당), 이름 차례 */
const staffOf = (d: { f: FResp; a: AResp }) => [...new Set([...d.a.assign.map((x) => x.staff_id), ...d.f.classes.flatMap((c) => c.subjects.map((s) => s.staff_id))])]
  .sort((x, y) => staffName(x).localeCompare(staffName(y), "ko"));

/** 거르기: 반별 = 반 하위 5 + 경보(그 반) · 강사별 = 과목 하위 3 + 경보(그 강사). pick 'all' = 전부 */
function pickRows(rows: Row[], by: By, pick: string): Row[] {
  return rows.filter((r) => by === "class"
    ? r.kind !== "low3" && (pick === "all" || r.class_id === Number(pick))
    : r.kind !== "low5" && (pick === "all" || r.staff_id === pick));
}
const sortRows = (L: Row[]) => [...L].sort((x, y) => RANK[x.st] - RANK[y.st] || (x.score ?? 1e9) - (y.score ?? 1e9) || x.name.localeCompare(y.name, "ko"));

/** 주소 → 고름. 빈 칸이면 기본(강사 계정이면 내 경보·과목, 아니면 반별 전체) */
function readPick(d: { f: FResp; a: AResp } | null, parts: string[]): { by: By; pick: string; f: St; s: string } {
  const q = parseRoute().q;
  const f: St = q.f === "done" || q.f === "all" ? q.f : "open";
  const me = d?.a.me_staff ?? null;
  const mine = !!me && !!d && staffOf(d).includes(me);
  const by: By = parts[0] === "class" || parts[0] === "teacher" ? parts[0] : mine ? "teacher" : "class";
  const pick = parts[1] || (by === "teacher" && mine ? me! : "all");
  return { by, pick, f, s: q.s ?? "" };
}
/** 관리 대상 주소(다른 화면이 거른 채 열 때도 씀 — 반 명단 위 한 줄). s = 그 학생 줄만(홈 할 일 줄 · 학생 화면에서 옴) */
export const careHref = (app: App, by: By, pick: string, f: St = "open", s = ""): string =>
  `${href(app.ws, "class", String(S.termId), "care", by, pick)}?${new URLSearchParams({ f, ...(s ? { s } : {}) })}`;

/** 평가 보기 탭(반별 성적 · 여러 반 석차 · 관리 대상) — 조건 줄 맨 앞(주간 기록 보기 탭과 같은 자리) */
export function evalTabs(app: App, cur: "dash" | "rank" | "care"): TemplateResult {
  const on = onPicked(); // 고른 명단 기준일을 옮긴 주소에도(옮기자마자 새로 고쳐도 그날)
  const tabs: [string, string, string][] = [["dash", "반별 성적", withQ(href(app.ws, "class", String(S.termId), "dash", ...dashPart()), { on })],
    ["rank", "여러 반 석차", withQ(href(app.ws, "class", String(S.termId), "rank"), { on })], ["care", "관리 대상", href(app.ws, "class", String(S.termId), "care")]];
  return html`<div class="seg" role="tablist" aria-label="보기">${tabs.map(([k, l, h]) => html`<button role="tab" class=${k === cur ? "on" : ""} aria-selected=${k === cur ? "true" : "false"}
    data-view=${k} @click=${() => { if (k !== cur) location.hash = h; }}>${l}</button>`)}</div>`;
}

function stats(L: Row[]) {
  const al = L.filter((r) => r.kind === "alert"), done = al.filter((r) => r.st === "done" || r.st === "late"), judged = al.filter((r) => r.st !== "wait").length;
  const days = done.map((r) => C.a?.alerts.find((x) => x.id === r.fu.alert_key)?.days ?? 0);
  return { n: L.length, open: L.filter(open).length, wait: al.filter((r) => r.st === "wait").length, over: al.filter((r) => r.st === "over").length,
    pend: L.filter((r) => r.st === "pend").length, done: L.filter((r) => !open(r)).length,
    rate: done.length && judged ? done.filter((r) => r.st === "done").length / judged * 100 : null, avg: days.length ? days.reduce((x, y) => x + y, 0) / days.length : null };
}

function summaryText(L: Row[], title: string, today: string): string {
  const O = sortRows(L.filter(open));
  return `[관리 대상] ${title} · 처리할 것 ${O.length}건 (${md(today)} 기준)\n` + O.map((r) => { const al = r.kind === "alert" ? C.a?.alerts.find((x) => x.id === r.fu.alert_key) : undefined;
    return `- ${classText(r)} ${r.name}${r.subject_id ? ` ${subjName(r.subject_id)}` : ""}: ${KIND[r.kind]}${al ? ` ${al.rs.map((x) => x.x).join(", ")}` : ""} [${al ? stText(al) : "조치 전"}]`; }).join("\n");
}
/** 누른 뒤 저장과 새로 받기가 끝난 줄로 복사한다(목록 95번 — 주간 기록을 고치고 바로 누르면 앞 목록이 복사되던 것) */
async function copyFresh(rows: (d: { f: FResp; a: AResp }) => Row[], title: () => string): Promise<void> {
  const at = location.hash;
  if (await outReady("복사", () => location.hash === at, C, () => C.dirty !== ver()) && C.f && C.a) await copy(summaryText(rows(named(C.f, C.a)), title(), C.a.today));
}
async function copy(text: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast("처리할 것을 복사했습니다. 메신저에 붙여넣으세요.", "ok"); }
  catch { toast("복사하지 못했습니다. 브라우저 권한을 확인하세요.", "bad"); }
}
/** '어떤 학생이 여기 나오나요?' — 조건마다 한 줄 */
const ruleLines = (c: Cfg): string[] => [...FOCUS_RULE,
  "점수는 [반별 성적]과 같은 점수(학기 처음부터 오늘까지의 기록)로 보고, 조치도 학기 처음부터 오늘까지 쓴 것을 셉니다.",
  `경보: ${EV} 점수가 반 평균과 견주어 지난번보다 ${c.drop}점 넘게 내려간 학생`, `경보: ${EV} 점수가 반 평균보다 ${c.gap}점 넘게 낮은 학생`,
  `경보: 테스트 점수가 ${c.rep}번 이어서 내려갔거나, 과제 C · D 나 노트 미흡이 ${c.rep}번 이어진 학생`, `경보: 최근 수업 3번 가운데 ${c.rep}번 결석하거나 지각한 학생`,
  `경보가 뜨면 ${c.days}일 안에 조치 기록을 씁니다.`];
/** 아직 셀 것이 없는 카드(단위만 남기지 않음) */
const NONE = html`<small>아직 없음</small>`;
const phone = () => typeof matchMedia === "function" && matchMedia("(max-width:767px)").matches;

const SEEN = newSeen();
export function careMain(app: App, parts: string[]): TemplateResult {
  // 이 화면으로 들어오거나 고르기를 바꿀 때마다(주소가 바뀔 때) 한 번 다시 받는다 — 왼쪽 [평가 기록 대시보드] 숫자가 다른 화면에서 미리 받아 둔 자료가
  //   그사이 다른 분이 넣은 성적·기록(경보)을 모른 채 남지 않게. 받는 동안은 받아 둔 표를 그대로 보인다
  //   다른 메뉴에 갔다가 같은 주소로 돌아와도 새로(전에는 주소가 같으면 앞 표가 남았다)
  // 이름 옆 구별 글이 바뀌었으면 학생 이름도 바뀌었을 수 있어 이 화면에서만 다시 받는다(tagDirty)
  if ([cameBack(SEEN), C.at !== location.hash, C.tag !== tagDirty.n].some(Boolean)) { C.at = location.hash; C.tag = tagDirty.n; C.dirty = ""; }
  const d = careData(app);
  const p = readPick(d, parts);
  const to = (q: Partial<typeof p>) => { const n = { ...p, ...q }; location.hash = careHref(app, n.by, n.pick, n.f, n.s); };
  const after = () => { fuDirty.n++; app.redraw(); };
  const mine = (x: Row[]) => (p.s ? x.filter((r) => r.student_id === p.s) : x), every = d ? sortRows(pickRows(allRows(d), p.by, p.pick)) : [], L = mine(every);
  const one = p.s && d ? allRows(d).find((r) => r.student_id === p.s)?.name ?? "이 학생" : ""; // 한 학생만 보는 중
  const s = stats(L), left = every.filter(open).length; // left = 왼쪽 [평가 기록 대시보드] 숫자와 같은 셈(careBadge — 고른 묶음의 처리할 것 전체)
  const titleOf = (): string => one ? `${one} 학생` : p.by === "class" ? (p.pick === "all" ? "모든 반" : className(Number(p.pick))) : (p.pick === "all" ? "모든 선생님" : staffName(p.pick)), title = titleOf();
  const ST: [St, string][] = [["open", `처리할 것 ${s.open}`], ["done", `조치함 ${s.done}`], ["all", `전체 ${s.n}`]];
  const body = d ? html`
    ${cf(html`<select class="sel" aria-label="모아 보기" @change=${(e: Event) => to({ by: (e.target as HTMLSelectElement).value as By, pick: "all" })}>
      ${([["class", "반별"], ["teacher", "선생님별"]] as [By, string][]).map(([v, l]) => html`<option value=${v} .selected=${live(p.by === v)}>${l}</option>`)}</select>`, "모아 보기")}
    ${cf(html`<select class="sel fit" style=${SEL_FIT} aria-label=${p.by === "class" ? "반" : "선생님"} @change=${(e: Event) => to({ pick: (e.target as HTMLSelectElement).value })}>
      <option value="all" .selected=${live(p.pick === "all")}>전체</option>
      ${p.by === "class" ? classes().map((k) => html`<option value=${String(k.id)} .selected=${live(p.pick === String(k.id))}>${k.name}</option>`)
        : staffOf(d).map((id) => html`<option value=${id} .selected=${live(p.pick === id)}>${staffName(id) || "이름 없음"}</option>`)}</select>`, p.by === "class" ? "반" : "선생님")}
    ${cf(html`<select class="sel" aria-label="상태" @change=${(e: Event) => to({ f: (e.target as HTMLSelectElement).value as St })}>
      ${ST.map(([v, l]) => html`<option value=${v} .selected=${live(p.f === v)}>${l}</option>`)}</select>`, "상태")}` : undefined;
  const cond = classCond(app, { summary: [p.by === "class" ? "반별" : "선생님별", title].filter(Boolean).join(" · "), lead: evalTabs(app, "care"), body: body && condRow(body) }); // 고르기를 왼쪽에 붙임(흩어지지 않게 — 총괄 12-20)
  const hd = head({ cond, title: "평가 기록 대시보드", actions: d ? html`<button class="btn" ?disabled=${!s.open} @click=${() => void copyFresh((x) => mine(pickRows(allRows(x), p.by, p.pick)), titleOf)}>처리할 것 복사</button>` : undefined });
  if (C.err) return html`${hd}<div class="content">${failHere(C.err, () => { C.key = ""; C.err = ""; app.redraw(); })}</div>`;
  if (!d) return html`${hd}<div class="content"><div class="loading">계산 중…</div></div>`;
  const c = d.a.cfg;
  const F = p.f === "open" ? L.filter(open) : p.f === "done" ? L.filter((r) => !open(r)) : L;
  return html`${hd}<div class="content">
    <details class="note" style="margin:0 0 var(--sp-3)" data-testid="care-rule"><summary>어떤 학생이 여기 나오나요?</summary><ul class="note" style="margin:var(--sp-2) 0 0;padding-left:18px">${ruleLines(c).map((x) => html`<li>${x}</li>`)}</ul></details>
    <div class="kpis">
      <div class="kpi"><div class="k">처리할 것</div><div class="v" style=${s.open ? "color:var(--bad)" : ""}>${s.open}<small>건</small></div><div class="s">하위 학생 ${s.pend} · 기한 남은 경보 ${s.wait} · 기한 지난 경보 ${s.over}</div></div>
      <div class="kpi"><div class="k">조치함</div><div class="v"><small>${s.n}건 가운데</small> ${s.done}<small>건</small></div><div class="s">늦게 조치한 것 포함</div></div>
      <div class="kpi"><div class="k">경보 뒤 ${c.days}일 안에 조치한 비율</div><div class="v">${s.rate == null ? NONE : html`${s.rate.toFixed(0)}<small>%</small>`}</div><div class="s">조치 기록을 쓴 날로 셈</div></div>
      <div class="kpi"><div class="k">조치까지 걸린 날(평균)</div><div class="v">${s.avg == null ? NONE : html`${f1(s.avg)}<small>일</small>`}</div><div class="s">경보 뒤 첫 조치까지</div></div></div>
    ${one ? html`<div class="callout al-in" role="status" data-testid="care-one">${L.length ? `${one} 학생의 것만 보입니다. 처리할 것 전체 ${left}건 가운데 ${s.open}건입니다.` : `${one} 학생은 지금 관리 대상에 없습니다. 처리할 것은 전체 ${left}건입니다.`} <button class="btn" @click=${() => to({ s: "" })}>모두 보기</button></div>` : nothing}
    ${p.pick === "all" && p.by === "teacher" && !one ? overall(app, d, p) : nothing}
    ${table(app, F, after)}</div>`;
}

/** 칸 머리 정렬. 처음 = 처리할 것 먼저(sortRows) */
const CS: ColSort = { by: "", desc: false, home: true };
const careVal = (r: Row, by: string): string | number | null => by === "class" || by === "sci" ? classCols().find((c) => c.by === by)?.at(r) ?? null : by === "sub" ? (r.subject_id ? subjName(r.subject_id) : null) : by === "kind" ? KIND[r.kind]
  : by === "date" ? (r.kind === "alert" ? r.fu.from : null) : by === "st" ? RANK[r.st] : by === "log" ? r.logs.reduce<string | null>((m, x) => (m == null || x.on_date > m ? x.on_date : m), null) : null;
/** 표(넓은 화면) · 학생 카드(390). 학생 이름 = 학생 요약 옆 창(목록 학생 이름 한 꼴 kid_name.ts — 틀 기준) */
function table(app: App, L: Row[], after: () => void): TemplateResult {
  if (!L.length) return html`<div class="card"><div class="empty">해당하는 학생이 없습니다.</div></div>`;
  const ed = can(app, "scores_weekly", "editor");
  const toStudent = can(app, "students", "viewer");
  const name = (r: Row) => kidCol(r, toStudent ? stuHref(app.ws, "class", r.student_id) : null);
  const kind = (r: Row) => html`<span class="chip ${r.kind === "alert" ? "warn" : ""}">${KIND[r.kind]}</span>`;
  const gap = (r: Row) => { const n = r.score == null || r.avg == null ? null : r.score - r.avg; return n == null ? "" : `(반 평균보다 ${f1(Math.abs(n))}점 ${n < 0 ? "낮음" : "높음"})`; };
  const own = (r: Row) => `${r.kind === "low5" ? "총점" : "과목 점수"} ${f1(r.score!)}점${gap(r)}`;
  // 까닭 칸 글: 점수가 있는 줄(반 하위)은 "총점 62.0점(반 평균보다 12.0점 낮음) · …"로(점수 · 반 평균 대비 칸을 따로 두지 않음 — 경보 줄은 둘 다 비어 있었음, 총괄 결정 12-21)
  const whyText = (r: Row) => r.score == null ? r.why : `${own(r)} · ${r.why}`;
  const fuKey = (r: Row) => `${r.kind}:${r.student_id}:${r.subject_id ?? ""}:${r.fu.alert_key ?? ""}`;
  const btn = (r: Row) => ed ? html`<button class="btn sm" data-act="fu" data-fu=${fuKey(r)} @click=${() => openFu(app, { student_id: r.student_id, name: r.name, class_id: r.class_id, subject_id: r.subject_id, staff_id: r.staff_id, from: r.fu.from, win: r.fu.win, back: fuKey(r),
    alert_key: r.fu.alert_key ?? null, hint: "내용 (예: 오답 유형 보충 40분, 학부모 전화 상담 15분 등)" }, after)}>조치 기록 쓰기</button>` : "-";
  if (phone()) {
    return html`<div role="list" aria-label="관리 대상">${L.map((r) => html`<div class="card" role="listitem" data-sid=${r.student_id} data-kind=${r.kind} data-st=${r.st} style="margin-bottom:var(--sp-3)">
      <div class="ch"><b>${name(r)}</b> <span class="note">${schoolLead(r.student_id)}${classText(r)}${r.subject_id ? ` · ${subjName(r.subject_id)}` : ""}</span> ${kind(r)}</div>
      <div class="cb"><div>${r.date === "-" ? "" : `${r.date} · `}${r.why}</div><div style="margin:var(--sp-2) 0">${r.chip}${r.score == null ? "" : html` <span class="note">${own(r)}</span>`}</div>
        ${recentLogs(app, fuKey(r), r.name, r.logs, after)}<div style="margin-top:var(--sp-2)">${btn(r)}</div></div></div>`)}</div>`;
  }
  const th = (by: string, label: string, cls = "") => colTh(CS, by, label, app.redraw, cls), cc = classCols();
  return html`<div class="card tbox"><table class="t fu" aria-label="관리 대상"><thead><tr>${th("name", "학생", "c")}${th("school", "학교")}${cc.map((c) => th(c.by, c.label))}${th("sub", "과목")}${th("kind", "종류")}<th class="l">까닭</th>${th("date", "날짜")}
    ${th("st", "상태", "c")}${th("log", "최근 조치 기록")}<th class="c">조치 기록 쓰기</th></tr></thead>
    <tbody>${colSorted(CS, L, careVal).map((r) => html`<tr data-sid=${r.student_id} data-kind=${r.kind} data-st=${r.st}>
      <td class="l" style="white-space:nowrap"><b>${name(r)}</b></td>${schoolTd(r.student_id)}${cc.map((c) => html`<td style="white-space:nowrap">${c.text(r)}</td>`)}
      <td style="white-space:nowrap">${r.subject_id ? subjName(r.subject_id) : "전체"}</td>
      <td>${kind(r)}</td><td class="l">${whyText(r)}</td><td style="white-space:nowrap">${r.date === "-" ? "이 기간" : r.date}</td><td class="c">${r.chip}</td>
      <td>${recentLogs(app, fuKey(r), r.name, r.logs, after)}</td><td class="c">${btn(r)}</td></tr>`)}</tbody></table></div>`;
}

/** 강사별 · 전체: 강사별 대응 현황 · 과목·반별 경보 수(접힌 칸 둘, 나란히 — 총괄 답 12-20). 강사 이름 = 그 강사로 거름 */
function overall(app: App, d: { f: FResp; a: AResp }, p: { f: St }): TemplateResult {
  const all = allRows(d), al = d.a.alerts;
  const subs = subjects().filter((x) => al.some((a) => a.subject_id === x.id) || d.a.assign.some((y) => y.subject_id === x.id));
  return html`<div class="two" style="margin-bottom:var(--sp-3)">
    <details class="card"><summary class="ch"><b>선생님별 조치 현황</b></summary>
      <div class="tbox" style="overflow:auto"><table class="t"><thead><tr><th>선생님</th><th class="num">처리할 것</th><th class="num">기한 지남</th><th class="num">조치함</th><th class="num">기한 안에 조치한 비율</th></tr></thead>
      <tbody>${staffOf(d).map((id) => { const t = stats(pickRows(all, "teacher", id)); return html`<tr class=${t.over ? "warnrow" : ""}>
        <td class="l"><a class="lnk" href=${careHref(app, "teacher", id, p.f)}>${staffName(id) || "이름 없음"}</a></td><td class="num">${t.open}</td>
        <td class="num" style=${t.over ? "color:var(--bad);font-weight:800" : ""}>${t.over}</td><td class="num">${t.done}</td><td class="num">${t.rate == null ? "-" : `${t.rate.toFixed(0)}%`}</td></tr>`; })}</tbody></table></div></details>
    <details class="card"><summary class="ch"><b>과목·반별 경보 수</b><span class="note">학기 전체 · 괄호는 지금 처리할 경보</span></summary>
      <div class="tbox" style="overflow:auto"><table class="t"><thead><tr><th>반</th>${subs.map((x) => html`<th class="c">${x.name}</th>`)}<th class="c">합계</th></tr></thead>
      <tbody>${classes().map((k) => { const r = al.filter((a) => a.class_id === k.id); return html`<tr><td class="l"><b>${k.name}</b></td>${subs.map((x) => {
        const q = r.filter((a) => a.subject_id === x.id), o = q.filter(isOpen).length;
        return html`<td class="c">${q.length}${o ? html` <b style="color:var(--bad)">(${o})</b>` : nothing}</td>`; })}<td class="c"><b>${r.length}</b></td></tr>`; })}</tbody></table></div></details></div>`;
}

/** 옛 주소(focus/<보기>?t&k · alerts/<보기>?t&f — 홈 카드 · 즐겨찾기) → 관리 대상의 같은 거르기(차수 k 는 없어져 버린다) */
export function oldCareHref(app: App, screen: string, view: string | undefined): string {
  const q = parseRoute().q;
  const f: St = q.f === "done" || q.f === "all" ? q.f : "open";
  if (screen === "focus") return careHref(app, view === "teacher" ? "teacher" : "class", view === "teacher" && q.t ? q.t : "all", f, q.s);
  if (view === "class") return careHref(app, "class", "all", f, q.s);
  if (view === "all") return careHref(app, "teacher", "all", f, q.s);
  return q.t ? careHref(app, "teacher", q.t, f, q.s) : `${href(app.ws, "class", String(S.termId), "care")}?f=${f}`;
}

/** 왼쪽 [평가 기록 대시보드] 옆 '할 일 n' = 관리 대상 '처리할 것'(처음 보기와 같은 묶음 — 강사로 이어진 계정은 내 것, 그 밖은 반별 전체 · 총괄 결정 12-20).
 *  관리 대상을 보는 동안은 그 화면이 고른 묶음(반별 · 선생님별, 반 · 선생님 하나)으로 — 왼쪽은 반별로, 화면은 선생님별로 세어 2 와 3 으로 다르던 것(찾기 시험 넷째) */
export function careBadge(app: App): string {
  if (!S.termId || !can(app, "scores_weekly", "viewer")) return "";
  const d = careData(app);
  if (!d) return "";
  const r = app.route.parts, p = readPick(d, r[1] === "care" ? r.slice(2) : []);
  const n = pickRows(allRows(d), p.by, p.pick).filter(open).length;
  return n ? `할 일 ${n}` : "";
}

/** 반 명단 위 한 줄: 그 반('all' = 모든 반)의 관리 대상 줄 수 · 처리할 것(관리 대상 › 반별 · 그 반과 같은 수). 자료를 받기 전이면 null */
export function careCount(app: App, cls: string): { n: number; open: number } | null {
  const d = careData(app);
  if (!d) return null;
  const L = pickRows(allRows(d), "class", cls);
  return { n: L.length, open: L.filter(open).length };
}

/** 엑셀에 넣을 경보 건수: 받는 중이거나 앞것이면 새로 받은 뒤의 수(친 값이 든 것). 못 받았으면 null('확인 못 함') */
export async function careFresh(app: App, cls: string): Promise<Map<string, number> | null> {
  careData(app);
  while (C.got !== C.seq) { await C.wait; careData(app); } // 받는 사이 또 바뀌었으면 careData 가 다시 받기 시작함
  return C.err ? null : careAlerts(app, cls);
}
/** 학생마다 경보 건수(반별 성적 표의 '경보' 칸과 엑셀) — 표 위 한 줄(careCount)이 세는 줄 가운데 경보만. 자료를 받기 전이면 null */
export function careAlerts(app: App, cls: string): Map<string, number> | null {
  const d = careData(app);
  if (!d) return null;
  const by = new Map<string, number>();
  for (const r of pickRows(allRows(d), "class", cls)) if (r.kind === "alert") by.set(r.student_id, (by.get(r.student_id) ?? 0) + 1);
  return by;
}
