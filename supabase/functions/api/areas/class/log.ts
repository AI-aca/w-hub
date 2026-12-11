// 실전특강 바뀐 내역 읽기·되돌리기(새 [실전특강] 메뉴 서버 바탕 5 S6). 표: 0020 class.change_log(lib/class_change.ts 가 남김).
// classLog: 화면별·대상별(회차×반 · 학생 · 반편성 · 학기) 최근 기록, 넘기기(before), 서버가 주는 한국어 종류·칸 이름·값, can_undo.
//   사람은 계정 이름만(이메일은 보내지 않음 — rosterHistory 와 같은 규칙). 학생 이름은 지금 이름.
//   보이는 범위 = 그 영역 화면을 볼 수 있는가: 성적·평가 기준·만점·커트라인·지망·총평은 성적·실전특강(scores_weekly) 열람,
//   시간표·진도·반편성·설정은 수업(class) 열람 — 영역마다 권한과 열림을 함께 본다(lib/area_open.ts). 둘 다 없으면 403.
//   반 이동 내역(lib/class_log.ts → core.audit_log, rosterHistory 가 읽는 것)도 반편성 기록과 같은 모양으로 함께 읽는다. 0020 뒤에는 같은 저장이
//   두 곳에 남으므로(같은 거래 = 같은 시각) 0020 기록이 있는 것은 빼고, 0020 전 기록·0020 없는 DB 의 기록만 이쪽에서 읽는다(번호는 음수).
// classUndo: 한 건 되돌리기 — 성적 칸 · 반편성 칸 · 진도 칸만(총괄 결정 7). 시간표·설정·평가 기준 기록은 보기만(400 not_undoable).
//   규칙(내신 anaUndo 와 같음): 가장 최근 기록부터 — 같은 칸에 더 나중 기록이 있으면(누가 했든) 409 not_latest. 진도 칸은 그 주차를 지운 기록 뒤도 막음.
//   지금 값이 그 기록의 '이후'가 아니면 409 cell_conflict. 되돌린 것도 kind undo 로 남고, 그것을 다시 되돌릴 수 있다.
//   줄을 처음 만든 기록(row_new)을 되돌려 그 줄이 비면 줄을 지운다(저장 전과 같게). 다른 칸에 남이 쓴 값이 있으면 줄은 남는다.
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { areaOpen } from "../../lib/area_open.ts";
import { courseOf, cellOf, termOf } from "../../lib/scope.ts";
import { fail, numIn, numOpt, str } from "../../lib/util.ts";
import { label } from "../../lib/home_recent.ts";
import { ENROLL_ACTIONS } from "../../lib/class_log.ts";
import { changeLogReady, FIELD_KO, kindKo, mustOwn, same, type Target, TARGET_KO, teacherScope, type TeacherScope, valueKo } from "../../lib/class_change.ts";
import { type Field, lockCell, lockStudents, logRecords, mockInfo, putRecord, recVal } from "../weekly/actions.ts";
import { rosterWrite } from "./roster.ts";
import { currWrite } from "./plan.ts";

