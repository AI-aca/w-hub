// 온라인 진단 › 고정 PC 응시 화면 시험(8-B, 주소 ?diag=1 — 로그인 없음). 자료는 모두 지어낸 가상 자료.
// 차례: 입장(이름 틀림 → 남은 횟수 안내) → 본인 확인 → 시험(객관형 · 정답 둘 · 주관형 · 서술형, 문항 옮기기) → 제출 확인 → 잠금 화면(점수 없음)
//       → [다음 응시자](입장 칸 비움 · 세션 비움) → 같은 코드 다시 넣기(막힘) · 시간 제한 없는 시험지(자동 제출 안 됨)
//       · 듣기 있는 시험지는 시작 전 소리 확인(브라우저가 만든 소리, 시험 시간·듣기 횟수 그대로) · 두 너비 사진.
//       · 이어 보기(시작 뒤 시험지를 못 받음 → 같은 PC [다시 불러오기] · 끊긴 동안 쓴 답은 이 PC 에 남았다가 저장 · 시작하면 선생님 로그인 풀림)
//       · 같은 묶음 안에서 문항을 옮겨도 듣기 소리가 끊기지 않음(듣는 중에는 [듣기]를 다시 못 누름).
//       · 듣다가 창이 닫힘 → 이어하기 코드로 다시 들어오면 다시 들림(답 · 시작 시각 그대로 → 제출 → 채점). 치르는 동안에는 횟수 제한, 새로 고침도 다시 들음(원본과 같음).
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token, widthsCheck } from "./daily_kit";
import { diagAccounts, diagAudio, diagIssue, diagPaper, examCall, WS } from "./diag_kit";
import { prepare, resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("diag_exam");
const S: J = {};
const enter = async (page: Page, code: string, name: string) => {
  await page.getByLabel("입장 코드", { exact: true }).fill(code);
  await page.getByLabel("이름", { exact: true }).fill(name);
  await page.getByRole("button", { name: "입장" }).click();
};
/** 응시 동작 하나를 끊는다(cut() 가 참인 동안 — 인터넷이 끊긴 것처럼) */
const cutAction = (page: Page, action: string, cut: () => boolean) =>
  page.route((u) => u.href === API, (r) => (cut() && (r.request().postDataJSON() as J | null)?.action === action ? r.abort("internetdisconnected") : r.fallback()));
/** 무음 WAV(초) — 듣기 소리 대신(끝나기 전에 문항을 옮겨 보려고 길게) */
function silentWav(sec: number): Buffer {
  const rate = 8000, n = rate * sec, b = Buffer.alloc(44 + n, 0x80);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
}

test("준비: 계정 · 시험지 둘(40분 · 시간 제한 없음) · 입장 코드", async ({ request }) => {
  S.T = await diagAccounts(request, "dx");
  S.p = await diagPaper(request, S.T.owner, "가상 진단 응시 A", 40);
  S.free = await diagPaper(request, S.T.owner, "가상 진단 제한 없음", 0);
  S.c = await diagIssue(request, S.T.de, S.p.pid, "가상응시생");
});

test("입장: 이름이 틀리면 같은 안내(남은 횟수 없음) · 맞으면 본인 확인 → 시험 → 제출 → 점수 없는 잠금 화면 → [다음 응시자]", async ({ page, request }) => {
  await prepare(page);
  await page.goto("/?diag=1");
  await expect(page.getByRole("region", { name: "입장 코드 입력" })).toBeVisible();
  await widthsCheck(page, "응시 입장", "entry", shot);
  await enter(page, S.c.code, "가상다른이름");
  await expect(page.getByRole("alert")).toContainText("입장 코드나 이름이 맞지 않습니다. 다시 확인하고, 계속 안 되면 선생님께 말하세요.");
  await enter(page, S.c.code.toLowerCase(), "가상 응시생");
  const who = page.getByRole("region", { name: "응시자 확인" });
  await expect(who).toContainText("가상응시생");
  await expect(who).toContainText("40분");
  await page.getByRole("button", { name: "시험 시작" }).click();
  await expect(page.getByRole("timer", { name: "남은 시간" })).toBeVisible();
  // 정답·배점·점수는 화면에 없음
  await expect(page.locator("body")).not.toContainText("가상 모범답안");
  await page.getByRole("radio", { name: /가상 둘/ }).check();
  await page.getByRole("button", { name: "다음 ▶" }).click();
  await expect(page.getByText("정답 2개를 고르세요.")).toBeVisible(); // 복수정답은 정답 수만큼(원본 '(정답 N개)')
  await page.getByRole("checkbox", { name: /가상 다/ }).check();
  await page.getByRole("checkbox", { name: /가상 가/ }).check();
  await page.getByRole("button", { name: "다음 ▶" }).click();
  await page.getByLabel("3번 답").fill("red car");
  await page.getByRole("button", { name: "4번", exact: true }).click();
  await page.getByLabel("4번 답").fill("가상 작문 답입니다.");
  await widthsCheck(page, "응시 화면", "paper", shot);
  await page.locator(".dx-bar").getByRole("button", { name: "제출" }).click();
  const box = page.getByRole("dialog", { name: "제출할까요?" });
  await expect(box).toBeVisible();
  await box.getByRole("button", { name: "제출" }).click();
  await expect(page.getByRole("button", { name: "다음 응시자" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/\d+\s*점/);
  await shot(page, "done_1360");
  // 서버에는 1단계 자동 채점(객관형 둘 · 주관형) 결과가 있고 서술형은 점수 빈 칸
  const g = (await apiCall(request, "diagGradeList", { paper_id: S.p.pid }, S.T.de, WS)).rows;
  expect(g.map((r: J) => [r.taker_name, r.pending])).toEqual([["가상응시생", 1]]);
  const one = await apiCall(request, "diagGradeGet", { attempt_id: g[0].id }, S.T.de, WS);
  expect(one.items.map((i: J) => [i.no, i.answer, i.score])).toEqual([["1", "2", 2], ["2", "1,3", 1], ["3", "red car", 3], ["4", "가상 작문 답입니다.", null]]); // 번호는 글자(문항 번호 칸)
  // [다음 응시자]: 입장 칸이 비고 세션이 사라짐
  await page.getByRole("button", { name: "다음 응시자" }).click();
  await expect(page.getByLabel("입장 코드", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("이름", { exact: true })).toHaveValue("");
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => /diag/i.test(k)))).toEqual([]);
  // 제출한 코드로는 다시 들어오지 못함
  await enter(page, S.c.code, "가상응시생");
  await expect(page.getByRole("alert")).toContainText("이미");
});

test("듣기 있는 시험지: 시작 전 소리 확인(들렸다고 표시해야 시작) · 시험 시간·듣기 횟수는 그대로", async ({ page, request }) => {
  const p = await diagPaper(request, S.T.owner, "가상 진단 듣기", 30);
  const bid = await diagAudio(request, S.T.owner, p.pid, p.q[0]);
  const c = await diagIssue(request, S.T.de, p.pid, "가상듣기생");
  await prepare(page);
  await page.goto("/?diag=1");
  await enter(page, c.code, "가상듣기생");
  const who = page.getByRole("region", { name: "응시자 확인" });
  const sound = who.getByRole("group", { name: "소리 확인" });
  await expect(sound).toBeVisible();
  await expect(who.getByRole("button", { name: "시험 시작" })).toBeDisabled();
  await expect(sound.getByRole("checkbox", { name: "소리가 잘 들렸습니다" })).toBeDisabled();
  await sound.getByRole("button", { name: "소리 확인" }).click();
  await expect(sound.getByRole("button", { name: "소리 다시 듣기" })).toBeVisible({ timeout: 10_000 });
  await sound.getByRole("checkbox", { name: "소리가 잘 들렸습니다" }).check();
  await widthsCheck(page, "소리 확인", "sound", shot);
  // 아직 시작 전: 세션은 발급함 그대로(시간이 흐르지 않음)
  expect((await apiCall(request, "diagSessions", { paper_id: p.pid }, S.T.de, WS)).rows.map((r: J) => [r.status, r.started_at])).toEqual([["open", null]]);
  await who.getByRole("button", { name: "시험 시작" }).click();
  await expect(page.locator(".dx-audio")).toContainText("남은 듣기 2 / 2번");
  const st = (await apiCall(request, "diagSessions", { paper_id: p.pid }, S.T.de, WS)).rows[0];
  expect(st.status).toBe("active");
  void bid;
});

test("시간 제한 없는 시험지: '시간 제한 없음' · 몇 초 지나도 자동 제출되지 않음", async ({ page, request }) => {
  const c = await diagIssue(request, S.T.de, S.free.pid, "가상무제한");
  await prepare(page);
  await page.goto("/?diag=1");
  await enter(page, c.code, "가상무제한");
  await expect(page.getByRole("region", { name: "응시자 확인" })).toContainText("제한 없음");
  await page.getByRole("button", { name: "시험 시작" }).click();
  await expect(page.locator(".dx-bar")).toContainText("시간 제한 없음");
  await page.waitForTimeout(2500);
  await expect(page.getByRole("button", { name: "다음 응시자" })).toHaveCount(0);
  await expect(page.locator(".dx-bar")).toBeVisible();
  const st = (await apiCall(request, "diagSessions", { paper_id: S.free.pid }, S.T.de, WS)).rows;
  expect(st.map((r: J) => r.status)).toEqual(["active"]);
});

test("이어 보기: 시작 뒤 시험지를 못 받아도 같은 PC 에서 [다시 불러오기] · 끊긴 동안 쓴 답은 이 PC 에 남아 다시 저장 · 시작하면 선생님 로그인 풀림", async ({ page, request }) => {
  const c = await diagIssue(request, S.T.de, S.p.pid, "가상이어보기");
  const teacher = await token(request, "dx-de@test.kr", "가상de"); // 이 PC 에 남은 선생님 로그인(다른 시험이 쓰는 토큰과 따로)
  await prepare(page);
  let noLoad = true, noSave = false;
  await cutAction(page, "diagLoad", () => noLoad);
  await cutAction(page, "diagSave", () => noSave);
  await page.goto("/?diag=1");
  await page.evaluate((t) => localStorage.setItem("whub_token", t), teacher);
  await enter(page, c.code, "가상이어보기");
  await page.getByRole("button", { name: "시험 시작" }).click();
  // 시험지를 못 받음: 세션은 이 PC 에 남고, 입장 칸 없이 [다시 불러오기]만(새 코드·다른 사람으로 못 들어감)
  const retry = page.getByRole("region", { name: "시험지 다시 불러오기" });
  await expect(retry).toBeVisible();
  await expect(page.getByLabel("입장 코드", { exact: true })).toHaveCount(0);
  // 시작하면 이 PC 의 선생님 로그인이 풀림(이 PC 값 + 서버 세션)
  expect(await page.evaluate(() => localStorage.getItem("whub_token"))).toBeNull();
  await expect(apiCall(request, "diagSessions", { paper_id: S.p.pid }, teacher, WS)).rejects.toThrow();
  // 새로 고침해도 같은 자리
  await page.reload();
  await expect(retry).toBeVisible();
  noLoad = false;
  await retry.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(page.getByRole("timer", { name: "남은 시간" })).toBeVisible();
  // 저장이 끊긴 동안 쓴 답 → 새로 고침해도 이 PC 에 남음
  noSave = true;
  await page.getByRole("button", { name: "3번", exact: true }).click();
  await page.getByLabel("3번 답").fill("가상 끊김 답");
  await expect(page.locator(".dx-save")).toContainText("답을 저장하지 못했습니다");
  await page.reload();
  await page.getByRole("button", { name: /^3번/ }).click(); // 답한 문항은 '3번 (답함)'
  await expect(page.getByLabel("3번 답")).toHaveValue("가상 끊김 답");
  // 다시 이어지면 서버에 저장되고 이 PC 의 보관은 지워짐
  noSave = false;
  const session = await page.evaluate(() => sessionStorage.getItem("whub_diag_session"));
  await expect.poll(async () => (await examCall(request, "diagLoad", { session })).responses?.[String(S.p.q[2])], { timeout: 10_000 }).toBe("가상 끊김 답");
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("whub_diag_answers"))).toBeNull();
  // 끊긴 채 쓴 답이 남아 있어도 제출·[다음 응시자]면 지워진다
  noSave = true;
  await page.getByLabel("3번 답").fill("가상 끊김 답 둘");
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("whub_diag_answers"))).not.toBeNull();
  noSave = false;
  await page.locator(".dx-bar").getByRole("button", { name: "제출" }).click();
  await page.getByRole("dialog", { name: "제출할까요?" }).getByRole("button", { name: "제출" }).click();
  await page.getByRole("button", { name: "다음 응시자" }).click();
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => /diag/i.test(k)))).toEqual([]);
});

