// 온라인 진단 › 문항 관리: 붙여 넣은 글에서 나눈 문항·묶음을 한꺼번에 더하기(대조서 B-24 '전체 등록').
//   화면(web/src/areas/diag/bank/paste.ts)이 나눈 결과를 선생님이 미리 보고 고른 것만 보낸다. 한 트랜잭션 — 하나라도 틀리면 아무것도 더하지 않는다.
//   문항 칸 검사·서식 거름은 문항 하나 저장(bankQuestionSave)과 같은 qValuesIn · richIn. 번호는 시험지 맨 뒤부터 이어 매긴다.
//   권한: 문제은행 편집. 같은 시험지 잠금(lockPaper) · 다시 보내기 열쇠(같은 열쇠는 한 번만 더함).
import { log } from "../../lib/audit.ts";
import { askTaking } from "../../lib/diag_taking.ts";
import { defineAction } from "../../lib/registry.ts";
import { resendOf } from "../../lib/resend.ts";
import { Fail, fail } from "../../lib/util.ts";
import { BANK, lockPaper, paperOf, paperParts, qValuesIn, relink, renumber, richIn } from "../../lib/bank_data.ts";

const MAX_Q = 200, MAX_B = 50;
const obj = (v: unknown, what: string): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : fail(`${what} 칸이 올바르지 않습니다.`);
/** 몇째 칸에서 틀렸는지 붙여서 다시 던진다 */
function at<T>(what: string, f: () => T): T {
  try { return f(); } catch (e) { if (e instanceof Fail) throw new Fail(`${what}: ${e.message}`, e.status, e.code); throw e; }
}

export default [
  /** 학생이 풀고 있는 시험지면 { taking, what } 으로 답하고 더하지 않는다(lib/diag_taking.ts).
   *  { paper_id, client_key, taking, bundles: [{ title, body_html }], questions: [{ values, bundle: 묶음 차례(0부터) | null }] } → 시험지의 문항·묶음 + added */
  defineAction({
    name: "bankQuestionBulk", who: { area: BANK, need: "admin" },
    run: async ({ tx, ws, me, body }) => {
      const qs = Array.isArray(body.questions) ? body.questions : fail("더할 문항이 없습니다.");
      const bs = body.bundles == null ? [] : Array.isArray(body.bundles) ? body.bundles : fail("묶음 목록이 올바르지 않습니다.");
      if (!qs.length) fail("더할 문항이 없습니다.");
      if (qs.length > MAX_Q) fail(`한 번에 ${MAX_Q}문항까지 더할 수 있습니다. 나눠서 붙여 넣으세요.`);
      if (bs.length > MAX_B) fail(`한 번에 묶음 ${MAX_B}개까지 더할 수 있습니다.`);
      const bundles = bs.map((b, i) => at(`${i + 1}번째 묶음`, () => {
        const v = obj(b, "묶음");
        return { title: richIn(v.title, 2000, "묶음 질문"), body_html: richIn(v.body_html, 100000, "묶음 지문") };
      }));
      const items = qs.map((q, i) => at(`${i + 1}번째 문항`, () => {
        const r = obj(q, "문항");
        const b = r.bundle;
        if (b != null && !(Number.isInteger(b) && (b as number) >= 0 && (b as number) < bundles.length)) fail("묶음 차례가 올바르지 않습니다.");
        return { v: qValuesIn(obj(r.values, "문항")), bundle: b == null ? null : b as number };
      }));
      const p = await paperOf(tx, ws, body.paper_id);
      await lockPaper(tx, p.id);
      const rs = await resendOf(tx, ws, "bankQuestionBulk", body.client_key, me.email);
      if (rs.had) return { ok: true, again: true, added: Number(rs.had), ...(await paperParts(tx, ws, p.id)) };
      const asked = await askTaking(tx, p.id, body.taking, ["add"]);
      if (asked) return { ok: true, ...asked };
      const [n] = await tx`select count(*)::int as n from bank.questions where paper_id = ${p.id}`;
      if (n.n + items.length > 999) fail(`문항은 시험지 하나에 999개까지입니다(지금 ${n.n}개).`);
      const [s] = await tx`select coalesce(max(sort), -1)::int + 1 as n from bank.bundles where paper_id = ${p.id}`;
      // 문항이 하나도 안 붙는 묶음은 만들지 않는다
      const used = new Set(items.map((x) => x.bundle).filter((b) => b != null));
      const bid: (number | null)[] = [];
      let sort = s.n;
      for (const [i, b] of bundles.entries()) {
        if (!used.has(i)) { bid.push(null); continue; }
        const [row] = await tx`insert into bank.bundles (paper_id, title, body_html, sort, created_by, updated_by)
          values (${p.id}, ${b.title}, ${b.body_html}, ${sort++}, ${me.email}, ${me.email}) returning id::int as id`;
        bid.push(row.id);
      }
      for (const [i, { v, bundle }] of items.entries()) {
        await tx`insert into bank.questions (paper_id, no, section, sub_type, qtype, difficulty, score, title_html, passage_html, choices, answer, model_answer, bundle_id, label_type, created_by, updated_by)
          values (${p.id}, ${n.n + i + 1}, ${v.section}, ${v.sub_type}, ${v.qtype}, ${v.difficulty}, ${v.score}, ${v.title_html}, ${v.passage_html},
                  ${tx.json(v.choices)}, ${v.answer}, ${v.model_answer}, ${bundle == null ? null : bid[bundle]}, ${v.label_type}, ${me.email}, ${me.email})`;
      }
      await renumber(tx, p.id);
      await relink(tx, p.id);
      await rs.keep(items.length);
      await log(tx, me.email, "문항 한꺼번에 더하기", { paper_id: p.id, questions: items.length, bundles: used.size }, ws, BANK);
      return { ok: true, added: items.length, ...(await paperParts(tx, ws, p.id)) };
    },
  }),
];
