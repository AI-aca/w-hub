// 온라인 진단 응시 화면: 서버는 했는데 답만 잃은 누름과, 다시 보내도 될 수 없는 실패. 자료는 모두 지어낸 가상 자료.
//   ① [시험 시작]의 답을 잃음 → 다시 누르면 그 시험이 이어 열림(새로 고쳐 코드를 다시 넣어도) · 다른 PC 는 지금처럼 막힘
//   ② 선생님이 응시를 막음 · 다른 PC 에서 이어 봄 → 다시 보내기를 멈추고 까닭을 알림 · 쓴 답은 파일로
//   ③ [그만두기]의 답을 잃음 → 다시 누르면 끝남 · 돌아가 답을 더 써도 저장된 뒤 끝남 ④ [듣기]의 답을 잃음 → 횟수가 줄지 않고 다시 들림
//   ④-2 보기를 누르며 나간 저장의 답을 잃음 → 저절로 다시 저장되고 붉은 줄이 남지 않음
//   ⑤ [제출]의 답을 잃고 답을 더 고친 뒤 다시 제출됨 → 들어가지 않은 답을 알리고 파일로(틀245) · 고치지 않았거나 서버가 옛것이면 전과 같은 끝 화면
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, shooter } from "./daily_kit";
import { diagAccounts, diagAudio, diagIssue, diagPaper, examCall, WS } from "./diag_kit";
import { prepare, resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("diag_exam_lost");
const S: J = {};
const enter = async (page: Page, code: string, name: string) => {
  await page.getByLabel("입장 코드", { exact: true }).fill(code);
  await page.getByLabel("이름", { exact: true }).fill(name);
  await page.getByRole("button", { name: "입장" }).click();
};
const go = (page: Page) => page.getByRole("button", { name: "시험 시작" }).click();
const timer = (page: Page) => page.getByRole("timer", { name: "남은 시간" });
/** 응시 동작 하나를 서버까지 보내고 답만 끊는다(n 번). 돌려주는 값.n = 보낸 수 */
async function loseAnswer(page: Page, action: string, times: number, hit: (b: J) => boolean = () => true) {
  const s = { n: 0 };
  await page.route((u) => u.href === API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== action || !hit(b)) return r.fallback();
    s.n++;
    if (s.n > times) return r.fallback();
    await r.fetch(); await r.abort("internetdisconnected");
  });
  return s;
}
/** 1707 · 1280 두 너비 사진 */
const shots = async (page: Page, name: string) => { for (const [w, h] of [[1280, 800], [1707, 897]]) { await page.setViewportSize({ width: w, height: h }); await shot(page, `${name}_${w}`); } };
const session = async (name: string) => (await apiCall(S.rq, "diagSessions", { paper_id: S.p.pid }, S.T.de, WS)).rows.find((r: J) => r.taker_name === name) as J;
const saved = async (code: string, name: string, q: number) => { const s = await examCall(S.rq, "diagStart", { code, name }); return (await examCall(S.rq, "diagLoad", { session: s.session })).responses[String(q)]; };
test.beforeEach(async ({ page, request }) => { S.rq = request; await page.setViewportSize({ width: 1707, height: 897 }); await prepare(page); });

test("준비: 계정 · 시험지", async ({ request }) => {
  S.T = await diagAccounts(request, "dxl");
  S.p = await diagPaper(request, S.T.owner, "가상 진단 끊김 A", 40);
});

test("① 시험 시작의 답을 잃음: 다시 누르면 그 시험이 이어 열림 · 새로 고쳐 코드를 다시 넣어도 · 다른 PC 는 막힘", async ({ page, request, browser }) => {
  const c = await diagIssue(request, S.T.de, S.p.pid, "가상시작끊김");
  await loseAnswer(page, "diagStart", 2);
  await page.goto("/?diag=1");
  await enter(page, c.code, "가상시작끊김"); await go(page);
  const who = page.getByRole("region", { name: "응시자 확인" });
  await expect(who.getByRole("alert")).toContainText("이미 시작됐으면 그 시험이 이어서 열립니다");
  await shots(page, "1_시작의_답을_잃음");
  const at = (await session("가상시작끊김")).started_at; expect(at).toBeTruthy();
  // 다른 PC(다른 브라우저)는 지금처럼 막힘
  const other = await (await browser.newContext()).newPage(); await prepare(other); await other.goto("/?diag=1"); await enter(other, c.code, "가상시작끊김");
  await expect(other.getByRole("alert")).toContainText("이미 시작했거나 제출한 코드입니다"); await other.context().close();
  // 새로 고쳐 코드를 다시 넣음 → 이어 보는 시험(또 답을 잃어도 다시 누름)
  await page.reload(); await enter(page, c.code, "가상시작끊김");
  await expect(who).toContainText("이어 보는 시험입니다");
  await who.getByRole("button", { name: "시험 이어 하기" }).click();
  await expect(who.getByRole("alert")).toContainText("연결되면 바로 다시 누르세요");
  await who.getByRole("button", { name: "시험 이어 하기" }).click();
  await expect(timer(page)).toBeVisible();
  const row = await session("가상시작끊김"); expect([row.status, row.started_at]).toEqual(["active", at]);
});

