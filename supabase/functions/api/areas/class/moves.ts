// 실전특강 반편성: 반 옮기기(classMove) · 휴회·복귀(classPause) — 반 이력(class.class_moves)에 한 줄씩 남긴다(짜임 문서 5·6절 · 부록 A6).
// enrollments.class_id·status 는 늘 '지금'. 날짜별 반·휴회는 이력으로 정한다(lib/class_on.ts). 날짜 규칙은 lib/class_move.ts.
// 같이 쓰기: 수강 줄을 잠그고(for update) from_ver 를 본다 — 다르면 쓰지 않고 200 { ok, conflict: true, 지금 값 }.
// 바뀐 내역: 학생 화면·rosterHistory 가 읽는 기록(lib/class_log.ts)에도 한 줄(되돌리기 대상은 아님 — 고칠 때는 다시 옮긴다).
import type { Tx } from "../../lib/db.ts";
import { classNameOf, enrollLog } from "../../lib/class_log.ts";
import { addMove, type MoveKind, movesOf, moveDateOk } from "../../lib/class_move.ts";
import { mustOwn, teacherScope } from "../../lib/class_change.ts";
import { defineAction } from "../../lib/registry.ts";
import { courseOf, refsOf, ymdDate } from "../../lib/scope.ts";
import { kstToday } from "../../lib/week_score.ts";
import { fail, numIn, strIn, uuidIn } from "../../lib/util.ts";

const MOVE_KO: MoveKind[] = ["승급", "하락", "기타", "바로잡음"];

/** 공통 앞부분: 과정·학생·날짜·메모·잠근 수강 줄. 그만둔 학생은 막는다 */
async function begin(tx: Tx, ws: string, body: Record<string, unknown>) {
  const cid = await courseOf(tx, ws, body.course_id);
  const sid = uuidIn(body.student_id, "학생");
  const date = body.on_date == null || body.on_date === "" ? kstToday() : ymdDate(body.on_date);
  const note = strIn(body.note, 300, "메모는");
  const fromVer = numIn(body.from_ver, "from_ver", 0);
  const [e] = await tx`select ver::int as ver, class_id::int as class_id, status from class.enrollments where course_id = ${cid} and student_id = ${sid} for update`;
  if (!e) fail("이 과정의 수강생이 아닙니다.", 404, "not_found");
  if (e.status === "left") fail("수강을 뺀 학생입니다. 반편성 표에서 다시 수강으로 바꾼 뒤 하세요.");
  const cur = { ver: e.ver as number, class_id: e.class_id as number | null, status: String(e.status) };
  return { cid, sid, date, note, fromVer, cur, course: (await tx`select name from class.courses where id = ${cid}`)[0]?.name as string ?? "" };
}

export default [
  /** 반 옮기기: { course_id, student_id, to_class, on_date(기본 오늘), kind 승급|하락|기타|바로잡음, note, from_ver } → { ok, ver, class_id, move }.
   *  반이 없던 학생이면 종류는 '입반'(그날부터 그 반). 담당 강사는 맡은 반끼리만(rosterSave 와 같음). 숨긴 반으로는 못 옮김.
   *  바로잡음(잘못 옮김 바로잡음, 0040): 바로 앞 반 이동 줄만, 그 줄의 옛 반으로(to_class 는 비워도 됨). 두 줄 모두 없던 것으로 셈(lib/class_on.ts liveMoves).
   *  응답 move.fixes = 바로잡은 줄 번호 */
  defineAction({
    name: "classMove", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const kind = body.kind as MoveKind;
      if (!MOVE_KO.includes(kind)) fail("종류는 승급·하락·기타·바로잡음 중 하나입니다.");
      const b = await begin(tx, ws, body);
      if (b.fromVer !== b.cur.ver) return { ok: true, conflict: true, ver: b.cur.ver, class_id: b.cur.class_id, status: b.cur.status };
      const moves = await movesOf(tx, b.cid, b.sid);
      let fixes: number | null = null;
      if (kind === "바로잡음") {
        const last = moves.filter((m) => m.kind !== "휴회" && m.kind !== "복귀").at(-1);
        if (!last) fail("바로잡을 반 이동이 없습니다.", 400, "no_fix");
        if (last!.kind === "바로잡음") fail("바로 앞 줄이 이미 바로잡음입니다. 다시 옮기려면 승급·하락·기타로 옮기세요.", 400, "no_fix");
        if (last!.from_class == null) fail("반이 없던 학생의 입반은 바로잡을 수 없습니다. 반편성 표에서 반을 비우세요.", 400, "no_fix");
        if (last!.to_class !== b.cur.class_id) fail("지금 반이 마지막 반 이동과 다릅니다. 새로 불러온 뒤 다시 하세요.", 409, "conflict");
        if (body.to_class != null && body.to_class !== "" && Number(body.to_class) !== last!.from_class) fail("바로잡음은 바로 앞 반 이동의 옛 반으로만 됩니다.", 400, "no_fix");
        fixes = last!.id;
      }
      if (kind !== "바로잡음" && (body.to_class == null || body.to_class === "")) fail("옮길 반을 고르세요.");
      const to = fixes != null ? moves.find((m) => m.id === fixes)!.from_class as number : (await refsOf(tx, ws, b.cid, { class_id: body.to_class })).class_id as number;
      if (to === b.cur.class_id) fail("이미 그 반입니다.");
      const sc = await teacherScope(tx, ws, me, access, { course_id: b.cid });
      if (sc) mustOwn(b.cur.class_id != null && sc.classes.has(b.cur.class_id) && sc.classes.has(to));
      const [k] = await tx`select active from class.classes where id = ${to}`;
      if (!k.active) fail("숨긴 반으로는 옮길 수 없습니다. 설정에서 반을 '목록에 보이기'로 되살리거나 다른 반을 고르세요.", 400, "class_hidden");
      const k2: MoveKind = b.cur.class_id == null ? "입반" : kind;
      moveDateOk(moves, k2, b.date);
      const move = await addMove(tx, me.email, { course_id: b.cid, student_id: b.sid, on_date: b.date, from_class: b.cur.class_id, to_class: to, kind: k2, note: b.note });
      const [x] = await tx`update class.enrollments set class_id = ${to}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                           where course_id = ${b.cid} and student_id = ${b.sid} returning ver::int as ver`;
      await enrollLog(tx, me.email, ws, { what: "반 이동", course_id: b.cid, course: b.course, student_id: b.sid,
        changes: { 반: [await classNameOf(tx, b.cur.class_id), await classNameOf(tx, to)], "날짜·종류": ["", `${b.date} ${k2}`] } });
      return { ok: true, ver: x.ver, class_id: to, move: { ...move, fixes } };
    },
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
      const sc = await teacherScope(tx, ws, me, access, { course_id: b.cid });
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
];
