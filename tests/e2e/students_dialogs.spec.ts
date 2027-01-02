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
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const WS = "weiz";
const I: J = {};
const Y = calYear;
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
const byName = async (rq: APIRequestContext, name: string, ws = WS) => (await call(rq, "studentList", { ws })).rows.find((r: J) => r.name === name);

test("준비: 입시 영역 켜기 · 가상 학생 · 입시 등록(지원·합격 목록)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  I.owner = await token(request, "owner@test.kr", "원장");
  I.center = (await call(request, "me")).centers.find((c: J) => c.workspace_id === WS).id;
  I.가 = (await call(request, "studentSave", { name: "창가", center_id: I.center, school_name: "가상중" })).id;
  I.나 = (await call(request, "studentSave", { name: "창나", center_id: I.center, school_name: "가상중" })).id;
  await call(request, "studentTrackSave", { student_id: I.가, school_year: AY, status: "active", adm_work: "manage" });
});

for (const ws of [WS, "yonsei"]) { // 학생 등록 창은 두 작업공간이 함께 쓴다
  for (const [w, h] of WIDTHS) {
    test(`① 작업공간 ${ws === WS ? "A" : "B"} 학생 목록 [+ 학생 등록](${w}): 주소 그대로 창 · 꼭 쓸 칸이 위 · [등록] 뒤 목록 그대로 새 줄 · 닫히면 연 단추로 커서`, async ({ page, request }) => {
      await page.setViewportSize({ width: w, height: h });
      await open(page, `/#/${ws}/students?y=none`);
      const add = page.locator(".head").getByRole("button", { name: "+ 학생 등록" });
      await add.click();
      await expect(reg(page)).toBeVisible();
      await expect(page).not.toHaveURL(/\/new/);
      await expect(page.locator(".main table")).toBeVisible(); // 뒤 목록 그대로
      await expect(reg(page).getByRole("tab")).toHaveText(["한 명", "여러 명"]);
      await expect(reg(page).getByRole("tab", { name: "한 명" })).toHaveAttribute("aria-selected", "true");
      // 꼭 쓸 칸(이름·학교·학년·센터)이 위, 나머지(연락처 둘·입학 연도·메모)가 아래 — 다 보임(접지 않음)
      const top = ["1번째 줄 이름", "1번째 줄 학교", "1번째 줄 학년", "센터"], low = ["학생 연락처", "학부모 연락처", "중1 입학 연도", "메모"];
      for (const l of [...top, ...low]) await expect(reg(page).getByLabel(l, { exact: true })).toBeVisible();
      const yOf = async (l: string) => (await reg(page).getByLabel(l, { exact: true }).boundingBox())!.y;
      expect(Math.max(...await Promise.all(top.map(yOf)))).toBeLessThan(Math.min(...await Promise.all(low.map(yOf))));
      await shot(page, `01_등록창_${ws}_${w}`);
      const name = `창등록${w}`;
      await reg(page).getByLabel("1번째 줄 이름", { exact: true }).fill(name);
      await reg(page).getByLabel("1번째 줄 학년", { exact: true }).selectOption({ label: "중2" });
      await reg(page).getByLabel("학생 연락처", { exact: true }).fill("01012345678");
      await reg(page).getByLabel("학부모 연락처", { exact: true }).fill("0212345678");
      await reg(page).getByLabel("메모", { exact: true }).fill("가상 메모");
      await reg(page).getByRole("button", { name: "등록", exact: true }).click();
      await expect(reg(page)).toHaveCount(0);
      await expect(page).toHaveURL(new RegExp(`#/${ws}/students(\\?|$)`));
      await expect(page.locator(".main table tbody tr", { hasText: name })).toBeVisible(); // 보던 목록(연도 없음)에 새 줄
      await expect(add).toBeFocused();
      const s = (await call(request, "studentGet", { ws, id: (await byName(request, name, ws)).id })).student;
      expect([s.student_phone, s.parent_phone, s.memo]).toEqual(["010-1234-5678", "021-234-5678", "가상 메모"]);
    });
  }
}

