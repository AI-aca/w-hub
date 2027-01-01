// 모의고사 성적 입력 › [학생 넣기]: 500명이 넘어도 말없이 빠지지 않는다 — 500명씩 나눠 차례로 보내고, 알림은 실제로 들어간 수, 도중에 멈추면 몇 명까지인지.
//   앞 넷은 브라우저 없이 나눠 보내는 셈(taker_add.ts)만, 마지막은 화면에서 501명. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { addedText, addTakers, stopText, TAKERS_AT_ONCE } from "../../web/src/areas/scores/taker_add";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API } from "./urls";

const PR = 1068;
test.use({ viewport: { width: 1707, height: 897 } });
class Refuse extends Error {}
const no = (e: unknown) => e instanceof Refuse;
const ids = (k: number) => Array.from({ length: k }, (_, i) => `s${i}`);
/** 가짜 서버: 이미 있는 학생은 건너뛰고 새로 들어간 수를 답한다. how(몇 번째 묶음) = 막는 꼴 */
function server(how: (n: number) => "refuse" | "cut" | "lost" | void = () => {}) {
  const inside = new Set<string>(), sizes: number[] = [];
  const send = (part: string[]) => {
    sizes.push(part.length);
    const h = how(sizes.length), put = () => { const was = inside.size; for (const x of part) inside.add(x); return { added: inside.size - was }; };
    if (h === "refuse") return Promise.reject(new Refuse("가상 거절"));
    if (h === "lost") put(); // 들어갔는데 답이 오지 않음
    return h ? Promise.reject(new Error("가상 끊김")) : Promise.resolve(put());
  };
  return { inside, sizes, send };
}

test("1,201명은 500 · 500 · 201 로 나눠 모두 들어가고 알림은 들어간 수", async () => {
  const s = server(), told: number[] = [], r = await addTakers(ids(1201), s.send, no, (n) => told.push(n));
  expect([s.sizes, s.inside.size, r.added, r.stop, told]).toEqual([[TAKERS_AT_ONCE, 500, 201], 1201, 1201, null, [0, 500, 1000]]);
  expect(addedText(r)).toBe("1,201명을 넣었습니다.");
});

test("이미 들어 있던 학생은 넣은 수에 세지 않음 · 같은 학생을 두 번 골라도 한 번", async () => {
  const s = server(); s.inside.add("s0"); s.inside.add("s1");
  expect(addedText(await addTakers([...ids(5), "s4"], s.send, no, () => {}))).toBe("3명을 넣었습니다. 2명은 이미 들어 있었습니다.");
  expect(addedText(await addTakers(ids(5), s.send, no, () => {}))).toBe("새로 넣은 학생이 없습니다. 5명은 이미 들어 있었습니다.");
});

test("서버가 거절하면 거기서 멈추고 몇 명까지 들어갔는지 · 한 묶음뿐이면 까닭만", async () => {
  const s = server((n) => (n === 2 ? "refuse" : undefined)), r = await addTakers(ids(1201), s.send, no, () => {});
  expect([s.sizes.length, r.done.length, r.stop?.sure]).toEqual([2, 500, true]);
  expect(stopText(r, 1201, "가상 거절")).toBe("1,201명 가운데 500명까지 넣고 멈췄습니다. 나머지 701명은 넣지 않았습니다. [701명 넣기]를 누르면 이어서 넣습니다(이미 들어간 학생은 두 번 들어가지 않습니다). 까닭: 가상 거절");
  expect(stopText(await addTakers(ids(3), server(() => "refuse").send, no, () => {}), 3, "가상 거절")).toBe("가상 거절");
});

test("답을 못 받으면 들어갔는지 모른다고 알리고, 남은 학생을 다시 보내면 두 번 들어가지 않음", async () => {
  const s = server((n) => (n === 2 ? "lost" : undefined)), all = ids(1201), r = await addTakers(all, s.send, no, () => {});
  expect(stopText(r, 1201, "가상 끊김")).toContain("500명까지 넣고 멈췄습니다. 그다음 500명은 들어갔는지 알 수 없습니다(나머지 201명은 보내지 않음). [701명 넣기]");
  const again = await addTakers(all.filter((x) => !r.done.includes(x)), s.send, no, () => {});
  expect([again.stop, s.inside.size, addedText(again)]).toEqual([null, 1201, "201명을 넣었습니다. 500명은 이미 들어 있었습니다."]);
});

