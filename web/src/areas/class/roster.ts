// 수업: 학생·반편성 › 반편성(짜임 글 4-4 · 7절, 총괄 승인 12-20) — 반 배정, 반편성 시험 점수(대수·기하·조합 → 합 자동), 반마다 인원·합 평균 숫자 칸,
//   조건 줄 거르기(반 · 센터 · 이름 찾기 · 그만둔 학생), 머리글 정렬. 학년(명부 입학 연도로 셈) · 지난 반 · 담임 칸과 반마다 승급·유급 후보(0044, 항목 175).
//   [반편성 | 담임] 탭: 담임 탭은 homeroom.ts(주소 …/roster/homeroom — 왼쪽 메뉴는 그대로). 보기 [지금 반 | 새 학기 반 나누기]: 새 학기는 nextsem.ts(…/roster/next).
// 칸 저장은 rosterSave 칸 길(field·value·from): 칸마다 따로 보내 같은 학생의 다른 칸을 두 분이 동시에 고쳐도 둘 다 남는다.
// 공용 칸 저장 줄(log.ts cellSave — 연결 끊김 보관·충돌 창·저장 표시)과 공용 입력 표(shared/ui/grid)를 쓴다. 학생 이름을 누르면 학생 요약 옆 창(센터 밖 학생은 이름 글자만).
import { blankLast } from "../../shared/core/blank_last";
import { heldOrder } from "../../shared/core/col_order";
import { numText as nt } from "../../shared/core/numtext";
import { fix1 } from "../../shared/core/round1";
import { html, nothing, type TemplateResult } from "lit-html";
import { stuHref } from "../../shared/core/sturoute";
import { qChanged } from "../../shared/core/route";
import { gradeOf } from "../../shared/core/grade";
import { addCut } from "./add_cut";
import { pickedFirst } from "./picked_first";
import { classHomeroomLine, homeroomMain, INH, inhOption } from "./homeroom";
import { nextMain, rosterViews } from "./nextsem";
import { live } from "lit-html/directives/live.js";
import { grow } from "../../shared/ui/textbox";
import { repeat } from "lit-html/directives/repeat.js";
import { drafts } from "../../shared/ui/drafts";
import { api } from "../../shared/core/api";
import { mySaves } from "../../shared/ui/cell_queue";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import { leftPick, seenPick, seePick } from "../../shared/ui/pick_seen";
import { leftScreen } from "../../shared/ui/leave_wait";
import { errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can, centersOf } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { classes, className, dupName, type Enr, loadRoster, type Rosters, rosterSaving, S, setRoster, splitOn, staffName } from "./state";
import { unseen } from "./unseen";
import { kidCol, kidView, withTag } from "./kid_name";
import { openQuit } from "./quit";
import { classCond } from "./cond";
import { BOX_SEL } from "./week_state";
import { SEL_FIT } from "./syllabus";
import { cellSave, classLogButton, heldInv, heldRaw, keptNote, saveOnce, saveView, sendingCell } from "./log";
import "./roster.css";
import { type RegStudent, studentReg, stuSees } from "../../shell/studentreg";
import { classOk, openMoveDialog } from "../../shell/classmove";
import { SAME, sciOf, type Which } from "../../shared/core/two_class";

const ST_KO: Record<string, string> = { active: "수강 중", paused: "휴회", left: "그만둠" };
const SC = [["alg", "대수"], ["geo", "기하"], ["com", "조합"]] as const;
type F = "class_id" | "sci_class_id" | "status" | "alg" | "geo" | "com" | "note" | "prev_class" | "homeroom_staff_id";
const F_KO: Record<F, string> = { class_id: "반", sci_class_id: "과학 반", status: "수강 상태", alg: "대수", geo: "기하", com: "조합", note: "메모", prev_class: "지난 반", homeroom_staff_id: "학생 담임" };
const DROP_KO = "새 학기에서 빠짐";
/** 고름(창 안에서만 기억): 반 = all | none(미배정) | drop(새 학기에서 빠짐) | 반 id · 센터 = 0(전체) | 센터 id · q = 이름·학교 찾기 */
const V = { sort: "name", desc: false, showLeft: false, cls: "all", center: 0, q: "" };
/** 반으로 거른 채 방금 반을 바꾼 학생: 조건을 바꾸거나 이 화면을 떠날 때까지 표에 남긴다 — 답이 오자마자 줄이 빠지면 다음 학생이 같은 자리로 올라와, 이어서 누른 것이 그 학생의 반을 바꿀 수 있었다(걷기 01-02) */
const STAY = new Set<string>();
/** 표에서 바로 고치는 칸의 차례는 머리를 누른 때의 차례로 붙잡아 둔다: 고친 줄이 저장 답과 함께 옮겨 가면 이어 치던 옆 칸의 글이 잘렸다(틀317). 머리 · 조건을 다시 누르거나 화면을 옮기면 새로 셈 */
const ORD = { n: 0, fixed: ["name", "center", "grade"] }, held = heldOrder();
addEventListener("hashchange", () => { STAY.clear(); ORD.n++; });
interface RosterResp { ok: boolean; conflict?: boolean; ver: number; scores: Enr["scores"]; value: unknown }

/** 학생 넣기 창의 후보(아직 이 과정 학생이 아님): 서버가 센 번호만(학교 · 센터는 아래 줄에 따로 보임). 표의 이름은 다른 화면과 같은 dupName · kidView */
const candTag = (r: Cand) => (r.same_no ? `(${r.same_no})` : "");
const nameOf = (r: Enr) => dupName(r);
const qk = (r: Enr, f: F) => `roster:${S.courseId}:${r.student_id}:${f}`;
/** 화면 자료의 지금 값(칸마다) */
const valOf = (r: Enr, f: F): unknown => f === "class_id" ? r.class_id : f === "sci_class_id" ? r.sci_class_id ?? null : f === "status" ? r.status : f === "note" ? r.note
  : f === "prev_class" ? r.prev_class ?? "" : f === "homeroom_staff_id" ? r.homeroom_staff_id ?? null : r.scores[f] ?? null;
