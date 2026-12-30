// 저장이 끊겨 [저장 안 됨]인 글이 있는 채로 옮기려 하면 옮기기 전에 묻는다(틀119 · 120): 머무르기 = 글과 [저장 안 됨]이 그대로 · 다시 누르면 쓴 자리에 저장, 버리고 옮기기 = 그때만 버림.
//   내신 설정(선택 목록 · 학원 표시 이름 → 센터 · 과목) · 기출 문항 입력(새 시험의 총평 · 새 줄 → 다른 시험, 작업공간 A · B) · 보관한 칸(→ 다른 작업공간).
//   느리기만 한 저장은 묻지 않고 쓴 자리에 저장된다. 자료는 모두 지어낸 가상 자료. 사진은 SHOTS_DIR 아래 ask_before_move/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 });
test.describe.configure({ timeout: 180_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, shot = shooter("ask_before_move");
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (a: string, b: J = {}, ws = "weiz"): Promise<J> => apiCall(S.rq, a, b, S.T, ws);

/** 이 동작들의 요청을 끊는다. on = false 로 두면 다시 이어진다 */
async function cutting(page: Page, ...actions: string[]): Promise<{ on: boolean }> {
  const c = { on: true };
  await page.route(API, (r) => (c.on && actions.includes((r.request().postDataJSON() as J)?.action) ? r.abort("internetdisconnected") : r.fallback()));
  return c;
}
async function write(c: Locator, v: string): Promise<void> { await c.fill(v); await c.blur(); }
const hash = (page: Page, h: string) => page.evaluate((x) => { location.hash = x; }, h);
const unsaved = (page: Page) => page.locator(".hsave button.savest").filter({ hasText: "저장 안 됨" });
const asked = (page: Page, name = "화면을 옮길까요?") => page.getByRole("dialog", { name });
const stay = async (page: Page, name?: string) => { await asked(page, name).getByRole("button", { name: "머무르기" }).click(); await expect(asked(page, name)).toHaveCount(0); };
const leave = async (page: Page, name?: string) => { await asked(page, name).getByRole("button", { name: "버리고 옮기기" }).click(); await expect(asked(page, name)).toHaveCount(0); };
/** 옮긴 뒤 화면이 다 바뀌게(받는 중이 끝나고, 저장 중도 없음) */
const settled = async (page: Page) => { await page.waitForTimeout(700); await expect(page.locator(".loading")).toHaveCount(0); await expect(page.getByText("저장 중…")).toHaveCount(0); };

const SUBJ: J = { weiz: "수학", yonsei: "영어" };
const exam = (page: Page, name: string) => page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name });
const total = (page: Page) => page.getByLabel("문항 분석 총평");
const paperUrl = (ws: string, grade: number, e: string) => `/${ws}/naesin/qinput?c=${S[`c_${ws}`]}&y=${year}&s=${encodeURIComponent(SUBJ[ws])}&l=${encodeURIComponent("중")}&sc=${S[`sc_${ws}`]}&g=${grade}&e=${encodeURIComponent(e)}`;
const sheet = (ws: string, grade: number, semester: number, period: string) => call("anaSheet", { school_id: S[`sc_${ws}`], school_year: year, subject: SUBJ[ws], grade, semester, period }, ws);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  sql("update core.workspace_areas set ready = true where area in ('analysis','scores_naesin')");
  S.rq = await rqNew.newContext();
  S.T = await token(S.rq, OWNER, "원장");
  const cs = (await call("me")).centers as J[];
  for (const ws of ["weiz", "yonsei"]) {
    const c = S[`c_${ws}`] = cs.find((x) => x.workspace_id === ws)!.id;
    const has = ((await call("naesinPick", { area: "analysis" }, ws)).subjects as J[] ?? []).filter((x) => x.center_id === c).map((x) => x.name);
    for (const [n, sort] of ws === "weiz" ? [["수학", 10], ["과학", 20]] as const : [["영어", 10]] as const) if (!has.includes(n)) await call("naesinSubjectSave", { center_id: c, name: n, layout: "basic", sort }, ws);
    sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${ws}', ${c}, '가상물음중', '중')`);
    S[`sc_${ws}`] = ((await call("naesinPick", { area: "analysis" }, ws)).schools as J[]).find((x) => x.name === "가상물음중")!.id;
  }
  S.two = ((await call("naesinPick", { area: "analysis" })).centers as J[]).find((c) => c.id !== S.c_weiz)!.id;
});
test.afterAll(() => S.rq?.dispose());

