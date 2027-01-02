// 기출 문항 입력 · 내신 설정: 엑셀 넣기 · 존칭 검사 · 되돌리기 · 시험 삭제 · 검수 초안 · 단원 설명 · 기록 가져오기의 답이 오기 전에 다른 시험 · 학교급 · 작업공간으로 옮긴다.
//   옮긴 곳의 값과 치던 글이 그대로이고, 누른 곳에만 들어가는지 서버 값으로 본다. 걸음마다 시험 하나. 자료는 모두 지어낸 것.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { naesinYear as year } from "./naesin_year";
import { API } from "./urls";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";

const expect = base.configure({ timeout: 10_000 });
test.describe.configure({ timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, SCH = "가상갈중", A = "1-중간", B = "1-기말", UNIT = `[중1] 가상 단원 (${year + 1 - 1 >= 2025 ? "22개정" : "15개정"})`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}, ws = "weiz"): Promise<J> => apiCall(S.rq, a, b, S.T, ws);
const keyOf = (g: number, e: string, subject = "수학") => ({ school_id: S.sch, school_year: year, subject, grade: g, semester: Number(e[0]), period: e.slice(2) });
const open = (page: Page, g: number, e: string) => openAs(page, OWNER, `/#/weiz/naesin/qinput?${new URLSearchParams({ c: String(S.cid), y: String(year), s: "수학", l: "중", sc: String(S.sch), g: String(g), e })}`, 30_000);
const go = (page: Page, e: string) => page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: new RegExp(e.replace("-", "학기 ")) }).click();
const text = (page: Page, n: number) => page.getByRole("table", { name: "문항 입력 표" }).getByLabel(`${n}번째 줄 세부 내용`);
const total = (page: Page) => page.getByLabel("문항 분석 총평");
/** 서버에 든 문항 글과 총평 */
const has = async (g: number, e: string): Promise<{ q: string[]; c: string }> => { const r = await call("anaSheet", keyOf(g, e)); return { q: (r.questions as J[]).map((x) => x.content), c: r.paper?.comment ?? "" }; };
/** 두 시험을 처음 꼴로: 문항 둘씩 · 총평 */
async function seed(g: number): Promise<void> {
  for (const [e, n] of [[A, "중간"], [B, "기말"]]) await call("anaSave", { ...keyOf(g, e), base: 0, comment: `${n} 총평이였습니다.`, questions: [1, 2].map((i) => ({ no: String(i), form: "객관식", difficulty: "중", content: `${n} 문항 ${i}` })) });
}
async function hold(page: Page, action: string, when: (b: J) => boolean = () => true): Promise<{ n: number; go: () => void }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J;
    if (b?.action !== action || h.n || !when(b)) return r.fallback();
    const res = await r.fetch(); h.n++; await gate; return r.fulfill({ response: res }).catch(() => {});
  });
  return h;
}
const held = (h: { n: number }) => expect.poll(() => h.n, "답을 붙잡음").toBe(1);
const same = { q: ["기말 문항 1", "기말 문항 2"], c: "기말 총평이였습니다." };
/** 창이 열려 있으면 묻는 창에서 [닫기] */
async function shut(page: Page, name: string): Promise<void> {
  const d = page.getByRole("dialog", { name }); await page.keyboard.press("Escape"); await page.waitForTimeout(300); // 묻는 창이 뜰 틈
  const ask = page.getByText("닫아도 저장은 끝까지 됩니다."); if (await ask.isVisible().catch(() => false)) await page.getByRole("dialog", { name: "닫을까요?" }).locator(".df").getByRole("button", { name: "닫기", exact: true }).click();
  await expect(d).toHaveCount(0);
}
/** 답을 놓은 뒤 옮긴 시험이 그대로인지 */
async function stays(page: Page): Promise<void> {
  await page.waitForTimeout(800); await expect(page.locator(".loading")).toHaveCount(0);
  await expect(text(page, 1)).toHaveValue("기말 문항 1"); await expect(text(page, 2)).toHaveValue("기말 문항 2"); await expect(total(page)).toHaveValue(same.c);
}
const fakeSpell = async (page: Page, wait?: Promise<void>, seen = { n: 0 }) => { await page.route(API, async (r) => {
  const b = r.request().postDataJSON() as J; if (b?.action !== "anaSpell") return r.fallback();
  if (!b.items?.length) return r.fulfill({ json: { ok: true, disabled: false } });
  seen.n++; await wait; return r.fulfill({ json: { ok: true, fixes: [{ id: "comment", wrong: "이였습니다", right: "이었습니다", reason: "맞춤법" }] } });
}); return seen; };

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('analysis','scores_naesin')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  S.cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  for (const [n, sort] of [["수학", 10], ["과학", 20]] as const) await call("naesinSubjectSave", { center_id: S.cid, name: n, layout: "basic", sort });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.cid}, '${SCH}', '중')`);
  S.sch = ((await call("naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === SCH)!.id;
  for (const s of ["수학", "과학"]) await call("anaCodesSave", { kind: "unit", subject: s, level: "중", names: [UNIT] });
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
});
test.afterAll(() => S.rq?.dispose());

test("엑셀로 넣기: [적용] 답이 늦은 사이 창을 닫고 옮겨도 옮긴 시험은 그대로, 누른 시험에만 들어간다", async ({ page }) => {
  await seed(1); await open(page, 1, A); await expect(text(page, 1)).toHaveValue("중간 문항 1");
  const head = ["학교", "학기", "중간/기말", "학년", "번호", "문항 내용", "형태", "유형", "단원", "난이도"], buffer = Buffer.from(xlsxBytes([{ name: "문항", rows: [head, [SCH, `${year}학년도 1학기`, "중간", "1", "1", "엑셀 문항", "객관식", "", "", "중"]] }]));
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.locator(".head").getByRole("button", { name: "엑셀로 넣기" }).click()]);
  await fc.setFiles({ name: "가상.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer });
  const d = page.getByRole("dialog", { name: "엑셀로 넣기" }), h = await hold(page, "anaUpload"); await d.getByRole("button", { name: "적용" }).click(); await held(h);
  await shut(page, "엑셀로 넣기"); await go(page, B); await expect(text(page, 1)).toHaveValue("기말 문항 1"); h.go(); await stays(page);
  expect(await has(1, B)).toEqual(same); expect((await has(1, A)).q).toEqual(["엑셀 문항"]);
  await go(page, A); await expect(text(page, 1)).toHaveValue("엑셀 문항");
});

test("존칭·오타 검사: [모두 고치기] 답이 늦은 사이 창을 닫고 옮겨도 누른 시험의 총평만 고쳐진다", async ({ page }) => {
  await seed(2); await open(page, 2, A); await fakeSpell(page); await expect(total(page)).toHaveValue("중간 총평이였습니다.");
  await page.getByRole("button", { name: "존칭·오타 검사" }).click(); const h = await hold(page, "anaCells");
  await page.getByRole("dialog", { name: "존칭·오타 검사" }).getByRole("button", { name: "모두 고치기" }).click(); await held(h);
  await shut(page, "존칭·오타 검사"); await go(page, B); await expect(text(page, 1)).toHaveValue("기말 문항 1"); h.go(); await stays(page);
  expect(await has(2, B)).toEqual(same); expect((await has(2, A)).c).toBe("중간 총평이었습니다.");
});

test("존칭·오타 검사: 검사하는 사이 창을 닫고 총평을 고치면, 늦게 온 결과가 창을 띄우거나 고친 글을 바꾸지 않는다", async ({ page }) => {
  await seed(2); await open(page, 2, A); let free = () => {}; const seen = await fakeSpell(page, new Promise<void>((ok) => { free = ok; }));
  await page.getByRole("button", { name: "존칭·오타 검사" }).click(); await expect.poll(() => seen.n).toBe(1); await shut(page, "존칭·오타 검사");
  await total(page).fill("직접 고친 총평"); await total(page).blur(); free(); await page.waitForTimeout(800);
  await expect(page.getByRole("dialog", { name: "존칭·오타 검사" })).toHaveCount(0); await expect(total(page)).toHaveValue("직접 고친 총평"); await expect.poll(async () => (await has(2, A)).c).toBe("직접 고친 총평");
});

test("바뀐 내역 [되돌리기] 답이 늦은 사이 옮겨도 누른 시험의 그 칸만 되돌아간다", async ({ page }) => {
  await seed(3); await open(page, 3, A); await text(page, 1).fill("고친 문항"); await text(page, 1).blur(); await expect.poll(async () => (await has(3, A)).q[0]).toBe("고친 문항");
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click(); const h = await hold(page, "anaUndo");
  await page.getByRole("table", { name: "바뀐 내역" }).locator("tbody tr").first().getByRole("button", { name: "되돌리기" }).click(); await page.getByRole("dialog", { name: "되돌리기" }).getByRole("button", { name: "되돌리기" }).click(); await held(h);
  await shut(page, "바뀐 내역"); await go(page, B); await expect(text(page, 1)).toHaveValue("기말 문항 1"); h.go(); await stays(page);
  expect(await has(3, B)).toEqual(same); expect((await has(3, A)).q).toEqual(["중간 문항 1", "중간 문항 2"]);
});

for (const what of ["삭제", "되살리기"] as const) test(`시험 ${what}의 답이 늦은 사이 옮긴 시험에서 글을 치고 있어도, 치던 글이 남고 그 시험에 저장된다`, async ({ page }) => {
  await seed(3); await open(page, 3, A); await expect(text(page, 1)).toHaveValue("중간 문항 1");
  const erase = async () => { await page.getByRole("button", { name: "시험 삭제" }).click(); await page.getByRole("dialog", { name: "시험 삭제" }).getByRole("button", { name: "삭제", exact: true }).click(); };
  const h = await hold(page, what === "삭제" ? "anaDelete" : "anaRestore");
  await erase(); if (what === "되살리기") await page.getByTestId("ana-restore").getByRole("button", { name: "되살리기" }).click(); await held(h);
  await go(page, B); await expect(text(page, 1)).toHaveValue("기말 문항 1");
  const free = await text(page, 2).isEnabled(); // 그사이 칸이 잠겨 있으면 칠 수 없으니 잃을 글도 없다
  if (free) { await text(page, 2).click(); await page.keyboard.press("End"); await page.keyboard.type(" 이어 씀"); }
  h.go(); await page.waitForTimeout(1200); await expect(page.locator(".loading")).toHaveCount(0);
  await expect(text(page, 2)).toHaveValue(free ? "기말 문항 2 이어 씀" : "기말 문항 2"); await text(page, 2).blur();
  await expect.poll(async () => (await has(3, B)).q).toEqual(["기말 문항 1", free ? "기말 문항 2 이어 씀" : "기말 문항 2"]); expect((await has(3, A)).q.length).toBe(what === "삭제" ? 0 : 2);
});

test("AI 검수 초안: 저장 답이 늦은 사이 옮겨도 옮긴 시험의 초안은 그대로이고 누른 시험의 초안에 들어간다", async ({ page }) => {
  for (const e of [A, B]) sql(`insert into exam_analysis.ai_runs (workspace_id, school_id, school_year, subject, grade, semester, period, picked, status, draft, draft_ver) values ('weiz', ${S.sch}, ${year}, '수학', 1, ${e[0]}, '${e.slice(2)}', '{}'::jsonb, 'review', '${JSON.stringify({ questions: [{ no: "1", form: "객관식", source: "", qtype: "", unit: "", difficulty: "중", variant: "", content: `${e} 초안`, note: "" }], comment: "", author: "" })}'::jsonb, 1)`);
  const draft = (p: Page) => p.getByRole("table", { name: "AI 분석 초안" }).getByLabel("1번째 줄 세부 내용"), now = async (e: string) => { const r = (await call("anaAiCheck", keyOf(1, e))).open_run; return (await call("anaAiGet", { run_id: r.id })).run.draft.questions[0].content; };
  await open(page, 1, A); await expect(draft(page)).toHaveValue(`${A} 초안`); const h = await hold(page, "anaAiDraft");
  await draft(page).fill("고친 중간 초안"); await draft(page).blur(); await held(h); await go(page, B); await expect(draft(page)).toHaveValue(`${B} 초안`);
  h.go(); await page.waitForTimeout(800); await expect(draft(page)).toHaveValue(`${B} 초안`); expect([await now(A), await now(B)]).toEqual(["고친 중간 초안", `${B} 초안`]);
  await go(page, A); await expect(draft(page)).toHaveValue("고친 중간 초안"); sql("delete from exam_analysis.ai_runs");
});

test("단원 설명: 저장 답이 늦은 사이 과목을 바꿔도 바꾼 과목의 설명은 그대로", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/naesin/qsettings", 30_000);
  const sel = page.locator(".main .card", { hasText: "단원 설명(AI 문항 분석)" }).locator("select"), box = page.locator("table[aria-label='단원 설명']").getByLabel(`${UNIT} 설명`, { exact: true });
  await sel.first().selectOption("수학"); await sel.nth(1).selectOption("중"); await expect(box).toBeEnabled(); const h = await hold(page, "anaUnitNoteSave");
  await box.fill("수학 설명"); await box.blur(); await held(h); await sel.first().selectOption("과학"); await expect(box).toBeEnabled(); await expect(box).toHaveValue("");
  h.go(); await page.waitForTimeout(800); await expect(box).toHaveValue(""); await sel.first().selectOption("수학"); await expect(box).toHaveValue("수학 설명");
  expect([(await call("anaUnitNotes", { subject: "수학", level: "중" })).notes[UNIT], (await call("anaUnitNotes", { subject: "과학", level: "중" })).notes[UNIT] ?? ""]).toEqual(["수학 설명", ""]);
});

test("기록 가져오기: 첫 과목의 답이 늦은 사이 작업공간을 옮겨도 나머지 과목까지 처음 작업공간에 들어간다", async ({ page }) => {
  await openAs(page, OWNER, "/#/weiz/naesin/qsettings", 30_000);
  const box = page.locator(".card").filter({ has: page.getByRole("heading", { name: "기록 가져오기" }) }), csv = (s: string) => ({ name: `가상 ${s} 기록.csv`, mimeType: "text/csv", buffer: Buffer.from(`\ufeff학교,학기,중간/기말,학년,번호,문항 내용\n${SCH},${year}학년도 2학기,중간,1,1,가져온 ${s} 문항`) });
  await box.locator("input[type=file]").setInputFiles([csv("수학"), csv("과학")]); await box.getByRole("button", { name: "미리 보기" }).click(); await expect(box.getByRole("button", { name: "가져오기 실행" })).toBeEnabled();
  const h = await hold(page, "anaImport"); await box.getByRole("button", { name: "가져오기 실행" }).click(); await page.getByRole("dialog", { name: "가져오기 실행" }).getByRole("button", { name: "가져오기", exact: true }).click(); await held(h);
  await page.evaluate(() => { location.hash = "/yonsei/naesin/qsettings"; }); const ask = page.getByRole("button", { name: "옮기기", exact: true }); await page.waitForTimeout(500); if (await ask.count()) await ask.click();
  await page.waitForTimeout(800); h.go(); await page.waitForTimeout(1500);
  for (const s of ["수학", "과학"]) expect.soft(((await call("anaSheet", keyOf(1, "2-중간", s))).questions as J[]).map((q) => q.content), s).toEqual([`가져온 ${s} 문항`]);
  await page.goto(`/#/weiz/naesin/qinput?${new URLSearchParams({ c: String(S.cid), y: String(year), s: "수학", l: "중", sc: String(S.sch), g: "1", e: "2-중간" })}`); await expect(page.locator(".loading")).toHaveCount(0);
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click(); const log = page.getByRole("table", { name: "바뀐 내역" });
  await expect(log, "단추 이름과 같은 말").toContainText("기록 가져오기"); await expect(log).not.toContainText("일괄 가져오기");
});

