// 입시 › 지원·합격을 두 길로 걸음(검수 표 184 ~ 194줄): ① 거른 채로 함 — 지원학교 · 학급 · 찾기 · 연도로 거른 채 고치기 · 링크 · 새 링크 · 끝내기 · 파일 고치기 · 숨기기를 하면 보이는 그 줄에만 된다
//   ② 답이 오기 전에 다음 일을 함 — 늦은 답을 붙잡아 둔 채 다른 학생 · 다른 파일을 누르거나 작업공간을 옮겨도, 늦은 답이 지금 것(복사한 링크 · 목록 · 창)을 바꾸지 않는다.
//   진짜 시험 서버에 저장하고 DB 로 확인한다. 파일 주소 · 큰 백업만 가짜 응답. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_two_apply");
const KIDS = ["가상걸음갑", "가상걸음을", "가상걸음병"] as const;
const WS = { weiz: { name: "작업공간 A", s1: "가상걸음과학고", s2: "가상두걸음과학고", target: "과학고 지원학교" }, yonsei: { name: "작업공간 B", s1: "가상걸음외고", s2: "가상두걸음외고", target: "지원학교" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

let tk = "";
const call = (ws: Ws, a: string, b: J = {}) => apiCall(S.rq, a, b, tk, ws);
test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  const rq = S.rq = await rqNew.newContext(); tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) {
    for (const s of [WS[ws].s1, WS[ws].s2]) await call(ws, "admEssaySchoolSave", { school_name: s, school_year: null, include_spaces: true, questions: [{ label: "가상 문항", content: "가상 내용", limit_chars: 800, details: [] }] });
    for (const n of KIDS) {
      const id = (await call(ws, "studentSave", { name: n, school_name: "가상중학교" })).id;
      await call(ws, "studentTrackSave", { student_id: id, school_year: 2028 });
      const t = (await db`select id::int as id from people.student_tracks where student_id = ${id}`)[0].id;
      S[`${ws} ${n}`] = t; S[`${ws} ${n} sid`] = id;
    }
  }
});
test.beforeEach(async () => { // 갑 · 을 = 첫 학교 · A반, 병 = 둘째 학교 · B반. 모두 관리 중
  for (const ws of BOTH) for (const n of KIDS) {
    const t = S[`${ws} ${n}`], one = n === "가상걸음병";
    await db`update people.student_tracks set status = 'active', school_year = 2028 where id = ${t}`;
    const r = ((await call(ws, "admList", { include_done: true })).rows as J[]).find((x) => x.track_id === t)!;
    await call(ws, "admProfileSave", { track_id: t, ver: r.ver, track_ver: r.track_ver, target_school: one ? WS[ws].s2 : WS[ws].s1, ...(ws === "yonsei" ? { class_group: one ? "B반" : "A반" } : {}) });
  }
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const list = async (ws: Ws) => (await call(ws, "admList", { include_done: true })).rows as J[];
const now = async (ws: Ws, k: string) => Object.fromEntries((await list(ws)).filter((r) => KIDS.includes(r.name)).map((r) => [r.name, r[k]]));
const go = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h);
const row = (page: Page, n: string) => page.locator(".adm-list tbody tr").filter({ hasText: n });
const btn = (page: Page, n: string, what: string) => row(page, n).getByRole("button", { name: `${n} ${what}`, exact: true });
const dlg = (page: Page) => page.getByRole("dialog", { name: "지원학교 · 담당" }), toasts = (page: Page) => page.locator("#toasts");
/** 지원·합격 목록을 첫 학교로 걸러 엶: 갑 · 을만 보임 */
async function filtered(page: Page, ws: Ws): Promise<void> {
  await openAs(page, OWNER, `/#/${ws}/apply`, 60_000);
  if (ws === "weiz") await page.getByRole("tab", { name: "과학고", exact: true }).click();
  await page.getByLabel("지원학교", { exact: true }).selectOption({ label: WS[ws].s1 });
  await expect(page.locator(".adm-list tbody tr")).toHaveCount(2);
}
/** 복사한 글을 모음(브라우저 클립보드 대신) */
const clip = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { __c: string[] }; w.__c = [];
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__c.push(t); return Promise.resolve(); } } });
});
const copied = (page: Page) => page.evaluate(() => (window as unknown as { __c: string[] }).__c);
const link = async (ws: Ws, n: string) => (await call(ws, "admLink", { track_id: S[`${ws} ${n}`] })).token as string;
/** action 의 답을 붙잡음(pred 에 맞는 첫 것 하나만). free() 로 놓음 */
async function hold(page: Page, action: string, pred: (b: J) => boolean = () => true, fake?: (b: J) => J) {
  let free = () => {}, n = 0, done = false; const gate = new Promise<void>((ok) => { free = ok; });
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== action || n || !pred(b)) return r.fallback();
    n++;
    if (fake) { const j = fake(b); await gate; done = true; return j.status ? r.fulfill({ status: j.status, json: j.json }) : r.fulfill({ json: j }); }
    const res = await r.fetch(); await gate; done = true; return r.fulfill({ response: res });
  });
  return { free: () => free(), sent: () => n, done: () => done };
}
const late = (page: Page) => page.waitForTimeout(1200); // 늦은 답이 그려질 틈

