// 내신 설정: 내가 열어 두거나 칸에 쓰는 사이 다른 창이 같은 과목 · 선택 목록 · 표시 이름 · 단원 설명 · 지시문을 고친다.
//   다른 분의 고침을 묻지 않고 덮거나 되돌리지 않는지를 서버 값으로 본다. 자료는 모두 지어낸 것.
import { type Locator, type Page, test } from "@playwright/test";
import { type J, openAs } from "./daily_kit";
import { naesinYear as year } from "./naesin_year";
import { call, expect, OWNER, S, setup, sql } from "./naesin_ways_kit";
import { API } from "./urls";

test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const open = (page: Page) => openAs(page, OWNER, "/#/weiz/naesin/qsettings", 30_000);
const subs = async (): Promise<J[]> => ((await call("naesinPick", { area: "analysis" })).subjects as J[]).filter((s) => s.center_id === S.cid).sort((a, b) => a.sort - b.sort);
const names = async (): Promise<string[]> => (await subs()).map((s) => s.name);
const sub = async (n: string): Promise<J> => (await subs()).find((s) => s.name === n)!;
const add = (name: string, sort: number) => call("naesinSubjectSave", { center_id: S.cid, name, layout: "basic", sort });
/** 다른 분이 과목을 한 칸 위로 */
const up = async (n: string) => { const l = await subs(), i = l.findIndex((s) => s.name === n); await call("naesinSubjectMove", { center_id: S.cid, id: l[i].id, dir: "up", over: l[i - 1].id }); };
const codes = async (kind: string): Promise<string[]> => ((await call("anaCodes")).codes as J[]).filter((c) => c.kind === kind && c.subject === "수학" && c.level === "중").map((c) => c.name);
const putCodes = (kind: string, list: string[]) => call("anaCodesSave", { kind, subject: "수학", level: "중", names: list });
const title = async (): Promise<string> => ((await call("naesinPick", { area: "analysis" })).centers as J[]).find((c) => c.id === S.cid)!.display_name ?? "";
const putTitle = (display_name: string) => call("anaCenterSave", { center_id: S.cid, display_name });
const note = async (u: string): Promise<string> => (await call("anaUnitNotes", { subject: "수학", level: "중" })).notes[u] ?? "";
const putNote = (name: string, t: string) => call("anaUnitNoteSave", { subject: "수학", level: "중", name, note: t });
/** 이 동작의 첫 부름이 서버에 닿기 전에 붙잡는다(go 뒤에 간다) */
async function slow(page: Page, action: string): Promise<{ n: number; go: () => void }> {
  let free = () => {};
  const gate = new Promise<void>((ok) => { free = ok; }), h = { n: 0, go: () => free() };
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== action || h.n) return r.fallback(); h.n++; await gate; return r.fallback(); });
  return h;
}
const got = (h: { n: number }) => expect.poll(() => h.n, "보낸 것을 붙잡음").toBe(1);
const box = (page: Page) => page.getByTestId("conflict"), toasts = (page: Page) => page.locator("#toasts");
const list = (page: Page) => page.getByRole("textbox", { name: "선택 목록", exact: true });
async function kind(page: Page, k: string): Promise<void> {
  const c: Locator = page.locator(".card").filter({ has: page.getByRole("heading", { name: /^선택 목록/ }) });
  for (const [name, v] of [["과목", "수학"], ["학교급", "중"], ["종류", k]] as const) await c.getByRole("combobox", { name, exact: true }).selectOption(v); // 이름표가 칸을 감싸 getByLabel 로는 보기의 글까지 이름이 된다
}
const center = (page: Page) => page.getByLabel("학원 표시 이름", { exact: true });
const U = ["[중1] 가상단원 (22개정)", "[중1] 나상단원 (22개정)"];

