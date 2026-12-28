// 4-B 화면 시험: 성적 › 모의고사 — 시험 만들기 → 설정 → 성적 입력(자동 저장·만점 초과·붙여넣기·다른 분 입력 반영) → 종합성적 → 순위,
// 권한별 화면(입력은 설정 탭 없음, 열람은 칸 잠김), 과거 자료용 센터 보기, 한 곳 입력(문서 61: 실전특강 연결 없음, 수업 평가 대시보드는 읽기만).
// scores_mock 영역은 운영에서 아직 꺼져 있다(ready=false). 이 시험에서만 켜고, 꺼져 있으면 메뉴에 안 보이는 것도 본다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { expectBad, loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const NAMES = ["모의가", "모의나", "모의다", "모의라", "모의마"];

test("영역이 꺼져 있으면(운영 그대로) 모의고사 메뉴가 안 보임", async ({ page, request }) => {
  S.owner = await token(request, "owner@test.kr");
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.locator("nav.menu")).toContainText("학생");
  await expect(page.locator("nav.menu")).not.toContainText("모의고사");
});

test("준비: 영역 켜기(시험에서만)·계정·영재학교·과학고 학생 5명", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
  for (const [e, role] of [["mk-ed@test.kr", "editor"], ["mk-vw@test.kr", "viewer"]]) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role }] });
  }
  S.ed = await token(request, "mk-ed@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  const cid = (n: string) => centers.find((c) => c.name === n).id;
  for (const [i, n] of NAMES.entries()) {
    const s = await call(request, S.owner, "studentSave", { name: n, center_id: cid(i < 3 ? "송도" : "청라") });
    S[n] = s.id;
    await call(request, S.owner, "studentTrackSave", { student_id: s.id, school_year: 2028 });
  }
});

