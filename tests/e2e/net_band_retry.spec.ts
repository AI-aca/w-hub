// 실패 띠('서버가 처리하지 못했습니다')가 같은 저장을 다시 눌러 성공한 뒤에도 남던 것(원장 하루 걷기 ④, 총괄 결정 12-23 — shared/ui/net.ts).
//   까닭: net.ts 는 실패 0.3초 뒤에 화면이 그 글을 보였는지 찾는다. 그 사이 같은 저장을 다시 누르면 화면이 앞 안내를 지운다(새 저장 시작) → 못 찾아 띠를 띄우고,
//   띠는 [닫기] · 주소 바뀜에만 사라졌다. 응답을 늦춰 '0.3초 안에 다시 누름'을 늘 만든다. 자료는 가상(생기부 설정 목표 점수만 바꿈).
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { prShot } from "./pr_shot";
import { failAction } from "./save_walk_kit";
import { API } from "./urls";

test.use({ viewport: { width: 1707, height: 897 } });
test.beforeAll(() => {
  resetDb();
  execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true"], { stdio: "inherit" });
});

test("실패한 저장을 0.3초 안에 다시 누름(늦은 응답) → 실패 띠 없음 · 그 뒤 성공 → 띠 없음", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/record/settings");
  const tg = page.getByLabel("목표 점수", { exact: true });
  await expect(tg).toBeEnabled({ timeout: 30_000 });
  // 두 번째 목표 점수 저장부터 응답을 1.5초 늦춘다(첫 실패의 0.3초 확인 때 두 번째가 아직 돌고 있게)
  let n = 0;
  await page.route((u) => u.href === API, async (r) => {
    if (/"action":"admScoringSave"/.test(r.request().postData() ?? "") && ++n >= 2) await new Promise((ok) => setTimeout(ok, 1500));
    await r.continue();
  });
  const save = page.locator(".card[aria-label='목표 점수 · 몇 점이면 무엇이라고 적을지']").getByRole("button", { name: "저장", exact: true });
  const msg = page.locator(".card[aria-label='목표 점수 · 몇 점이면 무엇이라고 적을지'] [role=alert]");
  await tg.fill("-5");
  await save.click();
  await expect(msg).toHaveText("목표 점수는 0~400 사이 정수로 넣으세요.");
  await save.click(); // 같은 값으로 곧바로 다시(0.3초 안)
  await expect(msg).toHaveText("목표 점수는 0~400 사이 정수로 넣으세요.", { timeout: 10_000 });
  await page.waitForTimeout(800);
  await page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]:nth-child(1)::after{font-size:13px;content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{font-size:13px;content:'작업공간 B'}" }); // 사진에 작업공간 이름을 남기지 않음
  await page.screenshot({ path: `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/net_band_retry/01_다시누른_뒤.png` });
  await expect(page.locator(".net-band"), "화면이 스스로 알린 실패 — 띠 없음").toHaveCount(0);
  await tg.fill("350");
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "저장했습니다. 이후 진단부터 적용됩니다." })).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(500);
  await expect(page.locator(".net-band"), "성공한 뒤 앞 실패 띠가 남지 않음").toHaveCount(0);
});

test("실패 띠가 뜬 뒤 같은 저장이 성공하면 띠를 거둔다(다른 저장의 성공은 거두지 않음)", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/record/settings");
  const tg = page.getByLabel("목표 점수", { exact: true });
  await expect(tg).toBeEnabled({ timeout: 30_000 });
  const card = page.locator(".card[aria-label='목표 점수 · 몇 점이면 무엇이라고 적을지']");
  const save = card.getByRole("button", { name: "저장", exact: true });
  // 화면 안내가 그려지는 대로 지워 '화면이 알리지 않은 실패'를 만든다 → 띠가 떠야 한다(띠 자체는 그대로 동작)
  await page.evaluate(() => {
    const mo = new MutationObserver(() => { const el = document.querySelector(".card[aria-label='목표 점수 · 몇 점이면 무엇이라고 적을지'] [role=alert]"); if (el) el.remove(); }); // 다시 그려져도 계속 지운다(목표 점수 칸 안내만)
    mo.observe(document.body, { childList: true, subtree: true });
  });
  await tg.fill("-5");
  await save.click();
  await expect(page.locator(".net-band")).toContainText("서버가 처리하지 못했습니다: 목표 점수는 0~400 사이 정수로 넣으세요.");
  await tg.fill("350");
  await save.click();
  await expect(page.getByRole("status").filter({ hasText: "저장했습니다. 이후 진단부터 적용됩니다." })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".net-band"), "같은 저장(admScoringSave)이 성공 → 띠 거둠").toHaveCount(0);
});

