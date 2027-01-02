// 학생 한 명 › [학생 정보]의 [정보 고치기] 창 — #185·#186 독립 검수 고침 시험(H1 · M1 · M2 · L1 · L2).
//   M2 (a) 열람 계정에게 [정보 고치기] 없음 (b) 409 가 아닌 실패(500·403·끊김) 때 창과 쓴 값이 남음 (c) 409 뒤 칸을 더 고치고 [내 내용 유지](H1)
//   (d) 저장 중 다른 학생으로 옮기기(M1) (e) A → B 로 빠르게 옮길 때 늦은 응답 · [저장] 두 번 누름 · 창 칸의 Enter 저장(L1) · 학년은 3월에 오름(L2).
//   자료는 모두 가상(이름·학교). 센터는 그 작업공간의 첫 운영 센터 번호. 화면 걸음은 두 작업공간에서 돈다.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { admYearOf, gradeOf, gradeYear, nextAdmYear } from "../../web/src/shared/core/grade";

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
for (const WS of ["weiz", "yonsei"]) test.describe(`작업공간 ${WS === "weiz" ? "A" : "B"}`, () => {
  test.describe.configure({ mode: "serial" });
  test.beforeAll(resetDb);
  const I: J = {};

  async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
    const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
    return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  }
  async function call(rq: APIRequestContext, action: string, body: J = {}, tk = I.owner): Promise<J> {
    const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: WS, ...body } })).json();
    if (j.ok === false) throw new Error(`${action}: ${j.error}`);
    return j;
  }
  const open = async (page: Page, email: string, path: string) => { await prepare(page); await page.goto("/"); await loginAs(page, email); await page.goto(path); };
  const one = (id: string) => `/#/${WS}/students/${id}`;
  const stu = async (rq: APIRequestContext, name: string, school = "가상중") => (await call(rq, "studentSave", { name, center_id: I.center, school_name: school })).id as string;
  /** 다른 분이 API 로 칸을 고침(최신 번호로) */
  const otherSave = async (rq: APIRequestContext, id: string, more: J) => { const s = (await call(rq, "studentGet", { id })).student; await call(rq, "studentSave", { ...s, ...more }); };
  const dlg = (page: Page) => page.getByRole("dialog", { name: "학생 정보 고치기" });
  async function edit(page: Page, name: string) {
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await page.locator("main .head").getByRole("button", { name: "정보 고치기" }).click();
    await expect(dlg(page)).toBeVisible();
  }
  /** studentSave 만 가로챔: wait ms 늦추고, fail 이면 그 응답으로(아니면 서버로). 부른 횟수를 센다 */
  function holdSave(page: Page, o: { wait?: number; fail?: { status: number; body?: J } | "abort" } = {}) {
    const seen = { n: 0 };
    void page.route(API, async (r) => {
      const b = r.request().postDataJSON() as J | null;
      if (b?.action !== "studentSave") return r.continue();
      seen.n++;
      if (o.wait) await new Promise((w) => setTimeout(w, o.wait));
      if (o.fail === "abort") return r.abort("failed");
      if (o.fail) return r.fulfill({ status: o.fail.status, contentType: "application/json", body: JSON.stringify(o.fail.body ?? { ok: false, error: "가상 서버 오류" }) });
      return r.continue();
    });
    return seen;
  }

  test("준비: 가상 학생 · 열람 계정", async ({ request }) => {
    I.owner = await token(request, "owner@test.kr", "원장");
    I.center = (await call(request, "me")).centers.find((c: J) => c.workspace_id === WS).id;
    I.가 = await stu(request, "고침가");
    await token(request, "ed-v@test.kr", "학생열람");
    await call(request, "userSave", { email: "ed-v@test.kr", status: "approved", memberships: [{ workspace_id: WS, area: "students", role: "viewer", center_ids: null }] });
  });

  test("(a) 열람 계정에게는 [정보 고치기]가 없다(읽는 카드만)", async ({ page }) => {
    await open(page, "ed-v@test.kr", one(I.가));
    await expect(page.getByTestId("stu-info")).toContainText("가상중");
    await expect(page.getByRole("button", { name: "정보 고치기" })).toHaveCount(0);
  });

  test("(b) 409 가 아닌 실패(500·403·끊김): 창과 쓴 값이 남고 창 안 오류 줄에 까닭 · [저장] 두 번·Enter 두 번은 한 번만 보냄 · 창 칸 Enter 로 저장(L1)", async ({ page, request }) => {
    const id = await stu(request, "고침나");
    await open(page, "owner@test.kr", one(id));
    await edit(page, "고침나");
    const d = dlg(page), school = d.locator('input[name="school_name"]');
    await school.fill("실패중");
    for (const fail of [{ status: 500 }, { status: 403, body: { ok: false, error: "가상 권한 없음", code: "forbidden" } }, "abort"] as const) {
      await page.unroute(API);
      holdSave(page, { fail });
      await school.pressSequentially("x"); await school.press("Backspace"); // 다시 고치면 앞 실패 글은 지워짐 — 이번 실패의 글만 보게
      await expect(d.locator(".dlg-err")).toBeHidden();
      await d.getByRole("button", { name: "저장", exact: true }).click();
      // 끊김은 저장됐는지 모르므로 창 머리 아래 실패 띠가 말한다 — 그 띠에 같은 글이 있으니 오류 줄은 거둔다(같은 알림은 하나)
      if (fail === "abort") { await expect(d.locator(".net-band")).toContainText("저장됐는지 알 수 없습니다"); await expect(d.locator(".dlg-err")).toBeHidden(); }
      else await expect(d.locator(".dlg-err")).toContainText(fail.status === 500 ? "가상 서버 오류" : "가상 권한 없음");
      await expect(d).toBeVisible();
      await expect(school).toHaveValue("실패중");
      await expect(d.getByRole("button", { name: "저장", exact: true })).toBeEnabled();
    }
    expect((await call(request, "studentGet", { id })).student.school_name).toBe("가상중");
    // [저장]을 두 번 빨리 + 칸에서 Enter 두 번: 응답을 기다리는 동안은 다시 보내지 않음
    await page.unroute(API);
    const seen = holdSave(page, { wait: 1200 });
    await page.evaluate(() => { const b = [...document.querySelectorAll<HTMLButtonElement>("dialog .df .btn.pri")].pop()!; b.click(); b.click(); });
    await school.press("Enter");
    await school.press("Enter");
    await expect(d).toHaveCount(0, { timeout: 10_000 });
    expect(seen.n, "저장은 한 번만").toBe(1);
    expect((await call(request, "studentGet", { id })).student.school_name).toBe("실패중");
    // 창 칸의 Enter 만으로 저장(메모 여러 줄 칸의 Enter 는 줄바꿈)
    await page.unroute(API);
    await edit(page, "고침나");
    await d.locator('textarea[name="memo"]').fill("첫 줄");
    await d.locator('textarea[name="memo"]').press("Enter");
    await expect(d).toBeVisible();
    await d.locator('textarea[name="memo"]').pressSequentially("둘째 줄");
    await d.locator('input[name="school_name"]').fill("엔터중");
    await d.locator('input[name="school_name"]').press("Enter");
    await expect(d).toHaveCount(0);
    const s = (await call(request, "studentGet", { id })).student;
    expect([s.school_name, s.memo]).toEqual(["엔터중", "첫 줄\n둘째 줄"]);
  });

  test("(c) 409 뒤 칸을 더 고치고 [내 내용 유지]: 더 고친 칸도 저장 · 상자의 '내가 고친 칸' 목록이 지금 칸을 따름(H1)", async ({ page, request }) => {
    const id = await stu(request, "고침다");
    await open(page, "owner@test.kr", one(id));
    await edit(page, "고침다");
    const d = dlg(page), box = d.getByTestId("stu-conflict");
    await d.locator('input[name="school_name"]').fill("학교하나");
    await otherSave(request, id, { memo: "다른 분 메모" });
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(box).toContainText("내가 고친 칸 — 학교: 학교하나");
    await expect(box).not.toContainText("중1 입학 연도");
    await d.getByLabel("학년", { exact: true }).selectOption("x"); // 학년 고르기 밖(그 밖) → 입학 연도 직접
    await d.locator('input[name="entry_year"]').fill("2024");
    await expect(box).toContainText("내가 고친 칸 — 중1 입학 연도: 2024");
    await d.locator('input[name="school_name"]').fill("학교둘");
    await expect(box).toContainText("내가 고친 칸 — 학교: 학교둘");
    await box.getByRole("button", { name: "내가 고친 칸만 내 내용으로" }).click();
    await expect(d).toHaveCount(0);
    const s = (await call(request, "studentGet", { id })).student;
    expect([s.school_name, s.entry_year, s.memo]).toEqual(["학교둘", 2024, "다른 분 메모"]);
  });

  test("(c-2) [다시 불러오기]는 서버에 다시 묻는다: 409 뒤 또 바뀐 값도 칸에(L4)", async ({ page, request }) => {
    const id = await stu(request, "고침라");
    await open(page, "owner@test.kr", one(id));
    await edit(page, "고침라");
    const d = dlg(page), box = d.getByTestId("stu-conflict");
    await d.locator('input[name="school_name"]').fill("버릴학교");
    await otherSave(request, id, { memo: "첫 메모" });
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(box).toBeVisible();
    await otherSave(request, id, { memo: "둘째 메모" }); // 상자가 뜬 뒤 또 바뀜
    await box.getByRole("button", { name: "다른 분 내용으로 (내 것 버림)" }).click();
    await expect(box).toHaveCount(0);
    await expect(d.locator('textarea[name="memo"]')).toHaveValue("둘째 메모");
    await expect(d.locator('input[name="school_name"]')).toHaveValue("가상중");
  });

  test("(c-3) 409 뒤 최신 학생을 늦게 받아도(느린 PC) 창 안 글 하나 — 맨 위 빨간 띠가 같이 뜨지 않음", async ({ page, request }) => {
    const id = await stu(request, "고침자");
    await open(page, "owner@test.kr", one(id));
    await edit(page, "고침자");
    const d = dlg(page), box = d.getByTestId("stu-conflict");
    await d.locator('input[name="school_name"]').fill("늦은학교");
    await otherSave(request, id, { memo: "먼저 메모" });
    let slow = false;
    await page.route(API, async (r) => { // 저장(409) 뒤의 studentGet 만 3초 늦춤
      if (slow && (r.request().postDataJSON() as J | null)?.action === "studentGet") await new Promise((w) => setTimeout(w, 3000));
      if ((r.request().postDataJSON() as J | null)?.action === "studentSave") slow = true;
      return r.continue();
    });
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(box, "받는 동안에도 창 안에 까닭").toContainText("받는 중", { timeout: 1000 });
    await page.waitForTimeout(500); // 공용 띠는 실패 300ms 뒤에 뜬다(net.ts fail)
    await expect(page.locator("#net .net-band"), "맨 위 빨간 띠 없음").toHaveCount(0);
    // 받는 동안 닫으려 하면: 저장은 이미 거절됐으므로 '저장은 끝까지 됩니다'가 아니라 고친 것이 없어진다고 묻는다
    await page.keyboard.press("Escape");
    const q = page.getByRole("dialog", { name: "닫을까요?" });
    await expect(q).toContainText("고친 내용이 저장되지 않았습니다", { timeout: 1000 });
    await q.getByRole("button", { name: "취소", exact: true }).click();
    await expect(d.getByRole("button", { name: "저장", exact: true }), "거절된 뒤에는 단추가 저장 중… 이 아님(받는 동안은 막힘)").toBeDisabled({ timeout: 1000 });
    await expect(box.getByRole("button", { name: "다른 분 내용으로 (내 것 버림)" })).toBeVisible();
    await expect(page.locator("#net .net-band")).toHaveCount(0);
    await page.unroute(API);
  });

  test("(d) 저장 응답을 기다리는 중에 옮기면 '저장하는 중입니다' [기다리기]·[옮기기] · 옮긴 뒤 결과는 학생 이름 알림(다른 창 오류 줄에 쓰지 않음) · 실패는 [다시 열기]로 보낸 칸 그대로(M1)", async ({ page, request }) => {
    const a = await stu(request, "고침마"), b = await stu(request, "고침바");
    await open(page, "owner@test.kr", one(a));
    const d = dlg(page), mv = page.getByRole("dialog", { name: "화면을 옮길까요?" });
    const to = (id: string) => page.evaluate((h) => { location.hash = h; }, one(id).slice(1));
    // 기다리기: 그 자리에서 저장이 끝나고 창이 닫힘
    holdSave(page, { wait: 1500 });
    await edit(page, "고침마");
    await d.locator('input[name="school_name"]').fill("기다린학교");
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await to(b);
    await expect(mv).toContainText("저장하는 중입니다. 옮겨도 저장은 끝까지 됩니다.");
    await mv.getByRole("button", { name: "기다리기" }).click();
    await expect(page.getByRole("heading", { name: "고침마" })).toBeVisible();
    await expect(d).toHaveCount(0, { timeout: 10_000 });
    expect((await call(request, "studentGet", { id: a })).student.school_name).toBe("기다린학교");
    // 옮기기 → 성공은 '고침마 학생 정보를 저장했습니다'
    await edit(page, "고침마");
    await d.locator('input[name="school_name"]').fill("옮긴학교");
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await to(b);
    await mv.getByRole("button", { name: "옮기기" }).click();
    await expect(page.getByRole("heading", { name: "고침바" })).toBeVisible();
    await expect(page.locator("#toasts .toast.ok", { hasText: "고침마 학생 정보를 저장했습니다." })).toBeVisible({ timeout: 10_000 });
    expect((await call(request, "studentGet", { id: a })).student.school_name).toBe("옮긴학교");
    // 옮기기 → 실패: B 창을 열어 두어도 B 창 오류 줄에는 안 씀 · 알림 [다시 열기] → A 창이 보낸 칸 그대로
    await page.unroute(API);
    await page.goto(one(a));
    holdSave(page, { wait: 1500, fail: { status: 500 } });
    await edit(page, "고침마");
    await d.locator('input[name="school_name"]').fill("실패할학교");
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await to(b);
    await mv.getByRole("button", { name: "옮기기" }).click();
    await edit(page, "고침바");
    const bad = page.locator("#toasts .toast.bad", { hasText: "고침마 학생 정보를 저장하지 못했습니다: 가상 서버 오류" });
    await expect(bad).toBeVisible({ timeout: 10_000 });
    await expect(d.locator(".dlg-err"), "B 창 오류 줄에는 쓰지 않음").toBeHidden();
    await page.unroute(API);
    await bad.getByRole("button", { name: "다시 열기" }).click();
    await expect(page.getByRole("heading", { name: "고침마" })).toBeVisible();
    await expect(d).toBeVisible();
    await expect(d.locator('input[name="school_name"]')).toHaveValue("실패할학교");
    await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d).toHaveCount(0);
    expect((await call(request, "studentGet", { id: a })).student.school_name).toBe("실패할학교");
  });

  test("(e) A → B 로 빠르게 옮기면 늦게 온 A 응답이 B 화면을 덮지 않는다", async ({ page, request }) => {
    const a = await stu(request, "고침사", "늦은중"), b = await stu(request, "고침아", "빠른중");
    await open(page, "owner@test.kr", `/#/${WS}/students`);
    await page.route(API, async (r) => {
      const x = r.request().postDataJSON() as J | null;
      if (x?.action === "studentGet" && x.id === a) await new Promise((w) => setTimeout(w, 1500));
      await r.continue();
    });
    await page.evaluate((h) => { location.hash = h; }, one(a).slice(1));
    await page.evaluate((h) => { location.hash = h; }, one(b).slice(1));
    await expect(page.getByRole("heading", { name: "고침아" })).toBeVisible();
    await page.waitForTimeout(2500); // A 응답이 온 뒤에도
    await expect(page.getByRole("heading", { name: "고침아" })).toBeVisible();
    await expect(page.getByTestId("stu-info")).toContainText("빠른중");
    await page.unroute(API);
  });
});

