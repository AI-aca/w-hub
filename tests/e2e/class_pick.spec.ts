// 실전특강 과정·학기 고르기 = 왼쪽 목록 위 칸(화면 뼈대 2절 · 7절 차례 6, areas/class/cond.ts classTop).
//   ① 위 칸에만 있고(조건 줄에 같은 고르기 없음) 고른 과정·학기가 메뉴 안 어느 화면으로 옮겨도 이어지며 주소에 남는다(주소로 바로 열림)
//   ② 왼쪽이 접히는 폭(1099 아래·접기)에서는 같은 칸이 조건 줄 맨 앞에 — 어느 때나 한 곳에만
//   ③ 과정이 없음 · 학기 없는 과정 · 주소의 학기를 찾을 수 없음 · 받기 전 '…' · 못 받음(까닭 + [다시 시도])
//   ④ 과정·학기를 빨리 바꿀 때 늦게 온 앞 과정·학기 응답이 화면에 섞이지 않음
// 자료는 서버 기능으로 넣는 가상 자료(과정·학기·반·학생 이름 모두 가상). SHOTS_DIR 이면 1440·1100·768·390 사진.
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
test.afterAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const OUT = process.env.SHOTS_DIR;
const side = (page: Page) => page.getByLabel("실전특강 화면");
const top = (page: Page) => page.locator("aside.side .s1.mtop");
const cond = (page: Page) => page.locator(".head .cond");
const course = (page: Page) => page.getByLabel("과정", { exact: true });
const term = (page: Page) => page.getByRole("group", { name: "학기", exact: true });
/** 학기 단추(이름 앞 [ ] 부분) — 켜진 것은 aria-pressed */
const termBtn = (page: Page, short: string) => term(page).getByRole("button", { name: short, exact: true });
const termOn = (page: Page, short: string) => expect(termBtn(page, short)).toHaveAttribute("aria-pressed", "true");

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function owner(page: Page, path: string, w = 1440): Promise<void> {
  await page.setViewportSize({ width: w, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(`/#/weiz/class/${path}`);
}
const hash = (page: Page) => new URL(page.url()).hash;
/** 그 동작 요청을 ms 만큼 늦춘다(조건 when 에 맞는 것만) */
const slow = (page: Page, action: string, when: (b: J) => boolean, ms: number) => page.route(API, async (r: Route) => {
  const b = r.request().postDataJSON() as J | null;
  if (b?.action === action && when(b)) await new Promise((res) => setTimeout(res, ms));
  await r.fallback();
});

test("과정이 없을 때: 왼쪽 위 칸에 글 한 줄 + 관리하는 분에게 '실전특강 설정' 길", async ({ page, request }) => {
  S.owner = await token(request, "owner@test.kr");
  await owner(page, "0/overview");
  await expect(top(page)).toContainText("아직 과정이 없습니다.");
  await expect(top(page).getByRole("link", { name: "실전특강 설정" })).toBeVisible();
  await expect(course(page)).toHaveCount(0);
});

test("준비: 가상 과정 셋(학기 둘 · 학기 하나 · 학기 없음), 반, 학생", async ({ request }) => {
  for (const n of ["가상 과정 갑", "가상 과정 을", "가상 과정 병"]) await call(request, "classSetup", { kind: "course", name: n });
  const m0 = await call(request, "classMeta");
  const cid = (n: string) => m0.courses.find((c: J) => c.name === n).id;
  [S.cA, S.cB, S.cC] = [cid("가상 과정 갑"), cid("가상 과정 을"), cid("가상 과정 병")];
  // 오늘이 들어 있는 학기가 기본이 되지 않게 지난 날짜로(기본 = 이미 시작한 학기 가운데 가장 늦은 것)
  await call(request, "classSetup", { kind: "term", course_id: S.cA, name: "[1차] 가상 갑", starts_on: "2025-03-01", ends_on: "2025-06-30" });
  await call(request, "classSetup", { kind: "term", course_id: S.cA, name: "[2차] 가상 갑", starts_on: "2025-08-01", ends_on: "2025-12-31" });
  await call(request, "classSetup", { kind: "term", course_id: S.cB, name: "[1차] 가상 을", starts_on: "2025-03-01", ends_on: "2025-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.cA, name: "갑반" });
  await call(request, "classSetup", { kind: "class", course_id: S.cB, name: "을반" });
  const m = await call(request, "classMeta");
  const tid = (n: string) => m.terms.find((t: J) => t.name === n).id;
  [S.tA1, S.tA2, S.tB1] = [tid("[1차] 가상 갑"), tid("[2차] 가상 갑"), tid("[1차] 가상 을")];
  for (const [n, c] of [["가상학생갑", S.cA], ["가상학생을", S.cB]] as [string, number][]) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: c, student_ids: [s.id] });
  }
});

test("1440: 과정·학기는 왼쪽 위 칸에만 · 학기를 고르면 다른 화면으로 옮겨도 이어지고 주소에 남음 · 주소로 바로 열림 · 학기 없는 과정은 고를 수 없음", async ({ page }) => {
  await owner(page, `${S.tA1}/overview`);
  await expect(page.getByRole("heading", { name: "수업 현황" })).toBeVisible();
  await expect(top(page).getByLabel("과정", { exact: true })).toHaveValue(String(S.cA));
  await expect(top(page).getByRole("group", { name: "학기", exact: true }).getByRole("button", { name: "[1차]" })).toHaveAttribute("aria-pressed", "true");
  await expect(course(page), "과정 고르기는 한 곳").toHaveCount(1);
  await expect(cond(page).locator("select[aria-label='과정'], select[aria-label='학기']"), "조건 줄에는 없음").toHaveCount(0);
  await expect(top(page).locator(`option[value="${S.cC}"]`)).toHaveText("가상 과정 병 (학기 없음)");
  await expect(top(page).locator(`option[value="${S.cC}"]`)).toBeDisabled();
  // 학기 바꾸기 → 화면 그대로, 주소의 학기만
  await termBtn(page, "[2차]").click();
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/${S.tA2}/overview`);
  // 다른 화면으로: 시간표 · 성적 입력 · 학생·반편성 · 실전특강 설정 — 학기·과정이 이어짐
  for (const [link, key] of [["시간표", "summary"], ["성적 입력", "input"], ["학생·반편성", "roster"]]) {
    await side(page).getByRole("link", { name: link, exact: true }).click();
    await expect.poll(() => hash(page)).toContain(`#/weiz/class/${S.tA2}/${key}`);
    await termOn(page, "[2차]");
    await expect(course(page)).toHaveValue(String(S.cA));
  }
  await expect(page.locator(".main table").getByText("가상학생갑")).toBeVisible();
  await side(page).getByRole("link", { name: "실전특강 설정", exact: true }).click();
  await expect(course(page)).toHaveValue(String(S.cA));
  await expect(term(page), "설정(과정 단위)에서는 학기 칸 없음").toHaveCount(0);
  // 과정 바꾸기(반편성) → 그 과정의 기본 학기 · 명단도 그 과정
  await side(page).getByRole("link", { name: "학생·반편성", exact: true }).click();
  await expect.poll(() => hash(page), "설정에서 반편성으로 갈 때 이 과정의 학기로").toBe(`#/weiz/class/${S.tA2}/roster`);
  await course(page).selectOption(String(S.cB));
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/${S.tB1}/roster`);
  await expect(page.locator(".main table").getByText("가상학생을")).toBeVisible();
  await expect(page.locator(".main table").getByText("가상학생갑")).toHaveCount(0);
  // 주소로 바로(새로 고침): 같은 과정·학기·화면
  await page.goto(`/#/weiz/class/${S.tA2}/summary`);
  await page.reload();
  await expect(page.getByRole("heading", { name: "시간표" })).toBeVisible();
  await expect(course(page)).toHaveValue(String(S.cA));
  await termOn(page, "[2차]");
});

