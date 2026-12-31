// 실전특강 걷기 12-22: (1) 수업 계획서 카드의 '저장 날짜'는 한국 날짜다(서버 시각은 UTC 글 — 앞 10자를 자르면 한국 0~9시 저장이 전날로 보였다).
//   (2) 설정 › 과정·반의 학부모 안내장 글 · 시간표 › 요일별 시간표의 운영 원칙을 저장하면 그 화면 머리에 '저장됨'이 뜬다(전에는 진도·계획 몫으로 남아 '쓰면 바로 저장'에 머묾).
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
async function owner(page: Page, path: string) {
  await page.setViewportSize({ width: 1707, height: 960 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${S.term}/${path}`);
}

test("준비: 가상 과정 · 학기 · 과목 · 반 · 요일별 시간표", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 날짜과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 학기" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상날짜반" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.alg = m.subjects[0].id; S.cls = m.classes[0].id;
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: [{ class_id: S.cls, subject_id: S.alg }] });
});

test("수업 계획서: 한국 시각 12-22 06:30(= UTC 12-21 21:30)에 저장한 글은 '저장 2026-12-22'", async ({ page }) => {
  await call(page.request, "syllabusSave", { term_id: S.term, subject_id: S.alg, field: "goal", value: "가상 목표", from: "" });
  // 서버가 돌려주는 저장 시각만 한국 이른 아침 값으로 바꾼다(시험 PC 의 시각과 상관없이 같은 결과)
  await page.route(API, async (route) => {
    const body = route.request().postDataJSON() as J | null;
    if (body?.action !== "syllabusList") return route.continue();
    const res = await route.fetch();
    const j = await res.json();
    for (const s of j.subjects ?? []) if (s.id === S.alg) s.updated_at = "2026-12-21T21:30:00.000Z";
    return route.fulfill({ response: res, json: j });
  });
  await owner(page, "syllabus");
  const card = page.locator('section[aria-label="대수 수업 계획서"]');
  await expect(card.getByLabel("목표", { exact: true })).toHaveValue("가상 목표", LOAD);
  await expect(card).toContainText("저장 2026-12-22 · ");
  await expect(card).not.toContainText("저장 2026-12-21");
  await shot(page, "saved_date_01_계획서_한국날짜_1707");
});

test("설정 › 학부모 안내장 글 · 시간표 › 운영 원칙: 저장하면 그 화면 머리에 '저장됨'", async ({ page }) => {
  await owner(page, "setup");
  const box = page.getByLabel("운영 개요", { exact: true });
  await expect(box).toBeVisible(LOAD);
  await expect(page.locator(".hsave .savest")).toHaveText("쓰는 대로 저장됩니다");
  await box.fill("가상 운영 개요: 토요일 한 교시");
  await box.press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await expect.poll(async () => (await call(page.request, "syllabusList", { term_id: S.term })).texts.overview.body, LOAD).toBe("가상 운영 개요: 토요일 한 교시");
  await shot(page, "saved_date_02_설정_안내장글_저장됨_1707");

  await page.goto(`/#/weiz/class/${S.term}/summary`);
  const rule = page.getByTestId("text-tt_rules").getByLabel("운영 원칙", { exact: true });
  await expect(rule).toBeVisible(LOAD);
  await rule.fill("가상 운영 원칙: 결원 시 보충");
  await rule.press("Tab");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await expect.poll(async () => (await call(page.request, "syllabusList", { term_id: S.term })).texts.tt_rules.body, LOAD).toBe("가상 운영 원칙: 결원 시 보충");
  await shot(page, "saved_date_03_시간표_운영원칙_저장됨_1707");
});
