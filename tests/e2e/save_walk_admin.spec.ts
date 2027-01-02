// 저장 걷기 — 관리: 계정·권한 편집 창 · 기준 자료(강사 편집 창) · 로고 올리기.
//   [삭제] 두 번 누르기: 저장하는 동안 막힌 본문을 누른 것이 창 바깥으로 읽히지 않음(총괄 01-01).
//   동작마다: 넣기 → 새로 고침 → 그대로 · 두 창에서 같은 것을 고침(늦은 쪽은 덮지 않고 안내) · 서버 오류·끊김 때 거짓 저장됨 없음 + 쓴 것 남음.
//   이미 다른 시험이 보는 것: 강사 편집 창을 연 사이 다른 창이 먼저 바꿈(admin SV2) · 로고 형식 거절(brand) · 원장 보호 거절(admin SV6).
//   로고 자리는 판(ver) 확인 없이 늦게 올린 그림이 그 자리 그림이 된다(그림 바꾸기라 일부러 — 보고서 표).
//   관리 화면은 두 작업공간이 함께 쓰므로 모두 두 작업공간에서 돈다. 자료는 모두 지어낸 가상 자료.
import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { failAction, lastToast, noFalseSaved, secondWindow } from "./save_walk_kit";
import { failShown } from "./toast_kit";
import { API } from "./urls";

