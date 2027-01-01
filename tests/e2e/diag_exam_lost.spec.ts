// 온라인 진단 응시 화면: 서버는 했는데 답만 잃은 누름과, 다시 보내도 될 수 없는 실패. 자료는 모두 지어낸 가상 자료.
//   ① [시험 시작]의 답을 잃음 → 다시 누르면 그 시험이 이어 열림(새로 고쳐 코드를 다시 넣어도) · 다른 PC 는 지금처럼 막힘
//   ② 선생님이 응시를 막음 · 다른 PC 에서 이어 봄 → 다시 보내기를 멈추고 까닭을 알림 · 쓴 답은 파일로
//   ③ [그만두기]의 답을 잃음 → 다시 누르면 끝남 · 돌아가 답을 더 써도 저장된 뒤 끝남 ④ [듣기]의 답을 잃음 → 횟수가 줄지 않고 다시 들림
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