test("(L2) 학년은 3월에 오른다 — 한 곳(shared/core/grade.ts)", () => {
  expect(gradeYear(new Date("2026-02-28T23:59:00+09:00"))).toBe(2025);
  expect(gradeYear(new Date("2026-03-01T00:00:00+09:00"))).toBe(2026);
  expect(gradeYear(new Date("2026-02-28T15:30:00Z"))).toBe(2026); // 한국 시간 3월 1일 0:30
  expect(gradeOf(2025, gradeYear(new Date("2026-02-10T12:00:00+09:00")))).toBe("중1"); // 1~2월은 앞 해 학년 그대로
  expect(gradeOf(2025, gradeYear(new Date("2026-03-02T12:00:00+09:00")))).toBe("중2");
  expect([gradeOf(2027, 2026), gradeOf(2022, 2026), gradeOf(2019, 2026), gradeOf(null)]).toEqual(["초6", "고2", "졸업", ""]);
});

test("입시 학년도 처음 값: 학년을 모르면 달력 연도 + 1(1월 1일에 넘어감) · 학년을 알면 중1 입학 연도 + 3 그대로", () => {
  const at = (s: string) => new Date(`${s}+09:00`);
  for (const [day, next] of [["2026-09-01T00:00:00", 2027], ["2026-12-31T23:59:00", 2027], ["2027-01-01T00:00:00", 2028], ["2027-02-28T23:59:00", 2028], ["2027-03-01T00:00:00", 2028]] as const) {
    expect(nextAdmYear(at(day)), day).toBe(next);
    expect(admYearOf(null, at(day)), `${day}: 학년을 모름`).toBe(String(next));
    expect(admYearOf(undefined, at(day)), `${day}: 학년을 모름`).toBe(String(next));
  }
  expect(nextAdmYear(new Date("2026-12-31T15:30:00Z")), "한국 시간 1월 1일 0:30").toBe(2028);
  // 학년을 아는 학생: 26년 중3(2024 입학) · 중2 · 중1 은 해가 바뀌어도 같은 학년도, 중3 을 지난 학생은 학년 해의 다음 학년도
  for (const day of ["2026-12-31T12:00:00", "2027-01-15T12:00:00"]) expect([2024, 2025, 2026, 2022].map((e) => admYearOf(e, at(day))), day).toEqual(["2027", "2028", "2029", "2027"]);
  expect([2024, 2025].map((e) => admYearOf(e, at("2027-03-02T12:00:00"))), "3월에 학년이 오름").toEqual(["2028", "2028"]);
});