// 같은 이름의 읽기를 한 화면에서 여러 번(학생마다 · 반마다 · 이름마다) 부를 때: 못 받은 바로 그 요청을 다시 받아야 띠를 거둔다(총괄 12-31, net_lost.ts).
//   예: 모의고사 '학생 넣기' 창은 이름마다 mockStudents 를 부른다. 이름으로만 셈하던 때는 다른 이름을 찾는 데 성공하면 앞의 못 받은 띠가 걷혔다
test("읽기 하나를 못 받은 띠는 같은 이름의 다른 읽기가 성공해도 남고, 그 읽기를 다시 받으면 거둔다 · 못 받은 것이 둘이면 둘 다 받아야 거둠", async ({ page, request }) => {
  test.setTimeout(120_000);
  const T = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J) => apiCall(request, a, b, T, "weiz");
  const id = (await call("mockCreate", { school_year: 2028, round: 1, title: "가상 띠 1차" })).id, g = await call("mockGet", { id });
  await call("mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2028, round: 1, title: g.exam.title, date: "2026-11-07", conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: [{ id: null, no: "1", area: "대수", max: 10 }], sci: [{ id: null, no: "1", area: "물리", max: 10 }] }, cutoffs: [] });
  const bad = new Set(["가상하나", "가상셋"]);
  await page.route((u) => u.href === API, (r) => {
    const b = r.request().postDataJSON() as J | null;
    return b?.action === "mockStudents" && bad.has(b.q) ? r.fulfill({ status: 500, json: { ok: false, error: `${b.q} 받기 실패` } }) : r.fallback();
  });
  await openAs(page, "owner@test.kr", `/#/weiz/mock/${id}/input`);
  await page.getByRole("button", { name: /학생 넣기/ }).first().click();
  const d = page.getByRole("dialog", { name: "학생 넣기" }), band = page.locator(".net-band:not(.net-here)");
  await expect(d.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
  // 창 안 실패 글을 그려지는 대로 지워 '화면이 알리지 않은 실패'를 만든다(위 시험과 같은 방법)
  await page.evaluate(() => { new MutationObserver(() => { for (const el of document.querySelectorAll("dialog .net-here")) el.remove(); }).observe(document.body, { childList: true, subtree: true }); });
  const find = async (q: string) => {
    const back = page.waitForResponse((r) => { const b = r.request().postDataJSON() as J | null; return b?.action === "mockStudents" && b.q === q; });
    await d.getByLabel("이름 검색").fill(q);
    await d.getByRole("button", { name: "검색", exact: true }).click();
    await back;
    await page.waitForTimeout(800); // 띠는 실패 0.3초 뒤에 뜬다
  };
  await find("가상하나");
  await expect(band).toContainText("가상하나 받기 실패");
  await find("가상둘");
  await expect(d.getByText("넣을 학생이 없습니다.")).toBeVisible();
  await expect(band, "다른 이름을 받은 것으로는 거두지 않음").toContainText("가상하나 받기 실패");
  await prShot(page, 846, "other-read-keeps-band");
  await find("가상셋");
  await expect(band, "띠는 하나 — 나중에 못 받은 것").toHaveCount(1);
  await expect(band).toContainText("가상셋 받기 실패");
  bad.clear();
  await find("가상셋");
  await expect(band, "아직 못 받은 것이 남음").toContainText("가상하나 받기 실패");
  await find("가상하나");
  await expect(band, "모두 받음").toHaveCount(0);
});

// 저장이 끊겨 '저장됐는지 알 수 없습니다' 띠가 뜬 뒤(총괄 12-31): 바로 그 저장(같은 동작 · 같은 대상 · 같은 값)이 다시 성공해야 거둔다.
//   전에는 [닫기] · 주소 바뀜에만 사라져, 다시 눌러 '저장했습니다'가 떠도 띠가 남았다. 다른 칸 · 다른 반의 저장이 된 것으로는 거두지 않는다 — 앞 저장은 여전히 모른다
test("저장이 끊긴 띠: 다른 칸 · 다른 반의 저장이 성공해도 남고, 바로 그 저장이 다시 성공하면 거둔다", async ({ page, request }) => {
  test.setTimeout(120_000);
  const T = await token(request, "owner@test.kr", "원장"), call = (a: string, b: J = {}) => apiCall(request, a, b, T, "weiz");
  await call("classSetup", { kind: "course", name: "가상 띠 과정" });
  const course = (await call("classMeta")).courses.find((c: J) => c.name === "가상 띠 과정").id;
  await call("classSetup", { kind: "term", course_id: course, name: "가상 띠 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  for (const name of ["가상하나반", "가상둘반"]) await call("classSetup", { kind: "class", course_id: course, name });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${(await call("classMeta")).terms.find((t: J) => t.name === "가상 띠 학기").id}/setup`);
  const band = page.locator("#net .net-band"), d = page.getByRole("dialog", { name: "반 고치기", exact: true });
  const edit = async (name: string) => { await page.getByRole("button", { name: `${name} 고치기`, exact: true }).click(); await expect(d).toBeVisible(); };
  const save = () => d.getByRole("button", { name: "저장", exact: true }).click();
  const stays = async (why: string) => {
    await expect(d).toHaveCount(0, { timeout: 15_000 }); // 저장되면 창이 닫힘
    await page.waitForTimeout(600);
    await expect(band, why).toContainText("저장됐는지 알 수 없습니다");
    await expect(band.getByRole("button", { name: "다시 불러오기" })).toBeVisible();
  };
  await edit("가상하나반");
  await d.getByLabel("이름", { exact: true }).fill("가상끊긴반");
  const cut = await failAction(page, "setupCell", "cut");
  await save();
  await expect(band).toContainText("저장됐는지 알 수 없습니다", { timeout: 15_000 });
  cut.off();
  // 같은 반의 다른 칸
  await d.getByLabel("이름", { exact: true }).fill("가상하나반");
  await d.getByLabel(/^정원/).fill("7");
  await save();
  await stays("같은 반의 다른 칸(정원) 저장이 됨 → 띠 남음");
  // 다른 반의 같은 칸
  await edit("가상둘반");
  await d.getByLabel("이름", { exact: true }).fill("가상둘째반");
  await save();
  await stays("다른 반의 저장이 됨 → 띠 남음");
  await prPhoto(page, 948, "band-stays"); await prPhoto(page, 948, "band-stays-1280", 1280);
  // 바로 그 저장
  await edit("가상하나반");
  await d.getByLabel("이름", { exact: true }).fill("가상끊긴반");
  await save();
  await expect(d).toHaveCount(0, { timeout: 15_000 });
  await expect(band, "바로 그 저장이 다시 됨 → 띠 없음").toHaveCount(0);
  await page.waitForTimeout(600);
  await expect(band).toHaveCount(0);
  await prPhoto(page, 948, "band-gone"); await prPhoto(page, 948, "band-gone-1280", 1280);
  expect((await call("classMeta")).classes.map((c: J) => c.name).sort()).toEqual(["가상끊긴반", "가상둘째반"].sort());
});
