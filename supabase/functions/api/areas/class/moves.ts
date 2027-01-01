// 실전특강 반편성: 반 옮기기(classMove) · 휴회·복귀(classPause) — 반 이력(class.class_moves)에 한 줄씩 남긴다(짜임 문서 5·6절 · 부록 A6).
// enrollments.class_id·status 는 늘 '지금'. 날짜별 반·휴회는 이력으로 정한다(lib/class_on.ts). 날짜 규칙은 lib/class_move.ts.
// 같이 쓰기: 수강 줄을 잠그고(for update) from_ver 를 본다 — 다르면 쓰지 않고 200 { ok, conflict: true, 지금 값 }.
// 바뀐 내역: 학생 화면·rosterHistory 가 읽는 기록(lib/class_log.ts)에도 한 줄(되돌리기 대상은 아님 — 고칠 때는 다시 옮긴다).
import type { Tx } from "../../lib/db.ts";
import { classNameOf, enrollLog } from "../../lib/class_log.ts";
import { addMove, joinFrom, type MoveKind, movesOf, moveDateOk, pausePeriods } from "../../lib/class_move.ts";
import { followed, followRecords, memberOf } from "../../lib/class_follow.ts";
import { fixesOf, lastTurn, type MoveRow, quitOf } from "../../lib/class_on.ts";
import { quitText } from "../../lib/class_quit.ts";
import { SCI, splitOn } from "../../lib/class_sci.ts";
import { keepSci, moveSci, NOT_SPLIT, openClass, putSci, sciAfter, sciBack, sciName } from "../../lib/class_sci_move.ts";
import { mustOwn, mustOwnMove, mustOwnTo, ownClasses, pickedTerm, teacherScope } from "../../lib/class_change.ts";
import { defineAction } from "../../lib/registry.ts";
import { courseOf, refsOf, ymdDate } from "../../lib/scope.ts";
import { kstToday } from "../../lib/week_score.ts";
import { type Resend, resendOf } from "../../lib/resend.ts";
import { Fail, fail, numIn, strIn, uuidIn } from "../../lib/util.ts";

/** 무엇을 옮기나(수학 반과 과학 반을 따로 두는 과정 — 0060) */
const WHAT = ["math", "sci", "both"] as const;
/** 과학 반 이력을 섞어 날짜 차례로. track = 화면이 어느 쪽 줄인지 가림 */
export const withSci = (moves: MoveRow[], sci: MoveRow[]) => [...moves.map((m) => ({ ...m, track: "" })), ...sci.map((m) => ({ ...m, track: SCI }))].sort((a, b) => a.on_date.localeCompare(b.on_date) || a.id - b.id);

const MOVE_KO: MoveKind[] = ["승급", "하락", "기타", "바로잡음"];

/** 답만 잃고 다시 보낸 것(항목 128): 반 옮기기와 휴회는 같은 수강 줄의 판을 올리므로 열쇠를 함께 쓴다. 저장이 끝나면 열쇠에 그 판을 남긴다 */
type Done = { ver: number } & Record<string, unknown>;
async function once(tx: Tx, ws: string, email: string, body: Record<string, unknown>, run: (rs: Resend) => Promise<Done>): Promise<Done> {
  const rs = await resendOf(tx, ws, "classMove", body.client_key, email, body.was_keys), r = await run(rs);
  if (!("conflict" in r)) await rs.keep(String(body.student_id), r.ver);
  return r;
}
/** 답을 못 받은 내 앞 저장이 이미 들어갔다는 거절 */
export const mineIn = () => new Fail("앞서 보낸 것이 이미 들어갔습니다. 다시 불러왔으니 아래 내역을 확인하고, 고칠 것이 있으면 다시 하세요.", 409, "conflict", { sent_changed: true });
/** 화면이 본 판과 지금 판이 다를 때의 답. 지금 판이 내 앞 저장이 남긴 그대로면 다른 분이 바꾼 것이 아니다:
 *  같은 것을 다시 보냈으면 이미 끝난 것(again), 고쳐서 다시 보냈으면 앞 것이 들어갔다고 알린다(409 sent_changed — 화면이 '저장됐는지 알 수 없습니다' 줄을 거둔다. 고칠 것은 새로 읽은 내역을 보고 다시) */