const setVal = (r: Enr, f: F, v: unknown) => {
  if (f === "class_id") { r.class_id = v == null || v === "" ? null : Number(v); delete r.dropped; delete r.drop_here; } // 반을 다시 넣으면 새 학기에서 빠진 학생이 아니다
  else if (f === "sci_class_id") r.sci_class_id = v == null || v === "" ? null : Number(v);
  else if (f === "status") r.status = v === "left" ? "left" : v === "paused" ? "paused" : "active";
  else if (f === "note") r.note = String(v ?? "");
  else if (f === "prev_class") r.prev_class = String(v ?? "");
  else if (f === "homeroom_staff_id") r.homeroom_staff_id = v == null || v === "" ? null : String(v);
  else r.scores = { ...r.scores, [f]: v == null || v === "" ? null : Number(v) };
};
const show = (f: F, v: unknown): string => f === "sci_class_id" ? className(v == null || v === "" ? null : Number(v)) || SAME : v == null || v === "" ? "" : f === "class_id" ? className(Number(v)) || "미배정" : f === "status" ? (v === "left" ? "그만둠" : v === "paused" ? "휴회" : "수강 중")
  : f === "homeroom_staff_id" ? staffName(String(v)) || "담임" : String(v);

// 점수·메모 칸: 쓰던 글을 저장될 때까지 보관(앞 칸 저장 응답으로 화면을 다시 그려도 지워지지 않게, shared/ui/drafts.ts)
const D = drafts();
const dk = (r: Enr, k: string) => `${S.courseId}:${r.student_id}:${k}`; // 과정마다 따로(같은 학생이 다른 과정에도 있을 수 있음)

/** 고르기 칸을 고른 때: 칸을 펼칠 때 보던 값(틀364). 펼쳐 둔 사이 명단을 새로 받아 다른 분의 값이 실려 왔어도 본 값을 보내 묻고 덮는다 */
const seenOf = (r: Enr, f: F): { seen?: string } => ({ seen: seenPick(qk(r, f))?.val });
/** 반 옮기기 · 휴회 창(shell/classmove.ts — 학생 한 명 실전특강 탭과 같은 창). 저장하면 명단을 다시 읽는다 */
function openMoves(app: App, r: Enr, to?: number, which?: Which): void {
  openMoveDialog({ course_id: S.courseId, term_id: S.termId, student_id: r.student_id, name: nameOf(r), to, which, onDone: () => { STAY.add(r.student_id); void loadRoster(app, S.courseId); } });
}
/** 표의 반 고르기: 반으로 옮기는 것은 날짜 · 까닭을 묻는 창을 거친다(고른 반을 채워 연다 — 고르기 칸은 창에서 저장할 때까지 지금 반 그대로).
 *  미배정(반 비우기)과 반이 없던 학생의 첫 반은 칸 저장 그대로(서버 rosterSave). 다만 이 학기에 지난 수업이 있으면(S.join) 이력이 없는 학생의 첫 반은 같은 창에서 들어온 날을 묻는다
 *  (총괄 결정 12-31 — 묻지 않으면 학기 처음부터 그 반이던 것으로 셈). 첫 수업 전에 새 학생 여럿을 표에서 바로 반에 넣는 일은 막지 않는다 */
function pickClass(app: App, r: Enr, v: string): void {
  // 저장하는 중이면 화면 자료(답이 와야 바뀜)가 아니라 보내는 중인 값을 지금 반으로 본다(틀129): 미배정을 보내는 사이 앞 반을 다시 고르면 되돌리기라 바로 이어 저장하고,
  //   다른 반은 창을 거친다. 첫 반을 보내는 사이 다른 반을 고른 것도 반 → 반이라 창을 거친다
  const k = qk(r, "class_id"), was = String(r.class_id ?? ""), busy = sendingCell(k), n = ++picks, seen = seenOf(r, "class_id");
  if (v && !was && !busy && S.join && !r.moved) { app.redraw(); openMoves(app, r, Number(v)); return; }
  if (!v || v === was || (!was && !busy)) {
    const ok = !v || v === was || classOk(S.own, Number(v), className(Number(v)), nameOf(r));
    if (ok === true) { save(app, r, "class_id", v, seen); return; }
    app.redraw(); // 맡지 않은 반: 답할 때까지 고르기 칸은 미배정 그대로
    const c = S.courseId;
    void ok.then((y) => { if (y && n === picks && c === S.courseId) save(app, r, "class_id", v, seen); });
    return;
  }
  app.redraw(); // 고르기 칸을 지금 반으로 되돌려 둔다(창에서 옮기면 명단을 다시 읽어 바뀜)
  if (!busy) { openMoves(app, r, Number(v)); return; }
  const at = S.courseId; // 창은 열 때 서버의 지금 반을 읽으므로 가던 저장이 끝난 뒤에 연다. 그사이 다시 골랐거나 과정을 옮겼으면 열지 않는다
  void mySaves(() => (sendingCell(k) ? 1 : 0)).then(() => { if (n === picks && at === S.courseId && !leftScreen("save")) openMoves(app, r, Number(v)); });
}
let picks = 0;
/** 표의 과학 반 고르기(켜진 과정만). 빈 값 = 수학 반과 같음. 이 학기에 지난 수업이 있거나 이미 과학 반이 따로 있으면 옮긴 날을 묻는 창(과학 반이 골라진 채)을 거치고,
 *  첫 수업 전에 처음 정하는 것은 칸 저장 그대로 — 여럿을 표에서 바로 정하는 일을 막지 않는다(수학 반의 첫 반과 같은 규칙) */
function pickSci(app: App, r: Enr, v: string): void {
  const k = qk(r, "sci_class_id"), was = String(r.sci_class_id ?? ""), busy = sendingCell(k), n = ++picks, c = S.courseId, seen = seenOf(r, "sci_class_id");
  if (v === was && !busy) return;
  if (!was && !busy && !S.join) {
    const ok = classOk(S.own, Number(v), className(Number(v)), nameOf(r));
    if (ok === true) { save(app, r, "sci_class_id", v, seen); return; }
    app.redraw();
    void ok.then((y) => { if (y && n === picks && c === S.courseId) save(app, r, "sci_class_id", v, seen); });
    return;
  }
  app.redraw(); // 고르기 칸은 창에서 저장할 때까지 지금 값 그대로
  const openIt = () => { if (n === picks && c === S.courseId && !leftScreen("save")) openMoves(app, r, v ? Number(v) : r.class_id ?? undefined, "sci"); };
  if (busy) void mySaves(() => (sendingCell(k) ? 1 : 0)).then(openIt); else openIt();
}

