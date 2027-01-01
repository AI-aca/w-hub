// 온라인 진단 응시 화면이 먼저 묻는 것 셋(원본 playBundleAudio · updatePage). 자료는 모두 지어낸 가상 자료.
//   ① [듣기]: 확인해야 횟수를 쓰고 소리가 남 · [돌아가기]면 횟수 그대로
//   ② 듣는 중에 쪽을 옮김: [머무르기]면 그 쪽에 머물고 소리가 이어짐(횟수 그대로) · [옮기기]면 끊김 · 소리가 안 끊기는 이동은 묻지 않음
//   ③ 답하지 않은 문항이 있는 채 쪽을 옮김: 그 번호를 대고 물음(한 문항 쪽 · 여러 문항 쪽 · 번호판) · 다 답했거나 같은 쪽 안이면 묻지 않음
import { expect, test, type Page } from "@playwright/test";
import { type J, shooter } from "./daily_kit";
import { diagAccounts, diagAudio, diagIssue, diagPaper, listen } from "./diag_kit";
import { prepare, resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ mode: "serial" });
const shot = shooter("diag_exam_ask", false), S: J = {};
/** 무음 소리(60초) */
function wav(): Buffer {
  const rate = 8000, n = rate * 60, b = Buffer.alloc(44 + n, 0x80);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
}
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.T = await diagAccounts(rq, "dxa");
  S.p = await diagPaper(rq, S.T.owner, "가상 진단 묻는 창", 40);
  await diagAudio(rq, S.T.owner, S.p.pid, [S.p.q[0], S.p.q[1]]); // 1 · 2번이 한 묶음, 두 번까지
  await rq.dispose();
});

/** 시험을 시작한 화면. plays = 서버에 간 [듣기] 수 */
async function begin(page: Page, request: Parameters<typeof diagIssue>[0], name: string): Promise<{ plays: () => number }> {
  let n = 0;
  const c = await diagIssue(request, S.T.de, S.p.pid, name), body = wav();
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.route((u) => u.href.includes("/storage/v1/object/sign/"), (r) => r.fulfill({ contentType: "audio/wav", body }));
  page.on("request", (r) => { if (r.url() === API && (r.postData() ?? "").includes('"diagAudioPlay"')) n++; });
  await page.goto("/?diag=1");
  await page.getByLabel("입장 코드", { exact: true }).fill(c.code);
  await page.getByLabel("이름", { exact: true }).fill(name);
  await page.getByRole("button", { name: "입장" }).click();
  const who = page.getByRole("region", { name: "응시자 확인" });
  await who.getByRole("button", { name: "소리 확인" }).click();
  await who.getByRole("checkbox", { name: "소리가 잘 들렸습니다" }).check({ timeout: 10_000 });
  await who.getByRole("button", { name: "시험 시작" }).click();
  await expect(page.getByRole("timer", { name: "남은 시간" })).toBeVisible();
  return { plays: () => n };
}
const ask = (p: Page) => p.getByTestId("dx-ask");
const press = (p: Page, name: string) => ask(p).getByRole("button", { name, exact: true }).click();
const box = (p: Page) => p.locator(".dx-audio");
const next = (p: Page) => p.getByRole("button", { name: /^다음.*▶$/ });
const num = (p: Page, n: number) => p.getByRole("navigation", { name: "문항 번호" }).getByRole("button", { name: new RegExp(`^${n}번`) });
const player = (p: Page) => p.locator("audio.dx-player");
const at = (p: Page) => player(p).evaluate((a) => (a as HTMLAudioElement).currentTime);
/** 소리가 멈추지 않고 이어지고 있는지 */
async function goesOn(p: Page, from: number): Promise<void> {
  expect(await player(p).getAttribute("data-mark"), "같은 소리 칸").toBe("first");
  expect(await player(p).evaluate((a) => (a as HTMLAudioElement).paused)).toBe(false);
  await expect.poll(() => at(p), "이어서 나옴(처음부터가 아님)").toBeGreaterThan(from);
}
const both = async (p: Page, name: string) => { for (const [w, h] of [[1280, 800], [1707, 897]]) { await p.setViewportSize({ width: w, height: h }); await shot(p, `${name}_${w}`); } };

