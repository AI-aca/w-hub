// 수업: 시간표 요약(요일 틀) · 시간표 상세(날짜별 회차·휴강) · 주차 일괄 생성
// 반 칸 하나(과목·강사·메모·비우기)는 칸 저장(slotCellSave·sessionCellSave + from): 바뀜 칸만 보내고, 학기 전체를 다시 받지 않고 그 줄의 ver·칸만 고친다.
// 줄(날짜·시간·주차 이름·평가 회차·휴강)은 지금처럼 줄 저장(slotSave·sessionSave) — 서버가 칸 저장으로 줄 ver 를 올리므로 화면도 새 ver 를 들고 있다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { sendKeys } from "../../shared/core/resend";
import { go, href } from "../../shared/core/route";
import { EV } from "../../shared/core/class_words";
import { ask, busyFlag, nw, openChoice, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can, wsName } from "../../shell/app";
import { head } from "../../shell/layout";
import { type Cell, classes, dlabel, loadTerm, S, type Session, type Slot, sjKey, staffName, subjects, subjName, subjOf, termCall, WD } from "./state";
import { classCond } from "./cond";
import { innerTabs } from "./inner";
import { classLogButton, conflictAsk, saveErr, saveOnce, saveView } from "./log";
import { kstDay } from "../../shared/core/kst";

const wrap = (app: App) => <T,>(fn: () => Promise<T>) => saveOnce(app, "timetable", fn);
const call = (app: App, action: string, body: Record<string, unknown>, okMsg: Parameters<typeof termCall>[3] = "", sent?: () => void) => termCall(app, action, body, okMsg, wrap(app), sent);
/** [바뀐 내역]: 시간표 줄·칸 기록(보기만). 되돌리기가 없으니 닫은 뒤에도 화면 자료는 그대로 — after 는 학기 자료 다시 받기 */
const logBtn = (app: App) => classLogButton(app, "timetable", () => loadTerm(app, S.termId));

const ORDER = [1, 2, 3, 4, 5, 6, 0];
let hidePast = false;

function cellView(c: Cell | undefined, nth = 0): TemplateResult {
  if (!c || (!c.subject_id && !c.staff_id && !c.note)) return html`<span class="note">—</span>`;
  const s = subjOf(c.subject_id);
  return html`<div class="ttc"><b>${s ? html`<span class="sj" data-sj=${sjKey(s.id)}>${`${s.emoji} ${s.name}`.trim()}</span>` : ""}${s && nth ? html` <span class="nth nw">${nth}회차</span>` : nothing}</b><small>${staffName(c.staff_id)}</small>${c.note ? html`<small>${c.note}</small>` : nothing}</div>`;
}

type Row = Slot | Session;
type Field = "subject_id" | "staff_id" | "note";
const FIELDS: Field[] = ["subject_id", "staff_id", "note"];
const FIELD_KO: Record<Field, string> = { subject_id: "과목", staff_id: "강사", note: "메모" };
const showField = (k: Field, v: unknown): string => (v == null || v === "" ? "" : k === "subject_id" ? subjName(Number(v)) : k === "staff_id" ? staffName(String(v)) : String(v));
const showCell = (c: Cell | null | undefined): string => (c ? FIELDS.map((k) => showField(k, c[k])).filter(Boolean).join(" · ") : "");
const withCell = (cells: Cell[], classId: number, c: Cell | null): Cell[] =>
  [...cells.filter((x) => x.class_id !== classId), ...(c && (c.subject_id || c.staff_id || c.note) ? [c] : [])];
interface CellResp { ok: boolean; conflict?: boolean; cell: Cell | null; ver: number }

/** 반 칸 하나 저장: 바뀜 칸(과목·강사·메모)마다 from(창을 열 때 본 값)을 같이 보낸다. next = null 이면 칸 비우기.
 *  그사이 다른 분이 바꿨으면(200 conflict) 충돌 창 → 내 값이면 지금 값을 from 으로 다시. 서버가 돌려준 그 줄의 ver·칸만 화면 자료에 넣는다.
 *  성적이 있는 칸 비우기(400 has_records)·휴강 회차(400 holiday)·남의 칸(403 not_mine)은 알리고 창을 열어 둔다(false). */
