// 실전특강 › 수업 › 진도·계획의 보기 탭 둘(총괄 짜임 승인 12-20, 서버 areas/class/syllabus.ts · migration 0044).
//   수업 계획서: 과목마다 카드 하나(과목 · 담당 강사 · 완료 칩) — 글 칸 넷(목표 · 내용 · 정규 수업과 다른 점 · 안내장 요약). 칸을 벗어나면 그 칸만 저장(진도와 같은 칸 길 — log.ts cellSave).
//     강사는 자기가 맡은 과목 카드만 고친다(서버가 정한 can). 넷 다 차면 완료.
//   학부모 안내장: 조건 줄 반(통합 · 반마다) · 보기(안내장 · 발송 기록).
//     안내장 = 반 배정 안내 · 운영 개요 · 학생 관리 원칙 · 과목별 수업 계획(계획서의 안내장 요약) · 일정 · 시간표 · 안내 사항. 손글 셋은 과정마다 서버에 두고(처음 비움) admin 이 이 화면에서 고친다.
//     발송 기록 = 학생마다 보낸 날 · 보낸 사람 · 메모(칸 하나씩 저장 — 리포트 발송 기록과 같은 서버 sendSave).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { api } from "../../shared/core/api";
import { kstDay } from "../../shared/core/kst";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import { type PaperMeta, paperSheet, printPapers } from "../../shared/ui/paper";
import { openPaperOne } from "../../shared/ui/paper_one";
import { reloadViewer } from "../../shared/ui/paper_viewer";
import { savePdf } from "../../shared/ui/paper_pdf";
import { failHere } from "../../shared/ui/net";
import { viewOnlyLine } from "../../shared/ui/grid";
import { grow } from "../../shared/ui/textbox";
import { drafts } from "../../shared/ui/drafts";
import { type App, can, wsName } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { go, href, parseRoute } from "../../shared/core/route";
import { stuHref } from "../../shared/core/sturoute";
import { areaOn, classCols, classes, className, classText, dupName, type At, type Enr, hereAt, loadRoster, S, splitOn } from "./state";
import { extraAgain } from "./report_extra";
import { kidCol, schoolTd } from "./kid_name";
import { type ColSort, colSorted, colTh, heldOrder } from "./col_sort";
import { classCond, setupGo } from "./cond";
import { planTabs } from "./inner";
import { mockDays } from "./tt_more";
import { scheduleTable, timeTables, type Two, twoCells } from "./letter_tables";
import { fillGuide, type FreshSend, guideBad, guideCopy, type GuideFill, loadPhones, phoneCell, phoneErr, phoneOk } from "./send_extra";
import { otherOk } from "./own_ask";
import { letterFresh, noKid, type Out as OutTo, type Part, PART_KO, PARTS } from "./letter_fresh";
import { letterOn, sendKids } from "./letter_kids";
import { wipForget, wipKept } from "./syllabus_keep";
import { afterSaves, DAY, notNew, planBack } from "./plan_fresh";
import { weeklyDirty } from "./week_state";
import { cellSave, heldInv, heldRaw, keptNote, saveView, sendingCell } from "./log";
import "./letter.css";

/** 계획서 카드 한 줄 칸 수: 넷이면 2×2, 그 밖은 셋까지(마지막 줄에 카드 하나만 남아 빈 곳이 뭉치지 않게) */
const colsOf = (n: number): number => (n === 4 ? 2 : Math.min(Math.max(n, 1), 3));

type Field = "goal" | "content" | "diff" | "summary";
/** 칸 이름 · 권장 글자 수(서버 한도는 두 배) */
export const SYL: [Field, string, number][] = [["goal", "목표", 70], ["content", "내용", 130], ["diff", "정규 수업과 다른 점", 130], ["summary", "학부모 안내장에 나갈 한 줄", 80]];
/** 안내장 밖 과정 글 칸(0044): 계획 개요 '작년과 달라지는 점' · 시간표 요약 '운영 원칙' */
export type CoursePart = "plan_diff" | "tt_rules";
interface Sub { id: number; name: string; category: string; goal: string; content: string; diff: string; summary: string; ver: number; updated_at: string | null; updated_name: string; teachers: string[]; can: boolean }
export interface Send { student_id: string; k: number; sent_on: string | null; sent_by: string; note: string; /** 안내 문구: null = 자동(틀을 채운 글), 글 = 손으로 고친 글 */ guide: string | null; ver: number }
interface Resp { admin: boolean; subjects: Sub[]; texts: Record<Part | CoursePart, { body: string; ver: number }>; guide: { course: string; term: string }; sends: Send[] }

const Y = { term: 0, data: null as Resp | null, err: "", loading: 0 };
const YF = { cat: "", st: "all" as "all" | "wip" };
/** to = 받는 분(학생 id, 빈 글 = 반 공용 — 이름 없음). 주소에 두지 않음(인쇄 전에 고르는 값) */
const L = { cls: 0, view: "letter" as "letter" | "sends", to: "" };
const D = drafts();

async function load(app: App): Promise<void> {
  const tid = S.termId, was = Y.data, here = () => S.termId === tid && Y.data === was; // 받는 사이 내보내기(letter_fresh.ts)가 더 새것을 넣었으면 둔다
  Y.loading = tid;
  try {
    const r = await afterSaves(() => api<Resp>("syllabusList", { term_id: tid }), !!was);
    if (here()) { Y.data = r; Y.err = ""; Y.term = tid; }
  } catch (e) { if (here()) { if (was && Y.term === tid) notNew(e); else { Y.err = errMsg(e); Y.term = tid; } } }
  finally { if (Y.loading === tid) Y.loading = 0; app.redraw(); }
}
/** 지금 학기의 것이 없으면 받고, 있어도 그 화면(place)에 들어올 때마다 뒤에서 새로 받는다. 비울 때 학기도 함께 비운다 — 답이 오기 전에 처음 학기로 돌아오면 '이미 받음'으로 읽혀 불러오는 중에 멈췄다 */
function need(app: App, place: string): void { const back = planBack(place), now = Y.term === S.termId; if ((back || !now) && Y.loading !== S.termId) { if (!now) { Y.data = null; Y.term = 0; } void load(app); } }
function ready(app: App, hd: TemplateResult, place: string): TemplateResult | null {
  need(app, place);
  if (Y.err && Y.term === S.termId) return html`${hd}<div class="content">${failHere(Y.err, () => { Y.term = 0; Y.err = ""; void load(app); })}</div>`;
  if (!Y.data || Y.term !== S.termId) return html`${hd}<div class="loading">불러오는 중…</div>`;
  return null;
}
const done = (s: Sub) => SYL.every(([f]) => s[f].trim() !== "");
const none = (s: Sub) => SYL.every(([f]) => s[f].trim() === ""); // 네 칸이 모두 빈 과목

