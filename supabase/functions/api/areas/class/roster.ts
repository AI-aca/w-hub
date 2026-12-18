// 수업: 수강생(과정 × 학생) — 반 배정, 반편성 점수(대수·기하·조합 → 총점 자동)
// 수강 추가·반 이동·수강 빼기는 바뀐 내역을 남긴다(lib/class_log.ts — 학생 화면 '바뀐 내역'과 rosterHistory 가 읽음).
import type { Tx } from "../../lib/db.ts";
import { classNameOf, enrollHistory, enrollLog, STATUS_KO } from "../../lib/class_log.ts";
import { defineAction } from "../../lib/registry.ts";
import { courseOf, refsOf, sameVer } from "../../lib/scope.ts";
import { fail, numVal, str, uuidIn } from "../../lib/util.ts";
import { type Change, logChanges, mustOwn, rosterLog, same, teacherScope } from "../../lib/class_change.ts";
import type { Me } from "../../lib/auth.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import board, { addMove } from "./board.ts"; // 반편성(실전특강 다시 짜기) — handler.ts 를 건드리지 않고 이 묶음에 붙인다
import { kstToday } from "../../lib/week_score.ts";

export const SCORE_KEYS = ["alg", "geo", "com"] as const;
const ROSTER_FIELDS = ["class_id", "status", "alg", "geo", "com", "note"];
const SCORE_KO: Record<typeof SCORE_KEYS[number], string> = { alg: "대수", geo: "기하", com: "조합" };

async function courseName(tx: Tx, id: number): Promise<string> {
  const [c] = await tx`select name from class.courses where id = ${id}`;
  return c ? String(c.name) : "";
}

