// 온라인 진단 › 문제은행 되살리기 상자(bank.trash, 0034) · 학생 기록 비우기(대조서 S-18 — 원본 RESET_DB 는 시트 줄을 지워 되살릴 수 없었다).
//   지운 문항·묶음(편집)·시험지 비우기(관리)·학생 기록 비우기(관리)를 시험지마다 보여 주고 한 번 되살린다.
//   학생 기록 비우기: 그 시험지의 응시 줄에 지운 표시(deleted_at — 응시 기록 삭제와 같은 표시, 성적표·통계에서 빠짐) ·
//     입장 코드는 응시 관리 목록에서 숨기고(cleared_at) 아직 쓰지 않았거나 시험 중인 코드는 폐기한다(되살려도 폐기는 그대로 — 새 코드를 발급).
//     시험지 이름을 다시 적어야 한다(잘못 누름 막기). dry: true 면 지울 수만 센다.
//     센 뒤에 학생이 시작 · 제출했거나 다른 분이 지웠으면(seen 이 다름) 비우지 않고 지금 수로 되묻는다 — 창에서 못 본 기록을 비우거나 풀던 시험을 끊지 않게(틀378).
//     응시 지우기·되살리기는 응시 기록 화면과 한 길(lib/diag_delete.ts) — 비운 응시는 묶음 하나로 남아 응시 기록 '삭제한 기록'에도 묶음 한 줄로 보이고,
//     거기서 하나씩 되살려도 이 상자의 남은 수가 맞게 준다(마지막 하나가 돌아오면 이 줄도 닫힘).
//   여럿 삭제 묶음(kind attempts)은 응시 기록 화면에서 다룬다 — 이 상자 목록에는 보이지 않는다.
//   동시에: 같은 시험지 잠금(lockPaper) · 상자 줄 잠금(for update) — 두 번 되살리기는 뒤의 것이 '이미 되살림'을 받는다.
//     응시를 건드리는 것(학생 기록 비우기 · 응시 묶음 되살리기)은 응시 지우기 잠금(lockDeletes)을 시험지보다 먼저 잡는다 — 응시 기록의 여럿 삭제는
//     lockDeletes 를 잡은 채 묶음 줄을 넣어 시험지 줄에 외래 키 잠금을 걸므로, 시험지를 먼저 잡고 lockDeletes 를 기다리면 교착(40P01)이 났다(검수 Rv282 1).
//     비우기는 시험지 잠금 → 시험지 줄 → 입장 코드 줄 → 응시 줄 차례(시험지 줄을 먼저 잡으면 문항 저장·삭제·되살리기의 외래 키 잠금과 교착 — Rv285 1,
//     응시 줄을 먼저 고치면 학생 제출(입장 코드 줄 → 응시 줄)과 교착 — Rv285 2). 전체 차례는 lib/diag_locks.ts.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { areaOpen } from "../../lib/area_open.ts";
import { fail, numIn, sha256 } from "../../lib/util.ts";
import { BANK, diagAdmin, lockPaper, paperLocked, paperOf, paperParts, RECORDS_NEED, textIn } from "../../lib/bank_data.ts";
import { restoreBundle, restoreClear, restoreQuestion } from "../../lib/bank_trash.ts";
import { deleteAttempts, lockDeletes, recordsAdmin, restoreBatch } from "../../lib/diag_delete.ts";
import { lockAttempts, lockSessions } from "../../lib/diag_locks.ts";

const ADMIN_KINDS = ["clear", "records"];
async function list(tx: Tx, ws: string, paperId: number) {
  return await tx`select t.id::int as id, t.kind, t.label, t.deleted_at, coalesce(u.name, t.deleted_by) as deleted_by_name
    from bank.trash t left join core.users u on u.email = t.deleted_by
    where t.workspace_id = ${ws} and t.paper_id = ${paperId} and t.restored_at is null and t.kind <> 'attempts' order by t.deleted_at desc, t.id desc limit 200`;
}
/** 시험지의 진단 시험에서 지금 비울 것: 응시 줄(지운 표시 없는 것) · 목록에 보이는 입장 코드 · 그 가운데 아직 쓸 수 있는 코드.
 *  seen = 그 응시 번호와 코드 상태의 지문(수가 같아도 다른 기록이면 다름) */
async function recordsOf(tx: Tx, ws: string, paperId: number, assessmentId: number | null) {
  const attempts = assessmentId == null ? [] : (await tx`select id::int as id from assess.attempts where assessment_id = ${assessmentId} and deleted_at is null order by id`).map((r) => r.id as number);
  const ss = await tx`select id::int as id, status from assess.diag_sessions where workspace_id = ${ws} and paper_id = ${paperId} and cleared_at is null order by id`;
  const seen = await sha256(JSON.stringify([attempts, ss.map((r) => [r.id, r.status])]));
  return { seen, attempts, sessions: ss.map((r) => r.id as number), live: ss.filter((r) => r.status === "open" || r.status === "active").map((r) => r.id as number) };
}