const NOTE_MAX = 500; // 서버 rosterSave 와 같게
const noteLen = (v: string) => [...v.normalize("NFC").trim()].length;
const noteBad = (v: string) => (noteLen(v) > NOTE_MAX ? `메모는 ${NOTE_MAX}자까지입니다(지금 ${noteLen(v)}자).` : "");
/** 메모를 쓰는 동안 남은 글자 수를 머리글 '메모' 위 빈 칸(.ro-left)에 보인다 — 표 머리는 늘 붙어 있고, 윗줄 학생의 칸을 가리지 않는다(붙여 넣은 글이 말없이 잘리지 않게 maxlength 를 쓰지 않는다) */
const noteLeft = (e: Event, on = true) => {
  const el = e.target as HTMLInputElement, at = el.closest("table")!.querySelector<HTMLElement>(".ro-left")!, left = NOTE_MAX - noteLen(el.value);
  if (!on || el.readOnly) { delete at.dataset.left; return; }
  at.dataset.left = left < 0 ? `${-left}자 넘음 / ${NOTE_MAX}자` : `남은 글자 ${left} / ${NOTE_MAX}자`;
  if (left < 0) at.dataset.over = "1"; else delete at.dataset.over;
};

/** 칸 하나 저장. 글 칸(점수·메모)은 raw = 쓴 글, 보낼 값은 숫자·null 로 */
function save(app: App, r: Enr, f: F, raw: string, done?: { ok?: () => void; drop?: (sent?: string) => void; /** 쓰기 시작할 때(고르기 칸은 펼칠 때) 칸에 보이던 글(없으면 지금 값) */ seen?: string }): void {
  const c0 = S.rosterCourse, t0 = S.rosterTerm;
  // 저장을 기다리는 사이 명단을 새로 받았으면 r 은 화면에서 빠진 옛 줄이다 — 지금 보이는 그 학생의 줄에 적는다
  const live = (): Enr => (S.rosterCourse === c0 && S.rosterTerm === t0 ? S.roster?.find((x) => x.student_id === r.student_id) : undefined) ?? r;
  if (f === "class_id") STAY.add(r.student_id);
  const seen = done?.seen, was = seen === undefined ? valOf(r, f) : f === "note" || f === "prev_class" ? seen : seen === "" ? null : f === "homeroom_staff_id" ? seen : Number(seen);
  const value = f === "class_id" || f === "sci_class_id" ? (raw ? Number(raw) : null) : f === "homeroom_staff_id" ? (raw || null) : f === "status" || f === "note" || f === "prev_class" ? raw : raw.trim() === "" ? null : Number(raw);
  void cellSave({
    app, screen: "roster", key: qk(r, f), label: `${nameOf(r)} ${F_KO[f]}`, raw, before: was,
    put: async (from, at) => {
      const x = await rosterSaving(app, () => api<RosterResp>("rosterSave", { course_id: at.course, term_id: at.term || undefined, student_id: r.student_id, field: f, value, from })), w = live();
      w.ver = x.ver; w.scores = x.scores;
      if (x.conflict) return { conflict: x.value };
      setVal(w, f, x.value); if (f === "homeroom_staff_id") w.home_inh = false; // 고른 학기에 적힘
      if (f === "class_id" && w.sci_class_id != null) void loadRoster(app, at.course); // 수학 반이 바뀌면 과학 반 칸도 서버가 맞춘다(같아지면 비움)
      if (f === "class_id" && from != null) w.moved = true; // 반이 있던 학생이 바뀌면 서버가 이력 한 줄을 남김
      return { value: x.value };
    },
    show: (v) => show(f, v), set: (v) => setVal(live(), f, v),
    pick: f === "class_id" || f === "sci_class_id" || f === "homeroom_staff_id", ok: done?.ok, drop: done?.drop, keep: f === "note" || f === "prev_class", check: f === "note" ? noteBad : undefined,
    again: (at) => { if (at.course === S.rosterCourse) void loadRoster(app, at.course); },
  });
}
const keep = (r: Enr, f: F) => {
  const k = dk(r, f), saved = heldRaw(qk(r, f)) ?? (valOf(r, f) == null ? "" : String(valOf(r, f)));
  return { v: D.value(k, saved), input: D.input(k), blur: D.blur(k, saved) };
};
/** 칸 글 저장(change): 성공이면 보낸 글과 같은 보관을 바로 지우고(서버가 85.50→85.5 로 돌려줘도 남지 않게), 실패면 버린다 */
const saveText = (app: App, r: Enr, f: F, v: string) => {
  const k = dk(r, f), seen = D.from(k); // 쓰는 사이 명단을 새로 받아 다른 분의 값이 실려 왔어도, 내가 보고 고친 값을 보내 묻고 덮는다
  D.sending(k);
  save(app, r, f, v, { seen, ok: () => D.saved(k, v), drop: (sent) => D.drop(k, sent) });
};

type Cand = { id: string; name: string; name_no: number; center_id: number | null; school_name: string; same_no?: number };
/** 붙여넣은 이름의 번호가 이 학생인가. 화면에 보이는 번호(same_no)와 명부에 저장된 번호가 다를 수 있어(메뉴마다 보이는 번호가 아직 다름)
 *  둘 중 하나라도 맞으면 후보로 두고, 화면 번호까지 맞고 하나뿐일 때만 바로 고른다 — 아니면 사람이 고르게 한다 */