test("주소의 학기를 찾을 수 없으면 말없이 다른 학기로 보내지 않고 알림 + 기본 학기로 가는 길", async ({ page }) => {
  await owner(page, "987654/summary");
  await expect(page.locator(".main")).toContainText("이 주소의 학기(번호 987654)를 찾을 수 없습니다.");
  await expect(hash(page)).toBe("#/weiz/class/987654/summary");
  await page.locator(".main").getByRole("link", { name: "기본 학기로 가기" }).click();
  await expect(page.getByRole("heading", { name: "시간표" })).toBeVisible();
  await expect.poll(() => hash(page)).toMatch(/^#\/weiz\/class\/\d+\/summary$/);
});

test("받기 전 '…' · 못 받으면 위 칸에 까닭 + [다시 시도] → 다시 받으면 고르기", async ({ page }) => {
  let n = 0;
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action === "classMeta" && n++ === 0) { await new Promise((res) => setTimeout(res, 1500)); return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 오류" }) }); }
    await r.fallback();
  });
  await owner(page, `${S.tA1}/overview`);
  await expect(top(page).getByLabel("과정", { exact: true })).toBeDisabled();
  await expect(top(page).getByLabel("과정", { exact: true })).toHaveText("…");
  await expect(top(page).getByRole("alert")).toContainText("불러오지 못했습니다");
  await top(page).getByRole("button", { name: "다시 시도" }).click();
  await expect(course(page)).toHaveValue(String(S.cA));
  await expect(page.getByRole("heading", { name: "수업 현황" })).toBeVisible();
});