export default [
  /** 되살리기 상자: { paper_id } → rows(아직 되살리지 않은 것, 최근 차례) */
  defineAction({
    name: "bankTrash", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, body }) => {
      const p = await paperOf(tx, ws, body.paper_id);
      return { ok: true, rows: await list(tx, ws, p.id) };
    },
  }),

  /** 되살리기: { id } → rows + 시험지의 문항·묶음(parts) · 이미 되살렸으면 same */
  defineAction({
    name: "bankTrashRestore", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const id = numIn(body.id, "되살릴 번호");
      const [t0] = await tx`select paper_id::int as paper_id, kind from bank.trash where id = ${id} and workspace_id = ${ws}`;
      if (!t0) fail("없는 항목입니다. 목록을 다시 불러온 뒤 해 주세요.", 404, "not_found");
      if (ADMIN_KINDS.includes(t0.kind) && !(await areaOpen(tx, me, ws, BANK, "admin"))) fail("시험지 비우기·학생 기록 비우기는 문제은행 관리 권한이 있어야 되살릴 수 있습니다.", 403, "forbidden");
      if (t0.kind === "records" && !(await diagAdmin(tx, me, ws))) fail(RECORDS_NEED, 403, "forbidden");
      if (t0.kind === "attempts" && !(await recordsAdmin(tx, me, ws))) fail(RECORDS_NEED, 403, "forbidden"); // 여럿 삭제 묶음은 응시 기록 화면 몫 — 이 길로는 관리 둘만
      if (t0.kind === "records" || t0.kind === "attempts") await lockDeletes(tx, ws); // 차례: 응시 지우기 → 시험지(맨 위 '동시에', Rv282 1)
      const p = await paperOf(tx, ws, t0.paper_id);
      await lockPaper(tx, p.id);
      const out = async (extra: Record<string, unknown>) => ({ ok: true, ...extra, rows: await list(tx, ws, p.id), ...(await paperParts(tx, ws, p.id)) });
      if (t0.kind === "records" || t0.kind === "attempts") { // 응시 묶음: 입장 코드 줄 → 응시 줄 → 상자 줄 차례는 restoreBatch 가 잡는다(lib/diag_locks.ts)
        const b = await restoreBatch(tx, ws, id, me.email); // 되살린 것으로 표시까지 함
        if (b.same) return await out({ same: true });
        await log(tx, me.email, "되살리기", { paper_id: p.id, trash: id, kind: t0.kind, n: b.restored }, ws, BANK);
        return await out({ restored: b.restored, kind: t0.kind });
      }
      const [t] = await tx`select kind, label, data, restored_at from bank.trash where id = ${id} for update`;
      if (t.restored_at) return await out({ same: true });
      let n = 0;
      if (t.kind === "question") {
        if ((await tx`select count(*)::int as n from bank.questions where paper_id = ${p.id}`)[0].n >= 999) fail("문항이 999개라 더 되살릴 수 없습니다.");
        await restoreQuestion(tx, ws, p.id, t.data, me.email); n = 1;
      } else if (t.kind === "bundle") {
        await restoreBundle(tx, ws, p.id, t.data, me.email); n = 1;
      } else {
        n = await restoreClear(tx, ws, p.id, t.data, me.email);
      }
      await tx`update bank.trash set restored_at = now(), restored_by = ${me.email} where id = ${id}`;
      await log(tx, me.email, "되살리기", { paper_id: p.id, trash: id, kind: t.kind, n }, ws, BANK);
      return await out({ restored: n, kind: t.kind });
    },
  }),

  /** 학생 기록 비우기: { id(시험지), name(시험지 이름 다시 적기), dry?, seen?(창이 센 때의 지문) } → dry 면 수와 seen 만 · 센 뒤에 바뀌었으면 비우지 않고 { need_ack, ask_now(지금 수), seen } · 아니면 비운 수.
   *  seen 을 보내지 않는 옛 화면은 전처럼 견주지 않는다 */
  defineAction({
    name: "bankRecordsClear", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      if (!(await diagAdmin(tx, me, ws))) fail(RECORDS_NEED, 403, "forbidden");
      await lockDeletes(tx, ws); // 차례: 응시 지우기 → 시험지 → 시험지 줄 → 입장 코드 줄 → 응시 줄(맨 위 '동시에') — 응시 기록 화면의 지우기·되살리기와 섞이지 않게 세기 전에
      const p = await paperLocked(tx, ws, body.id);
      if (body.dry !== true) await lockSessions(tx, { paperId: p.id }); // 세기만 할 때는 학생 응시를 기다리게 하지 않는다
      const r = await recordsOf(tx, ws, p.id, p.assessment_id);
      const counts = { attempts: r.attempts.length, sessions: r.sessions.length, live: r.live.length };
      if (body.dry === true) return { ok: true, ...counts, seen: r.seen };
      if (textIn(body.name, 80, "시험지 이름", true) !== p.name.trim()) fail("시험지 이름이 맞지 않습니다. 이름을 그대로 다시 적어 주세요.", 400, "name");
      if (!r.attempts.length && !r.sessions.length) return { ok: true, same: true, ...counts };
      if (body.seen != null && String(body.seen) !== r.seen) return { ok: true, need_ack: true, ask_now: counts, seen: r.seen };
      await lockAttempts(tx, r.attempts);
      const { at } = await deleteAttempts(tx, { ws, ids: r.attempts, by: me.email, kind: "records", paperId: p.id,
        label: `학생 기록 비우기 · 응시 ${r.attempts.length}건 · 입장 코드 ${r.sessions.length}개`, extra: { sessions: r.sessions, revoked: r.live } });
      if (r.live.length) await tx`update assess.diag_sessions set status = 'revoked', revoked_at = now(), revoked_by = ${me.email}, ver = ver + 1, updated_at = now()
        where id = any(${r.live}::bigint[])`;
      if (r.sessions.length) await tx`update assess.diag_sessions set cleared_at = ${at}::timestamptz, ver = ver + 1, updated_at = now() where id = any(${r.sessions}::bigint[])`;
      await log(tx, me.email, "학생 기록 비우기", { paper_id: p.id, ...counts }, ws, BANK);
      return { ok: true, ...counts };
    },
  }),
];
