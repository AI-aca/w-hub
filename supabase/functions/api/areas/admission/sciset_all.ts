// 입시 › 설정 › 학교별 자소서 문항: 여러 학교를 고친 뒤 한 번에 저장. 옛 과학고 사이트는 화면의 모든 학교 칸을 모아 한 번에 저장했다(script.js 3225~3268, 52번 4-8 S-10).
//   옛 것과 다른 점: 바뀐 학교만 받고, 그사이 다른 분이 저장한 학교가 있으면 덮지 않는다(ver). 하나라도 안 되면 아무것도 저장하지 않는다(한 거래).
//   학교를 새로 넣거나 지우는 것은 학교 하나씩(sciset.ts). 답을 못 받아 다시 보낸 것은 학교마다의 열쇠로 알아본다(lib/resend.ts).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { type Resend, resendOf } from "../../lib/resend.ts";
import { Fail, fail } from "../../lib/util.ts";
import { admWideOnly, admWs, AREA } from "../../lib/admission_scope.ts";
import { josa } from "../../lib/josa.ts";
import { putQuestions, type SchoolIn, schoolIn } from "./sciset.ts";

const MAX_S = 200;
type Row = { id: number; ver: number; school_name: string; school_year: number | null };
type Item = SchoolIn & { id: number; ver: number; key: unknown; was: unknown };
const title = (s: { school_name: string; school_year: number | null }) => `${s.school_name}${s.school_year ? ` ${s.school_year}학년도` : " 기본"}`;
const keyOf = (s: { school_name: string; school_year: number | null }) => `${s.school_name}|${s.school_year ?? 0}`;

/** 받은 학교들 확인: 틀린 곳은 학교마다 하나씩 모아 한 번에 알린다(어느 학교의 몇 번째 문항인지). 옛 화면처럼 문항 내용이 빈 것도 막는다 */
function itemsIn(raw: unknown): Item[] {
  const list = Array.isArray(raw) ? raw as unknown[] : [];
  if (!list.length) fail("고친 학교가 없습니다.");
  if (list.length > MAX_S) fail(`한 번에 ${MAX_S}곳까지 저장합니다.`);
  const bad: string[] = [], out: Item[] = [], ids = new Set<number>(), names = new Set<string>();
  for (const [i, x] of list.entries()) {
    const b = (x && typeof x === "object" ? x : {}) as Record<string, unknown>, id = Number(b.id);
    if (!Number.isInteger(id) || id < 1 || ids.has(id)) fail("저장할 학교가 올바르지 않습니다. 새로 고침한 뒤 다시 해 주세요.");
    ids.add(id);
    const year = Number(b.school_year) || null, where = typeof b.school_name === "string" && b.school_name.trim() ? title({ school_name: b.school_name.trim(), school_year: year }) : `${i + 1}번째 학교`;
    try {
      const s = schoolIn(b), blank = s.questions.findIndex((q) => !q.content);
      if (blank >= 0) fail(`${blank + 1}번째 문항의 내용을 넣으세요.`);
      if (names.has(keyOf(s))) fail(`${josa(`'${title(s)}'`, "이")} 두 번 있습니다. 학교 이름이나 적용 학년도를 다르게 넣으세요.`);
      names.add(keyOf(s));
      out.push({ ...s, id, ver: Number(b.ver), key: b.client_key, was: b.was_keys });
    } catch (e) { if (!(e instanceof Fail)) throw e; bad.push(`${where}: ${e.message}`); }
  }
  if (bad.length) fail(`아무것도 저장하지 않았습니다.\n${bad.join("\n")}`);
  return out.sort((a, b) => a.id - b.id); // 잠그는 차례를 늘 같게
}

export default [
  defineAction({
    // 바뀐 학교를 모두 저장(있는 학교 고치기만): { schools: [{ id, ver, school_name, school_year, include_spaces, questions, client_key?, was_keys? }] }
    name: "admEssaySchoolsSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      admWs(ws);
      admWideOnly(access!, "학교별 자소서 문항");
      const list = itemsIn(b.schools), ids = list.map((s) => s.id);
      const keys = new Map<number, Resend>();
      for (const s of list) keys.set(s.id, await resendOf(tx, ws, "admEssaySchoolsSave", s.key, me.email, s.was));
      const rows = new Map((await tx<Row[]>`select id::int as id, ver, school_name, school_year from admission.essay_schools where workspace_id = ${ws} and id = any(${ids}) order by essay_schools.id for update`).map((r) => [r.id, r]));
      // 이미 들어간 것을 그대로 다시 보냄(답만 잃음) — 한 거래라 모두 들어갔거나 모두 안 들어갔다
      const again = (s: Item) => { const rs = keys.get(s.id)!; return !!rs.had && !rs.fix; };
      const todo = list.filter((s) => !again(s)), clash: string[] = [], gone: string[] = [];
      for (const s of todo) {
        const cur = rows.get(s.id), rs = keys.get(s.id)!;
        if (!cur) gone.push(title(s)); else if (Number(cur.ver) !== (rs.had ? rs.ver : s.ver)) clash.push(title(cur));
      }
      if (clash.length || gone.length) {
        throw new Fail(["아무것도 저장하지 않았습니다.", ...clash.map((t) => `${t}: 다른 분이 먼저 고쳤습니다.`), ...gone.map((t) => `${t}: 그사이 삭제됐습니다.`)].join("\n"), 409, "conflict",
          todo.some((s) => keys.get(s.id)!.had) ? { sent_changed: true } : undefined);
      }
      const others = await tx<{ school_name: string; school_year: number | null }[]>`select school_name, school_year from admission.essay_schools where workspace_id = ${ws} and not (id = any(${ids}))`;
      const taken = new Set(others.map(keyOf)), dup = todo.filter((s) => taken.has(keyOf(s)));
      const dupFail = (names: string[]) => fail(["아무것도 저장하지 않았습니다.", ...names.map((t) => `${t} 문항이 이미 있습니다.`)].join("\n"), 409, "conflict");
      if (dup.length) dupFail(dup.map(title));
      // 학교끼리 이름 · 학년도를 서로 바꾸거나 한 해씩 미는 것도 되게: 바뀌는 줄을 먼저 임시 이름으로 비켜 둔다
      const moved = todo.filter((s) => keyOf(rows.get(s.id)!) !== keyOf(s)).map((s) => s.id);
      if (moved.length) await tx`update admission.essay_schools set school_name = '~' || id::text where id = any(${moved})`;
      const saved: { id: number; ver: number }[] = list.filter(again).map((s) => ({ id: s.id, ver: keys.get(s.id)!.ver }));
      for (const s of todo) {
        const [r] = await tx`update admission.essay_schools set school_name = ${s.school_name}, school_year = ${s.school_year}, include_spaces = ${s.include_spaces}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
          where id = ${s.id} returning ver`
          .catch((e) => { if ((e as { code?: string }).code === "23505") dupFail([title(s)]); throw e; });
        await putQuestions(tx, s.id, s.questions);
        await keys.get(s.id)!.keep(s.id, r.ver);
        await log(tx, me.email, "자소서 문항 저장", { id: s.id, school: s.school_name, school_year: s.school_year, questions: s.questions.length }, ws, AREA);
        saved.push({ id: s.id, ver: r.ver });
      }
      return { ok: true, saved, ...(todo.length ? {} : { again: true }) };
    },
  }),
];
