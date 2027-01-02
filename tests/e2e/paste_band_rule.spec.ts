// 표에 붙여넣고 답만 잃은 뒤 다시 붙여넣어 저장됐으면 붉은 띠('저장됐는지 알 수 없습니다')를 걷는 셈 — 브라우저 없이(shared/ui/net_lost.ts pasted, 할 일 165번).
//   다시 붙일 때는 앞서 보낸 값(was)이 함께 가서 내용이 첫 것과 늘 다르다. 그래서 다 들어간 뒤에도 띠가 남았다. 화면에서 보는 것은 paste_band.spec.ts. 번호 · 값은 모두 가상.
import { expect, test } from "@playwright/test";
import * as n from "../../web/src/shared/ui/net_lost";

const G = globalThis as unknown as Record<string, unknown>;
test.beforeAll(() => { G.location = { hash: "#/a/mock" }; });
test.afterAll(() => { delete G.location; });
type J = Record<string, unknown>;
const key = (action: string, body: J, ws = "a") => JSON.stringify([action, ws, body]), tick = () => new Promise((r) => setTimeout(r, 3));
/** old 의 답을 잃은 뒤 now 가 되면(답 = left) 띠가 걷히는가 */
async function clears(old: string, now: string, left: J = {}): Promise<boolean> {
  n.missSave(old, "가상 끊김"); await tick();
  const out = n.gotSave(now, performance.now(), left).includes(old);
  await tick(); n.gotSave(old, performance.now()); // 다음 셈에 남기지 않음
  return out;
}
const c = (a: number, i: number, value: string, from: unknown = null, was: unknown[] = []): J => ({ attempt_id: a, item_id: i, value, from, was });
const mock = (cells: J[], more: J = {}) => key("mockPaste", { id: 7, skip_bad: true, cells, ...more });
const first = mock([c(1, 1, "3"), c(1, 2, "4")]);

test("같은 칸들에 다시 붙여 저장됨: 똑같은 표 · 고친 표 · 더 넓은 표 모두 걷힘", async () => {
  expect(await clears(first, mock([c(1, 1, "3", null, [3]), c(1, 2, "4", null, [4])])), "똑같은 표").toBe(true);
  expect(await clears(first, mock([c(1, 1, "3", null, [3]), c(1, 2, "5", null, [4])])), "고친 표").toBe(true);
  expect(await clears(first, mock([c(2, 1, "9"), c(1, 2, "5", null, [4]), c(1, 1, "3", 3, [3])])), "더 넓은 표 · 차례가 다름").toBe(true);
  const set = (v: string, was: unknown[] = []) => key("mockSetupPaste", { id: 7, cells: [{ table: "cutoff", row_id: 3, field: "math", value: v, from: 1, was }] });
  expect(await clears(set("2"), set("2.5", [2])), "설정 표").toBe(true);
  const nae = (v: string, was: unknown[] = []) => key("naesinPaste", { id: 7, cells: [{ attempt_id: 4, field: "score", value: v, from: null, kids: ["가"], was }] });
  expect(await clears(nae("80"), nae("85", [80])), "내신").toBe(true);
  const ana = (v: string, was: unknown[] = [], more: J = {}) => key("anaCells", { id: 7, why: "paste", cells: [{ q_id: 4, field: "content", value: v, from: "", was }], ...more });
  expect(await clears(ana("가상 글"), ana("가상 고친 글", ["가상 글"], { memo_ok: true })), "기출 문항 · 메모를 물어 보고 보낸 것").toBe(true);
  const rec = (v: string, was: unknown[] = []) => key("recordsPaste", { session_id: 1, class_id: 2, field: "hw", rows: [{ student_id: "가", value: v, from: null, was }] });
  expect(await clears(rec("A"), rec("B", ["A"]), { blocked: [] }), "주간 기록").toBe(true);
});

test("앞에 보낸 칸이 하나라도 빠졌거나 다른 표의 것이면 남음", async () => {
  expect(await clears(first, mock([c(1, 1, "3", null, [3])])), "한 칸 빠짐").toBe(false);
  expect(await clears(first, mock([c(1, 1, "3", null, [3]), c(2, 2, "4")])), "다른 학생").toBe(false);
  expect(await clears(first, mock([c(1, 1, "3"), c(1, 2, "4", null, [4])], { id: 8 })), "다른 시험").toBe(false);
  expect(await clears(first, key("mockPaste", { id: 7, skip_bad: true, cells: [c(1, 1, "3"), c(1, 2, "5")] }, "b")), "다른 작업공간").toBe(false);
  const rec = (field: string) => key("recordsPaste", { session_id: 1, class_id: 2, field, rows: [{ student_id: "가", value: "A", from: null, was: [] }] });
  expect(await clears(rec("hw"), rec("att")), "다른 항목").toBe(false);
  const kid = (k: string, v: string) => key("naesinPaste", { id: 7, cells: [{ attempt_id: 4, field: "score", value: v, from: null, kids: [k], was: [] }] });
  expect(await clears(kid("가", "80"), kid("나", "85")), "그사이 학생이 바뀐 줄").toBe(false);
  const many = (name: string) => key("studentBulkSave", { rows: [{ key: "0", name }] });
  expect(await clears(many("가상하나"), many("가상둘")), "칸을 고치는 묶음이 아님(학생 등록)").toBe(false);
});

test("이번에 안 들어간 칸이 있으면 남음: 다른 분이 고쳐 막힌 칸 · 틀린 값으로 고쳐 뺀 칸. 앞에도 똑같이 틀린 값이었으면 걷힘", async () => {
  const rec = (was: unknown[], ...kids: string[]) => key("recordsPaste", { session_id: 1, class_id: 2, field: "hw", rows: kids.map((k) => ({ student_id: k, value: "A", from: null, was })) });
  expect(await clears(rec([], "가", "나"), rec(["A"], "가", "나"), { blocked: [{ student_id: "나", value: "C" }] }), "막힌 칸").toBe(false);
  expect(await clears(rec([], "가"), rec(["A"], "가", "나"), { blocked: [{ student_id: "나", value: "C" }] }), "앞에 안 보낸 칸만 막힘").toBe(true);
  const out = { skipped: [{ attempt_id: 1, item_id: 2, who: "가상하나", no: "2", value: "99", why: "만점 초과" }] };
  expect(await clears(first, mock([c(1, 1, "3", null, [3]), c(1, 2, "99", null, [4])]), out), "앞에는 맞는 값이었음").toBe(false);
  expect(await clears(mock([c(1, 1, "3"), c(1, 2, "99")]), mock([c(1, 1, "3", null, [3]), c(1, 2, "99")]), out), "앞에도 똑같이 틀린 값").toBe(true);
});
