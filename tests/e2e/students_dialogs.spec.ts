// 학생 화면의 창 — 뼈대 9절(30초 안에 끝나고 보던 자리로 돌아오는 일은 창). 항목 117 학생 화면 창 묶음.
//   ① 학생 등록: 어디서 열든 같은 창 하나([한 명]·[여러 명] 탭). 학생 목록에서도 화면을 옮기지 않고, 등록 뒤 보던 목록 그대로 새 줄이 보임.
//      옛 주소 students/new · students/new/many 는 목록 위에 그 탭의 창을 연다. [여러 명] 탭은 큰 창, 쓴 줄이 있으면 닫기 전에 묻는다.
//   ② 정보 고치기: 입시 정보 창에서도 학생 메뉴로 옮기지 않고 같은 [학생 정보 고치기] 창. 닫으면(저장이든 취소든) 보던 입시 정보 창을 새 값으로 다시 연다.
//   ③ 입시 등록(구분 카드): 늘 펼친 입력 대신 [입시 등록] 단추 + 작은 창.
//   창을 닫으면 연 단추로 커서가 돌아온다. 1440·390 두 폭. 자료는 모두 가상.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const WS = "weiz";
const I: J = {};
const Y = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const AY = Y + 2; // 입시 학년도(가상)
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/students_dialogs`;
// 창이 열리는 움직임이 끝난 뒤 찍음(반쯤 비친 사진이 되지 않게)
const shot = async (page: Page, name: string) => {
  // 열림 효과가 끝난 뒤 찍는다(끝없이 도는 효과 — 불러오는 중 표시 등 — 는 2초까지만 기다리고 이름을 남김)
  mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1);
  const left = await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))).then(() => ""),
    new Promise<string>((ok) => setTimeout(() => ok(document.getAnimations().map((a) => `${(a as CSSAnimation).animationName ?? "transition"}@${(a.effect as KeyframeEffect)?.target?.nodeName}.${(a.effect as KeyframeEffect)?.target?.className}`).join(" ")), 2_000)),
  ]));
  if (left) console.log(`[사진 ${name}] 2초 넘게 도는 효과: ${left}`);
  await page.screenshot({ path: `${OUT}/${name}.png` });
};
const WIDTHS = [[1440, 900], [390, 844]] as const;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = I.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const open = async (page: Page, path: string, email = "owner@test.kr") => { await prepare(page); await page.goto("/"); await loginAs(page, email); await page.goto(path); };
const reg = (page: Page) => page.getByRole("dialog", { name: "학생 등록" });
const ask = (page: Page) => page.getByRole("dialog", { name: "닫을까요?" });
const byName = async (rq: APIRequestContext, name: string) => (await call(rq, "studentList")).rows.find((r: J) => r.name === name);

test("준비: 입시 영역 켜기 · 가상 학생 · 입시 등록(지원·합격 목록)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  I.owner = await token(request, "owner@test.kr", "원장");
  I.center = (await call(request, "me")).centers.find((c: J) => c.workspace_id === WS).id;
  I.가 = (await call(request, "studentSave", { name: "창가", center_id: I.center, school_name: "가상중" })).id;
  I.나 = (await call(request, "studentSave", { name: "창나", center_id: I.center, school_name: "가상중" })).id;
  await call(request, "studentTrackSave", { student_id: I.가, school_year: AY, status: "active", adm_work: "manage" });
});

for (const [w, h] of WIDTHS) {
  test(`① 학생 목록 [+ 학생 등록](${w}): 주소 그대로 창 · 꼭 쓸 칸이 위 · [등록] 뒤 목록 그대로 새 줄 · 닫히면 연 단추로 커서`, async ({ page, request }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page, `/#/${WS}/students?y=none`);
    const add = page.locator(".head").getByRole("button", { name: "+ 학생 등록" });
    await add.click();
    await expect(reg(page)).toBeVisible();
    await expect(page).not.toHaveURL(/\/new/);
    await expect(page.locator(".main table")).toBeVisible(); // 뒤 목록 그대로
    await expect(reg(page).getByRole("tab")).toHaveText(["한 명", "여러 명"]);
    await expect(reg(page).getByRole("tab", { name: "한 명" })).toHaveAttribute("aria-selected", "true");
    // 꼭 쓸 칸(이름·학교·학년·센터)이 위, 나머지(연락처 둘·입학 연도·메모)가 아래 — 다 보임(접지 않음)
    const top = ["1번째 줄 이름", "1번째 줄 학교", "1번째 줄 학년", "1번째 줄 센터"], low = ["학생 연락처", "학부모 연락처", "중1 입학 연도", "메모"];
    for (const l of [...top, ...low]) await expect(reg(page).getByLabel(l, { exact: true })).toBeVisible();
    const yOf = async (l: string) => (await reg(page).getByLabel(l, { exact: true }).boundingBox())!.y;
    expect(Math.max(...await Promise.all(top.map(yOf)))).toBeLessThan(Math.min(...await Promise.all(low.map(yOf))));
    await shot(page, `01_등록창_${w}`);
    const name = `창등록${w}`;
    await reg(page).getByLabel("1번째 줄 이름", { exact: true }).fill(name);
    await reg(page).getByLabel("1번째 줄 학년", { exact: true }).selectOption({ label: "중2" });
    await reg(page).getByLabel("학생 연락처", { exact: true }).fill("01012345678");
    await reg(page).getByLabel("학부모 연락처", { exact: true }).fill("0212345678");
    await reg(page).getByLabel("메모", { exact: true }).fill("가상 메모");
    await reg(page).getByRole("button", { name: "등록", exact: true }).click();
    await expect(reg(page)).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`#/${WS}/students(\\?|$)`));
    await expect(page.locator(".main table tbody tr", { hasText: name })).toBeVisible(); // 보던 목록(연도 없음)에 새 줄
    await expect(add).toBeFocused();
    const s = (await call(request, "studentGet", { id: (await byName(request, name)).id })).student;
    expect([s.student_phone, s.parent_phone, s.memo]).toEqual(["010-1234-5678", "021-234-5678", "가상 메모"]);
  });
}

