// 학생 한 명 화면의 나머지 두 길: ① 내가 열어 둔 사이 다른 분이 같은 학생을 고침 · 명단에서 뺌 · 입시를 끝냄 · 같은 학년도를 등록함 → 누구 것도 말없이 덮지 않고, 까닭을 안 뒤 다시 할 수 있음
//   ② 값을 친 직후(저장의 답이 오기 전) 밖으로 나가는 것: 학생 화면에는 인쇄 · 엑셀이 없어, 나가는 것은 학생 링크와 그 학생이 실리는 다른 메뉴의 종이(모의고사 성적표)뿐이다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { calYear as Y } from "./naesin_year";
import { heard, holdAnswers, listen } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "weiz", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", A = "가상둘하나", B = "가상둘두리", C = "가상둘세찬", D = "가상둘네모", shot = shooter("slow_student_two");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); sql("update core.workspace_areas set ready = true");
  const rq = await playwright.request.newContext(); S.owner = await token(rq, OWNER, "가상원장"); const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, WS);
  const ce = ((await c("me")).centers as J[]).find((x) => x.workspace_id === WS)!;
  for (const n of [A, B, C, D]) { S[n] = (await c("studentSave", { name: n, center_id: ce.id, school_name: "가상갑중", memo: `${n} 메모` })).id; await c("studentTrackSave", { student_id: S[n], school_year: Y + 2 }); }
  S.mock = (await c("mockCreate", { school_year: Y + 2, round: 1, title: "가상 모의" })).id;
  await c("mockItemAdd", { id: S.mock, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] }); await c("mockTakerAdd", { id: S.mock, student_ids: [S[D]] });
  const g = await c("mockGet", { id: S.mock }); await c("mockCell", { id: S.mock, attempt_id: g.takers[0].id, item_id: g.items.math[0].id, value: "7", from: null });
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });

