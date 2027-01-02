// 온라인 진단 › 응시 기록(보기 = 성적·온라인 진단 보기, 고치기·지우기 = 편집). 원본 학생DB 시트 목록·학급 지정·지우기.
//   지우기는 표시만(deleted_at) — 되살리기 가능. 지운 기록은 성적표 모집단·통계·학급 평균 계산에서 빠진다.
//   지우기·되살리기는 문제은행의 학생 기록 비우기와 한 길(lib/diag_delete.ts): 한 번에 둘 이상 지우면 묶음(시험지마다)으로 남고,
//   삭제한 기록 목록에는 묶음이 따로(batches — 남은 수) 오며 묶음 전체(diagAttemptBatchRestore) 또는 하나씩(diagAttemptDelete restore) 되살린다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, numIn, numOpt } from "../../lib/util.ts";
import { requireArea } from "../../lib/perm.ts";
import { textIn, verIn } from "../../lib/bank_data.ts";
import { normGrade } from "../../lib/diag_calc.ts";
import { attemptOf, DIAG, testDateIn } from "../../lib/diag_data.ts";
import { batchKind, batchList, deleteAttempts, hiddenSessions, inRecordsBatch, lockDeletes, recordsAdmin, restoreAttempts, restoreBatch } from "../../lib/diag_delete.ts";
import { lockSessions } from "../../lib/diag_locks.ts";
import { lockForRename, renameLink } from "../../lib/diag_rename.ts";
import { RECORDS_NEED } from "../../lib/bank_data.ts";

/** 한 번에 주는 기록 수. 화면의 연도·학년 거르기와 정렬은 받은 줄 안에서만 되므로 잘리면 선생님께는 기록이 사라진 것처럼 보인다.
 *  쪽 나누기 대신 한도를 넉넉히 둔다: 쪽마다 다시 부르면 요청마다 같은 정렬을 또 하고, 거르기도 받은 쪽 안에서만 맞는다. 그래도 넘으면 more 로 알린다 */
export const LIST_MAX = 5000;
async function list(tx: Tx, ws: string, paperId: number | null, deleted: boolean) {
  const rows = await tx`select a.id::int as id, p.id::int as paper_id, p.name as paper_title, a.taker_name, a.grade_at, a.class_name, a.status, a.grade_status, a.source,
      a.test_date, a.started_at, a.submitted_at, a.is_overtime, a.total_score::float8 as total, a.max_score::float8 as max, a.deleted_at, a.deleted_batch::int as batch, a.ver
    from assess.attempts a join assess.assessments x on x.id = a.assessment_id join bank.papers p on p.assessment_id = x.id
    where x.workspace_id = ${ws} and x.kind = 'diag' and a.kind = 'diag' and (${paperId}::bigint is null or p.id = ${paperId})
      and (case when ${deleted} then a.deleted_at is not null else a.deleted_at is null end)
    order by coalesce(a.submitted_at, a.started_at, a.test_date::timestamptz, a.created_at) desc, a.id desc limit ${LIST_MAX + 1}`;
  return rows.length > LIST_MAX ? { rows: rows.slice(0, LIST_MAX), more: true } : { rows: [...rows] };
}
/** 응답 목록: rows(최근 LIST_MAX) · more(더 오래된 기록이 남음) · 삭제한 기록이면 묶음(남은 수)도 */
async function listOut(tx: Tx, ws: string, paperId: number | null, deleted: boolean) {
  return { ...(await list(tx, ws, paperId, deleted)), ...(deleted ? { batches: await batchList(tx, ws, paperId) } : {}) };
}