test("화면: 501명을 고르고 둘째 묶음이 끊기면 창에 남은 1명, 다시 누르면 501명이 됨", async ({ page, request: rq }) => {
  test.setTimeout(240_000);
  const LOAD = { timeout: 60_000 }, sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'scores_mock';
    insert into people.students (workspace_id, name, center_id) select 'weiz', '가상' || lpad(g::text, 3, '0'), (select id from org.centers where workspace_id = 'weiz' order by sort limit 1) from generate_series(1, 501) g;`);
  const owner = await token(rq, "owner@test.kr", "가상원장"), call = (a: string, b: J = {}) => apiCall(rq, a, b, owner, "weiz");
  const id = (await call("mockCreate", { school_year: 2047, round: 1, title: "가상 많은 학생" })).id as number;
  const g = await call("mockGet", { id });
  await call("mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2047, round: 1, title: g.exam.title, date: null, conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: [{ id: null, no: "1", area: g.exam.areas.math[0], max: 10 }], sci: [] }, cutoffs: [] });
  let cut = true, more = true, free = () => {}; const sent: number[] = [], gate = new Promise<void>((ok) => { free = ok; });
  await page.route((u) => u.href === API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action === "mockStudents" && more) { const res = await r.fetch({ timeout: 60_000 }); return r.fulfill({ response: res, json: { ...(await res.json()), more: true } }); } // 명부가 2,000명을 넘었을 때의 답(서버 시험이 진짜로 봄)
    if (b?.action !== "mockTakerAdd") return r.fallback();
    sent.push(b.student_ids.length);
    if (cut && b.student_ids.length === 1) { await gate; await r.fetch({ timeout: 60_000 }); return r.abort("internetdisconnected"); } // 들어갔는데 답이 오지 않음
    return r.fallback();
  });
  await openAs(page, "owner@test.kr", `/#/weiz/mock/${id}/input`, 60_000);
  await page.getByRole("button", { name: /학생 넣기/ }).first().click(LOAD);
  const d = page.locator("dialog", { has: page.locator("h2", { hasText: "학생 넣기" }) });
  await expect(d.getByTestId("taker-more"), "목록이 잘렸으면 이름으로 찾으라고 알림").toContainText("보이지 않는 학생은 이름으로 찾아 넣으세요", LOAD);
  await prPhoto(page, PR, "taker-more"); await prPhoto(page, PR, "taker-more-1280", 1280);
  more = false;
  await d.getByLabel("이름 검색").fill("가상"); await d.getByRole("button", { name: "검색", exact: true }).click();
  await expect(d.locator("label.item"), "500명에서 잘리지 않음").toHaveCount(501, LOAD);
  await expect(d.getByTestId("taker-more")).toHaveCount(0);
  await d.getByText("모두 고르기").click();
  await d.locator(".df button", { hasText: "501명 넣기" }).click();
  await expect(d.locator(".df button.pri"), "몇 명까지 갔는지").toHaveText("넣는 중… 500 / 501명", LOAD);
  await prPhoto(page, PR, "taker-going"); free();
  await expect(d.locator(".note b", { hasText: "501명 가운데 500명까지 넣고 멈췄습니다. 그다음 1명은 들어갔는지 알 수 없습니다" })).toBeVisible(LOAD);
  await expect(d.locator("label.item"), "들어간 학생은 목록에서 빠짐").toHaveCount(1);
  await prPhoto(page, PR, "taker-stop"); await prPhoto(page, PR, "taker-stop-1280", 1280);
  cut = false;
  await d.locator(".df button", { hasText: /^1명 넣기/ }).click();
  await expect(page.getByText("새로 넣은 학생이 없습니다. 1명은 이미 들어 있었습니다.").first()).toBeVisible(LOAD);
  await expect(d).toHaveCount(0);
  expect(sent[0]).toBe(500); expect(new Set(sent)).toEqual(new Set([500, 1]));
  expect(((await call("mockGet", { id })).takers as J[]).length).toBe(501);
});