for (const ws of BOTH) {
  const W = WS[ws];

  test(`${W.name} 184 지원학교로 거른 채 지원학교를 바꿈: 그 학생만 바뀌고 줄이 빠지며, 남은 줄의 [고치기]는 그 줄의 학생`, async ({ page }) => {
    await filtered(page, ws);
    await btn(page, "가상걸음갑", "지원학교 · 담당 고치기").click();
    const f = dlg(page).getByLabel(W.target, { exact: true });
    if (ws === "weiz") await f.fill(W.s2); else await f.selectOption(W.s2);
    await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
    await page.getByRole("dialog", { name: "지원학교 바꾸기" }).getByRole("button", { name: "바꾸기", exact: true }).click();
    await expect(dlg(page)).toHaveCount(0);
    await expect(row(page, "가상걸음갑")).toHaveCount(0); await expect(row(page, "가상걸음을")).toHaveCount(1);
    expect(await now(ws, "target_school")).toEqual({ 가상걸음갑: W.s2, 가상걸음을: W.s1, 가상걸음병: W.s2 });
    await shot(page, `${ws}_184_거른채_바꾼뒤`); await expect(toasts(page), "줄이 빠진 까닭").toContainText("지금 고른 조건에서는 보이지 않습니다");
    await btn(page, "가상걸음을", "지원학교 · 담당 고치기").click();
    await expect(dlg(page)).toContainText("가상걸음을"); await expect(dlg(page).getByLabel(W.target, { exact: true })).toHaveValue(W.s1);
  });

  test(`${W.name} 186 거른 채 링크 · 문자 복사: 그 줄 학생의 링크가 복사됨`, async ({ page }) => {
    await clip(page); await filtered(page, ws);
    await btn(page, "가상걸음을", "링크 복사").click();
    await expect.poll(() => copied(page)).toHaveLength(1);
    expect((await copied(page))[0]).toContain(await link(ws, "가상걸음을"));
    await btn(page, "가상걸음갑", "문자에 붙일 글 복사").click();
    await expect.poll(() => copied(page)).toHaveLength(2);
    const t = (await copied(page))[1]; expect(t).toContain(await link(ws, "가상걸음갑")); expect(t).toContain("가상걸음갑");
  });

  for (const what of ["링크 복사", "문자에 붙일 글 복사"]) test(`${W.name} 186 [${what}] 답이 오기 전에 다음 학생의 것을 복사: 마지막에 누른 학생의 것이 복사되어 있음`, async ({ page }) => {
    await clip(page); await filtered(page, ws);
    const h = await hold(page, "admLink", (b) => b.track_id === S[`${ws} 가상걸음갑`]);
    await btn(page, "가상걸음갑", what).click();
    await expect.poll(h.sent).toBe(1);
    await btn(page, "가상걸음을", what).click();
    await expect.poll(() => copied(page), "을의 것이 먼저 복사됨").toHaveLength(1);
    h.free(); await late(page);
    await shot(page, `${ws}_186_${what.slice(0, 2)}_늦은답`);
    expect((await copied(page)).at(-1), "복사되어 있는 것은 마지막에 누른 을의 링크").toContain(await link(ws, "가상걸음을"));
  });

  test(`${W.name} 187 거른 채 새 링크 만들기 · 답이 늦음: 그 학생의 링크만 바뀌고, 복사되는 것도 그 학생의 새 링크`, async ({ page }) => {
    const was = Object.fromEntries(await Promise.all(KIDS.map(async (n) => [n, await link(ws, n)])));
    await clip(page); await filtered(page, ws);
    const h = await hold(page, "admLink", (b) => b.renew === true);
    await btn(page, "가상걸음을", "지원학교 · 담당 고치기").click();
    await dlg(page).getByRole("button", { name: "새 링크 만들기" }).click();
    await page.getByRole("dialog", { name: "새 링크 만들기" }).getByRole("button", { name: "새 링크 만들기" }).click();
    await expect.poll(h.sent).toBe(1);
    await expect(dlg(page).getByRole("button", { name: "새 링크 만들기" }), "기다리는 동안 다시 못 누름").toBeDisabled();
    h.free();
    await expect.poll(() => copied(page)).toHaveLength(1);
    const is = Object.fromEntries(await Promise.all(KIDS.map(async (n) => [n, await link(ws, n)])));
    expect(is["가상걸음을"]).not.toBe(was["가상걸음을"]); expect([is["가상걸음갑"], is["가상걸음병"]]).toEqual([was["가상걸음갑"], was["가상걸음병"]]);
    expect((await copied(page))[0]).toContain(is["가상걸음을"]);
  });

  test(`${W.name} 188 거른 채 입시 끝내기 · 답이 늦음: 그 학생만 끝나고, 다음 줄의 창은 그 줄의 학생`, async ({ page }) => {
    await filtered(page, ws);
    const h = await hold(page, "admHide");
    await btn(page, "가상걸음갑", "지원학교 · 담당 고치기").click();
    await dlg(page).getByRole("button", { name: /^입시 끝내기/ }).click();
    await page.getByRole("dialog", { name: "입시 끝내기" }).getByRole("button", { name: "끝내기", exact: true }).click();
    await expect.poll(h.sent).toBe(1);
    await expect(dlg(page).getByRole("button", { name: "저장", exact: true }), "기다리는 동안 저장 못 누름").toBeDisabled();
    h.free();
    await expect(dlg(page)).toHaveCount(0); await expect(row(page, "가상걸음갑")).toHaveCount(0);
    await expect(toasts(page)).toContainText("입시를 끝냈습니다");
    expect(await now(ws, "track_status")).toEqual({ 가상걸음갑: "done", 가상걸음을: "active", 가상걸음병: "active" });
    await btn(page, "가상걸음을", "지원학교 · 담당 고치기").click(); await expect(dlg(page)).toContainText("가상걸음을");
    await shot(page, `${ws}_188_끝낸뒤`);
  });

  test(`${W.name} 183 합불 저장이 실패로 늦게 온 사이 다른 작업공간으로 옮김: 돌아오면 이 작업공간의 학생이 보임`, async ({ page }) => {
    const to: Ws = ws === "weiz" ? "yonsei" : "weiz";
    await filtered(page, ws);
    const h = await hold(page, "admPassSave", () => true, () => ({ status: 500, json: { ok: false, error: "가상 서버 오류" } }));
    await row(page, "가상걸음갑").locator("select.pass").first().selectOption("합");
    await expect.poll(h.sent).toBe(1);
    await go(page, `#/${to}/home`); await expect(page.locator(".loading")).toHaveCount(0);
    h.free(); await late(page);
    await go(page, `#/${ws}/apply`);
    await expect(row(page, "가상걸음을")).toHaveCount(1); await late(page);
    await shot(page, `${ws}_183_돌아온뒤`);
    const shown = await page.locator(".adm-list tbody").innerText();
    expect(shown, "이 작업공간의 학교").toContain(W.s1); expect(shown, "옮겼던 작업공간의 학교는 안 보임").not.toContain(WS[to].s1);
  });

  test(`${W.name} 189 연락처 답이 오기 전에 작업공간을 옮겼다 돌아옴 · 지원 결과로 바꿈: 이 작업공간의 연락처`, async ({ page }) => {
    const to: Ws = ws === "weiz" ? "yonsei" : "weiz";
    for (const w of BOTH) await db`update people.students set parent_phone = ${w === "weiz" ? "010-0000-1111" : "010-0000-2222"} where id = ${S[`${w} 가상걸음갑 sid`]}`;
    await openAs(page, OWNER, `/#/${ws}/apply`, 60_000);
    const h = await hold(page, "admContacts", (b) => b.ws === ws);
    await page.getByRole("tab", { name: "연락처", exact: true }).click();
    await expect.poll(h.sent).toBe(1);
    await go(page, `#/${to}/apply`);
    await expect(row(page, "가상걸음갑")).toContainText(to === "weiz" ? "010-0000-1111" : "010-0000-2222");
    h.free(); await late(page);
    await expect(row(page, "가상걸음갑")).toContainText(to === "weiz" ? "010-0000-1111" : "010-0000-2222");
    await go(page, `#/${ws}/apply`);
    await expect(row(page, "가상걸음갑")).toContainText(ws === "weiz" ? "010-0000-1111" : "010-0000-2222");
    await shot(page, `${ws}_189_돌아온뒤`);
  });

  test(`${W.name} 194 백업 답이 오기 전에 작업공간을 옮김: 옮긴 작업공간에 앞 작업공간의 '나눠 받기' 카드가 뜨지 않음`, async ({ page }) => {
    const to: Ws = ws === "weiz" ? "yonsei" : "weiz";
    await openAs(page, OWNER, `/#/${ws}/apply/settings`, 60_000);
    const h = await hold(page, "admBackup", () => true, () => ({ ok: true, too_big: true, size_mb: 90, limit_mb: 40, years: [{ school_year: 2028, mb: 90, essay_mb: 30, record_mb: 60, fits: false, essay_fits: true, record_fits: false }] }));
    await page.getByRole("button", { name: "엑셀로 내보내기" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /내려받기|내보내기|확인/ }).last().click();
    await expect.poll(h.sent).toBe(1);
    await go(page, `#/${to}/apply/settings`);
    await expect(page.getByRole("textbox", { name: "학생에게 보낼 문자 글" })).toBeVisible();
    h.free(); await late(page);
    await shot(page, `${ws}_194_옮긴뒤`);
    await expect(page.getByLabel("학년도별로 내보내기"), "옮긴 작업공간에는 앞 작업공간의 카드가 없음").toHaveCount(0, { timeout: 1500 });
  });
}

