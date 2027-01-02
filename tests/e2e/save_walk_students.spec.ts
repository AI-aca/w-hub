// 저장 걷기 — 학생: 등록(한 명 · 여러 명) · 센터 옮김(정보 고치기) · 보관/보관 해제.
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창 · 서버 오류·끊김 때 거짓 '저장됨' 없음 + 쓴 것 남음 · 빠르게 두 번 눌러 두 번 들어가지 않음
//   · 서버는 저장했는데 답이 끊긴 뒤 다시 눌러도 두 번 들어가지 않음.
//   이미 다른 시험이 보는 것: 정보 고치기의 500·403·끊김 · [저장] 두 번 · 두 창 409(students_edit) · 등록 물림 409(students_bulk) · 등록 중 닫기(students_dialogs).
//   학생 화면은 두 작업공간이 함께 쓰므로 모두 두 작업공간에서 돈다. 자료는 모두 지어낸 가상 자료.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { countSent, failAction, lastToast, lostReply, noFalseSaved, secondWindow, sent } from "./save_walk_kit";

for (const WS of ["weiz", "yonsei"]) test.describe(`작업공간 ${WS === "weiz" ? "A" : "B"}`, () => {
  test.describe.configure({ mode: "serial", timeout: 120_000 });
  test.beforeAll(resetDb);
  const S: J = {};
  const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, WS);
  const named = async (rq: APIRequestContext, name: string, archived = false) =>
    ((await call(rq, "studentList", { include_archived: archived })).rows as J[]).filter((r) => r.name === name);
  const reg = (page: Page) => page.getByRole("dialog", { name: "학생 등록" });
  const regBtn = (page: Page) => reg(page).locator(".df .btn.pri");
  const openReg = async (page: Page, tab: "한 명" | "여러 명") => {
    await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
    await expect(reg(page)).toBeVisible();
    if (tab === "여러 명") await reg(page).getByRole("tab", { name: "여러 명" }).click();
  };
  const LIST = `/#/${WS}/students?y=none`;
  const one = (id: string) => `/#/${WS}/students/${id}`;
  const editDlg = (page: Page) => page.getByRole("dialog", { name: "학생 정보 고치기" });

  test("준비: 원장 토큰 · 센터 둘 · 보관할 가상 학생 하나(API)", async ({ request }) => {
    S.owner = await token(request, "owner@test.kr", "원장");
    const cens = async () => ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === WS).map((c) => c.id as number);
    if ((await cens()).length < 2) await call(request, "centerSave", { name: "가상둘째센터", sort: 90, active: true }); // 작업공간 B 는 센터가 하나라 옮길 곳을 하나 더
    S.centers = await cens();
    expect(S.centers.length, "센터가 둘 이상(옮김 시험)").toBeGreaterThan(1);
    S.arch = (await call(request, "studentSave", { name: "가상걷기보관", center_id: S.centers[0], school_name: "가상중" })).id;
    S.move = (await call(request, "studentSave", { name: "가상걷기옮김", center_id: S.centers[0], school_name: "가상중" })).id;
  });

  test("한 명 등록: 서버 오류·끊김이면 창과 쓴 이름이 남고 '등록했습니다' 없음 · 서버엔 없음", async ({ page, request }) => {
    await openAs(page, "owner@test.kr", LIST);
    await openReg(page, "한 명");
    const nm = reg(page).getByLabel("1번째 줄 이름", { exact: true });
    await nm.fill("가상걷기하나");
    for (const how of ["500", "cut"] as const) {
      const f = await failAction(page, "studentBulkSave", how);
      await regBtn(page).click();
      await expect.poll(() => f.hit.length).toBeGreaterThan(0);
      await expect(reg(page).locator("[role=status]").last(), `${how}: 창 안 까닭`).toBeVisible();
      await noFalseSaved(page, /등록했습니다/);
      await expect(nm, `${how}: 쓴 이름 남음`).toHaveValue("가상걷기하나");
      await expect(regBtn(page), `${how}: 다시 누를 수 있음`).toBeEnabled();
      f.off();
    }
    expect(await named(request, "가상걷기하나")).toHaveLength(0);
  });

  test("한 명 등록: 서버는 넣었는데 답이 끊김 → 다시 [등록]하면 묻지 않고 등록으로 끝남 · 학생은 하나", async ({ page, request }) => {
    await openAs(page, "owner@test.kr", LIST);
    await openReg(page, "한 명");
    await reg(page).getByLabel("1번째 줄 이름", { exact: true }).fill("가상걷기끊김");
    const lost = await lostReply(page, "studentBulkSave");
    await regBtn(page).click();
    await expect.poll(() => lost.n, { timeout: 30_000 }).toBe(1);
    await noFalseSaved(page, /등록했습니다/);
    expect(await named(request, "가상걷기끊김"), "서버엔 하나 들어감").toHaveLength(1);
    await sent(page, "studentBulkSave", () => regBtn(page).click());
    await expect(lastToast(page), "앞서 들어간 그 학생으로 끝남").toContainText("1명을 등록했습니다");
    await expect(reg(page)).toHaveCount(0);
    expect(await named(request, "가상걷기끊김"), "다시 눌러도 하나").toHaveLength(1);
  });

  test("한 명 등록: [등록]을 빠르게 두 번 · Enter 두 번 → 보냄 한 번 · 학생 하나 · 새로 고쳐도 목록에", async ({ page, request }) => {
    await openAs(page, "owner@test.kr", LIST);
    await openReg(page, "한 명");
    const nm = reg(page).getByLabel("1번째 줄 이름", { exact: true });
    await nm.fill("가상걷기두번");
    const n = countSent(page, "studentBulkSave");
    await regBtn(page).dblclick();
    await nm.press("Enter").catch(() => {}); // 창이 이미 닫혔으면 칸이 없음
    await expect(lastToast(page)).toContainText("1명을 등록했습니다");
    await page.waitForTimeout(500);
    expect(n.n, "보냄 한 번").toBe(1);
    expect(await named(request, "가상걷기두번")).toHaveLength(1);
    await page.reload();
    await expect(page.getByRole("main")).toContainText("가상걷기두번", { timeout: 15_000 });
  });

  test("여러 명 등록: 서버 오류·끊김이면 줄이 모두 남음 → 답이 끊긴 뒤 다시 눌러도 학생마다 하나", async ({ page, request }) => {
    await openAs(page, "owner@test.kr", LIST);
    await openReg(page, "여러 명");
    const names = ["가상걷기여럿가", "가상걷기여럿나", "가상걷기여럿다"];
    for (const [i, nm] of names.entries()) await reg(page).getByLabel(`${i + 1}번째 줄 이름`, { exact: true }).fill(nm);
    await reg(page).getByLabel("모두 이 센터로").selectOption({ index: 2 });
    for (const how of ["500", "cut"] as const) {
      const f = await failAction(page, "studentBulkSave", how);
      await regBtn(page).click();
      await expect.poll(() => f.hit.length).toBeGreaterThan(0);
      await noFalseSaved(page, /등록했습니다/);
      for (const [i, nm] of names.entries()) await expect(reg(page).getByLabel(`${i + 1}번째 줄 이름`, { exact: true }), `${how}: ${nm} 남음`).toHaveValue(nm);
      f.off();
    }
    for (const nm of names) expect(await named(request, nm)).toHaveLength(0);
    const lost = await lostReply(page, "studentBulkSave");
    await regBtn(page).click();
    await expect.poll(() => lost.n, { timeout: 30_000 }).toBe(1);
    await noFalseSaved(page, /등록했습니다/);
    await sent(page, "studentBulkSave", () => regBtn(page).click());
    await expect(lastToast(page), "앞서 들어간 그 학생들로 끝남").toContainText(`${names.length}명을 등록했습니다`);
    await expect(reg(page)).toHaveCount(0);
    for (const nm of names) expect(await named(request, nm), `${nm} 하나`).toHaveLength(1);
  });

  test("센터 옮김(정보 고치기): 옮기고 새로 고쳐도 그대로 · 먼저 연 다른 창이 메모를 저장하면 덮지 않고 동시 수정 안내", async ({ page, browser, request }) => {
    await openAs(page, "owner@test.kr", one(S.move));
    const b = await secondWindow(browser, "owner@test.kr", one(S.move));
    for (const p of [page, b]) {
      await expect(p.getByRole("heading", { name: "가상걷기옮김" })).toBeVisible();
      await p.locator("main .head").getByRole("button", { name: "정보 고치기" }).click();
      await expect(editDlg(p)).toBeVisible();
    }
    await editDlg(page).locator('select[name="center_id"]').selectOption(String(S.centers[1]));
    await sent(page, "studentSave", () => editDlg(page).getByRole("button", { name: "저장", exact: true }).click());
    await expect(lastToast(page)).toContainText("저장했습니다");
    await editDlg(b).locator('textarea[name="memo"]').fill("가상 늦은 창 메모");
    await sent(b, "studentSave", () => editDlg(b).getByRole("button", { name: "저장", exact: true }).click());
    await expect(b.getByTestId("stu-conflict"), "늦은 창: 동시 수정 고르기").toBeVisible({ timeout: 15_000 });
    await expect(editDlg(b).locator('textarea[name="memo"]'), "늦은 창의 쓴 메모 남음").toHaveValue("가상 늦은 창 메모");
    const s = (await call(request, "studentGet", { id: S.move })).student;
    expect([s.center_id, s.memo ?? ""], "서버 = 먼저 저장한 센터 · 메모는 안 들어감").toEqual([S.centers[1], ""]);
    await page.reload();
    await expect(page.getByTestId("stu-info")).toBeVisible({ timeout: 15_000 });
    const cname = ((await call(request, "me")).centers as J[]).find((c) => c.id === S.centers[1])!.name as string;
    await expect(page.getByTestId("stu-info"), "새로 고쳐도 옮긴 센터").toContainText(cname);
    await b.context().close();
  });

  test("보관: 서버 오류·끊김이면 확인 창이 남고 '보관했습니다' 없음 · [보관] 두 번 = 한 번 → 새로 고쳐도 보관 · 보관 해제도 같은 꼴", async ({ page, request }) => {
    await openAs(page, "owner@test.kr", one(S.arch));
    const head = page.locator("main .head");
    await expect(page.getByRole("heading", { name: "가상걷기보관" })).toBeVisible();
    await head.getByRole("button", { name: "명단에서 빼기", exact: true }).click();
    const d = page.getByRole("dialog", { name: "명단에서 빼기" });
    for (const how of ["500", "cut"] as const) {
      const f = await failAction(page, "studentArchive", how);
      await d.getByRole("button", { name: "명단에서 빼기", exact: true }).click();
      await expect.poll(() => f.hit.length).toBeGreaterThan(0);
      await noFalseSaved(page, /명단에서 뺐습니다/);
      await expect(d, `${how}: 확인 창 남음`).toBeVisible();
      await expect(d.getByRole("button", { name: "명단에서 빼기", exact: true }), `${how}: 다시 누를 수 있음`).toBeEnabled();
      f.off();
    }
    expect((await call(request, "studentGet", { id: S.arch })).student.status).toBe("active");
    const n = countSent(page, "studentArchive");
    await d.getByRole("button", { name: "명단에서 빼기", exact: true }).dblclick();
    await expect(lastToast(page)).toContainText("명단에서 뺐습니다");
    await page.waitForTimeout(500);
    expect(n.n, "보냄 한 번").toBe(1);
    await page.reload();
    await expect(head.getByRole("button", { name: "명단에 다시 넣기" }), "새로 고쳐도 보관").toBeVisible({ timeout: 15_000 });
    for (const how of ["500", "cut"] as const) {
      const f = await failAction(page, "studentArchive", how);
      await head.getByRole("button", { name: "명단에 다시 넣기" }).click();
      await expect.poll(() => f.hit.length).toBeGreaterThan(0);
      await noFalseSaved(page, /명단에 다시 넣었습니다/);
      await expect(head.getByRole("button", { name: "명단에 다시 넣기" }), `${how}: 그대로 보관 해제 단추`).toBeVisible();
      f.off();
    }
    expect((await call(request, "studentGet", { id: S.arch })).student.status).toBe("archived");
    await sent(page, "studentArchive", () => head.getByRole("button", { name: "명단에 다시 넣기" }).click());
    await expect(lastToast(page)).toContainText("명단에 다시 넣었습니다");
    await page.reload();
    await expect(head.getByRole("button", { name: "명단에서 빼기", exact: true })).toBeVisible({ timeout: 15_000 });
  });

  test("보관: 두 창 — 한 창이 보관한 뒤 다른 창(보관 전 화면)의 [정보 고치기] 저장은 덮지 않고 동시 수정 안내", async ({ page, browser, request }) => {
    await openAs(page, "owner@test.kr", one(S.arch));
    const b = await secondWindow(browser, "owner@test.kr", one(S.arch));
    await expect(b.getByRole("heading", { name: "가상걷기보관" })).toBeVisible();
    await b.locator("main .head").getByRole("button", { name: "정보 고치기" }).click();
    await editDlg(b).locator('input[name="school_name"]').fill("가상늦은중");
    await page.locator("main .head").getByRole("button", { name: "명단에서 빼기", exact: true }).click();
    await sent(page, "studentArchive", () => page.getByRole("dialog", { name: "명단에서 빼기" }).getByRole("button", { name: "명단에서 빼기", exact: true }).click());
    await expect(lastToast(page)).toContainText("명단에서 뺐습니다");
    await sent(b, "studentSave", () => editDlg(b).getByRole("button", { name: "저장", exact: true }).click());
    await expect(b.getByTestId("stu-conflict"), "늦은 창: 동시 수정 고르기").toBeVisible({ timeout: 15_000 });
    const s = (await call(request, "studentGet", { id: S.arch })).student;
    expect([s.status, s.school_name], "서버 = 보관 그대로 · 학교는 안 바뀜").toEqual(["archived", "가상중"]);
    await b.context().close();
  });
});
