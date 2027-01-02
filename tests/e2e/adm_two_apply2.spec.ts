// 입시 › 지원·합격을 답이 늦을 때로 걸음 둘째(검수가 적은 걸음): 저장하는 창을 닫고 다음 것을 염 — 닫아도 저장은 끝까지 되고, 늦은 답이 그다음에 연 창 · 친 글 · 켠 조건 · 복사한 링크를 바꾸지 않는다.
//   합격한 학생 목록의 3초 확인도 작업공간을 옮긴 뒤에 온 답은 싣지 않는다. 진짜 시험 서버에 저장하고 DB 로 확인한다. AI 작업 · 파일 주소만 가짜 응답. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_two_apply2");
const A = "가상닫음갑", B = "가상닫음을", WS = { weiz: { name: "작업공간 A", s: "가상닫음과학고", o: "가상옮김과학고", who: "수학 선생님" }, yonsei: { name: "작업공간 B", s: "가상닫음외고", o: "가상옮김외고", who: "담당 선생님" } } as const;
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
    for (const s of [WS[ws].s, WS[ws].o]) await call(ws, "admEssaySchoolSave", { school_name: s, school_year: null, include_spaces: true, questions: [{ label: "가상 문항", content: "가상 내용", limit_chars: 800, details: [] }] });
    for (const n of [A, B]) {
      const id = (await call(ws, "studentSave", { name: n, school_name: "가상중학교" })).id; await call(ws, "studentTrackSave", { student_id: id, school_year: 2028 });
      S[`${ws} ${n}`] = (await db`select id::int as id from people.student_tracks where student_id = ${id}`)[0].id;
    }
  }
});
test.beforeEach(async () => {
  for (const ws of BOTH) for (const n of [A, B]) {
    const t = S[`${ws} ${n}`]; await db`update people.student_tracks set status = 'active' where id = ${t}`;
    const r = ((await call(ws, "admList", { include_done: true })).rows as J[]).find((x) => x.track_id === t)!;
    await call(ws, "admProfileSave", { track_id: t, ver: r.ver, track_ver: r.track_ver, target_school: WS[ws].s, ...(ws === "yonsei" ? { class_group: "A반", teacher_name: "" } : { math_teacher: "" }) });
  }
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const go = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h), late = (page: Page) => page.waitForTimeout(1200);
const row = (page: Page, n: string) => page.locator(".adm-list tbody tr").filter({ hasText: n }), dlg = (page: Page) => page.getByRole("dialog", { name: "지원학교 · 담당" }), toasts = (page: Page) => page.locator("#toasts");
const fix = (page: Page, n: string) => row(page, n).getByRole("button", { name: `${n} 지원학교 · 담당 고치기`, exact: true });
const rowOf = async (ws: Ws, n: string) => ((await call(ws, "admList", { include_done: true })).rows as J[]).find((r) => r.track_id === S[`${ws} ${n}`])!;
async function open(page: Page, ws: Ws, tail = ""): Promise<void> {
  await openAs(page, OWNER, `/#/${ws}/apply${tail}`, 60_000); if (ws === "weiz" && !tail) await page.getByRole("tab", { name: "과학고", exact: true }).click(); await expect(page.locator(".adm-list tbody tr, table.mat-t tbody tr").first()).toBeVisible();
}
/** 저장 중인 창을 닫음: [닫기] → '닫아도 저장은 끝까지' → [닫기] */
async function shut(page: Page, d = dlg(page)): Promise<void> {
  await d.getByRole("button", { name: "닫기", exact: true }).last().click(); const q = page.getByRole("dialog").filter({ hasText: "끝까지" }); await expect(q).toBeVisible();
  await q.getByRole("button", { name: /닫기|옮기기/ }).last().click(); await expect(page.locator("dialog[open]")).toHaveCount(0);
}
async function hold(page: Page, action: string, pred: (b: J) => boolean = () => true, fake?: (b: J) => J) {
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null; if (b?.action !== action || (!fake && (n || !pred(b)))) return r.fallback();
    const mine = !n && pred(b); if (mine) n++;
    if (fake) { if (mine) await gate; return r.fulfill({ json: fake(b) }); }
    const res = await r.fetch(); await gate; return r.fulfill({ response: res });
  });
  return { free: () => free(), sent: () => n };
}

