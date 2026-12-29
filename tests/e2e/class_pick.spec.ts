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
/** 학기 고르기 칸(과정 칸과 같은 모양 — 총괄 판정 Jg120747 4·5) */
const term = (page: Page) => page.getByLabel("학기", { exact: true });
/** 학기 고르기: 이름이 short(예: [2차])로 시작하는 학기 */
async function termPick(page: Page, short: string, where = term(page)): Promise<void> {
  const v = await where.locator("option").filter({ hasText: short }).first().getAttribute("value");
  await where.selectOption(v!);
}
const termOn = (page: Page, short: string) => expect.poll(async () => (await term(page).locator("option:checked").textContent())?.startsWith(short), `학기 ${short}`).toBe(true);
/** 학기가 없을 때 왼쪽 화면 목록: 갈 곳 없는 # 링크 0 · 설정만 링크 · 나머지 화면은 흐린 줄(링크 아님, 까닭은 title) */
async function noDeadLinks(page: Page, where: string): Promise<void> {
  await expect(side(page).locator("a[href='#'], a:not([href])"), `${where}: href=# 인 왼쪽 줄 0`).toHaveCount(0);
  await expect(side(page).getByRole("link", { name: "실전특강 설정", exact: true })).toHaveAttribute("href", /\/class\/(c\d+|0)\/setup$/);
  const off = side(page).locator(".item.off");
  expect(await off.count(), `${where}: 열 수 없는 화면은 흐린 줄`).toBeGreaterThan(0);
  await expect(off.first()).toHaveAttribute("aria-disabled", "true");
  await expect(off.first()).toHaveAttribute("title", /과정과 학기가 있어야 열립니다/);
  await expect(side(page).getByRole("link", { name: "시간표", exact: true }), `${where}: 시간표는 링크가 아님`).toHaveCount(0);
}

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
  await noDeadLinks(page, "빈 자료");
  // 390: 조건 줄 맨 앞의 안내 글이 줄바꿈되어 옆으로 넘치지 않음(#183 검수 6)
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(cond(page)).toContainText("아직 과정이 없습니다.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), "390 넘침 없음").toBe(false);
  const note = await cond(page).locator(".mt-empty").evaluate((e) => ({ wrap: getComputedStyle(e).whiteSpace, over: e.getBoundingClientRect().right > innerWidth + 1 }));
  expect(note).toEqual({ wrap: "normal", over: false });
  if (OUT) await page.screenshot({ path: `${OUT}/cp_empty_390.png` });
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
  [S.kA, S.kB] = [m.classes.find((k: J) => k.name === "갑반").id, m.classes.find((k: J) => k.name === "을반").id];
  // 2차에만 지난 회차 하나(갑반) — 입력 현황 늦은 응답 시험이 이 칸으로 '완료' 수를 본다
  S.sA2 = (await call(request, "sessionSave", { term_id: S.tA2, on_date: "2025-08-10", start_t: "10:00", end_t: "12:00", week_label: "1주", cells: [{ class_id: S.kA, subject_id: null, staff_id: null }] })).sessions[0].id;
  for (const [n, c] of [["가상학생갑", S.cA], ["가상학생을", S.cB]] as [string, number][]) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: c, student_ids: [s.id] });
  }
});