const stale = (b: Awaited<ReturnType<typeof begin>>, rs: Resend) => {
  const now = { ok: true, ver: b.cur.ver, class_id: b.cur.class_id, status: b.cur.status, ...(b.split ? { sci_class_id: b.cur.sci_class_id } : {}) }, mine = rs.had === b.sid && rs.ver === b.cur.ver;
  if (mine && rs.fix) throw mineIn();
  return mine ? { ...now, again: true } : { ...now, conflict: true };
};

/** 공통 앞부분: 과정·학생·날짜·메모·잠근 수강 줄. 그만둔 학생은 막는다 */
async function begin(tx: Tx, ws: string, body: Record<string, unknown>) {
  const cid = await courseOf(tx, ws, body.course_id);
  const sid = uuidIn(body.student_id, "학생");
  const date = body.on_date == null || body.on_date === "" ? kstToday() : ymdDate(body.on_date);
  const note = strIn(body.note, 300, "메모는");
  const fromVer = numIn(body.from_ver, "from_ver", 0);
  const split = await splitOn(tx, cid);
  const [e] = await tx`select ver::int as ver, class_id::int as class_id, status${split ? tx`, sci_class_id::int as sci_class_id` : tx``} from class.enrollments where course_id = ${cid} and student_id = ${sid} for update`;
  if (!e) fail("이 과정의 수강생이 아닙니다.", 404, "not_found");
  if (e.status === "left") fail("수강을 뺀 학생입니다. 반편성 표에서 다시 수강으로 바꾼 뒤 하세요.");
  const cur = { ver: e.ver as number, class_id: e.class_id as number | null, status: String(e.status), sci_class_id: (e.sci_class_id ?? null) as number | null };
  return { split, cid, sid, date, note, fromVer, cur, term: await pickedTerm(tx, cid, body.term_id), course: (await tx`select name from class.courses where id = ${cid}`)[0]?.name as string ?? "" };
}