for (const ws of BOTH) {
  const W = WS[ws], to: Ws = ws === "weiz" ? "yonsei" : "weiz";

  test(`${W.name} 184 · 185 갑을 저장하는 창을 닫고 을의 창에 글을 침: 을의 창과 친 글이 그대로, 갑만 바뀜`, async ({ page }) => {
    await open(page, ws); const h = await hold(page, "admProfileSave"); await fix(page, A).click(); await dlg(page).getByLabel(W.who, { exact: true }).fill("가상쌤갑"); await dlg(page).getByRole("button", { name: "저장", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await shut(page); await fix(page, B).click(); const t = dlg(page).getByLabel(W.who, { exact: true }); await t.fill("가상쌤을 치던 글"); h.free(); await expect(toasts(page)).toContainText("저장했습니다"); await late(page); await shot(page, `${ws}_185_을의창`);
    await expect(dlg(page)).toContainText(B); await expect(t).toHaveValue("가상쌤을 치던 글");
    const k = ws === "weiz" ? "math_teacher" : "teacher_name"; expect([(await rowOf(ws, A))[k], (await rowOf(ws, B))[k]]).toEqual(["가상쌤갑", ""]);
  });

  test(`${W.name} 187 갑의 새 링크를 만드는 창을 닫고 을의 링크를 복사: 복사되어 있는 것은 을의 링크, 갑의 새 링크는 복사하지 않았다고 알림`, async ({ page }) => {
    await page.addInitScript(() => { const w = window as unknown as { __c: string[] }; w.__c = []; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__c.push(t); return Promise.resolve(); } } }); });
    const copied = () => page.evaluate(() => (window as unknown as { __c: string[] }).__c);
    await open(page, ws); const h = await hold(page, "admLink", (b) => b.renew === true); await fix(page, A).click(); await dlg(page).getByRole("button", { name: "새 링크 만들기" }).click(); await page.getByRole("dialog", { name: "새 링크 만들기" }).getByRole("button", { name: "새 링크 만들기" }).click(); await expect.poll(h.sent).toBe(1);
    await shut(page); await row(page, B).getByRole("button", { name: `${B} 링크 복사` }).click(); await expect.poll(copied).toHaveLength(1); await expect(toasts(page)).toContainText(`${B} 학생 링크를 복사했습니다`);
    h.free(); await late(page); await shot(page, `${ws}_187_을의링크`); expect((await copied()).at(-1)).toContain((await call(ws, "admLink", { track_id: S[`${ws} ${B}`] })).token); await expect(toasts(page)).toContainText(`${A} 학생의 새 링크를 만들었지만`);
  });

  test(`${W.name} 188 갑을 끝내는 창을 닫고 '끝낸 학생도 보기'를 켬: 켠 조건 그대로 보이고 갑만 끝남`, async ({ page }) => {
    await open(page, ws); const h = await hold(page, "admHide"); await fix(page, A).click(); await dlg(page).getByRole("button", { name: /^입시 끝내기/ }).click(); await page.getByRole("dialog", { name: "입시 끝내기" }).getByRole("button", { name: "끝내기", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await shut(page); await go(page, `${(await page.evaluate(() => location.hash)).split("?")[0]}?${ws === "weiz" ? "kind=sci&" : ""}done=1`); await late(page); h.free(); await expect(toasts(page)).toContainText("입시를 끝냈습니다"); await late(page); await shot(page, `${ws}_188_끝낸학생도`);
    await expect(row(page, A)).toContainText("끝냄"); await expect(row(page, B)).toHaveCount(1); await expect(row(page, B)).not.toContainText("끝냄");
  });

  test(`${W.name} 193 첫 파일을 고치는 창을 닫고 둘째 파일의 이름을 침: 둘째 창과 친 글이 그대로`, async ({ page }) => {
    const [f1, f2] = await mats(ws); await open(page, ws, "/materials"); const d = page.getByRole("dialog", { name: "파일 고치기" }), b = (f: string, w: string) => page.getByRole("button", { name: `${f} ${w}`, exact: true });
    const h = await hold(page, "admMatSave"); await b(f1, "고치기").click(); await d.getByLabel("파일 이름").fill("2027 가상첫고침.pdf"); await d.getByRole("button", { name: "저장", exact: true }).click(); await expect.poll(h.sent).toBe(1); await shut(page, d);
    await b(f2, "고치기").click(); await d.getByLabel("파일 이름").fill("치던 이름.pdf"); h.free(); await expect(toasts(page)).toContainText("저장했습니다"); await late(page); await expect(d.getByLabel("파일 이름")).toHaveValue("치던 이름.pdf");
    expect((await db`select file_name as f from admission.materials where workspace_id = ${ws} order by id`).map((x) => x.f)).toEqual(["2027 가상첫고침.pdf", f2]);
  });
  test(`${W.name} 193 파일을 숨기는 답이 오기 전에 '숨긴 파일 보기'를 켬: 숨긴 파일만 보임`, async ({ page }) => {
    const [f1, f2] = await mats(ws); await open(page, ws, "/materials"); const tb = page.locator("table.mat-t tbody"), h = await hold(page, "admMatArchive"); await page.getByRole("button", { name: `${f1} 숨기기` }).click(); await page.getByRole("dialog", { name: "파일 숨기기" }).getByRole("button", { name: "숨기기", exact: true }).click(); await expect.poll(h.sent).toBe(1);
    await page.getByLabel("숨긴 파일 보기").check(); await late(page); h.free(); await expect(tb).toContainText(f1); await late(page); await expect(tb).toContainText(f1); await expect(tb).not.toContainText(f2); await shot(page, `${ws}_193_숨긴파일`);
  });
  test(`${W.name} 194 백업 답이 오기 전에 다른 메뉴로: 파일은 한 번 내려받아지고 돌아오면 단추가 눌림`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/apply/settings`, 60_000); const h = await hold(page, "admBackup"), down: string[] = [], b = page.getByRole("button", { name: "엑셀로 내보내기" }); page.on("download", (x) => down.push(x.suggestedFilename())); await b.click(); await page.getByRole("dialog").getByRole("button", { name: /내려받기|내보내기|확인/ }).last().click(); await expect.poll(h.sent).toBe(1);
    await go(page, `#/${ws}/home`); await late(page); h.free(); await expect.poll(() => down.length).toBe(1); await go(page, `#/${ws}/apply/settings`); await expect(b).toBeEnabled(); expect(down).toHaveLength(1);
  });
  void to;
}
async function mats(ws: Ws): Promise<[string, string]> {
  await db`delete from admission.materials`; const f: [string, string] = [`2027 가상하나 ${ws}.pdf`, `2026 가상둘 ${ws}.pdf`];
  for (const n of f) await db`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_path, file_size, created_by) values (${ws}, 'guide', '', ${n}, ${`guide/${crypto.randomUUID()}.pdf`}, 1000, ${OWNER})`;
  return f;
}