for (const ws of [WS, "yonsei"]) { // 학생 등록 창은 두 작업공간이 함께 쓴다
  test(`① 작업공간 ${ws === WS ? "A" : "B"} 옛 주소 students/new → 목록 위 [한 명] 창, 닫으면 목록 주소 · students/new/many → [여러 명] 탭 큰 창 · 쓴 줄이 있으면 닫기 전에 물음`, async ({ page }) => {
    await open(page, `/#/${ws}/students/new`);
    await expect(reg(page)).toBeVisible();
    await expect(reg(page).getByRole("tab", { name: "한 명" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".main table")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(reg(page)).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`#/${ws}/students(\\?[^/]*)?$`));
    await page.goto(`/#/${ws}/students/new/many`);
    await expect(reg(page)).toBeVisible();
    await expect(reg(page).getByRole("tab", { name: "여러 명" })).toHaveAttribute("aria-selected", "true");
    await expect(reg(page)).toHaveClass(/size-l/);
    await expect(reg(page).getByLabel("등록할 학생").getByRole("row")).toHaveCount(3);
    await expect(page.locator(".main table")).toBeVisible();
    await shot(page, `02_여러명_창_${ws}_1440`);
    await reg(page).getByLabel("2번째 줄 이름", { exact: true }).fill("붙임가");
    await page.keyboard.press("Escape");
    await expect(ask(page)).toBeVisible();
    await ask(page).getByRole("button", { name: "취소" }).click();
    await expect(reg(page).getByLabel("2번째 줄 이름", { exact: true })).toHaveValue("붙임가");
    await reg(page).getByRole("button", { name: "닫기" }).first().click();
    await expect(ask(page)).toBeVisible();
    await ask(page).getByRole("button", { name: "버리고 닫기" }).click();
    await expect(reg(page)).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`#/${ws}/students(\\?[^/]*)?$`));
  });
}

test("② 입시 정보 창 → [정보 고치기]: 화면을 옮기지 않고 고치기 창 · 저장·취소 뒤 입시 정보 창을 새 값으로 다시 엶 · 입시 정보에 고친 것이 있으면 먼저 물음", async ({ page }) => {
  await open(page, `/#/${WS}/apply?y=${AY}`);
  const url = page.url();
  const info = page.getByRole("dialog", { name: "지원학교 · 담당" }), ed = page.getByRole("dialog", { name: "학생 정보 고치기" });
  await page.getByRole("button", { name: "창가 지원학교 · 담당 고치기" }).click();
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
  await info.getByLabel("수학 선생님").fill("가상강사");
  await info.getByRole("button", { name: "정보 고치기" }).click();
  await expect(ask(page)).toBeVisible();
  await ask(page).getByRole("button", { name: "취소" }).click();
  await expect(info.getByLabel("수학 선생님")).toHaveValue("가상강사");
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
    await d.getByLabel("영재학교·과학고 입시 학년도").selectOption(String(AY));
    await d.getByLabel("입시 구분").selectOption("record");
    await d.getByRole("button", { name: "입시 등록", exact: true }).click();
    await expect(d).toHaveCount(0);
    await expect(card).toContainText(`입시 ${AY}학년도`);
  });
}

// ── #199 독립 검수 지적 재현(고치기 전 실패 확인) ──
/** 서버 동작 하나를 문 앞에서 붙잡는다(open() 으로 풀기). 그 밖의 요청은 그대로 */
async function holdAction(page: Page, action: string): Promise<{ open: () => void }> {
  let release!: () => void;
  const gate = new Promise<void>((ok) => { release = ok; });
  await page.route(API, async (r) => {
    if (new RegExp(`"action":"${action}"`).test(r.request().postData() ?? "")) await gate;
    await r.continue().catch(() => undefined);
  });
  return { open: () => release() };
}
const info = (page: Page) => page.getByRole("dialog", { name: "지원학교 · 담당" });
const edit = (page: Page) => page.getByRole("dialog", { name: "학생 정보 고치기" });
/** 창과 창 본문이 옆으로 넘치지 않음(문서 폭이 아니라 창 요소로 잰다) */
/** 열림 움직임(크기·투명도)이 끝날 때까지(2초까지) — 끝나기 전에 재면 창 크기가 조금 작게 나옴 */
const calm = (page: Page) => page.evaluate(() => Promise.race([Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))), new Promise((ok) => setTimeout(ok, 2_000))]));
const fills = (loc: ReturnType<Page["getByRole"]>) => loc.evaluate((d) => d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll(".db")].every((b) => b.scrollWidth <= b.clientWidth + 1));

