// 학생 링크 화면: 저장의 답을 잃어 붉은 띠('저장됐는지 알 수 없습니다')가 뜬 뒤, 다시 저장이 되면 띠가 내려간다 — 자소서 · 공통과제 · 예상질문 답, 글을 그대로든 고쳐서든(net_lost.ts tookOver).
//   학생 메모를 고쳐 다시 저장한 때와, 자소서 저장의 답을 잃은 뒤 곧바로 최종 제출한 때도 같다. 앞 실패의 붉은 알림도 같은 저장이 되면 접힌다(stufail.ts saveDone).
//   다시 저장도 안 됐거나, 앞에 보낸 칸이 이번에 빠졌으면(그 칸에 앞 글이 들어갔는지 모름) 띠가 남는다. 자료는 모두 가상.
import { expect as baseExpect, test, type Page } from "@playwright/test";
import { sql } from "./click_audit_seed";
import { apiCall, type J, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { calYear } from "./naesin_year";
import { prPhoto } from "./pr_photo";
import { API } from "./urls";

const expect = baseExpect.configure({ timeout: 15_000 });
const WS = "yonsei", YR = calYear + 2, SCH = "가상띠외고";
const S: J = {};
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });
test.beforeAll(async ({ request }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = '${WS}'`);
  const T = await token(request, "owner@test.kr", "원장"), call = (action: string, body: J = {}) => apiCall(request, action, body, T, WS);
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  await call("admEssaySchoolSave", { school_name: SCH, school_year: "", include_spaces: true, questions: [{ label: "가상 지원 동기", content: "가상 문항", limit_chars: 800, details: [] }] });
  const add = async (name: string) => {
    const sid = (await call("studentSave", { name, center_id: cid, school_name: "가상중학교" })).id;
    await call("studentTrackSave", { student_id: sid, school_year: YR });
    const tid = ((await call("admList")).rows as J[]).find((r) => r.student_id === sid)!.track_id;
    await call("admProfileSave", { track_id: tid, target_school: SCH, ver: 0 });
    return tid;
  };
  const tid = await add("가상띠학생");
  await call("admAsgSave", { school_year: YR, sig: "", items: [{ label: "공통과제 1", content: "가상 과제 하나" }, { label: "공통과제 2", content: "가상 과제 둘" }] });
  const qs = [{ qNum: "1", mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: "가상 면접 질문입니다?", intention: "가상 의도", tailQuestions: [] }];
  sql(`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${tid}, 'ps', '${JSON.stringify(qs)}'::jsonb, 'test-model', 'owner@test.kr')`);
  S.link = (await call("admLink", { track_id: tid })).token;
  S.link2 = (await call("admLink", { track_id: await add("가상띠제출") })).token; // 최종 제출하면 자소서가 잠기므로 따로
});

type How = "답만 잃음" | "연결 끊김" | "서버 오류";
/** 이 동작의 다음 저장 하나를: 서버는 저장하고 답만 잃음 · 서버에 닿지도 못함 · 서버 오류(500) */
async function breakNext(page: Page, act: string, how: How): Promise<void> {
  let left = 1;
  await page.route(API, async (r) => {
    if (!left || !(r.request().postData() ?? "").includes(`"action":"${act}"`)) return r.fallback();
    left--;
    if (how === "서버 오류") return r.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ ok: false, error: "가상 서버 오류" }) });
    if (how === "답만 잃음") await r.fetch();
    await r.abort();
  });
}
const band = (page: Page) => page.locator("#net .net-band");
const unsure = (page: Page, why: string) => expect(band(page), why).toContainText("저장됐는지 알 수 없습니다");
const gone = async (page: Page, why: string) => { await expect(band(page), why).toHaveCount(0); await page.waitForTimeout(600); await expect(band(page), why).toHaveCount(0); };
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
async function home(page: Page, link = S.link): Promise<void> {
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(String(link))}`);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
}
const practice = async (page: Page) => { await home(page); await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "과제 및 예상질문 연습" }).click(); };
const bad = (page: Page) => page.locator("#toasts .toast.bad:not(.out)");
/** 학생이 글을 쓰고 저장하는 세 자리 */
const PLACES = [
  { name: "자소서", act: "stuEssaySave", open: async (page: Page) => { await home(page); await page.getByRole("button", { name: "본인 자소서 쓰기" }).click(); }, box: (page: Page) => page.getByLabel("자소서 글"),
    save: async (page: Page) => { await page.getByRole("button", { name: "저장", exact: true }).click(); await dlg(page, "자소서 저장").getByRole("button", { name: "저장" }).click(); } },
  { name: "공통과제", act: "stuAsgSave", open: async (page: Page) => { await practice(page); await page.getByLabel("내 과제 및 예상질문 연습").getByRole("button", { name: "연습하기" }).first().click(); }, box: (page: Page) => page.getByLabel("공통과제 1 내 답"),
    save: async (page: Page) => { await page.getByRole("button", { name: "답 저장" }).click(); } },
  { name: "예상질문 답", act: "stuIqSave", open: async (page: Page) => { await practice(page); await page.getByRole("button", { name: "연습하기" }).last().click(); }, box: (page: Page) => page.getByLabel("내 답", { exact: true }),
    save: async (page: Page) => { await page.getByRole("button", { name: "답 저장" }).click(); await dlg(page, "답 저장").getByRole("button", { name: "저장" }).click(); } },
];
/** 다시 저장이 됨(서버가 저장했다고 답함) */
async function saved(page: Page, p: (typeof PLACES)[number]): Promise<void> {
  const ok = page.waitForResponse((r) => (r.request().postData() ?? "").includes(`"action":"${p.act}"`) && r.ok());
  await p.save(page);
  expect((await (await ok).json()).ok, "서버가 저장함").toBe(true);
}

