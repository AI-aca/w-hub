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
import { fail, numIn, numOpt, str, uuidOpt } from "../../lib/util.ts";
import { sameNames, tagged } from "../../lib/same_name.ts";
import { ENROLL_ACTIONS } from "../../lib/class_log.ts";
import { SKIP_ACTION } from "../../lib/class_mock.ts";
import { changeLogReady, FIELD_KO, kindKo, type Target, TARGET_KO, valueKo } from "../../lib/class_change.ts";
import { holdEnroll } from "../../lib/class_follow.ts";
import { LATER, type ULog, undoWhy } from "../../lib/class_undo.ts";
import { cellWay, lockCell, mockInfo } from "../weekly/actions.ts";
import { cellVal, type Field, lockStudents, logRecords, putRecord } from "../../lib/weekly_cell.ts";
import { marksOn, putMark } from "../../lib/week_test.ts";
import { rosterWrite } from "./roster.ts";
import { currWrite } from "./plan.ts";

const SW: Target[] = ["record", "rules", "mock_max", "cut", "hope", "report", "carried"];
const SCREEN: Record<string, Target[]> = {
  input: ["record"], timetable: ["slot", "slot_cell", "session", "session_cell"], plan: ["week", "curr"], roster: ["roster"],
  setup: ["course", "term", "subject", "class"], rules: ["rules", "mock_max", "cut"], dash: ["cut", "hope", "carried"], report: ["report"],
  student: ["record", "roster", "hope", "report", "carried"],
};
const ALL = Object.keys(TARGET_KO) as Target[];
/** 모의고사 빼기 · 다시 넣기(core.audit_log — 빼기 줄은 change_log 대상이 아니라 migration 없이 변경 기록에서 읽는다, 총괄 결정 12-22): 이 화면들과 화면을 안 고른 조회에서. 보기만 */
const SKIP_SCREENS = ["dash", "student"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 넘김 기준 시각: 이 동작이 next 로 준 DB 시각 글자 모양 + 실제 있는 날짜·시각만(아니면 400 — 검수 중간-1, 2026-02-30·99월 등 DB 500 차단) */
const AT = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|([+-])(\d{2})(?::?(\d{2}))?)?$/;
function validAt(s: string): boolean {
  const m = AT.exec(s);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]), h = Number(m[4]), mi = Number(m[5]), sc = Number(m[6]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sc > 59) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return false;
  if (m[7]) {
    const th = Number(m[8]), tm = m[9] ? Number(m[9]) : 0;
    if (th > 14 || tm > 59 || (th === 14 && tm > 0)) return false;
  }
  return true;
}
/** 기록 줄 모양(ULog) — 목록·되돌리기가 같이 읽는 칸 */
const COLS = (tx: Tx) => tx`l.id::int as id, l.course_id::int as course_id, l.term_id::int as term_id, l.target, l.kind, l.field,
  l.session_id::int as session_id, l.class_id::int as class_id, l.subject_id::int as subject_id, l.student_id::text as student_id, l.ref_id::int as ref_id,
  l.before, l.after, l.row_new, l.email, ${LATER(tx)} as later`;

/** 이 학기는 날짜 붙은 복습 점수를 '테스트' 칸으로 보는가(복습 테스트로도 세는 학기) */
const revOf = (tx: Tx) => async (course_id: number, term_id: number): Promise<boolean> => (await cellWay(tx, { course_id, term_id }, "test")).rev;

