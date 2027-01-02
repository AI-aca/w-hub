// 5-B 화면 시험: 성적 › 내신 › 성적 입력 — 새 줄(학교·학년·명부 학생) · 칸 자동 저장 · 점수 검사 · 고등 열 · 다른 분 입력 반영(5초)·함께 보는 중 ·
// 충돌 창(내 값/그대로) · 검수 D(다른 메뉴 다녀와도 새로 받기) · 검수 E(늦게 온 응답이 방금 저장한 값을 덮지 않음) · 검수 F(연결 끊김 보관·다시 보냄) ·
// 확인 검수 1(로그아웃 뒤 남의 이름으로 저장 안 함) · 붙여넣기(전부 아니면 없음) · 삭제·변경 기록·되살리기 · 명부에 새 학생 · 열람은 읽기만.
// scores_naesin 영역은 운영에서 꺼져 있고(ready=false) 이 시험에서만 켠다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { conflictLook } from "./conflict_kit";
import { okIfAsked } from "./ask_ok";
import { expectBad, loginAs, prepare, resetDb } from "./fixtures";
import { naesinYear } from "./naesin_year";
import { tableBoxLayer } from "./more_layer";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = naesinYear; // 화면이 처음 여는 학년도(3월에 넘어감)
async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const isAction = (a: string) => (r: { method(): string; postDataJSON(): unknown }) => r.method() === "POST" && (r.postDataJSON() as J | null)?.action === a;
const rows = async (rq: APIRequestContext) => (await call(rq, S.owner, "naesinExamGet", { id: S.exam })).rows as J[];
const rowOf = async (rq: APIRequestContext, name: string) => (await rows(rq)).find((r) => r.name === name)!;
const scoreOf = async (rq: APIRequestContext, name: string) => (await rowOf(rq, name))?.score ?? null;
/** 열람 계정은 메뉴 첫 화면이 성적 통계라(둘러보기 D1) 입력 화면 주소로 연다 */
async function open(page: Page, email: string, name: string, path = "/#/weiz/naesin") {
  await page.goto("/");
  await loginAs(page, email, name);
  await page.goto(path);
  await expect(page.getByLabel("학년도")).toBeVisible(); // 처음 목록을 받은 뒤(센터가 둘 이상이면 고르기가 생김)
  const c = page.getByLabel("센터");
  if (await c.count()) await c.selectOption({ label: "송도" });
  await expect(page.locator(".main h1")).toHaveText("성적 입력"); // 제목 = 화면 이름(시험·과목은 조건 줄)
  await expect.poll(() => decodeURIComponent(page.url())).toMatch(/[?&]s=수학/);
}
async function pickName(page: Page, input: ReturnType<Page["getByLabel"]>, name: string) {
  await input.fill(name);
  await page.getByRole("option", { name: new RegExp(`^${name}`) }).first().click();
}

test("준비: 내신 영역 켜기(시험에서만)·계정(입력+명부 입력·입력·열람)·과목·학교·명부 학생", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'scores_naesin'`);
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  S.c = Object.fromEntries(centers.map((c) => [`${c.workspace_id}:${c.name}`, c.id]));
  for (const [e, ms] of [
    ["ni-ed1@test.kr", [{ workspace_id: "weiz", area: "scores_naesin", role: "editor" }, { workspace_id: "weiz", area: "students", role: "editor", center_ids: [S.c["weiz:송도"]] }]],
    ["ni-ed2@test.kr", [{ workspace_id: "weiz", area: "scores_naesin", role: "editor" }]],
    ["ni-vw@test.kr", [{ workspace_id: "weiz", area: "scores_naesin", role: "viewer" }]],
  ] as [string, J[]][]) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: ms });
  }
  S.ed2 = await token(request, "ni-ed2@test.kr", "입력선생2");
  await call(request, S.owner, "naesinSubjectSave", { center_id: S.c["weiz:송도"], name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.c["weiz:송도"]}, '소라중', '중'), ('weiz', ${S.c["weiz:송도"]}, '소라고', '고')`);
  for (const [n, sc, ey] of [["입력가", "소라중", year - 1], ["입력나", "소라중", year - 1], ["입력라", "소라고", null]] as [string, string, number | null][]) {
    await call(request, S.owner, "studentSave", { name: n, center_id: S.c["weiz:송도"], school_name: sc, entry_year: ey });
  }
});