async function saveCell(app: App, kind: "slot" | "session", row: Row, classId: number, label: string, next: Cell | null): Promise<boolean> {
  const action = kind === "slot" ? "slotCellSave" : "sessionCellSave";
  const base = { term_id: S.termId, [kind === "slot" ? "slot_id" : "session_id"]: row.id, class_id: classId };
  let cur = row.cells.find((x) => x.class_id === classId) ?? null;
  const apply = (r: CellResp) => { row.ver = r.ver; row.cells = withCell(row.cells, classId, r.cell); cur = r.cell; app.redraw(); };
  let kept = false;
  try {
    await saveOnce(app, "timetable", async () => {
      if (!next) {
        if (!cur) return { ok: true };
        let from: Cell = cur;
        for (;;) {
          const r = await api<CellResp>(action, { ...base, remove: true, from });
          apply(r);
          if (!r.conflict) return r;
          if (!r.cell || !(await conflictAsk(`${label} 칸 비우기`, showCell(r.cell), "빈칸"))) { kept = true; return { conflict: true }; }
          from = r.cell;
        }
      }
      for (const k of FIELDS) {
        const want = k === "note" ? next.note.trim() : next[k];
        let from: unknown = cur?.[k] ?? null;
        if ((from ?? "") === (want ?? "")) continue;
        for (;;) {
          const r = await api<CellResp>(action, { ...base, field: k, value: want, from });
          apply(r);
          if (!r.conflict) break;
          const now = r.cell?.[k] ?? null;
          if ((now ?? "") === (want ?? "")) break;
          if (!(await conflictAsk(`${label} ${FIELD_KO[k]}`, showField(k, now), showField(k, want)))) { kept = true; break; }
          from = now;
        }
      }
      return kept ? { conflict: true } : { ok: true };
    });
  } catch (e) {
    toast(saveErr(e), "bad");
    return false;
  }
  if (kept) toast(`${label}: 다른 분 값을 그대로 두었습니다.`);
  return true;
}

/** 칸 하나(반) 고치기 창: 과목·강사·메모. 저장 중에는 단추를 막는다(느린 인터넷에서 두 번 눌러 두 번 보내지 않게) */
function editCell(title: string, cur: Cell | undefined, classId: number, onSave: (c: Cell | null) => Promise<boolean>): void {
  const f: Cell = { class_id: classId, subject_id: cur?.subject_id ?? null, staff_id: cur?.staff_id ?? null, note: cur?.note ?? "" };
  const staff = (S.meta?.staff ?? []).filter((x) => x.active || x.id === f.staff_id);
  const st = { busy: false };
  const run = async (c: Cell | null, close: () => void, redraw: () => void) => {
    if (st.busy) return;
    st.busy = true; redraw();
    const ok = await onSave(c);
    st.busy = false;
    if (ok) close(); else redraw();
  };
  openDialog(title, (close, redraw) => html`<div class="db"><div class="form">
    <label class="fld"><span>과목</span><select @change=${(e: Event) => { f.subject_id = Number((e.target as HTMLSelectElement).value) || null; }}>
      <option value="">(비움)</option>${subjects().filter((s) => s.active || s.id === f.subject_id).map((s) => html`<option value=${String(s.id)} ?selected=${s.id === f.subject_id}>${s.emoji} ${s.name}</option>`)}</select></label>
    <label class="fld"><span>강사</span><select @change=${(e: Event) => { f.staff_id = (e.target as HTMLSelectElement).value || null; }}>
      <option value="">(비움)</option>${staff.map((s) => html`<option value=${s.id} ?selected=${s.id === f.staff_id}>${s.name}${s.subjects.length ? ` (${s.subjects.join("·")})` : ""}</option>`)}</select></label>
    <label class="fld full"><span>메모</span><input maxlength="200" .value=${f.note} @input=${(e: Event) => { f.note = (e.target as HTMLInputElement).value; }}></label>
  </div></div><div class="df">
    <button class="btn bad" ?disabled=${st.busy} @click=${() => run(null, close, redraw)}>칸 비우기</button><div class="sp"></div>
    <button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${st.busy} @click=${() => run({ ...f }, close, redraw)}>${st.busy ? "저장 중…" : "저장"}</button></div>`, { leave: savingLeave(() => st.busy) });
}