test("엑셀로 넣기: 새 시험을 만드는 답이 늦은 사이 영어 시험으로 옮겨도, 묻는 창 없이 누른 시험에 미리 보기대로 들어간다", async ({ page }) => {
  await call("naesinSubjectSave", { center_id: S.cid, name: "영어", layout: "english", sort: 30 }); const N2 = "2-기말"; // 2-중간 은 앞 걸음(기록 가져오기)이 만든 시험이다
  await open(page, 1, N2);
  const head = ["학교", "학기", "중간/기말", "학년", "번호", "문항 내용", "난이도", "형태", "유형", "단원"], buffer = Buffer.from(xlsxBytes([{ name: "문항", rows: [head, [SCH, `${year}학년도 2학기`, "기말", "1", "1", "엑셀 새 문항", "특별", "객관식", "", ""]] }]));
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.locator(".head").getByRole("button", { name: "엑셀로 넣기" }).click()]);
  await fc.setFiles({ name: "가상.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer });
  const d = page.getByRole("dialog", { name: "엑셀로 넣기" }), h = await hold(page, "anaEnsure"); await expect(d).toContainText("특상"); await d.getByRole("button", { name: "적용" }).click(); await held(h);
  await shut(page, "엑셀로 넣기"); await page.evaluate((x) => { location.hash = x; }, `/weiz/naesin/qinput?${new URLSearchParams({ c: String(S.cid), y: String(year), s: "영어", l: "중", sc: String(S.sch), g: "1", e: A })}`); await expect(page.getByLabel("과목", { exact: true })).toHaveValue("영어");
  h.go(); await expect.poll(async () => ((await call("anaSheet", keyOf(1, N2))).questions as J[]).map((x) => [x.content, x.difficulty])).toEqual([["엑셀 새 문항", "특상"]]);
  await expect(page.getByText("다른 분이 먼저 고쳤습니다")).toHaveCount(0); expect((await call("anaSheet", keyOf(1, A, "영어"))).questions).toEqual([]);
});
