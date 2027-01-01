// 수업: 수강생(과정 × 학생) — 반 배정, 반편성 점수(대수·기하·조합 → 총점 자동)
// 수강 추가·반 이동·수강 빼기는 바뀐 내역을 남긴다(lib/class_log.ts — 학생 화면 '바뀐 내역'과 rosterHistory 가 읽음).
import type { Tx } from "../../lib/db.ts";
import { classNameOf, enrollHistory, enrollAddLogs, enrollLog, STATUS_KO } from "../../lib/class_log.ts";
import { defineAction } from "../../lib/registry.ts";
import { courseOf, refsOf, sameVer, ymdDate } from "../../lib/scope.ts";
import { sameNames, sameNumbers } from "../../lib/same_name.ts";
import { schoolNames } from "../../lib/school_names.ts";
import { fail, numVal, str, strIn, uuidIn } from "../../lib/util.ts";
import { resendOf } from "../../lib/resend.ts";
import { mineIn } from "./moves.ts";
import { liveStudents } from "../../lib/student_live.ts";
import { NOT_READY_0044, ready0044, staffOf } from "../../lib/class_homeroom.ts";
import { dropKidHome, homeCol, homeTermOf, inhCol, kidHome, ownKids, putKidHome, ready0057 } from "../../lib/class_term_home.ts";
import homeroom from "./homeroom.ts"; // 담임 탭 액션(항목 175) — handler.ts 를 바꾸지 않고 이 목록에 붙인다
import { type Change, logChanges, mustOwn, mustOwnMove, mustOwnTo, ownClasses, ownKid, pickedTerm, rosterLog, same, teacherScope } from "../../lib/class_change.ts";
import type { Me } from "../../lib/auth.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import { addMove, joinDateOk, joinFrom, movesOf, pausePeriods, ready0038 } from "../../lib/class_move.ts";
import { followed, followRecords, memberOf } from "../../lib/class_follow.ts";
import { droppedIn, dropTexts } from "../../lib/class_drop.ts";
import { backDay, lateCount, quitDay, quitMove, quitText, quitTexts, ready0061 } from "../../lib/class_quit.ts";
import { fixesOf, type MoveRow, quitOf } from "../../lib/class_on.ts";
import { kstToday } from "../../lib/week_score.ts";
import { ready0060, splitOn } from "../../lib/class_sci.ts";
import { NO_MATH, putSci, sciAfter, sciName } from "../../lib/class_sci_move.ts";

export const SCORE_KEYS = ["alg", "geo", "com"] as const;
const ROSTER_FIELDS = ["class_id", "status", "alg", "geo", "com", "note", "prev_class", "homeroom_staff_id"]; // 지난 반 · 담임(0044, 항목 175)
const BACK_NOTE = "다시 수강"; // 다시 수강하면서 열린 휴회를 닫은 복귀 줄의 메모
/** 아직 복귀하지 않은 휴회(없으면 null) */
const openPause = (ms: MoveRow[]) => { const p = pausePeriods(ms).at(-1); return p && !p.end ? p : null; };
const PAUSE_MSG = "휴회 중인 학생입니다. 복귀는 반편성의 [복귀]로 하세요(반 이동 기록에 남습니다).";
const SCORE_KO: Record<typeof SCORE_KEYS[number], string> = { alg: "대수", geo: "기하", com: "조합" };

/** 0044 칸 둘(없는 DB 면 빈 값) — 배포 순서가 어긋나도 반편성이 돌게 */
const cols0044 = (tx: Tx, ok: boolean) => ok ? tx`prev_class, homeroom_staff_id::text as homeroom_staff_id` : tx`''::text as prev_class, null::text as homeroom_staff_id`;

async function staffName(tx: Tx, id: unknown): Promise<string> {
  if (!id) return "";
  const [s] = await tx`select name from org.staff where id = ${String(id)}`;
  return s ? String(s.name) : "";
}

async function courseName(tx: Tx, id: number): Promise<string> {
  const [c] = await tx`select name from class.courses where id = ${id}`;
  return c ? String(c.name) : "";
}

/** [학생 넣기] 한 번에 넣는 수 */
const ADD_MAX = 1000;