const head = (p: Page) => p.locator("main .head"), card = (p: Page) => p.getByLabel("학생 구분"), dlg = (p: Page) => p.getByRole("dialog", { name: "학생 정보 고치기" }), box = (p: Page) => dlg(p).getByTestId("stu-conflict");
const open = async (p: Page, n: string, id = S[n]) => { const u = `/#/${WS}/students/${id}?y=all&k=all`; if (/#\//.test(p.url())) { await p.goto(u); await p.reload(); } else await openAs(p, OWNER, u, 45_000); await listen(p); await expect(head(p)).toContainText(n, LOAD); await expect(card(p)).toBeVisible(LOAD); };
const edit = async (p: Page) => { await head(p).getByRole("button", { name: "정보 고치기" }).click(); await expect(dlg(p)).toBeVisible(LOAD); return dlg(p).getByLabel("메모", { exact: true }); };
const get = async (n: string) => await call("studentGet", { id: S[n], include_archived: true });
/** 다른 분이 그 학생의 칸을 고침 */
const other = async (n: string, v: J) => { const s = (await get(n)).student; await call("studentSave", { ...s, ...v }); };
const reg = async (n: string, y = Y + 2) => ((await get(n)).tracks.sci_regs as J[]).find((x) => x.school_year === y);
const mine = (p: Page) => box(p).getByRole("button", { name: "내가 고친 칸만 내 내용으로" }).click();
const save = (p: Page) => dlg(p).getByRole("button", { name: "저장", exact: true }).click();

test("1 [정보 고치기]: 쓰는 사이 다른 분이 학교를, 고르기 전에 또 연락처를 고침 → 내 메모 · 다른 분의 두 칸이 모두 남음", async ({ page }) => {
  await open(page, A); const m = await edit(page); await m.fill("가상 내가 쓴 메모"); await other(A, { school_name: "가상을중" });
  await save(page); await expect(box(page)).toContainText("가상을중", LOAD); await other(A, { student_phone: "010-0000-1111" });
  await mine(page); await expect(box(page), "고르는 사이 또 바뀐 것도 알림").toContainText("010-0000-1111", LOAD); await shot(page, "1_또바뀜"); await mine(page); await expect(dlg(page)).toHaveCount(0, LOAD);
  const s = (await get(A)).student; expect.soft([s.memo, s.school_name, s.student_phone]).toEqual(["가상 내가 쓴 메모", "가상을중", "010-0000-1111"]);
  await expect.soft(page.locator("main"), "화면도 셋 모두").toContainText("가상을중", LOAD); await expect.soft(page.locator("main")).toContainText("가상 내가 쓴 메모");
});

test("2 [정보 고치기]: 쓰는 사이 다른 분이 명단에서 뺌 → 뺀 것을 알 수 있고 · 내 저장이 명단에 되돌려 놓지 않음", async ({ page }) => {
  await open(page, B); const m = await edit(page); await m.fill("가상 빠진 학생 메모"); await call("studentArchive", { id: S[B], archived: true });
  await save(page); await expect(box(page)).toBeVisible(LOAD); await page.waitForTimeout(500); await shot(page, "2_고르기상자");
  expect.soft(await box(page).innerText(), "다른 분이 한 일(명단에서 뺌)이 상자에 보임").toMatch(/명단에서 (뺐|뺀)/);
  await mine(page); await expect(dlg(page)).toHaveCount(0, LOAD); const s = (await get(B)).student; expect.soft([s.status, s.memo]).toEqual(["archived", "가상 빠진 학생 메모"]);
  await expect.soft(head(page).getByRole("button", { name: "명단에 다시 넣기" }), "화면도 뺀 학생으로").toBeVisible(LOAD); await shot(page, "2_저장뒤");
  await call("studentArchive", { id: S[B], archived: false });
});

test("3 입시 관리 끄기: 그사이 다른 분이 지원 학교를 고침 → 막힌 까닭을 알리고 · 다시 누르면 됨(지원 학교는 그대로)", async ({ page }) => {
  await open(page, C); const g = (await reg(C))!; await call("admProfileSave", { track_id: g.id, ver: g.profile_ver ?? 0, target_school: "가상갑과학고" });
  const off = async () => { await card(page).getByRole("checkbox").first().click(); await page.locator("dialog[open] .btn.pri, dialog[open] .btn.bad").last().click(); await page.waitForTimeout(1200); };
  await off(); console.log("3 첫 번째:", (await heard(page)).join(" / ")); await expect.soft(card(page).getByRole("checkbox").first(), "막혔으면 켜진 채").toBeChecked(); await shot(page, "3_막힌뒤");
  if ((await reg(C))!.work_manage !== false) { await off(); console.log("3 두 번째:", (await heard(page)).join(" / ")); }
  expect.soft((await reg(C))!.work_manage, "새로 고치지 않아도 다시 누르면 꺼짐").toBe(false); await shot(page, "3_다시누른뒤");
  await open(page, C); await expect.soft(card(page)).toContainText("생기부 진단만", LOAD);
});

test("4 [끝냄]: 그사이 다른 분이 먼저 끝냄 → 까닭을 알리고 화면이 '끝냄'으로 · 다시 관리하면 하나만", async ({ page }) => {
  await open(page, A); const g = (await reg(A))!; await call("studentTrackSave", { student_id: S[A], school_year: Y + 2, status: "done", ver: g.ver });
  await card(page).getByRole("button", { name: "끝냄", exact: true }).click(); await page.locator("dialog[open]").getByRole("button", { name: "끝내기", exact: true }).click();
  await expect(card(page).getByRole("button", { name: "다시 관리", exact: true })).toBeVisible(LOAD); console.log("4:", (await heard(page)).join(" / ")); await shot(page, "4_다른분이먼저");
  await card(page).getByRole("button", { name: "다시 관리", exact: true }).click(); await expect(card(page).getByRole("button", { name: "끝냄", exact: true })).toBeVisible(LOAD);
  expect.soft(((await get(A)).tracks.sci_regs as J[]).map((x) => [x.school_year, x.status])).toEqual([[Y + 2, "active"]]);
});

test("5 [입시 등록] 창을 연 사이 다른 분이 같은 학년도를 '입시 관리'로 등록 → 내 '생기부 진단만'이 말없이 바꾸지도, 된 것처럼 알리지도 않음", async ({ page }) => {
  await open(page, B); await card(page).getByRole("button", { name: /입시 등록$/ }).click(); const d = page.getByRole("dialog", { name: "입시 등록" });
  await d.getByRole("combobox", { name: /입시 학년도/ }).selectOption(String(Y + 1)); await d.getByLabel("입시 구분").selectOption("record");
  await call("studentTrackSave", { student_id: S[B], school_year: Y + 1, adm_work: "manage" });
  await d.getByRole("button", { name: "입시 등록", exact: true }).click(); await page.waitForTimeout(1500); const said = (await heard(page)).join(" / "); console.log("5:", said); await shot(page, "5_누른뒤");
  const g = (await reg(B, Y + 1))!; expect.soft(g.work_manage, "다른 분이 정한 구분 그대로").not.toBe(false); expect.soft(said, "'생기부 진단만'으로 등록했다고 말하지 않음").not.toMatch(/진단만'?으로 등록했습니다/);
  expect.soft(((await get(B)).tracks.sci_regs as J[]).filter((x) => x.school_year === Y + 1).length).toBe(1);
});

test("6 학생 링크 복사: 그사이 다른 분이 입시를 끝냄 → 복사했다고 하지 않고 까닭을 알림 · 전에 복사한 글이 그대로", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]); await open(page, A); await page.evaluate(() => navigator.clipboard.writeText("가상 앞 글"));
  const g = (await reg(A))!; await call("studentTrackSave", { student_id: S[A], school_year: Y + 2, status: "done", ver: g.ver });
  await card(page).locator("[data-act=stu-link-copy]").click(); await expect.poll(async () => (await heard(page)).join(" / "), LOAD).toContain("링크가 없습니다"); await shot(page, "6_끝낸학생");
  expect.soft(await page.evaluate(() => navigator.clipboard.readText())).toBe("가상 앞 글"); expect.soft((await heard(page)).join(" / ")).not.toContain("복사했습니다");
});

