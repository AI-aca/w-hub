// 이름 글로 학생 찾기(lib/name_find.ts): 새 꼴 · 옛 꼴 · 이름만. 화면 것(web shared/core/name_find.ts)과 같은 답인지도 본다. DB 를 쓰지 않는다. 자료는 모두 지어낸 이름.
import { deepStrictEqual } from "node:assert";
import { type Findable, isNamed } from "../../supabase/functions/api/lib/name_find.ts";
import { isNamed as webNamed } from "../../web/src/shared/core/name_find.ts";
import { READS, TWINS } from "./same_name_people.ts";

const people: (Findable & { key: string })[] = TWINS.filter((t) => !t.status).map((t) => ({ key: t.key, name: t.name, name_no: t.no, tag: t.now.slice(t.name.length).trim() }));
const find = (f: typeof isNamed, q: string) => { const hit = people.filter((p) => f(q, p)); return hit.length === 1 ? hit[0].key : ""; };

Deno.test("괄호 없는 숫자 = 저장된 번호 · 괄호 숫자 = 차례 · 여럿이 맞으면 고르지 않음(서버 = 화면)", () => {
  for (const [q, want] of READS) { deepStrictEqual(find(isNamed, q), want, q); deepStrictEqual(find(webNamed, q), want, `화면 ${q}`); }
});
Deno.test("구별 글이 학교 · 번호처럼 여럿이면 일부만 적어도 찾음 · 이름만 적으면 같은 이름 모두 · 빈 괄호 · 다른 이름은 아님", () => {
  const s = { name: "가상 셋", name_no: 3, tag: "(가상가중 · 2)" };
  for (const f of [isNamed, webNamed]) deepStrictEqual(["가상셋", "가상 셋(2)", "가상셋 (가상가중)", "가상셋 (가상가중 · 2)", "가상셋3", "가상셋2", "가상셋 (3)", "가상셋 ()", "가상", ""].map((q) => f(q, s)),
    [true, true, true, true, true, false, false, false, false, false]);
});