const nameOf = async (id: number): Promise<string> => ((await call("naesinPick", { area: "analysis" })).centers as J[]).find((c) => c.id === id)!.display_name ?? "";
const codes = async (s: string): Promise<string[]> => ((await call("anaCodes")).codes as J[]).filter((c) => c.subject === s && c.level === "중" && c.kind === "difficulty").map((c) => c.name);
/** 내신 설정을 '수학 중학교 난이도' 목록으로 연다 */
async function openSettings(page: Page) {
  await openAs(page, OWNER, `/#/weiz/naesin/qsettings?c=${S.c_weiz}`, 60_000);
  const card = page.locator(".card").filter({ has: page.getByLabel("선택 목록", { exact: true }) }), pick = (n: string) => card.locator("label", { hasText: new RegExp(`^${n}`) }).locator("select");
  await pick("과목").selectOption("수학"); await pick("종류").selectOption({ value: "difficulty" });
  return { list: card.getByLabel("선택 목록", { exact: true }), name: page.getByLabel("학원 표시 이름"), pick, center: page.locator(".head").getByLabel("센터") };
}

test("내신 설정: 두 칸이 끊긴 채 센터를 바꾸려 하면 물음 → 머무르면 그대로 · 다시 누르면 쓴 센터에 저장 → 버리고 옮기면 그때만 버림", async ({ page }) => {
  await call("anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상"] });
  const was = await nameOf(S.two), p = await openSettings(page);
  await expect(p.list).toHaveValue("상");
  const cut = await cutting(page, "anaCodesSave", "anaCenterSave");
  await write(p.list, "상\n중"); await expect(unsaved(page)).toBeVisible();
  await write(p.name, "가상 표시 이름"); await expect(p.name).toBeEnabled(); await expect(unsaved(page)).toBeVisible();
  await p.center.selectOption(String(S.two));
  await expect(asked(page)).toContainText("선택 목록(수학 중학교 난이도)"); await expect(asked(page)).toContainText("학원 표시 이름(");
  await shot(page, "1_내신설정_센터바꾸기_물음");
  await stay(page);
  await expect(p.center, "고르기도 그대로").toHaveValue(String(S.c_weiz));
  await expect(p.list).toHaveValue("상\n중"); await expect(p.name).toHaveValue("가상 표시 이름"); await expect(unsaved(page)).toBeVisible();
  cut.on = false;
  await unsaved(page).click(); await expect(unsaved(page)).toHaveCount(0); await settled(page);
  expect(await codes("수학"), "선택 목록 저장").toEqual(["상", "중"]);
  expect(await nameOf(S.c_weiz), "쓴 센터에 저장").toBe("가상 표시 이름");
  expect(await nameOf(S.two), "다른 센터는 그대로").toBe(was);
  // 버리고 옮기기
  cut.on = true;
  await write(p.name, "버릴 이름"); await expect(unsaved(page)).toBeVisible();
  await p.center.selectOption(String(S.two)); await leave(page); await settled(page);
  await expect(p.center).toHaveValue(String(S.two)); await expect(p.name).toHaveValue(was); await expect(unsaved(page)).toHaveCount(0);
  cut.on = false;
  await p.center.selectOption(String(S.c_weiz)); await settled(page);
  await expect(asked(page), "버린 뒤에는 묻지 않음").toHaveCount(0); await expect(p.name).toHaveValue("가상 표시 이름");
  expect(await nameOf(S.c_weiz)).toBe("가상 표시 이름"); expect(await nameOf(S.two)).toBe(was);
});