const seoulDay = (at: string): string => { const d = new Date(at); return Number.isNaN(d.getTime()) ? at.slice(0, 10) : kstDay(d); }; // 저장 시각 → 한국 날짜 'YYYY-MM-DD'(서버 시각은 UTC 글이라 앞 10자를 자르면 한국 0~9시 저장이 전날로 보인다)

/** 칸 하나 저장(공용 칸 길: 연결 끊김 보관 · 충돌 창 · 저장 표시). screen = 저장 표시를 보일 화면의 saveView 키(설정의 안내장 글 = setup, 시간표의 운영 원칙 = timetable, 수업 현황의 작년과 달라지는 점 = overview) */
/** 쓰기 시작할 때 칸에 보이던 글('고치기 전 값'으로 보냄): 치는 사이 새로 받은 다른 분의 글을 내가 본 글인 것처럼 보내면 묻지 않고 덮는다. 보내지 못해 보관 중인 칸은 그 칸의 앞 값을 그대로 쓴다 */
const seenAt = (key: string): string | undefined => (heldRaw(key) === undefined ? D.from(key) ?? DAY.get(key) : undefined);
function saveCell(app: App, o: { screen?: "plan" | "setup" | "timetable" | "overview"; key: string; label: string; before: string; value: string; call: (from: string, at: At) => Promise<{ conflict?: boolean; value: unknown; ver: number }>; set: (v: string) => void; /** 고르기 · 날짜 칸: 거절되면 앞 값으로(글 칸은 쓴 글을 남긴다 — 틀75) */ pick?: boolean; check?: (raw: string) => string; /** 보내기 전에 물을 것(맡지 않은 반 — own_ask.ts) */ gate?: true | Promise<boolean> }): void {
  const at = hereAt(), before = seenAt(o.key) ?? o.before; // 묻는 창(gate)을 기다리기 전에
  D.sending(o.key);
  gated(app, o.key, o.value, o.gate, () => void cellSave({
    app, at, screen: o.screen ?? "plan", key: o.key, label: o.label, raw: o.value, before,
    put: async (from, at) => {
      const r = await o.call(String(from ?? ""), at);
      if (r.conflict) return { conflict: r.value };
      o.set(String(r.value ?? ""));
      return { value: r.value };
    },
    show: (v) => String(v ?? "") || "(빈칸)",
    set: (v) => o.set(String(v ?? "")),
    ok: () => D.saved(o.key, o.value), drop: (sent) => D.drop(o.key, sent), keep: !o.pick, pick: o.pick, check: o.check, again: (x) => again(app, x),
  }));
}
/** 학기를 옮긴 사이 끝난 저장(log.ts again): 이 과정을 보고 있으면 계획서 · 안내장 글과 발송 기록을 다시 받는다 */
function again(app: App, at: At): void { if (at.course === S.courseId && Y.term === S.termId) void load(app); extraAgain(app, at.term); }
/** 물을 것이 있으면 답을 듣고 저장한다. [취소]면 칸을 저장된 값으로 되돌린다 */
function gated(app: App, key: string, raw: string, gate: true | Promise<boolean> | undefined, go1: () => void): void {
  if (gate === undefined || gate === true) return go1();
  void gate.then((y) => { if (y) return go1(); D.drop(key, raw); app.redraw(); });
}
/** 글 칸 하나(권장 글자 수 · 저장 중 표시) */
function textCell(o: { key: string; label: string; saved: string; rec?: number; edit: boolean; bare?: boolean; save: (v: string, before: string) => void }): TemplateResult {
  const shown = D.value(o.key, heldRaw(o.key) ?? o.saved);
  const n = [...shown].length;
  return html`<label class="fld full ${sendingCell(o.key) ? "saving" : ""}">${o.bare ? nothing : html`<span>${o.label}</span>`}
    <textarea ${grow()} aria-label=${o.label} aria-invalid=${heldInv(o.key)} ?readonly=${!o.edit} .value=${live(shown)} @input=${D.input(o.key)} @blur=${D.blur(o.key, o.saved)}
      @change=${(e: Event) => o.save((e.target as HTMLTextAreaElement).value, o.saved)}></textarea>
    ${o.rec ? html`<span class="note" style=${n > o.rec ? "color:var(--warn-ink)" : ""}>${`${n}자 씀 · ${o.rec}자쯤이 좋습니다`}</span>` : nothing}
    ${keptNote(o.key)}</label>`;
}

