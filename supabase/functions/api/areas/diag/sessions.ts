// 온라인 진단 › 응시 관리(성적·온라인 진단 편집): 1회용 입장 코드 발급 · 폐기 · 이어하기 코드 다시 발급. 설계 Dg8 3-2·3-3.
//   코드 글자는 발급 응답에 한 번만 나가고 DB 에는 지문(sha256)만 둔다(다시 보여 줄 수 없음 — 잃으면 폐기 뒤 새로 발급).
//   응시자(이름·학년·학급)는 발급 때 선생님이 적고 학생은 고치지 못한다. 학생은 코드와 이름을 함께 넣어 들어온다.
//   이어하기: 시작했지만 제출 전인 세션에 새 코드를 주면 옛 세션 토큰은 끊기고, 새 코드로 들어오면 같은 응시 줄(답·시간·듣기 기록 그대로)로 이어진다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { resendOf } from "../../lib/resend.ts";
import { fail, numIn, numOpt } from "../../lib/util.ts";
import { codeExpiresAt, entryCodeHash, newEntryCode, timeLimitMin } from "../../lib/diag_exam_rules.ts";
import { textIn } from "../../lib/bank_data.ts";
import { normGrade } from "../../lib/diag_calc.ts";
import { DIAG, paperAssessment } from "../../lib/diag_data.ts";

async function list(tx: Tx, ws: string, paperId: number | null) {
  return await tx`select s.id::int as id, s.paper_id::int as paper_id, p.name as paper_title, s.taker_name, s.grade, s.class_name, s.status, s.fails,
      s.time_limit_min, s.code_expires_at, s.started_at, s.submitted_at, s.created_at, s.attempt_id::int as attempt_id, s.ver, coalesce(u.name, s.created_by) as created_by_name
    from assess.diag_sessions s join bank.papers p on p.id = s.paper_id left join core.users u on u.email = s.created_by
    where s.workspace_id = ${ws} and (${paperId}::bigint is null or s.paper_id = ${paperId}) order by s.created_at desc, s.id desc limit 300`;
}
const sessionOfWs = async (tx: Tx, ws: string, id: unknown) => {
  const [s] = await tx`select id::int as id, status, attempt_id::int as attempt_id, ver from assess.diag_sessions where id = ${numIn(id, "응시 번호")} and workspace_id = ${ws} for update`;
  if (!s) fail("없는 응시입니다. 목록을 새로 불러온 뒤 다시 하세요.", 404, "not_found");
  return s;
};
/** 겹치지 않는 새 코드(지문이 겹치면 다시 뽑음) */
async function freshCode(tx: Tx): Promise<{ code: string; hash: string }> {
  for (let i = 0; i < 5; i++) {
    const code = newEntryCode(), hash = (await entryCodeHash(code))!;
    if (!(await tx`select 1 from assess.diag_sessions where code_hash = ${hash}`).length) return { code, hash };
  }
  return fail("코드를 만들지 못했습니다. 다시 해 주세요.", 500, "server");
}

export default [
  /** 응시 목록: { paper_id? } → rows(최근 300) */
  defineAction({
    name: "diagSessions", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, body }) => ({ ok: true, rows: await list(tx, ws, numOpt(body.paper_id, "시험지 번호")) }),
  }),

  /** 코드 발급: { client_key, paper_id, taker_name, grade, class_name?, hours? } → { id, code(한 번만), expires_at } */
  defineAction({
    name: "diagSessionIssue", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const p = await paperAssessment(tx, ws, body.paper_id);
      const [live] = await tx`select time_limit_min, deleted_at from bank.papers where id = ${p.id}`;
      if (live.deleted_at) fail("지운 시험지로는 코드를 발급할 수 없습니다.");
      const name = textIn(body.taker_name, 40, "응시자 이름", true).trim();
      if (!name) fail("응시자 이름을 넣으세요.");
      const grade = normGrade(textIn(body.grade ?? "", 10, "학년", true));
      const cls = textIn(body.class_name ?? "", 40, "학급", true).trim();
      const rs = await resendOf(tx, ws, "diagSessionIssue", body.client_key, me.email);
      if (rs.had) return { ok: true, again: true, id: Number(rs.had), rows: await list(tx, ws, null) };
      const { code, hash } = await freshCode(tx);
      const exp = codeExpiresAt(new Date(), typeof body.hours === "number" ? body.hours : undefined);
      const [s] = await tx`insert into assess.diag_sessions (workspace_id, paper_id, code_hash, taker_name, grade, class_name, time_limit_min, code_expires_at, created_by)
        values (${ws}, ${p.id}, ${hash}, ${name}, ${grade}, ${cls}, ${timeLimitMin(live.time_limit_min)}, ${exp}, ${me.email}) returning id::int as id`;
      await rs.keep(s.id as number);
      await log(tx, me.email, "진단 입장 코드 발급", { id: s.id, paper_id: p.id }, ws, DIAG);
      return { ok: true, id: s.id, code, expires_at: exp.toISOString(), rows: await list(tx, ws, null) };
    },
  }),

  /** 폐기: { id } — 아직 제출 전(발급됨·응시 중)만. 응시 중이면 그 화면은 다음 저장부터 막힌다(답은 남음) */
  defineAction({
    name: "diagSessionRevoke", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const s = await sessionOfWs(tx, ws, body.id);
      if (s.status === "locked") fail("이미 제출한 응시는 폐기할 수 없습니다.", 409, "submitted");
      if (s.status !== "revoked") {
        await tx`update assess.diag_sessions set status = 'revoked', revoked_at = now(), revoked_by = ${me.email}, ver = ver + 1, updated_at = now() where id = ${s.id}`;
        await log(tx, me.email, "진단 입장 코드 폐기", { id: s.id }, ws, DIAG);
      }
      return { ok: true, rows: await list(tx, ws, null) };
    },
  }),

  /** 이어하기 코드: { id, hours? } → { code(한 번만) } — 시작했고 제출 전인 응시만. 옛 세션 토큰은 끊김 */
  defineAction({
    name: "diagSessionResume", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const s = await sessionOfWs(tx, ws, body.id);
      if (s.status === "locked") fail("이미 제출한 응시는 이어 할 수 없습니다.", 409, "submitted");
      if (!s.attempt_id) fail("아직 시작하지 않은 응시입니다. 처음 발급한 코드를 쓰거나 폐기 뒤 새로 발급하세요.", 409, "not_started");
      const [a] = await tx`select status from assess.attempts where id = ${s.attempt_id}`;
      if (a?.status !== "in_progress") fail("이어 할 수 없는 응시입니다.", 409, "not_started");
      const { code, hash } = await freshCode(tx);
      const exp = codeExpiresAt(new Date(), typeof body.hours === "number" ? body.hours : undefined);
      await tx`update assess.diag_sessions set status = 'open', code_hash = ${hash}, session_hash = null, fails = 0, code_expires_at = ${exp},
               revoked_at = null, revoked_by = '', ver = ver + 1, updated_at = now() where id = ${s.id}`;
      await log(tx, me.email, "진단 이어하기 코드 발급", { id: s.id }, ws, DIAG);
      return { ok: true, id: s.id, code, expires_at: exp.toISOString(), rows: await list(tx, ws, null) };
    },
  }),
];