test("내신 설정: 한 칸이 끊긴 뒤 다른 칸이 저장돼도 [저장 안 됨]이 남고, 과목을 바꾸려 해도 묻는다", async ({ page }) => {
  await call("anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["상"] });
  const p = await openSettings(page), Q = "다른 목록으로 옮길까요?", cut = await cutting(page, "anaCodesSave");
  await write(p.list, "상\n하"); await expect(unsaved(page)).toBeVisible();
  await write(p.name, "가상 새 이름"); await expect.poll(() => nameOf(S.c_weiz)).toBe("가상 새 이름");
  await expect(unsaved(page), "앞 칸은 아직 저장되지 않음").toBeVisible();
  await p.pick("과목").selectOption("과학");
  await expect(asked(page, Q)).toContainText("선택 목록(수학 중학교 난이도)"); await stay(page, Q);
  await expect(p.pick("과목")).toHaveValue("수학"); await expect(p.list).toHaveValue("상\n하");
  cut.on = false;
  await unsaved(page).click(); await expect(unsaved(page)).toHaveCount(0); await settled(page);
  expect(await codes("수학")).toEqual(["상", "하"]);
  await p.pick("과목").selectOption("과학"); await expect(p.pick("과목")).toHaveValue("과학"); await expect(asked(page, Q)).toHaveCount(0);
});

test("내신 설정: 느리기만 한 저장은 센터를 바꿔도 묻지 않고 쓴 센터에 저장", async ({ page }) => {
  const was = await nameOf(S.two), p = await openSettings(page);
  let free = () => {}, n = 0; const gate = new Promise<void>((ok) => { free = ok; });
  await page.route(API, async (r) => { if ((r.request().postDataJSON() as J)?.action !== "anaCenterSave") return r.fallback(); n++; await gate; return r.fallback(); });
  await write(p.name, "가상 느린 이름"); await expect.poll(() => n).toBe(1);
  await p.center.selectOption(String(S.two)); await page.waitForTimeout(500);
  await expect(asked(page)).toHaveCount(0); await expect(p.center).toHaveValue(String(S.two));
  free(); await expect.poll(() => nameOf(S.c_weiz)).toBe("가상 느린 이름"); await settled(page);
  expect(await nameOf(S.two)).toBe(was); await expect(p.name).toHaveValue(was);
});

for (const [ws, ko] of [["weiz", "작업공간 A"], ["yonsei", "작업공간 B"]]) {
  test(`기출 문항 입력(${ko}): 새 시험의 총평이 끊긴 채 다른 시험을 누르면 물음 → 머무르면 그대로 · 다시 누르면 제 시험에 → 버리고 옮기면 그때만 버림`, async ({ page }) => {
    await openAs(page, OWNER, `/#${paperUrl(ws, 2, "1-중간")}`, 60_000);
    await expect(total(page)).toBeVisible();
    const cut = await cutting(page, "anaEnsure");
    await write(total(page), "가상 총평 하나"); await expect(unsaved(page)).toBeVisible();
    await exam(page, "1학기 기말").click();
    await expect(asked(page)).toContainText(`가상물음중 2학년 1학기 중간 ${SUBJ[ws]} 문항 분석 총평`);
    await shot(page, `2_문항입력_시험바꾸기_물음_${ws}`);
    await stay(page);
    await expect(exam(page, "1학기 중간")).toHaveAttribute("aria-pressed", "true");
    await expect(total(page)).toHaveValue("가상 총평 하나"); await expect(unsaved(page)).toBeVisible();
    await hash(page, paperUrl(ws, 2, "2-중간")); await expect(asked(page), "주소로 옮겨도 물음").toBeVisible(); await stay(page); // 링크 · 뒤로 가기도 같은 길
    await expect(total(page)).toHaveValue("가상 총평 하나");
    cut.on = false;
    await unsaved(page).click(); await expect(unsaved(page)).toHaveCount(0); await settled(page);
    expect((await sheet(ws, 2, 1, "중간")).paper?.comment, "제 시험에 저장").toBe("가상 총평 하나");
    await exam(page, "1학기 기말").click(); await expect(exam(page, "1학기 기말")).toHaveAttribute("aria-pressed", "true");
    await expect(asked(page)).toHaveCount(0); await settled(page); await expect(total(page)).toHaveValue("");
    // 버리고 옮기기: 총평과 넣지 못한 새 줄
    cut.on = true;
    await write(total(page), "버릴 총평"); await expect(unsaved(page)).toBeVisible();
    await write(page.getByLabel("1번째 줄 세부 내용"), "버릴 문항"); await expect(page.getByText("저장 중…")).toHaveCount(0);
    await exam(page, "1학기 중간").click();
    await expect(asked(page)).toContainText("새 줄 1개"); await leave(page); await settled(page);
    await expect(total(page)).toHaveValue("가상 총평 하나"); await expect(unsaved(page)).toHaveCount(0);
    cut.on = false;
    await exam(page, "1학기 기말").click(); await settled(page);
    await expect(total(page)).toHaveValue(""); await expect(page.getByLabel("1번째 줄 세부 내용")).toHaveValue(""); await expect(unsaved(page)).toHaveCount(0);
    expect((await sheet(ws, 2, 1, "기말")).paper).toBeNull();
  });
}

test("못 보내 보관한 칸이 있는 채 작업공간을 바꾸려 하면 물음(칸 이름) → 머무르면 이어서 저장 → 버리고 옮기면 저장하지 않음", async ({ page }) => {
  const id = (await call("anaEnsure", { school_id: S.sc_weiz, school_year: year, subject: "수학", grade: 3, semester: 1, period: "중간" })).id;
  await call("anaRowAdd", { id, values: { no: "1", content: "가상 문항" }, client_key: "ask-move-1" });
  await openAs(page, OWNER, `/#${paperUrl("weiz", 3, "1-중간")}`, 60_000);
  const c = page.getByLabel("1번째 줄 세부 내용"), saved = async () => (await sheet("weiz", 3, 1, "중간")).questions[0].content;
  await expect(c).toHaveValue("가상 문항");
  const cut = await cutting(page, "anaCell");
  await write(c, "고친 문항"); await expect(unsaved(page)).toBeVisible();
  await hash(page, "/yonsei/home");
  await expect(asked(page)).toContainText("보내지 못한 문항 입력 칸이 1개 있습니다: 1 세부 내용 고친 문항");
  await shot(page, "3_작업공간바꾸기_물음");
  await stay(page); await expect(c).toHaveValue("고친 문항");
  cut.on = false;
  await expect.poll(saved, { timeout: 30_000 }).toBe("고친 문항"); await expect(unsaved(page)).toHaveCount(0);
  cut.on = true;
  await write(c, "버릴 문항"); await expect(unsaved(page)).toBeVisible();
  await hash(page, "/yonsei/home"); await leave(page);
  await expect(page).toHaveURL(/#\/yonsei\/home/); cut.on = false;
  await page.waitForTimeout(6000); // 5초 다시 보내기가 돌았을 시간
  expect(await saved()).toBe("고친 문항");
});

test("보내는 중에 옮긴 뒤 저장이 끊긴 칸: 그 작업공간으로 돌아올 때는 잃을 것이 없으므로 묻지 않고, 연결되면 저장됨", async ({ page }) => {
  const url = paperUrl("weiz", 1, "1-중간"), id = (await call("anaEnsure", { school_id: S.sc_weiz, school_year: year, subject: "수학", grade: 1, semester: 1, period: "중간" })).id;
  await call("anaRowAdd", { id, values: { no: "1", content: "가상 문항" }, client_key: "ask-back-1" });
  await openAs(page, OWNER, "/#" + url, 60_000);
  const c = page.getByLabel("1번째 줄 세부 내용"), saved = async () => (await sheet("weiz", 1, 1, "중간")).questions[0].content;
  await expect(c).toHaveValue("가상 문항");
  let down = true, go = () => {}, sent = 0; const gate = new Promise<void>((ok) => { go = ok; });
  await page.route(API, async (r) => {
    if ((r.request().postDataJSON() as J)?.action !== "anaCell") return r.fallback();
    sent++; await gate; return down ? r.abort("internetdisconnected") : r.fallback();
  });
  await write(c, "가는 중 문항"); await expect.poll(() => sent).toBe(1);
  await hash(page, "/yonsei/home"); await expect(page).toHaveURL(/#\/yonsei\/home/); await expect(asked(page), "아직 못 보낸 칸이 없음").toHaveCount(0);
  go(); await page.waitForTimeout(500);
  await hash(page, url); await page.waitForTimeout(500);
  await expect(asked(page), "돌아오는 길에는 묻지 않음").toHaveCount(0); await expect(page).toHaveURL(/#\/weiz\//);
  expect(await saved(), "끊긴 동안은 그대로").toBe("가상 문항");
  down = false;
  await expect.poll(saved, { timeout: 30_000 }).toBe("가는 중 문항");
});

test("단원 설명: 한 작업공간에서 저장하지 못한 글은 다른 작업공간의 같은 이름 단원 칸에 보이지 않고, 돌아오면 그대로 있어 다시 저장됨", async ({ page }) => {
  const unit = "[중2] 가상 단원 (22개정)", other = "다른 작업공간 설명";
  await call("naesinSubjectSave", { center_id: S.c_yonsei, name: "수학", layout: "basic", sort: 20 }, "yonsei");
  for (const ws of ["weiz", "yonsei"]) await call("anaCodesSave", { kind: "unit", subject: "수학", level: "중", names: [unit] }, ws);
  await call("anaUnitNoteSave", { subject: "수학", level: "중", name: unit, note: other }, "yonsei");
  await openAs(page, OWNER, `/#/weiz/naesin/qsettings?c=${S.c_weiz}`, 60_000);
  const c = page.getByLabel(`${unit} 설명`), subj = page.getByLabel("단원 설명 과목"), again = page.getByRole("button", { name: "다시 저장" });
  await subj.selectOption("수학"); await expect(c).toBeEnabled();
  const cut = await cutting(page, "anaUnitNoteSave");
  await write(c, "못 보낸 설명"); await expect(again).toBeVisible();
  await hash(page, "/yonsei/naesin/qsettings"); await expect(page).toHaveURL(/#\/yonsei\//); await settled(page);
  await subj.selectOption("수학"); await expect(c).toBeEnabled();
  await expect(c, "그 작업공간의 글").toHaveValue(other); await expect(again).toHaveCount(0);
  await hash(page, `/weiz/naesin/qsettings?c=${S.c_weiz}`); await settled(page); await subj.selectOption("수학");
  await expect(c, "돌아오면 쓴 글이 그대로").toHaveValue("못 보낸 설명");
  cut.on = false;
  await again.click(); await expect(again).toHaveCount(0);
  await expect.poll(async () => (await call("anaUnitNotes", { subject: "수학", level: "중" })).notes[unit]).toBe("못 보낸 설명");
  expect((await call("anaUnitNotes", { subject: "수학", level: "중" }, "yonsei")).notes[unit]).toBe(other);
});

test("내신 성적의 틀린 점수(빨간 칸): 작업공간을 옮겼다 돌아와도 쓴 값과 까닭이 남고, 고치면 저장됨", async ({ page }) => {
  const st = (await call("naesinStudentAdd", { center_id: S.c_weiz, school_year: year, school_id: S.sc_weiz, grade_at: "중2", name: "물음가" })).student.id;
  const key = { center_id: S.c_weiz, school_year: year, semester: 1, period: "중간", subject: "수학" }, id = (await call("naesinExamEnsure", key)).id;
  await call("naesinRowAdd", { id, school_id: S.sc_weiz, grade_at: "중2", student_id: st, score: "88" });
  const url = `/weiz/naesin/input?c=${S.c_weiz}&y=${year}&s=${encodeURIComponent("수학")}&e=${encodeURIComponent("1-중간")}`;
  await openAs(page, OWNER, `/#${url}`, 60_000);
  const c = page.getByLabel("가상물음중 중2 물음가 점수"), saved = async () => Number((await call("naesinExamGet", key)).rows[0].score);
  await expect(c).toHaveValue("88");
  await write(c, "880"); await expect(c).toHaveAttribute("aria-invalid", "true");
  await hash(page, "/yonsei/naesin/input"); await expect(page).toHaveURL(/#\/yonsei\//); await settled(page);
  await hash(page, url); await settled(page);
  await expect(c, "쓴 값이 그대로").toHaveValue("880"); await expect(c).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("tr.row-note.bad")).toContainText("저장 안 됨");
  expect(await saved(), "저장된 점수는 그대로").toBe(88);
  await write(c, "90"); await expect.poll(saved).toBe(90); await expect(c).not.toHaveAttribute("aria-invalid", "true");
});