test("관리: 시험 만들기 → 모의고사 설정(문항·배점·커트라인·시행일) 칸마다 자동 저장(저장 단추 없음)", async ({ page, request }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/mock");
  await expect(page.locator(".main")).toContainText("학년도 시험이 없습니다");
  await page.getByRole("button", { name: "+ 새 시험 만들기" }).click();
  const dlg = page.locator("dialog");
  await dlg.getByLabel("학년도").fill("2028");
  await dlg.getByLabel("시험 이름").fill("가상 11.07 모의고사");
  await dlg.getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "모의고사 설정", exact: true })).toHaveClass(/on/);
  await expect(page.locator(".main")).not.toContainText("주말반");
  // 수학 4문항(대수 10·10, 기하 5·5), 과학 2문항(물리 10, 화학 10)
  const card = (t: string) => page.locator(".card", { has: page.locator("h3", { hasText: t }) });
  await expect(page.getByRole("button", { name: "설정 저장" })).toHaveCount(0); // 통째 저장 단추 없음(칸마다 자동 저장)
  const id = Number(page.url().split("/mock/")[1].split("/")[0]);
  const saved = page.locator(".hsave .savest");
  // + 문항 = 문항 한 줄이 바로 서버에 생김(번호는 이어서)
  for (let n = 1; n <= 4; n++) { await card("수학 문항").getByRole("button", { name: "+ 문항" }).click(); await expect(card("수학 문항")).toContainText(`${n}문항`); }
  for (const [no, area, max] of [["1", "대수", "10"], ["2", "대수", "10"], ["3", "기하", "5"], ["4", "기하", "5"]]) {
    await page.getByLabel(`수학 ${no}번 영역`).selectOption(area);
    await page.getByLabel(`수학 ${no}번 배점`).fill(max); await page.getByLabel(`수학 ${no}번 배점`).blur();
    await expect(saved).toHaveText("저장됨");
  }
  for (let n = 1; n <= 2; n++) { await card("과학 문항").getByRole("button", { name: "+ 문항" }).click(); await expect(card("과학 문항")).toContainText(`${n}문항`); }
  for (const [no, area] of [["1", "물리"], ["2", "화학"]]) {
    await page.getByLabel(`과학 ${no}번 영역`).selectOption(area);
    await page.getByLabel(`과학 ${no}번 배점`).fill("10"); await page.getByLabel(`과학 ${no}번 배점`).blur();
  }
  await page.getByLabel("시행일").fill("2026-11-07"); await page.getByLabel("시행일").blur();
  await page.getByLabel("커트라인 1 수학").fill("24"); await page.getByLabel("커트라인 1 수학").blur();
  await page.getByLabel("커트라인 1 과학").fill("12"); await page.getByLabel("커트라인 1 과학").blur();
  await expect(page.getByLabel("커트라인 1 그룹")).toHaveCount(0); // 실전특강 그룹 번호는 없앰(문서 61)
  await expect(page.locator(".main")).toContainText("환산 만점: 수학 36 + 과학 13.3 = 49.3");
  await expect(card("수학 문항")).toContainText("4문항 · 만점 30");
  await expect(page.locator(".chip", { hasText: "시행 2026-11-07" })).toBeVisible();
  await expect(saved).toHaveText("저장됨");
  // 서버에 칸마다 들어갔는지(새로 고치지 않고 API 로)
  await expect.poll(async () => { const g = await call(request, S.owner, "mockGet", { id }); return [g.exam.date, g.items.math.map((x: J) => `${x.no}:${x.area}:${x.max}`).join(","), g.items.sci.length, g.cutoffs[0].math, g.cutoffs[0].sci].join("|"); })
    .toBe("2026-11-07|1:대수:10,2:대수:10,3:기하:5,4:기하:5|2|24|12");
  await page.reload();
  await expect(page.getByLabel("수학 3번 배점")).toHaveValue("5");
  await shot(page, "51_모의_시험설정");
});
test("모의고사 설정 '모의 종합에 반영' 체크 = 저장 값(in_mock_total): 끄면 바로 저장 → 서버 false·칩, 다시 켜면 true(검수 낮음)", async ({ page, request }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/mock");
  await page.locator(".s2 .item").first().click();
  await page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "모의고사 설정", exact: true }).click();
  const id = Number(page.url().split("/mock/")[1].split("/")[0]);
  const box = page.getByLabel(/모의 종합에 반영/);
  const saved = async () => (await call(request, S.owner, "mockGet", { id })).exam.in_mock_total;
  expect(await saved()).toBe(true);
  await expect(box).toBeChecked(); // 저장 값 true = 체크 켜짐
  await box.uncheck(); // 누르면 바로 저장
  await expect.poll(saved).toBe(false);
  await expect(page.locator(".chip", { hasText: "모의 종합 반영 안 함" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/모의 종합에 반영/)).not.toBeChecked();
  await page.getByLabel(/모의 종합에 반영/).check();
  await expect.poll(saved).toBe(true);
  await expect(page.locator(".chip", { hasText: "모의 종합 반영 안 함" })).toHaveCount(0);
});