export default [
  /** 응시 기록 목록: { paper_id?, deleted? } → rows(최근 LIST_MAX) · more?(더 있음) */
  defineAction({
    name: "diagAttempts", who: { area: DIAG, need: "viewer" },
    run: async ({ tx, ws, me, body }) => {
      if (body.deleted === true) await requireArea(tx, me, ws, DIAG, "editor"); // 삭제한 기록 목록은 편집만(되살리기와 같은 권한)
      return { ok: true, ...(await listOut(tx, ws, numOpt(body.paper_id, "시험지 번호"), body.deleted === true)) };
    },
  }),

  /** 고치기(학급 지정 등): { id, ver, values: { taker_name?, grade?, class_name?, test_date? }, link? } → rows · 그사이 바뀜 { conflict }
   *  · 명부 학생과 이은 응시의 이름을 다른 사람으로 고치면 { ask_link: 이은 학생 }(link 'ask' 로 보낸 화면 — 답은 link 'cut' 풀기 · 'keep' 그대로, lib/diag_rename.ts) */
  defineAction({
    name: "diagAttemptSave", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      await lockForRename(tx, ws, body.link);
      const a = await attemptOf(tx, ws, body.id, true);
      const v = (body.values && typeof body.values === "object" ? body.values : {}) as Record<string, unknown>;
      const name = v.taker_name === undefined ? a.taker_name : textIn(v.taker_name, 40, "이름", true).trim();
      if (!name) fail("이름을 넣으세요.");
      const grade = v.grade === undefined ? a.grade_at : normGrade(textIn(v.grade, 10, "학년", true)) || null;
      const cls = v.class_name === undefined ? a.class_name : textIn(v.class_name, 40, "학급", true).trim();
      if (verIn(body.ver) !== a.ver) {
        // 답만 잃고 그대로 다시 누른 것: 마지막으로 고친 사람이 나이고 보낸 칸이 이미 그 값이면 앞 저장이 들어간 것이다(다른 분이 고쳤다고 하지 않음)
        const [same] = await tx`select 1 from assess.attempts where id = ${a.id} and updated_by = ${me.email} and taker_name = ${name} and grade_at is not distinct from ${grade} and class_name = ${cls}
          and (${v.test_date === undefined} or test_date is not distinct from ${v.test_date === undefined ? null : testDateIn(v.test_date)}::date)`;
        return { ok: true, ...(same ? { again: true } : { conflict: true }), ...(await list(tx, ws, null, false)) };
      }
      const ask_link = await renameLink(tx, { ws, id: a.id, was: a.taker_name, now: name, link: body.link, by: me.email });
      if (ask_link) return { ok: true, need_ack: true, ask_link, ...(await list(tx, ws, null, false)) };
      await tx`update assess.attempts set taker_name = ${name}, grade_at = ${grade}, class_name = ${cls},
               test_date = case when ${v.test_date === undefined} then test_date else ${testDateIn(v.test_date)}::date end,
               ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${a.id}`;
      await log(tx, me.email, "진단 응시 기록 고치기", { id: a.id }, ws, DIAG);
      return { ok: true, ...(await list(tx, ws, null, false)) };
    },
  }),

  /** 지우기·되살리기: { id, ver, restore? } → rows · 여럿(원본 BULK_DELETE_STUDENTS, R-14): { items: [{ id, ver }](200개까지), restore? } → { rows, done }
   *  여럿은 모두 되거나 하나도 안 됨 — 하나라도 그사이 바뀌었으면 아무것도 바꾸지 않고 { conflict }.
   *  여럿 삭제는 묶음으로 남는다. 학생 기록 비우기 묶음에 든 응시를 되살리려면 비우기와 같은 권한(문제은행 관리 + 성적·온라인 진단 관리) */
  defineAction({
    name: "diagAttemptDelete", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const restore = body.restore === true;
      await lockDeletes(tx, ws);
      const raw = body.items !== undefined ? body.items : [{ id: body.id, ver: body.ver }];
      const many = body.items !== undefined;
      if (many && (!Array.isArray(raw) || !raw.length || raw.length > 200)) fail("고른 기록은 1~200건이어야 합니다.");
      const its = (raw as Record<string, unknown>[]).map((x) => ({ id: x?.id, ver: verIn(x?.ver) }));
      if (new Set(its.map((x) => String(x.id))).size !== its.length) fail("같은 기록이 두 번 들어 있습니다.");
      // 차례: 입장 코드 줄 → 응시 줄(되살리기는 입장 코드 숨김을 푼다 — 학생 제출과 같은 차례, lib/diag_locks.ts).
      //   되살리기는 그 응시가 든 비우기 묶음이 숨긴 다른 코드 줄도 여기서 먼저 잡는다 — restoreAttempts 가 응시 줄(9)을 쥔 채 코드 줄(6)을 기다리지 않게(검수 Rv287 L1)
      const aids = its.map((x) => Number(x.id)).filter((n) => Number.isSafeInteger(n) && n > 0);
      await lockSessions(tx, { ws, attemptIds: aids, ids: restore ? await hiddenSessions(tx, aids) : [] });
      const got = [];
      for (const x of [...its].sort((p, q) => Number(p.id) - Number(q.id))) got.push({ a: await attemptOf(tx, ws, x.id, true, false), ver: x.ver }); // 번호 차례로 잠금(교착 막기)
      if (got.some((g) => g.a.ver !== g.ver)) return { ok: true, conflict: true, ...(await listOut(tx, ws, null, restore)) };
      const ids = got.filter((g) => (restore ? g.a.deleted_at : !g.a.deleted_at)).map((g) => g.a.id);
      if (ids.length) {
        if (restore) {
          if (await inRecordsBatch(tx, ids) && !(await recordsAdmin(tx, me, ws))) fail(RECORDS_NEED, 403, "forbidden");
          await restoreAttempts(tx, ws, ids, me.email);
        } else await deleteAttempts(tx, { ws, ids, by: me.email, kind: "attempts" });
        await log(tx, me.email, restore ? (many ? "진단 응시 기록 여럿 되살리기" : "진단 응시 기록 되살리기") : (many ? "진단 응시 기록 여럿 삭제" : "진단 응시 기록 삭제"),
          many ? { ids } : { id: ids[0] }, ws, DIAG);
      }
      return { ok: true, ...(many ? { done: ids.length } : {}), ...(await listOut(tx, ws, null, restore)) };
    },
  }),

  /** 묶음 전체 되살리기: { id(묶음 번호) } → { restored, same?, rows, batches }. 학생 기록 비우기 묶음은 비우기와 같은 권한 */
  defineAction({
    name: "diagAttemptBatchRestore", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const id = numIn(body.id, "묶음 번호");
      await lockDeletes(tx, ws);
      const kind = await batchKind(tx, ws, id);
      if (!kind) fail("없는 묶음입니다. 목록을 다시 불러온 뒤 해 주세요.", 404, "not_found");
      if (kind === "records" && !(await recordsAdmin(tx, me, ws))) fail(RECORDS_NEED, 403, "forbidden");
      const r = await restoreBatch(tx, ws, id, me.email);
      if (!r.same) await log(tx, me.email, "진단 응시 기록 묶음 되살리기", { batch: id, kind, n: r.restored }, ws, DIAG);
      return { ok: true, restored: r.restored, ...(r.same ? { same: true } : {}), ...(await listOut(tx, ws, null, true)) };
    },
  }),
];