test("입력: 빈 시험에 새 줄 → 학교·학년·명부 학생 고르면 저장, 칸 자동 저장, 점수 검사, 고등 열", async ({ page, request }) => {
  await prepare(page);
  await open(page, "ni-ed1@test.kr", "입력선생1");
  await expect(page.locator(".main")).toContainText("이 시험에 입력된 성적이 없습니다");
  await expect(page.getByLabel("새 줄 학교")).toHaveCount(5);
  await page.getByLabel("새 줄 학교").first().selectOption({ label: "소라중" });
  await page.getByLabel("새 줄 학년").first().selectOption("2");
  await pickName(page, page.getByLabel("새 줄 이름").first(), "입력가");
  await expect(page.getByLabel("소라중 중2 입력가 점수")).toBeVisible();
  S.exam = (await call(request, S.owner, "naesinExamList", { center_id: S.c["weiz:송도"], school_year: year })).exams[0].id;
  await page.getByLabel("소라중 중2 입력가 점수").fill("95");
  await page.getByLabel("소라중 중2 입력가 점수").blur();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await expect.poll(() => scoreOf(request, "입력가")).toBe(95);
  await expect(page.getByRole("table", { name: "내신 성적" })).toContainText("90점대");
  // 틀린 점수는 저장하지 않음 — 쓴 값은 빨간 칸에 그대로, 줄 아래에 까닭(화면에 까닭이 보이면 같은 알림은 겹치지 않음 — dlgerr.ts), 머리는 '저장 안 됨'(누르면 그 칸으로 — 총괄 결정 12-25)
  await page.getByLabel("소라중 중2 입력가 점수").fill("101");
  await page.getByLabel("소라중 중2 입력가 점수").blur();
  const cell = page.getByLabel("소라중 중2 입력가 점수"), why = page.locator("tr.row-note.bad"), st = page.locator(".hsave .savest");
  await expect(cell).toHaveValue("101");
  await expect(why).toContainText('저장 안 됨 · 입력가 점수 "101": 점수는 0~100 사이 숫자(소수 첫째 자리까지)만 입력할 수 있습니다. 저장된 점수는 95 그대로입니다.');
  await expect(st).toHaveText("저장 안 됨");
  expect(await scoreOf(request, "입력가")).toBe(95);
  await shot(page, "내신_틀린점수_남음");
  await expect(page.locator("tbody tr", { has: cell })).toContainText("90점대"); // 점수 범위는 저장된 점수(95) 것 — 전에 101 이면 만점으로 보임
  await st.click();
  await expect(cell).toBeFocused();
  await expectBad(cell);
  await cell.fill("95"); // 저장된 값으로 되돌려도 빨강이 걷힘
  await cell.blur();
  await expect(why).toHaveCount(0);
  await expect(st).toHaveText("저장됨");
  await cell.fill("abc");
  await cell.blur();
  await expect(why).toContainText('"abc"');
  await cell.fill("95.5"); // 맞는 값을 쓰면 저장되고 걷힘
  await cell.blur();
  await expect(why).toHaveCount(0);
  await expect.poll(() => scoreOf(request, "입력가")).toBe(95.5);
  await cell.fill("95");
  await cell.blur();
  await expect.poll(() => scoreOf(request, "입력가")).toBe(95);
  // 점수를 먼저 쓰고 이름을 고르면 같이 저장(명부 입학연도로 학년 자동)
  await page.getByLabel("새 줄 학교").first().selectOption({ label: "소라중" });
  await page.getByLabel("새 줄 점수").first().fill("88");
  await pickName(page, page.getByLabel("새 줄 이름").first(), "입력나");
  await expect(page.getByLabel("소라중 중2 입력나 점수")).toHaveValue("88");
  // 고등: 상세 과목·성취도·등급 열
  await page.getByLabel("새 줄 학교").first().selectOption({ label: "소라고" });
  await page.getByLabel("새 줄 학년").first().selectOption("1");
  await pickName(page, page.getByLabel("새 줄 이름").first(), "입력라");
  // 중·고 줄이 같이 있으면 표가 중학교 · 고등학교 두 덩이(항목 117 총괄 12-19) — 고등 열은 고등학교 표에만
  await expect(page.getByRole("table", { name: "내신 성적 고등학교" }).locator("thead")).toContainText("상세 과목");
  await expect(page.getByRole("table", { name: "내신 성적 중학교" }).locator("thead")).not.toContainText("상세 과목");
  await page.getByLabel("소라고 고1 입력라 상세 과목").fill("수학Ⅰ");
  await page.getByLabel("소라고 고1 입력라 상세 과목").blur();
  await expect.poll(async () => (await rowOf(request, "입력라")).detail_subject).toBe("수학Ⅰ");
  expect((await rowOf(request, "입력가")).by_name).toBe("입력선생1");
  await shot(page, "67_내신입력_새줄_자동저장_고등열");
});

// fix/live-value-117: 새 줄 칸은 배열 순서대로 다시 쓰인다 — 새 줄 하나를 ✕로 지우면 그 줄에 쓰던 글이 다음 새 줄 칸에 남아 보였다(값은 빈칸).
//   칸 값 묶음을 live 로 바꿔 화면 칸이 늘 값과 같게
test("새 줄 ✕: 지운 줄에 쓰던 글이 다음 새 줄 칸에 남지 않음", async ({ page }) => {
  await prepare(page);
  await open(page, "ni-ed1@test.kr", "입력선생1");
  // 줄 넣기는 머리의 주된 단추 [+ 줄 추가] → 1 · 5 · 10줄 고르기(항목 117 E — 표 아래 [+ 5줄] 단추 대신)
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: "5줄" }).click();
  const memo = page.getByLabel("새 줄 비고");
  await expect(memo.first()).toBeVisible();
  const n = await memo.count();
  expect(n, "새 줄이 둘 이상").toBeGreaterThan(1);
  await memo.first().fill("가상 지울 비고");
  await page.getByRole("button", { name: "새 줄 삭제" }).first().click();
  await expect(memo).toHaveCount(n - 1);
  await expect(memo.first()).toHaveValue("");
});

