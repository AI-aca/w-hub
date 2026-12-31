// 홈·관리 둘러보기(항목 117) 총괄 결정 H3~H7 시험 — 가상 계정·가상 자료만(시험 DB).
//   H3 홈 할 일 = 할 수 있는 일만, 보기만은 '다른 분이 할 일(보기만)' 묶음 · H4 원장 아닌 계정: 위 띠 [관리] 없음, 주소로 들어오면 가르는 안내
//   H5 390 표 칸 차례(계정·권한: 이름 → 권한 / 변경 기록: 누가 → 무엇을 → 내용) · H6 권한 칩은 작업공간별 요약, 누르면 펼침
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
// 캡처: SHOTS_DIR 이 있으면 그 폴더에(사람이 눈으로 확인하는 사진)
const shot = async (page: Page, name: string) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/walk_${name}.png`, fullPage: true }); };

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function as(page: Page, email: string, name: string, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  await page.goto(path);
}
const ths = (page: Page) => page.locator(".main table.t thead th").evaluateAll((es) => es.map((e) => (e.textContent ?? "").replace(/[▲▼]/g, "").trim()));

test("준비: 가상 계정 — 단계가 섞인 선생님 · 한 작업공간 모든 영역 관리", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  const weiz = ((await call(request, "userList")).areas as J[]).filter((a) => a.workspace_id === "weiz").map((a) => String(a.area));
  expect(weiz.length).toBeGreaterThan(3);
  const mem = (area: string, role: string) => ({ workspace_id: "weiz", area, role, center_ids: null });
  S.mixed = [mem(weiz[0], "admin"), mem(weiz[1], "admin"), mem(weiz[2], "editor"), mem(weiz[3], "viewer")];
  await call(request, "userSave", { email: "walk-mix@test.kr", name: "가상섞임", status: "approved", memberships: S.mixed });
  await call(request, "userSave", { email: "walk-all@test.kr", name: "가상전부", status: "approved", memberships: weiz.map((a) => mem(a, "admin")) });
});

test("H6: 권한 칸은 작업공간별 요약 칩, 누르면 그 작업공간 칩 전체를 펼침(계정 창은 안 열림) · 줄 다른 곳을 눌러도 안 열리고 끝 칸 [고치기]가 계정 창(항목 117 짜임 글 26)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await as(page, "owner@test.kr", "원장", "/#/weiz/admin/users");
  const mix = page.getByRole("row", { name: /walk-mix@test\.kr/ });
  const sum = mix.locator("button.perm-sum");
  await expect(sum).toHaveCount(1);
  await expect(sum).toContainText("관리 2곳 · 입력 1곳 · 열람 1곳");
  await expect(sum).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("row", { name: /walk-all@test\.kr/ }).locator("button.perm-sum")).toContainText("모든 메뉴 관리");
  await sum.click();
  await expect(page.locator("dialog[open]")).toHaveCount(0); // 줄 누르기(계정 편집 창)로 번지지 않음
  await expect(sum).toHaveAttribute("aria-expanded", "true");
  await expect(mix.locator(".perm-grp span.chip")).toHaveCount(4); // 펼친 전체 = 전과 같은 칩
  await shot(page, "계정권한_1440_펼침");
  await sum.click();
  await expect(mix.locator(".perm-grp span.chip")).toHaveCount(0);
  await mix.getByText("walk-mix@test.kr").click();
  await expect(page.locator("dialog[open]")).toHaveCount(0); // 줄 누르기 없음
  await mix.getByRole("button", { name: "가상섞임 고치기" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
});

test("H5: 390 에서 계정·권한은 이름 → 권한, 변경 기록은 누가 → 무엇을 → 내용이 앞. 1440 은 그대로", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await as(page, "owner@test.kr", "원장", "/#/weiz/admin/users");
  await expect(page.getByRole("row", { name: /walk-mix@test\.kr/ })).toBeVisible();
  // 권한 칸은 작업공간마다 하나(머리 = 작업공간 이름 + 권한 — 총괄 msg_8d4680aa2bfc). 이름은 값에서 오므로 '… 권한' 꼴만 본다
  const perm = async () => (await ths(page)).map((h) => (h.endsWith(" 권한") ? "권한" : h));
  expect(await perm()).toEqual(["상태", "이름", "이메일", "권한", "권한", "최근 접속", "고치기"]);
  await page.setViewportSize({ width: 390, height: 844 }); // 넓이가 경계를 넘으면 다시 그림
  await expect.poll(perm).toEqual(["이름", "권한", "권한", "상태", "이메일", "최근 접속", "고치기"]);
  await shot(page, "계정권한_390");
  await page.goto("/#/weiz/admin/logs");
  await expect(page.locator(".main table.t tbody tr").first()).toBeVisible();
  expect(await ths(page)).toEqual(["누가", "무엇을 · 내용", "시각", "작업공간"]); // 390: 내용은 무엇을 칸 아래 줄(걷기 M1 — 따로 두면 화면 밖으로 밀림)
  await expect(page.locator(".main table.t tbody tr", { hasText: "사용자 등록" }).first().locator(".log-detail-in")).toContainText("walk-");
  await shot(page, "변경기록_390");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => ths(page)).toEqual(["시각", "누가", "무엇을", "작업공간", "내용"]);
});

test("H4: 원장 아닌 계정(관리 단계가 있어도)은 위 띠에 [관리]가 없고, 주소로 들어오면 권한 단계 '관리'와 다르다고 안내", async ({ page }) => {
  for (const w of [1440, 390]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.context().clearCookies();
    await as(page, "walk-mix@test.kr", "가상섞임", "/#/weiz/home");
    await expect(page.locator(".top").getByRole("link", { name: "관리", exact: true })).toHaveCount(0);
    await page.goto("/#/weiz/admin/users");
    await expect(page.getByTestId("denied")).toContainText("이 화면은 원장님 계정만 씁니다. 권한 단계의 관리와는 다른 것입니다.");
    await shot(page, `관리막음_${w}`);
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  }
});

test("H3: 홈 할 일은 할 수 있는 것만, 보기만(view)은 아래 '다른 분이 할 일(보기만)' — 숫자·갈 곳 그대로 · 할 일이 없으면 한 줄", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const first = page.waitForResponse((r) => r.request().method() === "POST" && (r.request().postDataJSON() as J | null)?.action === "homeData"); // 로그인하면 먼저 뜨는 홈의 답까지 받고 떠난다 — 그 답이 오기 전에 돌아오면 같은 물음은 하나로 합쳐져(shared/core/api.ts) 아래 가짜 자료 대신 진짜 답이 보인다(바쁜 PC)
  await as(page, "owner@test.kr", "원장", "/#/weiz/students");
  await first;
  await expect(page.locator('header.top a[aria-current="page"]')).toHaveText("학생"); // 학생 화면이 된 것을 본 뒤 홈으로 — 바로 돌아가면 느린 PC 에서 홈 자료를 새로 받지 않는다(아래와 같은 까닭)
  const it = (t: string) => ({ text: t, sub: "가상", go: { menu: "class", screen: "status", params: { term_id: 1 } } });
  const todo = (key: string, title: string, view?: true) => ({ key, title, total: 2, items: [it("가상줄1")], more: { menu: "class", screen: "status", params: { term_id: 1 } }, ...(view ? { view } : {}) });
  let data: J = { todos: [todo("weekly_missing", "주간 기록 안 쓴 수업"), todo("weekly_alerts", "처리할 경보", true)] };
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== "homeData") return r.fallback();
    return r.fulfill({ contentType: "application/json", body: JSON.stringify({ ok: true, ws: "weiz", today: "2026-12-16", cards: [], recent: [], ...data }) });
  });
  await page.goto("/#/weiz/home");
  const doing = page.locator(".home-todo [aria-label='지금 바로 할 일']"), seeing = page.locator(".home-todo [aria-label='다른 분이 할 일(보기만)']");
  await expect(doing.locator(".ht-g")).toHaveCount(1);
  await expect(doing).toContainText("주간 기록 안 쓴 수업");
  await expect(seeing.locator(".ht-g")).toHaveCount(1);
  await expect(seeing).toContainText("처리할 경보");
  await expect(seeing.locator(".ht-n")).toHaveText("2건"); // 숫자 그대로(묶음 머리의 수, 항목 117 공용 틀)
  await expect(seeing.locator(".ht-go")).toHaveText("가기"); // 줄 끝 글자는 할 일이든 보기만이든 '가기'(누르면 그 화면으로 감)
  await expect(seeing.locator(".ht-list a")).toHaveAttribute("href", /#\/weiz\/class\/1\/status/);
  await shot(page, "홈_현황");
  data = { todos: [todo("weekly_alerts", "처리할 경보", true)] };
  await page.goto("/#/weiz/students");
  await expect(page.locator('header.top a[aria-current="page"]')).toHaveText("학생"); // 홈을 떠난 것을 화면이 본 뒤에 돌아와야 홈 자료를 새로 받는다(home.spec.ts reHome 과 같은 까닭)
  await page.goto("/#/weiz/home");
  await expect(page.locator(".home-todo")).toContainText("지금 할 일이 없습니다.");
  await expect(seeing.locator(".ht-g")).toHaveCount(1);
  await expect(doing).toHaveCount(0);
  await page.unroute(API);
});