export default [
  /** 반 옮기기: { course_id, student_id, to_class, on_date(기본 오늘), kind 승급|하락|기타|바로잡음, note, from_ver } → { ok, ver, class_id, move }.
   *  반이 없던 학생이면 종류는 '입반'(그날부터 그 반). 담당 강사는 맡은 반 학생과 미배정 학생만, 어느 반으로나(rosterSave 와 같음 — 맡지 않은 반이면 화면이 먼저 물음). 숨긴 반으로는 못 옮김.
   *  바로잡음(잘못 옮김 바로잡음, 0040): 바로 앞 반 이동 줄만, 그 줄의 옛 반으로(to_class 는 비워도 됨). 두 줄 모두 없던 것으로 셈(lib/class_on.ts liveMoves).
   *  응답 move.fixes = 바로잡은 줄 번호.
   *  지난 날짜로 옮기면 그날부터의 기록이 새 반을 따라간다(lib/class_follow.ts): 응답 records = { moved, kept(새 반에 그날 수업이 없어 옛 반에 둠), clash(값이 부딪혀 새 반 것을 남긴 칸) } — 없으면 안 실음.
   *  수학 반과 과학 반을 따로 두는 과정(0060)은 what = math(수학 반만 — 과학 반 칸이 비어 있었으면 옛 반을 과학 반에 적음) · sci(과학 반만) · both(둘 다 — 과학 반 칸을 비움).
   *  안 보내면 과학 반 칸이 빈 학생은 따라가고 값이 있으면 그대로. 응답에 sci_class_id · sci_move 를 더한다 */
  defineAction({
    name: "classMove", who: { area: "class", need: "editor" },
    run: ({ tx, ws, body, me, access }) => once(tx, ws, me.email, body, async (rs): Promise<Done> => {
      const kind = body.kind as MoveKind;
      if (!MOVE_KO.includes(kind)) fail("종류는 승급·하락·기타·바로잡음 중 하나입니다.");
      const what = body.what == null || body.what === "" ? null : body.what as typeof WHAT[number];
      if (what != null && !WHAT.includes(what)) fail("무엇을 옮길지는 수학 반 · 과학 반 · 둘 다 가운데 하나입니다.");
      const b = await begin(tx, ws, body);
      if (what === "sci" && !b.split) fail(NOT_SPLIT, 400, "not_split");
      if (b.fromVer !== b.cur.ver) return stale(b, rs);
      const both = b.split && what === "both", up = async () => (await tx`update class.enrollments set ver = ver + 1, updated_at = now(), updated_by = ${me.email} where course_id = ${b.cid} and student_id = ${b.sid} returning ver::int as ver`)[0].ver as number;
      const was = await memberOf(tx, b.cid, b.sid), follow = async () => followed(await followRecords(tx, ws, me.email, b.cid, b.sid, was));
      if (both && kind === "바로잡음") fail("바로잡음은 수학 반이나 과학 반 가운데 하나만 됩니다.", 400, "no_fix");
      if (what === "sci") {
        const s = await moveSci(tx, ws, me.email, await teacherScope(tx, ws, me, access, { course_id: b.cid, term_id: b.term }), b.course, b, kind, body.to_class);
        return { ok: true, ver: await up(), class_id: b.cur.class_id, sci_class_id: s.sci, move: null, sci_move: s.move, ...(await follow()) };
      }
      const moves = await movesOf(tx, b.cid, b.sid);
      let fixes: number | null = null;
      if (kind === "바로잡음") {
        const last = lastTurn(moves);
        if (!last) return fail("바로잡을 반 이동이 없습니다.", 400, "no_fix");
        if (last.from_class == null) fail("반이 없던 학생의 입반은 바로잡을 수 없습니다. 반편성 표에서 반을 비우세요.", 400, "no_fix");
        if (last.to_class !== b.cur.class_id) fail("지금 반이 마지막 반 이동과 다릅니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
        if (body.to_class != null && body.to_class !== "" && Number(body.to_class) !== last.from_class) fail("바로잡음은 바로 앞 반 이동의 옛 반으로만 됩니다.", 400, "no_fix");
        fixes = last.id;
      }
      if (kind !== "바로잡음" && (body.to_class == null || body.to_class === "")) fail("옮길 반을 고르세요.");
      const to = fixes != null ? moves.find((m) => m.id === fixes)!.from_class as number : (await refsOf(tx, ws, b.cid, { class_id: body.to_class })).class_id as number;
      const only = both && to === b.cur.class_id && b.cur.sci_class_id != null; // 둘 다 이 반으로 — 수학 반은 이미 그 반이라 과학 반만 바뀐다
      if (only) {
        const s = await moveSci(tx, ws, me.email, await teacherScope(tx, ws, me, access, { course_id: b.cid, term_id: b.term }), b.course, b, kind, to);
        return { ok: true, ver: await up(), class_id: to, sci_class_id: s.sci, move: null, sci_move: s.move, ...(await follow()) };
      }
      if (to === b.cur.class_id) fail("이미 그 반입니다.");
      const sc = await teacherScope(tx, ws, me, access, { course_id: b.cid, term_id: b.term });
      if (sc) { // 표의 반 칸(rosterSave)과 같은 규칙 + 자기가 다른 반으로 잘못 옮긴 것은 스스로 바로잡는다
        const mine = fixes != null && (await tx`select 1 from class.class_moves where id = ${fixes} and updated_by = ${me.email}`).length > 0;
        if (!mine) await mustOwnMove(tx, sc, b.cur.class_id);
        mustOwnTo(b.cur.class_id, to);
        if (both && b.cur.sci_class_id != null) await mustOwnMove(tx, sc, b.cur.sci_class_id);
      }
      await openClass(tx, to);
      const k2: MoveKind = b.cur.class_id == null && fixes == null ? "입반" : kind; // 반을 비운 줄(새 학기에서 빠짐)을 바로잡으면 그 줄도 없던 것이 되게 '바로잡음' 그대로
      moveDateOk(moves, k2, b.date);
      if (both) moveDateOk(await movesOf(tx, b.cid, b.sid, true), k2, b.date); // 과학 반을 이미 그 뒤에 옮겼으면 '둘 다 그날부터'가 되지 않으므로 막는다(과학 반만 옮길 때와 같은 규칙)
      const move = await addMove(tx, me.email, { course_id: b.cid, student_id: b.sid, on_date: b.date, from_class: b.cur.class_id, to_class: to, kind: k2, note: b.note });
      const [x] = await tx`update class.enrollments set class_id = ${to}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                           where course_id = ${b.cid} and student_id = ${b.sid} returning ver::int as ver`;
      // 과학 반: 수학 반만 옮기면 옛 반에 남긴다(칸이 비어 있던 학생 — 되돌리는 바로잡음은 빼고), 둘 다면 비운다, 그 밖에는 그대로(같아지면 비움).
      // 이미 따로인 학생은 옮긴 날과 과학 반 이력 사이의 날도 옛 반에 남긴다(keepSci)
      const sci0 = b.cur.sci_class_id, at = { course_id: b.cid, student_id: b.sid, on_date: b.date, kind: k2 === "입반" || k2 === "바로잡음" ? "기타" as const : k2, note: b.note };
      const old = b.split && !both && kind !== "바로잡음" && (what === "math" || sci0 != null) ? b.cur.class_id : null, kept = old != null ? await keepSci(tx, me.email, at, old) : [];
      const now = sci0 ?? old, undone = b.split && fixes != null ? await sciBack(tx, me.email, at, { id: fixes, to_class: b.cur.class_id }, to) : null, sci = undone ? undone.to_class : both ? null : sciAfter(to, now);
      if (sci0 == null && now != null) await tx`update class.enrollments set sci_class_id = ${now} where course_id = ${b.cid} and student_id = ${b.sid}`;
      const sci_move = undone ?? (b.split ? await putSci(tx, me.email, at, now, sci) ?? (sci0 == null ? kept.at(-1) ?? null : null) : null);
      await enrollLog(tx, me.email, ws, { what: "반 이동", course_id: b.cid, course: b.course, student_id: b.sid,
        changes: { 반: [await classNameOf(tx, b.cur.class_id), await classNameOf(tx, to)], ...(sci_move ? { "과학 반": [await sciName(tx, sci0), await sciName(tx, sci)] } : {}), "날짜·종류": ["", `${b.date} ${k2}`] } });
      return { ok: true, ver: x.ver, class_id: to, move: { ...move, fixes }, ...(b.split ? { sci_class_id: sci, sci_move } : {}), ...(await follow()) };
    }),
  }),

  /** 휴회·복귀: { course_id, student_id, paused, on_date(기본 오늘), note, from_ver } → { ok, ver, status, move }.
   *  휴회 학생은 명단·석차에 남는다(D9). 반은 그대로(이력 줄의 옛 반·새 반 = 지금 반) */
  defineAction({
    name: "classPause", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      if (typeof body.paused !== "boolean") fail("휴회인지 복귀인지 고르세요.");
      const b = await begin(tx, ws, body);
      if (b.fromVer !== b.cur.ver) return { ok: true, conflict: true, ver: b.cur.ver, class_id: b.cur.class_id, status: b.cur.status };
      const kind: MoveKind = body.paused ? "휴회" : "복귀";
      if (body.paused && b.cur.status === "paused") fail("이미 휴회 중입니다.");
      if (!body.paused && b.cur.status !== "paused") fail("휴회 중인 학생이 아닙니다.");
      const sc = await teacherScope(tx, ws, me, access, { course_id: b.cid, term_id: b.term });
      if (sc) mustOwn(b.cur.class_id != null && sc.classes.has(b.cur.class_id));
      moveDateOk(await movesOf(tx, b.cid, b.sid), kind, b.date);
      const move = await addMove(tx, me.email, { course_id: b.cid, student_id: b.sid, on_date: b.date, from_class: b.cur.class_id, to_class: b.cur.class_id, kind, note: b.note });
      const status = body.paused ? "paused" : "active";
      const [x] = await tx`update class.enrollments set status = ${status}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                           where course_id = ${b.cid} and student_id = ${b.sid} returning ver::int as ver`;
      await enrollLog(tx, me.email, ws, { what: kind, course_id: b.cid, course: b.course, student_id: b.sid,
        changes: { "수강 상태": body.paused ? ["수강 중", "휴회"] : ["휴회", "수강 중"], 날짜: ["", b.date] } });
      return { ok: true, ver: x.ver, status, move };
    },
  }),

  /** 반 옮기기 · 휴회 창(화면 shared 창 하나 — 학생·반편성 · 학생 한 명 실전특강 탭)이 여는 때 읽기: { course_id, student_id } →
   *  { ok, course, ver, class_id, status, classes(이 과정 반 — 숨긴 반은 active false), moves(반 이력 전부, 날짜 차례), fixes([바로잡음 줄, 바로잡은 줄]), periods(휴회 기간), own(담당 강사의 맡은 반 번호 | null — rosterList 와 같음),
   *    수학 반과 과학 반을 따로 두는 과정이면 split_sci · sci_class_id 와 과학 반 이력(moves 의 track = '과학')도,
   *    join(반도 이력도 없는 학생의 들어온 날을 물을 학기의 시작일 | null — 묻지 않음) } */
  defineAction({
    name: "classHistory", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body, me, access }) => {
      const cid = await courseOf(tx, ws, body.course_id);
      const sid = uuidIn(body.student_id, "학생");
      const split = await splitOn(tx, cid);
      const [e] = await tx`select ver::int as ver, class_id::int as class_id, status${split ? tx`, sci_class_id::int as sci_class_id` : tx``} from class.enrollments where course_id = ${cid} and student_id = ${sid}`;
      if (!e) fail("이 과정의 수강생이 아닙니다.", 404, "not_found");
      const [c] = await tx`select name from class.courses where id = ${cid}`;
      const classes = await tx`select id::int as id, name, active from class.classes where course_id = ${cid} order by sort nulls last, name`;
      const moves = await movesOf(tx, cid, sid), sci = split ? await movesOf(tx, cid, sid, true) : [];
      return { ok: true, course: String(c?.name ?? ""), ver: e.ver, class_id: e.class_id, status: e.status, classes, moves: split ? withSci(moves, sci) : moves, fixes: [...fixesOf(moves), ...fixesOf(sci)], ...(split ? { split_sci: true, sci_class_id: e.sci_class_id } : {}), periods: pausePeriods(moves), ...(e.status === "left" && quitOf(moves) ? { left_text: quitText(quitOf(moves)!.on_date) } : {}), join: e.class_id == null && !moves.length ? await joinFrom(tx, cid) : null, own: await ownClasses(tx, ws, me, access, cid, await pickedTerm(tx, cid, body.term_id)) };
    },
  }),

  /** 휴회 넣기 · 고치기 · 거두기(잘못 넣은 휴회): { course_id, student_id, id(고칠 휴회 줄 — 비면 새 휴회), start, end(복귀 날 — 비면 아직 휴회 중), note, drop(거두기), from_ver }
   *  → { ok, ver, status, periods } | { ok, conflict, ver, class_id, status }.
   *  휴회 기간 = start 부터 end 전날까지(복귀 날부터 다시 셈). 날짜는 오늘까지(classPause 와 같음) · end 는 start 뒤 · 다른 휴회 기간과 겹치거나 붙으면 막는다(붙이려면 그 기간을 고친다).
   *  고치기 · 거두기는 반 이력의 그 휴회 · 복귀 줄을 고치거나 지운다(줄을 더 쌓지 않음 — 날짜마다 휴회인지가 바로 맞게). 옛 기간은 바뀐 내역에 남긴다.
   *  수강 상태(paused/active)는 고친 뒤 마지막 기간이 열려 있는지로 다시 정한다 */
  defineAction({
    name: "classPauseSet", who: { area: "class", need: "editor" },
    run: ({ tx, ws, body, me, access }) => once(tx, ws, me.email, body, async (rs): Promise<Done> => {
      const b = await begin(tx, ws, body);
      if (b.fromVer !== b.cur.ver) return stale(b, rs);
      const sc = await teacherScope(tx, ws, me, access, { course_id: b.cid, term_id: b.term });
      if (sc) mustOwn(b.cur.class_id != null && sc.classes.has(b.cur.class_id));
      const periods = pausePeriods(await movesOf(tx, b.cid, b.sid));
      const id = body.id == null || body.id === "" ? null : numIn(body.id, "휴회", 1);
      const target = id == null ? null : periods.find((p) => p.id === id) ?? fail("고칠 휴회가 없습니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
      const span = (p: { start: string; end: string | null } | null) => (p ? `${p.start} ~ ${p.end ? `${p.end} 복귀` : "복귀 전"}` : "");
      let after: { start: string; end: string | null } | null = null;
      if (body.drop === true) {
        if (!target) fail("거둘 휴회를 고르세요.");
        await tx`delete from class.class_moves where id = any(${[target!.id, ...(target!.endId != null ? [target!.endId] : [])]}) and course_id = ${b.cid} and student_id = ${b.sid}`;
      } else {
        const start = ymdDate(body.start, target?.start);
        const end = body.end == null || body.end === "" ? null : ymdDate(body.end, target?.end);
        const today = kstToday();
        if (start > today || (end != null && end > today)) fail("오늘 뒤 날짜로는 적을 수 없습니다. 복귀 날이 아직 오지 않았으면 비워 두고 그날 복귀를 넣으세요.");
        if (end != null && end <= start) fail("복귀 날은 휴회 시작 날 뒤여야 합니다.");
        const BIG = "9999-12-31";
        for (const o of periods) {
          if (o.id === target?.id) continue;
          if (start <= (o.end ?? BIG) && o.start <= (end ?? BIG)) fail(`다른 휴회 기간(${span(o)})과 겹치거나 붙습니다. 그 기간을 고치거나 날짜를 바꾸세요.`, 400, "pause_overlap");
        }
        after = { start, end };
        if (target) {
          await tx`update class.class_moves set on_date = ${start}, note = ${b.note}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${target.id}`;
          if (end != null && target.endId != null) await tx`update class.class_moves set on_date = ${end}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${target.endId}`;
          else if (end != null) await addMove(tx, me.email, { course_id: b.cid, student_id: b.sid, on_date: end, from_class: b.cur.class_id, to_class: b.cur.class_id, kind: "복귀", note: "" });
          else if (target.endId != null) await tx`delete from class.class_moves where id = ${target.endId}`;
        } else {
          await addMove(tx, me.email, { course_id: b.cid, student_id: b.sid, on_date: start, from_class: b.cur.class_id, to_class: b.cur.class_id, kind: "휴회", note: b.note });
          if (end != null) await addMove(tx, me.email, { course_id: b.cid, student_id: b.sid, on_date: end, from_class: b.cur.class_id, to_class: b.cur.class_id, kind: "복귀", note: "" });
        }
      }
      const now = pausePeriods(await movesOf(tx, b.cid, b.sid));
      const status = now.length && now.at(-1)!.end == null ? "paused" : "active";
      const [x] = await tx`update class.enrollments set status = ${status}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                           where course_id = ${b.cid} and student_id = ${b.sid} returning ver::int as ver`;
      const changes: Record<string, [unknown, unknown]> = { "휴회 기간": [span(target), span(after)] };
      if (status !== b.cur.status) changes["수강 상태"] = [b.cur.status === "paused" ? "휴회" : "수강 중", status === "paused" ? "휴회" : "수강 중"];
      await enrollLog(tx, me.email, ws, { what: body.drop === true ? "휴회 거둠" : target ? "휴회 고침" : "휴회", course_id: b.cid, course: b.course, student_id: b.sid, changes });
      return { ok: true, ver: x.ver, status, periods: now };
    }),
  }),
];
