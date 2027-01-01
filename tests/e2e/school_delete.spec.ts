// 관리 › 센터·학교·선생님 › 학교 고치기 창의 [삭제](옛 내신 학교 설정의 삭제): 쓰인 적 없는 학교만 · 쓰는 자료가 있으면 어디에 몇 건인지 알리고 막음. 자료는 모두 가상
import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { call, OWNER, token, type J } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/school_delete`;
const shot = async (page: Page, n: string) => { mkdirSync(OUT, { recursive: true }); for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w!, height: h! }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${n}_${w}.png` }); } };
const S: J = {};
const names = async (rq: Parameters<typeof call>[0]) => ((await call(rq, S.tk, "orgList", {}, "weiz")).schools as J[]).map((x) => x.name as string).filter((n) => n.startsWith("가상")).sort();
const open = async (page: Page) => { await prepare(page); await page.setViewportSize({ width: 1707, height: 897 }); await page.goto("/"); await loginAs(page, OWNER.email, OWNER.name); await page.goto("/#/weiz/admin/org"); };

test("준비: 가상 학교 넷 · 그 가운데 하나에 학생 둘", async ({ request }) => {
  S.tk = await token(request, OWNER.email, OWNER.name); const c = (a: string, b: J = {}) => call(request, S.tk, a, b, "weiz");
  for (const n of ["가상빈중", "가상쓴중", "가상끊긴중", "가상바뀐중"]) await c("schoolSave", { name: n, level: "중" });
  for (const n of ["가상하나", "가상둘째"]) await c("studentSave", { name: n, school_name: "가상쓴중" });
});

test("학교 삭제: 새로 넣는 창에는 단추 없음 · 묻고 [취소]면 그대로 · 쓰는 학교는 어디에 몇 건인지 알리고 막음 → '사용 중' 끄기로 · 빈 학교는 지워짐", async ({ page, request }) => {
  await open(page); const card = page.locator("[data-org=school]"), d = page.getByRole("dialog", { name: "학교 고치기" }), q = page.getByRole("dialog", { name: "학교를 삭제할까요?" }), del = d.getByRole("button", { name: "삭제", exact: true });
  await card.getByRole("button", { name: "+ 추가" }).click(); const add = page.getByRole("dialog", { name: "학교 추가" }); await expect(add).toBeVisible(); await expect(add.getByRole("button", { name: "삭제" })).toHaveCount(0); await add.getByRole("button", { name: "취소" }).click();
  await page.locator("[data-org=center]").getByRole("button", { name: /고치기$/ }).first().click(); const c = page.getByRole("dialog", { name: "센터 고치기" }); await expect(c).toBeVisible(); await expect(c.getByRole("button", { name: "삭제" }), "센터에는 없음").toHaveCount(0); await c.getByRole("button", { name: "취소" }).click();
  await card.getByRole("button", { name: "가상쓴중 고치기" }).click(); await del.click(); await expect(q).toContainText("'가상쓴중' 학교를 명부에서 삭제합니다."); await shot(page, "01_묻기");
  await q.getByRole("button", { name: "취소" }).click(); await expect(q).toHaveCount(0); expect(await names(request)).toHaveLength(4);
  await del.click(); await q.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(d.getByTestId("form-error")).toHaveText("'가상쓴중'을 쓰는 자료가 있어 삭제할 수 없습니다: 학생 2명. 더 쓰지 않는 학교면 '사용 중'을 끄고 저장하세요."); await shot(page, "02_쓰는_학교라_막힘");
  await d.getByText("사용 중", { exact: true }).click(); await d.getByRole("button", { name: "저장", exact: true }).click(); await expect(d).toHaveCount(0); await expect(card.locator("tr", { hasText: "가상쓴중" })).toContainText("안 씀");
  await card.getByRole("button", { name: "가상빈중 고치기" }).click(); await del.click(); await q.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(d).toHaveCount(0); await expect(page.locator("#toasts")).toContainText("삭제했습니다."); await expect(card).not.toContainText("가상빈중"); await shot(page, "03_지움"); expect(await names(request)).toEqual(["가상끊긴중", "가상바뀐중", "가상쓴중"]);
});