test("② 선생님이 응시를 막음: 다시 보내기를 멈추고 까닭 · 쓴 답은 파일로 · 처음 화면으로", async ({ page, request }) => {
  const c = await diagIssue(request, S.T.de, S.p.pid, "가상막힘");
  let saves = 0; page.on("request", (r) => { if ((r.postData() ?? "").includes('"diagSave"')) saves++; });
  await page.goto("/?diag=1"); await enter(page, c.code, "가상막힘"); await go(page);
  await page.getByRole("button", { name: "3번", exact: true }).click(); await page.getByLabel("3번 답").fill("막히기 전 답"); await expect.poll(() => saves).toBeGreaterThan(0);
  await apiCall(request, "diagSessionRevoke", { id: c.id }, S.T.de, WS);
  await page.getByLabel("3번 답").fill("막힌 뒤에 쓴 답");
  const box = page.getByRole("dialog", { name: "이 시험은 더 이어 쓸 수 없습니다" }); await expect(box).toBeVisible();
  await expect(box).toContainText("손을 들어 선생님께 알려 주세요"); await expect(page.locator("body")).not.toContainText("연결을 확인해 주세요");
  await shots(page, "2_선생님이_막음");
  const n = saves; await page.waitForTimeout(3500); expect(saves, "다시 보내지 않음").toBe(n);
  await expect(page.getByLabel("3번 답")).toBeDisabled();
  const down = page.waitForEvent("download"); await box.getByRole("button", { name: "답 파일 내려받기" }).click();
  expect(readFileSync(await (await down).path(), "utf8")).toContain("막힌 뒤에 쓴 답");
  await box.getByRole("button", { name: "처음 화면으로" }).click();
  await expect(page.getByLabel("입장 코드", { exact: true })).toHaveValue("");
  expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage })), "이 탭에도 남음").toContain("막힌 뒤에 쓴 답");
});

test("②-2 다른 PC 에서 이어 봄: 앞 PC 는 듣기 · 제출을 눌러도 까닭을 알림 · 새 PC 의 답은 그대로", async ({ page, request }) => {
  const c = await diagIssue(request, S.T.de, S.p.pid, "가상옮김");
  await page.goto("/?diag=1"); await enter(page, c.code, "가상옮김"); await go(page); await expect(timer(page)).toBeVisible();
  const r = await apiCall(request, "diagSessionResume", { id: c.id }, S.T.de, WS), s = await examCall(request, "diagStart", { code: r.code, name: "가상옮김" });
  await examCall(request, "diagSave", { session: s.session, answers: { [S.p.q[2]]: "새 PC 의 답" } });
  await page.locator(".dx-bar").getByRole("button", { name: "제출" }).click(); await page.getByRole("dialog", { name: "제출할까요?" }).getByRole("button", { name: "제출" }).click();
  await expect(page.getByRole("dialog", { name: "이 시험은 더 이어 쓸 수 없습니다" })).toContainText("다른 PC 에서 이어 보고 있습니다"); await expect(page.getByRole("dialog", { name: "제출할까요?" })).toHaveCount(0);
  expect((await examCall(request, "diagLoad", { session: s.session })).responses[String(S.p.q[2])]).toBe("새 PC 의 답");
});