function editSlot(app: App, s: Slot | null): void {
  const f = { weekday: s?.weekday ?? 6, start_t: s?.start_t ?? "", end_t: s?.end_t ?? "" };
  const sv = busyFlag();
  openDialog(s ? "시간대 고치기" : "시간대 추가", (close, redraw) => html`<div class="db"><div class="form">
    <label class="fld"><span>요일</span><select @change=${(e: Event) => { f.weekday = Number((e.target as HTMLSelectElement).value); }}>
      ${ORDER.map((d) => html`<option value=${String(d)} ?selected=${d === f.weekday}>${WD[d]}요일</option>`)}</select></label><div></div>
    <label class="fld"><span>시작</span><input type="time" .value=${f.start_t} @input=${(e: Event) => { f.start_t = (e.target as HTMLInputElement).value; }}></label>
    <label class="fld"><span>끝</span><input type="time" .value=${f.end_t} @input=${(e: Event) => { f.end_t = (e.target as HTMLInputElement).value; }}></label>
  </div></div><div class="df">
    ${s ? html`<button class="btn bad" ?disabled=${sv.busy} @click=${async () => { if (await ask("시간대 삭제", `${WD[s.weekday]} ${s.start_t}~${s.end_t} 줄을 삭제할까요?`, "삭제") && await sv.run(redraw, (sent) => call(app, "slotDelete", { id: s.id }, "삭제했습니다.", sent))) close(); }}>삭제</button>` : nothing}
    <div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${sv.busy} @click=${async () => {
      const b = { id: s?.id, ver: s?.ver, ...f, cells: s?.cells ?? [] };
      if (await sv.run(redraw, (sent) => call(app, "slotSave", s ? b : { ...b, client_key: KEYS.of(b) }, "저장했습니다.", sent))) { KEYS.done(b); close(); }
    }}>저장</button></div>`, { leave: savingLeave(() => sv.busy) });
}

/** 새 시간대·새 회차의 다시 보내기 열쇠(항목 128): 응답을 못 받아 다시 눌러도 같은 내용이면 서버가 또 만들지 않는다 */
const KEYS = sendKeys();

/** 주차 일괄 생성 알림 — 사실대로. 같은 날·같은 시각 회차가 이미 있으면 서버는 새로 만들지 않고 빠진 반 칸만 채운다(다시 눌러도 두 벌이 되지 않게, 항목 128) */
const weekMsg = (label: string, made: number, existed: number, filled: number): string =>
  !existed ? `${label} 회차를 만들었습니다.`
    : `${label}: 새로 만든 회차 ${made}개 · 이미 있던 회차 ${existed}개 · 이미 있던 회차에 채운 반 칸 ${filled}개`;