/** term = 고른 학기: 담임은 그 학기 것(없으면 과정에 적힌 담임 — lib/class_term_home.ts) */
async function roster(tx: Tx, courseId: number, term?: number) {
  const r44 = await ready0044(tx), h57 = r44 && await ready0057(tx);
  const r38 = await ready0038(tx), split = await splitOn(tx, courseId), r60 = await ready0060(tx);
  const rows = await tx`
    select e.student_id, e.class_id::int as class_id,${split ? tx` e.sci_class_id::int as sci_class_id,` : tx``} e.scores, e.note, e.status, e.ver, ${r44 ? tx`e.prev_class, ${homeCol(tx, h57, term)} as homeroom_staff_id, ${inhCol(tx, h57, term)} as home_inh` : tx`''::text as prev_class, null::text as homeroom_staff_id, false as home_inh`},
           s.name, s.name_no, s.center_id::int as center_id, s.school_name, s.entry_year,
           ${r38 ? tx`exists (select 1 from class.class_moves m where m.course_id = e.course_id and m.student_id = e.student_id ${r60 ? tx`and m.track is null` : tx``})` : tx`false`} as moved
    from class.enrollments e join people.students s on s.id = e.student_id
    where e.course_id = ${courseId} order by s.name, s.name_no`;
  const gone = await dropTexts(tx, courseId); // 새 학기에서 빠진 학생: 그 줄에만 dropped(읽는 글)를 싣는다
  const out = gone.size ? await droppedIn(tx, courseId, term) : new Set<string>(); // drop_here = 고른 학기를 듣지 않음(담임 보기에서 뺌)
  for (const r of rows) { const g = gone.get(r.student_id as string); if (g) { r.dropped = g.text; if (out.has(r.student_id as string)) r.drop_here = true; } }
  const quits = await quitTexts(tx, courseId); // 날짜가 있는 그만둠: 그만둔 날(left_on)과 읽는 글(left_text)
  for (const r of rows) { const q = quits.get(r.student_id as string); if (q) Object.assign(r, { left_on: q.on, left_text: q.text }); }
  // join = 이력 없는 학생(moved 거짓)의 첫 반을 넣을 때 들어온 날을 묻는 학기의 시작일(물을 일이 없으면 null)
  return { ok: true, ...(split ? { split_sci: true } : {}), rows, join: await joinFrom(tx, courseId), same: await sameNames(tx, courseId), schools: await schoolNames(tx, courseId) };
}

function scores(raw: unknown): Record<string, number | null> {
  const src = (raw ?? {}) as Record<string, unknown>;
  const out: Record<string, number | null> = {};
  let sum = 0, any = false;
  for (const k of SCORE_KEYS) {
    const v = src[k] == null || src[k] === "" ? null : numVal(src[k], "점수가 올바르지 않습니다."); // 참·거짓·배열은 400(검수 낮음-3)
    if (v != null && (!Number.isFinite(v) || v < 0 || v > 1000)) fail("점수가 올바르지 않습니다.");
    out[k] = v;
    if (v != null) { sum += v; any = true; }
  }
  out.total = any ? Math.round(sum * 10) / 10 : null;
  return out;
}

