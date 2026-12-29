// 실전특강 걷기 12-22: 특이사항·요청 › 요청·건의 표의 '마지막 답' 날짜는 한국 날짜다
//   (서버 시각은 UTC 글 — 앞 10자를 자르면 한국 0~9시에 단 답이 전날로 보였다. 수업 계획서 저장 날짜(PR 350)와 같은 까닭, 같은 shared/core/kst).
// 자료는 서버 기능으로 넣는다(가상 이름). 파일마다 DB 를 비우고(resetDb) 스스로 만든다. 1707 사진.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const shots = process.env.SHOTS_DIR;
const LOAD = { timeout: 20_000 };
const TITLE = "가상 요청: 교실 프린터 토너";

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
const shot = async (page: Page, name: string) => { if (shots) { await expect(page.getByRole("progressbar")).toHaveCount(0, LOAD); await page.waitForTimeout(500); await maskWs(page); await page.mouse.move(1, 1); await page.screenshot({ path: `${shots}/${name}.png` }); } };
const kst = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

test("준비: 가상 과정 · 학기 · 요청 하나 · 답 하나", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 답날짜과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 학기" });
  S.term = (await call(request, "classMeta")).terms[0].id;
  await call(request, "requestSave", { course_id: S.course, client_key: crypto.randomUUID(), on_date: "2026-12-21", kind: "물품", title: TITLE, body: "가상: 토너가 떨어졌습니다" });
  const q = (await call(request, "notesList", { course_id: S.course })).requests.find((x: J) => x.title === TITLE);
  await call(request, "requestAnswer", { id: q.id, ver: q.ver, status: "done", reply: "가상 답: 내일 넣겠습니다" });
});

test("마지막 답: 한국 12-22 06:30(= UTC 12-21 21:30)에 단 답은 '2026-12-22' · 방금 단 답은 오늘(한국)", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  // 방금 단 답(고치지 않은 서버 값): 오늘의 한국 날짜
  await page.goto(`/#/weiz/class/${S.term}/requests`);
  const row = page.locator(".content table tbody tr", { hasText: TITLE });
  await expect(row).toContainText("처리 완료", LOAD);
  const cell = async () => { const hd = (await page.locator(".content table thead th").allInnerTexts()).map((t) => t.trim()); return (await row.locator("td").allInnerTexts())[hd.indexOf("마지막 답")].trim(); };
  expect(await cell()).toBe(kst(new Date()));
  // 서버가 돌려주는 답 시각만 한국 이른 아침 값으로(시험 PC 시각과 상관없이 같은 결과)
  await page.route(API, async (route) => {
    const body = route.request().postDataJSON() as J | null;
    if (body?.action !== "notesList") return route.continue();
    const res = await route.fetch();
    const j = await res.json();
    for (const q of j.requests ?? []) if (q.title === TITLE) q.last_reply = "2026-12-21T21:30:00.000Z";
    return route.fulfill({ response: res, json: j });
  });
  await page.reload();
  await expect(row).toContainText("처리 완료", LOAD);
  await expect.poll(cell, LOAD).toBe("2026-12-22");
  await shot(page, "reply_date_01_마지막답_한국날짜_1707");
});

// 한국 날짜 점검(PR 362): 요청 한 건 옆 창의 답글 시각도 한국 시각이다 — 전에는 서버 UTC 글의 앞 16자라 늘 9시간 일렀다(한국 08:30 → '23:30', 날짜는 전날)
test("답글 목록 시각: 한국 12-22 08:30(= UTC 12-21 23:30)에 단 답글은 '2026-12-22 08:30'", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.route(API, async (route) => {
    const body = route.request().postDataJSON() as J | null;
    if (body?.action !== "requestGet") return route.continue();
    const res = await route.fetch();
    const j = await res.json();
    for (const r of j.replies ?? []) r.at = "2026-12-21T23:30:00.000Z";
    return route.fulfill({ response: res, json: j });
  });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/requests`);
  await page.locator(".content table tbody tr", { hasText: TITLE }).getByRole("link", { name: TITLE }).click();
  const sheet = page.getByRole("dialog", { name: "요청·건의" });
  await expect(sheet).toContainText("가상 답: 내일 넣겠습니다", LOAD);
  await expect(sheet).toContainText("2026-12-22 08:30");
  await expect(sheet).not.toContainText("23:30");
  await shot(page, "reply_date_02_답글시각_한국시각_1707");
});