test("다른 분 입력이 5초 안팎에 반영·함께 보는 중, 충돌 창(내 값으로 바꾸기 / 그대로 두기)", async ({ page, request }) => {
  test.setTimeout(90_000);
  await prepare(page);
  let quiet = false;
  await page.route((u) => u.href.endsWith("/api"), (route) => (quiet && isAction("naesinRev")(route.request()) ? route.abort("failed") : route.fallback()));
  await open(page, "ni-ed1@test.kr", "입력선생1");
  await expect(page.getByLabel("소라중 중2 입력나 점수")).toHaveValue("88"); // 처음 받기가 끝난 뒤에 다른 분이 바꿈(느린 서버에서도)
  const na = await rowOf(request, "입력나");
  await call(request, S.ed2, "naesinPing", { id: S.exam });
  await call(request, S.ed2, "naesinCell", { id: S.exam, attempt_id: na.id, field: "score", value: "77", from: 88 });
  await expect(page.getByLabel("소라중 중2 입력나 점수")).toHaveValue("77", { timeout: 10_000 });
  await expect(page.getByTestId("naesin-fresh")).toContainText("다른 분이 입력한 내용을 반영했습니다");
  await expect(page.locator(".main .hcount")).toContainText("입력선생2", { timeout: 20_000 }); // 함께 보는 중은 머리 건수 자리(.hcount, 항목 117 B)
  // 충돌: 화면이 옛 값을 보는 동안 다른 분이 같은 칸을 바꿈
  quiet = true;
  const ga = await rowOf(request, "입력가");
  await call(request, S.ed2, "naesinCell", { id: S.exam, attempt_id: ga.id, field: "score", value: "90", from: 95 });
  await page.getByLabel("소라중 중2 입력가 점수").fill("93");
  await page.getByLabel("소라중 중2 입력가 점수").blur();
  const dlg = page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" });
  await expect(dlg).toContainText("다른 분이 넣은 값: 90");
  await shot(page, "68_내신입력_충돌창");
  await dlg.getByRole("button", { name: "내 값(93)으로 바꾸기" }).click();
  await expect.poll(() => scoreOf(request, "입력가")).toBe(93);
  await call(request, S.ed2, "naesinCell", { id: S.exam, attempt_id: ga.id, field: "score", value: "80", from: 93 });
  await page.getByLabel("소라중 중2 입력가 점수").fill("85");
  await page.getByLabel("소라중 중2 입력가 점수").blur();
  await page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" }).getByRole("button", { name: "다른 분 값(80) 그대로 두기" }).click();
  await expect(page.getByLabel("소라중 중2 입력가 점수")).toHaveValue("80");
  expect(await scoreOf(request, "입력가")).toBe(80);
  quiet = false;
});

// 단추를 누르지 않고 창을 닫으면(✕ · Esc) 답이 없는 것으로 남아, 차례를 기다리는 뒤 창이 하나도 뜨지 않았다
test("충돌 창을 ✕ · Esc 로 닫으면 '그대로 두기'와 같고 다음 창도 뜸 · 합치기 창을 닫으면 점수를 덮지 않고 쓰던 줄이 남음", async ({ page, request }) => {
  test.setTimeout(90_000);
  const st = await call(request, S.owner, "studentSave", { name: "입력마", center_id: (await call(request, S.owner, "naesinExamGet", { id: S.exam })).exam.center_id, school_name: "소라중", entry_year: year - 1 });
  await prepare(page);
  await page.route((u) => u.href.endsWith("/api"), (route) => (isAction("naesinRev")(route.request()) ? route.abort("failed") : route.fallback())); // 화면은 옛 값을 본다
  await open(page, "ni-ed1@test.kr", "입력선생1");
  const box = page.getByLabel("소라중 중2 입력가 점수"), dlg = page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" });
  await expect(box).toHaveValue(/\d/);
  const ga = await rowOf(request, "입력가"), first = Number(ga.score);
  let from = first;
  for (const [how, other, mine] of [["x", 71, 61], ["esc", 72, 62], ["button", 73, 63]] as [string, number, number][]) {
    await call(request, S.ed2, "naesinCell", { id: S.exam, attempt_id: ga.id, field: "score", value: String(other), from });
    await box.fill(String(mine));
    await box.blur();
    await expect(dlg, `${how}: 창이 뜸`).toContainText(`다른 분이 넣은 값: ${other}`);
    await conflictLook(page, dlg);
    if (how === "x") await dlg.getByRole("button", { name: "닫기", exact: true }).click();
    else if (how === "esc") await page.keyboard.press("Escape");
    else await dlg.getByRole("button", { name: `내 값(${mine})으로 바꾸기` }).click();
    await expect(dlg).toHaveCount(0);
    await expect(page.locator("#toasts .toast.bad:not(.out)"), "고른 뒤에도 알림이 남지 않음").toHaveCount(0);
    from = how === "button" ? mine : other;
    await expect(box).toHaveValue(String(from));
    await expect.poll(() => scoreOf(request, "입력가")).toBe(from);
  }
  // 합치기 창: 다른 분이 먼저 넣은 학생을 새 줄로 넣다가 창을 닫음
  const ex = (await call(request, S.ed2, "naesinRowAdd", { id: S.exam, school_id: ga.school_id, grade_at: "중2", student_id: st.id, score: "81" })).row as J;
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: "1줄", exact: true }).click();
  await page.getByLabel("새 줄 학교").first().selectOption({ label: "소라중" });
  await page.getByLabel("새 줄 점수").first().fill("70");
  await pickName(page, page.getByLabel("새 줄 이름").first(), "입력마");
  const merge = page.getByRole("dialog", { name: "이미 입력된 학생입니다" });
  await merge.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(merge).toHaveCount(0);
  await expect.poll(() => page.getByLabel("새 줄 점수").evaluateAll((es) => es.map((e) => (e as HTMLInputElement).value)), "쓰던 점수가 새 줄에 남음").toContain("70");
  expect(await scoreOf(request, "입력마"), "합치지 않음").toBe(81);
  await call(request, S.owner, "naesinRowDelete", { id: S.exam, attempt_id: ex.id });
  await call(request, S.ed2, "naesinCell", { id: S.exam, attempt_id: ga.id, field: "score", value: String(first), from }); // 뒤 시험을 위해 처음 값으로
});

