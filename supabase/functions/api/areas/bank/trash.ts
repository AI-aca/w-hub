// 온라인 진단 › 문제은행 되살리기 상자(bank.trash, 0034) · 학생 기록 비우기(대조서 S-18 — 원본 RESET_DB 는 시트 줄을 지워 되살릴 수 없었다).
//   지운 문항·묶음(편집)·시험지 비우기(관리)·학생 기록 비우기(관리)를 시험지마다 보여 주고 한 번 되살린다.
//   학생 기록 비우기: 그 시험지의 응시 줄에 지운 표시(deleted_at — 응시 기록 삭제와 같은 표시, 성적표·통계에서 빠짐) ·
//     입장 코드는 응시 관리 목록에서 숨기고(cleared_at) 아직 쓰지 않았거나 시험 중인 코드는 폐기한다(되살려도 폐기는 그대로 — 새 코드를 발급).
//     시험지 이름을 다시 적어야 한다(잘못 누름 막기). dry: true 면 지울 수만 센다.
//   동시에: 같은 시험지 잠금(lockPaper) · 상자 줄 잠금(for update) — 두 번 되살리기는 뒤의 것이 '이미 되살림'을 받는다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { areaOpen } from "../../lib/area_open.ts";
import { fail, numIn } from "../../lib/util.ts";
import { BANK, diagAdmin, lockPaper, paperOf, paperParts, RECORDS_NEED, textIn } from "../../lib/bank_data.ts";
import { restoreBundle, restoreClear, restoreQuestion } from "../../lib/bank_trash.ts";

const ADMIN_KINDS = ["clear", "records"];
async function list(tx: Tx, ws: string, paperId: number) {
  return await tx`select t.id::int as id, t.kind, t.label, t.deleted_at, coalesce(u.name, t.deleted_by) as deleted_by_name
    from bank.trash t left join core.users u on u.email = t.deleted_by
    where t.workspace_id = ${ws} and t.paper_id = ${paperId} and t.restored_at is null order by t.deleted_at desc, t.id desc limit 200`;
}
/** 시험지의 진단 시험에서 지금 비울 것: 응시 줄(지운 표시 없는 것) · 목록에 보이는 입장 코드 · 그 가운데 아직 쓸 수 있는 코드 */
async function recordsOf(tx: Tx, ws: string, paperId: number, assessmentId: number | null) {
  const attempts = assessmentId == null ? [] : (await tx`select id::int as id from assess.attempts where assessment_id = ${assessmentId} and deleted_at is null order by id`).map((r) => r.id as number);
  const ss = await tx`select id::int as id, status from assess.diag_sessions where workspace_id = ${ws} and paper_id = ${paperId} and cleared_at is null order by id`;
  return { attempts, sessions: ss.map((r) => r.id as number), live: ss.filter((r) => r.status === "open" || r.status === "active").map((r) => r.id as number) };
}