test("③ 그만두기의 답을 잃음: 다시 누르면 끝남 · 돌아가 답을 더 쓰면 그 답까지 저장하고 끝남", async ({ page, request }) => {
  for (const [name, more] of [["가상그만하나", false], ["가상그만둘", true]] as const) {
    const c = await diagIssue(request, S.T.de, S.p.pid, name), lost = await loseAnswer(page, "diagSave", 1, (b) => b.quit === true);
    await page.goto("/?diag=1"); await enter(page, c.code, name); await go(page);
    await page.getByRole("button", { name: "3번", exact: true }).click(); await page.getByLabel("3번 답").fill("그만두기 전 답");
    await page.locator(".dx-bar").getByRole("button", { name: "그만두기" }).click();
    const box = page.getByRole("dialog", { name: "시험을 그만둘까요?" }); await box.getByRole("button", { name: "그만두기" }).click();
    await expect(box.getByRole("alert")).toContainText("그만둘 수 없습니다"); expect((await session(name)).status, "서버는 이미 그만둠").toBe("open");
    if (more) {
      await shots(page, "3_그만두기의_답을_잃음");
      await box.getByRole("button", { name: "돌아가기" }).click(); await page.getByLabel("3번 답").fill("더 쓴 답");
      await expect(page.getByText("그만둔 시험입니다. 다시 보려면 선생님께 이어하기 코드를 받으세요.")).toBeVisible();
    } else await box.getByRole("button", { name: "그만두기" }).click();
    await expect(page.getByLabel("입장 코드", { exact: true })).toBeVisible(); expect(lost.n).toBe(2);
    const r = await apiCall(request, "diagSessionResume", { id: c.id }, S.T.de, WS);
    expect(await saved(r.code, name, S.p.q[2])).toBe(more ? "더 쓴 답" : "그만두기 전 답");
    await page.unrouteAll(); await prepare(page);
  }
});