/** 진도 주차 줄의 갈래(수학 · 과학): 이름이 같은 주차 둘이 한 줄로 읽히지 않게 이름 앞에 붙인다. 이름 바꿈 줄에는 갈래가 없어 지금 주차에서, 지운 주차면 그 삭제 줄에서 */
const WEEK_CAT = (tx: Tx) => tx`case when l.target = 'week' then coalesce(l.after->>'category', l.before->>'category', (select w.category from class.weeks w where w.id = l.ref_id),
  (select d.before->>'category' from class.change_log d where d.target = 'week' and d.ref_id = l.ref_id and d.kind = 'delete' limit 1)) end as cat`;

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
      const st = uuidOpt(body.student_id, "학생");
      const limit = body.limit == null ? 50 : numIn(body.limit, "개수");
      if (limit > 100) fail("한 번에 100개까지입니다.");
      if (body.before != null && (typeof body.before !== "object" || Array.isArray(body.before))) fail("넘김 기준이 올바르지 않습니다.");
      const cur = body.before ? body.before as Record<string, unknown> : null;
      const curAt = cur ? str(cur.at, 40) : null, curId = cur ? numIn(cur.id, "넘김 기준", -Number.MAX_SAFE_INTEGER) : 0;
      if (cur && (!curAt || !validAt(curAt))) fail("넘김 기준이 올바르지 않습니다.");
      // 영역마다 권한 + 열림
      const sw = await areaOpen(tx, me, ws, "scores_weekly"), cls = await areaOpen(tx, me, ws, "class");
      const targets = (screen ? SCREEN[screen] : ALL).filter((x) => (SW.includes(x) ? !!sw : !!cls));
      if (!targets.length) fail("이 기록을 볼 권한이 없습니다.", 403, "forbidden");
      const ready = await changeLogReady(tx);
      const rows: Record<string, unknown>[] = ready ? await tx`
        select ${COLS(tx)}, ${WEEK_CAT(tx)}, l.at, l.at::text as at_raw, to_char(l.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at_ord, l.label, coalesce(u.name, '') as by_name, s.name as sname, s.name_no
        from class.change_log l left join core.users u on u.email = l.email left join people.students s on s.id = l.student_id and s.workspace_id = ${ws}
        where l.workspace_id = ${ws} and l.course_id = ${cid} and l.target = any(${targets})
          and (${termId}::bigint is null or l.term_id = ${termId} or l.term_id is null)
          and (${S}::bigint is null or l.session_id = ${S}) and (${K}::bigint is null or l.class_id = ${K}) and (${st}::uuid is null or l.student_id = ${st}::uuid)
          ${curAt ? tx`and (l.at, l.id) < (${curAt}::text::timestamptz, ${curId}::bigint)` : tx``}
        order by l.at desc, l.id desc limit ${limit + 1}` : [];
      // 반 이동 내역(core.audit_log): 반편성 기록을 보는 경우만(회차·반을 고른 조회에는 없음)
      const audits: Record<string, unknown>[] = targets.includes("roster") && S == null && K == null ? await tx`
        select a.id::int as id, a.at, a.at::text as at_raw, to_char(a.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at_ord, coalesce(u.name, '') as by_name, coalesce(a.detail->>'what', a.action) as what,
               a.detail->>'student_id' as student_id, a.detail->'changes' as changes, s.name as sname, s.name_no
        from core.audit_log a left join core.users u on u.email = a.email
             left join people.students s on s.id = case when a.detail->>'student_id' ~* ${UUID.source} then (a.detail->>'student_id')::uuid end and s.workspace_id = ${ws}
        where a.workspace_id = ${ws} and a.area = 'class' and a.action = any(${ENROLL_ACTIONS})
          and jsonb_typeof(a.detail->'changes') = 'object' and a.detail->'changes' <> '{}'::jsonb and a.detail->>'course_id' = ${String(cid)}
          and (${st}::text is null or a.detail->>'student_id' = ${st}::text)
          ${ready ? tx`and not exists (select 1 from class.change_log c where c.target = 'roster' and c.course_id = ${cid} and c.student_id::text = a.detail->>'student_id' and c.at = a.at)` : tx``}
          ${curAt ? tx`and (a.at, -a.id) < (${curAt}::text::timestamptz, ${curId}::bigint)` : tx``}
        order by a.at desc, a.id asc limit ${limit + 1}` : []; // JS 정렬(번호 -a.id 큰 것 먼저)·넘김 기준 (a.at, -a.id) 와 같은 방향(검수 중간-4)
      // 모의고사 빼기 · 다시 넣기(평가 학생 상세에서 누름): 성적·실전특강 열람이 있을 때. 옛 기록(학생 · 까닭 없음)은 학생 이름 · 까닭 없이 보인다
      const skips: Record<string, unknown>[] = sw && S == null && K == null && (screen == null || SKIP_SCREENS.includes(screen)) ? await tx`
        select a.id::int as id, a.at, a.at::text as at_raw, to_char(a.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at_ord, coalesce(u.name, '') as by_name,
               a.detail->>'student_id' as student_id, a.detail->>'round' as round, a.detail->>'skip' as skip, a.detail->>'reason' as reason, s.name as sname, s.name_no
        from core.audit_log a left join core.users u on u.email = a.email
             left join people.students s on s.id = case when a.detail->>'student_id' ~* ${UUID.source} then (a.detail->>'student_id')::uuid end and s.workspace_id = ${ws}
        where a.workspace_id = ${ws} and a.area = 'scores_weekly' and a.action = ${SKIP_ACTION} and jsonb_typeof(a.detail) = 'object'
          and a.detail->>'term' in (select id::text from class.terms where course_id = ${cid} and (${termId}::bigint is null or id = ${termId}))
          and (${st}::text is null or a.detail->>'student_id' = ${st}::text)
          ${curAt ? tx`and (a.at, -a.id) < (${curAt}::text::timestamptz, ${curId}::bigint)` : tx``}
        order by a.at desc, a.id asc limit ${limit + 1}` : [];
      const events: Record<string, unknown>[] = [...rows.map((r): Record<string, unknown> => ({ ...r, src: "c" })), ...audits.map((a): Record<string, unknown> => ({ ...a, id: -Number(a.id), src: "a" })),
        ...skips.map((a): Record<string, unknown> => ({ ...a, id: -Number(a.id), src: "k" }))]
        .sort((x, y) => (String(y.at_ord) > String(x.at_ord) ? 1 : String(y.at_ord) < String(x.at_ord) ? -1 : Number(y.id) - Number(x.id)));
      const page = events.slice(0, limit);
      const more = events.length > limit;
      // can_undo = 되돌리기(classUndo)와 같은 판정 하나(lib/class_undo.ts undoWhy — 검수 중간-2). 열람이면 영역 편집 권한이 없어 모두 false
      const why = await undoWhy(tx, ws, me, page.filter((r) => r.src === "c") as unknown as ULog[], revOf(tx));
      const out: Record<string, unknown>[] = [];
      const tags = page.some((r) => r.sname != null) ? await sameNames(tx, cid) : {}; // 같은 이름의 구별 글은 화면 표와 같게
      for (const r of page) {
        const name = r.sname != null ? tagged(tags, r.student_id, r.sname) : "";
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
        if (r.src === "k") {
          const on = r.skip === "true", why = typeof r.reason === "string" ? r.reason : "";
          out.push({ key: `k${-Number(r.id)}`, id: r.id, at: r.at, by_name: r.by_name, target: "mock_skip", target_ko: SKIP_ACTION, kind: on ? "add" : "delete",
            kind_ko: on ? "빼기" : "다시 넣기", field: "", field_ko: on ? (why ? `까닭: ${why}` : "까닭 없음") : "", label: r.round != null && /^\d+$/.test(String(r.round)) ? `${r.round}회` : "",
            student_id: r.student_id ?? null, name, session_id: null, class_id: null, subject_id: null, ref_id: null, before: !on, after: on,
            before_ko: on ? "셈에 넣음" : "셈에서 뺌", after_ko: on ? "셈에서 뺌" : "셈에 넣음", can_undo: false });
          continue;
        }
        const tg = r.target as Target, f = String(r.field);
        out.push({ key: `c${r.id}`, id: r.id, at: r.at, by_name: r.by_name, target: tg, target_ko: TARGET_KO[tg], kind: r.kind, kind_ko: kindKo(tg, String(r.kind), f, r.after),
          field: f, field_ko: FIELD_KO[tg]?.[f] ?? f, label: r.cat ? `${r.cat} ${r.label}` : r.label, student_id: r.student_id, name, session_id: r.session_id, class_id: r.class_id,
          subject_id: r.subject_id, ref_id: r.ref_id, before: r.before, after: r.after, before_ko: valueKo(tg, f, r.before), after_ko: valueKo(tg, f, r.after), can_undo: why.get(Number(r.id)) === null });
      }
      const last = page.at(-1);
      return { ok: true, ready, rows: out, next: more && last ? { at: String(last.at_raw), id: Number(last.id) } : null };
    },
  }),

  /** 한 건 되돌리기(성적 칸 · 반편성 칸 · 진도 칸). 보냄: { log_id }. 받음: { ok, target, field, value, ver, log_id(되돌림 기록) }
   *  거절은 목록의 can_undo 와 같은 판정(undoWhy) — 잠그기 전에 한 번(권한·대상), 잠근 뒤 다시 한 번(그사이 바뀐 것). */
  defineAction({
    name: "classUndo", who: { area: ["class", "scores_weekly"], need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const id = numIn(body.log_id, "기록 번호");
      if (!(await changeLogReady(tx))) fail("바뀐 내역 저장을 아직 쓸 수 없어 되돌릴 수 없습니다.", 503, "not_ready");
      const read = async () => (await tx`select ${COLS(tx)} from class.change_log l where l.id = ${id} and l.workspace_id = ${ws}`)[0] as unknown as (ULog & { row_new: boolean }) | undefined;
      const judge = async (l: ULog) => { const w = (await undoWhy(tx, ws, me, [l], revOf(tx))).get(l.id); if (w) fail(w.msg, w.status, w.code); };
      let L0 = await read();
      if (!L0) fail("없는 기록입니다.", 404, "not_found");
      if (L0!.target === "record") { await holdEnroll(tx, L0!.course_id, [String(L0!.student_id)]); L0 = await read(); } // 그사이 반이 옮겨져 기록이 새 칸으로 갔으면 그 칸으로
      await judge(L0!);
      const f = String(L0!.field);
      // 같은 칸 저장과 같은 잠금(성적: 회차 줄 → 학생 / 반편성: 수강 줄 / 진도: 칸 열쇠) 뒤 다시 읽어 판정
      if (L0!.target === "record") {
        const c = await cellOf(tx, ws, L0!.session_id, L0!.class_id);
        await lockCell(tx, c);
        await lockStudents(tx, c, [String(L0!.student_id)]);
      } else if (L0!.target === "roster") {
        await tx`select 1 from class.enrollments where course_id = ${L0!.course_id} and student_id = ${L0!.student_id} for update`;
      } else {
        await tx`select pg_advisory_xact_lock(hashtext(${`class-curr|${L0!.ref_id}|${L0!.subject_id}|${L0!.class_id}`}))`;
      }
      const L = (await read())!;
      await judge(L);
      if (L.target === "record") {
        const c = await cellOf(tx, ws, L.session_id, L.class_id);
        const [row] = await tx`select ${tx(f)} as v, act_g from class.records where session_id = ${c.session_id} and class_id = ${c.class_id} and student_id = ${L.student_id}`;
        const { five, rev } = await cellWay(tx, c, f as Field), now = cellVal(f as Field, row, five);
        const mk = rev ? (await marksOn(tx, c, String(L.student_id), true)).get(String(L.student_id)) : undefined;
        if (mk) { // 그 칸이 날짜 붙은 복습 점수면 되돌릴 때도 그 점수를
          const v = (L.before == null ? null : Number(L.before)), ver = await putMark(tx, ws, me.email, c, mk, v, true);
          const [lid] = await logRecords(tx, ws, me.email, c, "undo", [{ student_id: String(L.student_id), field: f as Field, before: mk.score, after: v, row_new: false }]);
          return { ok: true, target: "record", field: f, value: v, ver, log_id: lid ?? null };
        }
        const put = await putRecord(tx, c, String(L.student_id), f as Field, L.before, me.email, await mockInfo(tx, c), five);
        if (L.row_new) { // 이 기록이 만든 줄: 되돌려 모든 칸이 비면 줄을 지운다(저장 전과 같게). 남이 다른 칸에 쓴 값이 있으면 줄은 남음
          await tx`delete from class.records where session_id = ${c.session_id} and class_id = ${c.class_id} and student_id = ${L.student_id}
                   and att is null and book is null and beh is null and nt is null and hw is null and act is null and act_g is null and test is null and mock is null`;
        }
        const [lid] = await logRecords(tx, ws, me.email, c, "undo", [{ student_id: String(L.student_id), field: f as Field, before: now, after: put.value, row_new: !row }]);
        return { ok: true, target: "record", field: f, value: put.value, ver: put.ver, log_id: lid ?? null };
      }
      if (L.target === "roster") {
        const acc = await areaOpen(tx, me, ws, "class", "editor");
        const val = f === "class_id" || f === "sci_class_id" || f === "homeroom_staff_id" ? ((L.before as { id?: unknown } | null)?.id ?? null) : L.before;
        const r = await rosterWrite(tx, ws, me, acc, { course_id: L.course_id, term_id: L.term_id, student_id: L.student_id, field: f, value: val, ...(f === "homeroom_staff_id" && L.row_new && L.term_id != null ? { inherit: true } : {}) }, "undo") as Record<string, unknown>;
        const [lid] = await tx`select max(id)::int as id from class.change_log where course_id = ${L.course_id} and student_id = ${L.student_id} and target = 'roster' and kind = 'undo'`;
        return { ok: true, target: "roster", field: f, value: r.value ?? null, ver: r.ver, scores: r.scores, ...(r.records ? { records: r.records } : {}), log_id: lid?.id ?? null };
      }
      // 진도 칸
      const acc = await areaOpen(tx, me, ws, "class", "editor");
      const r = await currWrite(tx, ws, me, acc, { week_id: L.ref_id, subject_id: L.subject_id, class_id: L.class_id, field: f, value: L.before ?? (f === "important" ? false : "") }, "undo") as Record<string, unknown>;
      if (L.row_new) {
        await tx`delete from class.curriculum where week_id = ${L.ref_id} and subject_id = ${L.subject_id} and class_id = ${L.class_id} and content = '' and important = false`;
      }
      const [lid] = await tx`select max(id)::int as id from class.change_log where ref_id = ${L.ref_id} and subject_id = ${L.subject_id} and class_id = ${L.class_id} and target = 'curr' and kind = 'undo'`;
      return { ok: true, target: "curr", field: f, value: r.value ?? null, ver: r.ver, log_id: lid?.id ?? null };
    },
  }),
];