test("듣기: 같은 묶음 안에서 문항을 옮겨도 소리가 끊기지 않고 · 듣는 중에는 [듣기]를 다시 못 누름(횟수 그대로)", async ({ page, request }) => {
  const p = await diagPaper(request, S.T.owner, "가상 진단 듣기 둘", 30);
  await diagAudio(request, S.T.owner, p.pid, [p.q[0], p.q[1]]);
  const c = await diagIssue(request, S.T.de, p.pid, "가상듣기둘");
  await prepare(page);
  await page.route((u) => u.href.includes("/storage/v1/object/sign/"), (r) => r.fulfill({ contentType: "audio/wav", body: silentWav(20) }));
  await page.goto("/?diag=1");
  await enter(page, c.code, "가상듣기둘");
  const who = page.getByRole("region", { name: "응시자 확인" });
  await who.getByRole("button", { name: "소리 확인" }).click();
  await who.getByRole("checkbox", { name: "소리가 잘 들렸습니다" }).check({ timeout: 10_000 });
  await who.getByRole("button", { name: "시험 시작" }).click();
  await expect(page.getByTestId("diag-exam-range")).toHaveText("[1~2]"); // 묶음 머리의 문항 범위(원본 14952-14992 '[1~2] 묶음 글')
  const box = page.locator(".dx-audio");
  await box.getByRole("button", { name: "듣기" }).click();
  await expect(box).toContainText("남은 듣기 1 / 2번");
  await expect(box.getByRole("button", { name: "듣는 중…" })).toBeDisabled();
  const player = page.locator("audio.dx-player");
  await expect(player).toHaveCount(1);
  await player.evaluate((a) => { a.dataset.mark = "first"; });
  await page.getByRole("button", { name: "다음 ▶" }).click(); // 2번 = 같은 묶음
  await expect(page.getByText("정답 2개를 고르세요.")).toBeVisible(); // 복수정답은 정답 수만큼(원본 '(정답 N개)')
  await expect(page.locator("audio.dx-player")).toHaveAttribute("data-mark", "first"); // 같은 소리 칸 그대로(새로 틀지 않음)
  await expect(box).toContainText("남은 듣기 1 / 2번");
  // 묶음 밖 문항(3번)으로 가면 멈춤
  await page.getByRole("button", { name: "다음 ▶" }).click();
  await expect(page.locator("audio.dx-player")).toHaveCount(0);
  await expect(page.getByTestId("diag-exam-range")).toHaveCount(0); // 묶음 밖 문항은 범위 없음
});

