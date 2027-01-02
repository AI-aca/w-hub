// 온라인 진단 › 응시 관리(성적·온라인 진단 편집): 1회용 입장 코드 발급 · 폐기 · 이어하기 코드 다시 발급. 설계 Dg8 3-2·3-3.
//   코드 글자는 발급 응답에 한 번만 나가고 DB 에는 지문(sha256)만 둔다(다시 보여 줄 수 없음 — 잃으면 폐기 뒤 새로 발급).
//   응시자(이름·학년·학급)는 발급 때 선생님이 적고 학생은 고치지 못한다. 학생은 코드와 이름을 함께 넣어 들어온다.
//   폐기 까닭(revoke_why): fails = 학생이 이름을 5번 틀려 응시 화면이 폐기 · teacher = 선생님이 폐기. 제출로 마감한 뒤에도 남는다.
//   제출로 마감(diagSessionClose): 응시 중에 폐기한 응시를 선생님이 제출한 것으로 닫는다(저장된 답으로 1단계 자동 채점 + AI 채점은 뒤에서).
//   이어하기: 시작했지만 제출 전인 세션에 새 코드를 주면 옛 세션 토큰은 끊기고, 새 코드로 들어오면 같은 응시 줄(답·시간 그대로, 듣기는 처음부터 다시)로 이어진다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { fail, numIn, numOpt } from "../../lib/util.ts";
import { codeExpiresAt, entryCodeHash, newEntryCode, timeLimitMin } from "../../lib/diag_exam_rules.ts";
import { textIn, verIn } from "../../lib/bank_data.ts";
import { normGrade } from "../../lib/diag_calc.ts";
import { DIAG, paperAssessment } from "../../lib/diag_data.ts";
import { BY } from "../../lib/diag_exam.ts";
import { gradeStep1All } from "../../lib/diag_grade.ts";
import { aiGradeLater } from "../../lib/diag_ai.ts";
import { cut, wantIn } from "../../lib/diag_more.ts";