const shownNo = (r: Cand) => r.same_no || r.name_no || 1;
const noFits = (r: Cand, no: number | null) => no == null || shownNo(r) === no || (r.name_no || 1) === no;
/** 붙여넣은 글 → 이름 목록(한 줄에 한 명, 엑셀 열은 첫 칸만, '이름 (2)' = 동명 번호 2). 빈 줄 · 같은 줄은 한 번 */
export function pasteNames(text: string): { name: string; no: number | null }[] {
  const out: { name: string; no: number | null }[] = [], seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const cell = line.split("\t")[0].trim();
    if (!cell) continue;
    const m = /^(.+?)\s*\((\d+)\)$/.exec(cell);
    const x = m ? { name: m[1].trim(), no: Number(m[2]) } : { name: cell, no: null };
    const k = `${x.name}|${x.no ?? ""}`;
    if (!seen.has(k)) { seen.add(k); out.push(x); }
  }
  return out;
}

/** 학생 추가 창: 찾기(이름 · 학교) + 이름 붙여넣기(여러 줄 → 명부에서 이름마다 차례로 찾아 한 명이면 체크 · 둘 이상이면 고르게 · 없으면 '없음').
 *  서버는 그대로(rosterCandidates 를 이름마다 하나씩 차례로 — 한꺼번에 쏟지 않음, 총괄 12-23). 명부에 없는 학생은 [학생 등록] 창으로 만들고, 만든 학생은 골라진 채 목록에 보인다 */
function addDialog(app: App): void {
  const st = { q: "", rows: [] as Cand[], pick: new Set<string>(), busy: false,
    paste: "", finding: false, done: 0, total: 0, miss: [] as string[], dup: [] as { name: string; n: number }[], dupIds: new Set<string>(), found: 0, left: "", cut: "", none: false };
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "";
  let asked = 0; // 늦게 온 앞 찾기의 답은 버린다(창을 열 때의 첫 찾기가 내가 찾은 것보다 늦게 오기도 함)
  const search = async (redraw: () => void) => {
    const me = ++asked;
    try { const r = await api<{ rows: Cand[]; total?: number }>("rosterCandidates", { course_id: S.courseId, q: st.q }); if (me !== asked) return; st.rows = pickedFirst(st.rows, r.rows, (x) => st.pick.has(x.id)); st.none = !r.rows.length; st.cut = addCut(r.total, r.rows.length); } catch (e) { if (me !== asked) return; toast(errMsg(e), "bad"); }
    redraw();
  };
  const findPasted = async (redraw: () => void) => {
    const names = pasteNames(st.paste);
    if (!names.length) return;
    asked++;
    Object.assign(st, { finding: true, done: 0, total: names.length, miss: [], dup: [], found: 0 });
    st.dupIds = new Set();
    const got = new Map<string, Cand>();
    redraw();
    try {
      for (const x of names) { // 이름마다 하나씩 차례로
        const rows = (await api<{ rows: Cand[] }>("rosterCandidates", { course_id: S.courseId, q: x.name })).rows
          .filter((r) => r.name === x.name && noFits(r, x.no));
        const label = x.no == null ? x.name : `${x.name} (${x.no})`;
        if (!rows.length) st.miss.push(label);
        else if (rows.length === 1 && (x.no == null || shownNo(rows[0]) === x.no)) { st.pick.add(rows[0].id); st.found++; }
        else { st.dup.push({ name: label, n: rows.length }); for (const r of rows) st.dupIds.add(r.id); }
        for (const r of rows) got.set(r.id, r);
        st.done++; redraw();
      }
      st.cut = ""; st.none = false; st.rows = [...got.values(), ...st.rows.filter((r) => st.pick.has(r.id) && !got.has(r.id))]; // 앞서 찾기로 고른 학생도 목록에 남김
    } catch (e) { toast(errMsg(e), "bad"); }
    st.finding = false; redraw();
  };
  const made = (L: RegStudent[]) => {
    for (const x of L) st.pick.add(x.id);
    st.rows = [...L, ...st.rows.filter((r) => !L.some((x) => x.id === r.id))];
    d.redraw();
  };
  const reg = () => studentReg.open?.(app, { via: "class", done: (_n, _s, L) => made(L) });
  const d = openDialog("학생 넣기", (close, redraw) => html`<div class="db">
    <div class="bar"><input class="sel" type="search" placeholder="이름·학교" aria-label="학생 검색" .value=${st.q} @input=${(e: Event) => { st.q = (e.target as HTMLInputElement).value; }}
      @keydown=${(e: KeyboardEvent) => { if (e.key === "Enter") void search(redraw); }}><button class="btn" ?disabled=${st.finding} @click=${() => search(redraw)}>검색</button><button class="btn" ?disabled=${st.finding} @click=${reg}>명부에 새 학생 등록</button></div>
    <label class="fld"><span>이름 붙여넣기 — 한 줄에 한 명(엑셀 이름 열 그대로 · 같은 이름은 '이름 (2)')</span>
      <textarea ${grow()} rows="3" style="width:100%" aria-label="이름 붙여넣기" .value=${live(st.paste)} @input=${(e: Event) => { st.paste = (e.target as HTMLTextAreaElement).value; redraw(); }}></textarea></label>
    <div class="bar"><button class="btn" ?disabled=${!st.paste.trim() || st.finding} @click=${() => findPasted(redraw)}>${st.finding ? `찾는 중 ${st.done} / ${st.total}` : "명부에서 찾아 고르기"}</button>
      ${st.total && !st.finding ? html`<span class="note" data-testid="paste-sum">${st.total}명 중 ${st.found}명 골랐습니다${st.dup.length ? ` · 같은 이름 ${st.dup.length}개는 아래에서 고르세요` : ""}</span>` : nothing}</div>
    ${st.dup.length && !st.finding ? html`<p class="note" data-testid="paste-dup" style="margin:4px 0">같은 이름: ${st.dup.map((x) => `${x.name} ${x.n}명`).join(" · ")}</p>` : nothing}
    ${st.miss.length && !st.finding ? html`<p class="note bad" data-testid="paste-miss" style="margin:4px 0">없음(명부에 없거나 이미 이 과정에 있음): ${st.miss.join(", ")}</p>` : nothing}
    ${st.cut ? html`<p class="note" role="status" data-testid="add-cut" style="margin:4px 0">${st.cut}</p>` : nothing}
    <div style="max-height:320px;overflow:auto">${st.rows.length ? st.rows.map((r) => html`<label class="item"><input type="checkbox" .checked=${st.pick.has(r.id)}
      @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) st.pick.add(r.id); else st.pick.delete(r.id); redraw(); }}>
      ${withTag(r.name, candTag(r))}${st.dupIds.has(r.id) ? html` <span class="chip warn">같은 이름</span>` : nothing}<small>${r.school_name} ${cn(r.center_id)}</small></label>`) : html`<div class="note">학생 명부에서 찾습니다. 명부에 없으면 위 [명부에 새 학생 등록]으로 넣으세요.</div>`}${st.none && st.rows.length ? html`<div class="note" data-testid="add-none">찾는 학생이 없습니다. 위는 이미 고른 학생입니다.</div>` : nothing}</div>
  </div>${st.left ? html`<p class="note bad ro-addleft" role="status" data-testid="add-left">${st.left}</p>` : nothing}
  <div class="df"><span class="note" style="white-space:nowrap">${st.pick.size}명 고름</span><div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${!st.pick.size || st.busy || st.finding} @click=${async () => {
      st.busy = true; redraw();
      try {
        const r = await saveOnce(app, "roster", () => rosterSaving(app, () => api<Rosters & { added?: number }>("rosterAdd", { course_id: S.courseId, term_id: S.termId || undefined, student_ids: [...st.pick] })));
        setRoster(r);
        // 고른 수가 아니라 서버가 넣은 수로 말한다. 명단에 없는 학생(한 번에 넣는 수를 넘음)은 고른 표시를 남긴다(틀107)
        const inn = new Set(r.rows.map((x) => x.student_id)), left = [...st.pick].filter((x) => !inn.has(x)), n = r.added ?? st.pick.size - left.length;
        const had = st.pick.size - left.length - n, more = (had > 0 ? ` ${had}명은 이미 들어 있었습니다.` : "") + addedNote(app, r.rows.filter((x) => st.pick.has(x.student_id)));
        st.busy = false; app.redraw();
        if (!left.length) { toast(`${n}명을 넣었습니다.${more}`, "ok"); close(); return; }
        st.pick = new Set(left); st.rows = st.rows.filter((x) => !inn.has(x.id));
        st.left = `${n}명을 넣었습니다.${more} ${left.length}명은 아직 들어가지 않았습니다 — 고른 표시를 남겨 두었으니 [넣기]를 한 번 더 눌러 주세요.`;
        redraw(); // 까닭은 창 안 한 곳에만(위에 같은 알림을 또 띄우지 않음)
      } catch (e) { toast(errMsg(e), "bad"); st.busy = false; redraw(); }
    }}>넣기</button></div>`, { leave: savingLeave(() => st.busy || st.finding), lock: () => st.busy });
  void search(d.redraw);
}