test("작업공간 B 185 학급으로 거른 채 학급을 바꿈: 그 학생만 바뀌고 줄이 빠지며, 남은 줄은 그대로", async ({ page }) => {
  await openAs(page, OWNER, "/#/yonsei/apply", 60_000);
  await page.getByLabel("학급", { exact: true }).selectOption("A반");
  await expect(page.locator(".adm-list tbody tr")).toHaveCount(2);
  const h = await hold(page, "admProfileSave");
  await btn(page, "가상걸음갑", "지원학교 · 담당 고치기").click();
  await dlg(page).getByLabel("학급", { exact: true }).selectOption("B반");
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect.poll(h.sent).toBe(1);
  await dlg(page).getByLabel("학급", { exact: true }).selectOption("C반"); // 답이 오기 전에 더 고침
  h.free();
  await expect(dlg(page), "저장하는 동안 더 고친 것이 있으면 창이 남음").toContainText(/더 고친|이어/); await late(page);
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
  await expect(dlg(page)).toHaveCount(0);
  expect(await now("yonsei", "class_group")).toEqual({ 가상걸음갑: "C반", 가상걸음을: "A반", 가상걸음병: "B반" });
  await expect(row(page, "가상걸음갑")).toHaveCount(0); await expect(row(page, "가상걸음을")).toHaveCount(1); await expect(toasts(page), "줄이 빠진 까닭").toContainText("지금 고른 조건에서는 보이지 않습니다");
});