test("④ 듣기의 답을 잃음: 한 번만 듣는 문제도 다시 누르면 들림 · 들은 뒤에는 더 못 들음", async ({ page, request }) => {
  const p = await diagPaper(request, S.T.owner, "가상 진단 듣기 끊김", 30); await diagAudio(request, S.T.owner, p.pid, [p.q[0]], 1);
  const c = await diagIssue(request, S.T.de, p.pid, "가상듣기끊김"), lost = await loseAnswer(page, "diagAudioPlay", 1), wav = Buffer.alloc(8044, 0x80);
  wav.write("RIFF", 0); wav.writeUInt32LE(8036, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write("data", 36); wav.writeUInt32LE(8000, 40);
  await page.route((u) => u.href.includes("/storage/v1/object/sign/"), (r) => r.fulfill({ contentType: "audio/wav", body: wav }));
  await page.goto("/?diag=1"); await enter(page, c.code, "가상듣기끊김");
  const who = page.getByRole("region", { name: "응시자 확인" }); await who.getByRole("button", { name: "소리 확인" }).click(); await who.getByRole("checkbox", { name: "소리가 잘 들렸습니다" }).check({ timeout: 10_000 }); await go(page);
  const box = page.locator(".dx-audio"); await box.getByRole("button", { name: "듣기" }).click();
  await expect(page.getByRole("alert")).toContainText("듣기 횟수에서 빠지지 않습니다"); await expect(box).toContainText("남은 듣기 1 / 1번"); await shots(page, "4_듣기의_답을_잃음");
  await box.getByRole("button", { name: "듣기" }).click(); await expect(box).toContainText("남은 듣기 0 / 1번"); expect(lost.n).toBe(2);
  await expect(box.getByRole("button", { name: "듣기를 다 썼습니다" })).toBeDisabled({ timeout: 10_000 }); await expect(page.locator(".dx-exam > .dx-warn")).toHaveCount(0);
});

test("④-2 보기를 누르며 나간 저장의 답을 잃음: 붉은 줄 없이 저절로 다시 저장됨(다른 보기로 바꿔도)", async ({ page, request }) => {
  const c = await diagIssue(request, S.T.de, S.p.pid, "가상보기끊김"), lost = await loseAnswer(page, "diagSave", 1);
  await page.goto("/?diag=1"); await enter(page, c.code, "가상보기끊김"); await go(page);
  await page.getByRole("radio", { name: /가상 하나/ }).check(); await expect.poll(() => lost.n).toBe(1);
  await page.getByRole("radio", { name: /가상 둘/ }).check(); await expect.poll(() => lost.n).toBeGreaterThan(1); await expect(page.locator(".dx-exam")).not.toContainText("답을 저장하지 못했습니다");
  await page.waitForTimeout(500); await expect(page.locator("#net .net-band")).toHaveCount(0);
  const r = await apiCall(request, "diagSessionResume", { id: c.id }, S.T.de, WS); expect(await saved(r.code, "가상보기끊김", S.p.q[0])).toBe("2");
});

/** [제출]은 서버까지 가고 답만 잃음. 그 뒤로 off 인 동안은 아무것도 서버에 닿지 않음(인터넷 끊김). old = 다시 보냈다는 표시(again)가 없는 옛 서버 흉내 */
async function loseSubmit(page: Page, old = false) {
  const s = { off: false, sent: 0 };
  await page.route((u) => u.href === API, async (r) => {
    const a = (r.request().postDataJSON() as J | null)?.action;
    if (s.off || s.sent && a === "diagSave") return r.abort("internetdisconnected"); // 답 저장은 끝까지 안 됨 — 먼저 닿으면 '이미 제출된 시험' 안내가 뜬다
    if (a !== "diagSubmit") return r.fallback();
    if (++s.sent === 1) { await r.fetch(); s.off = true; return r.abort("internetdisconnected"); }
    if (!old) return r.fallback();
    const x = await r.fetch(), j = await x.json() as J; expect(j.again).toBe(true); delete j.again; return r.fulfill({ response: x, json: j });
  });
  return s;
}
const answerNow = async (name: string) => JSON.stringify((await apiCall(S.rq, "diagGradeGet", { attempt_id: (await session(name)).attempt_id }, S.T.de, WS)).items);
for (const c of [{ n: "시간이 끝나 저절로 다시 제출", name: "가상제출하나", edit: true, clock: true }, { n: "고치고 [제출]을 다시 누름", name: "가상제출넷", edit: true }, { n: "고치지 않고 [제출]을 다시 누름", name: "가상제출둘", edit: false }, { n: "고쳤지만 서버가 옛것", name: "가상제출셋", edit: true, old: true }] as { n: string; name: string; edit: boolean; clock?: boolean; old?: boolean }[])
test(`⑤ 제출의 답을 잃음 · ${c.n}`, async ({ page, request }) => {
  const code = await diagIssue(request, S.T.de, S.p.pid, c.name); if (c.clock) await page.clock.install();
  const s = await loseSubmit(page, c.old); await page.goto("/?diag=1"); await enter(page, code.code, c.name); await go(page);
  await page.getByRole("button", { name: "3번", exact: true }).click(); await page.getByLabel("3번 답").fill("제출할 때 답");
  await page.locator(".dx-bar").getByRole("button", { name: "제출" }).click();
  const box = page.getByRole("dialog", { name: "제출할까요?" }), press = box.getByRole("button", { name: "제출", exact: true });
  await press.click(); await expect(box.getByRole("alert")).toContainText("제출하지 못했습니다"); expect((await session(c.name)).status, "서버에는 제출됨").toBe("locked");
  if (c.edit) { await box.getByRole("button", { name: "돌아가기" }).click(); await page.getByLabel("3번 답").fill("끊긴 뒤 고친 답"); }
  if (c.clock) { await page.clock.fastForward("41:00"); await expect(box.getByRole("alert"), "끊긴 채 시간이 끝남").toContainText("제출하지 못했습니다"); }
  else if (c.edit) { await page.locator(".dx-bar").getByRole("button", { name: "제출" }).click(); }
  s.off = false; if (!c.clock) await press.click();
  const done = page.getByRole("region", { name: "제출 끝" }), kept = page.getByTestId("dx-kept"); await expect(done).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(c.clock ? 0 : 500); await expect(page.locator("#net .net-band"), "제출된 것을 확인했으므로 저장됐는지 알 수 없다는 붉은 줄은 없음").toHaveCount(0);
  if (c.edit && !c.old) {
    await expect(kept).toContainText("앞서 [제출]을 눌렀을 때의 답으로 이미 제출되어 있습니다. 그 뒤에 고친 3번 답은 제출되지 않았" + (c.clock ? "을 수 있습니다." : "습니다.")); // 끊긴 동안 고친 답으로도 여러 번 보냈으면 어느 것이 닿았는지 화면은 모른다
    await expect(kept).toContainText("끊긴 뒤 고친 답"); await expect(done).not.toContainText("지금까지 쓴 답으로"); await shots(page, c.clock ? "5_시간이_끝나_다시_제출" : "5_제출_뒤에_고친_답");
    const [file] = await Promise.all([page.waitForEvent("download"), done.getByRole("button", { name: "답 파일 내려받기" }).click()]), text = readFileSync(await file.path(), "utf8");
    expect(text).toContain("앞서 제출된 뒤에 고친 답이 있어"); expect(text).toContain("3번: 끊긴 뒤 고친 답");
    await done.getByRole("button", { name: "다음 응시자" }).click(); await expect(page.getByLabel("입장 코드", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem("whub_diag_late")), "쓴 답은 이 탭에 남음").toContain("끊긴 뒤 고친 답");
  } else { await expect(kept).toHaveCount(0); await expect(done).toContainText("제출했습니다"); await expect(done.getByRole("button", { name: "답 파일 내려받기" })).toHaveCount(0); }
  const now = await answerNow(c.name); expect(now, "서버의 답은 제출한 때 그대로").toContain("제출할 때 답"); expect(now).not.toContain("끊긴 뒤 고친 답");
  await page.unrouteAll();
});
