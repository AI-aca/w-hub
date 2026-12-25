// 부딪힘(conflict) 멈춤 장치의 셈과 옵션(tools/migrate/conflict.ts) — DB 없음. CI 는 sci_test.ts 가 부른다. DB·명령 줄로 끝까지 보는 시험은 sci_test.ts · naesin_test.ts · mock_exams_test.ts.
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert";
import { allowOpt, conflictsOf, conflictStop, MAX_EXAMPLES } from "../../tools/migrate/conflict.ts";

const cu = { catchup: { total: { add: 3, same: 9, conflict: 7 }, by_type: { ps: { conflict: 6, same: 9 }, fb: { conflict: 1 }, ai: { add: 3 } }, conflicts: ["fb:a", "ps:1", "ps:2", "ps:3", "ps:4", "ps:5", "ps:6"] } };

Deno.test("부딪힘 셈: 종류마다 줄 수 · 예는 5개까지, 종류마다 하나씩 먼저 · 없으면 0", () => {
  deepStrictEqual(conflictsOf(cu), { n: 7, by_type: { ps: 6, fb: 1 }, examples: ["fb:a", "ps:1", "ps:2", "ps:3", "ps:4"], blocked: 0 });
  strictEqual(MAX_EXAMPLES, 5);
  for (const none of [null, undefined, {}, { catchup: { total: { same: 3 }, by_type: { ps: { same: 3 } }, conflicts: [] } }, { blockers: { conflict_exams: [], conflict_units: 0, relink_conflict: 0, bad_values: 4 } }]) strictEqual(conflictsOf(none).n, 0);
  // 종류별 수가 비어도 합계에 있으면 놓치지 않음
  strictEqual(conflictsOf({ catchup: { total: { conflict: 2 } } }).n, 2);
  const b = conflictsOf({ blockers: { conflict_exams: [{ year: 2028, round: 2 }], relink_conflict: "3", ambiguous_takers: 9 } });
  deepStrictEqual([b.n, b.blocked, b.examples], [4, 4, ['{"year":2028,"round":2}']]);
  deepStrictEqual(conflictsOf({ blockers: { conflict_exams: 1 }, conflict_examples: { conflict_exams: ["naesin.exams:101"] } }).examples, ["naesin.exams:101"]);
});

Deno.test("부딪힘 멈춤: 없으면 지나감 · 있으면 수와 예 · 넘기려면 같은 수 · 막는 부딪힘은 넘길 수 없음", () => {
  const c = conflictsOf(cu), over = (n: number) => ({ n, reason: "가상 까닭" });
  strictEqual(conflictStop(conflictsOf({})), null);
  ok(/7줄 — ps 6 · fb 1\. 예 5개: fb:a, ps:1.*--allow-conflicts=7 과 --conflict-reason/.test(conflictStop(c)!), conflictStop(c)!);
  strictEqual(conflictStop(c, over(7)), null);
  ok(/수가 다릅니다/.test(conflictStop(c, over(6))!) && /수가 다릅니다/.test(conflictStop(c, over(8))!));
  ok(/부딪힘이 없습니다/.test(conflictStop(conflictsOf({}), over(1))!));
  ok(/넘길 수 없습니다/.test(conflictStop(conflictsOf({ blockers: { conflict_units: 1 } }), over(1))!));
});

Deno.test("옵션: 줄 수와 까닭이 둘 다 있어야 하고, 모양이 틀리면 접속 전에 멈춤", () => {
  strictEqual(allowOpt(["plan", "sci", "--apply"]), undefined);
  deepStrictEqual(allowOpt(["--allow-conflicts=2", "--conflict-reason= 원장님 확인함 "]), { n: 2, reason: "원장님 확인함" });
  const R = "--conflict-reason=원장님 확인함", N = "--allow-conflicts=2";
  for (const bad of [[N], [R], ["--allow-conflicts", R], ["--allow-conflicts=", R], ["--allow-conflicts=0", R], ["--allow-conflicts=all", R], ["--allow-conflicts=-1", R],
    [N, "--conflict-reason"], [N, "--conflict-reason="], [N, "--conflict-reason=ㅇㅇ"], [N, "--conflict-reason=<까닭을 적음>"], [N, `--conflict-reason=${"가".repeat(201)}`]]) {
    throws(() => allowOpt(bad), /아무것도 하지 않았습니다/, bad.join(" "));
  }
});