test("미리 훑기 ①②⑦: 메뉴 주소·옛 주소로 들어와도 [뒤로]가 홈으로, 없는 세부 주소는 안내, 새 시험 만들기 주 단추는 시험 목록에만(성적 입력은 보조 단추)", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  for (const from of ["/#/weiz/mock", "/#/weiz/scores"]) {
    await page.goto("/#/weiz/home");
    await expect(page.locator(".head h1")).toBeVisible();
    await page.goto(from);
    await expect(page, `${from} → 첫 시험`).toHaveURL(/#\/weiz\/mock\/\d+\/input$/);
    await page.goBack();
    await expect(page, `${from} 에서 [뒤로]`).toHaveURL(/#\/weiz\/home$/);
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/#\/weiz\/home$/);
  }
  const card = page.getByTestId("denied");
  for (const bad of ["/#/weiz/mock/1/nonexistent", "/#/weiz/mock/abc"]) {
    await page.goto(bad);
    await expect(card, bad).toHaveAttribute("data-kind", "missing");
    await expect(card).toContainText("‘모의고사’에 그런 화면이 없습니다");
    await expect(page).toHaveURL(new RegExp(bad.replace("/#", "#").replace(/\//g, "\\/") + "$")); // 주소는 그대로
  }
  await card.getByRole("link", { name: "‘성적 입력’ 화면으로 가기" }).click();
  await expect(page).toHaveURL(/#\/weiz\/mock\/\d+\/input$/);
  const nav = page.getByRole("navigation", { name: "모의고사 화면" });
  const make = page.locator(".head").getByRole("button", { name: "+ 새 시험 만들기" });
  for (const scr of ["종합성적", "성적표", "성적 추이", "모의고사 설정", "성적 입력"]) {
    await nav.getByRole("link", { name: scr, exact: true }).click();
    await expect(page.locator(".head h1")).toHaveText(scr);
    // 성적 입력에는 보조 단추로 둔다(옛 사이트처럼 메뉴를 옮기지 않고 만들기, A17). 주 단추는 시험 목록에만
    await expect(make, scr).toHaveCount(scr === "성적 입력" ? 1 : 0);
    if (scr === "성적 입력") await expect(make).not.toHaveClass(/pri/);
  }
  await nav.getByRole("link", { name: "시험 목록", exact: true }).click();
  await expect(make).toHaveClass(/pri/);
});

test("입력: 학생 넣기 → 칸마다 자동 저장, 만점 초과 거절, 붙여넣기, 다른 분 입력이 화면에 반영", async ({ page, request }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "mk-ed@test.kr", "입력선생");
  await page.goto("/#/weiz/mock");
  await expect(page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "성적 입력", exact: true })).toHaveClass(/on/);
  await expect(page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "모의고사 설정", exact: true })).toBeVisible(); // 입력 권한도 설정을 엶(옛 사이트처럼)
  await page.getByRole("button", { name: "+ 학생 넣기" }).click();
  await expect(page.locator("dialog")).toContainText("모의가");
  await page.locator("dialog").getByText("모두 고르기").click();
  await page.locator("dialog").getByRole("button", { name: "5명 넣기" }).click();
  await expect(page.locator("table.mk tbody tr")).toHaveCount(5);
  const cell = (n: string, s: string, no: string) => page.getByLabel(`${n} ${s} ${no}번`);
  await cell("모의가", "수학", "1").fill("9"); await cell("모의가", "수학", "1").press("Enter");
  await expect(cell("모의나", "수학", "1")).toBeFocused(); // Enter = 아래 칸
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  // 만점 초과: 저장하지 않고 알림, 칸은 저장된 값(빈칸)으로
  await cell("모의나", "수학", "1").fill("11"); await cell("모의나", "수학", "1").blur();
  await expect(page.locator("#toasts")).toContainText("수학 1번: 만점(10) 초과. 저장하지 않았습니다.");
  await expect(cell("모의나", "수학", "1")).toHaveValue("");
  // 글자 · 음수도 까닭 글이 온전한 문장(틀88: "숫자가 아닙니다이라 …"로 깨지던 것)
  for (const [v, why] of [["7점", "숫자가 아닙니다"], ["-1", "음수입니다"]]) {
    await cell("모의나", "수학", "1").fill(v); await cell("모의나", "수학", "1").blur();
    await expect(page.locator("#toasts")).toContainText(`수학 1번: ${why}. 저장하지 않았습니다.`);
    if (process.env.SHOTS_DIR && v === "7점") await page.screenshot({ path: `${process.env.SHOTS_DIR}/mock_bad_score.png` });
    await expect(cell("모의나", "수학", "1")).toHaveValue("");
  }
  // 엑셀 붙여넣기: 모의나 수학 1번부터 3줄 × 4칸
  await cell("모의나", "수학", "1").focus();
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.setData("text/plain", "8\t7\t5\t4\n6\t6\t3\t2\n10\t10\t5\t5\n");
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator("#toasts")).toContainText("12칸을 붙여넣어");
  await expect(cell("모의라", "수학", "4")).toHaveValue("5");
  // 다른 분(관리)이 API 로 과학 칸을 넣으면 5초 안팎에 화면에 반영(내 칸은 그대로)
  const sh = await call(request, S.owner, "mockGet", { id: Number(page.url().split("/mock/")[1].split("/")[0]) });
  S.exam = sh.exam.id;
  const t = sh.takers.find((x: J) => x.name === "모의가");
  await call(request, S.owner, "mockCell", { id: S.exam, attempt_id: t.id, item_id: sh.items.sci[0].id, value: 7, from: null });
  await page.getByRole("tab", { name: "전체", exact: true }).click();
  await expect(cell("모의가", "과학", "1")).toHaveValue("7", { timeout: 15000 });
  await expect(cell("모의가", "수학", "1")).toHaveValue("9");
  await expect(page.locator("table.mk thead")).toContainText("대수");
  await shot(page, "52_모의_성적입력");
});