// 원장님 결정 12-28: 튕긴 학생은 다시 들을 수 있게(옛 사이트와 같음). 튕기지 않고 치르는 동안에는 횟수 제한 그대로
test("듣기 1회: 듣다가 창이 닫힘 → 이어하기 코드 → 다시 들림 · 답 · 시작 시각 그대로 → 치르는 동안은 다시 못 들음 → 새로 고침하면 다시 들음 → 제출 → 채점(1707)", async ({ page, request, browser }) => {
  const NAME = "가상튕긴생", p = await diagPaper(request, S.T.owner, "가상 진단 듣기 한 번", 30);
  await diagAudio(request, S.T.owner, p.pid, [p.q[0]], 1);
  const c = await diagIssue(request, S.T.de, p.pid, NAME);
  // 응시 PC(선생님과 다른 브라우저)
  const pc = await browser.newContext({ viewport: { width: 1707, height: 897 } });
  const open = async () => {
    const x = await pc.newPage();
    x.setDefaultTimeout(20_000);
    await prepare(x);
    await x.route((u) => u.href.includes("/storage/v1/object/sign/"), (r) => r.fulfill({ contentType: "audio/wav", body: silentWav(20) }));
    await x.goto("/?diag=1");
    return x;
  };
  const start = async (x: Page, code: string, go: string, snap = "") => {
    await enter(x, code, NAME);
    const who = x.getByRole("region", { name: "응시자 확인" });
    await who.getByRole("button", { name: "소리 확인" }).click();
    await who.getByRole("checkbox", { name: "소리가 잘 들렸습니다" }).check({ timeout: 10_000 });
    if (snap) { await shot(x, snap); await expect(who).toContainText("듣기는 처음부터 다시 들을 수 있습니다"); }
    await who.getByRole("button", { name: go }).click();
    await expect(x.getByRole("timer", { name: "남은 시간" })).toBeVisible();
  };
  const startedAt = async () => (await apiCall(request, "diagSessions", { paper_id: p.pid }, S.T.de, WS)).rows.find((r: J) => r.taker_name === NAME).started_at;
  const left = async (x: Page) => { const [m, s] = (await x.getByRole("timer", { name: "남은 시간" }).innerText()).match(/\d+/g)!.map(Number); return m * 60 + s; };

  const a = await open(), box = a.locator(".dx-audio");
  await start(a, c.code, "시험 시작");
  const t0 = await startedAt();
  await a.getByRole("radio", { name: /가상 둘/ }).check();
  await box.getByRole("button", { name: "듣기" }).click();
  await expect(box).toContainText("남은 듣기 0 / 1번");
  await expect(box.getByRole("button", { name: "듣는 중…" })).toBeDisabled();
  await shot(a, "resume_1_듣는중");
  const before = await left(a);
  await a.close(); // 듣는 중에 튕김(창이 닫힘)

  // 선생님: 이어하기 코드
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, "dx-de@test.kr", `/#/${WS}/diag/sessions?p=${p.pid}`, 45_000);
  await page.getByRole("button", { name: `${NAME} 이어하기 코드` }).click();
  const ask = page.getByRole("dialog", { name: "이어하기 코드" });
  await expect(ask.getByRole("button", { name: "새 코드 받기" })).toBeVisible();
  await shot(page, "resume_2_선생님_묻는창");
  await expect(ask).toContainText("답과 남은 시간은 그대로 이어지고, 듣기는 처음부터 다시 들을 수 있습니다");
  await ask.getByRole("button", { name: "새 코드 받기" }).click();
  const code = (await page.getByTestId("diag-code").innerText()).replace(/\s/g, "");

  const b = await open(), box2 = b.locator(".dx-audio");
  await start(b, code, "시험 이어 하기", "resume_3_본인확인");
  await shot(b, "resume_4_이어하기_시험화면");
  await expect(box2).toContainText("남은 듣기 1 / 1번");
  await expect(b.getByRole("radio", { name: /가상 둘/ }), "쓴 답 그대로").toBeChecked();
  expect(await startedAt(), "시작 시각 그대로").toBe(t0);
  expect(await left(b), "남은 시간은 이어서 줄어듦").toBeLessThanOrEqual(before);
  expect(await left(b)).toBeGreaterThan(before - 180);
  await box2.getByRole("button", { name: "듣기" }).click();
  await expect(b.locator("audio.dx-player")).toHaveCount(1); // 다시 들림
  await expect(box2).toContainText("남은 듣기 0 / 1번");
  await shot(b, "resume_5_다시들음");
  // 튕기지 않고 치르는 동안: 다른 문항에 다녀와도 횟수는 그대로 — 다시 못 누름
  await b.getByRole("button", { name: "다음 ▶" }).click();
  await b.getByRole("button", { name: /^1번/ }).click();
  await expect(box2).toContainText("남은 듣기 0 / 1번");
  await expect(box2.getByRole("button", { name: "듣기" })).toBeDisabled();
  // 새로 고침도 다시 들음(옛 사이트: 새로 고침 → 이어보기 → 횟수 비움)
  await b.reload();
  await expect(box2).toContainText("남은 듣기 1 / 1번");
  await expect(b.getByRole("radio", { name: /가상 둘/ })).toBeChecked();
  await b.locator(".dx-bar").getByRole("button", { name: "제출" }).click();
  await b.getByRole("dialog", { name: "제출할까요?" }).getByRole("button", { name: "제출" }).click();
  await expect(b.getByRole("button", { name: "다음 응시자" })).toBeVisible();
  const g = (await apiCall(request, "diagGradeList", { paper_id: p.pid }, S.T.de, WS)).rows;
  expect(g.length, "응시는 하나").toBe(1);
  const one = await apiCall(request, "diagGradeGet", { attempt_id: g[0].id }, S.T.de, WS);
  expect([one.items[0].no, one.items[0].answer, one.items[0].score], "튕기기 전에 쓴 답으로 채점").toEqual(["1", "2", 2]);
  await pc.close();
});