export default [
  /** 되살리기 상자: { paper_id } → rows(아직 되살리지 않은 것, 최근 차례) */
  defineAction({
    name: "bankTrash", who: { area: BANK, need: "editor" },
    run: async ({ tx, ws, body }) => {
      const p = await paperOf(tx, ws, body.paper_id);
      return { ok: true, rows: await list(tx, ws, p.id) };
    },
  }),

  /** 되살리기: { id } → rows + 시험지의 문항·묶음(parts) · 이미 되살렸으면 same */
  defineAction({
    name: "bankTrashRestore", who: { area: BANK, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const id = numIn(body.id, "되살릴 번호");
      const [t0] = await tx`select paper_id::int as paper_id, kind from bank.trash where id = ${id} and workspace_id = ${ws}`;
      if (!t0) fail("없는 항목입니다. 목록을 새로 불러온 뒤 다시 하세요.", 404, "not_found");
      if (ADMIN_KINDS.includes(t0.kind) && !(await areaOpen(tx, me, ws, BANK, "admin"))) fail("시험지 비우기·학생 기록 비우기는 문제은행 관리 권한이 있어야 되살릴 수 있습니다.", 403, "forbidden");
      if (t0.kind === "records" && !(await diagAdmin(tx, me, ws))) fail(RECORDS_NEED, 403, "forbidden");
      const p = await paperOf(tx, ws, t0.paper_id);
      await lockPaper(tx, p.id);
      const [t] = await tx`select kind, label, data, restored_at from bank.trash where id = ${id} for update`;
      const out = async (extra: Record<string, unknown>) => ({ ok: true, ...extra, rows: await list(tx, ws, p.id), ...(await paperParts(tx, ws, p.id)) });
      if (t.restored_at) return await out({ same: true });
      let n = 0;
      if (t.kind === "question") {
        if ((await tx`select count(*)::int as n from bank.questions where paper_id = ${p.id}`)[0].n >= 999) fail("문항이 999개라 더 되살릴 수 없습니다.");
        await restoreQuestion(tx, ws, p.id, t.data, me.email); n = 1;
      } else if (t.kind === "bundle") {
        await restoreBundle(tx, ws, p.id, t.data, me.email); n = 1;
      } else if (t.kind === "clear") {
        n = await restoreClear(tx, ws, p.id, t.data, me.email);
      } else {
        const d = t.data as { attempts: number[]; sessions: number[]; at: string };
        const a = p.assessment_id == null ? [] : await tx`update assess.attempts set deleted_at = null, deleted_by = '', ver = ver + 1, updated_by = ${me.email}, updated_at = now()
          where assessment_id = ${p.assessment_id} and id = any(${d.attempts}::bigint[]) and deleted_at = ${d.at}::timestamptz returning id`;
        await tx`update assess.diag_sessions set cleared_at = null, ver = ver + 1, updated_at = now() where paper_id = ${p.id} and id = any(${d.sessions}::bigint[]) and cleared_at = ${d.at}::timestamptz`;
        n = a.length;
      }
      await tx`update bank.trash set restored_at = now(), restored_by = ${me.email} where id = ${id}`;
      await log(tx, me.email, "되살리기", { paper_id: p.id, trash: id, kind: t.kind, n }, ws, BANK);
      return await out({ restored: n, kind: t.kind });
    },
  }),

  /** 학생 기록 비우기: { id(시험지), ver?, name(시험지 이름 다시 적기), dry? } → dry 면 수만 · 아니면 비운 수 */
  defineAction({
    name: "bankRecordsClear", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      if (!(await diagAdmin(tx, me, ws))) fail(RECORDS_NEED, 403, "forbidden");
      const p = await paperOf(tx, ws, body.id, true, true);
      await lockPaper(tx, p.id);
      const r = await recordsOf(tx, ws, p.id, p.assessment_id);
      const counts = { attempts: r.attempts.length, sessions: r.sessions.length, live: r.live.length };
      if (body.dry === true) return { ok: true, ...counts };
      if (textIn(body.name, 80, "시험지 이름", true) !== p.name.trim()) fail("시험지 이름이 맞지 않습니다. 이름을 그대로 다시 적어 주세요.", 400, "name");
      if (!r.attempts.length && !r.sessions.length) return { ok: true, same: true, ...counts };
      const [{ at }] = await tx`select now()::text as at`;
      if (r.attempts.length) await tx`update assess.attempts set deleted_at = ${at}::timestamptz, deleted_by = ${me.email}, ver = ver + 1, updated_by = ${me.email}, updated_at = now()
        where id = any(${r.attempts}::bigint[])`;
      if (r.live.length) await tx`update assess.diag_sessions set status = 'revoked', revoked_at = now(), revoked_by = ${me.email}, ver = ver + 1, updated_at = now()
        where id = any(${r.live}::bigint[])`;
      if (r.sessions.length) await tx`update assess.diag_sessions set cleared_at = ${at}::timestamptz, ver = ver + 1, updated_at = now() where id = any(${r.sessions}::bigint[])`;
      await tx`insert into bank.trash (workspace_id, paper_id, kind, label, data, deleted_by)
        values (${ws}, ${p.id}, 'records', ${`학생 기록 비우기 · 응시 ${r.attempts.length}건 · 입장 코드 ${r.sessions.length}개`},
                ${tx.json({ attempts: r.attempts, sessions: r.sessions, revoked: r.live, at } as never)}, ${me.email})`;
      await log(tx, me.email, "학생 기록 비우기", { paper_id: p.id, ...counts }, ws, BANK);
      return { ok: true, ...counts };
    },
  }),
];