/** 서버 요청 중 action 이 이것인 것만 고르기 */
const isAction = (a: string) => (r: { method(): string; postDataJSON(): unknown }) => r.method() === "POST" && (r.postDataJSON() as J | null)?.action === a;
const valueOf = (page: Page, label: string) => page.evaluate((l) => (document.querySelector(`input[aria-label="${l}"]`) as HTMLInputElement | null)?.value ?? null, label);

test("검수 D: 다른 메뉴에 갔다 같은 시험으로 돌아와도 5초 새로 받기·함께 보는 중이 다시 돎", async ({ page, request }) => {
  test.setTimeout(90_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "mk-ed@test.kr", "입력선생");
  await page.goto(`/#/weiz/mock/${S.exam}/input`);
  await expect(page.getByLabel("모의마 수학 1번")).toBeVisible();
  await page.locator("nav.menu").getByText("홈").click();
  await expect(page.locator("table.mk")).toHaveCount(0);
  await page.waitForTimeout(6500); // 홈에 5초 넘게 머물면 그사이 5초 확인이 '모의고사 화면 아님'을 보고 멈춘다
  await page.goBack(); // 같은 시험으로 돌아옴
  await expect(page.getByLabel("모의마 수학 1번")).toBeVisible();
  const sh = await call(request, S.owner, "mockGet", { id: S.exam });
  const ma = sh.takers.find((x: J) => x.name === "모의마");
  await call(request, S.owner, "mockCell", { id: S.exam, attempt_id: ma.id, item_id: sh.items.math[0].id, value: 4, from: null });
  await call(request, S.owner, "mockRev", { id: S.exam, ping: true });
  await expect(page.getByLabel("모의마 수학 1번")).toHaveValue("4", { timeout: 15_000 });
  await expect(page.locator(".chip", { hasText: "함께 보는 중" })).toContainText("owner@test.kr", { timeout: 15_000 });
});