/** 반마다 승급·유급 후보(지금 사이트 '반별 승급 · 유급 후보 — 반편성 총점 기준 · 2명씩', 총괄 결정 msg_4ef852807ff6):
 *  반 차례(설정의 반 순서) 첫 반 = 맨 위 반이라 유급 후보만 · 끝 반 = 승급 후보만 · 가운데 반 = 둘 다 2명씩. 반편성 합이 있는 수강 중 학생만.
 *  가운데 반 학생이 4명 아래면 반씩 나눠 겹치지 않게(3명 = 위 1 · 아래 1). 반이 하나뿐이면 후보 없음. 합이 같으면 이름순 */
export function promo(rows: Enr[], clsIds: number[], classId: number): { up: Enr[]; down: Enr[] } {
  const i = clsIds.indexOf(classId), n = clsIds.length;
  if (i < 0 || n < 2) return { up: [], down: [] };
  const L = rows.filter((r) => r.class_id === classId && r.scores.total != null)
    .sort((a, b) => (b.scores.total as number) - (a.scores.total as number) || a.name.localeCompare(b.name, "ko") || a.name_no - b.name_no);
  const k = i === 0 || i === n - 1 ? Math.min(2, L.length) : Math.min(2, Math.floor(L.length / 2));
  return { up: i === 0 ? [] : L.slice(0, k), down: i === n - 1 ? [] : L.slice(L.length - k).reverse() };
}
const cand = (dir: "up" | "down", L: Enr[]) => (L.length ? [html`<div class="note">${dir === "up" ? "위 반으로 옮길 후보" : "아래 반으로 옮길 후보"}</div>`, ...L.map((r) => html`<div data-promo=${dir}>${kidView(r)} 합계 ${nt(r.scores.total)}</div>`)] : []);

/** 위 숫자 칸: 반마다 인원 · 반편성 시험 합 평균 · 승급·유급 후보 + 미배정(거르기 전 수강생 전체 — 반을 나누는 판) */
function kpis(rows: Enr[]): TemplateResult {
  const cls = classes(), ids = cls.map((c) => c.id);
  const avg = (L: Enr[]) => { const v = L.map((r) => r.scores.total).filter((x): x is number => x != null); return v.length ? fix1(v.reduce((x, y) => x + y, 0) / v.length) : "-"; };
  const pt = (L: Enr[]) => (L.some((r) => r.scores.total != null) ? "점" : "");
  const un = rows.filter((r) => !r.dropped && !cls.some((c) => c.id === r.class_id)); // 새 학기에서 빠진 학생은 아직 반을 못 정한 학생이 아니다
  return html`<div class="kpis" aria-label="반마다 인원">${cls.map((c) => { const L = rows.filter((r) => r.class_id === c.id); return html`<div class="kpi" title=${c.name} data-cls=${String(c.id)}>
    <div class="k">${c.name}</div><div class="v">${L.length}<small>명</small></div><div class="s">반편성 시험 평균 ${avg(L)}${pt(L)}${(({ up, down }) => [...cand("up", up), ...cand("down", down)])(promo(rows, ids, c.id))}</div></div>`; })}
    <div class="kpi" title="미배정" data-cls="none"><div class="k">미배정</div><div class="v" style=${un.length ? "color:var(--warn)" : ""}>${un.length}<small>명</small></div><div class="s">반편성 시험 평균 ${avg(un)}${pt(un)}</div></div></div>`;
}

