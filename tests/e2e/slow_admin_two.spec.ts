// 관리 나머지를 네 길로 걷는다: 계정 · 권한(317 · 318), 센터 · 학교 · 선생님(320), 로고(325) + 바뀐 내역 · 메뉴 켜기·끄기 · 같은 학생 확인 · AI 모델의 남은 길.
//   ① 답이 오기 전에 다음 일 ② 차례를 바꾸거나 조건을 건 채 ③ 다른 분이 그사이 고침 ④ 친 직후 나감(관리에는 내보내기가 없어 '친 직후 다른 화면으로'를 본다).
//   혼자 쓰는데 '다른 창이 먼저 바꿨습니다'가 뜨지 않고, 고친 사람 · 고친 자리에만 들어가야 한다. 첫 두 길의 나머지는 slow_filter_admin. 자료는 모두 지어낸 가상 자료. 실제 AI 는 부르지 않는다.
import { execFileSync } from "node:child_process";
import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 150_000 });
const A = "weiz", B = "yonsei", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", shot = shooter("slow_admin_two"), CA = "(select id from org.centers where workspace_id = 'weiz' and kind = 'current' order by sort, id limit 1)";
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" }), WHO = ["가하나", "나두리", "다세찬", "라네모"], mail = (n: string) => `sat${WHO.indexOf(n)}@test.kr`;
let call: (a: string, b?: J, ws?: string) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); const rq = await playwright.request.newContext(); S.owner = await token(rq, OWNER, "가상원장"); const c = (a: string, b: J = {}, ws = A) => apiCall(rq, a, b, S.owner, ws);
  sql(`update core.workspace_areas set ready = true;
    insert into core.audit_log (workspace_id, area, email, action, detail) select 'weiz', 'students', '', '가상 기록 하나', jsonb_build_object('n', '가상하나' || g) from generate_series(1, 230) g;
    insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${CA}, '가람중', '중');
    insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref)
      select 'weiz', 'naesin', v.y, ${CA}, 1, '중간', '수학', 'naesin.results:' || v.y || '1중간' from (values (2023), (2024), (2025)) v(y);
    insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
      select a.id, a.center_id, v.n, s.id, s.name, v.g, 80, 'legacy', 'b' || v.i
      from (values (7, '라온', '20241중간', '중1'), (8, '라온', '20251중간', '중1'), (9, '사랑', '20231중간', '중2'), (10, '사랑', '20241중간', '중2')) v(i, n, e, g)
      join assess.assessments a on a.legacy_ref = 'naesin.results:' || v.e join org.schools s on s.workspace_id = 'weiz' and s.name = '가람중';
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
      select 'weiz', 'naesin', 'grp:weiz|' || ${CA} || '|' || v.n || '|0|' || v.g, jsonb_build_object('kind', 'q_multi', 'rows', 1), '{}', 'r' from (values ('라온', 2024), ('라온', 2025), ('사랑', 2022), ('사랑', 2023)) v(n, g);
    insert into core.settings (key, value) values ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  for (const n of WHO) await c("userSave", { email: mail(n), name: n, status: "approved", memberships: [{ workspace_id: A, area: "students", role: "viewer", center_ids: null }] });
  for (const n of ["가상선생갑", "가상선생을"]) await c("staffSave", { name: n, subjects: ["수학"], active: true });
  await c("staffSave", { name: "가상비선생", subjects: [], active: true }, B); await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}, ws = A) => apiCall(request, a, b, S.owner, ws); await page.setViewportSize({ width: 1707, height: 897 }); });

const enter = async (p: Page, path: string, ws = A) => { await openAs(p, OWNER, `/#/${ws}/admin/${path}`, 45_000); await listen(p); }, to = async (p: Page, path: string, ws = A) => { await p.evaluate((u) => { location.hash = u; }, `#/${ws}/admin/${path}`); await p.waitForTimeout(300); };
const toasts = (p: Page) => p.locator("#toasts"), dlg = (p: Page, n: string) => p.getByRole("dialog", { name: n, exact: true }), fix = (p: Page, n: string) => p.getByRole("button", { name: `${n} 고치기`, exact: true }), name = (p: Page, d: string, l = "이름 (60자까지)") => dlg(p, d).getByLabel(l, { exact: true }), save = (p: Page, d: string) => dlg(p, d).getByRole("button", { name: "저장", exact: true });
const user = async (n: string) => ((await call("userList")).users as J[]).find((u) => u.email === mail(n)), staff = async (ws = A) => (await call("orgList", {}, ws)).staff as J[], card = (p: Page, k: string) => p.locator(`.card[data-org=${k}]`), rows = (p: Page, k: string) => card(p, k).locator("tbody tr");
/** 혼자 쓰는데 '먼저 바꿨습니다' 상자가 없음 */
const alone = (p: Page, why: string) => expect.soft(p.getByTestId("user-changed").or(p.getByTestId("org-changed")), why).toHaveCount(0);
function png(w: number): Buffer {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const chunk = (t: string, d: Buffer) => { const h = Buffer.alloc(4), e = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]); h.writeUInt32BE(d.length); e.writeUInt32BE(crc(td)); return Buffer.concat([h, td, e]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(w, 4); ihdr[8] = 8; ihdr[9] = 6; const raw = Buffer.alloc((w * 4 + 1) * w);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) raw.set((x + y) % 32 < 16 ? [30, 90, 160, 255] : [220, 170, 40, 255], y * (w * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

test("1 (318 · ①) 계정을 고쳐 저장하고 새 목록이 오기 전에 같은 계정 · 다른 계정을 또 고침 → 혼자인데 막히지 않고 둘 다 저장", async ({ page }) => {
  await enter(page, "users"); await fix(page, "가하나").click(); await name(page, "계정 고치기").fill("가하나고침"); const h = await holdAnswers(page, ["userList"]); await save(page, "계정 고치기").click(); await h.wait(1); await expect(dlg(page, "계정 고치기")).toBeHidden(LOAD);
  await fix(page, "나두리").click(); await name(page, "계정 고치기").fill("나두리고침"); await save(page, "계정 고치기").click(); await expect.soft(dlg(page, "계정 고치기"), "다른 계정은 그대로 저장").toBeHidden(LOAD); await alone(page, "다른 계정"); await page.keyboard.press("Escape");
  await page.getByRole("row", { name: new RegExp(mail("가하나")) }).getByRole("button", { name: /고치기$/ }).click(); await expect.soft(fix(page, "가하나고침").or(fix(page, "가하나")), "새 목록을 기다려 염").toHaveText("여는 중…"); await h.free(); const x = name(page, "계정 고치기"); await expect(x).toBeVisible(LOAD); await shot(page, "1_다시연창"); const shown = await x.inputValue(); await x.fill("가하나두번째"); await save(page, "계정 고치기").click(); await page.waitForTimeout(1500); await shot(page, "1_두번째저장"); console.log("1 다시 연 창의 이름:", shown);
  expect.soft(shown, "다시 연 창에 방금 저장한 이름").toBe("가하나고침"); await alone(page, "혼자인데 다른 창이 바꿨다고 하지 않음"); if (await dlg(page, "계정 고치기").count()) { await page.keyboard.press("Escape"); const q = page.locator("dialog[open]").getByRole("button", { name: /닫기|버리/ }); if (await q.count()) await q.last().click(); }
  expect.soft([(await user("가하나"))!.name, (await user("나두리"))!.name]).toEqual(["가하나두번째", "나두리고침"]);
});

test("1-2 (318 · ①) 저장 답을 기다리며 다른 메뉴로 가려 함 · 창 밖을 누름 → '저장하는 중' 물음 · 옮겨도 한 번만 저장되고 간 화면 그대로", async ({ page }) => {
  await enter(page, "users"); await fix(page, "다세찬").click(); await name(page, "계정 고치기").fill("다세찬고침"); const h = await holdAnswers(page, ["userSave"]); await save(page, "계정 고치기").click(); await h.wait(1); await expect.soft(save(page, "계정 고치기"), "두 번 눌리지 않음").toBeDisabled();
  await to(page, "logs"); const ask = page.locator("dialog[open]").last(); await expect.soft(ask).toContainText("저장하는 중입니다"); await shot(page, "1_2_저장중물음"); const go = ask.getByRole("button", { name: "옮기기", exact: true }); if (await go.count()) await go.click(); await h.free(); await page.waitForTimeout(1500);
  expect.soft(h.hit.length).toBe(1); expect.soft(new URL(page.url()).hash, "간 화면 그대로").toContain("/admin/logs"); await expect.soft(page.locator("dialog[open]")).toHaveCount(0); expect.soft((await user("다세찬"))!.name).toBe("다세찬고침"); await to(page, "users"); await expect.soft(page.getByRole("row", { name: new RegExp(mail("다세찬")) }), "돌아온 목록도 새 이름").toContainText("다세찬고침", LOAD); await quiet(page, "실패 글 없음");
});

test("2 (318 · ②) 이름 차례를 거꾸로 한 채 고쳐 줄 자리가 바뀜 · 권한 칸을 펼친 채 → 연 사람이 고쳐지고 펼친 칸은 그 사람에게", async ({ page }) => {
  await enter(page, "users"); const head = page.locator("main thead").getByRole("button", { name: /이름/ }).or(page.locator("main thead th").filter({ hasText: "이름" })).first(), order = async () => (await page.locator("main tbody tr").allInnerTexts()).map((x) => /sat\d@test\.kr/.exec(x)?.[0] ?? "").filter(Boolean), row = (n: string) => page.getByRole("row", { name: new RegExp(mail(n)) });
  await head.click(); await page.waitForTimeout(300); const o0 = await order(); await row("라네모").locator(".perm-sum").first().click(); await expect(row("라네모").locator(".perm-sum").first()).toHaveAttribute("aria-expanded", "true");
  await fix(page, "라네모").click(); await name(page, "계정 고치기").fill("가가라네모"); const h = await holdAnswers(page, ["userList"]); await save(page, "계정 고치기").click(); await h.wait(1); await h.free(); await expect.poll(order, LOAD).not.toEqual(o0); await shot(page, "2_자리바뀜");
  await expect.soft(row("라네모").locator(".perm-sum").first(), "펼친 칸은 그 사람").toHaveAttribute("aria-expanded", "true"); expect.soft(await page.locator(".perm-sum[aria-expanded=true]").count()).toBe(1);
  // 바뀐 차례의 맨 아래 줄을 열면 그 줄의 사람
  const last = (await order()).at(-1)!; await page.getByRole("row", { name: new RegExp(last) }).getByRole("button", { name: /고치기$/ }).click(); await expect.soft(dlg(page, "계정 고치기").getByLabel("이메일(구글 계정)", { exact: true })).toHaveValue(last); await page.keyboard.press("Escape"); await quiet(page, "실패 글 없음");
});

test("3 (317 · ③) 목록을 연 사이 다른 원장이 계정을 넣음 · 지움 → 같은 주소로 추가해도 덮지 않음 · 지운 계정은 되살리지 않음 · 다시 들어오면 새 목록", async ({ page }) => {
  await call("userSave", { email: "sat8@test.kr", name: "가상곧지움", status: "approved", memberships: [] }); await enter(page, "users"); await expect(fix(page, "가상곧지움")).toBeVisible(LOAD);
  await call("userSave", { email: "sat9@test.kr", name: "가상먼저넣음", status: "approved", memberships: [{ workspace_id: A, area: "students", role: "editor", center_ids: null }] }); await call("userDelete", { email: "sat8@test.kr" });
  await page.getByRole("button", { name: "+ 계정 추가" }).click(); const d = dlg(page, "계정 추가"); await d.getByLabel("이메일(구글 계정)", { exact: true }).fill("sat9@test.kr"); await name(page, "계정 추가").fill("가상나중넣음"); await save(page, "계정 추가").click(); await expect(d.getByTestId("user-changed")).toBeVisible(LOAD); await shot(page, "3_이미있음");
  await d.getByTestId("user-changed").getByRole("button", { name: "다시 불러오기" }).click(); const f = dlg(page, "계정 고치기"); await expect(f.getByLabel("이름 (60자까지)", { exact: true })).toHaveValue("가상먼저넣음", LOAD); await page.keyboard.press("Escape"); const u9 = ((await call("userList")).users as J[]).find((u) => u.email === "sat9@test.kr")!; expect.soft([u9.name, u9.memberships.length]).toEqual(["가상먼저넣음", 1]); await expect.soft(fix(page, "가상곧지움"), "새로 받은 목록에는 지운 계정이 없음").toHaveCount(0);
  // 목록이 옛것인 채 지운 계정을 고쳐 저장
  await call("userSave", { email: "sat8@test.kr", name: "가상곧지움", status: "approved", memberships: [] }); await page.reload(); await fix(page, "가상곧지움").click(LOAD); await call("userDelete", { email: "sat8@test.kr" }); await name(page, "계정 고치기").fill("가상되살림"); await save(page, "계정 고치기").click(); await expect(dlg(page, "계정 고치기").getByTestId("user-changed")).toContainText("삭제되었습니다", LOAD); await dlg(page, "계정 고치기").getByTestId("user-changed").getByRole("button", { name: "다시 불러오기" }).click(); await expect(toasts(page)).toContainText("그사이 삭제되었습니다", LOAD); expect.soft(((await call("userList")).users as J[]).some((u) => u.email === "sat8@test.kr"), "되살아나지 않음").toBe(false);
});

test("3-2 (317 · ③) 계정 목록을 본 뒤 다른 메뉴에 있는 사이 새 신청이 들어옴 → 다시 들어오면 그 신청이 보임", async ({ page, request }) => {
  await enter(page, "users"); await expect(fix(page, "가상원장")).toBeVisible(LOAD); await to(page, "logs"); await token(request, "sat7@test.kr", "가상새신청"); await to(page, "users"); await page.waitForTimeout(2500); await shot(page, "3_2_다시들어옴");
  await expect.soft(page.getByRole("row", { name: /sat7@test\.kr/ }), "새로 고치지 않아도 새 신청이 보임").toBeVisible();
});

test("4 (320 · ①) 명부를 받는 중에 작업공간을 오감 → 늦은 앞 작업공간의 명부가 덮지 않음 · 그 명부로 고치지 않음", async ({ page }) => {
  await enter(page, "org", B); await expect(rows(page, "staff").filter({ hasText: "가상비선생" })).toHaveCount(1, LOAD);
  // 작업공간 A 의 답만 붙든다: A 로 갔다가 바로 B 로
  let free: () => void = () => {}; const gate = new Promise<void>((f) => { free = f; }); let held = 0; await page.route("**/api", async (r) => { const b = r.request().postDataJSON?.() as J | null; if (b?.action !== "orgList" || b.ws !== A) return r.fallback(); const x = await r.fetch(); held++; await gate; await r.fulfill({ response: x }).catch(() => undefined); });
  await to(page, "org", A); await expect.poll(() => held, LOAD).toBeGreaterThan(0); await to(page, "org", B); await expect(rows(page, "staff").filter({ hasText: "가상비선생" })).toHaveCount(1, LOAD); free(); await page.waitForTimeout(1500); await shot(page, "4_앞작업공간답");
  await expect.soft(rows(page, "staff").filter({ hasText: "가상비선생" }), "B 의 명부 그대로").toHaveCount(1); await expect.soft(rows(page, "staff").filter({ hasText: "가상선생갑" }), "A 의 선생님이 섞이지 않음").toHaveCount(0);
});

test("5 (320 · ① · ④) 이름만 넣고 추가한 답이 늦은 사이 다른 관리 화면에 다녀옴 · 쓰다 만 이름은 남음 → 한 번만 들어감", async ({ page }) => {
  await enter(page, "org"); const q = page.getByRole("textbox", { name: "추가할 선생님 이름" }), add = card(page, "staff").locator("[data-act=staff-quick]"); await q.fill("가상바로추가"); const h = await holdAnswers(page, ["staffSave"]); await add.click(); await h.wait(1); await to(page, "logs"); await to(page, "org"); await expect.soft(add, "답을 기다리는 동안 잠김").toBeDisabled(); await h.free(); await expect(rows(page, "staff").filter({ hasText: "가상바로추가" })).toHaveCount(1, LOAD); await expect.soft(q).toHaveValue(""); expect.soft((await staff()).filter((x) => x.name === "가상바로추가").length).toBe(1);
  await q.fill("가상쓰다만"); await to(page, "areas"); await to(page, "org"); await expect.soft(q, "쓰다 만 이름").toHaveValue("가상쓰다만", LOAD); await q.fill(""); await quiet(page, "실패 글 없음"); await shot(page, "5_바로추가");
});

test("5-2 (320 · ①) 선생님을 고쳐 저장하고 새 명부가 오기 전에 같은 분을 또 고침 → 혼자인데 막히지 않음", async ({ page }) => {
  await enter(page, "org"); const memo = () => dlg(page, "선생님 고치기").getByLabel("비고 (500자까지)", { exact: true }); await fix(page, "가상선생갑").click(); await memo().fill("첫째 비고"); const h = await holdAnswers(page, ["orgList"]); await save(page, "선생님 고치기").click(); await h.wait(1); await expect(dlg(page, "선생님 고치기")).toBeHidden(LOAD);
  await fix(page, "가상선생갑").click(); await expect.soft(fix(page, "가상선생갑"), "새 명부를 기다려 염").toHaveText("여는 중…"); await h.free(); await expect(memo()).toBeVisible(LOAD); const shown = await memo().inputValue(); await dlg(page, "선생님 고치기").getByLabel("직함 (20자까지, 예: 팀장)", { exact: true }).fill("팀장"); await save(page, "선생님 고치기").click(); await page.waitForTimeout(1500); await shot(page, "5_2_두번째저장"); console.log("5-2 다시 연 창의 비고:", JSON.stringify(shown)); expect.soft(shown, "방금 저장한 비고").toBe("첫째 비고"); await alone(page, "혼자인데 다른 창이 바꿨다고 하지 않음");
  const s = (await staff()).find((x) => x.name === "가상선생갑")!; expect.soft([s.memo, s.title], "둘 다 저장").toEqual(["첫째 비고", "팀장"]);
});

test("6 (320 · ③) 창을 연 사이 다른 분이 그 학교를 지움 · 그 센터를 끔 → 덮지 않고 알림 · 다시 불러오면 지금 값 · 되살리지 않음", async ({ page }) => {
  await call("schoolSave", { name: "가상곧지울중", level: "중", center_id: null, active: true }); await enter(page, "org"); await fix(page, "가상곧지울중").click(LOAD); const s = ((await call("orgList")).schools as J[]).find((x) => x.name === "가상곧지울중")!; await call("schoolDelete", { id: s.id, stamp: s.stamp });
  await name(page, "학교 고치기", "이름 (40자까지)").fill("가상되살린중"); await save(page, "학교 고치기").click(); const box = dlg(page, "학교 고치기").getByTestId("org-changed"); await expect(box).toBeVisible(LOAD); await shot(page, "6_지운학교"); await box.getByRole("button", { name: "다시 불러오기" }).click(); await expect(toasts(page)).toContainText("그사이 삭제되었습니다", LOAD); await expect.soft(rows(page, "school").filter({ hasText: /가상곧지울중|가상되살린중/ })).toHaveCount(0);
  await fix(page, "가상선생을").click(); const t = (await staff()).find((x) => x.name === "가상선생을")!; await call("staffSave", { ...t, memo: "먼저 쓴 비고" }); await dlg(page, "선생님 고치기").getByLabel("직함 (20자까지, 예: 팀장)", { exact: true }).fill("부장"); await save(page, "선생님 고치기").click(); const b2 = dlg(page, "선생님 고치기").getByTestId("org-changed"); await expect(b2).toBeVisible(LOAD); await b2.getByRole("button", { name: "다시 불러오기" }).click(); await expect(dlg(page, "선생님 고치기").getByLabel("비고 (500자까지)", { exact: true })).toHaveValue("먼저 쓴 비고", LOAD);
  await dlg(page, "선생님 고치기").getByLabel("직함 (20자까지, 예: 팀장)", { exact: true }).fill("부장"); await save(page, "선생님 고치기").click(); await expect(dlg(page, "선생님 고치기")).toBeHidden(LOAD); const u = (await staff()).find((x) => x.name === "가상선생을")!; expect.soft([u.memo, u.title]).toEqual(["먼저 쓴 비고", "부장"]);
});

test("7 (325 · ① · ③) 로고: 한 자리의 답이 늦은 사이 다른 자리 · 다른 작업공간에도 올리고 다른 관리 화면에 다녀옴 → 자리마다 제 그림 · 다른 창에서 지운 것도 맞음", async ({ page }) => {
  await enter(page, "settings"); const slot = (ws: string, s: string) => page.locator(`.brand-ws[data-ws="${ws}"] .brand-slot[data-slot="${s}"]`), up = (ws: string, s: string, w: number) => slot(ws, s).locator("input[type=file]").setInputFiles({ name: "가상로고.png", mimeType: "image/png", buffer: png(w) }), on = (ws: string, s: string) => slot(ws, s).locator(".chip", { hasText: "올림" });
  await expect(slot(A, "doc")).toBeVisible(LOAD); const h = await holdAnswers(page, ["brandSave"]); await up(A, "doc", 200); await h.wait(1); await up(A, "icon", 96); await up(B, "doc", 160); await h.wait(3); await expect.soft(slot(A, "doc").locator("button").first()).toContainText("올리는 중"); await to(page, "users"); await to(page, "settings"); await expect.soft(slot(A, "doc").locator("button").first(), "돌아와도 올리는 중").toContainText("올리는 중"); await h.free();
  for (const [w, s] of [[A, "doc"], [A, "icon"], [B, "doc"]]) await expect.soft(on(w, s), `${w} ${s}`).toHaveCount(1, LOAD); await expect.soft(on(B, "icon"), "올리지 않은 자리").toHaveCount(0); await expect.soft(toasts(page)).toContainText(/로고를 올렸습니다\((200×200|96×96|160×160)/); await shot(page, "7_올린뒤");
  const size = (ws: string, s: string) => slot(ws, s).locator("img").first().evaluate((x) => (x as HTMLImageElement).naturalWidth); expect.soft([await size(A, "doc"), await size(A, "icon"), await size(B, "doc")]).toEqual([200, 96, 160]);
  // 다른 창에서 먼저 지운 자리를 [삭제]
  await apiClear(A, "icon"); await slot(A, "icon").getByRole("button", { name: "삭제" }).click(); await page.locator("dialog[open]").last().getByRole("button", { name: "삭제", exact: true }).click(); await expect.soft(on(A, "icon")).toHaveCount(0, LOAD); await expect.soft(on(A, "doc"), "다른 자리는 그대로").toHaveCount(1); await quiet(page, "실패 글 없음");
});
const apiClear = (ws: string, slot: string) => call("brandClear", { ws, slot }, ws);

test("8 (321 · ② · ③) 바뀐 내역: 종류를 거른 채 새 기록이 생긴 뒤 [이전 기록 더 보기]를 끝까지 → 겹치거나 빠진 줄이 없음", async ({ page }) => {
  await enter(page, "logs"); const n = async () => (await page.locator(".log-card tbody tr").allInnerTexts()).map((x) => /가상하나\d+/.exec(x)?.[0] ?? "새것"), more = page.getByTestId("log-more"); await page.getByLabel("종류", { exact: true }).selectOption("가상 기록 하나"); await expect.poll(async () => (await n()).length, LOAD).toBe(100);
  sql(`insert into core.audit_log (workspace_id, area, email, action, detail) select 'weiz', 'students', '', '가상 기록 하나', jsonb_build_object('n', '가상나중' || g) from generate_series(1, 7) g`);
  await more.click(); await expect.poll(async () => (await n()).length, LOAD).toBe(200); await more.click(); await expect.poll(async () => (await n()).length, LOAD).toBe(230); const all = await n(); expect.soft(new Set(all).size, "겹친 줄 없음 · 빠진 줄 없음").toBe(230); await expect.soft(more).toHaveCount(0); await shot(page, "8_끝까지"); await quiet(page, "실패 글 없음");
});

test("9 (326 · ③) 메뉴 켜기·끄기: 화면을 연 사이 다른 원장이 먼저 끔 → 내 [끄기]는 아무것도 바꾸지 않고 알림 · 목록과 위 띠가 지금 것으로", async ({ page }) => {
  await enter(page, "areas"); const row = page.locator(".area-card").first().locator("tbody tr").filter({ has: page.locator("td", { hasText: /^모의고사/ }) }).first(), top = page.locator("header.top").getByRole("link", { name: "모의고사", exact: true }); await expect(row).toContainText("켜짐", LOAD); await call("areaReadySet", { workspace_id: A, area: "scores_mock", ready: false, from: true });
  try { await row.getByRole("button", { name: /이 메뉴 끄기$/ }).click(); await page.locator("dialog[open]").getByRole("button", { name: "이 메뉴 끄기", exact: true }).click(); await expect(toasts(page)).toContainText("먼저 바꿨습니다", LOAD); await expect.soft(row).toContainText("꺼짐", LOAD); await expect.soft(top).toHaveCount(0, LOAD); await shot(page, "9_먼저끔"); await row.getByRole("button", { name: /이 메뉴 켜기$/ }).click(); await page.locator("dialog[open]").getByRole("button", { name: "이 메뉴 켜기", exact: true }).click(); await expect.soft(row).toContainText("켜짐", LOAD); await expect.soft(top).toHaveCount(1, LOAD); } finally { sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz'`); }
});

test("10 (322 · ③) 같은 학생 확인: 보고 있는 건을 다른 원장이 먼저 정함 → 두 번 정해지지 않고 까닭이 보이며 목록을 새로 볼 길이 있음", async ({ page }) => {
  await enter(page, "merge"); const side = (n: string) => page.locator(".mq-list a").filter({ hasText: n }); await side("사랑").first().click(LOAD); await expect(page.locator(".mq-card h3")).toHaveText("사랑"); const id = Number(new URLSearchParams(new URL(page.url()).hash.split("?")[1]).get("i")), n0 = ((await call("mergeList", { source: "naesin", done: false })).items as J[]).length; await call("mergeDecide", { id, kind: "separate" });
  await page.locator(".mq-acts").getByRole("button", { name: /^다른 학생으로 두기/ }).click(); await page.waitForTimeout(1500); await shot(page, "10_먼저정함"); const text = (await page.locator("main").innerText()).replace(/\s+/g, " "); console.log("10 알림:", /[^.]*이미 고른[^.]*\.[^.]*\.?/.exec(text)?.[0] ?? "없음"); expect.soft(text, "까닭").toMatch(/이미 (고른|정한) 건/);
  expect.soft(((await call("mergeList", { source: "naesin", done: false })).items as J[]).length, "한 번만 정해짐").toBe(n0 - 1); await expect.soft(page.getByRole("tab", { name: /내신/ }), "막힌 뒤 목록 · 수가 지금 것으로").toContainText(`아직 안 정한 것 ${n0 - 1}건`); await expect.soft(page.locator(".mq-list a")).toHaveCount(n0 - 1);
});

test("11 (④) AI 모델: 이름을 치고 바로 다른 메뉴 · 작업공간을 누름 → 먼저 물음 · 머물면 친 글 그대로 · 저장하면 다시 묻지 않음", async ({ page }) => {
  await enter(page, "settings"); const c = page.locator('[aria-label="AI 기능별 모델"]').first(), x = c.getByRole("textbox", { name: / 모델 차례$/ }).first(); await expect(x).toBeVisible(LOAD); await x.fill("fake-now"); await page.locator("header.top").getByRole("link", { name: "학생", exact: true }).click(); const ask = page.locator("dialog[open]").last(); await expect(ask).toContainText("저장하지 않은 AI 모델", LOAD); await page.keyboard.press("Escape"); await expect.soft(x).toHaveValue("fake-now");
  await page.locator(".top").getByRole("tab").nth(1).click(); await page.waitForTimeout(800); const n = await page.locator("dialog[open]").count(); console.log("11 작업공간을 바꿀 때:", n ? "물음" : "물음 없음", new URL(page.url()).hash); if (n) await page.keyboard.press("Escape"); else await to(page, "settings"); await expect.soft(x, "친 글이 말없이 없어지지 않음").toHaveValue("fake-now", LOAD);
  await c.getByRole("button", { name: "저장", exact: true }).click(); await page.waitForTimeout(800); if (await page.locator("dialog[open]").count()) await page.locator("dialog[open]").last().getByRole("button", { name: /저장/ }).last().click(); await expect(toasts(page)).toContainText("AI 모델을 저장했습니다", LOAD); await page.locator("header.top").getByRole("link", { name: "학생", exact: true }).click(); await expect.soft(page.getByLabel("학생 검색")).toBeVisible(LOAD); await quiet(page, "실패 글 없음");
});