test("7 이름을 고쳐 [저장]한 답이 오기 전에 모의고사 성적표를 엶 → 답이 온 뒤에는 새 이름의 종이 · 내보내는 중 쓴 글을 잃지 않음", async ({ page }) => {
  const N = "가상둘새이름";
  for (const before of [false, true]) {
    const name = before ? `${N}둘` : N, was = (await get(D)).student.name as string; await open(page, was, S[D]);
    await edit(page); await dlg(page).getByLabel("이름", { exact: true }).fill(name); const h = await holdAnswers(page, ["studentSave"], before); await save(page); await h.wait(1);
    await page.keyboard.press("Escape"); await page.locator("dialog[open]").last().getByRole("button", { name: "닫기", exact: true }).last().click(); await expect(dlg(page)).toHaveCount(0, LOAD);
    await page.evaluate((u) => { location.hash = u; }, `#/${WS}/mock/${S.mock}/report`); const row = (n: string) => page.getByRole("button", { name: `${n} 성적표 보기` });
    await expect(row(before ? was : name), before ? "서버에 아직 안 든 이름" : "이미 든 이름").toBeVisible(LOAD); await h.free(); await expect.poll(async () => (await get(D)).student.name, LOAD).toBe(name);
    await expect.soft(row(name), `${before ? "늦게 든" : "먼저 든"} 이름으로 바뀜(5초마다 새로 받음)`).toBeVisible({ timeout: 15_000 });
    if (await row(name).count()) { await row(name).click(); await expect.soft(page.locator("dialog.pv")).toContainText(name, LOAD); await shot(page, `7_종이_${before ? 2 : 1}`); await page.keyboard.press("Escape"); }
    expect.soft((await heard(page)).filter((t) => /저장하지 못/.test(t))).toEqual([]);
  }
});