function batchCreate(app: App): void {
  const days = [...new Set(S.term!.slots.map((s) => s.weekday))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  if (!days.length) { toast("먼저 시간표 › 요일 틀에 시간대를 하나 이상 넣으세요.", "bad"); return; }
  const labels = S.term!.sessions.map((s) => Number(s.week_label.replace(/\D/g, ""))).filter((n) => n > 0);
  const f = { week_label: `${(labels.length ? Math.max(...labels) : 0) + 1}주차`, dates: {} as Record<string, string> };
  const sv = busyFlag();
  openDialog("주차 일괄 생성", (close, redraw) => html`<div class="db">
    <p class="note" style="margin-top:0">시간표 › 요일 틀을 고른 날짜에 그대로 복사해 날짜별 회차에 회차를 만듭니다.</p>
    <div class="form"><label class="fld full"><span>주차 이름</span><input .value=${f.week_label} @input=${(e: Event) => { f.week_label = (e.target as HTMLInputElement).value; }}></label>
    ${days.map((d) => html`<label class="fld"><span>${WD[d]}요일 날짜</span><input type="date" @input=${(e: Event) => { f.dates[String(d)] = (e.target as HTMLInputElement).value; }}></label>`)}
  </div></div><div class="df"><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${sv.busy} @click=${async () => {
      if (days.some((d) => !f.dates[String(d)])) { toast("모든 요일의 날짜를 고르세요.", "bad"); return; }
      if (await sv.run(redraw, (sent) => call(app, "sessionsFromSlots", f, (r) => weekMsg(f.week_label, Number(r.created ?? 0), Number(r.existed ?? 0), Number(r.filled ?? 0)), sent))) { close(); go(app.ws, "class", String(S.termId), "detail"); }
    }}>복사 생성하기</button></div>`, { leave: savingLeave(() => sv.busy) });
}

/** [주차 일괄 생성] — 요일 틀이 비어 있으면 누르면 늘 실패하므로 잠근다. 까닭과 갈 곳은 batchWhy(본문 맨 위) */
function batchBtn(app: App): TemplateResult {
  return html`<button class="btn" ?disabled=${!S.term!.slots.length} @click=${() => batchCreate(app)}>주차 일괄 생성</button>`;
}
/** 잠긴 까닭 한 줄: 머리 단추 줄(390 에서 옆으로 밀림) 밖, 본문 맨 위(빈 상자 바로 위)에 둔다 — 390 머리가 이미 200px 를 넘어(요일 틀 235 · 날짜별 회차 298) 끝까지 읽히게. 접지 않는다.
 *  요일 틀 화면에서는 머리의 [+ 시간대 추가], 날짜별 회차에서는 요일 틀 링크 */
function batchWhy(app: App, here: "summary" | "detail"): TemplateResult | typeof nothing {
  if (S.term!.slots.length || !can(app, "class", "editor")) return nothing;
  return html`<p class="note" data-testid="batch-why" style="margin:0 0 8px">[주차 일괄 생성]이 잠겨 있습니다: ${here === "summary" ? "요일 틀에 시간대를 먼저 넣으세요 → [+ 시간대 추가]" : html`<a href=${href(app.ws, "class", String(S.termId), "summary")}>요일 틀</a>에 시간대를 먼저 넣으세요`}</p>`;
}

export function summaryMain(app: App): TemplateResult {
  const ed = can(app, "class", "editor");
  const cls = classes();
  const slots = S.term!.slots;
  return html`${head({ cond: classCond(app), title: "시간표", tabs: innerTabs(app, "timetable"), tab: "summary", save: saveView(app, "timetable"),
    primary: ed ? html`<button class="btn pri" @click=${() => editSlot(app, null)}>+ 시간대 추가</button>` : undefined,
    actions: html`${ed ? batchBtn(app) : nothing}${logBtn(app)}` })}
  <div class="content">${batchWhy(app, "summary")}${slots.length ? html`<div class="gridwrap tbox"><table class="g tt">
    <thead><tr><th class="fx" style="left:0;min-width:110px">요일·시간</th>${cls.map((c) => html`<th style="min-width:130px">${c.name}</th>`)}</tr></thead>
    <tbody>${slots.map((s) => html`<tr>
      <td class="fx ${ed ? "click" : ""}" style="left:0" @click=${() => ed && editSlot(app, s)}><b class=${`wd${s.weekday}`}>${WD[s.weekday]}요일</b><div class="note">${s.start_t}~${s.end_t}</div></td>
      ${cls.map((c) => { const cur = s.cells.find((x) => x.class_id === c.id); return html`<td class=${ed ? "click" : ""}
        @click=${() => ed && editCell(`${WD[s.weekday]} ${s.start_t} · ${c.name}`, cur, c.id, (n) => saveCell(app, "slot", s, c.id, `${WD[s.weekday]} ${s.start_t} ${c.name}`, n))}>${cellView(cur)}</td>`; })}
    </tr>`)}</tbody></table></div>` : html`<div class="card"><div class="empty">시간대가 없습니다. ${ed ? "‘+ 시간대 추가’로 요일·시간을 넣으세요." : ""}</div></div>`}
    ${ed ? html`<div class="note" style="margin-top:8px">칸을 누르면 과목·강사를 고칩니다. 요일·시간 칸을 누르면 시간을 고치거나 지웁니다.</div>` : nothing}</div>`;
}

function editSession(app: App, s: Session | null, kind: "class" | "holiday"): void {
  const f = { on_date: s?.on_date ?? "", start_t: s?.start_t ?? "", end_t: s?.end_t ?? "", week_label: s?.week_label ?? "", note: s?.note ?? "", important: s?.important ?? kind === "holiday", kind: s?.kind ?? kind, mock: s?.mock ?? false };
  const sv = busyFlag();
  openDialog(s ? "회차 고치기" : kind === "holiday" ? "휴강 추가" : "회차 추가", (close, redraw) => html`<div class="db"><div class="form">
    <label class="fld"><span>날짜</span><input type="date" .value=${f.on_date} @input=${(e: Event) => { f.on_date = (e.target as HTMLInputElement).value; }}></label>
    <label class="fld"><span>주차</span><input placeholder="예: 3주차" .value=${f.week_label} @input=${(e: Event) => { f.week_label = (e.target as HTMLInputElement).value; }}></label>
    ${f.kind === "class" ? html`
      <label class="fld"><span>시작</span><input type="time" .value=${f.start_t} @input=${(e: Event) => { f.start_t = (e.target as HTMLInputElement).value; }}></label>
      <label class="fld"><span>끝</span><input type="time" .value=${f.end_t} @input=${(e: Event) => { f.end_t = (e.target as HTMLInputElement).value; }}></label>` : nothing}
    <label class="fld full"><span>${f.kind === "holiday" ? "휴강 사유" : "메모"}</span><input maxlength="300" .value=${f.note} @input=${(e: Event) => { f.note = (e.target as HTMLInputElement).value; }}></label>
    <label class="full" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${f.important} @change=${(e: Event) => { f.important = (e.target as HTMLInputElement).checked; }}>중요 표시</label>
    ${f.kind === "class" ? html`<label class="full" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${f.mock} @change=${(e: Event) => { f.mock = (e.target as HTMLInputElement).checked; }}>${EV} 회차(성적 입력에 ‘${EV} 원점수’ 칸이 생깁니다. ${wsName(app)} 모의고사는 모의고사에서 넣습니다)</label>` : nothing}
  </div></div><div class="df">
    ${s ? html`<button class="btn bad" ?disabled=${sv.busy} @click=${async () => { if (await ask("회차 삭제", `${dlabel(s.on_date)} ${s.start_t} 줄을 삭제할까요?`, "삭제") && await sv.run(redraw, (sent) => call(app, "sessionDelete", { id: s.id }, "삭제했습니다.", sent))) close(); }}>삭제</button>` : nothing}
    <div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${sv.busy} @click=${async () => { if (await saveSession(app, s, f, (fn) => sv.run(redraw, fn))) close(); }}>저장</button></div>`, { leave: savingLeave(() => sv.busy) });
}

/** 회차 저장. 주차 이름을 바꿨고 같은 주차의 다른 회차가 있으면 같이 바꿀지 묻는다(평가는 주차 이름으로 한 주를 묶음 — 한 줄만 바뀌면 같은 주가 둘로 갈라짐). */
async function saveSession(app: App, s: Session | null, f: Record<string, unknown> & { week_label: string }, send: (fn: (sent: () => void) => Promise<boolean>) => Promise<boolean | undefined> = (fn) => fn(() => {})): Promise<boolean> {
  const old = s?.week_label ?? "";
  const now = f.week_label.trim();
  const same = s && old.trim() && now !== old.trim() ? S.term!.sessions.filter((x) => x.id !== s.id && x.week_label === old) : [];
  let rename = false;
  if (same.length) {
    const pick = await renameAsk(old, now, same.length);
    if (pick === null) return false;
    rename = pick;
  }
  const b = { id: s?.id, ver: s?.ver, ...f, cells: s?.cells ?? [], rename_week: rename };
  const ok = !!await send((sent) => call(app, "sessionSave", s ? b : { ...b, client_key: KEYS.of(b) }, // 바쁨은 보내는 동안만(주차 이름 물음은 빼고)
    rename ? `저장했습니다. 같은 주차 회차 ${same.length}개도 '${now || "(빈 이름)"}'(으)로 바꿨습니다.` : "저장했습니다.", sent));
  if (ok) KEYS.done(b);
  return ok;
}

/** 같이 바꾸기 → true, 이 회차만 → false, 취소 → null */
function renameAsk(old: string, now: string, n: number): Promise<boolean | null> {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v: boolean | null, close: () => void) => { if (!done) { done = true; close(); resolve(v); } };
    openChoice("주차 이름 바꾸기", (close) => html`<div class="db">주차 이름을 '${old}' → '${now || "(빈 이름)"}'(으)로 바꿉니다.<br>
      같은 '${old}' 주차의 다른 회차 <b>${n}개</b>도 같이 바꿀까요? 평가는 주차 이름으로 한 주를 묶으므로, 이 회차만 바꾸면 다른 주로 계산됩니다.</div>
      <div class="df"><button class="btn" @click=${() => fin(null, close)}>취소</button><div class="sp"></div>
      <button class="btn" @click=${() => fin(false, close)}>이 회차만</button>
      <button class="btn pri" @click=${() => fin(true, close)}>${n}개도 같이 바꾸기</button></div>`, { leave: null });
  });
}