test("① 옛 주소 students/new → 목록 위 [한 명] 창, 닫으면 목록 주소 · students/new/many → [여러 명] 탭 큰 창 · 쓴 줄이 있으면 닫기 전에 물음", async ({ page }) => {
  await open(page, `/#/${WS}/students/new`);
  await expect(reg(page)).toBeVisible();
  await expect(reg(page).getByRole("tab", { name: "한 명" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".main table")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(reg(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#/${WS}/students(\\?[^/]*)?$`));
  await page.goto(`/#/${WS}/students/new/many`);
  await expect(reg(page)).toBeVisible();
  await expect(reg(page).getByRole("tab", { name: "여러 명" })).toHaveAttribute("aria-selected", "true");
  await expect(reg(page)).toHaveClass(/size-l/);
  await expect(reg(page).getByLabel("등록할 학생").getByRole("row")).toHaveCount(3);
  await expect(page.locator(".main table")).toBeVisible();
  await shot(page, "02_여러명_창_1440");
  await reg(page).getByLabel("2번째 줄 이름", { exact: true }).fill("붙임가");
  await page.keyboard.press("Escape");
  await expect(ask(page)).toBeVisible();
  await ask(page).getByRole("button", { name: "취소" }).click();
  await expect(reg(page).getByLabel("2번째 줄 이름", { exact: true })).toHaveValue("붙임가");
  await reg(page).getByRole("button", { name: "닫기" }).first().click();
  await expect(ask(page)).toBeVisible();
  await ask(page).getByRole("button", { name: "버리고 닫기" }).click();
  await expect(reg(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#/${WS}/students(\\?[^/]*)?$`));
});

test("② 입시 정보 창 → [정보 고치기]: 화면을 옮기지 않고 고치기 창 · 저장·취소 뒤 입시 정보 창을 새 값으로 다시 엶 · 입시 정보에 고친 것이 있으면 먼저 물음", async ({ page }) => {
  await open(page, `/#/${WS}/apply?y=${AY}`);
  const url = page.url();
  const info = page.getByRole("dialog", { name: "입시 정보" }), ed = page.getByRole("dialog", { name: "학생 정보 고치기" });
  await page.getByRole("button", { name: "창가 입시 정보" }).click();
  await expect(info).toBeVisible();
  await info.getByRole("button", { name: "정보 고치기" }).click();
  await expect(ed).toBeVisible();
  await expect(info).toHaveCount(0); // 창 위에 창이 아님
  expect(page.url()).toBe(url);
  await ed.getByRole("textbox", { name: "학교" }).fill("가상새중");
  await ed.getByRole("button", { name: "저장", exact: true }).click();
  await expect(ed).toHaveCount(0);
  await expect(info).toBeVisible();
  await expect(info).toContainText("가상새중");
  // 취소로 닫아도 입시 정보로 돌아옴
  await info.getByRole("button", { name: "정보 고치기" }).click();
  await ed.getByRole("button", { name: "취소" }).click();
  await expect(ed).toHaveCount(0);
  await expect(info).toBeVisible();
  // 입시 정보에 고친 것이 있으면 넘어가기 전에 묻는다([취소]면 그대로)
  await info.getByLabel("수학 담당 강사").fill("가상강사");
  await info.getByRole("button", { name: "정보 고치기" }).click();
  await expect(ask(page)).toBeVisible();
  await ask(page).getByRole("button", { name: "취소" }).click();
  await expect(info.getByLabel("수학 담당 강사")).toHaveValue("가상강사");
  await expect(ed).toHaveCount(0);
  expect(page.url()).toBe(url);
});

for (const [w, h] of WIDTHS) {
  test(`③ 구분 카드(${w}): 늘 펼친 입력 대신 [입시 등록] → 작은 창 → 등록 뒤 카드에 그 학년도 · 닫히면 단추로 커서`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page, `/#/${WS}/students/${I.나}`);
    const card = page.getByLabel("학생 구분");
    await expect(card).toBeVisible();
    await expect(card.getByLabel("영재학교·과학고 입시 학년도")).toHaveCount(0);
    const btn = card.getByRole("button", { name: "입시 등록" });
    await btn.click();
    const d = page.getByRole("dialog", { name: "입시 등록" });
    await expect(d).toBeVisible();
    await expect(d).toHaveClass(/size-s/);
    await expect(d.getByLabel("입시 구분")).toBeVisible();
    await shot(page, `03_입시등록창_${w}`);
    await page.keyboard.press("Escape");
    await expect(d).toHaveCount(0);
    await expect(btn).toBeFocused();
    if (w !== 390) return;
    await btn.click();
    await d.getByLabel("영재학교·과학고 입시 학년도").fill(String(AY));
    await d.getByLabel("입시 구분").selectOption("record");
    await d.getByRole("button", { name: "입시 등록", exact: true }).click();
    await expect(d).toHaveCount(0);
    await expect(card).toContainText(`입시 ${AY}학년도`);
  });
}

test("끝: 시험 DB 입시 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
});