/** want = 화면이 바라는 줄 수([더 불러오기]). 단추의 답도 그 시험지 것만 — 작업공간 전체의 최근 것을 주면 다른 시험지 줄에 밀려 이 시험지 줄이 사라진다 */
async function list(tx: Tx, ws: string, paperId: number | null, want: unknown) {
  return cut(await tx`select count(*) over()::int as n, s.id::int as id, s.paper_id::int as paper_id, p.name as paper_title, s.taker_name, s.grade, s.class_name, s.status, s.fails,
      s.time_limit_min, s.code_expires_at, s.started_at, s.submitted_at, s.created_at, s.attempt_id::int as attempt_id, s.ver, coalesce(u.name, s.created_by) as created_by_name,
      case when s.revoked_at is null then '' when s.revoked_by = ${BY} then 'fails' else 'teacher' end as revoke_why
    from assess.diag_sessions s join bank.papers p on p.id = s.paper_id left join core.users u on u.email = s.created_by
    where s.workspace_id = ${ws} and s.cleared_at is null and (${paperId}::bigint is null or s.paper_id = ${paperId}) order by s.created_at desc, s.id desc limit ${wantIn(want)}`);
}
const sessionOfWs = async (tx: Tx, ws: string, id: unknown) => {
  const [s] = await tx`select id::int as id, status, attempt_id::int as attempt_id, paper_id::int as paper_id, ver from assess.diag_sessions where id = ${numIn(id, "응시 번호")} and workspace_id = ${ws} for update`;
  if (!s) fail("없는 응시입니다. 목록을 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return s;
};
/** 화면이 보던 판(ver)이 지금과 다르면 — 그사이 학생이 시작했거나 그만뒀거나, 다른 분이 이어하기 코드를 줌 — 아무것도 바꾸지 않고 새 목록으로 되묻는다.
 *  ver 를 보내지 않는 옛 화면은 물음을 모르므로 묻지 않는다 */
const changed = (body: Record<string, unknown>, s: { ver: number }): boolean => body.ver != null && verIn(body.ver) !== s.ver;
const askNow = async (tx: Tx, ws: string, paperId: number, want: unknown) => {
  return { ok: true, need_ack: true, ask_now: true, ...(await list(tx, ws, paperId, want)) };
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
  /** 응시 목록: { paper_id?, want?(줄 수) } → rows(최근 것부터) · total(전체 수 — rows 보다 많으면 잘린 것). 아래 단추들의 답도 같은 꼴(그 시험지의 목록) */
  defineAction({
    name: "diagSessions", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, body }) => ({ ok: true, ...(await list(tx, ws, numOpt(body.paper_id, "시험지 번호"), body.want)) }),
  }),

  /** 코드 발급: { client_key, was_keys?, paper_id, taker_name, grade, class_name?, hours? } → { id, code(한 번만), expires_at, q_count(시험지의 지금 문항 수 — 0 이면 학생이 시작할 수 없다고 화면이 알림) }
   *  답을 못 받고 값을 고쳐 보냈으면 앞서 들어간 발급 줄을 고치고 코드를 새로 준다(앞 코드는 아무도 보지 못했고 이제 쓰이지 않음) — 응시할 사람이 둘로 남지 않게 */
  defineAction({
    name: "diagSessionIssue", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const p = await paperAssessment(tx, ws, body.paper_id);
      const [live] = await tx`select time_limit_min, deleted_at from bank.papers where id = ${p.id}`;
      if (live.deleted_at) fail("삭제한 시험지로는 코드를 발급할 수 없습니다.");
      const name = textIn(body.taker_name, 40, "응시자 이름", true).trim();
      if (!name) fail("응시자 이름을 넣으세요.");
      const grade = normGrade(textIn(body.grade ?? "", 10, "학년", true));
      const cls = textIn(body.class_name ?? "", 40, "학급", true).trim();
      const rs = await resendOf(tx, ws, "diagSessionIssue", body.client_key, me.email, body.was_keys);
      if (rs.had && !rs.fix) return { ok: true, again: true, id: Number(rs.had), ...(await list(tx, ws, p.id as number, body.want)) };
      const [old] = rs.had ? await tx`select id::int as id, ver from assess.diag_sessions where id = ${Number(rs.had)} and workspace_id = ${ws} and cleared_at is null for update` : [];
      if (old) sameAsSent(old.ver, rs);
      const { code, hash } = await freshCode(tx);
      const exp = codeExpiresAt(new Date(), typeof body.hours === "number" ? body.hours : undefined);
      const [s] = old ? await tx`update assess.diag_sessions set paper_id = ${p.id}, code_hash = ${hash}, taker_name = ${name}, grade = ${grade}, class_name = ${cls},
        time_limit_min = ${timeLimitMin(live.time_limit_min)}, code_expires_at = ${exp}, ver = ver + 1, updated_at = now() where id = ${old.id} returning id::int as id` : await tx`insert into assess.diag_sessions (workspace_id, paper_id, code_hash, taker_name, grade, class_name, time_limit_min, code_expires_at, created_by)
        values (${ws}, ${p.id}, ${hash}, ${name}, ${grade}, ${cls}, ${timeLimitMin(live.time_limit_min)}, ${exp}, ${me.email}) returning id::int as id`;
      await rs.keep(s.id as number, old ? rs.ver + 1 : 1);
      await log(tx, me.email, old ? "진단 입장 코드 다시 발급" : "진단 입장 코드 발급", { id: s.id, paper_id: p.id }, ws, DIAG);
      const [q] = await tx`select count(*)::int as n from bank.questions where paper_id = ${p.id}`;
      return { ok: true, id: s.id, code, expires_at: exp.toISOString(), q_count: q.n, ...(await list(tx, ws, p.id as number, body.want)) };
    },
  }),

  /** 폐기: { id, ver? } → 또는 { ask_now }(그사이 바뀜 — 바꾼 것 없음) — 아직 제출 전(발급됨·응시 중)만. 응시 중이면 그 화면은 다음 저장부터 막힌다(답은 남음) */
  defineAction({
    name: "diagSessionRevoke", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const s = await sessionOfWs(tx, ws, body.id);
      if (s.status === "locked") fail("이미 제출한 응시의 코드는 못 쓰게 할 수 없습니다.", 409, "submitted");
      if (s.status !== "revoked") {
        if (changed(body, s as { ver: number })) return await askNow(tx, ws, s.paper_id as number, body.want);
        await tx`update assess.diag_sessions set status = 'revoked', revoked_at = now(), revoked_by = ${me.email}, ver = ver + 1, updated_at = now() where id = ${s.id}`;
        await log(tx, me.email, "진단 입장 코드 폐기", { id: s.id }, ws, DIAG);
      }
      return { ok: true, ...(await list(tx, ws, s.paper_id as number, body.want)) };
    },
  }),

  /** 이어하기 코드: { id, ver?, hours? } → { code(한 번만) } 또는 { ask_now }(그사이 바뀜 — 바꾼 것 없음) — 시작했고 제출 전인 응시만. 옛 세션 토큰은 끊김 */
  defineAction({
    name: "diagSessionResume", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const s = await sessionOfWs(tx, ws, body.id);
      if (s.status === "locked") fail("이미 제출한 응시는 이어 할 수 없습니다.", 409, "submitted");
      if (!s.attempt_id) fail("아직 시작하지 않은 응시입니다. 처음 발급한 코드를 쓰거나, 그 코드를 못 쓰게 한 뒤 새로 발급하세요.", 409, "not_started");
      const [a] = await tx`select status from assess.attempts where id = ${s.attempt_id}`;
      if (a?.status !== "in_progress") fail("이어 할 수 없는 응시입니다.", 409, "not_started");
      if (changed(body, s as { ver: number })) return await askNow(tx, ws, s.paper_id as number, body.want);
      const { code, hash } = await freshCode(tx);
      const exp = codeExpiresAt(new Date(), typeof body.hours === "number" ? body.hours : undefined);
      await tx`update assess.diag_sessions set status = 'open', code_hash = ${hash}, session_hash = null, fails = 0, code_expires_at = ${exp},
               revoked_at = null, revoked_by = '', ver = ver + 1, updated_at = now() where id = ${s.id}`;
      await log(tx, me.email, "진단 이어하기 코드 발급", { id: s.id }, ws, DIAG);
      return { ok: true, id: s.id, code, expires_at: exp.toISOString(), ...(await list(tx, ws, s.paper_id as number, body.want)) };
    },
  }),

  /** 제출로 마감: { id } — 응시 중에 폐기한 응시만(검수 Rv274 낮음 6). 저장된 답 그대로 제출 처리 → 1단계 자동 채점, AI 채점은 응답 뒤.
   *  이미 마감·제출한 응시면 아무것도 바꾸지 않고 { again: true }(한 번 더 눌러도 안전) */
  defineAction({
    name: "diagSessionClose", who: { area: DIAG, need: "editor" },
    run: async ({ tx, ws, me, body }) => {
      const s = await sessionOfWs(tx, ws, body.id);
      if (!s.attempt_id) fail("아직 시작하지 않은 응시입니다. 제출할 답이 없습니다.", 409, "not_started");
      const [a] = await tx`select status from assess.attempts where id = ${s.attempt_id} for update`;
      if (a?.status === "submitted") return { again: true, ...(await list(tx, ws, s.paper_id as number, body.want)) };
      if (s.status !== "revoked") fail("코드를 못 쓰게 한 응시만 선생님이 제출시킬 수 있습니다. 응시 중이면 먼저 코드를 못 쓰게 하세요.", 409, "not_revoked");
      if (a?.status !== "in_progress") fail("제출시킬 수 없는 응시입니다.", 409, "not_started");
      // 시간 넘김 표시는 학생이 낸 제출에만(선생님 마감 시각은 학생 시간이 아님)
      await tx`update assess.attempts set status = 'submitted', submitted_at = now(), is_overtime = false, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
               where id = ${s.attempt_id}`;
      await tx`update assess.diag_sessions set status = 'locked', submitted_at = now(), ver = ver + 1, updated_at = now() where id = ${s.id}`;
      const needAi = await gradeStep1All(tx, ws, s.attempt_id as number);
      await log(tx, me.email, "진단 응시 제출로 마감", { id: s.id, attempt_id: s.attempt_id }, ws, DIAG);
      return { attempt_id: s.attempt_id, need_ai: needAi, ...(await list(tx, ws, s.paper_id as number, body.want)) };
    },
    after: (prep, { ws }) => {
      const p = prep as { again?: boolean; attempt_id?: number; need_ai?: number; rows: unknown; total: number };
      if (p.attempt_id && (p.need_ai ?? 0) > 0) aiGradeLater(ws, p.attempt_id);
      return Promise.resolve({ ok: true, ...(p.again ? { again: true } : {}), rows: p.rows, total: p.total });
    },
  }),
];