/** rosterSave 의 본체(되돌리기 areas/class/log.ts 도 같은 길로 쓴다 — kind "undo"). access = 수업 영역 권한 */
//   key = 이 학생에게 들어간 내 저장의 열쇠(ver = 들어가며 남긴 판). 값을 고쳐 다시 보낸 것(fix)이면 그 판이 지금 판과 같을 때 다른 분이 바꾼 것이 아니다(sent).
//     이미 끝난 열쇠(fix 아님)면 쓰지 않는다 — 고쳐 저장한 것보다 늦게 닿은 첫 저장이 나중 것을 덮지 않게
export async function rosterWrite(tx: Tx, ws: string, me: Me, access: AreaAccess | null, body: Record<string, unknown>, kind: "edit" | "undo" = "edit", key: { fix: boolean; ver: number } | null = null) {
    const sent = key?.fix ? key.ver : null;
    const cid = await courseOf(tx, ws, body.course_id);
    const sid = uuidIn(body.student_id, "학생");
    const cellMode = "field" in body;
    // 들어온 날(반이 없던 학생의 첫 반 — 반 옮기기 창의 '이 날부터'). 안 보내면(처음부터 · 옛 길 · 되돌리기) 전과 같다
    const joined = kind === "edit" && cellMode && body.field === "class_id" && body.joined_on != null && body.joined_on !== "" ? ymdDate(body.joined_on) : null;
    const joinNote = joined ? strIn(body.note, 300, "메모는") : "";
    // 그만둔 날 · 다시 듣는 날(수강 상태를 바꿀 때 — 비면 오늘). 그날부터 반이 없거나 다시 반 학생이다(lib/class_quit.ts)
    const stDay = kind === "edit" && body.status_on != null && body.status_on !== "" ? ymdDate(body.status_on) : null;
    // 줄을 잠그고 읽는다(for update): 두 사람이 같은 ver 로 동시에 저장하면 뒤 사람은 앞 사람이 끝날 때까지 기다렸다가 바뀐 ver 를 읽어 409.
    // 잠금이 없으면 둘 다 옛 ver 를 읽고 통과해 뒤 저장이 앞 저장을 몰래 덮고, 바뀐 내역도 옛 값 기준으로 틀리게 남았다(검수 R8kP 높음-3, 덮어쓰기는 이 PR 전부터 있던 문제).
    const r44 = await ready0044(tx), split = await splitOn(tx, cid);
    const [e] = await tx`select ver, class_id::int as class_id,${split ? tx` sci_class_id::int as sci_class_id,` : tx``} status, scores, note, ${cols0044(tx, r44)} from class.enrollments where course_id = ${cid} and student_id = ${sid} for update`;
    if (!e) fail("이 과정의 수강생이 아닙니다.", 404, "not_found");
    // 담임은 고른 학기 것을 읽고 그 학기에만 쓴다(0057). 줄을 잠근 뒤 따로 읽는다 — 기다렸다 들어온 저장이 앞 저장의 담임을 보게
    const term = await pickedTerm(tx, cid, body.term_id), ht = r44 ? await homeTermOf(tx, term) : null;
    const base = (e.homeroom_staff_id ?? null) as string | null;
    if (ht != null) e.homeroom_staff_id = await kidHome(tx, ht, sid, base);
    const inherit = kind === "undo" && body.inherit === true && ht != null; // 그 학기에 처음 적은 담임을 되돌림 = 줄을 지워 다시 이어받게
    let own = ht != null && (await ownKids(tx, ht, [sid])).has(sid), pin = false; // own = 이 학기에 따로 적은 줄이 있음, pin = 이어받던 분을 이 학기 것으로 적음
    const sci0 = (e.sci_class_id ?? null) as number | null;
    let sci = sci0; // 과학 반(0060 — 켠 과정에서만). 빈 값 = 수학 반과 같음
    let v: { class_id: number | null; scores: Record<string, number | null>; note: string; status: string; prev_class: string; homeroom_staff_id: string | null };
    const old0 = (e.scores ?? {}) as Record<string, unknown>;
    const cur = { class_id: e.class_id as number | null, status: String(e.status), note: String(e.note ?? ""), alg: old0.alg ?? null, geo: old0.geo ?? null, com: old0.com ?? null,
      prev_class: String(e.prev_class ?? ""), homeroom_staff_id: (e.homeroom_staff_id ?? null) as string | null, ...(split ? { sci_class_id: sci0 } : {}) } as Record<string, unknown>;
    // 담당 강사는 맡은 반 학생과 미배정 학생만 고친다. 넣을 반은 어느 반이든(두 길 모두, mustOwnTo). 되돌리기는 undoWhy 가 이미 판정했다(자기가 다른 반에 넣은 학생도 되돌림)
    const sc = kind === "undo" ? null : await teacherScope(tx, ws, me, access, { course_id: cid, term_id: term });
    if (sc && cellMode && body.field === "class_id") await mustOwnMove(tx, sc, e.class_id);
    else if (sc && cellMode && split && body.field === "sci_class_id") await mustOwnMove(tx, sc, sci0 ?? e.class_id); // 과학 반은 지금 과학 반에 내 칸이 있는지로
    else if (sc) mustOwn(ownKid(sc, e.class_id));
    if (cellMode) {
      const f = str(body.field, 20);
      if (!ROSTER_FIELDS.includes(f) && !(split && f === "sci_class_id")) fail("반·수강 상태·반편성 점수·메모·지난 반·담임 칸만 고칠 수 있습니다.");
      if (!r44 && (f === "prev_class" || f === "homeroom_staff_id")) fail(NOT_READY_0044, 503, "not_ready");
      let val = f === "class_id" || f === "sci_class_id" ? (await refsOf(tx, ws, cid, { class_id: body.value })).class_id
        : f === "status" && kind === "undo" && body.value === "paused" && e.status === "left" ? (openPause(await movesOf(tx, cid, sid)) ? "paused" : "active") // 휴회한 채 그만둔 것을 되돌리면 다시 휴회 중
        : f === "status" ? (body.value === "left" ? "left" : body.value === "active" ? (e.status === "paused" ? fail(PAUSE_MSG) : "active") : fail("수강 상태는 active·left 입니다."))
        : f === "note" ? strIn(body.value, 500, "메모는", String(e.note ?? "")) : f === "prev_class" ? strIn(body.value, 20, "지난 반은", String(e.prev_class ?? ""))
        : f === "homeroom_staff_id" ? (inherit ? (await dropKidHome(tx, ht!, sid), own = true, await kidHome(tx, ht!, sid, base)) : await staffOf(tx, ws, body.value)) : scores({ [f]: body.value })[f];
      if (joined && (val == null || (e.class_id != null && !("from" in body)))) fail("들어온 날은 반이 없던 학생에게 반을 넣을 때만 적습니다.");
      if (sc && f === "class_id") mustOwnTo(e.class_id, val as number | null);
      if (f === "sci_class_id") {
        if (val != null && e.class_id == null) fail(NO_MATH, 400, "no_math");
        if (sc) mustOwnTo(sci0 ?? e.class_id, (val ?? e.class_id) as number | null);
        val = sciAfter(e.class_id, val as number | null); // 수학 반과 같으면 비움
        sci = val as number | null;
      }
      const resp = (x: Record<string, unknown>) => ({ ok: true, ver: e.ver as number, scores: scores(old0), value: cur[f] ?? null, ...x });
      pin = f === "homeroom_staff_id" && ht != null && !own && same(cur[f], val);
      if (key && !key.fix) { // 이미 그 값이거나(그대로 다시) 그 뒤로 바뀐 것이 없으면 지금 값으로 답하고, 바뀌었으면 알린다
        const on = f === "status" && e.status === "left" && await ready0061(tx) ? (await quitTexts(tx, cid, sid)).get(sid)?.on ?? null : null;
        const done = same(cur[f], val) && (f !== "status" || !stDay || (val === "left" ? on === stDay : await backDay(tx, me.email, { course_id: cid, student_id: sid }, stDay, false) == null));
        return resp(done || key.ver === Number(e.ver) ? { again: true, ...(on ? { left_on: on, left_text: quitText(on) } : {}) } : { conflict: true });
      }
      if (f === "status" && val === "left" && e.status === "left" && stDay && await ready0061(tx)) { // 이미 그만둔 학생: 그만둔 날만 고친다
        // 보던 값(from · from_on)과 다르면 — 그사이 다른 분이 그만둠으로 바꿨거나 날짜를 고쳤으면 — 그 날짜를 덮지 않는다
        const had = (await quitTexts(tx, cid, sid)).get(sid)?.on ?? null;
        if (had !== stDay && sent !== Number(e.ver) && (("from" in body && body.from !== "left") || ("from_on" in body && (body.from_on || null) !== had))) return resp({ conflict: true });
        const at = { course_id: cid, student_id: sid }, was0 = await memberOf(tx, cid, sid), old = await quitDay(tx, me.email, at, e.class_id as number | null, stDay);
        if (old === stDay) return resp({ left_on: stDay, left_text: quitText(stDay) });
        const [x] = await tx`update class.enrollments set ver = ver + 1, updated_at = now(), updated_by = ${me.email} where course_id = ${cid} and student_id = ${sid} returning ver`;
        await enrollLog(tx, me.email, ws, { what: "수강생 저장", course_id: cid, course: await courseName(tx, cid), student_id: sid, changes: { "그만둔 날": [old ?? "", stDay] } });
        const recs = followed(await followRecords(tx, ws, me.email, cid, sid, was0)), late = await lateCount(tx, at, stDay);
        return resp({ ver: x.ver, left_on: stDay, left_text: quitText(stDay), ...recs, ...(late ? { late } : {}) });
      }
      // 다시 수강의 답만 잃고 날짜를 고쳐 다시: 앞서 적은 다시 듣는 날을 고친다. 다른 분이 이미 다른 날로 다시 수강시켰으면 그 날짜를 덮지도, 됐다고 하지도 않는다
      if (f === "status" && val === "active" && e.status === "active" && body.from === "left" && stDay) {
        const at = { course_id: cid, student_id: sid }, was0 = await memberOf(tx, cid, sid), old = await backDay(tx, me.email, at, stDay, sent === Number(e.ver));
        if (old === false) return resp({ conflict: true });
        if (old == null) return resp({});
        const [x] = await tx`update class.enrollments set ver = ver + 1, updated_at = now(), updated_by = ${me.email} where course_id = ${cid} and student_id = ${sid} returning ver`;
        await enrollLog(tx, me.email, ws, { what: "수강생 저장", course_id: cid, course: await courseName(tx, cid), student_id: sid, changes: { "다시 듣는 날": [old, stDay] } });
        return resp({ ver: x.ver, ...followed(await followRecords(tx, ws, me.email, cid, sid, was0)) });
      }
      // 첫 반 넣기의 답만 잃고 반 · 날짜를 고쳐 다시: 이미 들어간 것을 알리고 다시 불러오게 한다(반이 있는 학생은 '반 옮기기'로 고친다)
      if (f === "class_id" && sent === Number(e.ver)) throw mineIn();
      if (same(cur[f], val) && !pin) return resp({});
      if ("from" in body && !same(cur[f], body.from)) return resp({ conflict: true });
      const next = { ...cur, [f]: val };
      v = { class_id: next.class_id as number | null, scores: scores({ alg: next.alg, geo: next.geo, com: next.com }), note: String(next.note), status: String(next.status),
        prev_class: String(next.prev_class), homeroom_staff_id: next.homeroom_staff_id as string | null };
      if (f === "class_id") sci = sciAfter(v.class_id, sci0);
    } else {
      sameVer(e.ver, body.ver);
      const r = await refsOf(tx, ws, cid, { class_id: body.class_id });
      if (sc && r.class_id !== e.class_id) mustOwnTo(e.class_id, r.class_id);
      // 휴회는 이 길로 켜고 끄지 않는다(이력이 남게 classPause 로) — 휴회 학생은 빼기(left)가 아니면 휴회 그대로
      v = { class_id: r.class_id, scores: scores(body.scores), note: strIn(body.note, 500, "메모는", String(e.note ?? "")), status: body.status === "left" ? "left" : e.status === "paused" ? "paused" : "active",
        prev_class: String(cur.prev_class), homeroom_staff_id: cur.homeroom_staff_id as string | null }; // 옛 길은 지난 반·담임을 보내지 않음 — 그대로
      sci = sciAfter(v.class_id, sci0);
    }
    // 숨긴 반: 새로 배정하거나, 그 반에서 '수강 중'으로 되돌리지 못한다(반 숨기기는 수강 중 학생이 없을 때만 되므로 그 상태를 지킨다)
    if (v.class_id != null && v.status !== "left" && (v.class_id !== e.class_id || e.status === "left")) {
      const [k] = await tx`select active from class.classes where id = ${v.class_id}`;
      if (!k.active) fail("숨긴 반에는 수강 중인 학생을 둘 수 없습니다. 설정에서 반을 '목록에 보이기'로 되살리거나 다른 반을 고르세요.", 400, "class_hidden");
    }
    if (sci != null && v.status !== "left" && (sci !== sci0 || e.status === "left") && !(await tx`select active from class.classes where id = ${sci}`)[0].active) {
      fail("숨긴 반에는 수강 중인 학생을 둘 수 없습니다. 설정에서 반을 '목록에 보이기'로 되살리거나 다른 반을 고르세요.", 400, "class_hidden");
    }
    const moved = v.class_id !== e.class_id || sci !== sci0, turned = moved || v.status !== e.status, was = turned ? await memberOf(tx, cid, sid) : null;
    const [x] = await tx`update class.enrollments set class_id = ${v.class_id}, scores = ${tx.json(v.scores)}, note = ${v.note}, status = ${v.status},
                                ${r44 ? tx`prev_class = ${v.prev_class}, homeroom_staff_id = ${ht != null ? base : v.homeroom_staff_id},` : tx``}
                                ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                         where course_id = ${cid} and student_id = ${sid} and ver = ${e.ver} returning ver`;
    if (!x) fail("다른 분이 먼저 고쳤습니다. 다시 불러온 뒤 해 주세요.", 409, "conflict"); // 잠금과 함께 두 번째 지킴
    if (ht != null && (pin || (e.homeroom_staff_id ?? null) !== v.homeroom_staff_id) && !inherit) await putKidHome(tx, ht, sid, v.homeroom_staff_id, me.email);
    // 반 이력(lib/class_move.ts): 반이 바뀌면 오늘 날짜 '기타' 한 줄(반이 없던 학생은 '입반'). 이력이 아직 없는 학생의 첫 반 정하기(빈 반 → 반)는
    // 학기 처음부터의 반으로 보고 줄을 남기지 않는다(이력이 없으면 어느 날이든 지금 반 — lib/class_on.ts). 들어온 날을 보냈으면 그 날짜로 '입반'(그 전 주는 셈에서 빠짐)
    // 날짜가 있는 그만둠(그만둔 채이거나 지금 다시 수강)이면 반 칸이 바뀌어도 여기서는 줄을 남기지 않는다 — 돌아갈 반일 뿐이고, 다시 수강할 때 quitMove 가 그 반으로 적는다
    const ms = v.class_id !== e.class_id ? await movesOf(tx, cid, sid) : [];
    if (v.class_id !== e.class_id && !(e.status === "left" && quitOf(ms))) {
      if (joined) {
        joinDateOk(await joinFrom(tx, cid), ms, joined);
        await addMove(tx, me.email, { course_id: cid, student_id: sid, on_date: joined, from_class: null, to_class: v.class_id, kind: "입반", note: joinNote });
      } else if (ms.length || e.class_id != null) {
        await addMove(tx, me.email, { course_id: cid, student_id: sid, on_date: kstToday(), from_class: e.class_id, to_class: v.class_id,
          kind: e.class_id == null ? "입반" : "기타", note: kind === "undo" ? "되돌리기" : "반편성 표에서 바꿈" });
      }
    }
    if (split) await putSci(tx, me.email, { course_id: cid, student_id: sid, on_date: joined ?? kstToday(), kind: "기타", note: kind === "undo" ? "되돌리기" : v.class_id !== e.class_id ? "수학 반과 같아 비움" : "반편성 표에서 바꿈" }, sci0, sci);
    const at = { course_id: cid, student_id: sid }, day = v.status !== e.status ? await quitMove(tx, me.email, at, { left: v.status === "left", cls: v.class_id, day: stDay, undo: kind === "undo" }) : null;
    const quit = v.status === "left" ? (await quitTexts(tx, cid, sid)).get(sid) : undefined, late = quit && day ? await lateCount(tx, at, quit.on) : 0;
    const follow = turned ? followed(await followRecords(tx, ws, me.email, cid, sid, was)) : {}; // 새 반이 된 날의 기록이 새 반을 따라간다(lib/class_follow.ts)
    // 휴회한 채 그만둔 학생을 다시 수강하면 열린 휴회도 오늘 복귀로 닫는다 — 안 닫으면 반편성은 '수강 중', 날짜로 보는 화면(주간 기록 · 석차)은 '휴회'로 갈린다
    if (e.status === "left" && v.status === "active") {
      const open = openPause(await movesOf(tx, cid, sid));
      if (open) {
        await addMove(tx, me.email, { course_id: cid, student_id: sid, on_date: day && day > open.start ? day : day ? open.start : kstToday(), from_class: v.class_id, to_class: v.class_id, kind: "복귀", note: BACK_NOTE });
      }
    }
    // 그 다시 수강을 되돌리면 함께 적었던 복귀 줄도 뺀다(남으면 앞의 그만둠까지 되돌렸을 때 휴회가 사라진다)
    if (kind === "undo" && e.status === "active" && v.status === "left") {
      const b = (await movesOf(tx, cid, sid)).filter((m) => m.kind === "휴회" || m.kind === "복귀").at(-1);
      if (b?.kind === "복귀" && b.note === BACK_NOTE) await tx`delete from class.class_moves where id = ${b.id}`;
    }
    // 바뀐 내역: 누가·언제·어느 과정에서·무엇을 무엇에서 무엇으로(반은 그때 이름). 바뀐 것이 없어도 한 줄 남긴다(전과 같음 — 실전특강 '처음 알려진 해'가 읽음)
    const changes: Record<string, [unknown, unknown]> = {};
    if (v.class_id !== e.class_id) changes["반"] = [await classNameOf(tx, e.class_id), await classNameOf(tx, v.class_id)];
    if (sci !== sci0) changes["과학 반"] = [await sciName(tx, sci0), await sciName(tx, sci)];
    if (joined && v.class_id !== e.class_id) changes["들어온 날"] = ["", joined];
    if (v.status !== e.status) changes["수강 상태"] = [STATUS_KO[e.status] ?? e.status, STATUS_KO[v.status]];
    if (day) changes[v.status === "left" ? "그만둔 날" : "다시 듣는 날"] = ["", day];
    const old = (e.scores ?? {}) as Record<string, unknown>;
    for (const k of SCORE_KEYS) if ((old[k] ?? null) !== v.scores[k]) changes[`반편성 ${SCORE_KO[k]}`] = [old[k] ?? null, v.scores[k]];
    if (String(e.note ?? "") !== v.note) changes["메모"] = [e.note ?? "", v.note];
    if (String(e.prev_class ?? "") !== v.prev_class) changes["지난 반"] = [e.prev_class ?? "", v.prev_class];
    if ((e.homeroom_staff_id ?? null) !== v.homeroom_staff_id) changes["담임"] = [await staffName(tx, e.homeroom_staff_id), await staffName(tx, v.homeroom_staff_id)];
    if (pin) changes["담임"] = [`${await staffName(tx, v.homeroom_staff_id) || "없음"}(이어받음)`, await staffName(tx, v.homeroom_staff_id) || "없음"];
    const what = v.status !== e.status ? (v.status === "left" ? "수강 빼기" : "다시 수강") : moved ? "반 이동" : "수강생 저장";
    await enrollLog(tx, me.email, ws, { what, course_id: cid, course: await courseName(tx, cid), student_id: sid, changes });
    await rosterLog(tx, ws, me.email, cid, sid, kind, cur, { class_id: v.class_id, status: v.status, note: v.note, prev_class: v.prev_class, homeroom_staff_id: v.homeroom_staff_id, ...v.scores, ...(split ? { sci_class_id: sci } : {}) }, ht, ht != null && !own);
    const f = str(body.field, 20);
    const out: Record<string, unknown> = { class_id: v.class_id, status: v.status, note: v.note, prev_class: v.prev_class, homeroom_staff_id: v.homeroom_staff_id, ...(split ? { sci_class_id: sci } : {}) };
    return { ok: true, ver: x.ver, scores: v.scores, ...follow, ...(quit ? { left_on: quit.on, left_text: quit.text } : {}), ...(late ? { late } : {}), ...(split ? { sci_class_id: sci } : {}), ...(cellMode ? { value: f in out ? out[f] : v.scores[f] } : {}) };
}