export function detailMain(app: App): TemplateResult {
  const ed = can(app, "class", "editor");
  const score = can(app, "scores_weekly", "viewer"); // 시간표를 못 고치는 선생님은 칸을 누르면 성적 입력으로
  const cls = classes();
  const today = kstDay();
  const rows = S.term!.sessions.filter((s) => !hidePast || s.on_date >= today);
  let lastWeek = "";
  // 반마다 과목이 몇 번째 수업인지(옛 사이트의 '대수 3차' 표시)
  const nth = new Map<string, number>();
  const cnt: Record<string, number> = {};
  for (const s of S.term!.sessions) for (const c of s.cells) if (s.kind === "class" && c.subject_id) {
    const k = `${c.class_id}:${c.subject_id}`;
    nth.set(`${s.id}:${c.class_id}`, (cnt[k] = (cnt[k] ?? 0) + 1));
  }
  return html`${head({ cond: classCond(app), title: "시간표", tabs: innerTabs(app, "timetable"), tab: "detail", save: saveView(app, "timetable"), chips: html`<span class="chip">${S.term!.sessions.filter((s) => s.kind === "class").length}회차</span>`,
    primary: ed ? html`<button class="btn pri" @click=${() => editSession(app, null, "class")}>+ 회차 추가</button>` : undefined,
    actions: html`<label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${hidePast} @change=${(e: Event) => { hidePast = (e.target as HTMLInputElement).checked; app.redraw(); }}>지난 회차 숨기기</label>
      ${ed ? html`${batchBtn(app)}<button class="btn" @click=${() => editSession(app, null, "holiday")}>+ 휴강 추가</button>` : nothing}${logBtn(app)}` })}
  <div class="content">${batchWhy(app, "detail")}${rows.length ? html`<div class="gridwrap tbox"><table class="g tt">
    <thead><tr><th class="fx" style="left:0;min-width:70px">주차</th><th style="min-width:110px">날짜</th><th>시간</th>${cls.map((c) => html`<th style="min-width:130px">${c.name}</th>`)}</tr></thead>
    <tbody>${rows.map((s) => {
      const wk = s.week_label !== lastWeek ? (lastWeek = s.week_label) : "";
      const rowEdit = () => ed && editSession(app, s, s.kind);
      return html`<tr class=${s.kind === "holiday" ? "hol" : s.on_date < today ? "past" : ""}>
        <td class="fx" style="left:0"><b>${wk}</b></td>
        <td class=${ed ? "click" : ""} @click=${rowEdit}>${s.important ? html`<span class="star on" title="중요 표시">★</span>` : nothing}${nw(dlabel(s.on_date))}${s.mock ? html` <span class="chip warn">${EV}</span>` : nothing}</td>
        <td class=${ed ? "click" : ""} @click=${rowEdit}>${s.kind === "holiday" ? "" : `${s.start_t}~${s.end_t}`}</td>
        ${s.kind === "holiday" ? html`<td colspan=${cls.length} class="holnote ${ed ? "click" : ""}" @click=${rowEdit}>${s.note || "휴강"}</td>`
          : cls.map((c) => { const cur = s.cells.find((x) => x.class_id === c.id); return html`<td class=${ed || (cur && score) ? "click" : ""}
            @click=${() => ed ? editCell(`${dlabel(s.on_date)} ${s.start_t} · ${c.name}`, cur, c.id, (n) => saveCell(app, "session", s, c.id, `${dlabel(s.on_date)} ${s.start_t} ${c.name}`, n))
              : cur && score && go(app.ws, "class", String(S.termId), "input", String(s.id), String(c.id))}>${cellView(cur, nth.get(`${s.id}:${c.id}`))}</td>`; })}
      </tr>`;
    })}</tbody></table></div>` : html`<div class="card"><div class="empty">회차가 없습니다. ${ed ? "‘주차 일괄 생성’으로 요약 틀을 날짜에 복사하거나 ‘+ 회차 추가’를 쓰세요." : ""}</div></div>`}
    ${ed ? html`<div class="note" style="margin-top:8px">날짜·시간 칸을 누르면 회차를 고치거나 지웁니다. 반 칸을 누르면 과목·강사를 고칩니다.</div>` : score ? html`<div class="note" style="margin-top:8px">반 칸을 누르면 그 회차·그 반의 성적 입력으로 갑니다.</div>` : nothing}</div>`;
}