test("검수 D: 다른 메뉴에 갔다 돌아와도 5초 새로 받기가 다시 돎", async ({ page, request }) => {
  test.setTimeout(60_000);
  await prepare(page);
  await open(page, "ni-ed1@test.kr", "입력선생1");
  await page.goto("/#/weiz/home");
  await page.waitForTimeout(6500); // 5초 확인이 화면을 떠나 멈출 시간
  await page.goto("/#/weiz/naesin");
  await expect(page.getByLabel("소라중 중2 입력나 점수")).toBeVisible();
  const na = await rowOf(request, "입력나");
  await call(request, S.ed2, "naesinCell", { id: S.exam, attempt_id: na.id, field: "score", value: "66", from: na.score });
  await expect(page.getByLabel("소라중 중2 입력나 점수")).toHaveValue("66", { timeout: 10_000 });
});

test("검수 E: 늦게 온 '바뀐 줄' 응답이 방금 저장한 값을 옛 값으로 덮지 않음", async ({ page, request }) => {
  test.setTimeout(60_000);
  await prepare(page);
  await page.route((u) => u.href.endsWith("/api"), async (route) => {
    if (isAction("naesinChanged")(route.request()) || isAction("naesinExamGet")(route.request())) {
      const res = await route.fetch(); // 요청은 바로 보내고(옛 값을 읽음) 응답만 4초 늦춤
      await new Promise((ok) => setTimeout(ok, 4000));
      return route.fulfill({ response: res });
    }
    return route.fallback();
  });
  await open(page, "ni-ed1@test.kr", "입력선생1");
  await expect(page.getByLabel("소라중 중2 입력가 점수")).toBeVisible(); // 처음 받기(4초 늦음)가 끝남
  const ga = await rowOf(request, "입력가"), ra = await rowOf(request, "입력라");
  await call(request, S.ed2, "naesinCell", { id: S.exam, attempt_id: ra.id, field: "memo", value: "다른 분", from: ra.memo });
  await call(request, S.ed2, "naesinCell", { id: S.exam, attempt_id: ga.id, field: "memo", value: "같은 줄", from: ga.memo });
  await page.waitForRequest((r) => isAction("naesinChanged")(r), { timeout: 15_000 }); // 5초 확인이 바뀐 줄을 요청 — 서버는 옛 점수를 읽고 응답만 4초 늦게 옴
  await page.waitForTimeout(300);
  await page.getByLabel("소라중 중2 입력가 점수").fill("70");
  await page.getByLabel("소라중 중2 입력가 점수").blur();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  const seen = new Set<string>();
  for (let i = 0; i < 45; i++) { seen.add(await page.getByLabel("소라중 중2 입력가 점수").inputValue()); await page.waitForTimeout(200); }
  expect([...seen]).toEqual(["70"]);
  expect(await scoreOf(request, "입력가")).toBe(70);
  await expect(page.getByLabel("소라중 중2 입력가 비고")).toHaveValue("같은 줄", { timeout: 10_000 });
  await page.unrouteAll({ behavior: "ignoreErrors" }); // 4초 늦춘 응답이 페이지를 닫는 중에 남아 오류가 나지 않게(PR #288 CI)
});