test.beforeAll(async () => {
  test.setTimeout(180_000); await setup();
  await add("수학", 10); await add("과학", 20); await putCodes("unit", U);
  sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ('weiz', 'exam_analysis', 'summary', 1, '가상 총평 1판', 'owner@test.kr'), ('weiz', 'exam_analysis', 'summary', 2, '가상 총평 2판', 'owner@test.kr')`);
});
test.afterAll(() => S.rq?.dispose());

test("1. 다른 분이 과목 순서를 바꾼 것을 모르고 [사용]을 꺼도, 바꾼 순서는 그대로다", async ({ page }) => {
  for (const [n, s] of [["갑과목", 910], ["을과목", 920], ["병과목", 930]] as const) await add(n, s);
  await open(page); await expect(page.getByLabel("병과목 사용", { exact: true })).toBeVisible();
  await up("병과목"); await up("병과목"); expect((await names()).slice(-3)).toEqual(["병과목", "갑과목", "을과목"]);
  await page.getByLabel("병과목 사용", { exact: true }).click(); await expect.poll(async () => (await sub("병과목")).active).toBe(false);
  expect((await names()).slice(-3), "다른 분이 정한 순서").toEqual(["병과목", "갑과목", "을과목"]);
});

test("2. 다른 분이 과목 순서를 바꾼 것을 모르고 [위로]를 누르면, 옮기지 않고 알린다", async ({ page }) => {
  await add("정과목", 940); await add("무과목", 950); await open(page); await expect(page.getByRole("button", { name: "무과목 위로" })).toBeVisible();
  await up("정과목"); const was = await names(); // 무과목을 올려 두었으면 누른 대로 된 상태라 서버가 그대로 성공으로 답한다 — 옆 과목이 다른 데로 간 경우만 어긋난다
  await page.getByRole("button", { name: "무과목 위로" }).click();
  await expect(toasts(page)).toContainText("다른 분이 과목 순서를 먼저 바꿨습니다"); expect(await names()).toEqual(was);
  await expect.poll(async () => (await page.getByRole("table", { name: "과목 목록" }).locator("tbody tr td:first-child").allInnerTexts()).map((t) => t.trim())).toEqual(was);
});

test("3. 과목 [삭제]를 묻는 사이 다른 분이 그 과목에 문항을 넣으면, 삭제되지 않고 까닭이 나온다", async ({ page }) => {
  await add("기과목", 960); await open(page); await page.getByRole("button", { name: "기과목 삭제" }).click(); const d = page.getByRole("dialog", { name: "과목 삭제" }); await expect(d).toBeVisible();
  await call("anaSave", { school_id: S.sch["가상길중"], school_year: year, subject: "기과목", grade: 1, semester: 1, period: "중간", base: 0, comment: "", questions: [{ no: "1", form: "객관식", difficulty: "중", content: "다른 분 문항" }] });
  await d.getByRole("button", { name: "삭제", exact: true }).click(); await expect(toasts(page)).toContainText("기록이 있는 과목은 삭제할 수 없습니다"); expect(await names()).toContain("기과목");
});

test("4. 다른 분이 먼저 만든 과목을 모르고 같은 이름으로 추가하면, 둘이 되지 않고 까닭이 나오며 쓴 이름이 남는다", async ({ page }) => {
  await open(page); const n = page.getByLabel("새 과목 이름", { exact: true }); await n.fill("경과목"); await add("경과목", 970);
  await page.getByRole("button", { name: "+ 과목 추가" }).click(); await expect(toasts(page)).toContainText("같은 이름의 과목이 이미 있습니다"); await expect(n).toHaveValue("경과목");
  expect((await names()).filter((x) => x === "경과목")).toHaveLength(1);
});

test("5. 선택 목록을 쓰는 사이 다른 분이 같은 목록을 고치면 묻고 덮지 않는다. 묻는 사이 또 고쳐도 [내 목록으로 바꾸기]가 말없이 덮지 않는다", async ({ page }) => {
  await putCodes("form", ["객관식", "서답형"]); await open(page); await kind(page, "form"); await expect(list(page)).toHaveValue("객관식\n서답형");
  await list(page).fill("객관식\n서답형\n내가 넣은 줄"); await putCodes("form", ["객관식", "서답형", "다른 분 줄"]); await list(page).blur();
  await expect(box(page)).toBeVisible(); expect(await codes("form")).toEqual(["객관식", "서답형", "다른 분 줄"]);
  await putCodes("form", ["객관식", "서답형", "다른 분 줄", "다른 분 둘째 줄"]); await page.getByRole("button", { name: "내 목록으로 바꾸기" }).click(); await page.waitForTimeout(1200);
  expect(await codes("form"), "묻는 사이 새로 넣은 줄").toContain("다른 분 둘째 줄"); await expect(box(page), "새 목록으로 다시 묻는다").toBeVisible();
  await page.getByRole("button", { name: "내 목록으로 바꾸기" }).click(); await expect.poll(() => codes("form")).toEqual(["객관식", "서답형", "내가 넣은 줄"]);
});

test("6. 앞 목록의 저장이 늦은 채 다른 목록을 쓰는 사이 다른 분이 그 목록을 고치면, 앞 저장의 답이 새 목록을 실어 와도 묻지 않고 덮지 않는다", async ({ page }) => {
  await putCodes("form", ["객관식", "서답형"]); await putCodes("variant", ["유", "무"]); await open(page); await kind(page, "form"); const h = await slow(page, "anaCodesSave");
  await list(page).fill("객관식\n서답형\n단답형"); await list(page).blur(); await got(h); await kind(page, "variant"); await expect(list(page)).toHaveValue("유\n무");
  await list(page).fill("유\n무\n내가 넣은 줄"); await putCodes("variant", ["유", "무", "다른 분 줄"]); h.go(); await expect.poll(() => codes("form")).toContain("단답형"); await page.waitForTimeout(600);
  await expect(list(page), "쓰던 글").toHaveValue("유\n무\n내가 넣은 줄"); await list(page).blur(); await page.waitForTimeout(1200);
  expect(await codes("variant"), "다른 분이 넣은 줄").toEqual(["유", "무", "다른 분 줄"]); await expect(box(page)).toBeVisible();
});

test("7. 학원 표시 이름을 쓰는 사이 다른 분이 고치면 묻고 덮지 않는다. 묻는 사이 또 고쳐도 말없이 덮지 않는다", async ({ page }) => {
  await putTitle("가상 첫 이름"); await open(page); await expect(center(page)).toHaveValue("가상 첫 이름"); await center(page).fill("내 이름"); await putTitle("다른 분 이름"); await center(page).blur();
  await expect(box(page)).toContainText("다른 분 이름"); expect(await title()).toBe("다른 분 이름");
  await putTitle("또 바꾼 이름"); await page.getByRole("button", { name: /^내 값.*바꾸기$/ }).click(); await page.waitForTimeout(1200); expect(await title(), "묻는 사이 새로 바꾼 이름").toBe("또 바꾼 이름");
  await expect(box(page), "새 이름으로 다시 묻는다").toContainText("또 바꾼 이름"); await page.getByRole("button", { name: /그대로 두기$/ }).click(); await expect(center(page)).toHaveValue("또 바꾼 이름");
});

test("8. 학원 표시 이름을 쓰는 사이 목록을 새로 받아 다른 분이 고친 이름이 실려 와도, 묻지 않고 덮지 않는다", async ({ page }) => {
  await putTitle("가상 첫 이름"); await add("신과목", 980); await add("임과목", 990); await open(page); await expect(center(page)).toHaveValue("가상 첫 이름"); await up("신과목");
  const h = await slow(page, "naesinSubjectMove"); await page.getByRole("button", { name: "임과목 위로" }).click(); await got(h);
  await center(page).fill("내 이름"); await putTitle("다른 분 이름"); h.go(); await expect(toasts(page)).toContainText("다른 분이 과목 순서를 먼저 바꿨습니다"); await page.waitForTimeout(800);
  await expect(center(page), "쓰던 글").toHaveValue("내 이름"); await center(page).blur(); await page.waitForTimeout(1200);
  expect(await title()).toBe("다른 분 이름"); await expect(box(page)).toBeVisible();
});

test("9. 단원 설명: 묻는 사이 다른 분이 또 고치면 [내 값으로 바꾸기]를 눌러도 다시 묻고, 그 단원을 목록에서 빼면 까닭이 나오고 쓴 글이 남는다", async ({ page }) => {
  await open(page); const c = (u: string) => page.getByLabel(`${u} 설명`, { exact: true }), q = page.getByTestId("note-conflict"), mine = page.getByRole("button", { name: /^내 값.*바꾸기$/ });
  await page.getByLabel("단원 설명 과목").selectOption("수학"); await c(U[0]).fill("내 설명"); await putNote(U[0], "다른 분 설명"); await c(U[0]).blur(); await expect(q).toContainText("다른 분 설명");
  await putNote(U[0], "또 고친 설명"); await mine.click(); await expect(q).toContainText("또 고친 설명"); expect(await note(U[0])).toBe("또 고친 설명"); await mine.click(); await expect.poll(() => note(U[0])).toBe("내 설명");
  await c(U[1]).fill("빠질 단원의 설명"); await putCodes("unit", [U[0]]); await c(U[1]).blur(); await expect(page.getByRole("alert").filter({ hasText: "선택 목록에 없는 단원입니다" }).first()).toBeVisible(); await expect(c(U[1])).toHaveValue("빠질 단원의 설명");
  await putCodes("unit", U);
});

test("10. AI 분석 대상 과목: 다른 분이 다른 과목을 끈 것을 모르고 한 과목을 꺼도, 둘 다 꺼진 채다", async ({ page }) => {
  await add("계과목", 995); const all = await names(), on = async () => (await call("anaAiReady")).subjects as string[]; for (const s of all) await call("anaAiSubjectsSave", { subject: s, on: true, all });
  await open(page); const c = page.getByLabel("수학 AI 분석 대상", { exact: true }); await expect(c).toBeChecked();
  await call("anaAiSubjectsSave", { subject: "과학", on: false, all }); await c.click(); await expect.poll(on).not.toContain("수학"); const now = await on(); expect(now).toContain("계과목"); expect(now).not.toContain("과학");
});

test("11. AI 지시문: 연 사이 다른 분이 고치면 [저장]도 [이 버전으로 되돌리기]도 막히고 까닭이 나오며, 쓴 글은 창에 남는다", async ({ page }) => {
  const now = async () => ((await call("anaAiPrompts")).prompts as J[]).find((x) => x.key === "summary")!; await open(page);
  await page.getByRole("table", { name: "AI 지시문 목록" }).getByRole("button", { name: "4. 총평 고치기" }).click(); const t = page.getByTestId("ai-prompt-text"); await expect(t).toHaveValue("가상 총평 2판");
  await t.fill("내가 쓴 총평"); await call("anaAiPromptSave", { key: "summary", content: "다른 분 총평", base: (await now()).version });
  await page.getByTestId("ai-prompt-save").click(); const e = page.locator(".aip-err"); await expect(e).toContainText("그사이 다른 분이 이 지시문을 고쳤습니다"); await expect(t).toHaveValue("내가 쓴 총평");
  await page.getByLabel("되돌릴 버전").selectOption("1"); await page.getByRole("button", { name: "이 버전으로 되돌리기" }).click(); await page.waitForTimeout(1000); await expect(e).toContainText("그사이 다른 분이"); expect((await now()).content).toBe("다른 분 총평");
});

test("12. 과목을 추가하는 사이 다른 분이 다른 센터에 같은 이름의 과목과 선택 목록을 만들어 두면, 그 목록을 복사한 목록으로 덮지 않는다", async ({ page }) => {
  const two = ((await call("naesinPick", { area: "analysis" })).centers as J[]).find((c) => c.id !== S.cid)!, has = async (kind: string) => ((await call("anaCodes")).codes as J[]).filter((c) => c.subject === "공과목" && c.level === "중" && c.kind === kind).map((c) => c.name);
  await putCodes("form", ["객관식", "서답형"]); await putCodes("variant", ["유", "무"]); await open(page); await page.getByLabel("새 과목 이름", { exact: true }).fill("공과목");
  await call("naesinSubjectSave", { center_id: two.id, name: "공과목", layout: "basic", sort: 10 }); await call("anaCodesSave", { kind: "form", subject: "공과목", level: "중", names: ["다른 센터가 적은 줄"] });
  await page.getByRole("button", { name: "+ 과목 추가" }).click(); await expect(toasts(page)).toContainText("과목을 만들었습니다"); expect(await has("form"), "다른 센터의 목록").toEqual(["다른 센터가 적은 줄"]); expect(await has("variant"), "비어 있던 목록은 복사").toEqual(["유", "무"]);
});