test("듣기: 먼저 묻고 [돌아가기]면 횟수 그대로 → 듣는 중에 쪽을 옮기면 묻고 [머무르기]면 소리가 이어짐 → [옮기기]면 끊김", async ({ page, request }) => {
  const s = await begin(page, request, "가상묻는하나");
  await box(page).getByRole("button", { name: "듣기" }).click();
  await expect(ask(page)).toContainText("먼저 문항의 내용을 확인한 뒤 들으세요.");
  await expect(ask(page)).toContainText("남은 듣기는 2번입니다. 한 번 시작하면 멈추거나 되돌릴 수 없습니다.");
  await both(page, "1_듣기_누르면");
  await press(page, "돌아가기");
  await expect(ask(page)).toHaveCount(0);
  await expect(box(page)).toContainText("남은 듣기 2 / 2번");
  await expect(player(page)).toHaveCount(0);
  expect(s.plays(), "서버에 가지 않음").toBe(0);
  await listen(page);
  await expect(box(page)).toContainText("남은 듣기 1 / 2번");
  expect(s.plays()).toBe(1);
  await expect.poll(() => at(page), "소리가 나옴").toBeGreaterThan(0);
  await player(page).evaluate((a) => { a.dataset.mark = "first"; });

  // 같은 묶음(1 → 2번)은 소리가 끊기지 않으니, 답했으면 아무것도 묻지 않음
  await page.getByRole("radio", { name: /가상 둘/ }).check();
  await next(page).click();
  await expect(ask(page)).toHaveCount(0);
  await expect(page.getByText("정답 2개를 고르세요.")).toBeVisible();
  await page.getByRole("checkbox", { name: /가상 가/ }).check();
  await page.getByRole("checkbox", { name: /가상 다/ }).check();

  // 묶음 밖(3번)으로: [다음]도 번호판도 물음. 머무르면 그 쪽 그대로, 소리는 이어서, 횟수 그대로
  for (const go of [next(page), num(page, 3)]) {
    const t = await at(page);
    await go.click();
    await expect(ask(page)).toContainText("듣기가 나오는 중입니다. 옮기면 소리가 끊기고, 쓴 듣기 횟수는 돌아오지 않습니다.");
    await expect(ask(page), "다 답했으니 문항 이야기는 없음").not.toContainText("답하지 않은");
    if (!S.cutShot) { S.cutShot = true; await both(page, "2_듣는중에_옮기면"); }
    await goesOn(page, t);
    await press(page, "머무르기");
    await expect(page.getByText("정답 2개를 고르세요.")).toBeVisible();
    await goesOn(page, await at(page));
    await expect(box(page)).toContainText("남은 듣기 1 / 2번");
    await expect(box(page).getByRole("button", { name: "듣는 중…" })).toBeDisabled();
  }
  expect(s.plays(), "횟수를 더 쓰지 않음").toBe(1);
  await next(page).click();
  await press(page, "옮기기");
  await expect(page.getByLabel("3번 답")).toBeVisible();
  await expect(player(page)).toHaveCount(0);
  // 되돌아와도 남은 한 번은 그대로 · 소리가 없으면 듣기 이야기 없이 물음
  await num(page, 1).click();
  await expect(ask(page)).toContainText("이 쪽에 아직 답하지 않은 문항이 있습니다(3번).");
  await expect(ask(page)).not.toContainText("듣기가 나오는 중");
  await press(page, "옮기기");
  await expect(box(page)).toContainText("남은 듣기 1 / 2번");
  await expect(box(page).getByRole("button", { name: "듣기" })).toBeEnabled();
});

test("답하지 않은 문항: 한 문항 쪽 · 여러 문항 쪽 · 번호판에서 그 번호를 대고 물음 · 답했거나 같은 쪽 안이면 묻지 않음", async ({ page, request }) => {
  await begin(page, request, "가상묻는둘");
  await next(page).click();
  await expect(ask(page)).toContainText("이 쪽에 아직 답하지 않은 문항이 있습니다(1번).");
  await both(page, "3_안쓴문항_한문항쪽");
  await press(page, "머무르기");
  await expect(page.getByRole("radio", { name: /가상 둘/ })).toBeVisible();
  await page.getByRole("radio", { name: /가상 둘/ }).check();
  await next(page).click();
  await expect(ask(page)).toHaveCount(0);
  // 정답이 둘인 문항은 둘을 골라야 답한 것(위 '푼 문항' 셈과 같음)
  await page.getByRole("checkbox", { name: /가상 가/ }).check();
  await num(page, 4).click();
  await expect(ask(page)).toContainText("(2번).");
  await press(page, "옮기기");
  await expect(page.getByLabel("4번 답")).toBeVisible();
  // 세 문항씩: 첫 쪽(1 ~ 3번) 안의 번호는 묻지 않고, 쪽을 나갈 때 안 쓴 번호를 모두 댐
  await page.getByTestId("dx-size").selectOption("3");
  await num(page, 1).click();
  await expect(ask(page)).toContainText("(4번).");
  await press(page, "옮기기");
  await expect(page.getByTestId("dx-q")).toHaveCount(3);
  await num(page, 3).click();
  await expect(ask(page)).toHaveCount(0);
  await next(page).click();
  await expect(ask(page)).toContainText("이 쪽에 아직 답하지 않은 문항이 있습니다(2번 · 3번).");
  await both(page, "4_안쓴문항_세문항쪽");
  await press(page, "머무르기");
  await expect(page.getByTestId("dx-q")).toHaveCount(3);
});

test("듣는 중에 답하지 않은 채 옮기면 둘을 한 창에서 물음 · 쪽 모양을 바꿔 소리가 끊길 때도 묻고 [머무르기]면 모양도 그대로", async ({ page, request }) => {
  await begin(page, request, "가상묻는셋");
  // 모두 보이는 쪽에서 3번에 있으면서 듣는 중 → 한 문항 쪽으로 바꾸면 듣던 묶음이 안 보여 끊김
  await page.getByTestId("dx-size").selectOption("0");
  await num(page, 3).click();
  await expect(ask(page)).toHaveCount(0);
  await listen(page);
  await expect.poll(() => at(page)).toBeGreaterThan(0);
  await player(page).evaluate((a) => { a.dataset.mark = "first"; });
  await page.getByTestId("dx-size").selectOption("1");
  await expect(ask(page)).toContainText("듣기가 나오는 중입니다.");
  await press(page, "머무르기");
  await expect(page.getByTestId("dx-size")).toHaveValue("0");
  await expect(page.getByTestId("dx-q")).toHaveCount(4);
  await goesOn(page, await at(page));
  // 듣던 문항이 남는 모양(1번에 있음)은 묻지 않음 → 그 쪽에서 3번으로: 둘을 함께 물음
  await num(page, 1).click();
  await page.getByTestId("dx-size").selectOption("1");
  await expect(ask(page)).toHaveCount(0);
  await goesOn(page, await at(page));
  await num(page, 3).click();
  await expect(ask(page)).toContainText("듣기가 나오는 중입니다.");
  await expect(ask(page)).toContainText("(1번).");
  await both(page, "5_둘을_한창에");
  await press(page, "옮기기");
  await expect(player(page)).toHaveCount(0);
  await expect(page.getByLabel("3번 답")).toBeVisible();
});