const SW: Target[] = ["record", "rules", "mock_max", "cut", "hope", "report"];
const SCREEN: Record<string, Target[]> = {
  input: ["record"], timetable: ["slot", "slot_cell", "session", "session_cell"], plan: ["week", "curr"], roster: ["roster"],
  setup: ["course", "term", "subject", "class"], rules: ["rules", "mock_max", "cut"], dash: ["cut", "hope"], report: ["report"],
  student: ["record", "roster", "hope", "report"],
};
const ALL = Object.keys(TARGET_KO) as Target[];
const UNDO: Target[] = ["record", "roster", "curr"];
const UNDO_KINDS = ["edit", "paste", "undo"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 같은 칸의 더 나중 기록(m 이 l 보다 나중이고 같은 칸). 진도 칸은 그 주차 삭제도 */
const LATER = (tx: Tx) => tx`(exists (select 1 from class.change_log m where m.id > l.id and m.target = l.target and m.field = l.field and m.course_id = l.course_id
    and case l.target when 'record' then m.session_id = l.session_id and m.class_id = l.class_id and m.student_id = l.student_id
                      when 'roster' then m.student_id = l.student_id
                      when 'curr' then m.ref_id = l.ref_id and m.subject_id = l.subject_id and m.class_id = l.class_id else false end)
  or (l.target = 'curr' and exists (select 1 from class.change_log m where m.id > l.id and m.target = 'week' and m.kind = 'delete' and m.ref_id = l.ref_id)))`;

/** 이 계정이 그 기록을 되돌릴 수 있는가(권한 단계 + 담당 강사 범위). 열람이면 false */
async function writable(tx: Tx, rows: Record<string, unknown>[], can: { sw: boolean; cls: boolean }, sc: { sw: TeacherScope | null; cls: TeacherScope | null }) {
  const own = new Set<string>();
  if (sc.sw) {
    const ss = [...new Set(rows.filter((r) => r.target === "record").map((r) => Number(r.session_id)))];
    for (const c of await tx`select session_id::int as s, class_id::int as k from class.session_cells where staff_id = ${sc.sw.staff} and session_id = any(${ss}::bigint[])`) own.add(`${c.s}:${c.k}`);
  }
  const home = new Map<string, number | null>();
  if (sc.cls) {
    const st = [...new Set(rows.filter((r) => r.target === "roster").map((r) => String(r.student_id)))];
    for (const e of await tx`select student_id::text as s, course_id::int as c, class_id::int as k from class.enrollments where student_id = any(${st}::uuid[])`) home.set(`${e.c}:${e.s}`, e.k as number | null);
  }
  return (r: Record<string, unknown>) => {
    if (!UNDO.includes(r.target as Target) || !UNDO_KINDS.includes(String(r.kind)) || r.later) return false;
    if (r.target === "record") return can.sw && (!sc.sw || own.has(`${r.session_id}:${r.class_id}`));
    if (!can.cls) return false;
    if (r.target === "roster") { const k = home.get(`${r.course_id}:${r.student_id}`); return !sc.cls || (k != null && sc.cls.classes.has(k)); }
    return !sc.cls || sc.cls.cells.has(`${r.class_id}:${r.subject_id}`);
  };
}

export default [
  /** 바뀐 내역. 보냄: { course_id | term_id, screen?, session_id?, class_id?, student_id?, before?: { at, id }, limit?(1~100, 기본 50) }
   *  받음: { ok, ready(0020 있음), rows: [{ key, id, at, by_name, target, target_ko, kind, kind_ko, field, field_ko, label, student_id, name,
   *          session_id, class_id, subject_id, ref_id, before, after, before_ko, after_ko, can_undo }], next: { at, id } | null } */
  defineAction({
    name: "classLog", who: { area: ["class", "scores_weekly"], need: "viewer" },
    run: async ({ tx, ws, body, me }) => {
      const termId = numOpt(body.term_id, "학기");
      const t = termId != null ? await termOf(tx, ws, termId) : null;
      const cid = t ? t.course_id : await courseOf(tx, ws, numIn(body.course_id, "과정"));
      const screen = body.screen == null || body.screen === "" ? null : String(body.screen);
      if (screen != null && !SCREEN[screen]) fail("알 수 없는 화면입니다.");
      const S = numOpt(body.session_id, "회차"), K = numOpt(body.class_id, "반");
      const st = body.student_id == null || body.student_id === "" ? null : str(body.student_id, 40);
      if (st != null && !UUID.test(st)) fail("학생이 올바르지 않습니다.");
      const limit = body.limit == null ? 50 : numIn(body.limit, "개수");
      if (limit > 100) fail("한 번에 100개까지입니다.");
      const cur = body.before && typeof body.before === "object" ? body.before as Record<string, unknown> : null;
      const curAt = cur ? str(cur.at, 40) : null, curId = cur ? numIn(cur.id, "넘김 기준", -Number.MAX_SAFE_INTEGER) : 0;
      if (cur && !curAt) fail("넘김 기준이 올바르지 않습니다.");
      // 영역마다 권한 + 열림
      const sw = await areaOpen(tx, me, ws, "scores_weekly"), cls = await areaOpen(tx, me, ws, "class");
      const targets = (screen ? SCREEN[screen] : ALL).filter((x) => (SW.includes(x) ? !!sw : !!cls));
      if (!targets.length) fail("이 기록을 볼 권한이 없습니다.", 403, "forbidden");
      const ready = await changeLogReady(tx);
      const rows: Record<string, unknown>[] = ready ? await tx`
        select l.id::int as id, l.at, l.at::text as at_raw, l.course_id::int as course_id, l.term_id::int as term_id, l.target, l.kind, l.field,
               l.session_id::int as session_id, l.class_id::int as class_id, l.subject_id::int as subject_id, l.student_id::text as student_id, l.ref_id::int as ref_id,
               l.before, l.after, l.label, coalesce(u.name, '') as by_name, s.name as sname, s.name_no, ${LATER(tx)} as later
        from class.change_log l left join core.users u on u.email = l.email left join people.students s on s.id = l.student_id and s.workspace_id = ${ws}
        where l.workspace_id = ${ws} and l.course_id = ${cid} and l.target = any(${targets})
          and (${termId}::bigint is null or l.term_id = ${termId} or l.term_id is null)
          and (${S}::bigint is null or l.session_id = ${S}) and (${K}::bigint is null or l.class_id = ${K}) and (${st}::uuid is null or l.student_id = ${st}::uuid)
          ${curAt ? tx`and (l.at, l.id) < (${curAt}::timestamptz, ${curId}::bigint)` : tx``}
        order by l.at desc, l.id desc limit ${limit + 1}` : [];
      // 반 이동 내역(core.audit_log): 반편성 기록을 보는 경우만(회차·반을 고른 조회에는 없음)
      const audits: Record<string, unknown>[] = targets.includes("roster") && S == null && K == null ? await tx`
        select a.id::int as id, a.at, a.at::text as at_raw, coalesce(u.name, '') as by_name, coalesce(a.detail->>'what', a.action) as what,
               a.detail->>'student_id' as student_id, a.detail->'changes' as changes, s.name as sname, s.name_no
        from core.audit_log a left join core.users u on u.email = a.email
             left join people.students s on s.id = case when a.detail->>'student_id' ~* ${UUID.source} then (a.detail->>'student_id')::uuid end and s.workspace_id = ${ws}
        where a.workspace_id = ${ws} and a.area = 'class' and a.action = any(${ENROLL_ACTIONS})
          and jsonb_typeof(a.detail->'changes') = 'object' and a.detail->'changes' <> '{}'::jsonb and a.detail->>'course_id' = ${String(cid)}
          and (${st}::text is null or a.detail->>'student_id' = ${st}::text)
          ${ready ? tx`and not exists (select 1 from class.change_log c where c.target = 'roster' and c.course_id = ${cid} and c.student_id::text = a.detail->>'student_id' and c.at = a.at)` : tx``}
          ${curAt ? tx`and (a.at, -a.id) < (${curAt}::timestamptz, ${curId}::bigint)` : tx``}
        order by a.at desc, a.id desc limit ${limit + 1}` : [];
      const events: Record<string, unknown>[] = [...rows.map((r): Record<string, unknown> => ({ ...r, src: "c" })), ...audits.map((a): Record<string, unknown> => ({ ...a, id: -Number(a.id), src: "a" }))]
        .sort((x, y) => String(y.at_raw).localeCompare(String(x.at_raw)) || Number(y.id) - Number(x.id));
      const page = events.slice(0, limit);
      const more = events.length > limit;
      const sc = { sw: sw ? await teacherScope(tx, ws, me, sw, { course_id: cid }) : null, cls: cls ? await teacherScope(tx, ws, me, cls, { course_id: cid }) : null };
      const canUndo = await writable(tx, page.filter((r) => r.src === "c"), { sw: !!sw && sw.role !== "viewer", cls: !!cls && cls.role !== "viewer" }, sc);
      const out: Record<string, unknown>[] = [];
      for (const r of page) {
        const name = r.sname != null ? label(r.sname, r.name_no) : "";
        if (r.src === "a") {
          let n = 0;
          for (const [k, v] of Object.entries((r.changes ?? {}) as Record<string, [unknown, unknown]>)) {
            const [b, a] = Array.isArray(v) ? v : [null, v];
            out.push({ key: `a${-Number(r.id)}.${n++}`, id: r.id, at: r.at, by_name: r.by_name, target: "roster", target_ko: TARGET_KO.roster,
              kind: r.what === "수강 추가" ? "add" : "edit", kind_ko: r.what, field: "", field_ko: k, label: "", student_id: r.student_id, name,
              session_id: null, class_id: null, subject_id: null, ref_id: null, before: b ?? null, after: a ?? null,
              before_ko: b == null || b === "" ? "빈칸" : String(b), after_ko: a == null || a === "" ? "빈칸" : String(a), can_undo: false });
          }
          continue;
        }
        const tg = r.target as Target, f = String(r.field);
        out.push({ key: `c${r.id}`, id: r.id, at: r.at, by_name: r.by_name, target: tg, target_ko: TARGET_KO[tg], kind: r.kind, kind_ko: kindKo(tg, String(r.kind), f, r.after),
          field: f, field_ko: FIELD_KO[tg]?.[f] ?? f, label: r.label, student_id: r.student_id, name, session_id: r.session_id, class_id: r.class_id,
          subject_id: r.subject_id, ref_id: r.ref_id, before: r.before, after: r.after, before_ko: valueKo(tg, f, r.before), after_ko: valueKo(tg, f, r.after), can_undo: canUndo(r) });
      }
      const last = page.at(-1);
      return { ok: true, ready, rows: out, next: more && last ? { at: String(last.at_raw), id: Number(last.id) } : null };
    },
  }),

  /** 한 건 되돌리기(성적 칸 · 반편성 칸 · 진도 칸). 보냄: { log_id }. 받음: { ok, target, field, value, ver, log_id(되돌림 기록) } */
  defineAction({
    name: "classUndo", who: { area: ["class", "scores_weekly"], need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const id = numIn(body.log_id, "기록 번호");
      if (!(await changeLogReady(tx))) fail("바뀐 내역 표(0020)가 아직 없어 되돌릴 수 없습니다.", 503, "not_ready");
      const [L] = await tx`select id::int as id, course_id::int as course_id, term_id::int as term_id, target, kind, field, session_id::int as session_id,
                                  class_id::int as class_id, subject_id::int as subject_id, student_id::text as student_id, ref_id::int as ref_id, before, after, row_new
                           from class.change_log where id = ${id} and workspace_id = ${ws}`;
      if (!L) fail("없는 기록입니다.", 404, "not_found");
      if (!UNDO.includes(L.target as Target) || !UNDO_KINDS.includes(String(L.kind))) fail("이 기록은 보기만 합니다(되돌리기는 성적·반편성·진도 칸만).", 400, "not_undoable");
      const area = L.target === "record" ? "scores_weekly" : "class";
      const acc = await areaOpen(tx, me, ws, area, "editor");
      if (!acc) fail("이 기록을 되돌릴 권한이 없습니다.", 403, "forbidden");
      const f = String(L.field);
      const latest = async () => {
        const [x] = await tx`select ${LATER(tx)} as later from class.change_log l where l.id = ${id}`;
        if (x.later) fail("이 칸을 그 뒤에 고친 기록이 있어 되돌릴 수 없습니다. 가장 최근 기록부터 되돌려 주세요.", 409, "not_latest");
      };
      const conflict = () => fail("지금 값이 그 기록의 '이후' 값과 달라 되돌릴 수 없습니다. 새로 불러와 확인해 주세요.", 409, "cell_conflict");
      if (L.target === "record") {
        const c = await cellOf(tx, ws, L.session_id, L.class_id);
        const sc = await teacherScope(tx, ws, me, acc, { term_id: c.term_id });
        if (sc) mustOwn((await tx`select 1 from class.session_cells where session_id = ${c.session_id} and class_id = ${c.class_id} and staff_id = ${sc.staff}`).length > 0);
        await lockCell(tx, c);
        await lockStudents(tx, c, [String(L.student_id)]);
        await latest();
        const [row] = await tx`select att, book, beh, nt, hw, act, test, mock from class.records where session_id = ${c.session_id} and class_id = ${c.class_id} and student_id = ${L.student_id}`;
        const now = recVal(f as Field, row?.[f]);
        if (!same(now, L.after)) conflict();
        const put = await putRecord(tx, c, String(L.student_id), f as Field, L.before, me.email, await mockInfo(tx, c));
        if (L.row_new) { // 이 기록이 만든 줄: 되돌려 모든 칸이 비면 줄을 지운다(저장 전과 같게)
          await tx`delete from class.records where session_id = ${c.session_id} and class_id = ${c.class_id} and student_id = ${L.student_id}
                   and att is null and book is null and beh is null and nt is null and hw is null and act is null and test is null and mock is null`;
        }
        const [lid] = await logRecords(tx, ws, me.email, c, "undo", [{ student_id: String(L.student_id), field: f as Field, before: now, after: put.value, row_new: !row }]);
        return { ok: true, target: "record", field: f, value: put.value, ver: put.ver, log_id: lid ?? null };
      }
      if (L.target === "roster") {
        const [e] = await tx`select class_id::int as class_id, status, scores, note from class.enrollments where course_id = ${L.course_id} and student_id = ${L.student_id} for update`;
        if (!e) fail("이 과정의 수강생이 아닙니다.", 404, "not_found");
        await latest();
        const sc0 = (e.scores ?? {}) as Record<string, unknown>;
        const cur: Record<string, unknown> = { class_id: e.class_id, status: e.status, note: e.note ?? "", alg: sc0.alg ?? null, geo: sc0.geo ?? null, com: sc0.com ?? null };
        if (!same(cur[f], L.after)) conflict();
        const val = f === "class_id" ? ((L.before as { id?: unknown } | null)?.id ?? null) : L.before;
        const r = await rosterWrite(tx, ws, me, acc, { course_id: L.course_id, student_id: L.student_id, field: f, value: val, from: cur[f] }, "undo") as Record<string, unknown>;
        if (r.conflict) conflict();
        const [lid] = await tx`select max(id)::int as id from class.change_log where course_id = ${L.course_id} and student_id = ${L.student_id} and target = 'roster' and kind = 'undo'`;
        return { ok: true, target: "roster", field: f, value: r.value ?? null, ver: r.ver, scores: r.scores, log_id: lid?.id ?? null };
      }
      // 진도 칸
      await tx`select pg_advisory_xact_lock(hashtext(${`class-curr|${L.ref_id}|${L.subject_id}|${L.class_id}`}))`;
      await latest();
      const [c] = await tx`select content, important from class.curriculum where week_id = ${L.ref_id} and subject_id = ${L.subject_id} and class_id = ${L.class_id}`;
      if (!c && !(await tx`select 1 from class.weeks where id = ${L.ref_id}`).length) fail("주차가 지워져 되돌릴 수 없습니다.", 409, "not_latest");
      const cur: Record<string, unknown> = { content: c ? String(c.content) : "", important: c ? c.important === true : false };
      if (!same(cur[f], L.after)) conflict();
      const r = await currWrite(tx, ws, me, acc, { week_id: L.ref_id, subject_id: L.subject_id, class_id: L.class_id, field: f, value: L.before ?? (f === "important" ? false : ""), from: cur[f] }, "undo") as Record<string, unknown>;
      if (r.conflict) conflict();
      if (L.row_new) {
        await tx`delete from class.curriculum where week_id = ${L.ref_id} and subject_id = ${L.subject_id} and class_id = ${L.class_id} and content = '' and important = false`;
      }
      const [lid] = await tx`select max(id)::int as id from class.change_log where ref_id = ${L.ref_id} and subject_id = ${L.subject_id} and class_id = ${L.class_id} and target = 'curr' and kind = 'undo'`;
      return { ok: true, target: "curr", field: f, value: r.value ?? null, ver: r.ver, log_id: lid?.id ?? null };
    },
  }),
];
