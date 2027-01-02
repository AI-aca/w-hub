// 반 옮기기 · 휴회 창 하나(실전특강 · 학생 두 영역이 같이 써서 shell 에 둠)(짜임 문서 실전특강 5절 — 지금 반 카드 · 반 옮기기 · 휴회/복귀). 들어오는 길은 셋이고 모두 이 창 하나를 연다:
//   실전특강 › 운영 › 학생·반편성의 줄 [반 옮기기·쉬기] 단추 · 같은 표의 반 고르기(고른 반을 옮길 반으로 채워 연다) · 학생 한 명 › [실전특강] 탭의 과정 카드.
// 서버: classHistory(열 때 읽기) · classMove(반 옮기기 — 날짜 기본 오늘, 까닭 승급 · 하락 · 기타는 꼭 고름, 바로잡음) · classPauseSet(휴회 넣기 · 고치기 · 거두기 · 복귀).
// 휴회 기간 = 시작 날부터 복귀 날 전날까지(평가 · 학생 리포트가 그 기간의 시험 회를 '휴회(셈에서 뺌)'으로 셈 — lib/class_on.ts pausedOn).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../shared/core/api";
import { josa } from "../shared/core/josa";
import { kstDay as today } from "../shared/core/kst";
import { lostKeys, sendKeys } from "../shared/core/resend";
import { refused } from "../shared/ui/save_state";
import { saidAs } from "../shared/ui/net_lost";
import { ask, errMsg, openDialog, savingLeave, toast } from "../shared/ui/ui";
import { longCells } from "../shared/ui/long_cells";
import { type Follow, followText } from "./record_follow";
import { moveTo, SAME, sciOf, WHICH, type Which } from "../shared/core/two_class";

interface Move { id: number; on_date: string; from_class: number | null; to_class: number | null; kind: string; note: string; by: string;
  /** 과학 = 과학 반의 이력, 비면 수학 반(대표 반)의 이력 */ track?: string }
interface Period { id: number; start: string; end: string | null; note: string }
interface List {
  course: string; ver: number; class_id: number | null; status: string;
  /** 수학 반과 과학 반을 따로 두는 과정인가 · 과학 반(비면 수학 반과 같음) */ split_sci?: boolean; sci_class_id?: number | null;
  classes: { id: number; name: string; active: boolean }[]; moves: Move[]; fixes: [number, number][]; periods: Period[];
  /** 담당 선생님의 맡은 반 — null 이면 묻지 않음 */ own?: number[] | null;
  /** 반도 이력도 없는 학생: 들어온 날을 물을 학기의 시작일(null 이면 묻지 않음) */ join?: string | null;
  /** 날짜가 있는 그만둠: "그만둠 (12월 30일까지 수강)" */ left_text?: string;
}
interface Conflict { conflict?: boolean }

const KINDS = ["승급", "하락", "기타"] as const;
const PAUSE = new Set(["휴회", "복귀"]), SCI = "과학";

/** 맡지 않은 반이면 '나반은 선생님이 맡은 반이 아닙니다.', 아니면 빈 글 */
export const notMine = (own: number[] | null | undefined, id: number | null, name: string): string =>
  own && id != null && !own.includes(id) ? `${josa(name, "은")} 선생님이 맡은 반이 아닙니다.` : "";
/** 맡지 않은 반에 학생을 넣기 전에 한 번 알린다(원장님 결정 12-29: 막지 않고 알림). 맡은 반 · 가리지 않는 계정이면 바로 true */
export function classOk(own: number[] | null | undefined, id: number, name: string, kid: string): true | Promise<boolean> {
  const w = notMine(own, id, name);
  return w ? ask("맡지 않은 반입니다", `${w} ${kid} 학생을 ${name}에 넣을까요?`, "넣기") : true;
}