// ── 입학요강 ──
const FILES = { weiz: ["2027 가상가 요강.pdf", "2027 가상나 요강.pdf", "2026 가상다 요강.pdf"], yonsei: ["2027 가상라 요강.pdf", "2027 가상마 요강.pdf", "2026 가상바 요강.pdf"] } as const;
async function mats(): Promise<void> {
  await db`delete from admission.materials where file_name like '%가상%'`;
  for (const ws of BOTH) for (const f of FILES[ws]) await db`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_path, file_size, created_by) values (${ws}, 'guide', '', ${f}, ${`guide/${crypto.randomUUID()}.pdf`}, 1000, ${OWNER})`;
}
const mrow = (page: Page, n: string) => page.locator("table.mat-t tbody tr").filter({ hasText: n });
for (const ws of BOTH) {
  const [f1, f2, f3] = FILES[ws], to: Ws = ws === "weiz" ? "yonsei" : "weiz";
  test(`${WS[ws].name} 193 연도로 거른 채 파일 이름 고치기 · 숨기기: 그 파일만 바뀌고 안 보이는 파일은 그대로`, async ({ page }) => {
    await mats(); await openAs(page, OWNER, `/#/${ws}/apply/materials`, 60_000);
    await page.getByLabel("연도", { exact: true }).selectOption("2027"); await expect(page.locator("table.mat-t tbody tr")).toHaveCount(2);
    await mrow(page, f1).getByRole("button", { name: `${f1} 고치기` }).click();
    const d = page.getByRole("dialog", { name: "파일 고치기" }); await d.getByLabel("파일 이름").fill("2025 가상고친 요강.pdf"); await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(d).toHaveCount(0); await expect(mrow(page, "가상고친")).toHaveCount(0); await expect(page.locator("table.mat-t tbody tr")).toHaveCount(1); await expect(toasts(page), "줄이 빠진 까닭").toContainText("지금 고른 조건에서는 보이지 않습니다");
    await mrow(page, f2).getByRole("button", { name: `${f2} 숨기기` }).click();
    await page.getByRole("dialog", { name: "파일 숨기기" }).getByRole("button", { name: "숨기기", exact: true }).click();
    await expect(toasts(page)).toContainText("숨겼습니다"); await late(page);
    const r = await db`select file_name as f, status = 'archived' as a from admission.materials where workspace_id = ${ws} and file_name like '%가상%' order by id`;
    expect(r.map((x) => [x.f, x.a])).toEqual([["2025 가상고친 요강.pdf", false], [f2, true], [f3, false]]);
    await shot(page, `${ws}_193_거른채`);
  });
  for (const what of ["숨기기", "고치기"]) test(`${WS[ws].name} 193 [${what}] 답이 오기 전에 다른 작업공간으로 옮김: 돌아오면 이 작업공간의 파일이 보임`, async ({ page }) => {
    await mats(); await openAs(page, OWNER, `/#/${ws}/apply/materials`, 60_000);
    const h = await hold(page, what === "숨기기" ? "admMatArchive" : "admMatSave");
    await mrow(page, f1).getByRole("button", { name: `${f1} ${what}` }).click();
    if (what === "숨기기") await page.getByRole("dialog", { name: "파일 숨기기" }).getByRole("button", { name: "숨기기", exact: true }).click();
    else { const d = page.getByRole("dialog", { name: "파일 고치기" }); await d.getByLabel("파일 이름").fill("2027 가상새이름 요강.pdf"); await d.getByRole("button", { name: "저장", exact: true }).click(); }
    await expect.poll(h.sent).toBe(1);
    await go(page, `#/${to}/home`);
    if (what === "고치기") await page.getByRole("dialog", { name: "화면을 옮길까요?" }).getByRole("button", { name: "옮기기", exact: true }).click();
    await late(page); h.free(); await late(page);
    await go(page, `#/${ws}/apply/materials`);
    await expect(page.locator("table.mat-t tbody tr").first()).toBeVisible(); await late(page);
    await shot(page, `${ws}_193_${what}_돌아온뒤`);
    const t = await page.locator("table.mat-t tbody").innerText();
    expect(t, "이 작업공간의 파일").toContain(f3); expect(t, "옮겼던 작업공간의 파일은 안 보임").not.toContain(FILES[to][2]);
  });
  test(`${WS[ws].name} 192 [보기] 답이 오기 전에 다른 파일을 누름: 나중에 누른 파일만 열림`, async ({ page }) => {
    await mats(); await openAs(page, OWNER, `/#/${ws}/apply/materials`, 60_000);
    const url = (b: J) => ({ ok: true, url: `data:application/pdf;base64,${b.id}` });
    const h = await hold(page, "admMatUrl", () => true, url);
    await mrow(page, f1).getByRole("button", { name: `${f1} 보기` }).click(); await expect.poll(h.sent).toBe(1);
    await page.route(API, async (r) => { const b = r.request().postDataJSON() as J | null; return b?.action === "admMatUrl" && h.sent() ? r.fulfill({ json: url(b) }) : r.fallback(); });
    await mrow(page, f2).getByRole("button", { name: `${f2} 보기` }).click();
    await expect(page.getByRole("dialog", { name: f2 })).toBeVisible();
    h.free(); await late(page);
    await expect(page.getByRole("dialog", { name: f1 })).toHaveCount(0); await expect(page.getByRole("dialog", { name: f2 })).toBeVisible();
  });
}
test("작업공간 A 191 기출문제를 올리는 사이 [입학요강]으로 옮김: 기출문제로 들어가고 입학요강 목록은 그대로", async ({ page }) => {
  await mats(); await openAs(page, OWNER, "/#/weiz/apply/materials", 60_000);
  const added: J[] = []; await page.route("**/__fake_store/**", (r) => r.fulfill({ status: 200, body: "{}" }));
  await page.route(API, async (r) => { const b = r.request().postDataJSON() as J | null;
    if (b?.action === "admMatUploadUrl") return r.fulfill({ json: { ok: true, path: `${b.kind}/1_가상.pdf`, url: `${new URL(page.url()).origin}/__fake_store/1` } });
    if (b?.action === "admMatAdd") { added.push(b); return r.fulfill({ json: { ok: true, id: 1 } }); } return r.fallback(); });
  const h = await hold(page, "admMatUploadUrl", () => true, (b) => ({ ok: true, path: `${b.kind}/1_가상.pdf`, url: `${new URL(page.url()).origin}/__fake_store/1` }));
  const kinds = page.getByRole("tablist", { name: "자료 종류" }).getByRole("tab"); await kinds.nth(1).click(); await expect(page.locator(".loading")).toHaveCount(0);
  await page.locator("input[type=file]").first().setInputFiles({ name: "2027 가상기출.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") });
  await page.getByRole("button", { name: "1개 올리기" }).click(); await expect.poll(h.sent).toBe(1);
  await kinds.nth(0).click(); await expect(mrow(page, FILES.weiz[0])).toHaveCount(1);
  h.free(); await expect.poll(() => added.length).toBe(1); await late(page);
  expect([added[0].kind, added[0].ws]).toEqual(["exam", "weiz"]); await expect(page.locator("table.mat-t tbody tr")).toHaveCount(3);
});