// ── 수업 계획서 ──────────────────────────────────────────────────────────────
export function syllabusMain(app: App): TemplateResult {
  const sel = (label: string, cur: string, opts: [string, string][], on: (v: string) => void) => html`<select class="sel" style=${SEL_W} aria-label=${label}
    @change=${(e: Event) => { on((e.target as HTMLSelectElement).value); app.redraw(); }}>${opts.map(([v, l]) => html`<option value=${v} .selected=${live(v === cur)}>${l}</option>`)}</select>`;
  const body = cf(html`${sel("수학/과학", YF.cat, [["", "모든 과목"], ["수학", "수학"], ["과학", "과학"]], (v) => { YF.cat = v; wipForget(); })}
    ${sel("상태", YF.st, [["all", "모든 상태"], ["wip", "덜 쓴 과목만"]], (v) => { YF.st = v as typeof YF.st; wipForget(); })}
    <span class="note" style="margin-left:auto">${Y.data ? `네 칸을 다 쓴 과목 ${Y.data.subjects.filter(done).length} / ${Y.data.subjects.length}` : ""}</span>`);
  const hd = head({ cond: classCond(app, { summary: [YF.cat || "모든 과목", YF.st === "wip" ? "덜 쓴 과목만" : ""].filter(Boolean).join(" · "), lead: planTabs(app, "syllabus"), body }),
    title: "진도·계획", save: saveView(app, "plan", !!Y.data?.subjects.some((s) => s.can)) });
  const wait = ready(app, hd, "syllabus");
  if (wait) return wait;
  const d = Y.data!;
  const inCat = d.subjects.filter((s) => !YF.cat || s.category === YF.cat), shown = YF.st === "all" ? inCat : wipKept(inCat, `${app.ws}|${S.termId}|${YF.cat}`, done);
  const card = (s: Sub) => html`<section class="card" style="padding:var(--sp-4)" aria-label=${`${s.name} 수업 계획서`}>
    <div style="display:flex;align-items:center;gap:var(--sp-2);margin-bottom:var(--sp-3)">
      <h3 style="margin:0">${s.name}</h3><span class="note">${s.teachers.length ? s.teachers.join(", ") : "선생님 미정"}</span>
      <div class="sp" style="flex:1"></div><span class="chip" style=${done(s) ? "background:var(--ok-soft);color:var(--ok)" : none(s) ? "" : "background:var(--warn-soft);color:var(--warn)"}>${done(s) ? "다 씀" : none(s) ? "안 씀" : "쓰는 중"}</span></div>
    <div class="form">${SYL.map(([f, label, rec]) => textCell({
      key: `syl:${S.termId}:${s.id}:${f}`, label, saved: s[f], rec, edit: s.can,
      save: (v, before) => saveCell(app, { key: `syl:${S.termId}:${s.id}:${f}`, label: `${s.name} ${label}`, before, value: v,
        call: (from, at) => api("syllabusSave", { term_id: at.term, subject_id: s.id, field: f, value: v, from }), set: (x) => { s[f] = x; } }),
    }))}</div>
    <div class="note" style="margin-top:var(--sp-2)">${s.updated_at ? `저장 ${seoulDay(String(s.updated_at))} · ${s.updated_name || "-"}` : "아직 쓰지 않음"}</div>
  </section>`;
  return html`${hd}<div class="content">
    ${shown.length ? html`<div style=${`display:grid;grid-template-columns:repeat(auto-fit,minmax(max(min(420px,100%),calc((100% - ${colsOf(shown.length) - 1} * var(--sp-4)) / ${colsOf(shown.length)})),1fr));gap:var(--sp-4)`}>${repeat(shown, (s) => s.id, card)}</div>`
      : html`<div class="card"><div class="empty">${d.subjects.length ? "조건에 맞는 과목이 없습니다." : html`과목이 없습니다.${setupGo(app, "과목")}`}</div></div>`}
  </div>`;
}

// ── 학부모 안내장 ────────────────────────────────────────────────────────────
/** 조건 줄 고르기 폭 하나 — 틀 기준 152px(frame.css .cond select 와 같은 식, 총괄 결정 12-21) */
export const SEL_W = "flex:none;width:calc(var(--sp-7) * 3 + var(--sp-2))";
/** 글이 152px 에 다 들어가지 않는 고르기 칸(리포트 차수 · 요청·건의 상태)은 틀의 .fit 꼴(글 길이대로, 총괄 결정 12-21) — class="sel fit" 와 함께 쓴다 */
// 요청·건의처럼 고르기가 .cond-f>.cf 안에 있으면 틀의 늘이기 규칙(frame.css 92줄, 폭 2칸)이 .fit 를 이겨 글이 잘려서 폭도 여기서 .fit 와 같은 값으로 준다
// calc-size 의 4px: 글 폭에 딱 맞추면 마지막 글자 끝이 깎여 보인다(특별반 → 특별빈). 모르는 브라우저는 앞의 auto 를 쓴다
export const SEL_FIT = "flex:none;width:auto;width:calc-size(auto, size + 4px);max-width:calc(var(--sp-7) * 6 + var(--sp-2) * 2)";
/** 시험 이름 · 주(날짜와 '기록 있음')처럼 그 상한보다 길 수 있는 칸: 상한 없이 글 길이대로(원장님 12-24 '이름이 잘렸다') */
export const SEL_LONG = "flex:none;width:auto;width:calc-size(auto, size + 4px);max-width:100%";
/** 학부모 안내장. 보기 · 반은 주소에 둔다(letter/<letter|sends>/<반 · 0 = 통합>) — 발송 기록을 쓰다가 새로 고쳐도 같은 보기로(걷기 시험 12-21: 새로 고치면 '안내장 내용 보기'로 돌아갔음) */
export function letterMain(app: App, p1?: string, p2?: string): TemplateResult {
  const cls = classes();
  L.view = p1 === "sends" ? "sends" : "letter"; // 보기 = 탭(주소에 없으면 안내장)
  if (p2 != null && p2 !== "") L.cls = Number(p2) || 0;
  if (L.cls && !cls.some((c) => c.id === L.cls)) L.cls = 0;
  const to = () => go(app.ws, "class", String(S.termId), "letter", parseRoute().parts[2] === "sends" ? "sends" : "letter", String(L.cls)); // 보던 보기는 주소에서(탭을 누른 직후에 반을 골라도 그 탭으로)
  // 받는 분(옛 사이트 '받는 분' — 총괄 항목 175): 고른 반(통합이면 모든 반) 수강 학생. 반을 바꿔 그 반 학생이 아니면 공용으로
  // 빠진 학생(drop_here)은 학기마다 다르므로 학기를 바꾸면 명단도 그 학기 것으로 다시 받는다
  if (S.rosterCourse !== S.courseId || S.rosterTerm !== S.termId) { S.roster = null; S.rosterErr = ""; void loadRoster(app, S.courseId); }
  const kids = letterKids(), isSent = (r: Enr): boolean => Y.data!.sends.some((x) => x.student_id === r.student_id && x.sent_on);
  if (L.to && !kids.some((r) => r.student_id === L.to)) L.to = "";
  const pick = L.view === "letter" ? cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="받는 분" @change=${(e: Event) => { L.to = (e.target as HTMLSelectElement).value; app.redraw(); }}>
      <option value="" .selected=${live(!L.to)}>이름 없이 한 장</option>${kids.map((r) => html`<option value=${r.student_id} .selected=${live(r.student_id === L.to)}>${dupName(r)}</option>`)}</select>`, "받는 분") : nothing;
  const body = cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="반" @change=${(e: Event) => { L.cls = Number((e.target as HTMLSelectElement).value); to(); }}>
      <option value="0" .selected=${live(!L.cls)}>모든 반</option>${cls.map((c) => html`<option value=${String(c.id)} .selected=${live(c.id === L.cls)}>${c.name}</option>`)}</select>
    ${pick}
    ${L.view === "sends" && Y.data && S.roster ? html`<span class="note" style="margin-left:auto">${`보낸 학생 ${kids.filter(isSent).length} / ${kids.length}명`}</span>` : nothing}`);
  const hd = head({ cond: classCond(app, { summary: L.cls ? className(L.cls) : "모든 반", lead: planTabs(app, L.view, L.cls), body }),
    title: "진도·계획", save: saveView(app, "plan", L.view === "sends" && can(app, "class", "editor")),
    // 주 단추 [인쇄], 바로 뒤에 [PDF로 저장](파일로 — 옛 'PDF 저장' · '3개 반 공용 PDF' · 학생별 PDF). 단추 이름 · 차례는 사이트 어디서나 같게
    primary: L.view === "letter" && Y.data && S.term && S.roster ? html`<span class="pbtns"><button class="btn pri" @click=${() => void outLetters(app, pickOf(L.to), "인쇄")}>인쇄</button><button class="btn" @click=${() => void outLetters(app, pickOf(L.to), "저장")}>PDF로 저장</button></span>` : undefined,
    actions: L.view === "letter" && Y.data && S.term && S.roster ? html`<button class="btn" @click=${() => void viewLetter(app, pickOf(L.to))}>종이로 보기</button>${kids.length ? html`<button class="btn" @click=${() => void outLetters(app, letterKids, "인쇄")}>${L.cls ? "반 전체" : "모든 학생"} 인쇄 (${kids.length}명)</button>` : nothing}` : undefined });
  const wait = ready(app, hd, L.view);
  if (wait) return wait;
  // 명단이 와야 반 배정 안내 · 받는 분 · 과학 반이 다른 학생을 안다 — 오기 전에 인쇄하면 그 글이 빠진 종이가 말없이 나갔다
  if (L.view === "letter" && !S.roster) return html`${hd}<div class="content">${S.rosterErr ? failHere(S.rosterErr, () => { S.rosterErr = ""; void loadRoster(app, S.courseId); app.redraw(); }) : html`<div class="loading">불러오는 중…</div>`}</div>`;
  return html`${hd}<div class="content">${L.view === "letter" ? letterPaper(app) : sendsTable(app, { kind: "letter", k: 0, cls: L.cls, sends: Y.data!.sends })}</div>`;
}