/** 반 조건에 맞는 학생인가 · 센터와 검색에 걸려 안 보이는 까닭(없으면 빈 목록). 표와 [학생 넣기] 알림이 같이 쓴다 */
const inCls = (r: Enr): boolean => V.cls === "all" || (V.cls === "none" ? !r.dropped && !classes().some((c) => c.id === r.class_id) : V.cls === "drop" ? !!r.dropped : String(r.class_id) === V.cls);
const outRest = (app: App, r: Enr): string[] => { const q = V.q.trim(); return [V.center && r.center_id !== V.center ? centersOf(app).find((c) => c.id === V.center)?.name ?? "고른 센터" : "",
  q && !r.name.includes(q) && !(r.school_name ?? "").includes(q) ? `'${q}' 검색 결과` : ""].filter(Boolean); };
/** 방금 넣은 학생이 지금 고른 조건에 가려지면 알림 뒤에 붙이는 말 */
const addedNote = (app: App, L: Enr[]): string => {
  const out = L.map((r) => [...(inCls(r) ? [] : [V.cls === "none" ? "미배정" : V.cls === "drop" ? DROP_KO : className(Number(V.cls))]), ...outRest(app, r)]).filter((x) => x.length);
  return unseen(out.flat(), "표", out.length < L.length ? out.length : 0);
};

