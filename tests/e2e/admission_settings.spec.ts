// 6-C 화면 시험: 입시 › 설정(관리)의 저장 잠금과 저장 표시 — 목표·구간(SV4)·문자 추가 안내(SV5)는 읽은 시각(base_at)을 보내고,
//   그새 다른 선생님이 저장했으면(409) 덮어쓰지 않고 서버 값을 다시 읽어 칸을 되돌리고 알린다. 권한이 빠지면(403) 거절된 값이 칸에 남지 않는다.
//   머리 오른쪽 끝 공용 저장 표시(저장됨 · 저장 중… · 저장 안 됨) · 권한 없는 계정은 공용 권한 안내 · 넓은(1440px)·좁은(390px) 화면 기준 위반 0건.
// 자료는 모두 지어낸 가상 자료. 입시 영역은 운영에서 꺼져 있고(ready=false) 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 admission_settings/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { testDb } from "./test_db";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { asksBeforeLeave, leavesQuietly, moveAsk } from "./leave_kit";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_settings`;
const shot = async (page: Page, name: string, full = true) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const CLASH_SC = "다른 분이 목표 점수·구간 기준을 먼저 고쳤습니다. 덮어쓰지 않고 최신 기준을 다시 불러왔습니다. 확인한 뒤 다시 저장하세요.";
const CLASH_SMS = "다른 분이 학생에게 보낼 문자 글을 먼저 고쳤습니다. 덮어쓰지 않고 최신 글을 다시 불러왔습니다. 확인한 뒤 다시 저장하세요.";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** wide = 규격(높이·글자)·영어 낱말까지 보는 전체 점검(uiux.spec 과 같은 검사) */
async function clean(page: Page, where: string, wide = false) {
  const f = (await audit(page, wide)).findings;
  // 실패하면 본문 오른쪽 끝을 넘은 요소(이름·폭·글 앞부분)를 함께 보인다 — CI(Linux 글꼴)에서만 나는 넘침의 원인을 바로 찾게
  const why = f.length ? await page.evaluate(() => {
    const c = document.querySelector(".content")?.getBoundingClientRect(), side = document.querySelector(".side")?.className ?? "";
    const out = [...document.querySelectorAll(".content *")].filter((e) => c && e.getBoundingClientRect().right > c.right + 1)
      .slice(0, 8).map((e) => `${e.tagName.toLowerCase()}.${e.className} w=${Math.round(e.getBoundingClientRect().width)} ${(e.textContent ?? "").trim().slice(0, 20)}`);
    return `[화면 ${innerWidth} · 본문 ${Math.round(c?.width ?? 0)} · ${side}] ${out.join(" | ")}`;
  }) : "";
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반 ${why}`).toEqual([]);
}
async function open(page: Page, email: string, path = "/#/weiz/record/settings") {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, NAME[email] ?? email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const NAME: Record<string, string> = { "st-ed@test.kr": "설정입력", "st-ad@test.kr": "설정관리" };
const member = (role: string) => [{ workspace_id: "weiz", area: "admission", role, center_ids: null }];
const scCard = (page: Page) => page.getByLabel("목표 점수 · 몇 점이면 무엇이라고 적을지");
const smsCard = (page: Page) => page.locator('.card[aria-label="학생에게 보낼 문자 글"]');
const hsave = (page: Page) => page.locator(".head .hsave");

test("준비: 입시 영역 켜기(시험 DB 만)·계정(입력·관리 둘)·가상 문자 안내", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  for (const [e, role, n] of [["st-ed@test.kr", "editor", "설정입력"], ["st-ad@test.kr", "admin", "설정관리"], ["st-ad2@test.kr", "admin", "다른관리"]]) {
    await token(request, e, n);
    await call(request, "userSave", { email: e, status: "approved", memberships: member(role) });
  }
  S.ad2 = await token(request, "st-ad2@test.kr", "다른관리");
  await call(request, "admSmsNoticeSave", { notice: "가상 처음 안내 문장" }, S.ad2);
});

test("권한: 입력 계정은 설정 주소로 와도 공용 권한 안내(학생 목록으로 가는 단추)", async ({ page }) => {
  await open(page, "st-ed@test.kr");
  const d = page.getByTestId("denied");
  await expect(d).toHaveAttribute("data-kind", "perm");
  await expect(d).toContainText("‘생기부 설정’ 화면은 입시 관리 권한이 있는 분만 볼 수 있습니다.");
  await expect(d.getByRole("link", { name: "학생 목록으로 가기" })).toHaveAttribute("href", "#/weiz/record");
  await expect(page.getByRole("button", { name: "엑셀로 내보내기" })).toHaveCount(0);
  await clean(page, "설정 권한 안내", true);
  await page.goto("/#/weiz/record/exemplars");
  await expect(page.getByTestId("denied")).toContainText("‘합격생 생기부 문장’ 화면은 입시 관리 권한이 있는 분만 볼 수 있습니다.");
  await clean(page, "합격 사례 권한 안내", true);
});

test("목표·구간 충돌(409): 처음 값을 보던 중 다른 선생님이 먼저 저장 → 덮어쓰지 않고 최신 기준으로 칸을 되돌리고 알림 → 다시 저장하면 저장됨", async ({ page, request }) => {
  await open(page, "st-ad@test.kr");
  const sc = scCard(page);
  await expect(sc.getByLabel("목표 점수")).toHaveValue("310");
  await expect(sc).toContainText("지금은 처음 값");
  await sc.getByLabel("목표 점수").fill("305");
  await sc.getByLabel("1번째 구간 문구").fill("가상 거절될 문구");
  const cur = (await call(request, "admSettings", {}, S.ad2)).scoring;
  await call(request, "admScoringSave", { target: 333, cutoffs: cur.cutoffs }, S.ad2); // 다른 선생님이 그새 저장(처음 저장 — 줄이 새로 생김)
  await sc.getByRole("button", { name: "저장", exact: true }).click();
  await expect(sc.getByRole("alert")).toHaveText(CLASH_SC);
  await expect(sc.getByLabel("목표 점수"), "거절된 값이 칸에 남지 않음").toHaveValue("333");
  await expect(sc.getByLabel("1번째 구간 문구")).not.toHaveValue("가상 거절될 문구");
  await expect(hsave(page)).toHaveText("저장 안 됨");
  expect((await call(request, "admSettings", {}, S.ad2)).scoring.target).toBe(333);
  await clean(page, "목표·구간 충돌", true);
  await shot(page, "01_목표구간_충돌409");
  await sc.getByLabel("목표 점수").fill("305");
  await sc.getByRole("button", { name: "저장", exact: true }).click();
  await expect(sc.getByRole("status")).toHaveText("저장했습니다. 이후 진단부터 적용됩니다.");
  await expect(hsave(page)).toHaveText("저장됨");
  expect((await call(request, "admSettings", {}, S.ad2)).scoring.target).toBe(305);
  // 한 번 더(이번에는 서버가 돌려준 시각으로) — 그새 아무도 안 고쳤으면 그대로 저장
  await sc.getByLabel("목표 점수").fill("306");
  await sc.getByRole("button", { name: "저장", exact: true }).click();
  await expect(sc.getByRole("status")).toHaveText("저장했습니다. 이후 진단부터 적용됩니다.");
  expect((await call(request, "admSettings", {}, S.ad2)).scoring.target).toBe(306);
});

test("학생에게 보낼 문자 글 충돌(409): 다른 선생님이 먼저 저장 → 최신 글로 칸을 되돌리고 알림 → 다시 저장하면 저장됨", async ({ page, request }) => {
  await open(page, "st-ad@test.kr", "/#/weiz/apply/settings");
  await expect(page.getByRole("heading", { name: "지원·합격 설정" })).toBeVisible();
  const c = smsCard(page), ta = page.getByRole("textbox", { name: "학생에게 보낼 문자 글" });
  await expect(ta).toHaveValue("가상 처음 안내 문장");
  await ta.fill("가상 거절될 안내");
  await call(request, "admSmsNoticeSave", { notice: "가상 다른 선생님 안내" }, S.ad2);
  await c.getByRole("button", { name: "저장", exact: true }).click();
  await expect(c.getByRole("alert")).toHaveText(CLASH_SMS);
  await expect(ta, "거절된 글이 칸에 남지 않음").toHaveValue("가상 다른 선생님 안내");
  await expect(hsave(page)).toHaveText("저장 안 됨");
  expect((await db`select value from core.settings where key = 'admission_sms_notice'`)[0].value).toBe("가상 다른 선생님 안내");
  await c.scrollIntoViewIfNeeded();
  await clean(page, "문자 안내 충돌", true);
  await shot(page, "02_문자안내_충돌409", false);
  await ta.fill("가상 다시 쓴 안내");
  await c.getByRole("button", { name: "저장", exact: true }).click();
  await expect(c.getByRole("status")).toHaveText("저장했습니다.");
  await expect(hsave(page)).toHaveText("저장됨");
  expect((await db`select value from core.settings where key = 'admission_sms_notice'`)[0].value).toBe("가상 다시 쓴 안내");
});

test("권한이 빠진 뒤 저장(403): 거절된 값이 칸에 남지 않고 직전에 확정된 서버 값(새로 고침 없이 한 번 저장한 값)으로 돌아감", async ({ page, request }) => {
  await open(page, "st-ad@test.kr");
  // 목표·구간은 생기부 설정, 문자 안내는 지원·합격 설정(항목 117 PR 3) — 같은 로그인으로 창 둘
  const p2 = await page.context().newPage();
  await p2.goto("/#/weiz/apply/settings");
  await expect(p2.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  const sc = scCard(page), ta = p2.getByRole("textbox", { name: "학생에게 보낼 문자 글" });
  await expect(sc.getByLabel("목표 점수")).toHaveValue("306");
  // 새로 고침 없이 한 번 저장(307) → 화면이 아는 '마지막 서버 값'도 307 이어야 한다(검수 중간 #1 회귀: 처음 읽은 306 으로 돌아가면 안 됨)
  await sc.getByLabel("목표 점수").fill("307");
  await sc.getByRole("button", { name: "저장", exact: true }).click();
  await expect(sc.getByRole("status")).toHaveText("저장했습니다. 이후 진단부터 적용됩니다.");
  await sc.getByLabel("목표 점수").fill("299");
  await ta.fill("가상 권한 없이 쓴 안내");
  await call(request, "userSave", { email: "st-ad@test.kr", status: "approved", memberships: member("editor") }); // 원장이 관리 권한을 뺌
  await sc.getByRole("button", { name: "저장", exact: true }).click();
  await expect(sc.getByRole("alert")).toBeVisible();
  await expect(sc.getByLabel("목표 점수"), "직전 확정값(307)으로 복원").toHaveValue("307");
  await expect(hsave(page)).toHaveText("저장 안 됨");
  await smsCard(p2).getByRole("button", { name: "저장", exact: true }).click();
  await expect(smsCard(p2).getByRole("alert")).toBeVisible();
  await expect(ta).toHaveValue("가상 다시 쓴 안내");
  await expect(hsave(p2)).toHaveText("저장 안 됨");
  await p2.close();
  expect((await call(request, "admSettings", {}, S.ad2)).scoring.target).toBe(307);
  await call(request, "userSave", { email: "st-ad@test.kr", status: "approved", memberships: member("admin") });
});

// #163 검수 M1·L3 · 항목 170(총괄 msg_a4987f725cdb): AI 지시문은 표의 [고치기]로 여는 창에서 고친다. 창이 열려 있는 동안 주소가 바뀌면 먼저 묻는다
//   ([머무르기] = 글 그대로 · [버리고 옮기기] = 그 화면으로). 창을 닫을 때도 묻는다. 지시문 받기가 늦게 오는 동안 다른 설정으로 옮기면 늦은 앞 응답은 버린다
const firstEdit = (page: Page) => page.getByRole("table", { name: "AI 지시문 목록" }).getByRole("button").first();
test("고친 지시문을 두고 주소를 바꾸면 먼저 물음 · 창을 닫을 때도 물음 · 늦게 온 앞 지시문은 버림", async ({ page }) => {
  await open(page, "st-ad@test.kr");
  await firstEdit(page).click();
  const ta = page.getByLabel("지시문 내용");
  await expect(ta).toBeVisible();
  const before = await ta.inputValue();
  await ta.fill(`${before}\n가상 고친 줄`);
  await page.evaluate(() => { location.hash = "#/weiz/essay"; });
  await expect(moveAsk(page)).toContainText("저장하지 않은 AI 지시문이 있습니다.");
  await moveAsk(page).getByRole("button", { name: "머무르기" }).click();
  await expect(page).toHaveURL(/#\/weiz\/record\/settings(\?.*)?$/);
  await expect(ta).toHaveValue(`${before}\n가상 고친 줄`);
  await page.evaluate(() => { location.hash = "#/weiz/essay"; });
  await moveAsk(page).getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(page).toHaveURL(/#\/weiz\/essay(\?.*)?$/);
  await expect(ta, "주소가 바뀌면 창이 닫힘").toHaveCount(0);
  // N2: [머무르기] 뒤 기록에 설정 주소가 두 칸 남지 않음 — 뒤로 한 번에 설정으로
  await page.goBack();
  await expect(page).toHaveURL(/#\/weiz\/record\/settings(\?.*)?$/);
  await firstEdit(page).click();
  await expect(ta).toHaveValue(before);
  // 창 닫기(✕): 고친 글이 있으면 묻고 [취소]면 그대로 · [버리고 닫기]면 다시 열 때 원래 글
  await ta.fill("가상 고친 글");
  const why = page.getByLabel("고친 까닭(선택)");
  await why.fill("가상 까닭");
  await page.getByRole("dialog", { name: /^AI 지시문 · / }).getByRole("button", { name: "닫기" }).click();
  const closeAsk = page.getByRole("dialog", { name: "닫을까요?" });
  await closeAsk.getByRole("button", { name: "취소" }).click();
  await expect(ta).toHaveValue("가상 고친 글");
  await page.getByRole("dialog", { name: /^AI 지시문 · / }).getByRole("button", { name: "닫기" }).click();
  await closeAsk.getByRole("button", { name: "버리고 닫기" }).click();
  await expect(ta).toHaveCount(0);
  // 고친 까닭: 창을 다시 열면 비워진다(전에는 칸에 글이 남고 값은 빈칸이라 다음 저장에 빈 까닭이 갔다)
  await firstEdit(page).click();
  await expect(ta).toHaveValue(before);
  await expect(why).toHaveValue("");
  await page.getByRole("dialog", { name: /^AI 지시문 · / }).getByRole("button", { name: "닫기" }).click();
  // L3: 생기부 지시문 받기를 늦춘 채 창을 열고 곧바로 자소서 설정으로 → 늦게 온 생기부 지시문은 자소서 설정의 창에 들어오지 않음
  await page.route("**/api", async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action === "admPromptGet" && !String(b.key).startsWith("essay_")) await new Promise((x) => setTimeout(x, 1500));
    await r.continue();
  });
  await firstEdit(page).click();
  await page.goto("/#/weiz/essay/settings");
  await expect(page.getByRole("heading", { name: "자소서 설정" })).toBeVisible();
  await firstEdit(page).click();
  await expect(ta).toBeVisible();
  const essay = await ta.inputValue();
  await page.waitForTimeout(2000);
  await expect(ta).toHaveValue(essay);
  await expect(page.getByRole("dialog", { name: /^AI 지시문 · 자소서/ })).toBeVisible();
  await page.unroute("**/api");
});

// #163 확인 검수 N1·N2: 저장 응답을 기다리는 동안 칸은 막힘 · 뒤로 가기로 떠나다 [머무르기]면 기록 그대로(다시 뒤로 가도 다시 물음)
//   (창이 열려 있으면 바깥 [로그아웃]은 누를 수 없다 — 창 밖은 막힘)
test("뒤로 가기도 고친 지시문을 먼저 물음 · 저장 중 칸 막힘", async ({ page }) => {
  await open(page, "st-ad@test.kr", "/#/weiz/essay");
  await page.goto("/#/weiz/record/settings");
  await firstEdit(page).click();
  const ta = page.getByLabel("지시문 내용");
  await expect(ta).toBeVisible();
  const before = await ta.inputValue();
  await ta.fill(`${before}\n가상 뒤로 가기 줄`);
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await expect(moveAsk(page)).toContainText("저장하지 않은 AI 지시문이 있습니다.");
    await moveAsk(page).getByRole("button", { name: "머무르기" }).click();
    await expect(page).toHaveURL(/#\/weiz\/record\/settings(\?.*)?$/);
    await expect(ta).toHaveValue(`${before}\n가상 뒤로 가기 줄`);
  }
  // 저장 중(응답을 늦춤)에는 칸이 막혀 그사이 친 글이 사라지지 않음
  await page.route("**/api", async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action === "admPromptSave") await new Promise((x) => setTimeout(x, 1500));
    await r.continue();
  });
  await page.getByRole("dialog", { name: /^AI 지시문 · / }).getByRole("button", { name: "저장", exact: true }).click();
  await page.getByRole("dialog", { name: "지시문 저장" }).getByRole("button", { name: "확인" }).click();
  await expect(ta).toHaveAttribute("readonly", "");
  await expect(ta).not.toHaveAttribute("readonly", { timeout: 10_000 });
  await expect(ta).toHaveValue(`${before}\n가상 뒤로 가기 줄`);
  await page.unroute("**/api");
  // 뒤로 가기는 이제 묻지 않고 그대로 앞 화면으로
  await page.goBack();
  await expect(page).toHaveURL(/#\/weiz\/essay(\?.*)?$/);
});

// #170·#174 검수 L1: 주소를 바꿔 적은(location.replace — 옛 주소 보냄·큰 창 앞뒤 학생 등) 기록 칸이 끼어 있어도 두 칸 뒤로 가다 [머무르기]면 그 자리, [버리고 옮기기]면 고른 칸으로
test("바꿔 적은 기록 칸을 건너 두 칸 뒤로 가도 물음 · 머무르기·버리고 옮기기가 맞는 칸으로", async ({ page }) => {
  await open(page, "st-ad@test.kr", "/#/weiz/essay");
  // 옛 주소(달력)는 화면이 처음 화면 주소로 바꿔 적는다(main.ts — 기록 칸을 늘리지 않음)
  await page.goto("/#/weiz/calendar");
  await expect(page).toHaveURL(/#\/weiz\/home(\?.*)?$/);
  await page.goto("/#/weiz/record/settings");
  await firstEdit(page).click();
  const ta = page.getByLabel("지시문 내용");
  await expect(ta).toBeVisible();
  const before = await ta.inputValue();
  await ta.fill(`${before}\n가상 두 칸 뒤로`);
  await page.evaluate(() => history.go(-2));
  await expect(moveAsk(page)).toContainText("저장하지 않은 AI 지시문이 있습니다.");
  await moveAsk(page).getByRole("button", { name: "머무르기" }).click();
  await expect(page).toHaveURL(/#\/weiz\/record\/settings(\?.*)?$/);
  await expect(ta).toHaveValue(`${before}\n가상 두 칸 뒤로`);
  // 머무른 뒤에도 다음 이동은 다시 묻는다(되돌리는 중 표시가 남지 않음)
  await page.evaluate(() => { location.hash = "#/weiz/essay"; });
  await expect(moveAsk(page)).toContainText("저장하지 않은 AI 지시문이 있습니다.");
  await moveAsk(page).getByRole("button", { name: "머무르기" }).click();
  await expect(page).toHaveURL(/#\/weiz\/record\/settings(\?.*)?$/);
  await page.evaluate(() => history.go(-2));
  await moveAsk(page).getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(page).toHaveURL(/#\/weiz\/essay(\?.*)?$/);
  await page.goForward();
  await expect(page).toHaveURL(/#\/weiz\/home(\?.*)?$/);
});

test("목표 점수 · 구간 기준: 고친 값을 두고 옮김 · 로그아웃 · 새로 고침은 먼저 물음 · 버리면 처음 값 · 저장한 뒤에는 묻지 않음", async ({ page }) => {
  await open(page, "st-ad@test.kr");
  const sc = scCard(page), goal = sc.getByLabel("목표 점수"), was = await goal.inputValue();
  await goal.fill("321");
  await asksBeforeLeave(page, { msg: "저장하지 않은 목표 점수 · 구간 기준이 있습니다.", away: "#/weiz/essay", kept: () => expect(goal).toHaveValue("321") });
  await page.evaluate(() => { location.hash = "#/weiz/essay"; });
  await moveAsk(page).getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(page).toHaveURL(/#\/weiz\/essay(\?.*)?$/);
  await page.goBack();
  await expect(goal).toHaveValue(was);
  await sc.getByLabel("1번째 구간 문구").fill("가상 새 문구");
  await sc.getByRole("button", { name: "저장", exact: true }).click();
  await expect(sc.getByRole("status")).toHaveText("저장했습니다. 이후 진단부터 적용됩니다.");
  await leavesQuietly(page, "#/weiz/essay");
});

test("학생에게 보낼 문자 글: 고친 글을 두고 옮김 · 로그아웃 · 새로 고침은 먼저 물음 · 저장을 보낸 직후 옮기면 답을 기다려 옮기고 묻지 않음", async ({ page }) => {
  await open(page, "st-ad@test.kr", "/#/weiz/apply/settings");
  const c = smsCard(page), ta = page.getByRole("textbox", { name: "학생에게 보낼 문자 글" });
  await ta.fill("가상 저장 전 안내");
  await asksBeforeLeave(page, { msg: "저장하지 않은 학생에게 보낼 문자 글가 있습니다.", away: "#/weiz/essay", kept: () => expect(ta).toHaveValue("가상 저장 전 안내") });
  await page.route("**/api", async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action === "admSmsNoticeSave") await new Promise((x) => setTimeout(x, 1500));
    await r.continue();
  });
  await c.getByRole("button", { name: "저장", exact: true }).click();
  await page.evaluate(() => { location.hash = "#/weiz/essay"; });
  await expect(page.getByRole("dialog", { name: "저장하는 중입니다…" })).toBeVisible();
  await expect(page).toHaveURL(/#\/weiz\/essay(\?.*)?$/);
  await expect(moveAsk(page)).toHaveCount(0);
  await page.unroute("**/api");
  expect((await db`select value from core.settings where key = 'admission_sms_notice'`)[0].value).toBe("가상 저장 전 안내");
  await leavesQuietly(page, "#/weiz/apply/settings");
});

test("넓은(1440px)·좁은(390px) 화면: 설정 넷(생기부·자소서·면접·지원·합격)이 기준 위반 0건 · 가로로 넘치지 않음", async ({ page }) => {
  await open(page, "st-ad@test.kr");
  for (const [menu, title, ready] of [["record", "생기부 설정", "목표 점수 · 몇 점이면 무엇이라고 적을지"], ["essay", "자소서 설정", "과학고별 자소서 문항 및 글자 수"], ["interview", "면접 설정", "AI 지시문"], ["apply", "지원·합격 설정", "엑셀로 내보내기"]] as const) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/#/weiz/${menu}/settings`);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.locator(".side a.item.on")).toContainText(title);
  for (const [w, h] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width: w, height: h });
    // 폭을 바꾼 뒤 두 프레임 기다린다(좁은 화면 차림은 media query 바뀜을 받아 다시 그린다 — uiux.spec 의 frames 와 같은 대기)
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    if (w < 1100) await expect(page.locator("aside.side")).toHaveClass(/\bmini\b/);
    await expect(page.locator(`.card[aria-label="${ready}"]`)).toBeVisible();
    await clean(page, `${title} ${w}px`, true);
    const over = await page.evaluate(() => [...document.querySelectorAll(".content .card")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length);
    expect(over, `${w}px: 화면 밖으로 나간 카드`).toBe(0);
    await shot(page, `03_${title}_${w}`);
  }
  }
});

test("끝: 시험 DB 입시 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`);
});