/** 받는 분 고르기 · 학생마다 인쇄의 학생(고른 반, 그만둔 학생 · 고른 학기에서 빠진 학생 빼고, 이름 차례) */
const letterKids = (): Enr[] => (S.roster ?? []).filter((r) => letterOn(r, L.cls))
  .sort((a, b) => a.name.localeCompare(b.name, "ko") || a.name_no - b.name_no);
/** 반 하나짜리 안내장을 받는 분이 과학 반이 다른 학생이면 그 두 반(과학 시간이 이 반과 다름). 통합은 모든 반의 시간이 함께 나오므로 그대로 */
const twoOf = (r: Enr | null): Two | undefined => (L.cls && splitOn() && r?.class_id != null && r.sci_class_id != null && r.sci_class_id !== r.class_id ? { class_id: r.class_id, sci_class_id: r.sci_class_id } : undefined);
/** 이 반(two = 그 학생) 안내장에 나오는 과목(통합이면 모두) */
function letterSubs(two?: Two): Sub[] {
  const t = S.term!, ids = L.cls ? [L.cls] : classes().map((c) => c.id);
  const all = [...t.slots.flatMap((x) => x.cells), ...t.sessions.flatMap((x) => x.cells)];
  const on = new Set((two ? twoCells(two, all) : all.filter((c) => ids.includes(c.class_id) && c.subject_id != null)).map((c) => c.subject_id as number));
  return Y.data!.subjects.filter((s) => !L.cls || on.has(s.id));
}
/** 아직 넣지 않은 칸 이름(종이에서는 빠짐) */
const letterMissing = (two?: Two): string[] => [...PARTS.filter((p) => !Y.data!.texts[p].body.trim()).map((p) => PART_KO[p]),
  ...letterSubs(two).filter((s) => !s.summary).map((s) => `${s.name} 학부모 안내장에 나갈 한 줄`)];