test("검수 E: 늦게 온 새로 받기 응답이 방금 저장한 값을 옛 값으로 덮지 않음", async ({ page, request }) => {
  test.setTimeout(90_000);
  await prepare(page);
  // 새로 받기(mockChanged — 바뀐 줄만 받기) 응답을 서버에서 받은 뒤 4초 늦게 화면에 넘긴다 → 그사이 화면에서 저장한 값보다 옛 내용
  await page.route((u) => u.href.endsWith("/api"), async (route) => {
    if (!isAction("mockChanged")(route.request())) return route.fallback();
    const res = await route.fetch();
    await new Promise((ok) => setTimeout(ok, 4000));
    await route.fulfill({ response: res });
  });
  await page.goto("/");
  await loginAs(page, "mk-ed@test.kr", "입력선생");
  await page.goto(`/#/weiz/mock/${S.exam}/input`);
  await expect(page.getByLabel("모의마 수학 1번")).toHaveValue("4", { timeout: 15_000 });
  // 다른 분이 칸을 바꿈 → 5초 확인이 새로 받기를 시작(응답은 4초 늦음) → 그사이 내가 다른 칸 저장
  const sh = await call(request, S.owner, "mockGet", { id: S.exam });
  const ma = sh.takers.find((x: J) => x.name === "모의마");
  await call(request, S.owner, "mockCell", { id: S.exam, attempt_id: ma.id, item_id: sh.items.math[1].id, value: 3, from: null });
  await page.waitForRequest((r) => isAction("mockChanged")(r), { timeout: 15_000 });
  await page.getByLabel("모의마 수학 3번").fill("2");
  await page.getByLabel("모의마 수학 3번").blur();
  await page.waitForResponse((r) => isAction("mockCell")(r.request()));
  // 늦은 응답이 도착하는 동안·뒤에도 내 칸은 한 번도 빈칸(옛 값)으로 돌아가지 않아야 함
  const seen = new Set<string | null>();
  for (let i = 0; i < 45; i++) { seen.add(await valueOf(page, "모의마 수학 3번")); await page.waitForTimeout(200); }
  expect([...seen]).toEqual(["2"]);
  await expect(page.getByLabel("모의마 수학 2번")).toHaveValue("3", { timeout: 15_000 }); // 다른 분 값도 결국 반영
  await expect(page.getByLabel("모의마 수학 3번")).toHaveValue("2");
});

test("검수 F: 연결이 끊겨도 쓴 값을 버리지 않고 보관했다가 다시 보냄, 붙여넣기는 남이 바꾼 칸을 덮지 않음", async ({ page, request }) => {
  test.setTimeout(90_000);
  await prepare(page);
  let down = false, quiet = false;
  await page.route((u) => u.href.endsWith("/api"), async (route) => {
    const r = route.request();
    if (down && isAction("mockCell")(r)) return route.abort("failed");
    if (quiet && isAction("mockRev")(r)) return route.abort("failed"); // 5초 확인을 잠시 멈춰 옛 화면을 만든다
    return route.fallback();
  });
  await page.goto("/");
  await loginAs(page, "mk-ed@test.kr", "입력선생");
  await page.goto(`/#/weiz/mock/${S.exam}/input`);
  await page.getByRole("tab", { name: "전체", exact: true }).click();
  await expect(page.getByLabel("모의마 과학 1번")).toBeVisible();
  down = true;
  await page.getByLabel("모의마 과학 1번").fill("5");
  await page.getByLabel("모의마 과학 1번").blur();
  await expect(page.locator("#toasts")).toContainText("연결되면 다시 보냅니다");
  await expect(page.locator(".hsave .savest")).toHaveAttribute("title", /저장 실패 1칸/);
  await expect(page.getByLabel("모의마 과학 1번")).toHaveValue("5");
  await expect(page.getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" })).toBeVisible();
  await expectBad(page.getByLabel("모의마 과학 1번")); // 보관 중인 칸
  down = false; // 연결이 돌아오면 5초 안팎에 다시 보냄
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 15_000 });
  const sh = await call(request, S.owner, "mockGet", { id: S.exam });
  const ma = sh.takers.find((x: J) => x.name === "모의마");
  expect(ma.s[0]).toBe(5);
  await expect(page.getByLabel("모의마 과학 1번")).toHaveValue("5");
  // 붙여넣기 충돌: 화면이 옛 값을 보는 동안 다른 분이 모의마 과학 2번을 바꿈 → 붙여넣기는 아무것도 넣지 않고 알림
  quiet = true;
  await page.waitForTimeout(500);
  await call(request, S.owner, "mockCell", { id: S.exam, attempt_id: ma.id, item_id: sh.items.sci[1].id, value: 7, from: null });
  await page.getByLabel("모의마 과학 1번").focus();
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.setData("text/plain", "1\t1\n");
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  // 이미 값이 있는 칸을 바꾸는 붙여넣기는 저장 전에 확인 창(모의고사 걷기 12-22 · 총괄 결정 1) → [계속]
  await page.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" }).getByRole("button", { name: "계속" }).click();
  await expect(page.locator("#toasts")).toContainText("그사이 다른 분이 바꾼 칸이 1개");
  await expect(page.getByLabel("모의마 과학 2번")).toHaveValue("7"); // 새로 받아 다른 분 값을 보여 줌
  await expect(page.getByLabel("모의마 과학 1번")).toHaveValue("5"); // 붙여넣기 값은 안 들어감
  quiet = false;
  await shot(page, "56_모의_연결끊김뒤_다시보냄_붙여넣기충돌");
});