test("1440: 과정·학기는 왼쪽 위 칸에만 · 학기를 고르면 다른 화면으로 옮겨도 이어지고 주소에 남음 · 주소로 바로 열림 · 학기 없는 과정은 '(학기 없음)'", async ({ page }) => {
  test.setTimeout(60_000); // 화면 넷을 옮겨 다님(주간 기록 · 반편성 받기)
  await owner(page, `${S.tA1}/overview`);
  await expect(page.getByRole("heading", { name: "수업 현황" })).toBeVisible();
  await expect(top(page).getByLabel("과정", { exact: true })).toHaveValue(String(S.cA));
  await expect(top(page).getByLabel("학기", { exact: true }).locator("option:checked")).toHaveText(/^\[1차\]/);
  await expect(course(page), "과정 고르기는 한 곳").toHaveCount(1);
  await expect(cond(page).locator("select[aria-label='과정'], select[aria-label='학기']"), "조건 줄에는 없음").toHaveCount(0);
  await expect(top(page).locator(`option[value="${S.cC}"]`)).toHaveText("가상 과정 병 (학기 없음)");
  await expect(top(page).locator(`option[value="${S.cC}"]`), "학기 없는 과정도 고를 수 있음(고르면 그 과정 설정 — 아래 시험)").toBeEnabled();
  // 학기 바꾸기 → 화면 그대로, 주소의 학기만
  await termPick(page, "[2차]");
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/${S.tA2}/overview`);
  // 다른 화면으로: 시간표 · 주간 기록 · 학생·반편성 · 실전특강 설정 — 학기·과정이 이어짐
  for (const [link, key] of [["시간표", "summary"], ["주간 기록", "week"], ["학생·반편성", "roster"]]) {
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

test("과정을 빨리 바꿀 때: 늦게 온 앞 과정 명단이 새 과정 화면에 섞이지 않음 · 학기를 빨리 바꿀 때 입력 현황 · 과정을 빨리 바꿀 때 설정의 반 쓰임 수도 같음(고침을 빼면 실패하게 꾸민 늦은 응답)", async ({ page }) => {
  test.setTimeout(90_000); // 늦춘 응답 셋(2초씩)과 화면 넷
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
  // 주간 기록 › 입력 현황: 1차 응답을 2초 늦게, 없는 주(가상주99)가 있는 것처럼 꾸며 보낸다 — 늦은 응답을 버리지 않으면 2차 화면에 그 주가 보인다
  const late = (action: string, when: (b: J) => boolean, body: J) => page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action === action && when(b)) { await new Promise((res) => setTimeout(res, 2000)); return r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, ...body }) }); }
    await r.fallback();
  });
  const isResp = (action: string, when: (b: J) => boolean) => page.waitForResponse((r) => { const b = r.url() === API ? r.request().postDataJSON() as J | null : null; return b?.action === action && when(b); });
  await late("weekStatus", (b) => b.term_id === S.tA1, { weeks: [{ id: 999999, no: 1, label: "가상주99", from: "2025-08-10" }], cols: [{ class_id: S.kA, subject_id: 0, staff_id: null }], cells: [], me_staff: null });
  await page.goto(`/#/weiz/class/${S.tA1}/week/fill`);
  await expect(page.getByRole("heading", { name: "주간 기록" })).toBeVisible();
  const late1 = isResp("weekStatus", (b) => b.term_id === S.tA1);
  await termPick(page, "[2차]");
  await expect.poll(() => hash(page)).toMatch(new RegExp(`^#/weiz/class/${S.tA2}/week`)); // 2차는 주가 없어 보기 없이 주간 기록
  await late1;
  await page.waitForTimeout(300);
  await expect(page.locator(".main").getByText("가상주99"), "늦은 1차 응답이 2차 화면을 덮지 않음").toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
  // 설정의 반 쓰임 수: 갑 과정 것을 2초 늦게, 을반에 학생 7명이 있는 것처럼 꾸며 보낸다 — 을 과정으로 바꾼 뒤 와도 을반 줄의 학생 칸이 7 이 아니어야
  await late("classUsage", (b) => b.course_id === S.cA, { usage: [{ id: S.kB, students: 7, left: 0, slots: 0, sessions: 0, curriculum: 0, records: 0, followups: 0 }] });
  await page.goto(`/#/weiz/class/${S.tA2}/setup`);
  await expect(page.getByRole("heading", { name: "실전특강 설정", exact: true })).toBeVisible();
  const lateU = isResp("classUsage", (b) => b.course_id === S.cA);
  await course(page).selectOption(String(S.cB));
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/${S.tB1}/setup`);
  await expect(page.locator(".main .card").getByText("을반", { exact: true })).toBeVisible();
  await lateU;
  await page.waitForTimeout(300);
  await expect(page.getByRole("table", { name: "반 목록" }).locator("[data-use=학생]"), "늦은 갑 과정 쓰임 수가 을 과정 반에 붙지 않음").not.toHaveText(["7"]);
  await page.unrouteAll({ behavior: "wait" });
});

test("왼쪽이 접히는 폭(1024·768·390 — 1099 아래)과 접기: 같은 고르기가 조건 줄 맨 앞에 한 곳만 · 바꿀 수 있음 · 펼치면 다시 위 칸", async ({ page }) => {
  await owner(page, `${S.tA1}/summary`, 1024);
  for (const w of [1024, 768, 390]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto(`/#/weiz/class/${S.tA1}/summary`);
    await expect(page.getByRole("heading", { name: "시간표" })).toBeVisible();
    // 보기 탭(요일별 시간표 · 날짜별 수업 · 강사별)이 조건 줄 맨 앞에 있는 화면: 767 아래는 과정·학기가 [바꾸기] 안(classCond — 주간 기록 · 평가와 같음)
    if (w < 768) await cond(page).locator(".cond-sum").click();
    await expect(cond(page).getByLabel("과정", { exact: true }), `${w}: 조건 줄 맨 앞`).toBeVisible();
    await expect(course(page), `${w}: 한 곳`).toHaveCount(1);
    await expect(top(page)).toHaveCount(0);
    await termPick(page, "[2차]", cond(page).getByLabel("학기", { exact: true }));
    await expect.poll(() => hash(page)).toBe(`#/weiz/class/${S.tA2}/summary`);
    // 펼치면 왼쪽 위 칸으로(조건 줄에서는 빠짐). 767 아래는 본문 위 [화면 목록] 단추, 768~1099 는 접힌 왼쪽의 [화면 목록 펼치기]
    await page.getByRole("button", { name: /^화면 목록( 펼치기)?$/ }).locator("visible=true").first().click();
    await expect(top(page).getByLabel("과정", { exact: true })).toBeVisible();
    await expect(course(page)).toHaveCount(1);
  }
  // 넓은 폭에서 사용자가 접으면 조건 줄로, 다시 펼치면 위 칸으로
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/#/weiz/class/${S.tA1}/summary`);
  // 서버를 기다리는 동안 누른 단추는 응답까지 다시 눌리지 않는다(공용 기다림 표시 net.ts, #161) — 학기 자료를 다 받은 뒤 접고 편다
  const idle = () => expect(page.locator("main.main[aria-busy=true], [aria-busy=true]:is(button, a)")).toHaveCount(0, { timeout: 15_000 });
  await idle();
  await page.getByRole("button", { name: "화면 목록 접기" }).click();
  await expect(cond(page).getByLabel("과정", { exact: true })).toBeVisible();
  await expect(course(page)).toHaveCount(1);
  await idle();
  await page.getByRole("button", { name: "화면 목록 펼치기" }).click();
  await expect(top(page).getByLabel("과정", { exact: true })).toBeVisible();
  await expect(course(page)).toHaveCount(1);
});