test("작업공간 A 합격한 학생 목록의 3초 확인 답이 늦은 사이 다른 작업공간의 다른 메뉴로: 돌아오면 이 작업공간의 목록", async ({ page }) => {
  const view = (ws: string, run: boolean) => ({ ok: true, wide: true, fill: 0, ready: { extract: null }, waiting: [], files: [{ id: 1, source: "auto", outcome: "science_final", status: "active", school_name: "가상중", created_at: "2026-12-01T00:00:00Z", parse_status: "done", school_year: 2028, name: ws === "weiz" ? "가상합격가" : "가상다른곳", name_no: null, chars: 500, cases: 0, extracted: false, job_id: run ? "00000000-0000-4000-8000-000000000555" : null, job_kind: run ? "ex_extract" : null }] });
  let asked = 0; await page.route(API, async (r) => { const b = r.request().postDataJSON() as J | null; return b?.action === "admExView" ? r.fulfill({ json: view(b.ws, !asked) }) : r.fallback(); });
  let free = () => {}; const gate = new Promise<void>((ok) => { free = ok; }); await page.route(API, async (r) => { const b = r.request().postDataJSON() as J | null; if (b?.action !== "admExJobGet") return r.fallback(); asked++; await gate; return r.fulfill({ json: { ok: true, job: { status: "done" } } }); });
  await openAs(page, OWNER, "/#/weiz/record/cases", 60_000); const list = page.getByRole("table", { name: "합격한 학생 목록" }); await expect(list).toContainText("가상합격가"); await expect.poll(() => asked, { timeout: 15_000 }).toBe(1);
  await go(page, "#/yonsei/home"); await late(page); free(); await late(page); await go(page, "#/weiz/record/cases"); await expect(list).toBeVisible(); await late(page); await shot(page, "weiz_cases_돌아온뒤");
  await expect(list, "이 작업공간의 합격 학생").toContainText("가상합격가", { timeout: 3000 }); await expect(list).not.toContainText("가상다른곳");
});