const KEYS = sendKeys();
/** 받지 않은 저장의 붉은 알림을 거둘 때 대상을 가르는 칸(net_lost.ts saidAs): 첫 반 = 그 학생의 반 칸 · 휴회 고치기 = 그 휴회(시작 · 복귀 · 메모를 모두 보냄).
 *  반 옮기기 · 새 휴회 · 거두기는 하나씩 쌓이는 일이라 적지 않는다 — 그대로 다시 한 것만 같은 저장 */
export const moveOf = (b: Record<string, unknown>): string[] | undefined => b.field ? ["course_id", "student_id", "field"] : b.id != null && !b.drop ? ["course_id", "student_id", "id"] : undefined;
/** 창을 연다. to = 옮길 반을 미리 고름(반편성 표의 반 고르기). onDone = 저장한 뒤 바깥 화면 다시 읽기 */
export function openMoveDialog(o: { course_id: number; /** 고른 학기 — '자기 반'을 이 학기 것으로 본다 */ term_id?: number | null; student_id: string; name: string; to?: number | null; /** 처음 고를 '무엇을'(켜진 과정만) */ which?: Which; tab?: "move" | "pause"; onDone: () => void }): void {
  const keys = lostKeys(KEYS);
  let L: List | null = null, err = "", busy = false;
  let tab: "move" | "pause" = o.tab ?? "move";
  const mv = { to: o.to == null ? "" : String(o.to), date: today(), kind: "", note: "", /** 첫 반: 이 학기 처음부터 */ start: false };
  const np = { start: today(), end: "", note: "" };
  /** 고치는 중인 휴회(줄 번호 → 칸) */
  let ed: { id: number; start: string; end: string; note: string } | null = null;
  /** 고친 것 견주기: 연 때(휴회는 저장한 뒤)의 칸 · 고치기를 누른 때의 휴회 */
  let mv0 = JSON.stringify(mv);
  let np0 = JSON.stringify(np), ed0 = "";
  const dirty = () => JSON.stringify(mv) !== mv0 || which !== (o.which ?? "both") || JSON.stringify(np) !== np0 || (ed !== null && JSON.stringify(ed) !== ed0);
  let redrawRef = () => {};
  let which: Which = o.which ?? "both";
  /** 둘을 따로 옮길 수 있는가: 켜진 과정이고 수학 반이 있을 때만(반이 없던 학생의 첫 반은 전과 같음) */
  const two = (l: List) => l.split_sci === true && l.class_id != null;
  const cname = (id: number | null) => (id == null ? "반 없음" : L?.classes.find((c) => c.id === id)?.name ?? "(삭제한 반)");
  /** 옮길(넣을) 반 칸에 나오는 반 */
  const optsOf = (l: List) => two(l) ? moveTo(l.classes, which, l) : l.classes.filter((c) => c.active && c.id !== l.class_id);
  const load = async () => {
    const first = !L;
    try {
      L = await api<List>("classHistory", { course_id: o.course_id, term_id: o.term_id || undefined, student_id: o.student_id }); err = "";
      if (mv.to && !optsOf(L).some((c) => String(c.id) === mv.to)) { mv.to = ""; if (first) mv0 = JSON.stringify(mv); } // 그사이 다른 분이 그 반으로 옮김: 칸이 비면 보낼 반도 비운다(빈 칸인데 앞에 고른 반이 나가던 것)
    } catch (e) { err = errMsg(e); }
    redrawRef();
  };
  /** 저장 하나: 충돌이면 새로 읽고 알림, 성공이면 새로 읽고 바깥도 */
  const send = async <T extends Conflict>(action: string, body: Record<string, unknown>, okMsg: string): Promise<boolean> => {
    if (!L || busy) return false;
    busy = true; redrawRef();
    const b = { course_id: o.course_id, term_id: o.term_id || undefined, student_id: o.student_id, from_ver: L.ver, ...body }, k = { action, ...b };
    try {
      const r = await api<T & { records?: Follow }>(action, { ...b, ...keys.of(k) }); // 답만 잃고 다시: 그대로면 서버가 이미 끝난 것으로 답하고, 고쳤으면 앞 것이 들어갔다고 막는다(409 sent)
      keys.done(k);
      if (r.conflict) { toast(saidAs("그사이 다른 분이 이 학생의 반이나 휴회를 바꿨습니다. 다시 불러왔으니 확인한 뒤 다시 하세요.", { of: moveOf(body) }), "bad"); await load(); return false; }
      toast(`${okMsg}${followText(r.records)}`, "ok"); o.onDone(); await load(); return true;
    } catch (e) {
      if (e instanceof ApiError && e.sent) { keys.done(k); toast(errMsg(e), "bad"); await load(); return false; } // 내 앞 저장이 들어가 있음: 새로 읽은 내역을 보고 다시
      keys.lost(k, refused(e)); toast(errMsg(e), "bad"); return false;
    } finally { busy = false; redrawRef(); }
  };

  const card = (l: List): TemplateResult => {
    const open = l.periods.at(-1)?.end === null ? l.periods.at(-1) : undefined;
    return html`<div class="card" data-testid="move-now" style="margin-bottom:12px"><div class="cb">
      <dl class="kv" style="margin:0"><dt>과정</dt><dd>${l.course}</dd>${two(l) ? html`<dt>수학 반</dt><dd data-testid="move-now-class">${cname(l.class_id)}</dd><dt>과학 반</dt><dd data-testid="move-now-sci">${l.sci_class_id == null ? SAME : cname(l.sci_class_id)}</dd>`
        : html`<dt>지금 반</dt><dd data-testid="move-now-class">${cname(l.class_id)}</dd>`}
      <dt>상태</dt><dd data-testid="move-now-status">${l.status === "paused" ? `휴회 중${open ? ` (${open.start}부터)` : ""}` : l.status === "left" ? l.left_text ?? "그만둠" : "수강 중"}</dd></dl></div></div>`;
  };
  const history = (l: List): TemplateResult => {
    const gone = new Set(l.fixes.flat());
    return l.moves.length ? html`<ol class="note" data-testid="move-history" style="margin:6px 0 0;padding-left:18px">${l.moves.map((m) => html`<li style=${gone.has(m.id) ? "text-decoration:line-through" : ""}>
      ${m.on_date} ${PAUSE.has(m.kind) ? m.kind : m.track === SCI ? `과학 반 ${mname(m, m.from_class)} → ${mname(m, m.to_class)} ${m.kind}` : m.kind === "입반" ? `${cname(m.to_class)} 입반` : m.kind === "그만둠" ? `${m.from_class == null ? "" : `${cname(m.from_class)} `}그만둠` : `${cname(m.from_class)} → ${cname(m.to_class)} ${m.kind}`}${m.note ? ` (${m.note})` : ""}${m.by ? ` · ${m.by}` : ""}</li>`)}</ol>`
      : html`<p class="note" style="margin:6px 0 0">반 이동 기록이 아직 없습니다.</p>`;
  };
  /** 바로 앞 반 이동을 바로잡을 수 있는가(서버 classMove 바로잡음과 같은 조건) */
  const fixable = (l: List): Move[] => {
    const gone = new Set(l.fixes.flat());
    const lastOf = (sci: boolean) => l.moves.filter((m) => !PAUSE.has(m.kind) && !gone.has(m.id) && (m.track === SCI) === sci).at(-1);
    const m = lastOf(false), s = two(l) ? lastOf(true) : undefined;
    return [...(m && m.kind !== "바로잡음" && m.kind !== "입반" && m.from_class != null && m.to_class === l.class_id ? [m] : []),
      ...(s && s.kind !== "바로잡음" && s.to_class === (l.sci_class_id ?? null) ? [s] : [])]; // 과학 줄의 빈 반 = 수학 반과 같음
  };
  /** 이력 줄의 반 이름(과학 줄에서 빈 반 = 수학 반과 같음) */
  const mname = (m: Move, id: number | null) => (m.track === SCI && id == null ? SAME : cname(id));

  const LG = longCells("classmove", { move: ["메모는", 300], edit: ["메모는", 300], pause: ["메모는", 300] });
  const moveTab = (l: List): TemplateResult => {
    const first = l.class_id == null;
    const opts = optsOf(l);
    const what = (m: Move) => (m.track === SCI ? "과학 반 " : "");
    if (first && l.join) return html`<div class="form" data-testid="move-form">
      <label class="fld full"><span>넣을 반</span><select aria-label="넣을 반" .value=${live(mv.to)} @change=${(e: Event) => { mv.to = (e.target as HTMLSelectElement).value; redrawRef(); }}>
        <option value="" ?selected=${!mv.to}>고르세요</option>${opts.map((c) => html`<option value=${String(c.id)} ?selected=${mv.to === String(c.id)}>${c.name}</option>`)}</select></label>
      <div class="fld full" role="radiogroup" aria-label="언제부터 이 반입니까?"><span>언제부터 이 반입니까?</span>
        <label class="chk"><input type="radio" name="join-from" .checked=${live(mv.start)} @change=${() => { mv.start = true; redrawRef(); }}>이 학기 처음부터</label>
        <label class="chk"><input type="radio" name="join-from" .checked=${live(!mv.start)} @change=${() => { mv.start = false; redrawRef(); }}>이 날부터</label></div>
      ${mv.start ? nothing : html`<label class="fld"><span>들어온 날</span><input type="date" aria-label="들어온 날" min=${l.join} max=${today()} .value=${live(mv.date)} @input=${(e: Event) => { mv.date = (e.target as HTMLInputElement).value; }}></label>
      <label class="fld"><span>메모(선택)</span><input aria-label="들어온 날 메모" aria-invalid=${LG.bad("move")} .value=${live(mv.note)} @input=${(e: Event) => { mv.note = (e.target as HTMLInputElement).value; LG.input("move", mv.note, redrawRef); }}>${LG.why("move")}</label>`}
      <p class="note full">${mv.start ? "이 학기의 지난 수업도 이 반에서 들은 것으로 셉니다." : "들어온 날 전의 수업은 이 학생의 점수에 넣지 않습니다."}</p></div>`;
    return html`<div class="form" data-testid="move-form">
      ${two(l) ? html`<div class="fld full" role="radiogroup" aria-label="무엇을 옮깁니까?"><span>무엇을 옮깁니까?</span><div style="display:flex;gap:14px">${WHICH.map(([k, name]) => html`<label class="chk"><input type="radio" name="move-which"
          .checked=${live(which === k)} @change=${() => { which = k; if (!moveTo(l.classes, k, l).some((c) => String(c.id) === mv.to)) mv.to = ""; redrawRef(); }}>${name}</label>`)}</div>
        <span class="note" data-testid="move-which-note">${which === "math" ? `과학 반은 지금 반(${cname(sciOf(l))})에 그대로 둡니다.` : which === "sci" ? `수학 반(${cname(l.class_id)})은 그대로입니다.` : "수학 반과 과학 반을 같은 반으로 옮깁니다."}</span></div>` : nothing}
      <label class="fld"><span>옮길 반</span><select aria-label="옮길 반" .value=${live(mv.to)} @change=${(e: Event) => { mv.to = (e.target as HTMLSelectElement).value; redrawRef(); }}>
        <option value="" ?selected=${!mv.to}>고르세요</option>${opts.map((c) => html`<option value=${String(c.id)} ?selected=${mv.to === String(c.id)}>${c.name}${two(l) && which === "sci" && c.id === l.class_id ? `(${SAME})` : ""}</option>`)}</select></label>
      <label class="fld"><span>옮긴 날(이날부터 새 반)</span><input type="date" aria-label="옮긴 날" max=${today()} .value=${live(mv.date)} @input=${(e: Event) => { mv.date = (e.target as HTMLInputElement).value; }}></label>
      ${first ? html`<p class="note full">반이 없던 학생이라 '입반'으로 남습니다(까닭을 고르지 않음).</p>`
        : html`<div class="fld full" role="radiogroup" aria-label="까닭"><span>까닭(꼭 고름)</span><div style="display:flex;gap:14px">${KINDS.map((k) => html`<label class="chk"><input type="radio" name="move-kind"
          .checked=${live(mv.kind === k)} @change=${() => { mv.kind = k; redrawRef(); }}>${k}</label>`)}</div></div>`}
      <label class="fld full"><span>메모(선택)</span><input aria-label="옮기기 메모" aria-invalid=${LG.bad("move")} .value=${live(mv.note)} @input=${(e: Event) => { mv.note = (e.target as HTMLInputElement).value; LG.input("move", mv.note, redrawRef); }}>${LG.why("move")}</label>
    </div>
    ${fixable(l).map((fx) => html`<p class="note" style="margin:10px 0 0">바로 앞 반 이동(${fx.on_date} ${what(fx)}${mname(fx, fx.from_class)} → ${mname(fx, fx.to_class)})이 잘못이었으면
      <button class="lnk" ?disabled=${busy} @click=${async () => {
        if (await ask("반 이동 바로잡기", `${notMine(l.own, fx.from_class ?? l.class_id, cname(fx.from_class ?? l.class_id))} ${fx.on_date} ${what(fx)}${mname(fx, fx.from_class)} → ${mname(fx, fx.to_class)} 이동을 없던 것으로 하고 ${fx.from_class == null ? "수학 반과 같게" : josa(cname(fx.from_class), "으로")} 되돌릴까요? 두 줄 모두 셈에서 빠지고 기록에는 남습니다.`.trim(), "바로잡기")) {
          await send("classMove", { kind: "바로잡음", on_date: today(), ...(fx.track === SCI ? { what: "sci" } : {}) }, "바로잡았습니다.");
        }
      }}>바로잡기</button></p>`)}`;
  };
  const doMove = async (close: () => void) => {
    if (!L) return;
    const join = L.class_id == null && !!L.join, start = join && mv.start;
    if (!mv.to) return void toast(join ? "넣을 반을 고르세요." : "옮길 반을 고르세요.", "bad");
    if (join && !start && !mv.date) return void toast("들어온 날을 넣으세요.", "bad");
    if (!start && !mv.date) return void toast("옮긴 날을 넣으세요.", "bad");
    if (L.class_id != null && !mv.kind) return void toast("까닭(승급 · 하락 · 기타)을 고르세요.", "bad");
    if (!start && LG.stop("move")) return;
    // 맡지 않은 반이면 먼저 묻는다(취소하면 창은 쓴 채로 남음). 다른 선생님 반의 학생은 어차피 서버가 막으므로 묻지 않는다
    const w = two(L) ? which : null, to = Number(mv.to);
    if (!notMine(L.own, w === "sci" ? sciOf(L) : L.class_id, "") && !(await classOk(L.own, Number(mv.to), cname(Number(mv.to)), o.name))) return;
    if (join) { // 첫 반: 반편성 표의 칸 저장과 같은 길. 처음부터면 날짜를 보내지 않는다(이력 줄 없음)
      if (await send("rosterSave", { field: "class_id", value: Number(mv.to), from: null, ...(start ? {} : { joined_on: mv.date, note: mv.note.trim() }) }, `${cname(Number(mv.to))}에 넣었습니다.`)) close();
      return;
    }
    const said = w === "sci" && to === L.class_id ? "과학 반을 수학 반과 같게 했습니다." : `${w === "sci" ? "과학 반을 " : w === "math" ? "수학 반을 " : ""}${josa(cname(to), "으로")} 옮겼습니다.`;
    if (await send("classMove", { to_class: w === "sci" && to === L.class_id ? null : to, on_date: mv.date, kind: mv.kind || "기타", note: mv.note.trim(), ...(w ? { what: w } : {}) }, said)) close();
  };

  const pauseTab = (l: List): TemplateResult => {
    const left = l.status === "left";
    const open = l.periods.at(-1)?.end === null ? l.periods.at(-1)! : null;
    const row = (p: Period) => ed?.id === p.id
      ? html`<tr data-testid="pause-edit"><td><input type="date" aria-label="고칠 휴회 시작 날" max=${today()} .value=${live(ed.start)} @input=${(e: Event) => { ed!.start = (e.target as HTMLInputElement).value; }}></td>
        <td><input type="date" aria-label="고칠 복귀 날" max=${today()} .value=${live(ed.end)} @input=${(e: Event) => { ed!.end = (e.target as HTMLInputElement).value; }}></td>
        <td><input aria-label="고칠 휴회 메모" aria-invalid=${LG.bad("edit")} .value=${live(ed.note)} @input=${(e: Event) => { ed!.note = (e.target as HTMLInputElement).value; LG.input("edit", ed!.note, redrawRef); }}>${LG.why("edit")}</td>
        <td style="white-space:nowrap"><button class="btn sm pri" ?disabled=${busy} @click=${async () => {
            if (!ed!.start) return void toast("휴회 시작 날을 넣으세요.", "bad");
            if (LG.stop("edit")) return;
            if (await send("classPauseSet", { id: p.id, start: ed!.start, end: ed!.end || null, note: ed!.note.trim() }, "휴회를 고쳤습니다.")) { ed = null; redrawRef(); } // send 가 다시 그린 뒤라 한 번 더
          }}>저장</button></td>
        <td style="white-space:nowrap"><button class="btn sm" ?disabled=${busy} @click=${() => { ed = null; LG.input("edit", "", () => {}); redrawRef(); }}>취소</button></td></tr>`
      : html`<tr data-testid="pause-row"><td>${p.start}</td><td>${p.end ?? html`<span class="chip warn">휴회 중</span>`}</td><td>${p.note || "-"}</td>
        <td style="white-space:nowrap">${left ? "-" : html`<button class="btn sm" aria-label=${`${p.start} 휴회 고치기`} ?disabled=${busy} @click=${() => { ed = { id: p.id, start: p.start, end: p.end ?? "", note: p.note }; LG.input("edit", "", () => {}); ed0 = JSON.stringify(ed); redrawRef(); }}>고치기</button>`}</td>
        <td style="white-space:nowrap">${left ? "-" : html`<button class="btn sm" aria-label=${`${p.start} 휴회 거두기`} ?disabled=${busy} @click=${async () => {
            if (await ask("휴회 거두기", `${p.start} ~ ${p.end ? `${p.end} 복귀` : "복귀 전"} 휴회를 없던 것으로 할까요? 그 기간 시험 회차는 다시 미응시로 셉니다. 바뀐 내역에는 남습니다.`, "거두기")) {
              await send("classPauseSet", { id: p.id, drop: true }, "휴회를 거뒀습니다.");
            }
          }}>거두기</button>`}</td></tr>`;
    return html`${l.periods.length ? html`<div class="tbox" style="margin-bottom:12px"><table class="t" data-testid="pause-list"><thead><tr><th>휴회 시작 날</th><th>복귀 날</th><th>메모</th><th>고치기</th><th>거두기</th></tr></thead>
      <tbody>${l.periods.map(row)}</tbody></table></div>` : html`<p class="note" style="margin:0 0 12px">휴회한 적이 없습니다.</p>`}
      ${left ? html`<p class="note">그만둔 학생입니다. 반편성 표에서 다시 수강으로 바꾼 뒤 휴회를 넣거나 고치세요.</p>`
        : open ? html`<div class="form" data-testid="pause-back"><label class="fld"><span>복귀 날(이날부터 다시 셈)</span><input type="date" aria-label="복귀 날" max=${today()} .value=${live(np.end || today())}
          @input=${(e: Event) => { np.end = (e.target as HTMLInputElement).value; }}></label>
          <div class="fld" style="align-self:end"><button class="btn" ?disabled=${busy} @click=${async () => {
            const end = np.end || today();
            if (await send("classPauseSet", { id: open.id, start: open.start, end, note: open.note }, `${end}부터 복귀했습니다.`)) { np.end = ""; np0 = JSON.stringify(np); redrawRef(); }
          }}>복귀</button></div></div>`
        : html`<div class="form" data-testid="pause-form">
          <label class="fld"><span>휴회 시작 날</span><input type="date" aria-label="휴회 시작 날" max=${today()} .value=${live(np.start)} @input=${(e: Event) => { np.start = (e.target as HTMLInputElement).value; }}></label>
          <label class="fld"><span>복귀 날(비우면 아직 휴회 중)</span><input type="date" aria-label="휴회 복귀 날" max=${today()} .value=${live(np.end)} @input=${(e: Event) => { np.end = (e.target as HTMLInputElement).value; }}></label>
          <label class="fld full"><span>메모(선택)</span><input aria-label="휴회 메모" aria-invalid=${LG.bad("pause")} .value=${live(np.note)} @input=${(e: Event) => { np.note = (e.target as HTMLInputElement).value; LG.input("pause", np.note, redrawRef); }}>${LG.why("pause")}</label>
          <p class="note full">휴회 기간은 시작 날부터 복귀 날 전날까지입니다. 그 기간에 본 적 없는 시험 회차는 평가 · 학생 리포트에서 '휴회(셈에서 뺌)'으로 셉니다. 날짜는 오늘까지만 넣을 수 있습니다(복귀 날이 아직 오지 않았으면 비워 두고 그날 [복귀]).</p></div>`}`;
  };
  const doPause = async () => {
    if (!np.start) return void toast("휴회 시작 날을 넣으세요.", "bad");
    if (LG.stop("pause")) return;
    if (await send("classPauseSet", { start: np.start, end: np.end || null, note: np.note.trim() }, "휴회를 넣었습니다.")) { np.end = ""; np.note = ""; np0 = JSON.stringify(np); redrawRef(); }
  };

  openDialog("반 옮기기 · 휴회", (close, redraw, cancel) => {
    redrawRef = redraw;
    const l = L;
    if (!l) return html`<div class="db">${err ? html`<p role="alert">${err}</p><button class="btn" @click=${() => { err = ""; redraw(); void load(); }}>다시 시도</button>` : html`<div class="loading">불러오는 중…</div>`}</div>
      <div class="df"><div class="sp"></div><button class="btn" @click=${close}>닫기</button></div>`;
    const left = l.status === "left";
    const t = (k: "move" | "pause", label: string) => html`<button role="tab" class=${tab === k ? "on" : ""} aria-selected=${tab === k ? "true" : "false"} @click=${() => { tab = k; redraw(); }}>${label}</button>`;
    const open = l.periods.at(-1)?.end === null;
    return html`<div class="db" data-testid="move-dlg"><p style="margin:0 0 8px"><b>${o.name}</b></p>${card(l)}
      <div class="seg" role="tablist" aria-label="반 옮기기·쉬기" style="margin-bottom:10px;max-width:320px">${t("move", "반 옮기기")}${t("pause", "휴회 · 복귀")}</div>
      ${tab === "move" ? (left && !(l.class_id == null && l.join) ? html`<p class="note">그만둔 학생입니다. 반편성 표에서 다시 수강으로 바꾼 뒤 옮기세요.</p>` : moveTab(l)) : pauseTab(l)}
      <details style="margin-top:12px"><summary>반 이동 기록 ${l.moves.length}줄</summary>${history(l)}</details></div>
      <div class="df"><div class="sp"></div><button class="btn" @click=${cancel}>닫기</button>
        ${left && !(tab === "move" && l.class_id == null && l.join) ? nothing : tab === "move" ? html`<button class="btn pri" ?disabled=${busy} @click=${() => doMove(close)}>${busy ? "저장 중…" : l.class_id == null && l.join ? "넣기" : "옮기기"}</button>`
          : open ? nothing : html`<button class="btn pri" ?disabled=${busy} @click=${doPause}>${busy ? "넣는 중…" : "휴회 넣기"}</button>`}</div>`;
  }, { size: "m", dirty, leave: savingLeave(() => busy), lock: () => busy, onClose: LG.clear });
  void load();
}