for (const ws of [WS, "yonsei"]) { // 학생 등록 창은 두 작업공간이 함께 쓴다
  test(`#199-1 작업공간 ${ws === WS ? "A" : "B"} 등록 창: 탭마다 쓴 줄이 따로 남음 · 안 보이는 탭에 쓴 것도 닫기 전에 물음 · [한 명] Enter = 등록 · 알림의 [학생 화면 열기]`, async ({ page, request }) => {
    await open(page, `/#/${ws}/students?y=none`);
    await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
    await reg(page).getByLabel("1번째 줄 이름", { exact: true }).fill("탭남김");
    await reg(page).getByLabel("메모", { exact: true }).fill("가상");
    await reg(page).getByRole("tab", { name: "여러 명" }).click();
    await expect(reg(page).getByLabel("1번째 줄 이름", { exact: true })).toHaveValue("");
    await reg(page).getByLabel("2번째 줄 이름", { exact: true }).fill("여럿남김");
    await reg(page).getByRole("tab", { name: "한 명" }).click();
    await expect(reg(page).getByLabel("1번째 줄 이름", { exact: true })).toHaveValue("탭남김");
    await expect(reg(page).getByLabel("메모", { exact: true })).toHaveValue("가상");
    await reg(page).getByRole("tab", { name: "여러 명" }).click();
    await expect(reg(page).getByLabel("2번째 줄 이름", { exact: true })).toHaveValue("여럿남김");
    // 보이는 [여러 명] 탭을 비워도 [한 명] 탭에 쓴 것이 남아 있으면 닫기 전에 묻는다
    await reg(page).getByLabel("2번째 줄 이름", { exact: true }).fill("");
    await page.keyboard.press("Escape");
    await expect(ask(page)).toBeVisible();
    await ask(page).getByRole("button", { name: "취소" }).click();
    // [여러 명] 탭에서 Enter 는 등록하지 않음
    await reg(page).getByLabel("1번째 줄 이름", { exact: true }).fill("엔터아님");
    await reg(page).getByLabel("1번째 줄 이름", { exact: true }).press("Enter");
    await expect(reg(page).getByLabel("1번째 줄 이름", { exact: true })).toHaveValue("엔터아님");
    await reg(page).getByLabel("1번째 줄 이름", { exact: true }).fill("");
    // [한 명] Enter = [등록](그 탭의 줄만)
    await reg(page).getByRole("tab", { name: "한 명" }).click();
    await reg(page).getByLabel("1번째 줄 이름", { exact: true }).press("Enter");
    await expect(reg(page)).toHaveCount(0);
    const t = page.locator(".toast", { hasText: "1명을 등록했습니다" });
    await expect(t).toBeVisible();
    expect(await byName(request, "탭남김", ws)).toBeTruthy();
    expect(await byName(request, "엔터아님", ws)).toBeFalsy();
    await expect(page).toHaveURL(new RegExp(`#/${ws}/students(\\?|$)`)); // 목록에 남음(보던 자리)
    const id = (await byName(request, "탭남김", ws)).id;
    await t.getByRole("button", { name: "학생 화면 열기" }).click();
    await expect(page).toHaveURL(new RegExp(`/students/${id}`));
  });
}