test("확인 검수 1·2: 보관 칸은 다른 시험으로 옮겨도 마저 보내고, 로그아웃·다른 분 로그인 때는 보내지 않고 비우며, 서버 오류는 3번 뒤 멈춤 · 잘린 글자는 툴팁", async ({ page, request }) => {
  test.setTimeout(120_000);
  await prepare(page);
  let mode: "" | "down" | "500" = "";
  await page.route((u) => u.href.endsWith("/api"), async (route) => {
    if (!isAction("mockCell")(route.request())) return route.fallback();
    if (mode === "down") return route.abort("failed");
    if (mode === "500") return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "서버 오류가 발생했습니다.", code: "server" }) });
    return route.fallback();
  });
  await page.goto("/");
  await loginAs(page, "mk-ed@test.kr", "입력선생");
  await page.goto(`/#/weiz/mock/${S.exam}/input`);
  await page.getByRole("tab", { name: "전체", exact: true }).click();
  // 2: 칸 너비를 고정해 잘릴 수 있는 이름·센터 칸에 전체 글자 툴팁
  await expect(page.locator("table.mk tbody td[title='청라']").first()).toBeVisible();
  await expect(page.locator("table.mk tbody td[title='모의마']")).toHaveCount(1);
  const val = async (n: string, sb: "m" | "s", i: number, id = S.exam) => (await call(request, S.owner, "mockGet", { id })).takers.find((x: J) => x.name === n)[sb][i];
  // ① 서버 오류(500)는 3번까지만 저절로 다시 보내고 멈춰 알림. 값은 버리지 않고 화면·보관에 남겨 [다시 시도]를 기다린다
  //    (PR #80 검수 R-3: 예전엔 버리고 '저장됨'으로 보였다)
  mode = "500";
  await page.getByLabel("모의다 과학 1번").fill("3");
  await page.getByLabel("모의다 과학 1번").blur();
  await expect(page.locator(".hsave .savest")).toHaveAttribute("title", /저장 실패 1칸/);
  await expect(page.locator("#toasts")).toContainText("서버 오류로 3번 실패해 아직 저장하지 못했습니다", { timeout: 20_000 });
  await expect(page.locator(".hsave .savest")).toHaveAttribute("title", /저장 못 한 칸 1개 · 서버 오류/);
  await expect(page.locator(".hsave .savest")).toHaveText("저장 안 됨");
  await expect(page.getByLabel("모의다 과학 1번")).toHaveValue("3");
  expect(await val("모의다", "s", 0)).toBe(null);
  mode = "";
  await page.getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" }).click();
  await expect.poll(() => val("모의다", "s", 0)).toBe(3);
  await expect(page.getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" })).toHaveCount(0);
  // ② 연결이 끊긴 채 다른 시험으로 옮겨도 보관한 시험 번호로 마저 보냄
  mode = "down";
  await page.getByLabel("모의다 과학 2번").fill("4");
  await page.getByLabel("모의다 과학 2번").blur();
  await expect(page.locator(".hsave .savest")).toHaveAttribute("title", /저장 실패 1칸/);
  await expect(page.locator(".hsave .savest")).toHaveAttribute("title", /이 탭을 닫거나 새로 고치면 사라집니다/); // 보관은 메모리뿐이라 탭을 닫으면 사라짐을 알림(PR #80 고침 확인 검수 F-4)
  const other = (await call(request, S.owner, "mockCreate", { school_year: 2028, round: 9, title: "옮겨 갈 시험" })).id;
  await page.goto(`/#/weiz/mock/${other}/input`);
  await expect(page.locator(".main")).toContainText("옮겨 갈 시험");
  mode = "";
  await expect.poll(() => val("모의다", "s", 1), { timeout: 15_000 }).toBe(4);
  // ③ 연결이 끊긴 채 로그아웃 → 다른 분(원장) 로그인: 앞 사람 칸은 보내지 않고 비움
  await page.goto(`/#/weiz/mock/${S.exam}/input`);
  await page.getByRole("tab", { name: "전체", exact: true }).click();
  mode = "down";
  await page.getByLabel("모의다 과학 2번").fill("6");
  await page.getByLabel("모의다 과학 2번").blur();
  await expect(page.locator(".hsave .savest")).toHaveAttribute("title", /저장 실패 1칸/);
  await page.getByRole("button", { name: "내 계정" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.locator("#toasts")).toContainText("로그인이 바뀌어 보내지 못한 모의고사 칸 1개를 버렸습니다");
  mode = "";
  await loginAs(page, "owner@test.kr", "원장");
  await page.waitForTimeout(7000); // 5초 다시 보내기가 돌았을 시간
  expect(await val("모의다", "s", 1)).toBe(4); // 앞 사람 값(6)이 원장 이름으로 저장되지 않음
  const lg = (await call(request, S.owner, "mockLog", { id: S.exam })).rows as J[];
  expect(lg.some((r) => r.who === "모의다" && r.subject === "과학" && r.no === "2" && r.after === 6)).toBe(false);
});