type Out = Exclude<OutTo, "보기">;
/** 이름 없는 공용 한 장에는 이 반의 과학 시간만 적힌다 — 과학 반이 다른 학생(이 학생들 것은 이름을 넣어 한 장씩 잇는다) */
const farOf = (who: (Enr | null)[]): Enr[] => who.includes(null) ? letterKids().filter((r) => twoOf(r)) : [];
/** 빈 칸이 있으면 먼저 알린다(false = 그만둠) */
async function askMissing(who: (Enr | null)[], out: Out): Promise<boolean> {
  const miss = [...new Set(who.flatMap((r) => letterMissing(twoOf(r))))];
  return !miss.length || await ask("빈 칸이 있는 안내장", `아직 넣지 않은 칸이 있습니다: ${miss.join(", ")}. 그대로 ${out}하면 이 칸은 종이에 나오지 않습니다.`, `그대로 ${out}`);
}
/** 안내장 종이(받는 분마다 새 쪽 — null = 공용). 보기 창 · 인쇄 · PDF 가 같은 종이. 글은 누른 때 담아 둔다 — 로고를 기다린 뒤에 그리므로, 그때 읽으면 그사이 바꾼 반 · 학기의 안내장이 나간다 */
function letterSheets(app: App, who: (Enr | null)[]): () => TemplateResult {
  const course = S.meta?.courses.find((c) => c.id === S.courseId)?.name ?? "";
  const meta = (r: Enr | null): PaperMeta => ({ ws: app.ws, org: wsName(app), title: `${course} 안내`, info: r ? `${r.name} 학생 학부모님께 · ${r.class_id ? classText(r) : ""}` : `${L.cls ? className(L.cls) : "모든 반"} 공용`, center: r?.center_id ?? undefined });
  const xs = who.map((r) => ({ m: meta(r), b: letterBody(app, r, true) }));
  return () => html`${xs.map((x) => paperSheet(x.m, x.b, { page: 1, pages: 1, cls: "flow lt-page" }))}`;
}
/** 파일 이름 = 과정 · 반 · 안내장. 한 학생 것을 PDF 로 저장하면 그 이름까지(학생마다 파일이 따로라 가려지게) */
const letterFile = (who: (Enr | null)[] = []): string => `${S.meta?.courses.find((c) => c.id === S.courseId)?.name ?? ""} ${L.cls ? className(L.cls) : "통합"}${who.length === 1 && who[0] ? ` ${who[0].name}` : ""} 안내장`;
/** 내보내기 바로 앞에 새로 받는다(letter_fresh.ts) */
const fresh = (app: App, out: OutTo): Promise<boolean> => letterFresh(app, out, Y, () => L.cls);
/** 받는 분(빈 글 = 이름 없이 한 장). 새로 받은 명단에서 찾는다 — 그사이 이 반에서 빠졌으면 빈 목록 */
const pickOf = (to: string) => (): (Enr | null)[] => (to ? letterKids().filter((r) => r.student_id === to) : [null]);
/** [인쇄] · [PDF로 저장]: 새로 받은 뒤, 과학 반이 다른 학생 · 빈 칸을 먼저 묻고 내보낸다 */
async function outLetters(app: App, pick: () => (Enr | null)[], out: Out): Promise<void> {
  if (!await fresh(app, out)) return;
  const who0 = pick(); if (!who0.length) return noKid();
  const far = farOf(who0), who = [...who0, ...far];
  if (far.length && !await ask("과학 반이 다른 학생", `${className(L.cls)}에 과학 반이 다른 학생이 ${far.length}명 있습니다: ${far.map((r) => dupName(r)).join(", ")}. 이름 없는 한 장에 적힌 과학 시간은 이 학생들과 다릅니다. 이 학생들 것은 이름을 넣어 한 장씩 이어서 ${out}합니다.`, `모두 ${who.length}장 ${out}`)) return;
  if (!await askMissing(who, out)) return;
  if (out === "저장") return savePdf({ t: letterSheets(app, who), name: letterFile(who) });
  if (who.length > 1) toast("인쇄 창이 열리면 대상(프린터)에서 ‘PDF로 저장’을 고르면 학생마다 새 쪽에서 시작해 한 파일로 저장됩니다.");
  return printPapers(letterSheets(app, who), undefined, letterFile());
}
/** [종이로 보기]: 내보낼 종이 그대로(빈 칸은 빠지고, 과학 반이 다른 학생 것도 이어서). 창 안의 [인쇄] · [PDF로 저장]도 빈 칸을 먼저 묻는다 */
async function viewLetter(app: App, pick: () => (Enr | null)[]): Promise<void> {
  if (!await fresh(app, "보기")) return;
  const r = pick()[0]; if (r === undefined) return noKid();
  const far = farOf([r]), who = [r, ...far], at = L.cls ? className(L.cls) : "모든 반"; let sheets = letterSheets(app, who);
  openPaperOne({ title: "학부모 안내장", label: `${r ? `${dupName(r)} · ` : ""}${at}${far.length ? ` · 과학 반이 다른 학생 ${far.length}명 것까지 ${who.length}장` : ""}`, pages: () => sheets(), file: letterFile(who), before: async (out) => {
    if (!await fresh(app, out)) return false;
    const r2 = pick();
    if (!r2.length) { noKid(); return false; }
    const now = [...r2, ...farOf(r2)]; sheets = letterSheets(app, now); reloadViewer(); // 보이는 종이도 나가는 종이와 같게
    return askMissing(now, out);
  } });
}

function letterPaper(app: App): TemplateResult {
  const r = letterKids().find((x) => x.student_id === L.to) ?? null;
  return html`<article class="card" style="padding:var(--sp-5)" aria-label="학부모 안내장">${letterBody(app, r, false)}</article>`;
}

/** 안내장 본문. r = 받는 분(없으면 반 공용), paper = 인쇄 종이(제목은 종이 머리에 — 화면용 제목 · 설정 링크는 뺌) */
function letterBody(app: App, r: Enr | null, paper: boolean): TemplateResult {
  const d = Y.data!, mocks = mockDays(app);
  const cls = L.cls ? classes().filter((c) => c.id === L.cls) : classes();
  const two = twoOf(r), subs = letterSubs(two);
  const roster = (S.roster ?? []).filter((r) => r.status !== "left");
  // 비어 있으면 화면에는 (아직 넣지 않음)과 갈 곳, 종이에는 제목까지 뺀다(학부모께 드리는 글)
  const partSec = (p: Part) => (paper && !d.texts[p].body.trim() ? nothing : sec(PART_KO[p], part(p)));
  const part = (p: Part) => d.texts[p].body ? html`<p class="lt-body">${d.texts[p].body}</p>`
    : html`<p class="note">(아직 넣지 않음)${d.admin ? html` <a class="lnk" href=${href(app.ws, "class", String(S.termId), "setup")}>설정에서 넣기</a>` : nothing}</p>`;
  const sec = (title: string, inner: TemplateResult) => html`<section class="lt-sec"><h3>${title}</h3>${inner}</section>`;
  return html`${paper ? nothing : html`<h2 style="margin:0">${`${S.meta?.courses.find((c) => c.id === S.courseId)?.name ?? ""} 안내`}</h2>
    <div class="note">${L.cls ? className(L.cls) : "모든 반"}</div>`}
    ${r ? html`<p style="margin:var(--sp-3) 0 0" data-testid="letter-to"><b>${r.name} 학생 학부모님께</b> — ${r.class_id ? `${classText(r)}에 배정되었습니다.` : "반 배정 전입니다."}</p>` : nothing}
    ${sec("반 배정 안내", html`<ul>${cls.filter((c) => roster.some((x) => x.class_id === c.id)).map((c) => html`<li>${`${c.name} ${roster.filter((x) => x.class_id === c.id).length}명`}</li>`)}</ul>`)}
    ${partSec("overview")}
    ${partSec("rules")}
    ${sec("과목별 수업 계획", subs.length ? html`<ul>${subs.map((s) => html`<li><b>${s.name}</b> ${s.summary || (paper ? "" : "(아직 쓰지 않음)")}</li>`)}</ul>` : html`<p class="note">과목이 없습니다.</p>`)}
    ${sec("일정", scheduleTable(cls, L.cls, mocks, two))}
    <div class="lt-end p-keep">${sec("시간표", timeTables(cls, mocks, two))}
    ${partSec("notice")}</div>`;
}