export function rosterMain(app: App): TemplateResult {
  if (app.route.parts[2] === "homeroom") return homeroomMain(app);
  if (app.route.parts[2] === "next") return nextMain(app, app.route.parts[3]);
  const ed = can(app, "class", "editor");
  const toStudent = can(app, "students", "viewer");
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "";
  // 무엇을 볼지(반 · 센터 · 찾기 · 그만둔 학생)는 조건 줄(화면_기준 3-0). 센터 고르기는 명단에 있는 센터만 · 고를 센터가 하나뿐이면 칸을 숨김(표의 센터 칸은 그대로 — 총괄 12-21)
  const cls0 = classes(), cens = [...new Set((S.roster ?? []).map((r) => r.center_id).filter((x): x is number => x != null))].sort((x, y) => cn(x).localeCompare(cn(y), "ko"));
  if (cens.length < 2) V.center = 0;
  if (V.cls !== "all" && V.cls !== "none" && !(V.cls === "drop" ? S.roster?.some((r) => r.dropped) : cls0.some((c) => String(c.id) === V.cls))) V.cls = "all";
  const set = (q: Partial<typeof V>) => { STAY.clear(); ORD.n++; Object.assign(V, q); app.redraw(); };
  const cond = classCond(app, {
    lead: rosterViews(app, "now"),
    summary: [V.cls === "all" ? "모든 반" : V.cls === "none" ? "미배정" : V.cls === "drop" ? DROP_KO : className(Number(V.cls)), V.center ? cn(V.center) : "", V.q ? `'${V.q}' 검색` : "", V.showLeft ? "그만둔 학생 포함" : ""].filter(Boolean).join(" · "),
    body: html`${cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="반" @change=${(e: Event) => set({ cls: (e.target as HTMLSelectElement).value })}>
      <option value="all" .selected=${live(V.cls === "all")}>전체</option>${cls0.map((c) => html`<option value=${String(c.id)} .selected=${live(V.cls === String(c.id))}>${c.name}</option>`)}
      <option value="none" .selected=${live(V.cls === "none")}>미배정</option>${S.roster?.some((r) => r.dropped) ? html`<option value="drop" .selected=${live(V.cls === "drop")}>${DROP_KO}</option>` : nothing}</select>`, "반")}
      ${cens.length > 1 ? cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="센터" @change=${(e: Event) => set({ center: Number((e.target as HTMLSelectElement).value) })}>
      <option value="0" .selected=${live(!V.center)}>전체</option>${cens.map((id) => html`<option value=${String(id)} .selected=${live(V.center === id)}>${cn(id) || "센터 없음"}</option>`)}</select>`, "센터") : nothing}
      ${cf(html`<input class="sel" style="width:200px" type="search" placeholder="이름·학교" aria-label="명단에서 검색" .value=${live(V.q)} @input=${(e: Event) => set({ q: (e.target as HTMLInputElement).value })}>`, "검색")}
      ${cf(html`<label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${V.showLeft} @change=${(e: Event) => set({ showLeft: (e.target as HTMLInputElement).checked })}>그만둔 학생도 보기</label>`)}`,
  });
  const hd = (chips?: TemplateResult) => head({ cond, title: "학생·반편성", chips, save: saveView(app, "roster", ed),
    primary: ed ? html`<button class="btn pri" @click=${() => addDialog(app)}>+ 학생 넣기</button>` : undefined,
    actions: classLogButton(app, "roster", () => loadRoster(app, S.courseId)) });
  // 명단을 못 받았으면 알림만 두고 '불러오는 중…'에 남지 않고 그 자리에 까닭 + [다시 시도](#161)
  if (!S.roster) return S.rosterErr ? html`${hd()}<div class="content">${failHere(S.rosterErr, () => { S.rosterErr = ""; S.rosterCourse = 0; app.redraw(); })}</div>` : html`${hd()}<div class="loading">불러오는 중…</div>`;
  // 학생 화면에서 온 길(?s=학생): 그 학생 이름으로 찾은 채 연다. 검색 칸을 지우면 모두
  const from = app.route.q.s ?? "";
  if (qChanged("class-roster", { s: from }) && from) {
    const r = S.roster.find((x) => x.student_id === from);
    if (r) { Object.assign(V, { q: r.name, cls: "all", center: 0, showLeft: V.showLeft || r.status === "left" }); queueMicrotask(() => app.redraw()); }
  }
  const act = S.roster.filter((r) => V.showLeft || r.status !== "left"); // 휴회 학생은 명단에 남고 휴회 표시(짜임 5절 · D9)
  const all = act.filter((r) => (inCls(r) || STAY.has(r.student_id)) && !outRest(app, r).length);
  const stays = all.filter((r) => !inCls(r)).length;
  const val = (r: Enr): string | number | null => V.sort === "name" ? r.name : V.sort === "center" ? cn(r.center_id) : V.sort === "class" ? className(r.class_id) : V.sort === "sci" ? className(sciOf(r))
    : V.sort === "grade" ? (r.entry_year == null ? null : -r.entry_year) : V.sort === "prev" ? r.prev_class ?? "" : V.sort === "home" ? staffName(r.homeroom_staff_id) : (r.scores[V.sort] ?? null);
  const sorted = () => [...all].sort((a, b) => blankLast(val(a), val(b), V.desc));
  const rows = ORD.fixed.includes(V.sort) ? sorted() : held(`${S.courseId}|${S.termId}|${ORD.n}`, all, sorted);
  const th = (k: string, label: string) => html`<th class=${k === "name" ? "sort fx" : "sort"} style=${k === "name" ? "left:0" : ""} @click=${() => { V.desc = V.sort === k ? !V.desc : !["name", "center", "class", "sci", "grade", "prev", "home"].includes(k); V.sort = k; ORD.n++; app.redraw(); }}>${label}${V.sort === k ? (V.desc ? " ▼" : " ▲") : ""}</th>`;
  const busy = (r: Enr, f: F) => (sendingCell(qk(r, f)) ? "saving" : "");
  const num = (r: Enr, i: number, f: F, c: number) => { const d = keep(r, f); return html`<td class="c ${busy(r, f)}"><input class="cin ro-num" type="number" step="0.5" min="0" aria-label=${`${nameOf(r)} ${F_KO[f]}`} aria-invalid=${heldInv(qk(r, f))}
    ?readonly=${!ed} data-gr=${i} data-gc=${c} .value=${live(d.v)} @input=${d.input} @blur=${d.blur} @keydown=${(e: KeyboardEvent) => gridMove(e, i, c)}
    @change=${(e: Event) => saveText(app, r, f, (e.target as HTMLInputElement).value)}></td>`; };
  const see = (e: Event, r: Enr, f: F, v: string) => seePick(e, qk(r, f), v, 0);
  const staff = (S.meta?.staff ?? []), sp = splitOn(), o = sp ? 1 : 0;
  const sciCell = (r: Enr, i: number) => { const k = qk(r, "sci_class_id"), v = heldRaw(k) ?? (r.sci_class_id == null ? "" : String(r.sci_class_id)); return html`<td class="c ${busy(r, "sci_class_id")}"><select class="sel" style=${BOX_SEL} aria-label=${`${nameOf(r)} 과학 반`} aria-invalid=${heldInv(k)} ?disabled=${!ed || r.class_id == null} title=${r.class_id == null ? "수학 반을 먼저 정하세요" : nothing} .value=${live(v)} data-gr=${i} data-gc=${1}
      @mousedown=${(e: Event) => see(e, r, "sci_class_id", v)} @blur=${leftPick} @keydown=${(e: KeyboardEvent) => { see(e, r, "sci_class_id", v); gridMove(e, i, 1); }} @change=${(e: Event) => pickSci(app, r, (e.target as HTMLSelectElement).value)}>
      <option value="" ?selected=${!v}>${SAME}</option>${classes(true).filter((c) => (c.active && c.id !== r.class_id) || c.id === r.sci_class_id).map((c) => html`<option value=${String(c.id)} ?selected=${String(c.id) === v}>${c.name}</option>`)}</select></td>`; };
  const body = html`${repeat(rows, (r) => r.student_id, (r, i) => { const n = keep(r, "note"), pv = keep(r, "prev_class"); const hq = heldRaw(qk(r, "homeroom_staff_id")), hi = hq === undefined && !!r.home_inh, hm = hq ?? (r.homeroom_staff_id ?? ""); const cls = heldRaw(qk(r, "class_id")) ?? (r.class_id == null ? "" : String(r.class_id)); return html`<tr class=${r.status === "left" ? "past" : ""}>
    <td class="fx c" style="left:0">${kidCol(r, toStudent && stuSees(app, r.center_id) ? stuHref(app.ws, "class", r.student_id) : null)}</td><td class="c">${cn(r.center_id) || "-"}</td><td class="c ro-sch" data-school>${r.school_name || "-"}</td><td class="c">${gradeOf(r.entry_year) || "-"}</td>
    <td class="c ${busy(r, "class_id")}"><select class="sel" style=${BOX_SEL} aria-label=${`${nameOf(r)} ${sp ? "수학 반" : "반"}`} aria-invalid=${heldInv(qk(r, "class_id"))} ?disabled=${!ed} .value=${live(cls)} data-gr=${i} data-gc=${0} @mousedown=${(e: Event) => see(e, r, "class_id", cls)} @blur=${leftPick} @keydown=${(e: KeyboardEvent) => { see(e, r, "class_id", cls); gridMove(e, i, 0); }}
      @change=${(e: Event) => pickClass(app, r, (e.target as HTMLSelectElement).value)}>
      <option value="" ?selected=${!cls}>${r.dropped ? "반 없음" : "미배정"}</option>${classes(true).filter((c) => c.active || c.id === r.class_id).map((c) => html`<option value=${String(c.id)} ?selected=${String(c.id) === cls}>${c.name}</option>`)}</select></td>${sp ? sciCell(r, i) : nothing}
    <td class="c ${busy(r, "prev_class")}"><input class="cin ro-prev" aria-label=${`${nameOf(r)} 지난 반`} aria-invalid=${heldInv(qk(r, "prev_class"))} ?readonly=${!ed} data-gr=${i} data-gc=${1 + o} .value=${live(pv.v)} @input=${pv.input} @blur=${pv.blur}
      @keydown=${(e: KeyboardEvent) => gridMove(e, i, 1 + o)} @change=${(e: Event) => saveText(app, r, "prev_class", (e.target as HTMLInputElement).value)}>${keptNote(qk(r, "prev_class"))}</td>
    ${SC.map(([k], j) => num(r, i, k, j + 2 + o))}<td class="tot" style="text-align:center">${r.scores.total == null ? "-" : nt(r.scores.total)}</td>
    <td class="c ${busy(r, "homeroom_staff_id")}"><select class="sel" style=${BOX_SEL} aria-label=${`${nameOf(r)} 담임`} title=${hi ? "앞 학기 담임을 이어받음" : nothing} aria-invalid=${heldInv(qk(r, "homeroom_staff_id"))} ?disabled=${!ed} .value=${live(hi ? INH : hm)} data-gr=${i} data-gc=${5 + o}
      @mousedown=${(e: Event) => see(e, r, "homeroom_staff_id", hm)} @blur=${leftPick} @keydown=${(e: KeyboardEvent) => { see(e, r, "homeroom_staff_id", hm); gridMove(e, i, 5 + o); }} @change=${(e: Event) => save(app, r, "homeroom_staff_id", (e.target as HTMLSelectElement).value, seenOf(r, "homeroom_staff_id"))}>
      ${hi ? inhOption(hm, true) : nothing}<option value="" ?selected=${!hi && !hm}>없음</option>${staff.filter((t) => t.active || t.id === hm).map((t) => html`<option value=${t.id} ?selected=${!hi && t.id === hm}>${t.name}</option>`)}</select></td>
    <td class="c ${busy(r, "note")}"><input class="cin" style="width:100%;text-align:left" aria-label=${`${nameOf(r)} 메모`} aria-invalid=${heldInv(qk(r, "note"))} ?readonly=${!ed} data-gr=${i} data-gc=${6 + o} .value=${live(n.v)} @focus=${noteLeft} @input=${(e: Event) => { n.input(e); noteLeft(e); }} @blur=${(e: Event) => { n.blur(); noteLeft(e, false); }}
      @keydown=${(e: KeyboardEvent) => gridMove(e, i, 6 + o)} @change=${(e: Event) => saveText(app, r, "note", (e.target as HTMLInputElement).value)}>${keptNote(qk(r, "note"))}</td>
    <td class="c ro-st">${r.dropped && r.status === "active" ? nothing : html`<span class="chip ${r.status === "active" ? "ok" : ""}" data-st=${r.status}>${ST_KO[r.status] ?? r.status}</span>`}${r.dropped ? html` <span class="note" data-dropped>${r.dropped}</span>` : nothing}${r.status === "left" && r.left_text ? html` <span class="note" data-left>${r.left_text.replace("그만둠 ", "")}</span>` : nothing}</td>
    ${ed ? html`<td class="c ro-mv ${r.status === "left" ? "ro-day" : ""}">${r.status !== "left" ? html`<button class="btn sm" aria-label=${`반 옮기기·쉬기: ${nameOf(r)}`} @click=${() => openMoves(app, r)}>옮기기·쉬기</button>` : html`<button class="btn sm" aria-label=${`${nameOf(r)} 그만둔 날 고치기`} @click=${() => openQuit(app, r, "day")}>날짜 고치기</button>`}</td><td class="c ro-out">${r.status === "left"
      ? html`<button class="btn sm" aria-label=${`${nameOf(r)} 다시 수강`} @click=${() => (r.left_on ? openQuit(app, r, "back") : save(app, r, "status", "active"))}>다시 수강</button>`
      : html`<button class="btn sm" aria-label=${`${nameOf(r)} 그만둠`} @click=${() => openQuit(app, r, "quit")}>그만둠</button>`}</td>` : nothing}
  </tr>`; })}`;
  return html`${hd()}
  <div class="content">
    ${classHomeroomLine(app)}
    ${kpis(S.roster.filter((r) => r.status !== "left"))}
    ${rows.length ? inputGrid({
      label: "학생·반편성 표", cls: `roster full${ed ? " ro-ed" : ""}`,
      head: html`<tr><th class="fx" style="left:0;border-bottom:0"></th>${[0, 1, 2, 3, 4, ...(sp ? [5] : [])].map(() => html`<th style="border-bottom:0"></th>`)}<th colspan="4">반편성 시험 점수</th>${["", "ro-left", "ro-st", ...(ed ? ["ro-mv", "ro-out"] : [])].map((c) => html`<th class=${c} style="border-bottom:0"></th>`)}</tr>
        <tr>${th("name", "학생")}${th("center", "센터")}<th>학교</th>${th("grade", "학년")}${th("class", sp ? "수학 반" : "반")}${sp ? th("sci", "과학 반") : nothing}${th("prev", "지난 반")}${SC.map(([k, n]) => th(k, n))}${th("total", "합계")}${th("home", "학생 담임")}<th class="ro-memo">메모</th><th class="c ro-st">상태</th>${ed ? html`<th class="c ro-mv"><span class="nw">반 옮기기·</span><wbr>쉬기</th><th class="c ro-out">그만둠</th>` : nothing}</tr>`,
      body,
    }) : html`<div class="card"><div class="empty">${act.length ? "조건에 맞는 학생이 없습니다. 조건 줄의 반 · 센터 · 검색을 바꿔 보세요." : S.roster.length ? "수강 중인 학생이 없습니다. 그만둔 학생은 조건 줄의 ‘그만둔 학생도 보기’로 봅니다." : `수강생이 없습니다. ${ed ? "‘+ 학생 넣기’로 학생 명부에서 고르세요." : ""}`}</div></div>`}
    ${stays ? html`<div class="note" role="status" data-testid="ro-stay" style="margin-top:8px">방금 반을 바꾼 학생 ${stays}명은 지금 고른 반과 달라도, 조건을 바꿀 때까지 표에 그대로 둡니다.</div>` : nothing}
    <div class="note" style="margin-top:8px">${ed ? "대수 · 기하 · 조합은 반편성 시험 점수입니다(합계는 자동 계산). 위 반 칸의 옮길 후보는 그 합계 차례로 뽑은 것이고 정해진 것이 아닙니다(맨 위 반은 아래로만 · 맨 아래 반은 위로만 · 가운데 반은 2명씩). 학년은 학생 명부의 입학 연도로 셉니다. Enter·화살표로 칸을 옮깁니다. 머리글을 누르면 정렬되고, 이름을 누르면 학생 요약이 옆에 열립니다." : "보기 전용입니다. 머리글을 누르면 정렬됩니다."}</div>
  </div>`;
}