test("종합성적·순위별 정리: 계산 파일 결과, 백분위 설명, 과거 자료는 조건 줄 '과거 자료 보기'를 켤 때만", async ({ page }) => {
  // 보존용 기록(다른 센터 과거 응시자) 하나: 석차 계산에는 들어가고 화면에는 켤 때만
  sql(`insert into org.centers (workspace_id, name, kind) values ('weiz', '대치', 'past');
       insert into assess.attempts (assessment_id, center_id, taker_name) values (${S.exam}, (select id from org.centers where name = '대치'), '옛응시자');`);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "mk-vw@test.kr", "열람선생");
  await page.goto(`/#/weiz/mock/${S.exam}/input`);
  await expect(page.getByLabel("모의가 수학 1번")).toBeDisabled(); // 열람은 칸이 잠김
  await page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "종합성적", exact: true }).click();
  const tb = page.locator("table.res tbody");
  await expect(tb.locator("tr")).toHaveCount(5);
  await expect(tb).not.toContainText("보존용");
  // 모의라: 수학 10+10+5+5 = 30 → 수학 계 1등
  await expect(tb.locator("tr", { hasText: "모의라" })).toContainText("30.0");
  await expect(page.locator(".main")).toContainText("백분위는 석차 ÷ 응시자 수");
  await page.getByRole("button", { name: "구간별 환산 평균" }).click(); // 표 위 카드에서 창으로(총괄 12-25)
  await expect(page.locator("dialog[open]", { hasText: "백분위 구간별 환산 점수 평균" }).locator("tbody tr")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await shot(page, "53_모의_종합성적");
  await page.getByRole("checkbox", { name: "과거 자료 보기" }).click();
  await expect(tb.locator("tr")).toHaveCount(6);
  await expect(tb).toContainText("대치");
  await expect(tb).not.toContainText("옛응시자"); // 열람에게는 옛 이름을 보내지 않음
  await page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "순위별 정리", exact: true }).click();
  await page.getByLabel("기준").selectOption("mt");
  await expect(page.locator("table.res tbody tr").first()).toContainText("모의라");
  await shot(page, "54_모의_순위별정리");
});