test("학기 없는 과정: 고르면 그 과정의 설정(주소 c<과정>) · 새 과정을 만들면 그 과정이 골라진 채 첫 학기 [+ 추가] → 그 학기 화면 · 지금 학기를 지우면 같은 과정의 기본 학기(학기가 안 남으면 그 과정 설정)", async ({ page, request }) => {
  test.setTimeout(90_000);
  const dlg = page.locator("dialog[open]");
  const card = (h: string) => page.locator(".main .card", { has: page.getByRole("heading", { name: h, exact: true }) });
  await owner(page, `${S.tA2}/summary`);
  await course(page).selectOption(String(S.cC));
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/c${S.cC}/setup`);
  await expect(page.getByRole("heading", { name: "실전특강 설정", exact: true })).toBeVisible();
  await expect(course(page)).toHaveValue(String(S.cC));
  await expect(card("학기")).toContainText("이 과정에 아직 학기가 없습니다. [+ 학기 추가]로 첫 학기를 넣으세요.");
  await noDeadLinks(page, "학기 없는 과정");
  await page.reload();
  await expect(course(page), "새로 고침해도 같은 과정").toHaveValue(String(S.cC));
  // 설정에서 새 과정 → 그 과정이 골라진 채 첫 학기 안내
  await card("과정").getByRole("button", { name: "+ 과정 추가" }).click();
  await dlg.getByLabel("이름").fill("가상 과정 정");
  await dlg.getByRole("button", { name: "저장", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(course(page).locator("option:checked")).toHaveText(/^가상 과정 정/);
  const cD = Number(await course(page).inputValue());
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/c${cD}/setup`);
  await expect(card("학기")).toContainText("이 과정에 아직 학기가 없습니다.");
  // 첫 학기 → 그 학기의 설정 → 시간표
  await card("학기").getByRole("button", { name: "+ 학기 추가" }).click();
  await dlg.getByLabel("이름").fill("[1차] 가상 정");
  await dlg.getByLabel("시작일").fill("2025-03-01");
  await dlg.getByLabel("끝나는 날").fill("2025-06-30");
  await dlg.getByRole("button", { name: "저장", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect.poll(() => hash(page)).toMatch(/^#\/weiz\/class\/\d+\/setup$/);
  const tD = Number(hash(page).split("/")[3]);
  await expect(course(page)).toHaveValue(String(cD));
  await side(page).getByRole("link", { name: "시간표", exact: true }).click();
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/${tD}/summary`);
  await termOn(page, "[1차]");
  // 그 학기를 설정에서 지움 → 이 과정에 학기가 안 남음 → 그 과정의 설정(찾을 수 없음 화면 아님)
  await side(page).getByRole("link", { name: "실전특강 설정", exact: true }).click();
  await card("학기").getByRole("button", { name: "[1차] 가상 정 고치기" }).click();
  await dlg.getByRole("button", { name: "삭제", exact: true }).click();
  await dlg.last().getByRole("button", { name: "삭제", exact: true }).click();
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/c${cD}/setup`);
  await expect(page.getByText("찾을 수 없습니다")).toHaveCount(0);
  await expect(course(page)).toHaveValue(String(cD));
  // 학기가 남는 과정: 갑에 3차를 넣고 그 설정에서 지움 → 갑의 기본 학기(2차) 설정
  await call(request, "classSetup", { kind: "term", course_id: S.cA, name: "[3차] 가상 갑", starts_on: "2024-01-01", ends_on: "2024-02-01" });
  const t3 = (await call(request, "classMeta")).terms.find((t: J) => t.name === "[3차] 가상 갑").id;
  await page.goto(`/#/weiz/class/${t3}/setup`);
  await page.reload(); // 서버 기능으로 넣은 학기 — 과정·학기 목록을 새로 받는다
  await card("학기").getByRole("button", { name: "[3차] 가상 갑 고치기" }).click();
  await dlg.getByRole("button", { name: "삭제", exact: true }).click();
  await dlg.last().getByRole("button", { name: "삭제", exact: true }).click();
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/${S.tA2}/setup`);
  await expect(course(page)).toHaveValue(String(S.cA));
  await expect(page.getByRole("heading", { name: "실전특강 설정", exact: true })).toBeVisible();
});

test("3차 점검 C-7: 설정 권한이 없는 분(수업 editor)이 학기 없는 과정을 고르면 권한 없는 설정 화면으로 가지 않고 지금 화면·과정 그대로 + 알림", async ({ page, request }) => {
  await token(request, "cpick-ed@test.kr");
  await call(request, "userSave", { email: "cpick-ed@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "editor", center_ids: null }] });
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "cpick-ed@test.kr", "가상수업입력");
  await page.goto(`/#/weiz/class/${S.tA2}/overview`);
  await expect(page.getByRole("heading", { name: "수업 현황" })).toBeVisible();
  await course(page).selectOption(String(S.cC));
  await expect(page.locator("#toasts")).toContainText("이 과정에 아직 학기가 없습니다. 관리자에게 요청하세요.");
  expect(hash(page), "주소 그대로").toBe(`#/weiz/class/${S.tA2}/overview`);
  await expect(course(page), "과정 칸도 지금 과정으로 돌아옴").toHaveValue(String(S.cA));
  await expect(page.getByRole("heading", { name: "수업 현황" })).toBeVisible();
});

test("학기를 찾을 수 없는 화면에서도 왼쪽 화면 목록 줄은 기본 학기로 가는 길(빈 # 링크 없음)", async ({ page }) => {
  await owner(page, "987654/summary");
  await expect(page.getByText("이 주소의 학기(번호 987654)를 찾을 수 없습니다.", { exact: false })).toBeVisible();
  const hrefs = await side(page).locator("a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  expect(hrefs.length).toBeGreaterThan(0);
  expect(hrefs.filter((h) => !h || h === "#"), "빈 링크").toEqual([]);
  await side(page).getByRole("link", { name: "시간표", exact: true }).click();
  await expect(page.getByRole("heading", { name: "시간표", exact: true })).toBeVisible();
  await expect.poll(() => hash(page)).toMatch(/^#\/weiz\/class\/\d+\/summary$/);
});

test("좁은 폭(1024)에서 펼친 왼쪽의 학기 칸을 키보드로 바꾸면 왼쪽이 닫혀도 초점이 조건 줄의 같은 칸(켜진 학기)으로", async ({ page }) => {
  await owner(page, `${S.tA1}/summary`, 1024);
  await page.getByRole("button", { name: "화면 목록 펼치기" }).click();
  await expect(top(page).getByLabel("과정", { exact: true })).toBeVisible();
  await top(page).getByLabel("학기", { exact: true }).focus(); // 학기도 고르기 칸(과정과 같은 모양)
  await top(page).getByLabel("학기", { exact: true }).selectOption(String(S.tA2));
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/${S.tA2}/summary`);
  await expect(top(page)).toHaveCount(0);
  await expect(cond(page).getByLabel("학기", { exact: true })).toBeFocused();
  // 과정 칸도: 초점을 둔 채 키보드로 바꾸면 조건 줄의 과정 칸에 초점
  await page.getByRole("button", { name: "화면 목록 펼치기" }).click();
  await top(page).getByLabel("과정", { exact: true }).focus();
  await top(page).getByLabel("과정", { exact: true }).selectOption(String(S.cB));
  await expect.poll(() => hash(page)).toBe(`#/weiz/class/${S.tB1}/summary`);
  await expect(cond(page).getByLabel("과정", { exact: true })).toBeFocused();
});

test("학기 여섯인 과정: 768·900·1099 에서 조건 줄 맨 앞 고르기가 넘치지 않음", async ({ page, request }) => {
  await call(request, "classSetup", { kind: "course", name: "가상 과정 여섯" });
  const c6 = (await call(request, "classMeta")).courses.find((c: J) => c.name === "가상 과정 여섯").id;
  for (let i = 1; i <= 6; i++) await call(request, "classSetup", { kind: "term", course_id: c6, name: `[${i}차] 가상 여섯`, starts_on: `2025-0${i}-01`, ends_on: `2025-0${i}-20` });
  const t6 = (await call(request, "classMeta")).terms.find((t: J) => t.name === "[6차] 가상 여섯").id;
  await owner(page, `${t6}/summary`, 1099);
  for (const w of [1099, 900, 768]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto(`/#/weiz/class/${t6}/summary`);
    await expect(cond(page).getByLabel("학기", { exact: true }).locator("option")).toHaveCount(6);
    const st = await page.evaluate(() => {
      const c = document.querySelector<HTMLElement>(".head .cond")!, h = document.querySelector<HTMLElement>("main.main .head")!;
      const out = [...c.querySelectorAll<HTMLElement>(".mt-pick button, .mt-pick select")].filter((e) => { const r = e.getBoundingClientRect(); return r.right > h.getBoundingClientRect().right + 1; }).length;
      return { page: document.documentElement.scrollWidth > innerWidth + 1, cond: c.scrollWidth > c.clientWidth + 1, out };
    });
    expect(st, `${w}: 화면·조건 줄 넘침 없음, 머리 밖으로 나간 칸 없음`).toEqual({ page: false, cond: false, out: 0 });
    if (OUT) await page.screenshot({ path: `${OUT}/cp_terms6_${w}.png` });
  }
});

test("휴대폰 390×844: 고르기 한 줄이 더해져도 평가 대시보드·주간 기록의 본문이 화면 절반 넘게 보임(위 띠 + 머리 + 조건 줄이 절반 미만)", async ({ page }) => {
  await owner(page, `${S.tA2}/dash`, 390);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const k of ["dash", "week"]) {
    await page.goto(`/#/weiz/class/${S.tA2}/${k}`);
    await expect(cond(page)).toBeVisible();
    await expect(page.locator("main.main .loading")).toHaveCount(0);
    // 본문이 시작하는 자리부터 화면 끝까지(767 아래는 쪽 전체가 굴러가고 본문 상자는 내용 높이 — frame.css. 본문이 짧아도 위 띠+머리+조건 줄 높이만 잰다)
    const body = await page.evaluate(() => innerHeight - Math.max(document.querySelector("main.main .content")!.getBoundingClientRect().top, 0));
    expect(body, `${k}: 본문이 보이는 높이(px)`).toBeGreaterThan(844 / 2);
  }
});

test("사진: 1440·1100·768·390 × 시간표·주간 기록·학생·반편성·실전특강 설정 — 넘침 없음 · 과정 고르기 한 곳", async ({ page }) => {
  test.setTimeout(180_000);
  await owner(page, `${S.tA2}/summary`);
  for (const w of [1440, 1100, 768, 390]) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const [key, h] of [["summary", "시간표"], ["week", "주간 기록"], ["roster", "학생·반편성"], ["setup", "실전특강 설정"]]) {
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