test("과정을 빨리 바꿀 때: 늦게 온 앞 과정 명단이 새 과정 화면에 섞이지 않음 · 학기를 빨리 바꿀 때 입력 현황도 같음", async ({ page }) => {
  await owner(page, `${S.tB1}/overview`);
  await expect(course(page)).toHaveValue(String(S.cB));
  // 갑 과정 명단은 2초 늦게 온다 → 반편성에서 갑으로 바꾼 뒤 곧바로 을로 돌아옴
  await slow(page, "rosterList", (b) => b.course_id === S.cA, 2000);
  await side(page).getByRole("link", { name: "학생·반편성", exact: true }).click();
  await expect(page.locator(".main table").getByText("가상학생을")).toBeVisible();
  const lateA = page.waitForResponse((r) => r.url() === API && (r.request().postDataJSON() as J | null)?.action === "rosterList" && (r.request().postDataJSON() as J).course_id === S.cA);
  await course(page).selectOption(String(S.cA));
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/${S.tA2}/roster`);
  await course(page).selectOption(String(S.cB));
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/${S.tB1}/roster`);
  await lateA; // 늦은 갑 명단이 온 뒤에도
  await page.waitForTimeout(300);
  await expect(page.locator(".main table").getByText("가상학생을")).toBeVisible();
  await expect(page.locator(".main table").getByText("가상학생갑"), "앞 과정 명단이 섞이지 않음").toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
  // 입력 현황: 1차(갑) 응답이 늦게 온다 → 2차로 바꾼 뒤 그 응답이 와도 2차 화면 그대로(요청은 학기 번호로 구별)
  await page.goto(`/#/weiz/class/${S.tA1}/status`);
  const sent: number[] = [];
  page.on("request", (r) => { const b = r.url() === API ? r.postDataJSON() as J | null : null; if (b?.action === "weeklyStatus") sent.push(b.term_id); });
  await slow(page, "weeklyStatus", (b) => b.term_id === S.tA1, 2000);
  await page.reload();
  await expect(page.getByRole("heading", { name: "입력 현황" })).toBeVisible();
  const late1 = page.waitForResponse((r) => r.url() === API && (r.request().postDataJSON() as J | null)?.action === "weeklyStatus" && (r.request().postDataJSON() as J).term_id === S.tA1);
  await termBtn(page, "[2차]").click();
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/${S.tA2}/status`);
  await expect(page.locator(".main .loading")).toHaveCount(0);
  const after2 = await page.locator(".main .content").innerText();
  await late1;
  await page.waitForTimeout(300);
  expect(await page.locator(".main .content").innerText(), "늦은 1차 응답 뒤에도 2차 화면 그대로").toBe(after2);
  expect(sent).toContain(S.tA2);
});

test("왼쪽이 접히는 폭(1024·768·390 — 1099 아래)과 접기: 같은 고르기가 조건 줄 맨 앞에 한 곳만 · 바꿀 수 있음 · 펼치면 다시 위 칸", async ({ page }) => {
  await owner(page, `${S.tA1}/summary`, 1024);
  for (const w of [1024, 768, 390]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto(`/#/weiz/class/${S.tA1}/summary`);
    await expect(page.getByRole("heading", { name: "시간표" })).toBeVisible();
    await expect(cond(page).getByLabel("과정", { exact: true }), `${w}: 조건 줄 맨 앞`).toBeVisible();
    await expect(course(page), `${w}: 한 곳`).toHaveCount(1);
    await expect(top(page)).toHaveCount(0);
    await cond(page).getByRole("group", { name: "학기", exact: true }).getByRole("button", { name: "[2차]" }).click();
    await expect.poll(() => hash(page)).toBe(`#/weiz/class/${S.tA2}/summary`);
    // 펼치면 왼쪽 위 칸으로(조건 줄에서는 빠짐). 767 아래는 본문 위 [화면 목록] 단추, 768~1099 는 접힌 왼쪽의 [화면 목록 펼치기]
    await page.getByRole("button", { name: /^화면 목록( 펼치기)?$/ }).locator("visible=true").first().click();
    await expect(top(page).getByLabel("과정", { exact: true })).toBeVisible();
    await expect(course(page)).toHaveCount(1);
  }
  // 넓은 폭에서 사용자가 접으면 조건 줄로, 다시 펼치면 위 칸으로
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/#/weiz/class/${S.tA1}/summary`);
  await page.getByRole("button", { name: "화면 목록 접기" }).click();
  await expect(cond(page).getByLabel("과정", { exact: true })).toBeVisible();
  await expect(course(page)).toHaveCount(1);
  await page.getByRole("button", { name: "화면 목록 펼치기" }).click();
  await expect(top(page).getByLabel("과정", { exact: true })).toBeVisible();
  await expect(course(page)).toHaveCount(1);
});

