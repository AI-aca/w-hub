// 수업: 시간표 요약(요일별 시간표) · 시간표 상세(날짜별 수업·휴강) · 여러 주 수업 한꺼번에 만들기
// 반 칸 하나(과목·강사·메모·비우기)는 칸 저장(slotCellSave·sessionCellSave + from): 바뀜 칸만 보내고, 학기 전체를 다시 받지 않고 그 줄의 ver·칸만 고친다.
// 줄(날짜·시간·주차 이름·평가 회차·휴강)은 지금처럼 줄 저장(slotSave·sessionSave) — 서버가 칸 저장으로 줄 ver 를 올리므로 화면도 새 ver 를 들고 있다.
//   단 칸 저장의 답 ver 는 하나만 올랐을 때만 받는다: 그보다 크면 그사이 다른 분이 그 줄(시간·다른 반 칸)을 바꾼 것인데 화면은 내 칸만 고쳤으므로,
//   받으면 뒤의 줄 저장이 옛 시간 · 옛 칸 전부를 맞는 ver 로 보내 다른 분 고침을 말없이 되돌렸다(서버는 칸을 지웠다 다시 넣음 — 저장 걷기 12-23).
//   틈이 있으면 ver 를 받지 않고 학기를 새로 받는다. 줄 고치기 창은 409 뒤 쓴 값을 두고 '다른 분이 먼저 고쳤습니다 · 지금 값'을 보인 뒤 다시 [저장]하면 새 줄의 ver · 칸으로 보낸다.
import { type Follow, followText } from "../../shell/record_follow";
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { josa } from "../../shared/core/josa";
import { type LostKeys, lostKeys, sendKeys } from "../../shared/core/resend";
import { go, href, onlyHere } from "../../shared/core/route";
import { EV } from "../../shared/core/class_words";
import { ask, busyFlag, errMsg, mdw, openChoice, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { longCells } from "../../shared/ui/long_cells";
import { badNum } from "../../shared/ui/numguard";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { type Cell, classes, className, dlabel, loadTerm, noneHere, S, type Session, type Slot, sjKey, staffName, subjects, subjName, subjOf, termCall, WD, badTimes } from "./state";
import { unseen } from "./unseen";
import { saveCell } from "./tt_cell";
import { marksHeld } from "./tt_marks";
import { lostOr, rowBase } from "./rowbase";
import { clearOk, delWhat, moveOk, noneWhy } from "./own_ask";
import { classCond, condRow, setupGo, termGo } from "./cond";
import { looseLine, mockCell, mockDays, mockMarks, reviewCell, summaryMore } from "./tt_more";
import { missing, noSubject, todoLine, todoPick, unlinkedNote, weekCell } from "./tt_todo";
import { courseTextCard, SEL_FIT } from "./syllabus";
import { viewTabs } from "./inner";
import { type Col, table, type TableState } from "../../shared/ui/table";
import { classLogButton, isCode, saveOnce, saveView } from "./log";
import { kstDay } from "../../shared/core/kst";
import { pastHidden } from "./open_at";
import { labelAfter, weekPlans, WEEKS_MAX } from "../../shared/core/week_label";
import "./timetable.css";

const wrap = (app: App, press: boolean) => <T,>(fn: () => Promise<T>) => saveOnce(app, "timetable", fn, press);
const call = (app: App, action: string, body: Record<string, unknown>, okMsg: Parameters<typeof termCall>[3] = "", sent?: () => void, told?: (e: unknown) => boolean) => termCall(app, action, body, okMsg, wrap(app, action === "slotDelete" || action === "sessionDelete"), sent, told);
/** [바뀐 내역]: 시간표 줄·칸 기록(보기만). 되돌리기가 없으니 닫은 뒤에도 화면 자료는 그대로 — after 는 학기 자료 다시 받기 */
const logBtn = (app: App) => classLogButton(app, "timetable", () => loadTerm(app, S.termId));

const ORDER = [1, 2, 3, 4, 5, 6, 0];
/** [지난 회차 숨기기](날짜별 회차 · 선생님별이 같이 씀). null = 아직 누르지 않음: 남은 회차가 있으면 숨긴 채 연다(open_at.ts pastHidden).
 *  누른 값은 그 학기에서만 쓴다 — 다른 학기로 이어지면 다 끝난 학기에서 표가 비어 보인다 */
const PAST = { term: 0, hide: null as boolean | null };
const pastSel = (): boolean | null => (PAST.term === S.termId ? PAST.hide : null);
const setPast = (hide: boolean): void => { PAST.term = S.termId; PAST.hide = hide; };
/** 지난 날짜의 회차를 만들거나 옮겼으면 지난 회차도 보인다 — 방금 저장한 줄이 안 보이면 안 들어간 줄 안다 */
const showSaved = (...days: string[]): void => { if (days.some((d) => d && d < kstDay())) setPast(false); };
const NO_LEFT = "남은 회차가 없습니다. [지난 회차 숨기기]를 끄면 지난 회차가 보입니다.";
const pastBox = (app: App, on: boolean): TemplateResult => html`<label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${live(on)} @change=${(e: Event) => { setPast((e.target as HTMLInputElement).checked); app.redraw(); }}>지난 회차 숨기기</label>`;
/** 강사별 내 수업 표 정렬 */
const TST: TableState = { sort: "", desc: false };
/** 요일별 시간표 요일 고르기(-1 = 전체) · 날짜별 수업 반 고르기(0 = 전체) · 강사별 고른 강사("" = 처음엔 본인 또는 첫 강사) */
const TV = { wd: -1, cls: 0 };
/** 그날까지 며칠(같은 날 0, 지난 날 음수) */
const days = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** 시작~끝 분("09:00"·"12:00" → 180). 모르면 0 */
const mins = (a: string, b: string): number => { const f = (x: string) => { const [h, m] = x.split(":").map(Number); return h * 60 + (m || 0); }; const v = f(b) - f(a); return Number.isFinite(v) && v > 0 ? v : 0; };

function cellView(c: Cell | undefined, nth = 0, empty = "-"): TemplateResult {
  if (!c || (!c.subject_id && !c.staff_id && !c.note)) return empty === "넣기" ? html`<span class="tt-add">+ 넣기</span>` : html`<span class="note">${empty}</span>`; // 고칠 수 있는 빈 칸은 옅은 테두리 칩 "+ 넣기"(timetable.css — 누르는 것으로 보이게, 총괄 12-21)
  const s = subjOf(c.subject_id);
  // 칸 하나 = 한 줄 글 하나(과목 n회차 (강사) - 메모) — 점수판 B·A(한 칸 한 정보 · 한 줄), 글은 한 덩이로 그린다
  const t = [s ? s.name : "", s && nth ? `${nth}회` : "", c.staff_id ? `(${staffName(c.staff_id)})` : "", c.note ? `- ${c.note}` : ""].filter(Boolean).join(" ");
  return html`<span class="ttc nw ${s ? "sj" : ""}" data-sj=${s ? sjKey(s.id) : nothing} title=${t}>${t}</span>`;
}
/** 칸을 누르면 하는 일(고치기 창)이 있는 칸: 칸 전체가 단추 하나(눌리는 것은 단추 — 손가락 커서만 있는 칸 없음) */
//   누르는 곳은 24px 이상(min-height --sp-5 — 칸 안 칩만큼 낮으면 uiux 누르는곳_24px미만)
//   단추 글자색은 늘 같게(지난 회차 줄의 흐린 글자는 단추 안 글에만 — 단추 모양이 줄마다 갈리지 않게)
const cellBtn = (label: string, on: () => void, body: TemplateResult | string, past = false) => html`<button type="button" class="ttb" aria-label=${label} @click=${on}
  style="background:none;border:0;padding:0;margin:0;width:100%;min-height:var(--sp-5);font:inherit;color:var(--ink);cursor:pointer;text-align:center"><span style=${past ? "color:var(--mute)" : ""}>${body}</span></button>`;

/** 칸 하나(반) 고치기 창: 과목·강사·메모. 저장 중에는 단추를 막는다(느린 인터넷에서 두 번 눌러 두 번 보내지 않게) */
function editCell(app: App, title: string, cur: Cell | undefined, classId: number, onSave: (c: Cell | null) => Promise<boolean>): void {
  const f: Cell = { class_id: classId, subject_id: cur?.subject_id ?? null, staff_id: cur?.staff_id ?? null, note: cur?.note ?? "" };
  const staff = (S.meta?.staff ?? []).filter((x) => x.active || x.id === f.staff_id);
  const st = { busy: false }, L = longCells("cell", { note: ["메모는", 200] });
  const run = async (c: Cell | null, close: () => void, redraw: () => void) => {
    if (st.busy || (c && L.stop())) return;
    st.busy = true; redraw();
    const ok = await onSave(c);
    st.busy = false;
    if (ok) close(); else redraw();
  };
  openDialog(title, (close, redraw) => html`<div class="db"><div class="form">
    <label class="fld"><span>과목</span><select @change=${(e: Event) => { f.subject_id = Number((e.target as HTMLSelectElement).value) || null; }}>
      <option value="">(비움)</option>${subjects().filter((s) => s.active || s.id === f.subject_id).map((s) => html`<option value=${String(s.id)} .selected=${live(s.id === f.subject_id)}>${s.name}</option>`)}</select></label>
    <label class="fld"><span>선생님</span><select @change=${(e: Event) => { f.staff_id = (e.target as HTMLSelectElement).value || null; }}>
      <option value="">(비움)</option>${staff.map((s) => html`<option value=${s.id} .selected=${live(s.id === f.staff_id)}>${s.name}${s.subjects.length ? ` (${s.subjects.join("·")})` : ""}</option>`)}</select></label>
    <label class="fld full"><span>메모</span><input aria-invalid=${L.bad("note")} .value=${f.note} @input=${(e: Event) => { f.note = (e.target as HTMLInputElement).value; L.input("note", f.note, redraw); }}>${L.why("note")}</label>
  </div></div><div class="df">
    <button class="btn bad" ?disabled=${st.busy} @click=${async () => { if (await clearOk(app, cur)) await run(null, close, redraw); }}>칸 비우기</button><div class="sp"></div>
    <button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${st.busy} @click=${() => run({ ...f }, close, redraw)}>${st.busy ? "저장 중…" : "저장"}</button></div>`, { leave: savingLeave(() => st.busy), lock: () => st.busy, onClose: L.clear });
}

/** 줄 삭제(시간대 · 회차): 창을 연 때 본 판을 보내, 그사이 다른 분이 시각이나 반 칸을 고쳤으면 서버가 지우지 않는다(409).
 *  그때는 창을 닫고 새로 받은 표를 보이며 까닭을 알린다 — 창은 옛 줄을 보이고 있어 남겨 두면 못 본 채 다시 누르게 됨 */
async function delRow(app: App, action: "slotDelete" | "sessionDelete", id: number, ver: number | undefined, run: (fn: (sent: () => void) => Promise<boolean>) => Promise<boolean | undefined>, close: () => void): Promise<void> {
  const stale = (e: unknown): boolean => {
    if (!isCode(e, "conflict")) return marksHeld(app, e, { session_id: id }); // 전에 둔 미응시 · 빼기 표시가 막음
    close(); toast(errMsg(e), "bad"); // 곧바로(표를 새로 받기 전에) 알린다 — 늦으면 맨 위 실패 띠(net.ts 0.3초)가 같은 글을 또 알림
    return true;
  };
  if (await run((sent) => call(app, action, { id, ver }, "삭제했습니다.", sent, stale))) close();
}

/** 이미 뒤바뀐 채 저장된 줄의 표시(시간 칸 아래) */
const BAD_T = html`<div class="note bad nw" data-bad-time>끝 시각이 이름</div>`;
function editSlot(app: App, s: Slot | null): void {
  const f = { weekday: s?.weekday ?? 6, start_t: s?.start_t ?? "", end_t: s?.end_t ?? "" };
  let tried = false; // 시각을 비운 채 [저장]을 눌렀음
  const bad = () => badTimes(f.start_t, f.end_t), none = () => !f.start_t || !f.end_t;
  const sv = busyFlag(), base = rowBase(s, f, (id) => S.term?.slots.find((x) => x.id === id)), keys = lostKeys(KEYS);
  const told = (redraw: () => void, b: unknown) => (e: unknown) => { if (!s) lostOr(keys, b, e); const h = base.hit(e); if (h) redraw(); return h; };
  openDialog(s ? "시간대 고치기" : "시간대 추가", (close, redraw) => html`<div class="db">${base.box((x) => `${WD[x.weekday]}요일 ${x.start_t}~${x.end_t}`)}<div class="form">
    <label class="fld"><span>요일</span><select @change=${(e: Event) => { f.weekday = Number((e.target as HTMLSelectElement).value); }}>
      ${ORDER.map((d) => html`<option value=${String(d)} .selected=${live(d === f.weekday)}>${WD[d]}요일</option>`)}</select></label><div></div>
    <label class="fld"><span>시작</span><input type="time" .value=${f.start_t} @input=${(e: Event) => { f.start_t = (e.target as HTMLInputElement).value; redraw(); }}></label>
    <label class="fld"><span>끝</span><input type="time" .value=${f.end_t} aria-invalid=${bad() ? "true" : "false"} aria-describedby=${bad() ? "tt-bad" : nothing} @input=${(e: Event) => { f.end_t = (e.target as HTMLInputElement).value; redraw(); }}>
      ${bad() ? html`<span class="note bad" id="tt-bad" role="alert">끝 시각은 시작 시각보다 늦어야 합니다.</span>` : nothing}</label>
    ${tried && none() ? html`<p class="note bad full" role="alert" style="margin:0">시작 시각과 끝 시각을 모두 넣으세요.</p>` : nothing}
  </div></div><div class="df">
    ${s ? html`<button class="btn bad" ?disabled=${sv.busy} @click=${async () => { if (await ask("시간대 삭제", `${WD[s.weekday]} ${s.start_t}~${s.end_t} ${delWhat(app, (base.row() ?? s).cells)}`, "삭제")) await delRow(app, "slotDelete", s.id, base.row()?.ver, (fn) => sv.run(redraw, fn), close); }}>삭제</button>` : nothing}
    <div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${sv.busy || bad()} @click=${async () => {
      if (none()) { tried = true; redraw(); return; }
      const r = base.row() ?? s, at = (x: { weekday: number; start_t: string; end_t: string }) => `${WD[x.weekday]}요일 ${x.start_t}~${x.end_t}`;
      if (r && !await moveOk(app, at(r), at(f), r.cells)) return;
      const b = { id: s?.id, ver: base.row()?.ver, ...f, ...(s ? {} : { cells: [] }) }; // 고칠 때 반 칸은 안 보냄(서버가 그대로 둠 — 칸은 따로 저장)
      if (await sv.run(redraw, (sent) => call(app, "slotSave", s ? { ...b, ...base.was() } : { ...b, ...keys.of(b) }, (t) => `저장했습니다.${wdNote(t.slots, f.weekday)}`, sent, told(redraw, b)))) { keys.done(b); close(); }
      else { base.settle(b.ver); redraw(); }
    }}>저장</button></div>`, { leave: savingLeave(() => sv.busy), lock: () => sv.busy });
}
/** 한 요일만 보는 채 다른 요일로 저장했을 때(그 요일 줄이 남아 있어 거름이 그대로일 때만) */
const wdNote = (slots: Slot[], wd: number): string => unseen(TV.wd >= 0 && wd !== TV.wd && slots.some((x) => x.weekday === TV.wd) ? [`${WD[TV.wd]}요일`] : [], "위 표");

/** 새 시간대·새 회차의 다시 보내기 열쇠(항목 128): 응답을 못 받아 다시 눌러도 같은 내용이면 서버가 또 만들지 않는다 */
const KEYS = sendKeys();

/** 여러 주 수업 한꺼번에 만들기 알림 — 사실대로. 같은 날·같은 시각 회차가 이미 있으면 서버는 새로 만들지 않고 빠진 반 칸만 채운다(다시 눌러도 두 벌이 되지 않게, 항목 128) */
/** 넣은 '몇 주'와 만든 주가 다르면 두 수를 같이: '5주 가운데 4주 만듦(3주차 ~ 6주차) · 1주는 모두 휴강이라 건너뜀'(총괄 사진 판정 12-25) */
const partOf = (weeks: number, live: number, label: string): string => `${weeks}주 가운데 ${live}주 만듦(${label}) · ${weeks - live}주는 모두 휴강이라 건너뜀`;
const weekMsg = (label: string, made: number, existed: number, filled: number, skip: string[] = [], part = ""): string => {
  const off = skip.length ? ` 휴강이라 건너뛴 날: ${skip.map(mdw).join(" · ")}` : "";
  if (!made && !existed) return `모두 휴강 날이라 만든 회차가 없습니다.${off}`;
  return (part ? `${part}. ` : "") + (!existed ? part ? `새로 만든 회차 ${made}개.` : `${label} 회차를 만들었습니다.`
    : `${label}: 새로 만든 회차 ${made}개 · 이미 있던 회차 ${existed}개 · 이미 있던 회차에 채운 반 칸 ${filled}개.`) + off;
};
/** '3주차 ~ 14주차'(한 주면 그 이름만) */
const span = (xs: string[]): string => xs.length > 1 ? `${xs[0]} ~ ${xs.at(-1)}` : xs[0] ?? "";

function batchCreate(app: App): void {
  const days = [...new Set(S.term!.slots.map((s) => s.weekday))].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  if (!days.length) { toast("먼저 시간표 › 요일별 시간표에 시간대를 하나 이상 넣으세요.", "bad"); return; }
  const labels = S.term!.sessions.map((s) => Number(s.week_label.replace(/\D/g, ""))).filter((n) => n > 0);
  const f = { week_label: `${(labels.length ? Math.max(...labels) : 0) + 1}주차`, dates: {} as Record<string, string>, weeks: 1 };
  const off = new Map<string, string[]>();
  for (const s of S.term!.sessions) if (s.kind === "holiday") off.set(s.on_date, [...(off.get(s.on_date) ?? []), s.week_label]);
  const end = S.meta?.terms.find((t) => t.id === S.termId)?.ends_on ?? "";
  const weeksOk = () => Number.isInteger(f.weeks) && f.weeks >= 1 && f.weeks <= WEEKS_MAX;
  /** 만들어질 주 미리 보기 한 줄(서버와 같은 셈 — shared/core/week_label) */
  const plan = (): TemplateResult | typeof nothing => {
    if (!weeksOk() || days.some((d) => !f.dates[String(d)])) return nothing;
    if (f.weeks > 1 && labelAfter(f.week_label, 1) == null) return html`<p class="note bad" data-testid="batch-plan">여러 주를 만들려면 주차 이름에 숫자를 넣어 주세요(예: 3주차).</p>`;
    const ps = weekPlans(f.week_label, f.dates, f.weeks, off), live = ps.filter((p) => Object.keys(p.dates).length);
    const on = live.flatMap((p) => Object.values(p.dates)).sort(), skip = ps.flatMap((p) => p.skip).sort(), late = end ? live.filter((p) => Object.values(p.dates).some((d) => d > end)).length : 0;
    return html`<p class="note" data-testid="batch-plan">${live.length ? html`${live.length < f.weeks ? partOf(f.weeks, live.length, span(live.map((p) => p.label))) : html`<b>${live.length}주</b> 만듦: ${span(live.map((p) => p.label))}`} · ${mdw(on[0])}${on.length > 1 ? ` ~ ${mdw(on.at(-1)!)}` : ""}` : "모두 휴강 날이라 만들 주가 없습니다"}${skip.length ? ` · 휴강이라 건너뜀: ${skip.map(mdw).join(" · ")}` : ""}${late ? ` · 학기 끝(${mdw(end)})을 넘는 주 ${late}개가 들어 있습니다` : ""}</p>`;
  };
  const sv = busyFlag(), L = longCells("batch", { label: ["주차 이름은", 30] });
  openDialog("여러 주 수업 한꺼번에 만들기", (close, redraw) => html`<div class="db">
    <p class="note" style="margin-top:0">시간표 › 요일별 시간표를 고른 날짜에 그대로 복사해 날짜별 수업에 회차를 만듭니다. 같은 이름의 주차가 진도에 없으면 같이 만듭니다(주간 기록에 바로 나옴). 화면에서 고른 요일 · 반과 상관없이 모든 요일 · 모든 반의 수업을 만듭니다(숨긴 반은 빼고).</p>
    <div class="form"><label class="fld full"><span>주차 이름</span><input aria-invalid=${L.bad("label")} .value=${f.week_label} @input=${(e: Event) => { f.week_label = (e.target as HTMLInputElement).value; L.input("label", f.week_label, redraw); redraw(); }}>${L.why("label")}</label>
    ${days.map((d) => html`<label class="fld"><span>${WD[d]}요일 날짜</span><input type="date" @input=${(e: Event) => { f.dates[String(d)] = (e.target as HTMLInputElement).value; redraw(); }}></label>`)}
    <label class="fld"><span>몇 주</span><input type="number" min="1" max=${WEEKS_MAX} step="1" value="1" @input=${(e: Event) => { if (badNum(e)) return; f.weeks = Number((e.target as HTMLInputElement).value); redraw(); }}></label>
  </div>${plan()}<p class="note">날짜는 첫 주 것만 고릅니다. 2 이상이면 다음 주부터 7일씩 뒤로, 주차 숫자도 하나씩 올려 만듭니다. 시간표에 휴강으로 적은 날은 건너뜁니다(그 주 수업이 모두 휴강이면 주차 숫자를 쓰지 않음).</p></div><div class="df"><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${sv.busy} @click=${async () => {
      if (days.some((d) => !f.dates[String(d)])) { toast("모든 요일의 날짜를 고르세요.", "bad"); return; }
      if (!weeksOk()) { toast(`몇 주는 1~${WEEKS_MAX} 사이 정수로 넣어 주세요.`, "bad"); return; }
      if (L.stop()) return;
      const here = onlyHere(), term = String(S.termId);
      if (await sv.run(redraw, (sent) => call(app, "sessionsFromSlots", f, (r) => weekMsg(span((r.labels as string[] | undefined) ?? [f.week_label]), Number(r.created ?? 0), Number(r.existed ?? 0), Number(r.filled ?? 0), (r.skipped as string[] | undefined) ?? [],
        r.labels && (r.labels as string[]).length < f.weeks ? partOf(f.weeks, (r.labels as string[]).length, span(r.labels as string[])) : "") + followText(r.records as Follow | undefined), sent))) { showSaved(...Object.values(f.dates)); close(); here(() => go(app.ws, "class", term, "detail")); }
    }}>복사해 만들기</button></div>`, { leave: savingLeave(() => sv.busy), lock: () => sv.busy, onClose: L.clear });
}

/** 반 · 과목이 없으면 시간대 · 회차를 넣어도 칸(반 × 과목)이 없다 — [+ 시간대 추가] · [+ 회차 추가]를 흐리게 하고 본문은 설정으로 가는 길(총괄 12-23) */
const noBase = (): boolean => !classes().length || !subjects().some((x) => x.active);
const BASE_WHY = "반 · 과목을 먼저 넣으세요";
/** [여러 주 수업 한꺼번에 만들기] — 요일별 시간표가 비어 있으면 누르면 늘 실패하므로 잠근다. 까닭과 갈 곳은 batchWhy(본문 맨 위) */
function batchBtn(app: App): TemplateResult {
  return html`<button class="btn" ?disabled=${!S.term!.slots.length} @click=${() => batchCreate(app)}>여러 주 수업 한꺼번에 만들기</button>`;
}
/** 잠긴 까닭 한 줄: 머리 단추 줄(390 에서 옆으로 밀림) 밖, 본문 맨 위(빈 상자 바로 위)에 둔다 — 390 머리가 이미 200px 를 넘어(요일별 시간표 235 · 날짜별 수업 298) 끝까지 읽히게. 접지 않는다.
 *  요일별 시간표 화면에서는 머리의 [+ 시간대 추가], 날짜별 수업에서는 요일별 시간표 링크 */
function batchWhy(app: App, here: "summary" | "detail"): TemplateResult | typeof nothing {
  if (S.term!.slots.length || !can(app, "class", "editor") || noneHere(app, "class") || noBase()) return nothing; // 반 · 과목이 없으면 본문이 설정으로 가는 길을 보임
  return html`<p class="note" data-testid="batch-why" style="margin:0 0 8px">[여러 주 수업 한꺼번에 만들기]가 잠겨 있습니다: ${here === "summary" ? "요일별 시간표에 시간대를 먼저 넣으세요 → [+ 시간대 추가]" : html`<a href=${href(app.ws, "class", String(S.termId), "summary")}>요일별 시간표</a>에 시간대를 먼저 넣으세요`}</p>`;
}

export function summaryMain(app: App): TemplateResult {
  const ed = can(app, "class", "editor") && !noneHere(app, "class");
  const cls = classes();
  const wds = ORDER.filter((w) => S.term!.slots.some((x) => x.weekday === w));
  if (TV.wd >= 0 && !wds.includes(TV.wd)) TV.wd = -1;
  const slots = S.term!.slots.filter((x) => TV.wd < 0 || x.weekday === TV.wd);
  const wdSel = wds.length > 1 ? cf(html`<select class="sel" aria-label="요일" @change=${(e: Event) => { TV.wd = Number((e.target as HTMLSelectElement).value); app.redraw(); }}>
    <option value="-1" .selected=${live(TV.wd < 0)}>모든 요일</option>${wds.map((w) => html`<option value=${String(w)} .selected=${live(TV.wd === w)}>${WD[w]}요일</option>`)}</select>`) : undefined;
  const cond = classCond(app, { summary: TV.wd < 0 ? "모든 요일" : `${WD[TV.wd]}요일`, lead: viewTabs(app, "timetable", "summary"), body: wdSel });
  return html`${head({ cond, title: "시간표", save: saveView(app, "timetable"),
    primary: ed ? html`<button class="btn pri" ?disabled=${noBase()} title=${noBase() ? BASE_WHY : ""} @click=${() => editSlot(app, null)}>+ 시간대 추가</button>` : undefined,
    actions: html`${logBtn(app)}${ed ? batchBtn(app) : nothing}` })}
  <div class="content">${noneWhy(app, "class", "시간표를")}${batchWhy(app, "summary")}${slots.length ? html`<div class="gridwrap tbox"><table class="g tt" style="width:100%">
    <thead><tr><th class="fx" style="left:0;min-width:110px">요일·시간</th>${cls.map((c) => html`<th style="min-width:130px">${c.name}</th>`)}${ed ? html`<th>시간 고치기</th>` : nothing}</tr></thead>
    <tbody>${slots.map((s) => { const when = `${WD[s.weekday]}요일 ${s.start_t}~${s.end_t}${mins(s.start_t, s.end_t) ? ` (${mins(s.start_t, s.end_t)}분)` : ""}`;
      const whenV = html`<span class=${`nw wd${s.weekday}`}>${when}</span>${badTimes(s.start_t, s.end_t) ? BAD_T : nothing}`;
      return html`<tr>
      <td class="fx c" style="left:0">${whenV}</td>
      ${cls.map((c) => { const cur = s.cells.find((x) => x.class_id === c.id); return html`<td class="c">${ed ? cellBtn(`${WD[s.weekday]} ${s.start_t} ${c.name} 칸 고치기`,
        () => editCell(app, `${WD[s.weekday]} ${s.start_t} · ${c.name}`, cur, c.id, (n) => saveCell(app, "slot", s, c.id, `${WD[s.weekday]} ${s.start_t} ${c.name}`, n)), cellView(cur, 0, "넣기")) : cellView(cur)}</td>`; })}
      ${ed ? html`<td class="act"><button class="btn sm" aria-label=${`${when} 시간 고치기`} @click=${() => editSlot(app, s)}>시간 고치기</button></td>` : nothing}
    </tr>`; })}</tbody></table></div>` : html`<div class="card"><div class="empty">${noBase() ? html`반 · 과목이 없습니다.${setupGo(app, "반 · 과목")}` : html`시간대가 없습니다. ${ed ? "‘+ 시간대 추가’로 요일·시간을 넣으세요." : ""}`}</div></div>`}
    ${ed ? html`<div class="note" style="margin-top:8px">칸을 누르면 과목·선생님을 고칩니다.</div>` : nothing}${summaryMore(app)}${courseTextCard(app, "tt_rules", "운영 원칙", "위클리테스트 · 결원 · 모의고사 점수 입력 담당 등 — 학기가 바뀌어도 그대로 남습니다", "timetable")}</div>`;
}

/** '3/7(토) 10:00~12:00' — 다른 분 칸이 든 회차의 날짜 · 시간이 바뀌는지 볼 때와 그 물음에 적는 글 */
const whenOf = (x: { on_date: string; start_t: string; end_t: string }): string => `${dlabel(x.on_date)} ${x.start_t}~${x.end_t}`;
function editSession(app: App, s: Session | null, kind: "class" | "holiday"): void {
  const f = { on_date: s?.on_date ?? "", start_t: s?.start_t ?? "", end_t: s?.end_t ?? "", week_label: s?.week_label ?? "", note: s?.note ?? "", important: s?.important ?? kind === "holiday", kind: s?.kind ?? kind, mock: s?.mock ?? false };
  const bad = () => f.kind === "class" && badTimes(f.start_t, f.end_t);
  const L = longCells("session", { label: ["주차 이름은", 30], note: ["메모는", 300] });
  const sv = busyFlag(), base = rowBase(s, f, (id) => S.term?.sessions.find((x) => x.id === id)), keys = lostKeys(KEYS);
  const nowOf = (x: Session) => `${dlabel(x.on_date)}${x.start_t ? ` ${x.start_t}~${x.end_t}` : ""}${x.week_label ? ` · ${x.week_label}` : ""}${x.note ? ` · ${x.note}` : ""}`;
  openDialog(s ? "회차 고치기" : kind === "holiday" ? "휴강 추가" : "회차 추가", (close, redraw) => html`<div class="db">${base.box(nowOf)}${unlinkedNote(s)}<div class="form">
    <label class="fld"><span>날짜</span><input type="date" .value=${f.on_date} @input=${(e: Event) => { f.on_date = (e.target as HTMLInputElement).value; }}></label>
    <label class="fld"><span>주차</span><input placeholder="예: 3주차" aria-invalid=${L.bad("label")} .value=${f.week_label} @input=${(e: Event) => { f.week_label = (e.target as HTMLInputElement).value; L.input("label", f.week_label, redraw); }}>${L.why("label")}</label>
    ${f.kind === "class" ? html`
      <label class="fld"><span>시작</span><input type="time" .value=${f.start_t} @input=${(e: Event) => { f.start_t = (e.target as HTMLInputElement).value; redraw(); }}></label>
      <label class="fld"><span>끝</span><input type="time" .value=${f.end_t} aria-invalid=${bad() ? "true" : "false"} aria-describedby=${bad() ? "tt-bad" : nothing} @input=${(e: Event) => { f.end_t = (e.target as HTMLInputElement).value; redraw(); }}>
        ${bad() ? html`<span class="note bad" id="tt-bad" role="alert">끝 시각은 시작 시각보다 늦어야 합니다.</span>` : nothing}</label>` : nothing}
    <label class="fld full"><span>${f.kind === "holiday" ? "휴강 사유" : "메모"}</span><input aria-invalid=${L.bad("note")} .value=${f.note} @input=${(e: Event) => { f.note = (e.target as HTMLInputElement).value; L.input("note", f.note, redraw); }}>${L.why("note")}</label>
    <label class="full" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${f.important} @change=${(e: Event) => { f.important = (e.target as HTMLInputElement).checked; }}>달력에 ‘중요’ 딱지 붙이기</label>
    ${f.kind === "class" ? html`<label class="full" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${f.mock} @change=${(e: Event) => { f.mock = (e.target as HTMLInputElement).checked; }}>${EV} 보는 날</label>` : nothing}
  </div></div><div class="df">
    ${s ? html`<button class="btn bad" ?disabled=${sv.busy} @click=${async () => { if (await ask("회차 삭제", `${dlabel(s.on_date)} ${s.start_t} ${delWhat(app, (base.row() ?? s).cells)}${s.mock ? ` ${EV} 회차라 이 회차의 회차별 만점도 함께 삭제됩니다.` : ""} 성적(복습 테스트 포함)이 들어간 회차는 삭제되지 않습니다. 삭제한 줄은 [바뀐 내역]에 남습니다.`, "삭제")) await delRow(app, "sessionDelete", s.id, base.row()?.ver, (fn) => sv.run(redraw, fn), close); }}>삭제</button>` : nothing}
    <div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${sv.busy || bad()} @click=${async () => { if (L.stop()) return; const r = base.row() ?? s; if (r && !await moveOk(app, whenOf(r), whenOf(f), r.cells, TV.cls)) return; const v = base.row()?.ver; if (await saveSession(app, s, { ...f, ...base.was() }, keys, (fn) => sv.run(redraw, fn), base.row(), (e) => { const h = base.hit(e); if (h) redraw(); return h; })) close(); else { base.settle(v); redraw(); } }}>저장</button></div>`, { leave: savingLeave(() => sv.busy), lock: () => sv.busy, onClose: L.clear });
}

/** 회차 저장. 주차 이름을 바꿨고 같은 주차의 다른 회차가 있으면 같이 바꿀지 묻는다(평가는 주차 이름으로 한 주를 묶음 — 한 줄만 바뀌면 같은 주가 둘로 갈라짐). */
async function saveSession(app: App, s: Session | null, f: Record<string, unknown> & { week_label: string }, keys: LostKeys, send: (fn: (sent: () => void) => Promise<boolean>) => Promise<boolean | undefined> = (fn) => fn(() => {}), row: Session | null = s, told?: (e: unknown) => boolean): Promise<boolean> {
  const old = s?.week_label ?? "";
  const now = f.week_label.trim();
  const same = s && old.trim() && now !== old.trim() ? S.term!.sessions.filter((x) => x.id !== s.id && x.week_label === old) : [];
  let rename = false;
  if (same.length) {
    const pick = await renameAsk(old, now, same.length);
    if (pick === null) return false;
    rename = pick;
  }
  const b = { id: s?.id, ver: row?.ver, ...f, ...(s ? {} : { cells: [] }), rename_week: rename }; // 고칠 때 반 칸은 안 보냄(서버가 그대로 둠) · row = 바탕 줄(409 뒤에는 새로 받은 줄 — rowBase)
  // 새 회차를 넣고 답을 못 받았으면 그 열쇠를 기억했다가, 값을 고쳐 다시 넣을 때 같이 보낸다(서버가 앞서 들어간 회차를 고침)
  const ok = !!await send((sent) => call(app, "sessionSave", s ? b : { ...b, ...keys.of(b) }, // 바쁨은 보내는 동안만(주차 이름 물음은 빼고)
    (r) => `${rename ? `저장했습니다. 같은 주차 회차 ${same.length}개도 ${josa(`'${now || "(빈 이름)"}'`, "으로")} 바꿨습니다.` : "저장했습니다."}${followText(r.records as Follow | undefined)}`, sent, (e) => { if (!s) lostOr(keys, b, e); return !!told?.(e); }));
  if (ok) { keys.done(b); showSaved(String(f.on_date ?? "")); app.redraw(); }
  return ok;
}

/** 같이 바꾸기 → true, 이 회차만 → false, 취소 → null */
function renameAsk(old: string, now: string, n: number): Promise<boolean | null> {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v: boolean | null, close: () => void) => { if (!done) { done = true; close(); resolve(v); } };
    openChoice("주차 이름 바꾸기", (close) => html`<div class="db">주차 이름을 '${old}' → ${josa(`'${now || "(빈 이름)"}'`, "으로")} 바꿉니다.<br>
      같은 '${old}' 주차의 다른 회차 <b>${n}개</b>도 같이 바꿀까요? 평가는 주차 이름으로 한 주를 묶으므로, 이 회차만 바꾸면 다른 주로 계산됩니다.</div>
      <div class="df"><button class="btn" @click=${() => fin(null, close)}>취소</button><div class="sp"></div>
      <button class="btn" @click=${() => fin(false, close)}>이 회차만</button>
      <button class="btn pri" @click=${() => fin(true, close)}>${n}개도 같이 바꾸기</button></div>`, { leave: null });
  });
}

