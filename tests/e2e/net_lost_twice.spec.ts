// 같은 저장의 답을 잇달아 잃을 때 붉은 띠('저장됐는지 알 수 없습니다')를 띄우는 셈 — 브라우저 없이(shared/ui/net_lost.ts missSave · gotSave · lostSave).
//   띠는 잃고 0.3초 뒤에 띄운다(net.ts fail). 그 예약은 잃은 그때의 기록을 들고 있어, 같은 저장을 또 잃어 기록이 바뀌면 그 뒤에 된 것을 몰랐다 → 다 된 뒤에 띠가 떴다. 이름 · 값은 모두 가상.
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import * as n from "../../web/src/shared/ui/net_lost";

const G = globalThis as unknown as Record<string, unknown>;
// 가짜 주소는 이 파일의 시험 동안만 둔다(뒤에 도는 시험에 남기지 않음)
test.beforeAll(() => { G.location = { hash: "#/a/daily" }; });
test.afterAll(() => { delete G.location; });
const key = (action: string, body: Record<string, unknown>) => JSON.stringify([action, "a", body]);
const MSG = "서버에 연결하지 못했습니다.", tick = () => new Promise((r) => setTimeout(r, 3));
/** 저장의 답을 잃음 → 0.3초 뒤에 할 일(net.ts fail 의 예약과 같은 셈). 돌려주는 것을 부르면 그때가 된 것이고, 띠를 띄웠으면 true */
function lose(id: string): () => boolean {
  const m = n.missSave(id, MSG);
  return () => { if (m.ok) return false; m.band = true; return true; };
}
/** 저장이 됨 → 풀린 앞 저장들 */
const win = async (id: string): Promise<string[]> => { await tick(); const r = n.gotSave(id, performance.now()); await tick(); return r; };
test.beforeEach(async () => { for (const x of ["1", "2"]) await win(key("가상저장", { id: x })); });

test("같은 저장을 두 번 잃고 셋째에 됨: 앞 두 예약 모두 띠를 띄우지 않음", async () => {
  const id = key("가상저장", { id: "1" });
  const first = lose(id); await tick();
  const second = lose(id);
  expect(await win(id), "풀린 것은 그 저장 하나").toEqual([id]);
  expect([first(), second()], "다 된 뒤의 예약").toEqual([false, false]);
  expect(n.lostSave()).toBeUndefined();
});

test("셋째도 잃음: 마지막 예약 하나가 띠를 띄우고, 그 뒤에 되면 풀림", async () => {
  const id = key("가상저장", { id: "1" });
  const a = lose(id); await tick(); const b = lose(id); await tick(); const c = lose(id);
  expect([a(), b(), c()]).toEqual([false, false, true]);
  expect(n.lostSave()?.id).toBe(id);
  expect(await win(id)).toEqual([id]);
  expect(n.lostSave()).toBeUndefined();
});

test("한 번 잃은 것은 전처럼: 안 되면 띠 · 0.3초 안에 되면 띠 없음 · 다른 저장이 된 것으로는 풀리지 않음", async () => {
  const one = key("가상저장", { id: "1" }), two = key("가상저장", { id: "2" });
  const a = lose(one);
  expect(await win(two), "다른 학생의 저장").toEqual([]);
  expect(a()).toBe(true);
  await win(one);
  const b = lose(one); await win(one);
  expect(b()).toBe(false);
});

test("이미 띠로 알린 저장을 다시 눌러 또 잃음: 그 0.3초 사이 다른 저장이 풀려도 띠로 알린 표시가 남음(사라졌다 다시 뜨지 않음)", async () => {
  const one = key("가상저장", { id: "1" }), two = key("가상저장", { id: "2" });
  expect([lose(one)(), lose(two)()]).toEqual([true, true]);
  await tick();
  const again = lose(one);
  expect(await win(two)).toEqual([two]);
  expect(n.lostSave()?.id, "띠에는 아직 모르는 저장이 이어서 남음(net.ts settle)").toBe(one);
  expect(again(), "뒤 예약이 그 글로 다시 적음").toBe(true);
  n.unbandAll(); // [닫기]
  const closed = lose(one);
  expect(n.lostSave(), "닫은 띠는 이어받지 않음 — 예약 때 다시 뜸").toBeUndefined();
  expect(closed()).toBe(true);
  await win(one);
});

test("net.ts 의 예약이 위 셈대로인가: 된 것(ok)이면 그만두고, 띄울 때 알린 표시(band)를 남김", () => {
  const src = readFileSync(`${import.meta.dirname}/../../web/src/shared/ui/net.ts`, "utf8");
  expect(src).toContain("|| lost?.ok || (p?.told && !unsure)) return;");
  expect(src).toContain("if (lost) lost.band = true; showBand(msg, kind, lost?.id, r.sent);");
  expect(src).toContain("const w = lostSave(); if (w) return showBand(w.msg, \"write\", w.id, w.hash);");
});