for (const ws of [WS, "yonsei"]) { // 학생 등록 창은 두 작업공간이 함께 쓴다
  test(`#199-6·7 작업공간 ${ws === WS ? "A" : "B"} 등록 창: 저장 중 닫으면 '등록하는 중' 물음 · 닫은 뒤 온 응답은 다시 연 창을 건드리지 않음 · 줄이 늘어도 [등록]은 아래 줄 · 1440 창 안 가로 넘침 없음`, async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, `/#/${ws}/students?y=none`);
    const add = page.locator(".head").getByRole("button", { name: "+ 학생 등록" });
    await add.click();
    expect(await fills(reg(page)), "1440 한 명 탭: 창 안 가로 넘침").toBe(true);
    await reg(page).getByRole("tab", { name: "여러 명" }).click();
    expect(await fills(reg(page)), "1440 여러 명 탭: 창 안 가로 넘침").toBe(true);
    for (let i = 0; i < 3; i++) await reg(page).getByRole("button", { name: "+ 5줄" }).click();
    const save = reg(page).locator(".df .btn.pri"); // 주 단추(누르면 글이 '등록 중…'으로 바뀜)
    await expect(save).toHaveText("등록");
    await expect(save).toBeInViewport();
    await reg(page).getByLabel("1번째 줄 이름", { exact: true }).fill("늦은등록");
    if (ws === WS) await reg(page).getByLabel("모두 이 센터로").selectOption({ index: 2 }); // 기본 센터는 비어 있어 골라야 넣음(0 고르세요 · 1 센터 없음 · 2 첫 센터). 작업공간 B 는 센터가 하나라 고르기가 없음
    const h = await holdAction(page, "studentBulkSave");
    await save.click();
    await expect(save).toHaveText("등록 중…");
    await page.keyboard.press("Escape");
    await expect(ask(page)).toContainText("등록하는 중입니다");
    await ask(page).locator(".df").getByRole("button", { name: "닫기", exact: true }).click();
    await expect(reg(page)).toHaveCount(0);
    await add.click();
    await reg(page).getByLabel("1번째 줄 이름", { exact: true }).fill("새창줄");
    h.open();
    await expect(page.locator(".toast", { hasText: "1명을 등록했습니다" })).toBeVisible();
    await expect(reg(page)).toBeVisible();
    await expect(reg(page).getByLabel("1번째 줄 이름", { exact: true })).toHaveValue("새창줄");
    await expect(reg(page).locator(".db [role=status]")).toHaveCount(0); // 늦은 응답의 글이 새 창에 적히지 않음
    await page.unroute(API);
    expect(await byName(request, "늦은등록", ws)).toBeTruthy();
  });
}

test("#199-2 고치기 창을 연 채 뒤로 가기: 옮겨 간 화면 위에 입시 정보 창이 다시 뜨지 않음", async ({ page }) => {
  await open(page, `/#/${WS}/students?y=none`);
  await page.goto(`/#/${WS}/apply?y=${AY}`);
  await page.getByRole("button", { name: "창가 지원학교 · 담당 고치기" }).click();
  await info(page).getByRole("button", { name: "정보 고치기" }).click();
  await expect(edit(page)).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/students`));
  await expect(edit(page)).toHaveCount(0);
  await page.waitForTimeout(1500); // 목록을 새로 받는 동안
  await expect(info(page)).toHaveCount(0);
});

test("#199-3·4 [정보 고치기]: 받는 동안 단추를 막고 기다림 · 두 번 눌러도 창 하나 · 받는 사이 입시 정보를 닫거나 화면을 옮기면 열지 않음 · 못 받으면 입시 정보 창이 그대로 + 그 안에 실패 글", async ({ page }) => {
  await open(page, `/#/${WS}/apply?y=${AY}`);
  const btn = () => info(page).getByRole("button", { name: /정보 고치기|여는 중/ });
  // (c) 두 번 눌러도 창 하나
  let h = await holdAction(page, "studentGet");
  await page.getByRole("button", { name: "창가 지원학교 · 담당 고치기" }).click();
  await btn().evaluate((b: HTMLElement) => { b.click(); b.click(); });
  await expect(btn()).toBeDisabled();
  await expect(btn()).toHaveText("여는 중…");
  h.open();
  await expect(edit(page)).toHaveCount(1);
  await expect(info(page)).toHaveCount(0);
  await page.unroute(API);
  await edit(page).getByRole("button", { name: "취소" }).click();
  await expect(info(page)).toBeVisible();
  // (a) 받는 사이 입시 정보 창을 닫음 → 늦게 온 고치기 창이 뜨지 않음
  h = await holdAction(page, "studentGet");
  await btn().click();
  await page.keyboard.press("Escape");
  await expect(info(page)).toHaveCount(0);
  h.open();
  await page.waitForTimeout(800);
  await expect(edit(page)).toHaveCount(0);
  await page.unroute(API);
  // (b) 받는 사이 화면을 옮김 → 새 화면 위에 고치기 창이 뜨지 않음
  h = await holdAction(page, "studentGet");
  await page.getByRole("button", { name: "창가 지원학교 · 담당 고치기" }).click();
  await btn().click();
  await page.goto(`/#/${WS}/students?y=all`);
  h.open();
  await page.waitForTimeout(800);
  await expect(edit(page)).toHaveCount(0);
  await page.unroute(API);
  // 4: 못 받으면 입시 정보 창이 그대로, 그 안에 실패 글
  await page.goto(`/#/${WS}/apply?y=${AY}`);
  await page.route(API, async (r) => {
    if (/"action":"studentGet"/.test(r.request().postData() ?? "")) await r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 서버 오류" }) });
    else await r.continue();
  });
  await page.getByRole("button", { name: "창가 지원학교 · 담당 고치기" }).click();
  await btn().click();
  await expect(info(page)).toContainText("학생 정보를 받지 못했습니다");
  await expect(edit(page)).toHaveCount(0);
  await expect(btn()).toBeEnabled();
  await page.unroute(API);
});