export default [
  /** 수강생 목록. own = 담당 강사의 맡은 반 번호(맡지 않은 반에 넣기 전에 화면이 물음), 가리지 않는 계정은 null */
  defineAction({
    name: "rosterList", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body, me, access }) => {
      const cid = await courseOf(tx, ws, body.course_id);
      const term = await pickedTerm(tx, cid, body.term_id);
      return { ...(await roster(tx, cid, term)), own: await ownClasses(tx, ws, me, access, cid, term) };
    },
  }),

  /** 과정 하나의 수강 바뀐 내역(학생·반편성 화면용): 수강 추가·반 이동·수강 빼기·다시 수강·점수·메모. 최근 200줄. 사람 = 계정 이름(이메일 안 보냄)
   *  moves = 반 이력(class.class_moves, 날짜 차례 전부 — 짜임 부록 A6 의 Move + 학생 번호·이름). 반 이름은 화면이 반 목록에서 찾는다 */
  defineAction({
    name: "rosterHistory", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const cid = await courseOf(tx, ws, body.course_id);
      const split = await splitOn(tx, cid), r60 = await ready0060(tx);
      const moves = await tx`select m.id::int as id,${split ? tx` coalesce(m.track, '') as track,` : tx``} m.student_id::text as student_id, s.name, s.name_no, m.on_date::text as on_date,
                                    m.from_class::int as from_class, m.to_class::int as to_class, m.kind, m.note, coalesce(u.name, '') as by, m.updated_at as at
                             from class.class_moves m join people.students s on s.id = m.student_id left join core.users u on u.email = m.updated_by
                             where m.course_id = ${cid} ${r60 && !split ? tx`and m.track is null` : tx``} order by m.on_date, m.id`;
      // fixes = 바로잡음 줄이 바로잡은 줄 번호(학생마다, lib/class_on.ts fixesOf)
      const fx = new Map<number, number>();
      const by = new Map<string, MoveRow[]>(); // 학생 × 구분(지금 반 · 과학 반)
      for (const m of moves) { const k = `${m.student_id}|${m.track ?? ""}`; by.set(k, [...(by.get(k) ?? []), m as unknown as MoveRow]); }
      for (const L of by.values()) for (const [a, b] of fixesOf(L)) fx.set(a, b);
      return { ok: true, rows: await enrollHistory(tx, ws, { course_id: cid }), moves: moves.map((m) => ({ ...m, fixes: fx.get(m.id as number) ?? null })) };
    },
  }),

  /** 아직 이 과정에 없는 학생(명부에서 골라 넣기). 이름 차례로 앞 100명만 보내고, 찾은 학생이 모두 몇 명인지(total)를 함께 보내 화면이 잘렸다고 알린다 */
  defineAction({
    name: "rosterCandidates", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body }) => {
      const cid = await courseOf(tx, ws, body.course_id);
      const q = str(body.q, 40);
      const rows = await tx`select id, name, name_no, center_id::int as center_id, school_name, (count(*) over ())::int as n from people.students s
                            where workspace_id = ${ws} and status = 'active' and (${q} = '' or name like ${"%" + q + "%"} or school_name like ${"%" + q + "%"})
                              and not exists (select 1 from class.enrollments e where e.course_id = ${cid} and e.student_id = s.id)
                            order by name limit 100`;
      const nos = await sameNumbers(tx, rows.map((r) => r.id as string));
      return { ok: true, rows: rows.map(({ n: _n, ...r }) => ({ ...r, same_no: nos[r.id as string] ?? 0 })), total: (rows[0]?.n as number | undefined) ?? 0 };
    },
  }),

  defineAction({
    name: "rosterAdd", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const cid = await courseOf(tx, ws, body.course_id);
      // 한 번에 ADD_MAX 명까지. 넘은 학생은 말없이 버리지 않고 rest 로 알려 화면이 고른 표시를 남긴다(틀107)
      const all = [...new Set((Array.isArray(body.student_ids) ? body.student_ids : []).map((x) => uuidIn(x, "학생")))], ids = all.slice(0, ADD_MAX);
      if (!ids.length) fail("학생을 고르세요.");
      await liveStudents(tx, ws, ids); // 이 작업공간 학생 + 보관한 학생은 막음(줄 잠금 — 보관과 차례를 정함)
      const added = await tx`insert into class.enrollments (course_id, student_id, updated_by)
               select ${cid}, unnest(${ids}::uuid[]), ${me.email} on conflict do nothing returning student_id::text as sid`;
      // 바뀐 내역: 실제로 들어간 학생마다 한 줄(이미 있던 학생은 남기지 않음). 과정 이름은 그때 이름
      const course = await courseName(tx, cid);
      await enrollAddLogs(tx, me.email, ws, cid, course, added.map((a) => a.sid as string));
      await logChanges(tx, ws, me.email, added.map((a): Change => ({ course_id: cid, target: "roster", kind: "add", field: "", student_id: a.sid as string, before: null, after: course, label: course })));
      return { ...(await roster(tx, cid, await pickedTerm(tx, cid, body.term_id))), added: added.length, rest: all.slice(ADD_MAX) };
    },
  }),

  /** 한 학생 저장: 반·점수·메모·상태. 총점은 서버가 계산.
   *  두 가지 길:
   *   (옛 화면) 줄 전체 + ver — 그대로(응답 { ok, ver, scores }, 다른 칸을 동시에 고쳐도 409 conflict).
   *   (새 화면, 서버 바탕 5 S1) field(class_id·status·alg·geo·com·note) + value + from — 그 칸만 비교·저장. 줄 ver 는 보지 않는다(같은 학생의 다른 칸은 서로 막지 않음).
   *     저장됨 { ok, ver, scores, value } · 이미 그 값 { …같음 } · 그사이 다른 분이 바꿈 → 쓰지 않고 200 { ok, conflict: true, value(지금 값), ver, scores }.
   *     반이 없던 학생의 첫 반에는 joined_on(들어온 날 — 그 학기 시작일부터 오늘까지)과 note 를 함께 보낼 수 있다 → 그 날짜로 '입반' 한 줄. 안 보내면 학기 처음부터.
   *     수학 반과 과학 반을 따로 두는 과정(0060)은 field: sci_class_id(빈 값 = 수학 반과 같음) — 수학 반과 같은 반을 보내면 비운 값으로 돌려준다. 응답마다 sci_class_id 를 더한다.
   *   담당 강사(편집까지 + 강사 연결 + 이 과정에 맡은 칸)는 두 길 모두 맡은 반 학생과 미배정 학생만 고친다(403 not_mine).
   *   넣을 반은 맡지 않은 반이어도 된다 — 화면이 넣기 전에 한 번 묻는다(원장님 결정 12-29). */
  defineAction({
    name: "rosterSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const rs = await resendOf(tx, ws, "rosterSave", body.client_key, me.email, body.was_keys);
      const r = await rosterWrite(tx, ws, me, access, body, "edit", rs.had != null && rs.had === body.student_id ? rs : null);
      if (!("conflict" in r)) await rs.keep(String(body.student_id), Number(r.ver));
      return r;
    },
  }),
  ...homeroom,
];