/** 발송 기록 칸을 고칠 수 있는가(서버 sendSave 와 같게): '수업' 입력 권한 · 그 영역이 열려 있음(원장은 닫혀 있어도 됨) */
export const sendsEdit = (app: App): boolean => can(app, "class", "editor") && (app.me.user.is_owner || areaOn(app, "class", "editor"));
/** 발송 기록의 칸 머리 정렬(안내장 · 리포트가 같이). 처음 = 받은 차례. 보낸 날 · 보낸 사람 · 메모는 표에서 바로 적으므로 누른 때의 차례를 붙잡아 둔다 */
const SS: ColSort & { n: number } = { by: "", desc: false, home: true, n: 0 }, sendHeld = heldOrder();
/** 발송 기록 표(안내장 · 리포트 함께): 학생마다 보낸 날 · 보낸 사람 · 메모. 리포트는 학부모 연락처(읽기만, send_extra.ts) · 안내 문구 칸도(원장님 12-28). 칸 하나씩 저장(sendSave). sends 는 화면 자료 — 저장하면 그 자리에서 고친다 */
export function sendsTable(app: App, o: { kind: "letter" | "report"; k: number; cls: number; sends: Send[]; guide?: { tpl: string } & Pick<GuideFill, "리포트" | "범위">; kids?: { student_id: string; sci_class_id?: number | null; name: string; plain: string }[]; /** 기록이 없어 리포트가 없는 학생 — 보낸 날 · 안내 문구를 두지 않는다. kids 에 붙여 넘기지 않는다(그릴 때마다 새 목록이 되면 연락처를 끝없이 다시 부른다) */ none?: (sid: string) => boolean; /** [글 복사]를 누를 때 그 학생 것을 새로 받기 */ fresh?: (sid: string) => Promise<FreshSend | null> }): TemplateResult {
  const d = { sends: o.sends };
  const ed = sendsEdit(app); // 못 고치는 분에게는 칸 대신 글만(칸 모양이면 쓸 수 있어 보인다 — 주간 기록 · 과정 글과 같게)
  // 수강생 명부는 '수업' 영역 자료 — 그 권한이 없거나 영역이 닫혀 있으면 부르지 않고(서버가 403) 리포트가 받은 이 반 학생(kids)으로 그린다(틀25)
  const own = !o.kids || areaOn(app, "class");
  if (own && S.rosterCourse !== S.courseId) { S.roster = null; S.rosterErr = ""; void loadRoster(app, S.courseId); }
  if (own && !S.roster) return S.rosterErr ? failHere(S.rosterErr, () => { S.rosterErr = ""; void loadRoster(app, S.courseId); app.redraw(); }) : html`<div class="loading">불러오는 중…</div>`;
  // name = 화면에 보이는 이름(같은 이름은 구별 글까지, 틀24) · plain = 학부모께 가는 안내 문구에 넣는 이름만
  // 리포트는 '그 리포트에 든 학생'(reportData — 그 기간 끝 날의 반)의 기록이라 지금 반으로 고르지 않는다: 그 뒤 반을 옮긴 학생도 줄에 남고, 그 뒤 새로 온 학생은 넣지 않는다(조건 줄 '보낸 학생 n / m명'과 같은 학생, 틀133)
  const rows: { student_id: string; class_id: number | null; sci_class_id?: number | null; name: string; plain: string; none?: boolean; out?: boolean }[] = !o.kids
    ? sendKids(S.roster!, o.cls, o.sends, S.termId).map((r) => ({ student_id: r.student_id, out: r.drop_here, class_id: r.class_id, sci_class_id: r.sci_class_id, name: dupName(r), plain: r.name }))
    : o.kids.map((r) => ({ ...r, class_id: o.cls, none: o.none?.(r.student_id) }));
  /** 지금 반: 그 뒤 반을 옮긴 학생이 하나라도 있을 때만 [지금 반] 칸을 따로 둔다(한 칸에 두 가지를 넣지 않는다 — 수학 반 · 과학 반도 따로, 옮긴 쪽만). 명부를 볼 수 없는 분에게는 없음 */
  const nowOf = (r: (typeof rows)[number]) => (o.kids && own ? S.roster!.find((x) => x.student_id === r.student_id) : undefined);
  const cc = classCols(), moved = (r: (typeof rows)[number], c: (typeof cc)[number]): boolean => { const e = nowOf(r); return !!e && c.id(e) !== c.id(r); };
  const nc = cc.filter((c) => rows.some((r) => moved(r, c)));
  const sendOf = (sid: string) => d.sends.find((s) => s.student_id === sid);
  const val = (r: (typeof rows)[number], by: string) => by === "class" || by === "sci" ? cc.find((c) => c.by === by)?.at(r) : by.startsWith("now-") ? ((e) => e && cc.find((c) => `now-${c.by}` === by)?.at(e))(nowOf(r)) : by === "on" ? sendOf(r.student_id)?.sent_on : by === "by" ? sendOf(r.student_id)?.sent_by : sendOf(r.student_id)?.note;
  const sorted = () => colSorted(SS, rows, val), shown = ["on", "by", "note"].includes(SS.by) ? sendHeld(`${S.termId}:${o.kind}:${o.k}:${o.cls}:${SS.by}:${SS.desc}:${SS.n}`, rows, sorted) : sorted();
  const th = (by: string, label: string) => colTh(SS, by, label, () => { SS.n++; app.redraw(); });
  const stuOk = can(app, "students", "viewer"); // 학생 이름 = 목록 학생 이름 한 꼴(kid_name.ts, 다른 표와 같게)
  const put = (sid: string, patch: Partial<Send>) => {
    const cur = sendOf(sid);
    if (cur) Object.assign(cur, patch); else d.sends.push({ student_id: sid, k: o.k, sent_on: null, sent_by: "", note: "", guide: null, ver: 0, ...patch });
  };
  const gateOf = (sid: string) => otherOk(app, "class", rows.find((r) => r.student_id === sid)?.class_id); // 맡지 않은 반이면 넣기 전에 묻는다(항목 211)
  const save = (sid: string, name: string, f: "sent_on" | "note", v: string, before: string) => saveCell(app, { gate: gateOf(sid),
    key: `send:${S.termId}:${o.kind}:${o.k}:${sid}:${f}`, pick: f === "sent_on", label: `${name} ${f === "sent_on" ? "보낸 날" : "메모"}`, before, value: v,
    call: async (from, at) => {
      const r = await api<{ conflict?: boolean; value: unknown; ver: number; sent_by?: string }>("sendSave", { term_id: at.term, student_id: sid, kind: o.kind, k: o.k, field: f, value: v, from });
      if (!r.conflict && f === "sent_on") { put(sid, { sent_by: r.sent_by ?? "" }); if (o.kind === "report") weeklyDirty.n++; } // 보낸 때의 종이가 새로 담김 · 비워짐
      return r;
    },
    set: (x) => { const key = `send:${S.termId}:${o.kind}:${o.k}:${sid}:${f}`; if (DAY.has(key)) DAY.set(key, x); put(sid, f === "sent_on" ? { sent_on: x || null } : { [f]: x }); },
  });
  /** 안내 문구 저장. v null = 자동 문구로 되돌리기. from 도 null 이면 '자동이던 줄' — 그사이 다른 분이 고쳤으면 서버가 알려 묻는다 */
  const saveGuide = (sid: string, name: string, v: string | null, before: string | null, auto: string) => {
    const key = `send:${S.termId}:${o.kind}:${o.k}:${sid}:guide`, raw = v ?? auto, set = (x: unknown) => put(sid, { guide: x == null ? null : String(x) });
    const at = hereAt(), seen = v === null ? undefined : seenAt(key), from0 = seen === undefined || seen === (before ?? auto) ? before : seen === auto ? null : seen;
    D.sending(key);
    gated(app, key, raw, gateOf(sid), () => void cellSave({ app, at, screen: "plan", key, label: `${name} 안내 문구`, raw, before: from0,
      put: async (from, at) => {
        const r = await api<{ conflict?: boolean; value: string | null }>("sendSave", { term_id: at.term, student_id: sid, kind: o.kind, k: o.k, field: "guide", value: v, from });
        if (r.conflict) return { conflict: r.value };
        set(r.value);
        return { value: r.value };
      },
      show: (x) => (x == null ? `(처음 글) ${auto}` : String(x) || "(빈칸)"), set, ok: () => D.saved(key, raw), drop: (sent) => D.drop(key, sent), keep: v !== null, again: (x) => again(app, x) }));
  };
  const sent = rows.filter((r) => sendOf(r.student_id)?.sent_on).length;
  void sent;
  const rep = o.kind === "report", tel = rep && phoneOk(app);
  if (tel) loadPhones(app, o.sends, o.kids ?? S.roster!);
  return html`${tel ? phoneErr(app) : nothing}${ed || !rows.length ? nothing : can(app, "class", "editor") ? html`<div class="note" role="note" data-testid="view-only" style="margin:0 0 8px"><b>보기 전용입니다.</b> '수업' 영역이 닫혀 있어 지금은 고칠 수 없습니다.</div>` : viewOnlyLine("보낸 날은 '수업'")}${rows.length ? html`<div class=${!rep ? "card" : cc.length + nc.length > 1 ? "card snd-rep snd-many" : "card snd-rep"}><div class="tbox"><table class="t wide"><thead><tr>${th("name", "학생")}${th("school", "학교")}${cc.map((c) => th(c.by, c.label))}${nc.map((c) => th(`now-${c.by}`, `지금 ${c.label}`))}${tel ? html`<th>학부모 연락처</th>` : nothing}${th("on", "보낸 날")}${th("by", "보낸 사람")}${th("note", "메모")}${rep ? html`<th class="snd-gh">안내 문구</th><th>글 복사</th>` : nothing}</tr></thead><tbody>
      ${repeat(shown, (r) => r.student_id, (r) => {
        const s = sendOf(r.student_id), on = s?.sent_on ?? "", note = s?.note ?? "", own = s?.guide ?? null, auto = o.guide ? fillGuide(o.guide.tpl, { ...o.guide, 이름: r.plain, 반: classText(r) }) : "", guide = own ?? auto;
        const kd = `send:${S.termId}:${o.kind}:${o.k}:${r.student_id}:sent_on`, kn = `send:${S.termId}:${o.kind}:${o.k}:${r.student_id}:note`, kg = `send:${S.termId}:${o.kind}:${o.k}:${r.student_id}:guide`;
        return html`<tr><td class="l">${kidCol(r, stuOk ? stuHref(app.ws, "class", r.student_id) : null)}</td>${schoolTd(r.student_id)}${cc.map((c, i) => html`<td>${r.out && !i ? html`<span class="chip warn" data-out>이 학기에서 빠짐</span>` : c.text(r) || "-"}</td>`)}${nc.map((c) => { const e = nowOf(r); return html`<td ?data-now-class=${moved(r, c)}>${e ? c.text(e) || "미배정" : "-"}</td>`; })}${tel ? phoneCell(app, r) : nothing}
          <td class=${sendingCell(kd) ? "c saving" : "c"}>${r.none && !on ? "리포트 없음" : !ed ? on || "-" : html`<input type="date" class="sel" style="text-align:center" aria-label=${`${r.name} 보낸 날`} aria-invalid=${heldInv(kd)} .value=${live(heldRaw(kd) ?? on)}
            @focus=${() => void DAY.set(kd, on)} @blur=${() => void DAY.delete(kd)} @change=${(e: Event) => save(r.student_id, r.name, "sent_on", (e.target as HTMLInputElement).value, on)}>`}</td>
          <td>${s?.sent_by || "-"}</td>
          <td data-wrap=${ed || note ? "" : "mid"} class=${sendingCell(kn) ? "l saving" : ed || note ? "l" : "c"}>${!ed ? note || "-" : html`<input class=${rep ? "sel snd-memo" : "sel"} style=${rep ? nothing : "width:100%;max-width:none;min-width:200px"} aria-label=${`${r.name} 메모`} aria-invalid=${heldInv(kn)} .value=${live(D.value(kn, heldRaw(kn) ?? note))}
            @input=${D.input(kn)} @blur=${D.blur(kn, note)} @change=${(e: Event) => save(r.student_id, r.name, "note", (e.target as HTMLInputElement).value, note)}>${keptNote(kn)}`}</td>
          ${rep && r.none ? html`<td>-</td><td>-</td>` : rep ? html`<td data-wrap class="l"><div class="snd-guide">${!ed ? html`<div class="snd-text">${guide}</div>` : textCell({ key: kg, label: `${r.name} 안내 문구`, saved: guide, edit: ed, bare: true, save: (v) => saveGuide(r.student_id, r.name, v, own, auto) })}
            ${own === null ? nothing : html`<div class="snd-own"><span class="chip">고친 글</span>${!ed ? nothing : html`<button class="btn sm" type="button" aria-label=${`${r.name} 처음 글로 되돌리기`} @click=${async () => {
              if (await ask("처음 글로 되돌리기", `${r.name} 학생의 고친 글을 없애고 처음 글로 바꿉니다.`, "되돌리기")) saveGuide(r.student_id, r.name, null, sendOf(r.student_id)?.guide ?? null, auto);
            }}>처음 글로 되돌리기</button>`}</div>`}</div></td>
          <td>${o.fresh ? guideCopy(r, () => D.value(kg, heldRaw(kg) ?? guide), () => D.value(kg, heldRaw(kg) ?? "\0") !== "\0" || sendingCell(kg), auto, o.fresh) : nothing}</td>` : nothing}</tr>`;
      })}</tbody></table></div></div>` : html`<div class="card"><div class="empty">학생이 없습니다.</div></div>`}`;
}