for (const p of PLACES) {
  test(`${p.name}: 답만 잃은 뒤 그대로 다시 저장하면 띠가 내려감`, async ({ page }) => {
    await p.open(page);
    await p.box(page).fill(`가상 ${p.name} 그대로.`); await breakNext(page, p.act, "답만 잃음"); await p.save(page); await unsure(page, "답을 잃음");
    await saved(page, p); await gone(page, "다시 저장됨");
  });
  test(`${p.name}: 답만 잃은 뒤 고쳐 저장 — 또 안 되면 띠가 남고, 되면 내려감`, async ({ page }) => {
    await p.open(page);
    await p.box(page).fill(`가상 ${p.name} 하나.`); await breakNext(page, p.act, "답만 잃음"); await p.save(page); await unsure(page, "답을 잃음");
    await p.box(page).fill(`가상 ${p.name} 하나. 둘.`); await breakNext(page, p.act, "서버 오류"); await p.save(page);
    await expect(page.locator(".savest").first()).toContainText("저장 안 됨"); await page.waitForTimeout(600); await unsure(page, "서버 오류로 다시 저장도 안 됨");
    await breakNext(page, p.act, "연결 끊김"); await p.save(page);
    await expect(page.locator(".savest").first()).toContainText("저장 안 됨"); await page.waitForTimeout(600); await unsure(page, "다시 저장도 끊김");
    await p.box(page).fill(`가상 ${p.name} 하나. 둘. 셋.`); await saved(page, p); await gone(page, "고쳐 다시 저장됨");
    await expect(bad(page), "앞 실패의 붉은 알림도 접힘").toHaveCount(0);
    await expect(page.locator(".savest").first()).toContainText("저장됨");
    if (p.act !== "stuIqSave") for (const w of [1707, 390] as const) await prPhoto(page, 0, `stu-band-gone-${p.act === "stuAsgSave" ? "asg" : "essay"}-${w}`, w);
  });
}
test("공통과제 둘을 보내고 답을 잃은 뒤 하나만 다시 저장하면, 나머지 하나는 모르므로 띠가 남음", async ({ page }) => {
  const p = PLACES[1], two = page.getByLabel("공통과제 2 내 답");
  await p.open(page);
  const was = await two.inputValue();
  await p.box(page).fill("가상 둘 가운데 하나."); await two.fill("가상 둘째 답."); await breakNext(page, p.act, "답만 잃음"); await p.save(page); await unsure(page, "답을 잃음");
  await two.fill(was); await saved(page, p); await page.waitForTimeout(600); await unsure(page, "둘째 답이 들어갔는지 모름");
});
/** 학생 메모: 쓰고 [메모 저장] */
const memoSave = async (page: Page, text: string) => { await page.getByPlaceholder("메모를 입력하세요").fill(text); await page.getByRole("button", { name: "메모 저장" }).click(); };
test("학생 메모: 답만 잃은 뒤 고쳐 저장 — 또 안 되면 띠가 남고, 되면 띠와 붉은 알림이 모두 내려감", async ({ page }) => {
  await PLACES[0].open(page);
  await breakNext(page, "stuMemoSave", "답만 잃음"); await memoSave(page, "가상 메모 하나."); await unsure(page, "답을 잃음");
  await breakNext(page, "stuMemoSave", "서버 오류"); await memoSave(page, "가상 메모 하나. 둘."); await expect(bad(page)).toContainText("가상 서버 오류"); await page.waitForTimeout(600); await unsure(page, "서버 오류로 다시 저장도 안 됨");
  const ok = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"action":"stuMemoSave"') && r.ok());
  await memoSave(page, "가상 메모 하나. 둘. 셋."); await ok; await gone(page, "고쳐 다시 저장됨"); await expect(bad(page)).toHaveCount(0);
  for (const w of [1707, 390] as const) await prPhoto(page, 0, `stu-band-left-memo-${w}`, w);
  await PLACES[0].open(page); await expect(page.getByPlaceholder("메모를 입력하세요")).toHaveValue("가상 메모 하나. 둘. 셋.");
});
test("다른 저장의 실패 알림은 남음: 메모가 안 된 뒤 자소서가 저장돼도 메모의 붉은 알림은 그대로", async ({ page }) => {
  const p = PLACES[0];
  await p.open(page);
  await breakNext(page, "stuMemoSave", "서버 오류"); await memoSave(page, "가상 메모 안 됨."); await expect(bad(page)).toContainText("저장 실패: 가상 서버 오류");
  await p.box(page).fill("가상 자소서 메모와 따로."); await saved(page, p); await expect(page.locator("#toasts .toast.ok")).toContainText("전체 문항의 저장이 성공적으로 완료되었습니다."); // 메모가 저장 전이라 머리에는 '저장됨'을 띄우지 않는다
  await expect(bad(page), "메모는 아직 저장 안 됨").toContainText("저장 실패: 가상 서버 오류");
});
test("자소서 저장의 답만 잃은 뒤 곧바로 최종 제출 — 제출이 안 되면 띠가 남고, 되면 띠와 붉은 알림이 모두 내려감", async ({ page }) => {
  await home(page, S.link2); await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  const p = PLACES[0], submit = async () => {
    await page.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" }).click();
    await dlg(page, "최종 제출 — 1차 경고").getByRole("button", { name: "진행" }).click();
    await dlg(page, "최종 제출 — 최종 경고").getByRole("button", { name: "최종 제출" }).click();
  };
  await p.box(page).fill("가상 제출 글 하나."); await breakNext(page, p.act, "답만 잃음"); await p.save(page); await unsure(page, "답을 잃음");
  await p.box(page).fill("가상 제출 글 하나. 둘.");
  await breakNext(page, "stuEssaySubmit", "서버 오류"); await submit(); await expect(bad(page)).toContainText("가상 서버 오류"); await page.waitForTimeout(600); await unsure(page, "제출도 안 됨");
  await submit(); await expect(page.locator("#toasts")).toContainText("성공적으로 최종 제출 처리되어"); await gone(page, "제출됨"); await expect(bad(page)).toHaveCount(0);
  for (const w of [1707, 390] as const) await prPhoto(page, 0, `stu-band-left-submit-${w}`, w);
});