test("입시 정보 창: 확인 창([입시 끝내기])에 답하기 전에 화면을 옮기면 '저장하는 중'으로 묻지 않음(아직 보낸 것 없음 — 항목 117 독립 검수 3)", async ({ page }) => {
  await open(page, `/#/${WS}/apply?y=${AY}`);
  await page.getByRole("button", { name: "창가 지원학교 · 담당 고치기" }).click();
  await info(page).getByRole("button", { name: "입시 끝내기" }).click();
  const done = page.getByRole("dialog", { name: "입시 끝내기" });
  await expect(done).toBeVisible();
  await page.evaluate((ws) => { location.hash = `#/${ws}/home`; }, WS);
  await expect(info(page), "보낸 것이 없으니 묻지 않고 닫힘").toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "화면을 옮길까요?" })).toHaveCount(0);
  await expect(page.getByText("저장하는 중입니다")).toHaveCount(0);
  if (await done.count()) await done.getByRole("button", { name: "취소" }).click(); // 확인 창이 남았으면 [취소](아무것도 보내지 않음)
});

test("#199-9 입시 정보 창: [정보 고치기] 옆에 「학생 화면에서 보기」 링크", async ({ page }) => {
  await open(page, `/#/${WS}/apply?y=${AY}`);
  await page.getByRole("button", { name: "창가 지원학교 · 담당 고치기" }).click();
  await expect(info(page).getByRole("button", { name: "정보 고치기" })).toBeVisible();
  await expect(info(page).getByRole("link", { name: "학생 화면에서 보기" })).toHaveAttribute("href", new RegExp(`#/${WS}/students/${I.가}$`));
});