test("문서 61: 모의고사는 성적 › 모의고사 한 곳에서만 입력 — 모의고사 설정에 실전특강 연결이 없고, 수업 평가 대시보드 학생 상세에서 읽기만", async ({ page, request }) => {
  const o = S.owner;
  await call(request, o, "classSetup", { kind: "course", name: "2028 영재학교반" });
  const c = (await call(request, o, "classMeta")).courses[0].id;
  await call(request, o, "classSetup", { kind: "term", course_id: c, name: "[시험] 11월", starts_on: "2026-11-01", ends_on: "2026-11-30" });
  await call(request, o, "classSetup", { kind: "subject", course_id: c, name: "대수", category: "수학" });
  await call(request, o, "classSetup", { kind: "class", course_id: c, name: "W1반" });
  const m = await call(request, o, "classMeta");
  const term = m.terms[0].id, cls = m.classes[0].id, sub = m.subjects[0].id;
  const ss = await call(request, o, "sessionSave", { term_id: term, on_date: "2026-11-07", start_t: "09:00", end_t: "12:00", mock: true, week_label: "11월 1주", cells: [{ class_id: cls, subject_id: sub }] });
  await call(request, o, "rosterAdd", { course_id: c, student_ids: [S.모의가, S.모의라] });
  for (const n of ["모의가", "모의라"]) {
    const r = (await call(request, o, "rosterList", { course_id: c })).rows.find((x: J) => x.student_id === S[n]);
    await call(request, o, "rosterSave", { course_id: c, student_id: S[n], ver: r.ver, class_id: cls });
    await call(request, o, "recordSave", { session_id: ss.sessions[0].id, class_id: cls, student_id: S[n], field: "test", value: 80 });
  }
  // 평가만 볼 수 있는 선생님(성적·모의고사 권한 없음)
  await token(request, "mk-wk@test.kr");
  await call(request, o, "userSave", { email: "mk-wk@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "viewer" }, { workspace_id: "weiz", area: "class", role: "viewer" }] });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/mock/${S.exam}/settings`);
  await expect(page.locator(".card", { has: page.locator("h3", { hasText: "모의 종합 반영" }) })).toContainText("여기(모의고사)에서만 넣습니다");
  await expect(page.getByLabel("실전특강 모의 회차")).toHaveCount(0);
  await expect(page.locator(".chip", { hasText: "실전특강 연결" })).toHaveCount(0);
  // 주간 기록에는 모의고사 칸이 없다(짜임 글 3절 — 모의고사 점수는 모의고사에서만 넣음). 옛 성적 입력 화면의 모의 칸 확인은 뺌
  // 평가 대시보드 학생 상세: 그 학생의 모의고사(성적 › 모의고사 종합성적과 같은 숫자), 출처·바로가기
  await page.goto(`/#/weiz/class/${term}/dash/${cls}/${S.모의라}`);
  const card = page.locator(".mr", { hasText: "와이즈만 모의고사" });
  await expect(card).toContainText("모의고사에서 입력 · 여기서는 보기만");
  const row = card.locator("tbody tr", { hasText: "2028학년도 1차" });
  await expect(row).toContainText("30.0"); // 모의라 수학 10+10+5+5
  await expect(row).toContainText(/\d+ \/ \d+명/);
  await shot(page, "55_수업_평가대시보드_모의고사_읽기");
  await row.getByRole("link", { name: /종합성적 열기/ }).click();
  await expect(page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "종합성적", exact: true })).toHaveClass(/on/);
  // 성적·모의고사 권한이 없으면 칸 자체가 없음(점수를 보내지 않음)
  await page.getByRole("button", { name: "내 계정" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible();
  await loginAs(page, "mk-wk@test.kr", "평가선생");
  await page.goto(`/#/weiz/class/${term}/dash/${cls}/${S.모의라}`);
  await expect(page.locator(".main")).toContainText("모의라");
  await expect(page.locator(".mr", { hasText: "와이즈만 모의고사" })).toHaveCount(0);
});
