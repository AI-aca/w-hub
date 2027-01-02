// 다시 맞출 표 상자를 고르는 셈(shell/changed_boxes.ts)만 화면 없이 본다. 화면에서 정말로 그렇게 맞추는지는 table_fit_scope.spec.ts.
//   이 저장소에는 화면 요소를 흉내 내는 도구가 없어, 그 셈이 쓰는 것(위 요소 · 표 상자 찾기)만 가진 가짜 요소를 쓴다.
import { expect, test } from "@playwright/test";
import { changedBoxes } from "../../web/src/shell/changed_boxes";

class El {
  parentElement: El | null = null;
  constructor(readonly name: string, readonly box = false, readonly kids: El[] = []) { for (const k of kids) k.parentElement = this; }
  closest(_: string): El | null { return this.box ? this : this.parentElement?.closest(_) ?? null; }
  querySelectorAll(_: string): El[] { return this.kids.flatMap((k) => [...(k.box ? [k] : []), ...k.querySelectorAll(_)]); }
}
const box = (name: string, ...kids: El[]) => new El(name, true, kids);
/** 글 한 자리가 바뀜(글 마디는 요소가 아니라 위 요소로 찾는다) */
const text = (at: El | null) => ({ target: { parentElement: at }, addedNodes: [] });
const nodes = (at: El, added: unknown[] = []) => ({ target: at, addedNodes: added });

// 가짜 요소는 이 파일의 시험 동안만 둔다 — 남기면 같은 묶음에서 뒤에 읽히는 시험이 가짜를 본다
const G = globalThis as unknown as Record<string, unknown>;
test.beforeAll(() => { G.Element = El; });
test.afterAll(() => { delete G.Element; });
const pick = (...rs: unknown[]) => [...changedBoxes(rs as MutationRecord[]) as unknown as Set<El>].filter((b) => b.box).map((b) => b.name).sort();
/** 본문에 표 둘(가 · 나)과 알림 자리 */
function page() {
  const cellA = new El("칸가"), cellB = new El("칸나"), note = new El("알림");
  const a = box("가", cellA), b = box("나", cellB);
  return { cellA, cellB, note, a, b, body: new El("본문", false, [a, b, note]) };
}

test("표 하나의 글 한 자리만 바뀌면 그 표만", () => {
  const p = page();
  expect(pick(text(p.cellA))).toEqual(["가"]);
  expect(pick(text(p.cellA), text(p.cellA), nodes(p.cellA)), "같은 표가 여러 번 바뀌어도 한 번").toEqual(["가"]);
});
test("표 둘이 함께 바뀌면 둘 다", () => {
  const p = page();
  expect(pick(text(p.cellA), nodes(p.cellB))).toEqual(["가", "나"]);
});
test("바뀐 것이 표 밖(알림 · 본문의 글)이면 하나도 없음", () => {
  const p = page();
  expect(pick()).toEqual([]);
  expect(pick(text(p.note), nodes(p.body, [{ nodeType: 3 }]), nodes(p.body, [new El("새 단추")]))).toEqual([]);
});
test("표가 사라지면 남은 표는 맞추지 않음 · 사라진 글의 바뀜에도 멈추지 않음", () => {
  const p = page();
  p.a.parentElement = null;
  expect(pick(nodes(p.body))).toEqual([]);
  expect(pick(text(null)), "글이 바뀐 뒤 떼어진 마디").toEqual([]);
});
test("새로 들어온 표: 그 표 자신이거나 안에 품은 것 모두", () => {
  const p = page(), c = box("다"), d = box("라");
  expect(pick(nodes(p.body, [c]))).toEqual(["다"]);
  expect(pick(nodes(p.body, [new El("창", false, [new El("창 본문", false, [c, d])])]))).toEqual(["다", "라"]);
});
test("표 안의 표: 안이 바뀌면 바깥 표도(안의 폭이 바깥 칸 폭을 바꿈)", () => {
  const cell = new El("칸"), inner = box("안", cell);
  box("바깥", new El("바깥 칸", false, [inner]));
  expect(pick(text(cell))).toEqual(["바깥", "안"]);
});