test("밖에서 연 고치기 창: 동시 수정(409) 고르기 상자 · 저장 중 닫으면 '저장하는 중' 물음 · 390 폭 화면 가득·창 안 넘침 없음", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, `/#/${WS}/apply?y=${AY}`);
  await page.getByRole("button", { name: "창가 지원학교 · 담당 고치기" }).click();
  await expect(info(page)).toBeVisible();
  await calm(page);
  const ib = (await info(page).boundingBox())!;
  expect([Math.round(ib.width), Math.round(ib.height)], "390: 입시 정보 창 화면 가득").toEqual([390, 844]);
  await info(page).getByRole("button", { name: "정보 고치기" }).click();
  await expect(edit(page)).toBeVisible();
  await calm(page);
  const b = (await edit(page).boundingBox())!;
  expect([Math.round(b.width), Math.round(b.height)], "390: 고치기 창 화면 가득").toEqual([390, 844]);
  expect(await fills(edit(page)), "390: 고치기 창 안 가로 넘침").toBe(true);
  // 그사이 다른 분이 저장(번호가 오름) → 내 저장은 409 → 창 안 고르기 상자
  const s = (await call(request, "studentGet", { id: I.가 })).student;
  await call(request, "studentSave", { ...s, memo: "다른 분 메모", id: I.가, ver: s.ver });
  await edit(page).getByRole("textbox", { name: "학교" }).fill("가상충돌중");
  await edit(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect(edit(page).getByTestId("stu-conflict")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(ask(page)).toBeVisible();
  await ask(page).getByRole("button", { name: "버리고 닫기" }).click();
  await expect(edit(page)).toHaveCount(0);
  await expect(info(page)).toBeVisible();
  // 저장 중 닫기: '저장하는 중' 물음 → 닫아도 저장은 끝까지
  await info(page).getByRole("button", { name: "정보 고치기" }).click();
  await edit(page).getByRole("textbox", { name: "학교" }).fill("가상늦은중");
  const h = await holdAction(page, "studentSave");
  await edit(page).getByRole("button", { name: "저장", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(ask(page)).toContainText("저장하는 중입니다");
  await ask(page).locator(".df").getByRole("button", { name: "닫기", exact: true }).click();
  await expect(edit(page)).toHaveCount(0);
  h.open();
  await expect(page.locator(".toast", { hasText: "창가 학생 정보를 저장했습니다" })).toBeVisible();
  await page.unroute(API);
  expect((await call(request, "studentGet", { id: I.가 })).student.school_name).toBe("가상늦은중");
});

test("예전 입시 학생 화면(학생 권한의 센터 밖 학생): [정보 고치기] 단추·학생 화면 링크 없이 까닭 한 줄 · 입시 정보 창도 같게", async ({ page, request }) => {
  const cs = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === WS);
  I.다 = (await call(request, "studentSave", { name: "창다", center_id: cs[1].id, school_name: "가상중" })).id;
  await call(request, "studentTrackSave", { student_id: I.다, school_year: AY, status: "active", adm_work: "manage" });
  await token(request, "dlg-c1@test.kr", "센터1입력");
  await call(request, "userSave", { email: "dlg-c1@test.kr", status: "approved", memberships: [
    { workspace_id: WS, area: "students", role: "editor", center_ids: [cs[0].id] }, { workspace_id: WS, area: "admission", role: "editor", center_ids: null }] });
  await open(page, `/#/${WS}/record?y=${AY}`, "dlg-c1@test.kr");
  await page.locator(".main table tbody tr", { hasText: "창다" }).locator("td").first().click();
  await expect(page.getByLabel("학생 정보")).toBeVisible();
  await expect(page.getByLabel("학생 정보").getByRole("button", { name: "정보 고치기" })).toHaveCount(0);
  // 학생 화면도 열 수 없는 학생: 링크 대신 그 까닭 한 줄(총괄 지시 — 옆 창 가지)
  await expect(page.getByLabel("학생 정보").getByRole("link", { name: "학생 화면에서 보기" })).toHaveCount(0);
  await expect(page.getByLabel("학생 정보")).toContainText("담당 센터 밖 학생이라 학생 화면은 열 수 없습니다");
  // 입시 정보 창도 같은 규칙: [정보 고치기]·학생 화면 링크 없이 까닭 한 줄
  await page.goto(`/#/${WS}/apply?y=${AY}`);
  await page.getByRole("button", { name: "창다 지원학교 · 담당 고치기" }).click();
  await expect(info(page).getByTestId("adm-away")).toHaveText("담당 센터 밖 학생이라 학생 화면은 열 수 없습니다");
  await expect(info(page).getByRole("button", { name: "정보 고치기" })).toHaveCount(0);
  await expect(info(page).getByRole("link")).toHaveCount(0);
});

test("작업공간 B 입시 정보 창 → [정보 고치기] → 저장 뒤 입시 정보 창을 새 값으로 다시 엶", async ({ page, request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'yonsei' and area = 'admission'`);
  const yc = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "yonsei").id;
  const callB = async (action: string, body: J) => {
    const j = await (await request.post(API, { headers: { origin: WEB }, data: { action, token: I.owner, ws: "yonsei", ...body } })).json();
    if (j.ok === false) throw new Error(`${action}: ${j.error}`);
    return j;
  };
  const id = (await callB("studentSave", { name: "창외가", center_id: yc, school_name: "가상중" })).id;
  await callB("studentTrackSave", { student_id: id, school_year: AY });
  await open(page, `/#/yonsei/apply?y=all`);
  await page.getByRole("button", { name: "창외가 지원학교 · 담당 고치기" }).click();
  await expect(info(page)).toBeVisible();
  await info(page).getByRole("button", { name: "정보 고치기" }).click();
  await expect(edit(page)).toBeVisible();
  await expect(info(page)).toHaveCount(0);
  await edit(page).getByRole("textbox", { name: "학교" }).fill("가상외새중");
  await edit(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect(edit(page)).toHaveCount(0);
  await expect(info(page)).toContainText("가상외새중");
  sql(`update core.workspace_areas set ready = false where workspace_id = 'yonsei' and area = 'admission'`);
});

test("끝: 시험 DB 입시 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
});