test("휴대폰 390×844: 고르기 한 줄이 더해져도 평가 대시보드·성적 입력·입력 현황의 본문이 화면 절반 넘게 보임(위 띠 + 머리 + 조건 줄이 절반 미만)", async ({ page }) => {
  await owner(page, `${S.tA2}/dash`, 390);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const k of ["dash", "input", "status"]) {
    await page.goto(`/#/weiz/class/${S.tA2}/${k}`);
    await expect(cond(page).getByLabel("과정", { exact: true })).toBeVisible();
    await expect(page.locator("main.main .loading")).toHaveCount(0);
    const body = await page.evaluate(() => { const c = document.querySelector("main.main .content")!.getBoundingClientRect(); return Math.min(innerHeight, c.bottom) - Math.max(c.top, 0); });
    expect(body, `${k}: 본문이 보이는 높이(px)`).toBeGreaterThan(844 / 2);
  }
});

test("사진: 1440·1100·768·390 × 시간표·성적 입력·학생·반편성·실전특강 설정 — 넘침 없음 · 과정 고르기 한 곳", async ({ page }) => {
  test.setTimeout(180_000);
  await owner(page, `${S.tA2}/summary`);
  for (const w of [1440, 1100, 768, 390]) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const [key, h] of [["summary", "시간표"], ["input", "성적 입력"], ["roster", "학생·반편성"], ["setup", "실전특강 설정"]]) {
      await page.goto(`/#/weiz/class/${S.tA2}/${key}`);
      await expect(page.getByRole("heading", { name: h, exact: true })).toBeVisible();
      await expect(page.locator(".main .loading")).toHaveCount(0);
      await expect(course(page), `${w} ${h}: 한 곳`).toHaveCount(1);
      const over = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
      expect(over, `${w} ${h}: 화면 옆으로 넘침 없음`).toBe(false);
      if (OUT) await page.screenshot({ path: `${OUT}/cp_${key}_${w}.png` });
    }
  }
});