export function detailMain(app: App): TemplateResult {
  const ed = can(app, "class", "editor") && !noneHere(app, "class");
  const score = can(app, "scores_weekly", "viewer"); // 시간표를 못 고치는 선생님은 칸을 누르면 성적 입력으로
  const all = classes(), pick = todoPick();
  if (pick.fresh) { TV.cls = 0; setPast(false); }
  if (TV.cls && !all.some((c) => c.id === TV.cls)) TV.cls = 0;
  const cls = TV.cls ? all.filter((c) => c.id === TV.cls) : all;
  const today = kstDay(), hide = pick.todo ? pastSel() === true : pastHidden(pastSel(), S.term!.sessions.map((s) => s.on_date), today); // 정할 것만 볼 때는 지난 것도 보인다
  const rows = S.term!.sessions.filter((s) => (!hide || s.on_date >= today) && (!pick.todo || missing(s)));
  // 모의고사 · 해설 칸(총괄 항목 175): 학기에 이은 모의고사 회차 날짜로 셈(tt_more.ts)
  const mk = mockMarks(S.term!.sessions, mockDays(app));
  // 반마다 과목이 몇 번째 수업인지(옛 사이트의 '대수 3차' 표시)
  const nth = new Map<string, number>();
  const cnt: Record<string, number> = {};
  for (const s of S.term!.sessions) for (const c of s.cells) if (s.kind === "class" && c.subject_id) {
    const k = `${c.class_id}:${c.subject_id}`;
    nth.set(`${s.id}:${c.class_id}`, (cnt[k] = (cnt[k] ?? 0) + 1));
  }
  const clsSel = cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="반" @change=${(e: Event) => { TV.cls = Number((e.target as HTMLSelectElement).value); app.redraw(); }}>
    <option value="0" .selected=${live(!TV.cls)}>모든 반</option>${all.map((c) => html`<option value=${String(c.id)} .selected=${live(TV.cls === c.id)}>${c.name}</option>`)}</select>`);
  const past = cf(pastBox(app, hide));
  // 구분 칸은 '중요' 회차가 있는 학기에만(휴강은 그 줄에 적혀 있음). 칸이 없는 학기에는 그 폭을 바로 왼쪽 칸이 가져 다른 칸의 자리가 학기마다 흔들리지 않는다
  const star = S.term!.sessions.some((s) => s.important), RV = 120, KIND_W = 64;
  const cond = classCond(app, { summary: [TV.cls ? className(TV.cls) : "모든 반", hide ? "지난 회차 숨김" : ""].filter(Boolean).join(" · "), lead: viewTabs(app, "timetable", "detail"), body: condRow(html`${clsSel}${past}`) }); // 왼쪽에 붙임(총괄 12-20)
  return html`${head({ cond, title: "시간표", save: saveView(app, "timetable"),
    primary: ed ? html`<button class="btn pri" ?disabled=${noBase()} title=${noBase() ? BASE_WHY : ""} @click=${() => editSession(app, null, "class")}>+ 회차 추가</button>` : undefined,
    actions: html`${logBtn(app)}${ed ? html`${batchBtn(app)}<button class="btn" @click=${() => editSession(app, null, "holiday")}>+ 휴강 추가</button>` : nothing}` })}
  <div class="content">${noneWhy(app, "class", "시간표를")}${batchWhy(app, "detail")}${pick.todo ? todoLine(app, rows.length) : nothing}${TV.cls ? orderLine(TV.cls) : nothing}${rows.length ? html`<div class="gridwrap tbox"><table class="g tt" style="width:100%">
    <thead><tr><th class="fx" style="left:0;min-width:70px">주차</th><th style="min-width:110px">날짜</th><th>시간</th>${cls.map((c) => html`<th style="min-width:130px">${c.name}</th>`)}<th>${EV}</th><th style=${`width:${star ? RV : RV + KIND_W}px`}>해설 수업 날</th>${star ? html`<th style=${`width:${KIND_W}px`}>구분</th>` : nothing}${ed ? html`<th>날짜·시간 고치기</th>` : nothing}</tr></thead>
    <tbody>${rows.map((s) => {
      const day = html`<span class="nw">${dlabel(s.on_date)}</span>`;
      const mis = missing(s);
      return html`<tr class=${`${s.kind === "holiday" ? "hol" : s.on_date < today ? "past" : ""}${s.id === pick.id ? " here" : ""}`} data-ses=${s.id}>
        <td class="fx c" style="left:0">${weekCell(s, mis)}</td>
        <td class="c">${day}</td>
        <td class="c">${s.kind === "holiday" ? "-" : html`<span class="nw">${s.start_t}~${s.end_t}</span>${badTimes(s.start_t, s.end_t) ? BAD_T : nothing}`}</td>
        ${s.kind === "holiday" ? html`<td colspan=${cls.length} class="holnote c">${s.note ? (s.note.includes("휴강") ? s.note : `휴강 · ${s.note}`) : "휴강"}</td>`
          : cls.map((c) => { const cur = s.cells.find((x) => x.class_id === c.id); const v0 = cellView(cur, nth.get(`${s.id}:${c.id}`), ed ? "넣기" : "-"), v = mis?.cls.has(c.id) ? html`${noSubject}${cur?.staff_id || cur?.note ? html` ${v0}` : nothing}` : v0;
            return html`<td class="c">${ed ? cellBtn(`${dlabel(s.on_date)} ${s.start_t} ${c.name} 칸 고치기`,
              () => editCell(app, `${dlabel(s.on_date)} ${s.start_t} · ${c.name}`, cur, c.id, (n) => saveCell(app, "session", s, c.id, `${dlabel(s.on_date)} ${s.start_t} ${c.name}`, n)), v, s.on_date < today)
              : cur && score ? html`<a class="lnk" href=${href(app.ws, "class", String(S.termId), "week", "now", String(c.id), String(cur.subject_id ?? 0), `s${s.id}`)}>${v}</a>` : v}</td>`; })}
        <td class="c nw">${mockCell(mk, s)}</td><td class="c nw">${reviewCell(app, mk, s.id)}</td>
        ${star ? html`<td class="c">${s.important ? "중요" : ""}</td>` : nothing}
        ${ed ? html`<td class="act"><button class="btn sm" aria-label=${`${dlabel(s.on_date)} 날짜·시간 고치기`} @click=${() => editSession(app, s, s.kind)}>날짜·시간 고치기</button></td>` : nothing}
      </tr>`;
    })}</tbody></table></div>${looseLine(app, mk)}` : pick.todo ? nothing : html`<div class="card"><div class="empty">${noBase() ? html`반 · 과목이 없습니다.${setupGo(app, "반 · 과목")}` : hide && S.term!.sessions.length ? NO_LEFT : html`회차가 없습니다. ${ed ? "‘여러 주 수업 한꺼번에 만들기’로 요일별 시간표를 날짜에 복사하거나 ‘+ 회차 추가’를 쓰세요." : ""}`}</div></div>`}
    ${ed ? html`<div class="note" style="margin-top:8px">반 칸을 누르면 과목·선생님을 고칩니다.</div>` : score ? html`<div class="note" style="margin-top:8px">반 칸을 누르면 그 회차 · 그 반의 주간 기록으로 갑니다.</div>` : nothing}</div>`;
}

/** 반 하나를 골랐을 때 표 위 한 줄: 요일별 시간표에서 읽은 그 반의 요일마다 과목 차례(짜임 글 7절 4-5) */
function orderLine(classId: number): TemplateResult | typeof nothing {
  const parts = ORDER.map((w) => {
    const names = S.term!.slots.filter((x) => x.weekday === w).map((x) => subjName(x.cells.find((c) => c.class_id === classId)?.subject_id ?? null)).filter(Boolean);
    return names.length ? html`<span data-wd=${w}><b class=${`wd${w}`}>${WD[w]}요일</b> ${names.join(" → ")}</span>` : null;
  }).filter((x) => x !== null);
  return parts.length ? html`<div class="card" data-testid="class-order" style="margin-bottom:var(--sp-3);padding:var(--sp-3) var(--sp-4);display:flex;gap:var(--sp-5);flex-wrap:wrap">${parts}</div>` : nothing;
}

/** 시간표 › 강사별(짜임 승인 12-20): 강사 하나의 회차마다 수업(날짜 · 주차 · 시간 · 반 · 과목 · 분)과 반 × 회차 한눈표. 보기만.
 *  주소 class/<학기>/byteacher/<강사 id>. 강사 고르기는 이 학기 날짜별 수업에 나오는 강사만, 처음엔 본인(강사 명부의 메일이 로그인 메일과 같을 때) 또는 첫 강사 */
/** 분 → '15시간' · '1시간 30분' · '45분' */
const hourText = (m: number): string => [m >= 60 ? `${Math.floor(m / 60)}시간` : "", m % 60 || !m ? `${m % 60}분` : ""].filter(Boolean).join(" ");
export function teacherMain(app: App, want?: string): TemplateResult {
  const cls = classes();
  const ss = S.term!.sessions.filter((s) => s.kind === "class");
  const ids = [...new Set(ss.flatMap((s) => s.cells.map((c) => c.staff_id)).filter((x): x is string => !!x))]
    .sort((a, b) => staffName(a).localeCompare(staffName(b), "ko"));
  const mine = S.meta?.staff.find((x) => x.email && x.email === app.me.user.email)?.id;
  const sid = want && ids.includes(want) ? want : mine && ids.includes(mine) ? mine : ids[0] ?? "";
  const sel0 = html`<select class="sel fit" style=${SEL_FIT} aria-label="선생님" @change=${(e: Event) => { location.hash = href(app.ws, "class", String(S.termId), "byteacher", (e.target as HTMLSelectElement).value); }}>
    ${ids.map((i) => html`<option value=${i} .selected=${live(i === sid)}>${staffName(i)}${i === mine ? " (나)" : ""}</option>`)}</select>`;
  const today = kstDay(), hide = pastHidden(pastSel(), ss.filter((s) => s.cells.some((x) => x.staff_id === sid)).map((s) => s.on_date), today);
  const cond = classCond(app, { summary: sid ? `${staffName(sid)}${hide ? " · 지난 회차 숨김" : ""}` : "선생님 없음", lead: viewTabs(app, "timetable", "byteacher"), body: sid ? condRow(html`${cf(sel0)}${cf(pastBox(app, hide))}`) : undefined });
  const hd = head({ cond, title: "시간표" });
  if (!sid) return html`${hd}<div class="content"><div class="card"><div class="empty">날짜별 수업에 선생님이 정해진 칸이 없습니다.${can(app, "class", "editor") ? html` ${termGo(app, "detail", "날짜별 수업")}의 반 칸에서 선생님을 정합니다.` : ""}</div></div></div>`;
  // 내 수업 줄: 회차 × 반(같은 회차에 두 반을 맡으면 두 줄)
  const mineRows = ss.flatMap((s, i) => cls.flatMap((c) => { const x = s.cells.find((y) => y.class_id === c.id && y.staff_id === sid); return x ? [{ s, no: i + 1, c, x }] : []; }));
  // 맡은 시간: 회차마다 한 번(같은 시간에 두 반을 맡아도 그 시간은 한 번)
  const total = [...new Map(mineRows.map((r) => [r.s.id, r.s])).values()].reduce((a, s) => a + mins(s.start_t, s.end_t), 0);
  const left = new Set(mineRows.filter((r) => r.s.on_date >= today).map((r) => r.s.id)).size;
  const phone = typeof matchMedia === "function" && matchMedia("(max-width:767px)").matches;
  type R = (typeof mineRows)[number];
  const shown = hide ? mineRows.filter((r) => r.s.on_date >= today) : mineRows;
  const tCols: Col<R>[] = [
    { key: "date", label: "날짜", fit: true, value: (r) => r.s.on_date, cell: (r) => html`<span class="nw">${dlabel(r.s.on_date)}</span>` },
    { key: "no", label: "회차", num: true, value: (r) => r.no },
    { key: "left", label: "남은 날", fit: true, value: (r) => days(today, r.s.on_date), cell: (r) => { const n = days(today, r.s.on_date); return n < 0 ? "지남" : n ? `${n}일 뒤` : "오늘"; } },
    { key: "week", label: "주차", fit: true, value: (r) => r.s.week_label || "-" },
    { key: "time", label: "시간", fit: true, value: (r) => `${r.s.start_t}~${r.s.end_t}` },
    { key: "class", label: "반", value: (r) => r.c.name },
    { key: "subj", label: "과목", value: (r) => subjName(r.x.subject_id) || "-" },
    { key: "min", label: "분", num: true, value: (r) => mins(r.s.start_t, r.s.end_t) || null },
  ];
  return html`${hd}<div class="content">
    <div class="kpis">
      <div class="kpi"><div class="k">맡은 수업</div><div class="v">${new Set(mineRows.map((r) => r.s.id)).size}번</div><div class="s">반마다 세면 ${mineRows.length}번</div></div>
      <div class="kpi"><div class="k">맡은 시간</div><div class="v">${hourText(total)}</div><div class="s">수업 시간 합계</div></div>
      <div class="kpi"><div class="k">남은 수업</div><div class="v">${left}번</div><div class="s">오늘 포함</div></div>
    </div>
    <div class="card"><div class="ch"><h3>${staffName(sid)} 수업</h3></div>
      ${shown.length ? table(shown, tCols, TST, { redraw: () => app.redraw(), narrow: ["date"] }) : html`<div class="empty">${mineRows.length ? NO_LEFT : "이 학기에 맡은 수업이 없습니다."}</div>`}
    </div>
    ${phone ? nothing : html`<div class="card" style="margin-top:var(--sp-4)"><div class="ch"><h3>날짜별로 맡은 과목</h3></div>
      <div class="tbox tbox-roll"><table class="g" style="width:100%" aria-label="날짜별로 맡은 과목">
        <thead><tr><th class="fx" style="left:0">반</th>${ss.map((s) => html`<th class="nw" title=${`${dlabel(s.on_date)} ${s.start_t}~${s.end_t}`}>${Number(s.on_date.slice(5, 7))}/${Number(s.on_date.slice(8))}</th>`)}</tr></thead>
        <tbody>${cls.map((c) => html`<tr><td class="fx c" style="left:0">${c.name}</td>${ss.map((s) => { const x = s.cells.find((y) => y.class_id === c.id && y.staff_id === sid);
          return html`<td class="c">${x ? html`<span class="sj" data-sj=${sjKey(x.subject_id)}>${subjName(x.subject_id) || "●"}</span>` : "-"}</td>`; })}</tr>`)}</tbody>
      </table></div></div>`}
  </div>`;
}
