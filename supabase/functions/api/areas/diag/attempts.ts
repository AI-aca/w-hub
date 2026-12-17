// 온라인 진단 › 응시 기록(보기 = 성적·온라인 진단 보기, 고치기·지우기 = 편집). 원본 학생DB 시트 목록·학급 지정·지우기.
//   지우기는 표시만(deleted_at) — 되살리기 가능. 지운 기록은 성적표 모집단·통계·학급 평균 계산에서 빠진다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, numOpt } from "../../lib/util.ts";
import { requireArea } from "../../lib/perm.ts";
import { textIn, verIn } from "../../lib/bank_data.ts";
import { normGrade } from "../../lib/diag_calc.ts";
import { attemptOf, DIAG } from "../../lib/diag_data.ts";

async function list(tx: Tx, ws: string, paperId: number | null, deleted: boolean) {
  return await tx`select a.id::int as id, p.id::int as paper_id, p.name as paper_title, a.taker_name, a.grade_at, a.class_name, a.status, a.grade_status, a.source,
      a.test_date, a.started_at, a.submitted_at, a.is_overtime, a.total_score::float8 as total, a.max_score::float8 as max, a.deleted_at, a.ver
    from assess.attempts a join assess.assessments x on x.id = a.assessment_id join bank.papers p on p.assessment_id = x.id
    where x.workspace_id = ${ws} and x.kind = 'diag' and (${paperId}::bigint is null or p.id = ${paperId})
      and (case when ${deleted} then a.deleted_at is not null else a.deleted_at is null end)
    order by coalesce(a.submitted_at, a.started_at, a.test_date::timestamptz, a.created_at) desc, a.id desc limit 1000`;
}
const dateIn = (v: unknown): string | null => {
  if (v == null || v === "") return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v))) fail("응시일은 2026-12-17 꼴로 넣으세요.");
  return v as string;
};

export default [
  /** 응시 기록 목록: { paper_id?, deleted? } → rows(최근 1000) */
  defineAction({
    name: "diagAttempts", who: { area: DIAG, need: "viewer" },
    run: async ({ tx, ws, me, body }) => {
      if (body.deleted === true) await requireArea(tx, me, ws, DIAG, "editor"); // 삭제한 기록 목록은 편집만(되살리기와 같은 권한)
      return { ok: true, rows: await list(tx, ws, numOpt(body.paper_id, "시험지 번호"), body.deleted === true) };
    },
  }),

  /** 고치기(학급 지정 등): { id, ver, values: { taker_name?, grade?, class_name?, test_date? } } → rows · 그사이 바뀜 { conflict } */
  defineAction({
    name: "diagAttemptSave", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const a = await attemptOf(tx, ws, body.id, true);
      if (verIn(body.ver) !== a.ver) return { ok: true, conflict: true, rows: await list(tx, ws, null, false) };
      const v = (body.values && typeof body.values === "object" ? body.values : {}) as Record<string, unknown>;
      const name = v.taker_name === undefined ? a.taker_name : textIn(v.taker_name, 40, "이름", true).trim();
      if (!name) fail("이름을 넣으세요.");
      const grade = v.grade === undefined ? a.grade_at : normGrade(textIn(v.grade, 10, "학년", true)) || null;
      const cls = v.class_name === undefined ? a.class_name : textIn(v.class_name, 40, "학급", true).trim();
      await tx`update assess.attempts set taker_name = ${name}, grade_at = ${grade}, class_name = ${cls},
               test_date = case when ${v.test_date === undefined} then test_date else ${dateIn(v.test_date)}::date end,
               ver = ver + 1, updated_by = ${me.email}, updated_at = now() where id = ${a.id}`;
      await log(tx, me.email, "진단 응시 기록 고치기", { id: a.id }, ws, DIAG);
      return { ok: true, rows: await list(tx, ws, null, false) };
    },
  }),

  /** 지우기·되살리기: { id, ver, restore? } → rows · 여럿(원본 BULK_DELETE_STUDENTS, R-14): { items: [{ id, ver }](200개까지), restore? } → { rows, done }
   *  여럿은 모두 되거나 하나도 안 됨 — 하나라도 그사이 바뀌었으면 아무것도 바꾸지 않고 { conflict } */
  defineAction({
    name: "diagAttemptDelete", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const restore = body.restore === true;
      if (body.items !== undefined) {
        if (!Array.isArray(body.items) || !body.items.length || body.items.length > 200) fail("고른 기록은 1~200건이어야 합니다.");
        const its = (body.items as Record<string, unknown>[]).map((x) => ({ id: x?.id, ver: verIn(x?.ver) }));
        if (new Set(its.map((x) => String(x.id))).size !== its.length) fail("같은 기록이 두 번 들어 있습니다.");
        const got = [];
        for (const x of [...its].sort((p, q) => Number(p.id) - Number(q.id))) got.push({ a: await attemptOf(tx, ws, x.id, true, false), ver: x.ver }); // 번호 차례로 잠금(교착 막기)
        if (got.some((g) => g.a.ver !== g.ver)) return { ok: true, conflict: true, rows: await list(tx, ws, null, restore) };
        const ids = got.filter((g) => (restore ? g.a.deleted_at : !g.a.deleted_at)).map((g) => g.a.id);
        if (ids.length) {
          await tx`update assess.attempts set deleted_at = ${restore ? null : new Date()}, deleted_by = ${restore ? "" : me.email}, ver = ver + 1, updated_by = ${me.email}, updated_at = now()
                   where id = any(${ids}::bigint[])`;
          await log(tx, me.email, restore ? "진단 응시 기록 여럿 되살리기" : "진단 응시 기록 여럿 삭제", { ids }, ws, DIAG);
        }
        return { ok: true, done: ids.length, rows: await list(tx, ws, null, restore) };
      }
      const a = await attemptOf(tx, ws, body.id, true, false);
      if (verIn(body.ver) !== a.ver) return { ok: true, conflict: true, rows: await list(tx, ws, null, restore) };
      if (restore ? a.deleted_at : !a.deleted_at) {
        await tx`update assess.attempts set deleted_at = ${restore ? null : new Date()}, deleted_by = ${restore ? "" : me.email}, ver = ver + 1, updated_by = ${me.email}, updated_at = now()
                 where id = ${a.id}`;
        await log(tx, me.email, restore ? "진단 응시 기록 되살리기" : "진단 응시 기록 삭제", { id: a.id }, ws, DIAG);
      }
      return { ok: true, rows: await list(tx, ws, null, restore) };
    },
  }),
];