async function roster(tx: Tx, courseId: number) {
  const rows = await tx`
    select e.student_id, e.class_id::int as class_id, e.scores, e.note, e.status, e.ver,
           s.name, s.name_no, s.center_id::int as center_id, s.school_name, s.entry_year
    from class.enrollments e join people.students s on s.id = e.student_id
    where e.course_id = ${courseId} order by s.name, s.name_no`;
  return { ok: true, rows };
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
export async function rosterWrite(tx: Tx, ws: string, me: Me, access: AreaAccess | null, body: Record<string, unknown>, kind: "edit" | "undo" = "edit") {
    const cid = await courseOf(tx, ws, body.course_id);
    const sid = uuidIn(body.student_id, "학생");
    const cellMode = "field" in body;
    // 줄을 잠그고 읽는다(for update): 두 사람이 같은 ver 로 동시에 저장하면 뒤 사람은 앞 사람이 끝날 때까지 기다렸다가 바뀐 ver 를 읽어 409.
    // 잠금이 없으면 둘 다 옛 ver 를 읽고 통과해 뒤 저장이 앞 저장을 몰래 덮고, 바뀐 내역도 옛 값 기준으로 틀리게 남았다(검수 R8kP 높음-3, 덮어쓰기는 이 PR 전부터 있던 문제).
    const [e] = await tx`select ver, class_id::int as class_id, status, scores, note from class.enrollments where course_id = ${cid} and student_id = ${sid} for update`;
    if (!e) fail("이 과정의 수강생이 아닙니다.", 404, "not_found");
    let v: { class_id: number | null; scores: Record<string, number | null>; note: string; status: string };
    const old0 = (e.scores ?? {}) as Record<string, unknown>;
    const cur = { class_id: e.class_id as number | null, status: String(e.status), note: String(e.note ?? ""), alg: old0.alg ?? null, geo: old0.geo ?? null, com: old0.com ?? null } as Record<string, unknown>;
    if (cellMode) {
      const f = str(body.field, 10);
      if (!ROSTER_FIELDS.includes(f)) fail("반·수강 상태·반편성 점수·메모 칸만 고칠 수 있습니다.");
      const val = f === "class_id" ? (await refsOf(tx, ws, cid, { class_id: body.value })).class_id
        : f === "status" ? (body.value === "left" ? "left" : body.value === "active" ? "active" : fail("수강 상태는 active·left 입니다."))
        : f === "note" ? str(body.value, 500) : scores({ [f]: body.value })[f];
      const sc = await teacherScope(tx, ws, me, access, { course_id: cid });
      if (sc) mustOwn(e.class_id != null && sc.classes.has(e.class_id) && (f !== "class_id" || (val != null && sc.classes.has(val as number))));
      const resp = (x: Record<string, unknown>) => ({ ok: true, ver: e.ver as number, scores: scores(old0), value: cur[f] ?? null, ...x });
      if (same(cur[f], val)) return resp({});
      if ("from" in body && !same(cur[f], body.from)) return resp({ conflict: true });
      const next = { ...cur, [f]: val };
      v = { class_id: next.class_id as number | null, scores: scores({ alg: next.alg, geo: next.geo, com: next.com }), note: String(next.note), status: String(next.status) };
    } else {
      sameVer(e.ver, body.ver);
      const r = await refsOf(tx, ws, cid, { class_id: body.class_id });
      v = { class_id: r.class_id, scores: scores(body.scores), note: str(body.note, 500), status: body.status === "left" ? "left" : body.status === "paused" ? "paused" : "active" };
    }
    // 숨긴 반: 새로 배정하거나, 그 반에서 '수강 중'으로 되돌리지 못한다(반 숨기기는 수강 중 학생이 없을 때만 되므로 그 상태를 지킨다)
    if (v.class_id != null && v.status === "active" && (v.class_id !== e.class_id || e.status !== "active")) {
      const [k] = await tx`select active from class.classes where id = ${v.class_id}`;
      if (!k.active) fail("숨긴 반에는 수강 중인 학생을 둘 수 없습니다. 설정에서 반을 '목록에 보이기'로 되살리거나 다른 반을 고르세요.", 400, "class_hidden");
    }
    const [x] = await tx`update class.enrollments set class_id = ${v.class_id}, scores = ${tx.json(v.scores)}, note = ${v.note}, status = ${v.status},
                                ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                         where course_id = ${cid} and student_id = ${sid} and ver = ${e.ver} returning ver`;
    if (!x) fail("다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 하세요.", 409, "conflict"); // 잠금과 함께 두 번째 지킴
    // 반을 바꿨으면 반 이력(0038 class_moves)에도 오늘 날짜로 남긴다 — 날짜별 반(lib/class_on.ts)이 이 표를 본다. 날짜·승급/하락은 반편성 화면(classMove)에서
    if (v.class_id !== e.class_id) await addMove(tx, { course_id: cid, student_id: sid, on_date: kstToday(), from_class: e.class_id, to_class: v.class_id, kind: e.class_id == null ? "입반" : "기타", note: kind === "undo" ? "되돌리기" : "", by: me.email });
    // 바뀐 내역: 누가·언제·어느 과정에서·무엇을 무엇에서 무엇으로(반은 그때 이름). 바뀐 것이 없어도 한 줄 남긴다(전과 같음 — 실전특강 '처음 알려진 해'가 읽음)
    const changes: Record<string, [unknown, unknown]> = {};
    if (v.class_id !== e.class_id) changes["반"] = [await classNameOf(tx, e.class_id), await classNameOf(tx, v.class_id)];
    if (v.status !== e.status) changes["수강 상태"] = [STATUS_KO[e.status] ?? e.status, STATUS_KO[v.status]];
    const old = (e.scores ?? {}) as Record<string, unknown>;
    for (const k of SCORE_KEYS) if ((old[k] ?? null) !== v.scores[k]) changes[`반편성 ${SCORE_KO[k]}`] = [old[k] ?? null, v.scores[k]];
    if (String(e.note ?? "") !== v.note) changes["메모"] = [e.note ?? "", v.note];
    const what = v.status !== e.status ? (v.status === "left" ? "수강 빼기" : "다시 수강") : v.class_id !== e.class_id ? "반 이동" : "수강생 저장";
    await enrollLog(tx, me.email, ws, { what, course_id: cid, course: await courseName(tx, cid), student_id: sid, changes });
    await rosterLog(tx, ws, me.email, cid, sid, kind, cur, { class_id: v.class_id, status: v.status, note: v.note, ...v.scores });
    const f = str(body.field, 10);
    return { ok: true, ver: x.ver, scores: v.scores, ...(cellMode ? { value: f === "class_id" ? v.class_id : f === "status" ? v.status : f === "note" ? v.note : v.scores[f] } : {}) };
}

export default [
  defineAction({
    name: "rosterList", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body }) => await roster(tx, await courseOf(tx, ws, body.course_id)),
  }),

  /** 과정 하나의 수강 바뀐 내역(학생·반편성 화면용): 수강 추가·반 이동·수강 빼기·다시 수강·점수·메모. 최근 200줄. 사람 = 계정 이름(이메일 안 보냄) */
  defineAction({
    name: "rosterHistory", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body }) => ({ ok: true, rows: await enrollHistory(tx, ws, { course_id: await courseOf(tx, ws, body.course_id) }) }),
  }),

  /** 아직 이 과정에 없는 학생(명부에서 골라 넣기) */
  defineAction({
    name: "rosterCandidates", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body }) => {
      const cid = await courseOf(tx, ws, body.course_id);
      const q = str(body.q, 40);
      const rows = await tx`select id, name, name_no, center_id::int as center_id, school_name from people.students s
                            where workspace_id = ${ws} and status = 'active' and (${q} = '' or name like ${"%" + q + "%"} or school_name like ${"%" + q + "%"})
                              and not exists (select 1 from class.enrollments e where e.course_id = ${cid} and e.student_id = s.id)
                            order by name limit 100`;
      return { ok: true, rows };
    },
  }),

  defineAction({
    name: "rosterAdd", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const cid = await courseOf(tx, ws, body.course_id);
      const ids = (Array.isArray(body.student_ids) ? body.student_ids : []).slice(0, 200).map((x) => uuidIn(x, "학생"));
      if (!ids.length) fail("학생을 고르세요.");
      const ok = await tx`select id from people.students where id = any(${ids}) and workspace_id = ${ws}`;
      if (ok.length !== ids.length) fail("이 작업공간의 학생이 아닌 것이 있습니다.");
      const added = await tx`insert into class.enrollments (course_id, student_id, updated_by)
               select ${cid}, unnest(${ids}::uuid[]), ${me.email} on conflict do nothing returning student_id::text as sid`;
      // 바뀐 내역: 실제로 들어간 학생마다 한 줄(이미 있던 학생은 남기지 않음). 과정 이름은 그때 이름
      const course = await courseName(tx, cid);
      for (const a of added) {
        await enrollLog(tx, me.email, ws, { what: "수강 추가", course_id: cid, course, student_id: a.sid as string, changes: { 과정: ["", course] } });
      }
      await logChanges(tx, ws, me.email, added.map((a): Change => ({ course_id: cid, target: "roster", kind: "add", field: "", student_id: a.sid as string, before: null, after: course, label: course })));
      return await roster(tx, cid);
    },
  }),

  /** 한 학생 저장: 반·점수·메모·상태. 총점은 서버가 계산.
   *  두 가지 길:
   *   (옛 화면) 줄 전체 + ver — 그대로(응답 { ok, ver, scores }, 다른 칸을 동시에 고쳐도 409 conflict).
   *   (새 화면, 서버 바탕 5 S1) field(class_id·status·alg·geo·com·note) + value + from — 그 칸만 비교·저장. 줄 ver 는 보지 않는다(같은 학생의 다른 칸은 서로 막지 않음).
   *     저장됨 { ok, ver, scores, value } · 이미 그 값 { …같음 } · 그사이 다른 분이 바꿈 → 쓰지 않고 200 { ok, conflict: true, value(지금 값), ver, scores }.
   *     담당 강사(편집까지 + 강사 연결 + 이 과정에 맡은 칸)는 맡은 반 학생만, 맡은 반으로만 옮긴다(403 not_mine). */
  defineAction({
    name: "rosterSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => await rosterWrite(tx, ws, me, access, body),
  }),
  ...board,
];