for (const WS of ["weiz", "yonsei"]) test.describe(`작업공간 ${WS === "weiz" ? "A" : "B"}`, () => {
  test.describe.configure({ mode: "serial", timeout: 120_000 }); // 실패 두 번(500·끊김) + 다시 저장 + 새로 고침을 한 시험에서 하므로 기본 30초로는 모자람
  test.beforeAll(resetDb);
  const S: J = {};
  const call = (rq: import("@playwright/test").APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, WS);
  const EM = "sw-adm-u@test.kr";
  const userOf = async (rq: import("@playwright/test").APIRequestContext) => ((await call(rq, "userList")).users as J[]).find((u) => u.email === EM);
  const userDlg = async (page: Page) => {
    await page.getByRole("button", { name: "가상걷기계정 고치기" }).click();
    const d = page.getByRole("dialog", { name: "계정 고치기" });
    await expect(d).toBeVisible();
    return d;
  };

  test("준비: 원장 토큰 · 가상 계정 하나 · 가상 선생님 하나(API)", async ({ request }) => {
    S.owner = await token(request, "owner@test.kr", "원장");
    await call(request, "userSave", { email: EM, name: "가상걷기계정", status: "approved", memberships: [{ workspace_id: WS, area: "students", role: "viewer", center_ids: null }] });
    await call(request, "staffSave", { name: "가상걷기강사", subjects: ["수학"] });
  });

  test("계정 편집: 서버 오류·끊김이면 창이 열린 채 고친 이름이 남고 '저장했습니다' 없음 → 다시 저장 · 새로 고쳐도 그대로", async ({ page, request }) => {
    await openAs(page, "owner@test.kr", `/#/${WS}/admin/users`);
    const d = await userDlg(page);
    const nm = d.getByLabel("이름 (60자까지)");
    await nm.fill("가상걷기계정고침");
    for (const how of ["500", "cut"] as const) {
      const f = await failAction(page, "userSave", how);
      await d.getByRole("button", { name: "저장" }).click();
      await expect.poll(() => f.hit.length).toBeGreaterThan(0);
      await expect(d.getByTestId("form-error"), `${how}: 창 안 실패 글`).toBeVisible();
      await noFalseSaved(page, /^저장했습니다/);
      await expect(d, `${how}: 창이 열린 채`).toBeVisible();
      await expect(nm, `${how}: 고친 이름 남음`).toHaveValue("가상걷기계정고침");
      f.off();
    }
    expect((await userOf(request)).name, "실패하는 동안 서버는 그대로").toBe("가상걷기계정");
    await d.getByRole("button", { name: "저장" }).click();
    await expect(lastToast(page)).toContainText("저장했습니다.");
    await expect(d).toBeHidden();
    await page.reload();
    await expect(page.getByRole("row", { name: /sw-adm-u@test.kr/ })).toContainText("가상걷기계정고침", { timeout: 15_000 });
  });

  test("계정 편집: 두 창 — 늦게 저장한 창은 '다른 창이 먼저 바꿨습니다' + [다시 불러오기] · 서버는 먼저 것 · 늦은 창의 고친 값은 칸에", async ({ page, browser, request }) => {
    await openAs(page, "owner@test.kr", `/#/${WS}/admin/users`);
    const b = await secondWindow(browser, "owner@test.kr", `/#/${WS}/admin/users`);
    await page.getByRole("button", { name: "가상걷기계정고침 고치기" }).click();
    await b.getByRole("button", { name: "가상걷기계정고침 고치기" }).click();
    const da = page.getByRole("dialog", { name: "계정 고치기" }), db = b.getByRole("dialog", { name: "계정 고치기" });
    await da.getByLabel("이름 (60자까지)").fill("가상먼저창");
    await da.getByRole("button", { name: "저장" }).click();
    await expect(da).toBeHidden();
    await db.getByLabel("이름 (60자까지)").fill("가상늦은창");
    await db.getByRole("button", { name: "저장" }).click();
    await expect(db.getByTestId("user-changed"), "늦은 창에는 안내").toContainText("먼저 바꿨습니다");
    await expect(db.getByLabel("이름 (60자까지)"), "늦은 창의 고친 값은 칸에 남음").toHaveValue("가상늦은창");
    expect((await userOf(request)).name, "덮이지 않음").toBe("가상먼저창");
    await b.context().close();
  });

  test("기준 자료(선생님 편집): 서버 오류·끊김이면 창이 열린 채 쓴 메모가 남음 → 다시 저장 · 새로 고쳐도 그대로", async ({ page, request }) => {
    await openAs(page, "owner@test.kr", `/#/${WS}/admin/org`);
    await page.locator(".card[data-org=staff]").getByRole("button", { name: "가상걷기강사 고치기" }).click();
    const d = page.getByRole("dialog", { name: "선생님 고치기" });
    const memo = d.getByLabel("비고 (500자까지)");
    await memo.fill("가상 걷기 메모");
    for (const how of ["500", "cut"] as const) {
      const f = await failAction(page, "staffSave", how);
      await d.getByRole("button", { name: "저장" }).click();
      await expect.poll(() => f.hit.length).toBeGreaterThan(0);
      await expect(d.getByTestId("form-error"), `${how}: 창 안 실패 글`).toBeVisible();
      await noFalseSaved(page, /저장했습니다/);
      await expect(memo, `${how}: 메모 남음`).toHaveValue("가상 걷기 메모");
      f.off();
    }
    const memoOf = async () => ((await call(request, "orgList")).staff as J[]).find((s) => s.name === "가상걷기강사").memo;
    expect(await memoOf() ?? "").toBe("");
    await d.getByRole("button", { name: "저장" }).click();
    await expect(d).toBeHidden();
    expect(await memoOf()).toBe("가상 걷기 메모");
    await page.reload();
    await page.locator(".card[data-org=staff]").getByRole("button", { name: "가상걷기강사 고치기" }).click();
    await expect(page.getByRole("dialog", { name: "선생님 고치기" }).getByLabel("비고 (500자까지)")).toHaveValue("가상 걷기 메모");
  });

  /** 뜻 없는 정사각 PNG(RGBA) */
  function png(w: number): Buffer {
    const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(w, 4); ihdr[8] = 8; ihdr[9] = 6;
    const raw = Buffer.alloc((w * 4 + 1) * w);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) raw.set((x + y) % 32 < 16 ? [30, 90, 160, 255] : [220, 170, 40, 255], y * (w * 4 + 1) + 1 + x * 4);
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  }

  test("로고 올리기: 서버 오류·끊김이면 실패 알림 · '올림'이 되지 않음(있던 대로) → 다시 올리면 올림 · 새로 고쳐도 그대로", async ({ page }) => {
    await openAs(page, "owner@test.kr", `/#/${WS}/admin/settings`);
    const slot = page.locator(`.brand-ws[data-ws="${WS}"] .brand-slot[data-slot="doc"]`);
    await expect(slot).toBeVisible({ timeout: 15_000 });
    const up = () => slot.locator("input[type=file]").setInputFiles({ name: "가상로고.png", mimeType: "image/png", buffer: png(200) });
    for (const how of ["500", "cut"] as const) {
      const f = await failAction(page, "brandSave", how);
      await up();
      await expect.poll(() => f.hit.length).toBeGreaterThan(0);
      await expect(failShown(page).first(), `${how}: 실패 알림`).toBeVisible();
      await noFalseSaved(page, /올렸습니다/);
      await expect(slot.locator(".chip", { hasText: "올림" }), `${how}: 올림 아님`).toHaveCount(0);
      f.off();
    }
    await up();
    await expect(lastToast(page)).toContainText("올렸습니다");
    await expect(slot.locator(".chip", { hasText: "올림" })).toBeVisible();
    await page.reload();
    await expect(page.locator(`.brand-ws[data-ws="${WS}"] .brand-slot[data-slot="doc"] .chip`, { hasText: "올림" })).toBeVisible({ timeout: 15_000 });
  });

  test("계정 삭제: 묻기([취소]면 그대로) · 서버 오류·끊김이면 남음 · 다른 창이 먼저 바꾼 계정이면 지우지 않고 안내 → 다시 불러와 삭제 · 새로 고쳐도 없음", async ({ page, request }) => {
    const u0 = (await userOf(request))!;
    await openAs(page, "owner@test.kr", `/#/${WS}/admin/users`);
    const open = async (name: string) => { await page.getByRole("button", { name: `${name} 고치기` }).click(); };
    const d = page.getByRole("dialog", { name: "계정 고치기" }), ask = page.getByRole("dialog", { name: "계정 삭제" });
    await open(u0.name);
    await d.getByRole("button", { name: "삭제", exact: true }).click();
    await ask.getByRole("button", { name: "취소" }).click();
    expect(await userOf(request), "취소하면 그대로").toBeTruthy();
    const press = async () => { await d.getByRole("button", { name: "삭제", exact: true }).click(); await ask.getByRole("button", { name: "삭제", exact: true }).click(); };
    for (const how of ["500", "cut"] as const) {
      const f = await failAction(page, "userDelete", how);
      await press();
      await expect.poll(() => f.hit.length, `${how}: 보냄`).toBeGreaterThan(0);
      f.off();
      await expect(d.getByTestId("form-error"), `${how}: 창 안 실패 글`).toBeVisible();
      await noFalseSaved(page, /삭제했습니다/);
    }
    expect(await userOf(request), "실패하는 동안 그대로").toBeTruthy();
    await call(request, "userSave", { email: EM, name: "가상다른창이바꿈", status: "approved", memberships: [{ workspace_id: WS, area: "students", role: "viewer", center_ids: null }] });
    await press();
    await expect(d.getByTestId("user-changed"), "먼저 바뀐 계정은 안내").toContainText("먼저 바꿨습니다", { timeout: 15_000 });
    expect((await userOf(request))?.name, "지우지 않음").toBe("가상다른창이바꿈");
    await d.getByTestId("user-changed").getByRole("button", { name: "다시 불러오기" }).click(); // 앞의 끊긴 저장이 남긴 띠에도 같은 이름의 단추가 있다
    await expect(d.getByLabel("이름 (60자까지)")).toHaveValue("가상다른창이바꿈");
    await press();
    await expect(lastToast(page)).toContainText("삭제했습니다", { timeout: 15_000 });
    await page.reload();
    await expect(page.getByRole("row", { name: /owner@test.kr/ })).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole("row", { name: new RegExp(EM) })).toHaveCount(0);
    expect(await userOf(request)).toBeUndefined();
  });

  test("계정 삭제: 확인 단추를 두 번 눌러도 '닫을까요?'가 뜨지 않음 · 창 바깥은 전처럼 물음 · 저장이 끝나 창이 닫히면 떠 있던 물음도 닫힘", async ({ page, request }) => {
    await call(request, "userSave", { email: EM, name: "가상두번누름", status: "approved", memberships: [{ workspace_id: WS, area: "students", role: "viewer", center_ids: null }] });
    await openAs(page, "owner@test.kr", `/#/${WS}/admin/users`);
    let n = 0, release: () => void = () => {};
    const gate = new Promise<void>((ok) => { release = ok; });
    await page.route(API, async (r) => {
      if ((r.request().postDataJSON() as J | null)?.action === "userDelete") { n++; await gate; }
      await r.fallback();
    });
    await page.getByRole("button", { name: "가상두번누름 고치기" }).click();
    const d = page.getByRole("dialog", { name: "계정 고치기" }), q = page.getByRole("dialog", { name: "닫을까요?" });
    await d.getByRole("button", { name: "삭제", exact: true }).click();
    await page.getByRole("dialog", { name: "계정 삭제" }).getByRole("button", { name: "삭제", exact: true }).dblclick();
    await expect.poll(() => n, "삭제를 보냄").toBe(1);
    await expect(d.locator(".db"), "보내는 동안 본문은 막힘").toHaveAttribute("inert", "");
    const b = (await d.locator(".db").boundingBox())!;
    await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
    await prPhoto(page, 0, "twice-saving");
    await expect(q, "창 안을 누른 것은 바깥이 아님").toHaveCount(0);
    await page.mouse.click(5, 5);
    await expect(q, "바깥을 누르면 전처럼 물음").toContainText("저장하는 중입니다");
    release();
    await expect(d, "삭제가 끝나면 닫힘").toHaveCount(0, { timeout: 15_000 });
    await expect(q, "떠 있던 물음도 함께 닫힘").toHaveCount(0);
    await expect(lastToast(page)).toContainText("삭제했습니다");
    expect(n, "두 번 눌러도 보낸 것은 하나").toBe(1);
    expect(await userOf(request)).toBeUndefined();
  });
});