test("검수 F·확인 검수 1: 연결이 끊겨도 보관했다가 다시 보냄, 로그아웃하면 보내지 않고 비움(남의 이름으로 저장 안 함)", async ({ page, request }) => {
  test.setTimeout(90_000);
  await prepare(page);
  let down = false;
  await page.route((u) => u.href.endsWith("/api"), (route) => (down && isAction("naesinCell")(route.request()) ? route.abort("failed") : route.fallback()));
  await open(page, "ni-ed1@test.kr", "입력선생1");
  down = true;
  await page.getByLabel("소라중 중2 입력가 점수").fill("71");
  await page.getByLabel("소라중 중2 입력가 점수").blur();
  await expect(page.locator("#toasts")).toContainText("연결되면 다시 보냅니다");
  await expect(page.locator(".hsave .savest")).toHaveAttribute("title", /저장 실패 1칸/);
  await expect(page.locator(".hsave .savest")).toHaveAttribute("title", /이 탭을 닫거나 새로 고치면 사라집니다/); // 보관은 메모리뿐이라 탭을 닫으면 사라짐을 알림(PR #80 고침 확인 검수 F-4)
  await expect(page.getByLabel("소라중 중2 입력가 점수")).toHaveValue("71");
  await expectBad(page.getByLabel("소라중 중2 입력가 점수")); // 보내지 못해 보관 중인 칸
  await shot(page, "69_내신입력_연결끊김_보관");
  down = false;
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", { timeout: 15_000 });
  expect(await scoreOf(request, "입력가")).toBe(71);
  down = true;
  await page.getByLabel("소라중 중2 입력가 점수").fill("72");
  await page.getByLabel("소라중 중2 입력가 점수").blur();
  await expect(page.locator(".hsave .savest")).toHaveAttribute("title", /저장 실패 1칸/);
  await page.getByRole("button", { name: "내 계정" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  const ask = page.getByRole("dialog", { name: "로그아웃할까요?" }); // 버리기 전에 묻는다(틀120)
  await expect(ask).toContainText(/보내지 못한 내신 성적 칸이 1개 있습니다: .*입력가.*72/);
  // 로그아웃은 화면을 새로 부른다 — 그 전에 로그인 단추를 누르면 누름이 끊겨 흔들린다
  await Promise.all([page.waitForEvent("load"), ask.getByRole("button", { name: "버리고 로그아웃" }).click()]);
  down = false;
  await loginAs(page, "owner@test.kr", "원장");
  await page.waitForTimeout(7000);
  expect(await scoreOf(request, "입력가")).toBe(71); // 앞 사람 값(72)이 원장 이름으로 저장되지 않음
});

test("붙여넣기: 여러 줄 점수, 틀린 칸이 하나라도 있으면 아무것도 넣지 않음", async ({ page, request }) => {
  await prepare(page);
  await open(page, "ni-ed1@test.kr", "입력선생1");
  const pasteAt = async (label: string, text: string) => {
    await page.getByLabel(label).focus();
    await page.evaluate((t) => {
      const dt = new DataTransfer(); dt.setData("text/plain", t);
      document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, text);
    await okIfAsked(page, "이미 값이 있는 칸을 바꿉니다", "계속", 2000); // 값이 있던 칸이면 확인 창(총괄 12-27)
  };
  await pasteAt("소라중 중2 입력가 점수", "81\n82\n");
  await expect(page.getByLabel("소라중 중2 입력나 점수")).toHaveValue("82");
  expect([await scoreOf(request, "입력가"), await scoreOf(request, "입력나")]).toEqual([81, 82]);
  await pasteAt("소라중 중2 입력가 점수", "50\n101\n");
  await expect(page.locator("#toasts")).toContainText("틀린 칸이 1개");
  expect([await scoreOf(request, "입력가"), await scoreOf(request, "입력나")]).toEqual([81, 82]);
});

test("작업공간을 옮기는 순간: 앞 시험의 신호가 새 작업공간으로 가지 않고(404 없음), 답을 기다리던 붙여넣기도 제 시험에 저장됨(값이 든 칸을 바꾸는 것이면 묻지 않고 넣지 않았다고 알림)", async ({ page, request }) => {
  test.setTimeout(60_000);
  await prepare(page);
  const bad: string[] = [];
  page.on("response", (r) => { const a = r.url().endsWith("/api") ? (r.request().postDataJSON() as J | null)?.action as string | undefined : ""; if (a?.startsWith("naesin") && r.status() >= 400) bad.push(`${a} ${r.status()}`); });
  await open(page, "owner@test.kr", "원장");
  const cell = page.getByLabel("소라중 중2 입력가 점수");
  await expect(cell).toHaveValue("81");
  let slow = "naesinExamGet";
  await page.route((u) => u.href.endsWith("/api"), async (route) => {
    if (!isAction(slow)(route.request())) return route.fallback();
    const res = await route.fetch(); // 요청은 바로 보내고 답만 늦춤
    await new Promise((ok) => setTimeout(ok, 1500));
    return route.fulfill({ response: res });
  });
  // 1) 시험을 다시 받는 사이 옮김: 늦게 온 답이 '함께 보는 중' 신호를 새 작업공간으로 보내던 것
  await page.goto("/#/weiz/home");
  await page.waitForTimeout(6000); // 5초 확인이 멈춰, 돌아오면 시험을 다시 받는다
  const again = page.waitForRequest((r) => isAction("naesinExamGet")(r));
  await page.goto("/#/weiz/naesin");
  await again;
  await page.goto("/#/yonsei/home");
  await page.waitForTimeout(2500);
  expect(bad).toEqual([]);
  // 2) 칸 저장의 답을 기다리는 붙여넣기: 그사이 옮겨도 붙여넣은 때의 작업공간으로 저장
  const put = async (n: string, value: string) => { const r = await rowOf(request, n); await call(request, S.owner, "naesinCell", { id: S.exam, attempt_id: r.id, field: "score", value, from: r.score }); };
  const now = async () => [await scoreOf(request, "입력가"), await scoreOf(request, "입력나")];
  /** 첫 칸에 typed 를 치고, 그 저장의 답이 오기 전에 text 를 붙여넣은 뒤 다른 작업공간으로 옮긴다 */
  const moveOff = async (was: string, typed: string, text: string) => {
    await page.goto("/#/weiz/naesin");
    await expect(cell).toHaveValue(was);
    const sent = page.waitForRequest((r) => isAction("naesinCell")(r));
    await cell.fill(typed);
    await cell.blur();
    await sent;
    await cell.focus();
    await page.evaluate((t) => {
      const dt = new DataTransfer(); dt.setData("text/plain", t);
      document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, text);
    await page.goto("/#/yonsei/home");
  };
  await put("입력나", ""); // 둘째 칸이 비어 있으면 묻지 않고 넣는다
  slow = "naesinCell";
  await moveOff("81", "83", "83\n85\n");
  await expect.poll(now).toEqual([83, 85]);
  // 값이 든 칸을 바꾸는 붙여넣기: 옮겨 간 화면 위에 묻지 않고, 하지 않았다고 알린다(할 일 142번)
  await moveOff("83", "84", "86\n87\n");
  await expect(page.locator("#toasts")).toContainText("화면을 옮기셔서 묻지 않았습니다. 하려던 일은 하지 않았습니다.");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(await now(), "붙여넣은 것은 하나도 넣지 않음").toEqual([84, 85]);
  expect(bad).toEqual([]);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await put("입력가", "81"); await put("입력나", "82"); // 뒤 시험이 쓰는 값으로
});

test("줄 삭제 → 변경 기록에서 되살리기, 명부에 없는 학생은 새로 만들어 고름", async ({ page, request }) => {
  await prepare(page);
  await open(page, "ni-ed1@test.kr", "입력선생1");
  await page.getByRole("button", { name: "소라중 중2 입력나 줄 삭제" }).click();
  await page.getByRole("dialog", { name: "줄 삭제" }).getByRole("button", { name: "삭제" }).click();
  await expect(page.getByLabel("소라중 중2 입력나 점수")).toHaveCount(0);
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click(); // 성적 입력 머리 오른쪽 단추 → 옆 창
  const drawer = page.getByRole("dialog", { name: "바뀐 내역" });
  const t = drawer.getByRole("table", { name: "바뀐 내역" });
  await expect(t.locator("tbody tr").first()).toContainText("삭제");
  await expect(page.locator(".head h1")).toHaveText("성적 입력");
  await shot(page, "70_내신_변경기록");
  await t.locator("tbody tr").first().getByRole("button", { name: "되살리기" }).click();
  await page.getByRole("dialog", { name: "되살리기" }).getByRole("button", { name: "되살리기" }).click();
  await expect(page.locator("#toasts")).toContainText("되살렸습니다");
  await drawer.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(page.getByLabel("소라중 중2 입력나 점수")).toHaveValue("82");
  // 새 학생
  await page.getByRole("button", { name: "+ 줄 추가" }).click(); // 줄 넣기 = 머리의 [+ 줄 추가] → 1·5·10줄(항목 117 E)
  await page.getByRole("menuitem", { name: "1줄" }).click();
  await page.getByLabel("새 줄 학교").first().selectOption({ label: "소라중" });
  await page.getByLabel("새 줄 학년").first().selectOption("3");
  await page.getByLabel("새 줄 이름").first().fill("새학생");
  await page.getByRole("option", { name: /명부에 새 학생으로 만들기/ }).click();
  const d = page.getByRole("dialog", { name: "명부에 새 학생 만들기" });
  await expect(d).toContainText("소라중 · 중3");
  await d.getByRole("button", { name: "만들고 고르기" }).click();
  await expect(page.getByLabel("소라중 중3 새학생 점수")).toBeVisible();
  const st = await call(request, S.owner, "studentList", { q: "새학생" });
  expect((st.rows as J[]).some((r) => r.name === "새학생")).toBe(true);
  await shot(page, "71_내신입력_새학생");
});

test("열람 계정: 같은 표를 읽기만(칸 잠김·줄 추가 없음)", async ({ page }) => {
  await prepare(page);
  await open(page, "ni-vw@test.kr", "열람선생", "/#/weiz/naesin/input");
  await expect(page.getByLabel("소라중 중2 입력가 점수")).toBeDisabled();
  await expect(page.getByRole("button", { name: "+ 줄 추가" })).toHaveCount(0);
  await expect(page.locator(".main")).toContainText("보기 전용");
  await shot(page, "72_내신입력_열람");
});

test("명부 입력 권한 없는 입력 계정: 명부에 없는 이름이면 새 학생 만들기가 보임(원장님 결정 2026-12-28, 끝까지 넣기는 new_student_perm)", async ({ page }) => {
  await prepare(page);
  await open(page, "ni-ed2@test.kr", "입력선생2");
  await page.getByRole("button", { name: "+ 줄 추가" }).click(); // 줄 넣기 = 머리의 [+ 줄 추가] → 1·5·10줄(항목 117 E)
  await page.getByRole("menuitem", { name: "1줄" }).click();
  await page.getByLabel("새 줄 이름").first().fill("없는학생");
  await expect(page.getByRole("listbox", { name: "명부 학생" }).getByRole("option", { name: /명부에 새 학생으로 만들기/ })).toBeVisible();
});

// 찾기 시험 A06(항목 117): 이름을 다 쓰고 목록에서 고르지 않은 채 다른 칸으로 가면 글이 말없이 지워졌다 → 글을 남기고 "목록에서 골라 주세요"
test("이름 칸: 쓰고 고르지 않은 채 떠나면 글은 남고 \"목록에서 골라 주세요\" · 비우고 떠나면 안내도 사라짐", async ({ page }) => {
  await prepare(page);
  await open(page, "ni-ed1@test.kr", "입력선생1");
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: "1줄" }).click();
  const nm = page.getByLabel("새 줄 이름").first();
  await nm.fill("입력가");
  await expect(page.getByRole("listbox", { name: "명부 학생" }).getByRole("option", { name: /^입력가/ }).first()).toBeVisible();
  await page.getByLabel("새 줄 점수").first().click(); // 고르지 않고 다른 칸으로
  await expect(nm).toHaveValue("입력가");
  await expectBad(nm);
  const hint = page.getByRole("alert").filter({ hasText: "목록에서 골라 주세요" });
  await expect(hint).toBeVisible();
  await shot(page, "117_A06_이름칸_고르기안내");
  await nm.click(); // 다시 들어오면 쓴 글로 후보를 다시 찾음
  await expect(page.getByRole("listbox", { name: "명부 학생" }).getByRole("option", { name: /^입력가/ }).first()).toBeVisible();
  await nm.fill("");
  await page.getByLabel("새 줄 점수").first().click();
  await expect(hint).toHaveCount(0);
  await expect(nm).toHaveAttribute("aria-invalid", "false");
});

test("좁은 화면(900): 표 상자가 넘쳐 오른쪽 끝이 흐려도(가로로 더 있음) 명부 학생 목록이 가려지지 않고 눌림", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await prepare(page);
  await open(page, "ni-ed1@test.kr", "입력선생1");
  const box = page.locator(".gridwrap, .tbox").filter({ has: page.getByRole("table", { name: "내신 성적" }) }).first(); // 중·고 줄이 같이 있으면 표가 두 덩이(항목 117) — 첫 표(중학교)
  await expect(box).toHaveAttribute("data-more", /r/);
  expect(await tableBoxLayer(box), "표 상자는 쌓임 층 없이 흐림 띠로").toEqual({ on: [], strip: true });
  await page.getByRole("button", { name: "+ 줄 추가" }).click(); // 줄 넣기 = 머리의 [+ 줄 추가] → 1·5·10줄(항목 117 E)
  await page.getByRole("menuitem", { name: "1줄" }).click();
  const nm = page.getByLabel("새 줄 이름").last();
  await nm.fill("입력라");
  const opt = page.getByRole("listbox", { name: "명부 학생" }).getByRole("option", { name: /^입력라/ }).first();
  await expect(opt).toBeVisible();
  // 끝 흐림이 쌓임 층을 만들어 목록을 상자 안에 가두면 아래 단추 줄이 누름을 가로챈다 → 5초 안에 못 누르면 실패
  await opt.click({ timeout: 5_000 });
  await expect(page.getByRole("listbox", { name: "명부 학생" })).toHaveCount(0);
  // 이 학생은 앞 시험에서 고등학교 줄로 들어가 있다 → 학년이 다르므로 먼저 묻는다(naesin_four.spec.ts ③)
  await page.getByRole("dialog", { name: "이 시험에 다른 학년으로 이미 있는 학생입니다" }).getByRole("button", { name: "따로 넣기", exact: true }).click();
  // 고르면 곧바로 저장돼 새 줄이 저장된 줄로 바뀐다 — 바뀌기 전 잠깐의 새 줄 글자가 아니라 저장된 줄을 본다
  await expect(page.getByLabel(/^소라중 중\d 입력라 점수$/)).toBeVisible();
});

// 걷기 (나) 흠 1(총괄 판단): 중학교 줄만 있는 시험에서 새 줄의 학교를 고등학교로 바꾸면 줄이 아래 '고등학교' 표로 옮겨 가며 커서가 사라졌고,
//   같은 자리의 다른 새 줄에 이어 쓰면 엉뚱한 학교로 저장됐다 → (1) 커서가 옮겨 간 줄의 다음 칸(학년)으로 따라감 (3) 명부의 학교·학년이 줄과 다르면 저장은 하고 줄 아래 한 줄 알림
test("새 줄 학교를 고등학교로: 커서가 옮겨 간 줄(고등학교 표)의 학년 칸으로 따라가 그 학교로 저장 · 명부 학교가 다르면 줄 아래 알림(저장은 됨)", async ({ page }) => {
  await prepare(page);
  await open(page, "ni-ed1@test.kr", "입력선생1");
  // 앞 시험들이 쓰지 않은 시험(지금 고른 것이 아니고 기록이 없는 것) — 기본 시험은 달마다 달라 12월에는 앞 시험들과 같은 2학기 기말이 된다(CI 실패 50863739271)
  await page.locator(".main").getByRole("group", { name: "시험" }).locator("button[aria-pressed=false][title='']").first().click();
  await expect(page.locator(".main")).toContainText("이 시험에 입력된 성적이 없습니다");
  // 중학교 줄 하나
  await page.getByLabel("새 줄 학교").first().selectOption({ label: "소라중" });
  await page.getByLabel("새 줄 학년").first().selectOption("2");
  await pickName(page, page.getByLabel("새 줄 이름").first(), "입력가");
  await expect(page.getByLabel("소라중 중2 입력가 점수")).toBeVisible();
  // (1) [+ 줄 추가] 1줄 = 앞 줄 값(소라중 2학년) → 학교를 소라고로 → 줄이 고등학교 표로, 커서는 그 줄의 학년 칸
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: "1줄" }).click();
  const added = page.locator("tr[data-new]").last();
  await expect(added.getByLabel("새 줄 학교")).toHaveValue(/\d+/);
  await added.getByLabel("새 줄 학교").selectOption({ label: "소라고" });
  const hi = page.getByRole("table", { name: "내신 성적 고등학교" });
  const moved = hi.locator("tr[data-new]").filter({ has: page.locator("select:focus") });
  await expect(moved, "커서가 고등학교 표로 옮겨 간 그 줄에").toHaveCount(1);
  await expect(moved.getByLabel("새 줄 학년")).toBeFocused();
  // 옮긴 줄은 그 줄 하나 — 중학교 표 원래 자리에 남는 새 줄 없음. 학교가 빈 새 줄도 맨 아래 표(고등학교) 한 곳에만(총괄 msg_99c5b47c37f8 판단 1)
  await expect(page.getByRole("table", { name: "내신 성적 중학교" }).locator("tr[data-new]")).toHaveCount(0);
  await expect(hi.locator("tr[data-new]")).toHaveCount(5);
  await moved.getByLabel("새 줄 학년").selectOption("1");
  await pickName(page, moved.getByLabel("새 줄 이름"), "입력라");
  await expect(page.getByLabel("소라고 고1 입력라 점수"), "고른 학교(소라고)로 저장").toBeVisible();
  await expect(page.locator("tr.row-note"), "명부와 같은 학교면 알림 없음").toHaveCount(0);
  // (3) 소라고 1학년 새 줄에 명부가 소라중 2학년인 학생 → 저장은 소라고 고1, 줄 아래 한 줄 알림
  await page.getByRole("button", { name: "+ 줄 추가" }).click();
  await page.getByRole("menuitem", { name: "1줄" }).click();
  // 방금 넣은 줄 = 앞 줄 값이 채워진 새 줄(학교가 빈 새 줄은 따로 남아 있음)
  const lk = await page.evaluate(() => [...document.querySelectorAll("tr[data-new]")].filter((t) => t.querySelector<HTMLSelectElement>("select[aria-label='새 줄 학교']")?.value).map((t) => t.getAttribute("data-new")).pop());
  const next = page.locator(`tr[data-new="${lk}"]`);
  await next.getByLabel("새 줄 학교").selectOption({ label: "소라고" });
  await next.getByLabel("새 줄 학년").selectOption("1");
  // 화면 맨 아래 칸: 명부 목록은 아래 자리가 모자라면 칸 위로 열려 목록 전체가 화면 안(총괄 msg_99c5b47c37f8 판단 2)
  await next.getByLabel("새 줄 이름").evaluate((e) => e.scrollIntoView({ block: "end" }));
  await next.getByLabel("새 줄 이름").fill("입력나");
  const lb = await page.getByRole("listbox", { name: "명부 학생" }).boundingBox();
  const inp = await next.getByLabel("새 줄 이름").boundingBox();
  const vh = page.viewportSize()!.height;
  expect(lb!.y >= 0 && lb!.y + lb!.height <= vh, `목록 ${JSON.stringify(lb)} 화면 높이 ${vh}`).toBe(true);
  if (vh - (inp!.y + inp!.height) < 300) expect(lb!.y + lb!.height, "아래 자리가 모자라면 칸 위로").toBeLessThanOrEqual(inp!.y);
  await page.getByRole("option", { name: /^입력나/ }).first().click();
  await expect(page.getByLabel("소라고 고1 입력나 점수"), "막지 않고 저장").toBeVisible();
  const note = page.locator("tr.row-note");
  await expect(note).toHaveCount(1);
  await expect(note).toContainText("명부에는 학교 소라중 · 학년 중2입니다");
  await shot(page, "74_내신입력_고등학교로_옮긴_줄_명부다름_알림");
  // 줄의 학교·학년을 명부대로 고치면 알림이 사라짐
  await page.getByLabel("소라고 고1 입력나 학교").focus(); // 저장된 줄의 보기는 칸에 들어갈 때 채워짐(사람은 늘 칸을 먼저 누름)
  await page.getByLabel("소라고 고1 입력나 학교").selectOption({ label: "소라중" });
  await expect(page.getByLabel(/소라중 중\d 입력나 학년/)).toBeVisible();
  await page.getByLabel(/소라중 중\d 입력나 학년/).focus();
  await page.getByLabel(/소라중 중\d 입력나 학년/).selectOption("2");
  await expect(note).toHaveCount(0);
});