/** 과정 글 칸 하나(0044 plan_diff · tt_rules — 총괄 항목 175): 고칠 수 있는 분(수업 admin)은 글 칸, 그 밖은 글만(비면 카드째 없음).
 *  안내장 손글과 같은 자료(syllabusList) · 같은 저장 길(letterTextSave — from · 충돌 창 · 머리 저장 표시) */
export function courseTextCard(app: App, p: CoursePart, title: string, hint: string, screen?: "timetable" | "overview"): TemplateResult | typeof nothing {
  if (!S.termId) return nothing;
  need(app, p);
  const d = Y.term === S.termId ? Y.data : null;
  if (!d) return nothing; // 받는 중 · 실패는 조용히(시간표 · 현황 본문은 그대로)
  const body = d.texts[p]?.body ?? "";
  if (!d.admin && !body) return nothing;
  const key = `course:${S.courseId}:${p}`;
  return html`<section class="card" data-testid=${`text-${p}`} style="margin-top:var(--sp-4)"><div class="ch"><h3>${title}</h3><span class="note">${hint}</span></div><div class="cb">
    ${d.admin ? html`<div class="form">${textCell({ key, label: title, saved: body, edit: true, bare: true,
      save: (v, before) => saveCell(app, { screen, key, label: title, before, value: v,
        call: (from, at) => api("letterTextSave", { course_id: at.course, part: p, value: v, from }), set: (x) => { d.texts[p] = { body: x, ver: d.texts[p]?.ver ?? 0 }; } }) })}</div>`
      : html`<p style="white-space:pre-wrap;margin:0">${body}</p>`}</div></section>`;
}

