// 표의 줄 차례: 값이 빈 줄은 작은 것부터 · 큰 것부터 어느 쪽이든 맨 아래(web/src/shared/core/blank_last.ts — 공용 목록 표와 따로 짠 표가 함께 씀). DB 가 필요 없다.
import { deepStrictEqual as eq } from "node:assert";
import { blankLast, isBlank } from "../../web/src/shared/core/blank_last.ts";
import { type ColSort, heldOrder, nextSort } from "../../web/src/shared/core/col_order.ts";
type V = string | number | null | undefined;
const by = (L: V[], desc: boolean) => [...L].sort((a, b) => blankLast(a, b, desc));

Deno.test("점수: 빈 학생은 낮은 점수부터든 높은 점수부터든 맨 아래 · 0점과 빼기 값은 빈 값이 아님", () => {
  const L = [null, 120, 0, undefined, 150, -3.5, NaN];
  eq(by(L, false), [-3.5, 0, 120, 150, null, NaN, undefined]);
  eq(by(L, true), [150, 120, 0, -3.5, null, NaN, undefined]);
});

Deno.test("글: 빈 글 · '-'(화면의 빈 칸)도 어느 쪽이든 맨 아래 · 가나다순", () => {
  const L = ["나반", "", "가반", "-", "다반", " "];
  eq(by(L, false), ["가반", "나반", "다반", "", "-", " "]);
  eq(by(L, true), ["다반", "나반", "가반", "", "-", " "]);
  eq(["", " ", "-", "~", null, undefined, NaN].map(isBlank), Array(7).fill(true));
  eq([0, -1, "0", "-1", "없음", "가-나"].map(isBlank), Array(6).fill(false));
});

Deno.test("같은 값 · 둘 다 빈 값은 앞 차례 그대로(어느 쪽이든)", () => {
  const L = [{ n: "가", v: 5 }, { n: "나", v: null }, { n: "다", v: 5 }, { n: "라", v: null }, { n: "마", v: 9 }];
  const names = (desc: boolean) => [...L].sort((a, b) => blankLast(a.v, b.v, desc)).map((x) => x.n).join("");
  eq([names(false), names(true)], ["가다마나라", "마가다나라"]);
});

Deno.test("칸 머리: 작은 것부터 → 큰 것부터 → 처음 차례(home) · home 이 아니면 두 쪽만 번갈아 · 다른 칸은 작은 것부터", () => {
  const go = (home: boolean) => { const v: ColSort = { by: "", desc: false, home }; return ["a", "a", "a", "b"].map((k) => { nextSort(v, k); return v.by + (v.desc ? "▼" : "▲"); }); };
  eq([go(true), go(false)], [["a▲", "a▼", "▲", "b▲"], ["a▲", "a▼", "a▲", "b▲"]]);
});

Deno.test("칸 머리: 점수 칸은 처음 누르면 높은 것부터 → 낮은 것부터 → 처음 차례(home) · 이어서 이름 칸을 누르면 가나다부터", () => {
  const go = (home: boolean) => { const v: ColSort = { by: "", desc: false, home }; return ["점수", "점수", "점수", "이름", "점수"].map((k) => { nextSort(v, k, k === "점수"); return v.by + (v.desc ? "▼" : "▲"); }); };
  eq([go(true), go(false)], [["점수▼", "점수▲", "▲", "이름▲", "점수▼"], ["점수▼", "점수▲", "점수▼", "이름▲", "점수▼"]]);
});

Deno.test("붙잡아 둔 차례: 값을 적어도 줄이 그대로 · 머리를 다시 누르면(key) 새로 셈 · 새로 온 줄은 끝 · 빠진 줄은 사라짐", () => {
  const h = heldOrder(), v: Record<string, V> = { a: "2026-04-09", b: "2026-04-05", c: null }, L = (...s: string[]) => s.map((student_id) => ({ student_id }));
  const at = (key: string, ...s: string[]) => { const rows = L(...s); return h(key, rows, () => [...rows].sort((x, y) => blankLast(v[x.student_id], v[y.student_id], false))).map((r) => r.student_id).join(""); };
  eq(at("1", "a", "b", "c"), "bac");
  v.b = "2026-04-20"; v.c = "2026-04-01";
  eq([at("1", "a", "b", "c"), at("1", "a", "d", "c", "b"), at("1", "a", "c"), at("2", "a", "b", "c")], ["bac", "bacd", "ac", "cab"]);
});