test("답만 잃고 다시 눌러도 끝남 · 그사이 다른 창이 바꿨으면 지우지 않고 알림 → [다시 불러오기] 뒤 지움 · 추가의 답을 잃은 사이 지워졌으면 되살리지 않음", async ({ page, request }) => {
  await open(page); const card = page.locator("[data-org=school]"), d = page.getByRole("dialog", { name: "학교 고치기" }), q = page.getByRole("dialog", { name: "학교를 삭제할까요?" });
  const gone = async () => { await d.getByRole("button", { name: "삭제", exact: true }).click(); await q.getByRole("button", { name: "삭제", exact: true }).click(); };
  let lose = ""; await page.route(API, async (r) => { if (!lose || (r.request().postDataJSON() as J | null)?.action !== lose) return r.fallback(); lose = ""; await r.fetch(); await r.abort("internetdisconnected"); });
  await card.getByRole("button", { name: "가상끊긴중 고치기" }).click(); lose = "schoolDelete"; await gone(); await expect(page.locator("#net .net-band")).toContainText("저장됐는지 알 수 없습니다"); expect(await names(request), "서버에서는 지워짐").toEqual(["가상바뀐중", "가상쓴중"]);
  await gone(); await expect(d).toHaveCount(0); await expect(page.locator("#toasts")).toContainText("이미 삭제된 학교입니다."); await expect(card).not.toContainText("가상끊긴중"); await expect(page.locator("#net .net-band")).toHaveCount(0);
  await card.getByRole("button", { name: "가상바뀐중 고치기" }).click(); const x = ((await call(request, S.tk, "orgList", {}, "weiz")).schools as J[]).find((s) => s.name === "가상바뀐중")!; await call(request, S.tk, "schoolSave", { ...x, sort: 8 }, "weiz");
  await expect(page.locator("#toasts"), "앞 삭제의 초록 알림이 사라진 뒤 누름").not.toContainText("이미 삭제된", { timeout: 15000 });
  await gone(); await expect(d.getByTestId("org-changed")).toContainText("이 학교를 먼저 바꿨습니다. 삭제하지 않았습니다."); await expect(page.locator("#toasts"), "막힌 삭제는 초록 알림을 내지 않음").not.toContainText("삭제"); await shot(page, "04_그사이_바뀜"); expect(await names(request)).toContain("가상바뀐중");
  await d.getByRole("button", { name: "다시 불러오기" }).click(); await expect(d.getByLabel("순서")).toHaveValue("8"); await gone(); await expect(d).toHaveCount(0); expect(await names(request)).toEqual(["가상쓴중"]);
  const a = page.getByRole("dialog", { name: "학교 추가" }), save = a.getByRole("button", { name: "저장", exact: true });
  await card.getByRole("button", { name: "+ 추가" }).click(); await a.getByLabel("이름 (40자까지)").fill("가상다시중"); lose = "schoolSave"; await save.click(); await expect(save).toBeEnabled(); await expect(page.locator("#net .net-band")).toContainText("저장됐는지 알 수 없습니다");
  const y = ((await call(request, S.tk, "orgList", {}, "weiz")).schools as J[]).find((s) => s.name === "가상다시중")!; await call(request, S.tk, "schoolDelete", { id: y.id }, "weiz");
  await save.click(); await expect(a).toContainText("앞서 보낸 것은 이미 들어갔고, 그 뒤에 지워졌습니다. 그래도 넣으려면 [저장]을 한 번 더 누르세요."); await expect(page.locator("#net .net-band"), "앞 저장이 어떻게 됐는지 알았으니 띠는 걷힘").toHaveCount(0); await shot(page, "05_추가한_학교가_지워짐"); expect(await names(request)).toEqual(["가상쓴중"]);
  await save.click(); await expect(a).toHaveCount(0); expect(await names(request)).toEqual(["가상다시중", "가상쓴중"]);
});