/** 실전특강 설정 › 과정·반 아래 카드: 학부모 안내장의 손글 셋(운영 개요 · 학생 관리 원칙 · 안내 사항). 과정마다, 처음 값 비움. 칸을 옮기면 저장(알림은 머리 오른쪽 저장 표시) */
export function letterTextsCard(app: App): TemplateResult {
  if (!S.termId) return html``;
  need(app, "setup");
  const d = Y.term === S.termId ? Y.data : null;
  return html`<div class="card"><div class="ch"><h3>학부모 안내장 글</h3></div><div class="cb">
    ${!d ? (Y.err ? failHere(Y.err, () => { Y.term = 0; Y.err = ""; void load(app); }) : html`<div class="loading">불러오는 중…</div>`) : html`<div class="form">
      ${PARTS.map((p) => textCell({ key: `letter:${S.courseId}:${p}`, label: PART_KO[p], saved: d.texts[p].body, edit: d.admin,
        save: (v, before) => saveCell(app, { screen: "setup", key: `letter:${S.courseId}:${p}`, label: `안내장 ${PART_KO[p]}`, before, value: v,
          call: (from, at) => api("letterTextSave", { course_id: at.course, part: p, value: v, from }), set: (x) => { d.texts[p].body = x; } }) }))}
    </div><p class="note">비워 둔 칸은 인쇄한 안내장에 나오지 않습니다.</p>`}
  </div></div>`;
}

/** 실전특강 설정 › 과정·반 아래 카드: 학생 리포트 발송 기록의 자동 안내 문구 틀(0050). 과정 틀 하나 + 이 학기만 따로. 고친 줄(직접 고침)은 바뀌지 않는다 */
export function guideTextsCard(app: App): TemplateResult | typeof nothing {
  const d = S.termId && Y.term === S.termId ? Y.data : null; // 받기 · 실패 알림은 바로 위 안내장 글 카드가 한다
  if (!d) return nothing;
  const cell = (part: "course" | "term", label: string) => {
    const key = `guide:${part === "course" ? S.courseId : `t${S.termId}`}`;
    return textCell({ key, label, saved: d.guide[part], edit: d.admin, save: (v, before) => saveCell(app, { screen: "setup", key, check: guideBad, label: `안내 문구 ${label}`, before, value: v,
      call: (from, at) => api("guideTextSave", { course_id: at.course, term_id: part === "term" ? at.term : null, value: v, from }), set: (x) => { d.guide[part] = x; } }) });
  };
  return html`<div class="card" data-testid="guide-texts"><div class="ch"><h3>리포트 안내 문구 틀</h3><span class="note">학생 리포트 › 보낸 날 적기의 안내 문구가 이 글로 채워집니다. 고친 글은 바뀌지 않습니다.</span></div><div class="cb">
    <div class="form">${cell("course", "과정 틀")}${cell("term", "이 학기만 따로(비우면 과정 틀)")}</div>
    <p class="note">{이름} 자리에는 그 학생 이름이 들어갑니다. {반} 은 반 이름, {리포트} 는 몇 차 리포트인지, {범위} 는 모의고사 회차입니다. 과정 틀을 비우면 처음 글로 돌아갑니다.</p>
    <div class="snd-prev" aria-label="안내 문구 보기"><b>이렇게 보입니다</b><p>${fillGuide(d.guide.term || d.guide.course, { 이름: "홍길동", 반: "A반", 리포트: "3차", 범위: "모의 7~9회" })}</p></div>
  </div></div>`;
}
