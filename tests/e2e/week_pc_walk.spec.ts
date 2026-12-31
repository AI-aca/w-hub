// PC 주간 기록을 선생님이 쓰는 식으로 끝까지(전수조사 26번): 한 주씩 · 한 항목씩 · 안 쓴 곳 · 붙여넣기 · 바뀐 내역에서 되돌리기를 1차(0~5점 · 복습) · 2차(처음 기준) 둘 다.
//   넣기 → 저장 → 새로 고침 → 평가 · 학생 화면 · 리포트에 같은 값 → 고치기 → 지우기 · 저장 전 이어 치기 · 보기를 오간 뒤 · 다른 화면에서 반을 옮기고 돌아온 뒤 · 같은 이름 둘
//   · 지난 날짜로 옮긴 학생 · 그만둔 날이 있는 학생 · 수학 반과 과학 반을 따로 둔 과정과 아닌 과정 · 맡은 반만 있는 선생님. 자료는 모두 지어낸 가상 자료.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 240_000 });
test.beforeAll(resetDb);
const S: J = { kid: {} }, LOAD = { timeout: 30_000 }, TEACHER = "pcw1@test.kr";
const N = ["가상강하나", "가상김두리", "가상박세찬", "가상서네모", "가상오다섯"], TWIN = "가상한쌍둥";
const shot = shooter("week_pc_walk");
/** 바뀐 화면은 1707 과 1280 둘 다 */
const both = async (p: Page, n: string) => { await shot(p, n); await p.setViewportSize({ width: 1280, height: 800 }); await shot(p, `${n}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
/** PR 사진(docs/화면_기준.md): 작업공간 이름은 가림 */
const prShot = (p: Page, n: string) => p.screenshot({ path: `${process.env.SHOTS_DIR ?? "test-results/shots"}/pr/970/${n}.png`, mask: [p.getByText(S.ws), p.locator(".brand-top"), p.locator(".top .ws, .top .ws-pick, .top .wsname")] });
let call: (a: string, b?: J) => Promise<J>;
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, "weiz"); await page.setViewportSize({ width: 1707, height: 897 }); });

const cell = (p: Page, n: string, l: string) => p.getByLabel(`${n} ${l}`, { exact: true });
const saved = (p: Page) => expect(p.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
const type = async (p: Page, n: string, l: string, v: string) => { const x = cell(p, n, l); await x.fill(v); await x.press("Tab"); };
/** 주소만 바꿈(새로 고치지 않음 — 화면이 들고 있던 표가 남는 길) */
const hash = async (p: Page, path: string) => { await p.evaluate((h) => { location.hash = h; }, `#/weiz/class/${path}`); await expect(p.locator(".loading")).toHaveCount(0, LOAD); };
const enter = (p: Page, path: string, who = "owner@test.kr") => openAs(p, who, `/#/weiz/class/${path}`, 45_000);
const tab = async (p: Page, name: string) => { await p.getByRole("tab", { name, exact: true }).click(); await expect(p.locator(".loading")).toHaveCount(0, LOAD); };
const now = (t: J, i: number, cls = S.A, sub = S.math) => `${t.id}/week/now/${cls}/${sub}/${t.w[i]}`;
const item = (t: J, f: string, cls = S.A, sub = S.math) => `${t.id}/week/item/${cls}/${sub}/${f}`;
const sheet = async (t: J, i: number, cls = S.A, sub = S.math): Promise<J[]> => (await call("weekSheet", { term_id: t.id, class_id: cls, subject_id: sub, week_id: t.w[i] })).rows;
const row = async (t: J, i: number, id: string, cls = S.A, sub = S.math): Promise<J | undefined> => (await sheet(t, i, cls, sub)).find((r) => r.student.id === id);
const evalOf = async (t: J, id: string, cls = S.A): Promise<J> => ((await call("evalClass", { term_id: t.id, class_id: cls })).rows as J[]).find((r) => r.student_id === id)!;
const ver = async (id: string) => ((await call("rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === id)!.ver;
const log = async (p: Page) => { await p.getByRole("button", { name: "바뀐 내역", exact: true }).click(); const d = p.getByRole("dialog", { name: "바뀐 내역" }); await expect(d.locator(".loading")).toHaveCount(0, LOAD); return d; };

test("준비: 과정 둘(수학 반 · 과학 반 따로 / 아님) · [1차] · [2차] · 반 둘 · 과목 둘 · 같은 이름 둘 · 맡은 반만 있는 선생님", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "가상원장");
  S.ws = ((await call("me")).workspaces as J[]).find((w) => w.id === "weiz")!.name;
  await token(request, TEACHER, "가상강사하나");
  await call("userSave", { email: TEACHER, name: "가상강사하나", status: "approved", memberships: ["class", "scores_weekly"].map((area) => ({ workspace_id: "weiz", area, role: "editor" })) });
  await call("staffSave", { name: "가상강사하나", email: TEACHER });
  await call("staffSave", { name: "가상강사둘" });
  await call("classSetup", { kind: "course", name: "가상 피씨과정", split_sci: true });
  S.course = ((await call("classMeta")).courses as J[]).find((c) => c.name === "가상 피씨과정")!.id;
  await call("classSetup", { kind: "term", course_id: S.course, name: "[1차] 가상", starts_on: "2026-10-01", ends_on: "2026-11-30" });
  await call("classSetup", { kind: "term", course_id: S.course, name: "[2차] 가상", starts_on: "2026-12-01", ends_on: "2027-02-28" });
  await call("classSetup", { kind: "subject", course_id: S.course, name: "가상기하", category: "수학" });
  await call("classSetup", { kind: "subject", course_id: S.course, name: "가상물리", category: "과학" });
  for (const n of ["가상가반", "가상나반"]) await call("classSetup", { kind: "class", course_id: S.course, name: n });
  const m = await call("classMeta"), id = (a: string, n: string) => (m[a] as J[]).find((x) => x.name === n)!.id;
  S.math = id("subjects", "가상기하"); S.sci = id("subjects", "가상물리"); S.A = id("classes", "가상가반"); S.B = id("classes", "가상나반");
  S.t1 = { id: id("terms", "[1차] 가상"), w: [], s: [] }; S.t2 = { id: id("terms", "[2차] 가상"), w: [], s: [] };
  await call("rulesSave", { course_id: S.course, term_id: S.t1.id, ...SHEET_RULES });
  for (const [k, n] of [...N, TWIN, TWIN].entries()) {
    const s = (await call("studentSave", { name: n, school_name: k === 6 ? "가상을중" : "가상갑중" })).id;
    S.kid[k < 5 ? n : `twin${k - 5}`] = s;
    await call("rosterAdd", { course_id: S.course, student_ids: [s] });
    await call("rosterSave", { course_id: S.course, student_id: s, field: "class_id", value: S.A });
  }
  const st1 = id("staff", "가상강사하나"), st2 = id("staff", "가상강사둘");
  for (const [t, days] of [[S.t1, ["2026-10-10", "2026-10-17", "2026-10-24"]], [S.t2, ["2026-12-12", "2026-12-19", "2026-12-26"]]] as [J, string[]][]) {
    for (const [i, d] of days.entries()) {
      const a = await call("sessionSave", { term_id: t.id, on_date: d, start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주차`, cells: [{ class_id: S.A, subject_id: S.math, staff_id: st1 }, { class_id: S.B, subject_id: S.math, staff_id: st2 }] });
      t.s.push((a.sessions as J[]).find((x) => x.on_date === d)!.id);
      await call("sessionSave", { term_id: t.id, on_date: d, start_t: "13:00", end_t: "15:00", week_label: `${i + 1}주차`, cells: [{ class_id: S.A, subject_id: S.sci, staff_id: st2 }, { class_id: S.B, subject_id: S.sci, staff_id: st2 }] });
    }
    const wk = (await call("classTerm", { term_id: t.id })).weeks as J[];
    t.w = [1, 2, 3].map((i) => wk.find((x) => x.category === "수학" && x.label === `${i}주차`)!.id);
    const rw = ((await call("reportSets", { term_id: t.id })).terms as J[]).find((x) => x.id === t.id)!.weeks as J[];
    t.rep = (await call("reportSetSave", { term_id: t.id, name: "가상 리포트", mocks_only: false, from: { term_id: t.id, on: rw[0].from }, to: { term_id: t.id, on: rw[2].to }, mock_ids: [], target: "all", class_ids: [], student_ids: [] })).made.no;
  }
});

/** 넣은 값이 한 주씩 · 한 항목씩 · 평가(표 · 학생 창) · 리포트 · 학생 화면에 같은지. v = 학생마다 [출결, 과제, 테스트](1주차) */
async function everywhere(page: Page, t: J, v: Record<string, [string, string, string]>, no: string): Promise<void> {
  await hash(page, now(t, 0)); await page.reload(); await expect(page.locator(".loading")).toHaveCount(0, LOAD);
  for (const [n, x] of Object.entries(v)) for (const [i, l] of ["출결", "과제", "테스트"].entries()) await expect.soft(cell(page, n, l), `${no} 한 주씩 ${n} ${l}`).toHaveValue(x[i], LOAD);
  await shot(page, `${no}_한주씩`);
  for (const [i, f, l] of [[0, "att", "출결"], [1, "hw", "과제"], [2, "test", "테스트"]] as [number, string, string][]) {
    await hash(page, item(t, f));
    for (const [n, x] of Object.entries(v)) await expect.soft(cell(page, n, `1주차 ${l}`), `${no} 한 항목씩 ${n} ${l}`).toHaveValue(x[i], LOAD);
  }
  const e = await evalOf(t, S.kid[N[0]]), c = e.comp[S.math], f1 = (x: number) => x.toFixed(1), n1 = (x: number) => String(Math.round(x * 10) / 10);
  await hash(page, `${t.id}/dash/${S.A}/${S.kid[N[0]]}`);
  const sub = page.getByRole("dialog").locator("tr", { hasText: "가상기하" }).first();
  for (const k of ["attendance", "homework"]) await expect.soft(sub, `${no} 평가 학생 창 ${k}`).toContainText(f1(c[k]), LOAD);
  if (c.test != null) await expect.soft(sub, `${no} 평가 학생 창 테스트`).toContainText(f1(c.test));
  await expect.soft(page.getByRole("dialog"), `${no} 평가에 같은 글`).toContainText("본 모의고사가 없어 모의고사 몫은 빼고 남은 비율로 셈합니다");
  await page.getByRole("dialog").getByText("모의고사 몫은 빼고").scrollIntoViewIfNeeded();
  await both(page, `${no}_평가`);
  await hash(page, `${t.id}/report/${S.A}/${t.rep}?o=${S.kid[N[0]]}`);
  const habit = page.locator(".rp-sheet").first().locator("table", { hasText: "출결 점수" }).locator("tbody tr", { hasText: "가상기하" }).locator("td");
  const rep = (await habit.count()) ? habit : page.locator(".rp-sheet").first().locator("table", { hasText: "출결 점수" }).locator("tbody td");
  await expect.soft(page.locator(".rp-sheet").first(), `${no} 리포트 출결(과목 평균)`).toContainText(f1(e.agg.att), LOAD);
  await expect.soft(rep.filter({ hasText: `${f1(e.agg.hw)}점` }).first(), `${no} 리포트 과제`).toBeVisible();
  if (e.agg.test != null) await expect.soft(rep.filter({ hasText: f1(e.agg.test) }).first(), `${no} 리포트 테스트`).toBeVisible();
  // 모의고사를 넣지 않은 리포트의 최종 점수 = 평가 총점(모의고사 몫을 빼고 셈 — 두 곳에 같은 글)
  await expect.soft(page.locator(".rp-kpi").first(), `${no} 리포트 최종 = 평가 총점`).toContainText(f1(e.final));
  await expect.soft(page.getByTestId("rp-mockoff").first(), `${no} 리포트에 모의고사 몫`).toHaveText("본 모의고사가 없어 모의고사 몫은 빼고 남은 비율로 셈합니다");
  await both(page, `${no}_리포트`);
  if (no === "1차_2고침") await prShot(page, "report-no-mock");
  await hash(page, S.kid[N[0]]);
  for (const x of ["[1차] 가상", "[2차] 가상"]) await expect.soft(page.getByRole("link", { name: `${x} · 가상 리포트 · 1주차 ~ 3주차`, exact: true }), `${no} 학생 화면: 이름이 같은 리포트는 학기로 갈림`).toBeVisible(LOAD);
  if (t === S.t2) await expect.soft(page.getByTestId("stu-course"), `${no} 학생 화면`).toContainText(n1(e.final), LOAD);
  await both(page, `${no}_학생화면`);
  if (no === "1차_2고침") await prShot(page, "student-report-buttons");
}

for (const [k, ko] of [["t1", "1차"], ["t2", "2차"]] as const) {
  test(`${ko}: 이어 치기 → 새로 고침 → 한 항목씩 · 평가 · 리포트 · 학생 화면 같음 → 고치기 → 지우기 · 틀린 값 · 보기를 오가도 새 값`, async ({ page }) => {
    const t = S[k];
    await enter(page, now(t, 0));
    // 저장이 끝나기 전에 이어 친다: 답을 늦춰 두고 여러 칸
    await page.route(API, async (r) => { if ((r.request().postData() ?? "").includes('"recordSave"')) await new Promise((z) => setTimeout(z, 700)); await r.continue(); });
    await cell(page, N[0], "테스트").fill("90"); await cell(page, N[0], "테스트").press("Enter");
    await expect.soft(cell(page, N[1], "테스트"), "Enter 는 아래 학생").toBeFocused();
    await page.keyboard.type("0"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); // 셋째 학생은 안 봄
    await page.keyboard.type("77.5"); await page.keyboard.press("Tab");
    await cell(page, N[0], "과제").selectOption("A"); await cell(page, N[1], "과제").selectOption("C"); await cell(page, N[2], "출결").selectOption("결석");
    await type(page, N[0], "발표", "3"); await type(page, N[0], "발표", "4"); // 같은 칸을 곧바로 고침
    await cell(page, N[1], "교재 미지참").check(); await type(page, N[1], "태도 지적", "2"); await type(page, N[1], "노트 미흡", "1");
    await cell(page, N[3], "테스트").evaluate((x) => (x as HTMLInputElement).blur());
    await saved(page);
    await page.unroute(API);
    await expect.soft(cell(page, N[2], "과제"), "결석이면 D").toHaveValue("D");
    await expect.soft(cell(page, N[2], "과제")).toBeDisabled();
    const r = await row(t, 0, S.kid[N[0]]), r1 = await row(t, 0, S.kid[N[1]]);
    expect.soft([r!.test, r!.hw, r!.act], "첫 학생").toEqual([90, "A", 4]);
    expect.soft([r1!.test, r1!.hw, r1!.book, r1!.beh, r1!.nt], "둘째 학생").toEqual([0, "C", true, 2, 1]);
    expect.soft((await row(t, 0, S.kid[N[2]]))!.test, "안 본 테스트").toBe(null);
    await everywhere(page, t, { [N[0]]: ["출석", "A", "90"], [N[1]]: ["출석", "C", "0"], [N[2]]: ["결석", "D", ""], [N[3]]: ["출석", "B", "77.5"] }, `${ko}_1넣음`);
    expect.soft((await evalOf(t, S.kid[N[1]])).comp[S.math].test, "0점은 평균에 듦").toBe(0);
    expect.soft((await evalOf(t, S.kid[N[2]])).comp[S.math].test ?? null, "안 본 테스트").toBe(k === "t1" ? 0 : null);
    // 고치기: 보기를 오가며(새로 고치지 않고)
    await hash(page, now(t, 0));
    await expect(cell(page, N[0], "테스트")).toHaveValue("90", LOAD);
    await hash(page, item(t, "test"));
    await type(page, N[0], "1주차 테스트", "55"); await saved(page);
    await hash(page, now(t, 0));
    await expect.soft(cell(page, N[0], "테스트"), "한 항목씩에서 고치고 한 주씩으로").toHaveValue("55", { timeout: 6000 });
    await type(page, N[0], "테스트", "66");
    await expect.soft(page.getByTestId("weekly-conflict"), "내가 고친 칸인데 다른 분이 고쳤다고 묻지 않음").toHaveCount(0);
    if (await page.getByTestId("weekly-conflict").count()) await page.getByRole("button", { name: /^내 값/ }).click();
    await saved(page);
    await expect.poll(async () => (await row(t, 0, S.kid[N[0]]))!.test, LOAD).toBe(66);
    await hash(page, item(t, "test"));
    await expect.soft(cell(page, N[0], "1주차 테스트"), "한 주씩에서 고치고 한 항목씩으로").toHaveValue("66", { timeout: 6000 });
    await hash(page, now(t, 0)); await page.reload();
    await cell(page, N[0], "과제").selectOption("B", LOAD); await cell(page, N[0], "출결").selectOption("지각"); await cell(page, N[2], "출결").selectOption("출석");
    await saved(page);
    await everywhere(page, t, { [N[0]]: ["지각", "B", "66"], [N[2]]: ["출석", "B", ""] }, `${ko}_2고침`);
    // 틀린 값: 저장하지 않고 앞 값으로
    await hash(page, now(t, 0));
    for (const [l, v, back] of [["테스트", "101", "66"], ["테스트", "-1", "66"], ["발표", k === "t1" ? "6" : "1.5", "4"], ["태도 지적", "1.5", ""], ["노트 미흡", "-2", ""]]) {
      await type(page, N[0], l, v);
      await expect.soft(cell(page, N[0], l), `${l} ${v}`).toHaveValue(back);
      await expect.soft(page.locator("#toasts"), `${l} ${v} 알림`).toContainText("저장하지 않았습니다", LOAD);
    }
    const x = cell(page, N[0], "테스트"); await x.click(); await page.keyboard.press("Control+A"); await page.keyboard.type("가나e"); await page.keyboard.press("Tab");
    await page.waitForTimeout(1500);
    const after = [await x.inputValue(), (await row(t, 0, S.kid[N[0]]))!.test];
    expect.soft(after, "숫자 칸에 글자를 쳐도 있던 점수가 말없이 지워지지 않음").toEqual(["66", 66]);
    await shot(page, `${ko}_3글자`);
    // 지우기
    await type(page, N[0], "테스트", ""); await type(page, N[0], "발표", ""); await type(page, N[1], "태도 지적", ""); await cell(page, N[1], "교재 미지참").uncheck();
    await saved(page);
    await page.reload();
    await expect.soft(cell(page, N[0], "테스트")).toHaveValue("", LOAD);
    await expect.soft(cell(page, N[1], "교재 미지참")).not.toBeChecked();
    expect.soft((await row(t, 0, S.kid[N[0]]))!.test).toBe(null);
    expect.soft((await evalOf(t, S.kid[N[0]])).comp[S.math].test ?? null, "지운 점수는 안 본 것").toBe(k === "t1" ? 0 : null);
  });

  test(`${ko}: 빈칸 낀 붙여넣기 · 줄 차례를 뒤집은 표 · 같은 이름 둘 · 바뀐 내역에서 되돌리기 · 안 쓴 곳`, async ({ page }) => {
    const t = S[k];
    await enter(page, now(t, 1));
    const paste = async (what: string, text: string) => {
      await page.getByRole("button", { name: "엑셀에서 붙여넣기", exact: true }).click();
      const d = page.getByRole("dialog", { name: "엑셀에서 붙여넣기" });
      await d.getByLabel("붙여넣을 항목").selectOption(what); await d.getByLabel("붙여넣을 내용").fill(text);
      return d;
    };
    const names = () => page.locator("main table tbody tr td:first-child").allInnerTexts();
    const order = (await names()).map((x) => x.split("\n")[0].trim());
    expect.soft(order.length, "일곱 명").toBe(7);
    let d = await paste("test", "81\n\n83\n0\n\n86\n87\n");
    await shot(page, `${ko}_4붙여넣기_미리보기`);
    await d.getByRole("button", { name: "넣기", exact: true }).click();
    await expect.soft(d).toContainText("5명에게 넣었습니다(표 순서대로). 빈 줄 2명은 있던 값을 그대로 두었습니다.", LOAD);
    await d.getByRole("button", { name: "닫기", exact: true }).last().click();
    const val = async () => Promise.all((await page.locator('main input[data-f="test"]').all()).map((x) => x.inputValue()));
    await expect.poll(val, LOAD).toEqual(["81", "", "83", "0", "", "86", "87"]);
    // 이름 차례를 뒤집고 붙여넣기: 보이는 차례대로
    await page.locator("main table thead th").first().click();
    await expect.poll(async () => (await names())[0].split("\n")[0].trim(), LOAD).toBe(order[6]);
    d = await paste("hw", "A\nB\nC\nD\nA\nB\nC");
    await d.getByRole("button", { name: "넣기", exact: true }).click();
    await expect.soft(d).toContainText("7명에게 넣었습니다", LOAD);
    await d.getByRole("button", { name: "닫기", exact: true }).last().click();
    const hw = async () => Promise.all((await page.locator('main select[data-f="hw"]').all()).map((x) => x.inputValue()));
    await expect.poll(hw, LOAD).toEqual(["A", "B", "C", "D", "A", "B", "C"]);
    await page.locator("main table thead th").first().click();
    await expect.poll(hw, LOAD).toEqual(["C", "B", "A", "D", "C", "A", "B"]); // 뒤집어도 이름이 같은 둘은 학교 차례
    // 같은 이름: 번호 없이 치면 아무것도 안 넣음 · 표의 이름 그대로면 제 학생에게
    d = await paste("test", `${TWIN}\t50`);
    await d.getByRole("button", { name: "넣기", exact: true }).click();
    await expect.soft(d).toContainText("동명이인인 이름", LOAD);
    await shot(page, `${ko}_5같은이름`);
    await d.getByLabel("붙여넣을 내용").fill(`${TWIN}\t가상을중\t51`); // 표에서 이름 · 학교 · 점수를 함께 복사한 꼴
    await d.getByRole("button", { name: "넣기", exact: true }).click();
    const box = page.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" });
    await expect.soft(box, "물음에 어느 학생인지").toContainText(`${TWIN} (가상을중)`, LOAD);
    await box.getByRole("button", { name: "계속", exact: true }).click();
    await expect.soft(d).toContainText("1명에게 넣었습니다(이름으로 맞춤)", LOAD);
    await d.getByRole("button", { name: "닫기", exact: true }).last().click();
    await expect.poll(val, LOAD).toEqual(["81", "", "83", "0", "", "86", "51"]);
    // 바뀐 내역: 누구의 어느 값인지 · 되돌리기 · 되돌린 것을 다시 되돌리기
    let L = await log(page);
    const first = L.locator("tbody tr").first();
    await expect.soft(first, "같은 이름을 가름").toContainText(`${TWIN} (가상을중)`);
    await expect.soft(first).toContainText("87 → 51");
    await shot(page, `${ko}_6바뀐내역`);
    const undo = async () => {
      await L.locator("tbody tr").first().getByRole("button", { name: "되돌리기" }).click();
      await page.getByRole("dialog", { name: "되돌리기", exact: true }).getByRole("button", { name: "되돌리기", exact: true }).click();
      await expect(page.locator("#toasts")).toContainText("되돌렸습니다", LOAD);
      await expect(L.locator(".loading")).toHaveCount(0, LOAD);
    };
    await undo();
    await expect.soft(first, "되돌린 것도 기록").toContainText("51 → 87", LOAD);
    await expect.poll(async () => (await val())[6], LOAD).toBe("87");
    await undo();
    await expect.poll(async () => (await val())[6], LOAD).toBe("51");
    await expect.soft(L.locator("tbody tr").nth(2).getByRole("button", { name: "되돌리기" }), "앞 기록은 되돌릴 수 없음").toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(L).toHaveCount(0);
    // 되돌린 바로 뒤 그 칸을 고침: 내 화면의 옛 값 때문에 부딪히지 않음
    await type(page, `${TWIN} (가상을중)`, "테스트", "52"); await saved(page);
    await expect.poll(async () => (await val())[6], LOAD).toBe("52");
    // 한 항목씩에서 연 바뀐 내역으로 되돌리고 한 주씩으로
    await hash(page, item(t, "test"));
    L = await log(page);
    await expect.soft(L.locator("tbody tr").first()).toContainText("51 → 52");
    await expect.soft(L.locator("tbody tr").first(), "어느 날 수업 것인지").toContainText(k === "t1" ? "2026-10-17" : "2026-12-19");
    await undo();
    await page.keyboard.press("Escape");
    await expect.soft(cell(page, `${TWIN} (가상을중)`, "2주차 테스트")).toHaveValue("51", LOAD);
    await hash(page, now(t, 1));
    await expect.soft(cell(page, `${TWIN} (가상을중)`, "테스트"), "한 항목씩에서 되돌린 값이 한 주씩에도").toHaveValue("51", { timeout: 6000 });
    // 안 쓴 곳: 수가 맞고 누르면 그 자리로
    await hash(page, `${t.id}/week/fill/${S.A}/${S.math}/all`);
    const f = page.getByRole("table", { name: "주간 기록 안 쓴 곳" });
    await expect.soft(f.getByRole("link", { name: "2주차 가상가반 가상기하 7/7명 입력" })).toBeVisible(LOAD);
    await expect.soft(f.getByRole("link", { name: "3주차 가상가반 가상기하 0/7명 입력" })).toBeVisible();
    await shot(page, `${ko}_7안쓴곳`);
    await f.getByRole("link", { name: "3주차 가상가반 가상기하 0/7명 입력" }).click();
    await expect.soft(page).toHaveURL(new RegExp(`/week/now/${S.A}/${S.math}/${t.w[2]}$`));
    await expect.soft(cell(page, N[0], "테스트")).toHaveValue("", LOAD);
  });
}

test("1차: 날짜 붙은 복습 점수를 테스트 칸에서 고쳐도 바뀐 내역에 남고 되돌릴 수 있음", async ({ page }) => {
  await call("reviewSave", { term_id: S.t1.id, subject_id: S.math, student_id: S.kid[N[1]], no: 1, score: 70, session_id: S.t1.s[2] });
  await enter(page, now(S.t1, 2));
  await expect(cell(page, N[1], "테스트")).toHaveValue("70", LOAD);
  await type(page, N[1], "테스트", "90"); await saved(page);
  expect.soft((await evalOf(S.t1, S.kid[N[1]])).comp[S.math].test, "0(1주차) · 90(3주차) — 2주차는 안 봄").toBe(45);
  const L = await log(page);
  await both(page, "1차_8복습_바뀐내역");
  await expect.soft(L.locator("tbody tr").first(), "복습 점수를 고친 것도 내역에").toContainText("70 → 90", { timeout: 5000 });
  const u = L.locator("tbody tr").first().getByRole("button", { name: "되돌리기" });
  if (await u.count()) {
    await u.click(); await page.getByRole("dialog", { name: "되돌리기", exact: true }).getByRole("button", { name: "되돌리기", exact: true }).click();
    await expect(page.locator("#toasts")).toContainText("되돌렸습니다", LOAD);
    await expect.soft(cell(page, N[1], "테스트")).toHaveValue("70", LOAD);
    expect.soft((await evalOf(S.t1, S.kid[N[1]])).comp[S.math].test, "되돌린 값으로 셈(두 번 들지 않음)").toBe(35);
  }
});

test("저장이 끝나기 전에 주 · 과목 · 반 · 학기를 바꿈: 친 값은 친 자리에만", async ({ page }) => {
  await enter(page, now(S.t2, 2));
  await page.route(API, async (r) => { if ((r.request().postData() ?? "").includes('"recordSave"')) await new Promise((z) => setTimeout(z, 1200)); await r.continue(); });
  const pick = async (l: string, v: string | number) => { await page.locator(".cond").getByLabel(l, { exact: true }).selectOption(String(v)); };
  await cell(page, N[0], "테스트").fill("71"); await pick("과목", S.sci);
  await expect.soft(cell(page, N[0], "테스트"), "과목").toHaveValue("", LOAD);
  await cell(page, N[0], "테스트").fill("72"); await pick("주", S.t2.w[1]);
  await expect.soft(cell(page, N[0], "테스트"), "주").toHaveValue("", LOAD);
  await cell(page, N[0], "테스트").fill("73"); await pick("과목", S.math);
  await expect.soft(cell(page, N[0], "테스트")).toHaveValue("81", LOAD);
  await cell(page, N[0], "노트 미흡").fill("2"); await page.locator("aside, .side").getByLabel("학기", { exact: true }).first().selectOption(String(S.t1.id));
  await expect.soft(page).toHaveURL(new RegExp(`/class/${S.t1.id}/`), LOAD);
  await expect.soft(page.locator(".loading")).toHaveCount(0, LOAD);
  await page.unroute(API);
  const v = async (t: J, i: number, sub: number, f: string) => (await row(t, i, S.kid[N[0]], S.A, sub))![f];
  await expect.poll(async () => [await v(S.t2, 2, S.math, "test"), await v(S.t2, 2, S.sci, "test"), await v(S.t2, 1, S.sci, "test"), await v(S.t2, 1, S.math, "test"), await v(S.t2, 1, S.math, "nt")], LOAD).toEqual([71, 72, 73, 81, 2]);
  expect.soft([await v(S.t1, 1, S.math, "nt"), await v(S.t1, 2, S.math, "test")], "1차로 새지 않음").toEqual([null, null]);
  await shot(page, "8_학기바꾼뒤");
});

test("맡은 반만 있는 선생님: 맡은 칸은 넣고 되돌림 · 맡지 않은 칸은 까닭을 보이고 못 넣음 · 내 수업만", async ({ page }) => {
  await enter(page, `${S.t2.id}/week`, TEACHER);
  await expect.soft(page).toHaveURL(new RegExp(`/week/now/${S.A}/${S.math}/`), LOAD);
  await hash(page, now(S.t2, 2));
  await type(page, N[1], "테스트", "61"); await saved(page);
  const L = await log(page);
  await expect.soft(L.locator("tbody tr").first()).toContainText("가상강사하나");
  await L.locator("tbody tr").first().getByRole("button", { name: "되돌리기" }).click();
  await page.getByRole("dialog", { name: "되돌리기", exact: true }).getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect.poll(async () => (await row(S.t2, 2, S.kid[N[1]]))!.test, LOAD).toBe(null);
  await page.keyboard.press("Escape");
  await hash(page, now(S.t2, 2, S.A, S.sci));
  await expect.soft(page.locator("main .callout.warn"), "맡지 않은 수업의 까닭").toContainText("선생님", LOAD);
  await expect.soft(cell(page, N[0], "테스트")).toBeDisabled();
  await expect.soft(page.getByRole("button", { name: "엑셀에서 붙여넣기" })).toHaveCount(0);
  await shot(page, "9_맡지않은_한주씩");
  const M = await log(page);
  await expect.soft(M.getByRole("button", { name: "되돌리기" }), "남의 칸은 되돌리기 없음").toHaveCount(0);
  await page.keyboard.press("Escape");
  await hash(page, item(S.t2, "test", S.A, S.sci));
  await both(page, "9_맡지않은_한항목씩");
  await prShot(page, "item-locked");
  await page.setViewportSize({ width: 1280, height: 800 });
  await prShot(page, "item-locked-1280");
  await page.setViewportSize({ width: 1707, height: 897 });
  const c = cell(page, N[1], "3주차 테스트"), open = await c.isEnabled();
  expect.soft(open, "한 항목씩에서도 맡지 않은 칸은 꺼짐").toBe(false);
  if (open) { await type(page, N[1], "3주차 테스트", "33"); await page.waitForTimeout(2500); await shot(page, "9_맡지않은_한항목씩_친뒤"); expect.soft(await c.inputValue(), "막힌 값은 남지 않음").toBe(""); }
  expect.soft((await row(S.t2, 2, S.kid[N[1]], S.A, S.sci))!.test).toBe(null);
  await hash(page, `${S.t2.id}/week/fill/${S.A}/${S.math}/mine`);
  await expect.soft(page.getByRole("table", { name: "주간 기록 안 쓴 곳" }).locator("thead th")).toHaveCount(2, LOAD);
});

test("지난 날짜로 반을 옮긴 학생: 다른 화면에서 옮기고 돌아오면 앞 반 · 새 반 표가 바로 맞음 · 점수가 따라감", async ({ page }) => {
  const kid = S.kid[N[3]], name = N[3];
  await enter(page, now(S.t2, 1));
  await expect(cell(page, name, "테스트")).toHaveValue("0", LOAD);
  await cell(page, name, "과제").selectOption("A"); await saved(page);
  await hash(page, `${S.t2.id}/roster`);
  await call("classMove", { course_id: S.course, student_id: kid, to_class: S.B, on_date: "2026-12-15", kind: "승급", note: "", from_ver: await ver(kid), what: "both" });
  await hash(page, now(S.t2, 1));
  await expect.soft(cell(page, name, "테스트"), "앞 반 표에서 빠짐(새로 고치지 않아도)").toHaveCount(0, { timeout: 6000 });
  await hash(page, now(S.t2, 1, S.B));
  await expect.soft(cell(page, name, "테스트"), "새 반 표에 점수가 따라옴").toHaveValue("0", LOAD);
  await expect.soft(cell(page, name, "과제")).toHaveValue("A");
  await type(page, name, "테스트", "44"); await saved(page);
  await shot(page, "10_옮긴뒤_새반");
  await hash(page, now(S.t2, 0));
  await expect.soft(cell(page, name, "테스트"), "옮기기 전 주는 앞 반에").toHaveValue("77.5", LOAD);
  await expect.soft(cell(page, name, "테스트")).toBeEnabled();
  await hash(page, now(S.t2, 0, S.B));
  await expect.soft(cell(page, name, "테스트")).toHaveCount(0);
  await hash(page, item(S.t2, "test", S.B));
  await expect.soft(cell(page, name, "2주차 테스트")).toHaveValue("44", LOAD);
  await expect.soft(page.locator("main tbody tr", { hasText: name })).toContainText("이 반 아님");
  await shot(page, "10_옮긴뒤_한항목씩");
  const e = (await evalOf(S.t2, kid, S.B)).comp[S.math];
  expect.soft(e.test, "두 반의 점수를 함께 평균").toBe(60.75);
  // 옮긴 앞 기록을 바뀐 내역에서: 새 칸으로 되돌림
  await hash(page, now(S.t2, 1, S.B));
  const L = await log(page);
  await expect.soft(L.locator("tbody tr").first()).toContainText("0 → 44");
  await shot(page, "10_옮긴뒤_바뀐내역");
});

test("그만둔 날이 있는 학생: 그 전 주는 그대로 고칠 수 있고 그 뒤 주 · 안 쓴 곳 수에서 빠짐 · 평가에 그대로 · 붙여넣기 줄 수", async ({ page }) => {
  const kid = S.kid[N[4]], name = N[4];
  await enter(page, now(S.t2, 1));
  await type(page, name, "테스트", "88"); await saved(page);
  await hash(page, now(S.t2, 2));
  await type(page, name, "테스트", "99"); await saved(page);
  const was = await evalOf(S.t2, kid);
  expect.soft(was.comp[S.math].test).toBe(93.5);
  await hash(page, `${S.t2.id}/roster`);
  await call("rosterSave", { course_id: S.course, student_id: kid, field: "status", value: "left", status_on: "2026-12-22" });
  await hash(page, now(S.t2, 2));
  await expect.soft(cell(page, name, "테스트"), "그만둔 뒤 주에서 빠짐(새로 고치지 않아도)").toHaveCount(0, { timeout: 6000 });
  await shot(page, "11_그만둔뒤_주");
  await hash(page, now(S.t2, 1));
  await expect.soft(cell(page, name, "테스트"), "그 전 주에는 그대로").toHaveValue("88", LOAD);
  await type(page, name, "테스트", "80"); await saved(page);
  await expect.poll(async () => (await row(S.t2, 1, kid))?.test, LOAD).toBe(80);
  await hash(page, item(S.t2, "test"));
  await shot(page, "11_그만둔_한항목씩");
  await expect.soft(cell(page, name, "2주차 테스트"), "한 항목씩에도 그 전 주").toHaveValue("80", { timeout: 6000 });
  await hash(page, `${S.t2.id}/week/fill/${S.A}/${S.math}/all`);
  const f = page.getByRole("table", { name: "주간 기록 안 쓴 곳" });
  await expect.soft(f.getByRole("link", { name: /^2주차 가상가반 가상기하 \d\/6명 입력$/ })).toBeVisible(LOAD);
  await expect.soft(f.getByRole("link", { name: /^3주차 가상가반 가상기하 \d\/5명 입력$/ })).toBeVisible();
  await shot(page, "11_그만둔_안쓴곳");
});

test("수학 반 · 과학 반을 따로 둔 과정: 과학 장은 과학 반 학생으로 · 평가 과학은 과학 반에 넣은 값 · 끈 과정은 지금 반 그대로", async ({ page }) => {
  const kid = S.kid[N[2]], name = N[2];
  await enter(page, now(S.t2, 2, S.A, S.sci));
  await expect(cell(page, name, "테스트")).toHaveValue("", LOAD);
  await hash(page, `${S.t2.id}/roster`);
  await call("classMove", { course_id: S.course, student_id: kid, to_class: S.B, on_date: "2026-12-01", kind: "승급", note: "", from_ver: await ver(kid), what: "sci" });
  await hash(page, now(S.t2, 2, S.A, S.sci));
  await expect.soft(cell(page, name, "테스트"), "과학 장: 앞 반에서 빠짐").toHaveCount(0, { timeout: 6000 });
  await hash(page, now(S.t2, 2, S.B, S.sci));
  await type(page, name, "테스트", "95"); await cell(page, name, "과제").selectOption("A"); await saved(page);
  await shot(page, "12_과학반_새반");
  await hash(page, now(S.t2, 2, S.A, S.math));
  await type(page, name, "테스트", "65"); await saved(page);
  await hash(page, now(S.t2, 2, S.B, S.math));
  await expect.soft(cell(page, name, "테스트"), "수학 장은 수학 반에만").toHaveCount(0);
  const e = (await evalOf(S.t2, kid)).comp;
  expect.soft([e[S.math].test, e[S.sci].test], "평가: 수학은 가반(2주차 83 · 3주차 65) · 과학은 나반에 넣은 값").toEqual([74, 95]);
  await hash(page, item(S.t2, "test", S.B, S.sci));
  await expect.soft(cell(page, name, "3주차 테스트")).toHaveValue("95", LOAD);
  await hash(page, `${S.t2.id}/dash/${S.A}/${kid}`);
  await expect.soft(page.getByRole("dialog").locator("tr", { hasText: "가상물리" }).first()).toContainText("95.0", LOAD);
  await shot(page, "12_과학반_평가");
  // 끈 과정
  await call("classSetup", { kind: "course", name: "가상 한반과정" });
  const c = ((await call("classMeta")).courses as J[]).find((x) => x.name === "가상 한반과정")!.id;
  await call("classSetup", { kind: "term", course_id: c, name: "[2차] 한반", starts_on: "2026-12-01", ends_on: "2027-02-28" });
  for (const [n, g] of [["한반기하", "수학"], ["한반물리", "과학"]]) await call("classSetup", { kind: "subject", course_id: c, name: n, category: g });
  for (const n of ["한반하나", "한반둘"]) await call("classSetup", { kind: "class", course_id: c, name: n });
  const m = await call("classMeta"), id = (a: string, n: string) => (m[a] as J[]).find((x) => x.name === n)!.id;
  const t: J = { id: id("terms", "[2차] 한반"), w: [] }, k = id("classes", "한반하나"), phy = id("subjects", "한반물리"), geo = id("subjects", "한반기하");
  await call("rosterAdd", { course_id: c, student_ids: [kid] });
  await call("rosterSave", { course_id: c, student_id: kid, field: "class_id", value: k });
  for (const [h, s] of [["10", geo], ["13", phy]] as [string, number][]) await call("sessionSave", { term_id: t.id, on_date: "2026-12-12", start_t: `${h}:00`, end_t: `${h}:50`, week_label: "1주차", cells: [{ class_id: k, subject_id: s }] });
  t.w = [((await call("classTerm", { term_id: t.id })).weeks as J[]).find((x) => x.category === "수학")!.id];
  await page.reload();
  for (const [s, v] of [[geo, "71"], [phy, "82"]] as [number, string][]) { await hash(page, now(t, 0, k, s)); await type(page, name, "테스트", v); await saved(page); }
  const o = (await evalOf(t, kid, k)).comp;
  expect.soft([o[geo].test, o[phy].test], "끈 과정: 둘 다 지금 반").toEqual([71, 82]);
  await shot(page, "12_끈과정");
});
