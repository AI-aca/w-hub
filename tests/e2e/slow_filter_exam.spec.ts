// 온라인 진단을 치르는 동안 답이 늦을 때: 학생 응시 화면(답 저장 · 제출 · 듣기 · 시간 끝 · 그만두기 · 답 파일)과 응시 관리(이어하기 코드 · 선생님이 제출시키기 · 이 PC에서 응시 시작 · 코드 발급).
//   쓴 답은 모두 그 학생의 것으로 들어가고, 늦게 온 답이 다음 화면 · 다음 학생 · 다른 시험지를 덮지 않아야 한다. 자료는 모두 지어낸 가상 자료.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagAudio, diagIssue, diagPaper, examCall, hop, listen as hear, WS } from "./diag_kit";
import { prepare, resetDb } from "./fixtures";
import { holdAnswers, listen, quiet } from "./slow_kit";
import { API } from "./urls";

test.describe.configure({ mode: "default", timeout: 150_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("slow_filter_exam");
let call: (a: string, b?: J) => Promise<J>, exam: (a: string, b: J) => Promise<J>, give: (nm: string, pid?: number) => Promise<{ id: number; code: string }>;
test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.T = await diagAccounts(rq, "sx");
  S.p = await diagPaper(rq, S.T.owner, "가상 늦은응시 하나", 40); S.p2 = await diagPaper(rq, S.T.owner, "가상 늦은응시 둘", 40);
  S.a = await diagPaper(rq, S.T.owner, "가상 늦은듣기", 30); await diagAudio(rq, S.T.owner, S.a.pid, [S.a.q[0]], 2);
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => {
  call = (a, b = {}) => apiCall(request, a, b, S.T.de, WS); exam = (a, b) => examCall(request, a, b); give = (nm, pid = S.p.pid) => diagIssue(request, S.T.de, pid, nm);
  await page.setViewportSize({ width: 1707, height: 897 });
});

const enter = async (p: Page, code: string, name: string) => {
  await p.getByLabel("입장 코드", { exact: true }).fill(code); await p.getByLabel("이름", { exact: true }).fill(name); await p.getByRole("button", { name: "입장" }).click();
};
const begin = async (p: Page, nm: string, clock = false) => {
  const c = await give(nm);
  await prepare(p); if (clock) await p.clock.install();
  await p.goto("/?diag=1"); await listen(p); await enter(p, c.code, nm); await p.getByRole("button", { name: "시험 시작" }).click();
  await expect(p.getByRole("timer", { name: "남은 시간" })).toBeVisible(LOAD);
  return c;
};
const no = (p: Page, n: number) => hop(p, p.getByRole("button", { name: new RegExp(`^${n}번( \\(답함\\))?$`) }));
const pick = (p: Page, t: string) => p.getByRole("radio", { name: new RegExp(t) }).check();
const bar = (p: Page, name: string) => p.locator(".dx-bar").getByRole("button", { name }).click();
const box = (p: Page, name: string) => p.getByRole("dialog", { name });
const fin = (p: Page) => p.getByRole("region", { name: "제출 끝" });
const closed = (p: Page) => p.getByTestId("dx-closed");
const sess = async (nm: string, pid = S.p.pid) => ((await call("diagSessions", { paper_id: pid, want: 200 })).rows as J[]).find((r) => r.taker_name === nm)!;
/** 서버에 든 답(문항 1~4) */
const got = async (nm: string, pid = S.p.pid) => ((await call("diagGradeGet", { attempt_id: (await sess(nm, pid)).attempt_id })).items as J[]).map((i) => i.answer ?? "");

test("1 답 저장이 늦게 닿는 사이 이어 쓰고 제출 · 제출 답도 늦음 → 쓴 답 모두 한 번에 제출 · '이어 쓸 수 없습니다'가 뜨지 않음", async ({ page }) => {
  await begin(page, "가상늦은하나");
  const save = await holdAnswers(page, ["diagSave"], true); // 서버에도 놓을 때 닿음
  await pick(page, "가상 둘"); await save.wait(1);
  await no(page, 3); await page.getByLabel("3번 답").fill("apple"); await no(page, 4); await page.getByLabel("4번 답").fill("가상 마지막 글");
  const sub = await holdAnswers(page, ["diagSubmit"]);
  await bar(page, "제출"); const d = box(page, "제출할까요?"); await d.getByRole("button", { name: "제출", exact: true }).click(); await sub.wait(1);
  await expect.soft(d.getByRole("button", { name: "제출하는 중…" })).toBeDisabled();
  await save.free(); await page.waitForTimeout(1500); // 앞 저장은 이미 제출된 시험이라 거절됨
  await shot(page, "1_제출답을기다리는중");
  await expect.soft(closed(page), "내 제출의 답을 기다리는 중인데 '이미 제출된 시험 · 저장되지 않습니다'라고 하지 않음").toHaveCount(0); await expect.soft(page.locator("#net"), "위 붉은 띠도 없음").not.toContainText("이미 제출한 시험");
  await sub.free(); await expect(fin(page)).toBeVisible(LOAD); await expect.soft(closed(page)).toHaveCount(0);
  expect.soft([await got("가상늦은하나"), sub.hit.length]).toEqual([["2", "", "apple", "가상 마지막 글"], 1]);
  await quiet(page, "실패 글 없음");
});

test("1-2 참으로 이어 쓸 수 없는 때는 전과 같음: 이미 제출된 시험에 답함 → 창과 위 붉은 띠 · 서버 시각으로 시간이 끝남 → 위 붉은 띠와 저절로 제출", async ({ page }) => {
  await begin(page, "가상이미제출"); const net = page.locator("#net");
  const session = await page.evaluate(() => Object.entries({ ...sessionStorage }).find(([k]) => /exam.*session|session$/i.test(k))?.[1] ?? "");
  expect(session, "이 화면의 응시").not.toBe(""); await exam("diagSubmit", { session, answers: { [S.p.q[0]]: "1" } }); // 다른 길로 먼저 제출됨
  await pick(page, "가상 둘"); await expect(closed(page)).toContainText("이미 제출된 시험입니다.", LOAD); await expect.soft(net).toContainText("이미 제출한 시험"); await shot(page, "1-2_참으로제출된시험");
  expect.soft(await got("가상이미제출")).toEqual(["1", "", "", ""]);
  await begin(page, "가상시각끝");
  await page.route(`${API}**`, async (r) => ((r.request().postDataJSON() as J | null)?.action === "diagSave" ? r.fulfill({ status: 409, json: { ok: false, error: "시험 시간이 끝나 답을 더 저장할 수 없습니다. [제출]을 눌러 주세요.", code: "time_over" } }) : r.fallback()));
  await pick(page, "가상 셋"); await expect(fin(page)).toContainText("시험 시간이 끝나 지금까지 쓴 답으로 제출했습니다", LOAD); await expect.soft(net).toContainText("시험 시간이 끝나 답을 더 저장할 수 없습니다"); await shot(page, "1-2_참으로시간이끝남");
  expect.soft(await got("가상시각끝")).toEqual(["3", "", "", ""]);
});

test("2 앞 학생의 늦은 저장이 남은 채 [다음 응시자]가 시작해 답함 → 다음 학생의 답은 제 것으로 · 앞 학생의 것은 그대로", async ({ page }) => {
  const b = await give("가상다음둘");
  await begin(page, "가상앞하나");
  const save = await holdAnswers(page, ["diagSave"], true);
  await pick(page, "가상 하나"); await save.wait(1);
  await bar(page, "제출"); await box(page, "제출할까요?").getByRole("button", { name: "제출", exact: true }).click(); await expect(fin(page)).toBeVisible(LOAD);
  await fin(page).getByRole("button", { name: "다음 응시자" }).click();
  await enter(page, b.code, "가상다음둘"); await page.getByRole("button", { name: "시험 시작" }).click(); await expect(page.getByRole("timer", { name: "남은 시간" })).toBeVisible(LOAD);
  await expect.soft(page.getByRole("radio", { name: /가상 하나/ }), "앞 학생이 고른 것이 보이지 않음").not.toBeChecked();
  await pick(page, "가상 셋"); await page.waitForTimeout(1500);
  await save.free(); await page.waitForTimeout(2500);
  await expect.soft(closed(page), "앞 학생의 거절된 저장이 다음 학생의 시험을 닫지 않음").toHaveCount(0); await expect.soft(page.getByRole("timer", { name: "남은 시간" })).toBeVisible();
  await bar(page, "제출"); await box(page, "제출할까요?").getByRole("button", { name: "제출", exact: true }).click(); await expect(fin(page)).toBeVisible(LOAD);
  expect.soft([await got("가상앞하나"), await got("가상다음둘")]).toEqual([["1", "", "", ""], ["3", "", "", ""]]);
});

test("2-2 앞 학생의 늦은 저장이 '시험 시간이 끝났다'로 거절됨 → 다음 학생의 시험은 그대로 열려 있고 저절로 제출되지 않음", async ({ page }) => {
  const b = await give("가상이어둘");
  await begin(page, "가상끝난하나");
  // 앞 학생의 저장 하나를 붙들었다가 서버가 시간 끝에 내는 답(409 time_over)으로 놓는다
  let held = 0, go: () => void = () => {}; const gate = new Promise<void>((ok) => { go = ok; }), subs: J[] = [];
  page.on("request", (r) => { if (r.method() === "POST" && (r.postData() ?? "").includes('"diagSubmit"')) subs.push({}); });
  await page.route(`${API}**`, async (r) => {
    if (held || (r.request().postDataJSON() as J | null)?.action !== "diagSave") return r.fallback();
    held++; await gate;
    await r.fulfill({ status: 409, json: { ok: false, error: "시험 시간이 끝나 답을 더 저장할 수 없습니다. [제출]을 눌러 주세요.", code: "time_over" } }).catch(() => undefined);
  });
  await pick(page, "가상 하나"); await expect.poll(() => held, LOAD).toBe(1);
  await bar(page, "제출"); await box(page, "제출할까요?").getByRole("button", { name: "제출", exact: true }).click(); await expect(fin(page)).toBeVisible(LOAD);
  await fin(page).getByRole("button", { name: "다음 응시자" }).click();
  await enter(page, b.code, "가상이어둘"); await page.getByRole("button", { name: "시험 시작" }).click(); const left = page.getByRole("timer", { name: "남은 시간" }); await expect(left).toBeVisible(LOAD);
  await pick(page, "가상 셋"); await no(page, 3); await page.getByLabel("3번 답").fill("쓰던 글");
  expect(subs.length, "여기까지는 앞 학생의 제출 하나").toBe(1);
  go(); await page.waitForTimeout(3500); await shot(page, "2-2_다음학생의시험");
  expect.soft(subs.length, "다음 학생의 제출이 나가지 않음").toBe(1); await expect.soft(fin(page), "다음 학생의 시험이 끝나지 않음").toHaveCount(0);
  await expect.soft(page.locator("#net"), "다음 학생에게 '시험 시간이 끝나 … [제출]을 눌러 주세요'라고 하지 않음").not.toContainText("시험 시간이 끝나");
  await expect(left).toBeVisible(); await expect.soft(left, "남은 시간도 그대로").toContainText(/(39|40)/);
  await page.getByLabel("3번 답").fill("쓰던 글을 마저 씀");
  await bar(page, "제출"); await box(page, "제출할까요?").getByRole("button", { name: "제출", exact: true }).click(); await expect(fin(page)).toBeVisible(LOAD);
  expect.soft([await got("가상끝난하나"), await got("가상이어둘")]).toEqual([["1", "", "", ""], ["3", "", "쓰던 글을 마저 씀", ""]]);
});

test("3 듣기 답이 늦는 사이 다른 문항으로 옮겼다 돌아옴 → 한 번만 세고 · 쓴 답 그대로 · 남은 한 번을 더 들음", async ({ page }) => {
  const c = await give("가상듣기늦음", S.a.pid), wav = Buffer.alloc(8044, 0x80);
  wav.write("RIFF", 0); wav.writeUInt32LE(8036, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write("data", 36); wav.writeUInt32LE(8000, 40);
  await prepare(page); await page.route((u) => u.href.includes("/storage/v1/object/sign/"), (r) => r.fulfill({ contentType: "audio/wav", body: wav }));
  await page.goto("/?diag=1"); await listen(page); await enter(page, c.code, "가상듣기늦음");
  const who = page.getByRole("region", { name: "응시자 확인" }); await who.getByRole("button", { name: "소리 확인" }).click(); await who.getByRole("checkbox", { name: "소리가 잘 들렸습니다" }).check({ timeout: 10_000 }); await page.getByRole("button", { name: "시험 시작" }).click();
  const h = await holdAnswers(page, ["diagAudioPlay"]), au = page.locator(".dx-audio");
  await hear(page); await h.wait(1); await expect.soft(au.getByRole("button", { name: "불러오는 중…" }), "두 번 눌리지 않음").toBeDisabled();
  await pick(page, "가상 둘"); await no(page, 3); await page.getByLabel("3번 답").fill("듣는 사이 쓴 답");
  await h.free(); await page.waitForTimeout(400); console.log("3 옮긴 문항에서 듣기 답이 오면 소리 칸:", await page.locator("audio.dx-player").count()); await shot(page, "3_옮긴문항에서");
  await expect.soft(page.getByLabel("3번 답")).toHaveValue("듣는 사이 쓴 답");
  await no(page, 1); await expect(au).toContainText("남은 듣기 1 / 2번", LOAD); await expect.soft(page.getByRole("radio", { name: /가상 둘/ })).toBeChecked();
  await expect(au.getByRole("button", { name: "듣기", exact: true })).toBeEnabled({ timeout: 10_000 }); await hear(page); await expect(au).toContainText("남은 듣기 0 / 2번", LOAD);
  await bar(page, "제출"); await box(page, "제출할까요?").getByRole("button", { name: "제출", exact: true }).click(); await expect(fin(page)).toBeVisible(LOAD);
  expect.soft([await got("가상듣기늦음", S.a.pid), h.hit.length]).toEqual([["2", "", "듣는 사이 쓴 답", ""], 1]);
});

test("4 답 저장이 늦는 사이 시간이 끝남 → 저절로 한 번만 제출 · 마지막에 쓴 글까지 · 제출 답이 늦어도 끝 화면", async ({ page }) => {
  await begin(page, "가상시간끝", true);
  const save = await holdAnswers(page, ["diagSave"], true);
  await pick(page, "가상 둘"); await save.wait(1); await no(page, 3); await page.getByLabel("3번 답").fill("끝나기 직전 글");
  const sub = await holdAnswers(page, ["diagSubmit"]);
  await page.clock.fastForward("41:00"); await sub.wait(1);
  await expect.soft(page.getByLabel("3번 답"), "제출하는 동안 칸이 잠김").toBeDisabled();
  await page.clock.runFor(4000); await save.free(); await page.waitForTimeout(500); await shot(page, "4_저절로제출을기다리는중");
  await expect.soft(closed(page)).toHaveCount(0);
  await sub.free(); await expect(fin(page)).toBeVisible(LOAD); await shot(page, "4_끝화면");
  await expect.soft(page.getByTestId("dx-kept"), "제출되지 않은 답이 있다고 하지 않음").toHaveCount(0);
  expect.soft([await got("가상시간끝"), sub.hit.length]).toEqual([["2", "", "끝나기 직전 글", ""], 1]);
});

test("5 그만두는 답이 늦음 → 두 번 눌리지 않고 · 그 답까지 저장되어 이어하기 코드로 그대로 이어짐 · 제출이 안 되는 동안 받은 답 파일도 마지막 글", async ({ page }) => {
  const c = await begin(page, "가상그만둠");
  const save = await holdAnswers(page, ["diagSave"]);
  await pick(page, "가상 셋"); await save.wait(1); await no(page, 3); await page.getByLabel("3번 답").fill("그만두기 직전 글");
  const cut = async (r: import("@playwright/test").Route) => ((r.request().postDataJSON() as J | null)?.action === "diagSubmit" ? r.abort("internetdisconnected") : r.fallback());
  await page.route("**/*", cut); await bar(page, "제출"); const d = box(page, "제출할까요?"); await d.getByRole("button", { name: "제출", exact: true }).click(); await expect(d.getByTestId("dx-download")).toBeVisible(LOAD);
  const [f] = await Promise.all([page.waitForEvent("download"), d.getByTestId("dx-download").click()]), txt = readFileSync(await f.path(), "utf8");
  expect.soft([txt.includes("3번: 그만두기 직전 글"), txt.includes("응시자: 가상그만둠")], "저장 답이 늦는 동안 받은 파일").toEqual([true, true]);
  await page.unroute("**/*", cut); await d.getByRole("button", { name: "돌아가기" }).click();
  await bar(page, "그만두기"); const q = box(page, "시험을 그만둘까요?"); await q.getByRole("button", { name: "그만두기" }).click(); await save.wait(2); await page.waitForTimeout(300); await shot(page, "5_그만두기기다림");
  const left = q.getByRole("button"); for (let i = 0; i < await left.count(); i++) await expect.soft(left.nth(i), "기다리는 동안 잠김").toBeDisabled();
  await save.free(); await expect(page.getByLabel("입장 코드", { exact: true })).toBeVisible(LOAD); await expect.soft(closed(page)).toHaveCount(0);
  expect.soft((await sess("가상그만둠")).status).toBe("open");
  const r = await call("diagSessionResume", { id: c.id });
  await enter(page, r.code, "가상그만둠"); await page.getByRole("button", { name: "시험 이어 하기" }).or(page.getByRole("button", { name: "시험 시작" })).click(); await expect(page.getByRole("timer", { name: "남은 시간" })).toBeVisible(LOAD);
  await expect.soft(page.getByRole("radio", { name: /가상 셋/ })).toBeChecked(); await no(page, 3); await expect.soft(page.getByLabel("3번 답")).toHaveValue("그만두기 직전 글");
});

const tea = async (p: Page, scr = "sessions") => { await openAs(p, "sx-de@test.kr", `/#/${WS}/diag/${scr}?p=${S.p.pid}`, 45_000); await expect(p.locator(".loading")).toHaveCount(0, LOAD); await listen(p); };
const rowOf = (p: Page, nm: string) => p.locator("main table").last().locator("tbody tr", { hasText: nm });
const paper = (p: Page, pid: number) => p.getByTestId("diag-paper-pick").selectOption(String(pid));
test("6 응시 관리: 이어하기 코드 · 선생님이 제출시키기의 답이 늦는 사이 시험지를 바꿈 → 누른 학생의 코드 · 누른 학생만 제출 · 바꾼 시험지의 목록 그대로", async ({ page }) => {
  for (const nm of ["가상이어하나", "가상마감하나", "가상마감두리"]) { const c = await give(nm), s = await exam("diagStart", { code: c.code, name: nm }); await exam("diagSave", { session: s.session, answers: { [S.p.q[2]]: `${nm} 글` } }); if (nm !== "가상이어하나") await call("diagSessionRevoke", { id: c.id }); }
  await give("가상둘째시험", S.p2.pid);
  await tea(page); await expect(rowOf(page, "가상이어하나")).toBeVisible(LOAD);
  let h = await holdAnswers(page, ["diagSessionResume"]);
  await page.getByRole("button", { name: "가상이어하나 이어하기 코드" }).click(); await box(page, "이어하기 코드").getByRole("button", { name: "새 코드 받기" }).click(); await h.wait(1);
  await expect.soft(page.getByRole("button", { name: "가상마감하나 선생님이 제출시키기" }), "답을 기다리는 동안 다른 줄 단추가 잠김").toBeDisabled();
  await paper(page, S.p2.pid); await expect(rowOf(page, "가상둘째시험")).toBeVisible(LOAD); await h.free();
  const d = box(page, "이어하기 코드"); await expect(d.getByTestId("diag-code")).toBeVisible(LOAD); await expect.soft(d, "누른 학생의 코드").toContainText("가상이어하나"); await shot(page, "6_이어하기코드");
  const code = (await d.getByTestId("diag-code").innerText()).replace(/\s/g, ""); await d.getByRole("button", { name: "확인" }).click();
  await expect.soft(rowOf(page, "가상둘째시험")).toHaveCount(1); await expect.soft(rowOf(page, "가상이어하나"), "앞 시험지의 목록이 덮지 않음").toHaveCount(0);
  expect.soft((await exam("diagStart", { code, name: "가상이어하나" })).session, "그 코드로 이어짐").toBeTruthy();
  await paper(page, S.p.pid); await expect(rowOf(page, "가상마감하나")).toBeVisible(LOAD);
  h = await holdAnswers(page, ["diagSessionClose"]);
  await page.getByRole("button", { name: "가상마감하나 선생님이 제출시키기" }).click(); await box(page, "선생님이 제출시키기").getByRole("button", { name: "제출시키기", exact: true }).click(); await h.wait(1);
  await paper(page, S.p2.pid); await expect(rowOf(page, "가상둘째시험")).toBeVisible(LOAD); await h.free(); await expect(page.locator("#toasts")).toContainText("제출시켰습니다.", LOAD); await page.waitForTimeout(500);
  await expect.soft(rowOf(page, "가상둘째시험")).toHaveCount(1); await expect.soft(rowOf(page, "가상마감하나")).toHaveCount(0);
  expect.soft([(await sess("가상마감하나")).status, (await got("가상마감하나"))[2], (await sess("가상마감두리")).status]).toEqual(["locked", "가상마감하나 글", "revoked"]);
  await quiet(page, "부딪힘 · 실패 글 없음");
});

test("7 입장 코드 발급의 답이 늦음 → 창이 잠기고 · 바로 다음 학생을 발급해도 제 이름 · 제 시험지 · 하나씩", async ({ page }) => {
  await tea(page);
  for (const [nm, pid] of [["가상발급하나", S.p.pid], ["가상발급두리", S.p2.pid]] as [string, number][]) {
    await paper(page, pid); await page.getByTestId("diag-issue").click();
    const d = box(page, "입장 코드 발급"); await expect.soft(d.getByTestId("diag-taker"), "앞 학생 이름이 남지 않음").toHaveValue(""); await d.getByTestId("diag-taker").fill(nm);
    const h = await holdAnswers(page, ["diagSessionIssue"]); await d.getByTestId("diag-issue-go").click(); await h.wait(1);
    await expect.soft(d.getByTestId("diag-issue-go")).toBeDisabled(); await page.keyboard.press("Escape"); await page.waitForTimeout(300); await expect.soft(d, "답을 기다리는 동안 닫히지 않음").toBeVisible();
    await h.free(); const c = box(page, "입장 코드"); await expect(c.getByTestId("diag-code")).toBeVisible(LOAD); await expect.soft(c).toContainText(nm);
    while (await page.getByRole("dialog").count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(250); }
  }
  const n = async (pid: number) => ((await call("diagSessions", { paper_id: pid, want: 200 })).rows as J[]).map((r) => r.taker_name).filter((x) => x.startsWith("가상발급"));
  expect.soft([await n(S.p.pid), await n(S.p2.pid)]).toEqual([["가상발급하나"], ["가상발급두리"]]);
  await quiet(page, "부딪힘 · 실패 글 없음");
});

test("8 이 PC에서 응시 시작: 로그아웃 답이 늦음 → 답이 오면 응시 화면 · 그사이 다른 화면을 누르면 로그인 화면(선생님 자료 없음) · 어느 쪽도 선생님 로그인은 남지 않음", async ({ page }) => {
  const left = () => page.evaluate(() => Object.entries({ ...localStorage, ...sessionStorage }).filter(([k]) => /token|session/i.test(k)).map(([k]) => k)), code = page.getByLabel("입장 코드", { exact: true });
  const go = async () => { await tea(page); const h = await holdAnswers(page, ["logout"]); await page.getByTestId("diag-this-pc").click(); await box(page, "이 PC에서 응시 시작").getByRole("button", { name: "로그아웃하고 응시 화면으로" }).click(); await h.wait(1); return h; };
  let h = await go(); await h.free(); await expect(code).toBeVisible(LOAD); await expect.soft(page).toHaveURL(/diag=1/); expect.soft(await left(), "로그인이 남지 않음").toEqual([]);
  h = await go(); await page.evaluate((u) => { location.hash = u; }, `#/${WS}/diag/attempts?p=${S.p.pid}`); await page.waitForTimeout(700); await h.free();
  await expect(code.or(page.getByRole("heading", { name: "로그인" }))).toBeVisible(LOAD); await shot(page, "8_다른화면을누른뒤"); await expect.soft(page.getByText("가상늦은하나"), "선생님 자료가 보이지 않음").toHaveCount(0);
  expect.soft(await left(), "로그인이 남지 않음").toEqual([]);
});
