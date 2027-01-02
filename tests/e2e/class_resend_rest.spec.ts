// 실전특강 저장의 답만 잃고 다시 누름(나머지 여덟 곳): 과정 · 학기 · 과목 · 반 더하기 · 반 순서 · 새 학기 반 임시 저장 · 평가·경보 기준 · 그만둠 · 반 옮기기 · 리포트 범위 · 붙여넣기.
//   서버에는 들어갔는데 답만 잃은 뒤 그대로 · 고쳐 다시 누름 → 둘이 되지 않고, 내가 한 것을 '다른 분이 바꿨다'고 하지 않음. 정말 다른 분이 바꿨으면 전처럼 알림. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { lostReply, sent, shotNames } from "./save_walk_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, one = shooter("class_resend_rest"), KIDS = ["가상나하나", "가상나둘", "가상나셋", "가상나넷", "가상나다섯"];
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const shot = async (p: Page, name: string) => { for (const [width, height] of [[1280, 800], [1707, 897]]) { await p.setViewportSize({ width, height }); await one(p, `${name}_${width}`); } };
const open = async (p: Page, path: string) => { await p.setViewportSize({ width: 1707, height: 897 }); await openAs(p, "owner@test.kr", `/#/weiz/class/${S.term}/${path}`, 45_000); };
const other = (p: Page) => p.getByText(/다른 분이 (먼저|이 )/);
const band = (p: Page) => p.locator(".net-band:visible");
/** 누름 → 서버에는 들어가고 답만 잃음. 단추가 다시 눌릴 때까지, 그리고 '저장됐는지 알 수 없습니다' 줄이 뜰 때까지 */
async function lose(p: Page, action: string, btn: Locator): Promise<void> {
  const x = await lostReply(p, action); await btn.click(LOAD);
  await expect.poll(() => x.n, LOAD).toBe(1); await expect(btn).toBeEnabled(LOAD); await expect(band(p)).toContainText("저장됐는지 알 수 없습니다", LOAD);
}
/** 다시 누름 → 저장되고, 다른 분 이야기도 앞 저장의 붉은 줄도 없음 */
async function again(p: Page, action: string, btn: Locator): Promise<void> {
  await sent(p, action, () => btn.click(LOAD)); await expect(band(p), "앞 저장의 붉은 줄이 내려감").toHaveCount(0, LOAD); await expect(other(p)).toHaveCount(0);
}

test.beforeAll(async ({ playwright }) => {
  await resetDb(); shotNames();
  sql("update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')");
  const rq = await playwright.request.newContext();
  S.owner = await token(rq, "owner@test.kr", "원장");
  await call(rq, "classSetup", { kind: "course", name: "가상 나머지" });
  S.course = (await call(rq, "classMeta")).courses[0].id;
  for (const [name, a, b] of [["이번학기", -40, 10], ["다음학기", 11, 60]] as [string, number, number][]) await call(rq, "classSetup", { kind: "term", course_id: S.course, name, starts_on: day(a), ends_on: day(b) });
  for (const name of ["가상갑반", "가상을반"]) await call(rq, "classSetup", { kind: "class", course_id: S.course, name });
  await call(rq, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  const m = await call(rq, "classMeta"), at = (l: string, n: string) => (m[l] as J[]).find((x) => x.name === n)!.id;
  Object.assign(S, { term: at("terms", "이번학기"), next: at("terms", "다음학기"), a: at("classes", "가상갑반"), b: at("classes", "가상을반"), sub: m.subjects[0].id, ids: [], wk: [] });
  for (const name of KIDS) {
    const s = await call(rq, "studentSave", { name }); S.ids.push(s.id);
    await call(rq, "rosterAdd", { course_id: S.course, student_ids: [s.id] }); await call(rq, "rosterSave", { course_id: S.course, student_id: s.id, field: "class_id", value: S.a });
  }
  for (const [i, d] of [-21, -14, -7].entries()) {
    const t = await call(rq, "sessionSave", { term_id: S.term, on_date: day(d), start_t: "18:00", end_t: "20:00", week_label: `${i + 1}주차`, cells: [{ class_id: S.a, subject_id: S.sub, staff_id: null, note: "" }] });
    S.wk.push((t.weeks as J[]).find((x) => x.label === `${i + 1}주차` && x.category === "수학")!.id);
  }
  await call(rq, "recordSave", { session_id: (await call(rq, "classTerm", { term_id: S.term })).sessions[0].id, class_id: S.a, student_id: S.ids[0], field: "hw", value: "A" });
  await rq.dispose();
});

for (const [ko, kind, list] of [["과정", "course", "courses"], ["학기", "term", "terms"], ["과목", "subject", "subjects"], ["반", "class", "classes"]]) test(`${ko} 더하기: 답만 잃고 그대로 다시 → 하나 · 이름을 고쳐 다시 → 앞 것이 고친 이름으로`, async ({ page, request }) => {
  const names = async () => ((await call(request, "classMeta"))[list!] as J[]).map((x) => x.name as string).filter((n) => n.startsWith("가상더함")).sort();
  const d = page.getByRole("dialog", { name: `${ko} 추가`, exact: true }), save = d.getByRole("button", { name: "저장", exact: true }), put = (n: string) => d.getByLabel("이름", { exact: true }).fill(n);
  const add = async (n: string) => { await page.getByRole("button", { name: `+ ${ko} 추가`, exact: true }).click(LOAD); await put(n); };
  await open(page, "setup");
  await add("가상더함 하나"); await lose(page, "classSetup", save); expect(await names(), "서버에는 이미 들어감").toEqual(["가상더함 하나"]);
  await again(page, "classSetup", save); await expect(d).toHaveCount(0, LOAD); expect(await names()).toEqual(["가상더함 하나"]);
  if (kind === "course") { await page.goto(`/#/weiz/class/${S.term}/setup`); await expect(page.locator(".loading")).toHaveCount(0, LOAD); } // 새 과정을 만들면 그 과정의 설정으로 간다(이미 로그인해 있음)
  await expect(page.getByRole("table", { name: `${ko} 목록` }), "목록에 보임").toContainText("가상더함 하나", LOAD);
  await add("가상더함 둘"); await lose(page, "classSetup", save); await put("가상더함 둘 고침"); await again(page, "classSetup", save); await expect(d).toHaveCount(0, LOAD);
  expect(await names(), "둘이 되지 않음").toEqual(["가상더함 둘 고침", "가상더함 하나"]);
});

test("과목 삭제의 답만 잃고 다시 누르면 줄이 사라짐 · 반 순서: 그사이 다른 분이 반을 더했으면 목록을 새로 받고 다시 누르면 됨", async ({ page, request }) => {
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상지울과목", category: "과학" });
  await open(page, "setup");
  const subs = page.getByRole("table", { name: "과목 목록" }), ks = page.getByRole("table", { name: "반 목록" });
  await subs.locator("tr", { hasText: "가상지울과목" }).getByRole("button", { name: /고치기$/ }).click(LOAD);
  const d = page.getByRole("dialog", { name: "과목 고치기", exact: true }), yes = page.getByRole("dialog", { name: "과목 삭제" }).getByRole("button", { name: "삭제", exact: true }), x = await lostReply(page, "classSetup");
  await d.getByRole("button", { name: "삭제", exact: true }).click(); await yes.click(); await expect.poll(() => x.n, LOAD).toBe(1);
  await expect(subs).toContainText("가상지울과목"); await d.getByRole("button", { name: "삭제", exact: true }).click(LOAD); await sent(page, "classSetup", () => yes.click());
  await expect(subs, "지운 줄이 남지 않음").not.toContainText("가상지울과목", LOAD); await d.getByRole("button", { name: "취소" }).click();
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상병반", sort: 99 });
  await ks.getByRole("button", { name: "가상을반 위로" }).click();
  await expect(page.locator("#toasts")).toContainText("그사이 반이 늘거나 줄어 순서를 바꾸지 않았습니다", LOAD); await expect(ks).toContainText("가상병반", LOAD); await shot(page, "반순서_반이늘어남");
  await sent(page, "classOrder", () => ks.getByRole("button", { name: "가상을반 위로" }).click());
  await expect(ks.locator("tbody tr").first()).toContainText("가상을반", LOAD);
});

test("새 학기 반 임시 저장: 답만 잃고 그대로 · 더 고쳐 다시 → 저장 · 다른 분이 저장했으면 알리되 나와 같은 값인 학생은 들지 않음", async ({ page, request }) => {
  const plan = async () => ((await call(request, "classBoard", { term_id: S.term, view: "next", next_term_id: S.next })).rows as J[]).filter((r) => r.next_class).map((r) => `${r.student.name} ${r.next_class === S.a ? "갑" : "을"}`).sort();
  await open(page, `roster/next/${S.next}`);
  const pick = (i: number, v: number | "") => page.getByLabel(`${KIDS[i]} 새 학기 반`, { exact: true }).selectOption(String(v), LOAD), save = page.getByRole("button", { name: /^임시 저장/ });
  await pick(0, S.a); await pick(1, S.a); await lose(page, "nextPlace", save); expect((await plan()).length).toBe(2);
  await again(page, "nextPlace", save); await expect(page.getByTestId("next-late")).toHaveCount(0); await expect(save).toBeDisabled(LOAD);
  // 더 고침: 셋째를 넣어 답을 잃고, 셋째는 되돌리고 첫째를 옮김
  await pick(2, S.a); await lose(page, "nextPlace", save); await pick(2, ""); await pick(0, S.b); await again(page, "nextPlace", save); await expect(save).toBeDisabled(LOAD);
  expect(await plan(), "되돌린 학생은 빠짐").toEqual([`${KIDS[1]} 갑`, `${KIDS[0]} 을`].sort());
  // 정말 다른 분: 첫째를 갑으로, 넷째를 을로 저장. 나는 첫째를 비우고 넷째를 을로
  const b = await call(request, "classBoard", { term_id: S.term, view: "next", next_term_id: S.next }); await call(request, "nextPlace", { term_id: S.term, next_term_id: S.next, from: b.from, rows: [{ student_id: S.ids[0], class_id: S.a }, { student_id: S.ids[3], class_id: S.b }] });
  await pick(0, ""); await pick(3, S.b); await sent(page, "nextPlace", () => save.click());
  const late = page.getByTestId("next-late"); await expect(late).toContainText(`두 분이 같이 고친 학생: ${KIDS[0]}(다른 분: 가상갑반).`, LOAD); await expect(late).not.toContainText(KIDS[3]!); await shot(page, "새학기_다른분이_저장함");
});

test("평가·경보 기준: 답만 잃고 그대로 · 더 고쳐 다시 → 묻지 않고 저장 · 다른 분이 바꿨으면 전처럼 물음", async ({ page, request }) => {
  const now = async () => Number((await call(request, "rulesGet", { course_id: S.course })).rules.note_penalty);
  await open(page, "rules");
  const box = page.locator(".card", { has: page.getByText("노트 미흡 감점", { exact: true }) }).locator("input[type=number]"), save = page.getByRole("button", { name: "저장", exact: true });
  const yes = page.getByRole("dialog", { name: "평가·경보 기준 바꾸기" }).getByRole("button", { name: "바꾸기", exact: true }), x = await lostReply(page, "rulesSave");
  const press = async () => { await save.click(LOAD); await yes.click(LOAD); }; // 기록이 있는 학생이 있어 늘 먼저 묻는다
  await box.fill("4"); await press(); await expect.poll(() => x.n, LOAD).toBe(1); await expect(band(page)).toContainText("저장됐는지 알 수 없습니다", LOAD); expect(await now()).toBe(4);
  await sent(page, "rulesSave", press); await expect(band(page)).toHaveCount(0, LOAD); await expect(other(page)).toHaveCount(0); await expect(page.locator("#toasts")).toContainText("저장했습니다", LOAD);
  await box.fill("5"); const y = await lostReply(page, "rulesSave"); await press(); await expect.poll(() => y.n, LOAD).toBe(1); await expect(band(page)).toContainText("저장됐는지 알 수 없습니다", LOAD);
  await box.fill("6"); await sent(page, "rulesSave", press); await expect(band(page)).toHaveCount(0, LOAD); await expect(other(page)).toHaveCount(0); expect(await now()).toBe(6);
  const r = (await call(request, "rulesGet", { course_id: S.course })).rules; await call(request, "rulesSave", { course_id: S.course, ...r, note_penalty: 9, from: r });
  await box.fill("7"); await press(); await expect(page.getByRole("dialog", { name: "다른 분이 먼저 바꿨습니다" })).toBeVisible(LOAD); expect(await now()).toBe(9);
});

test("평가·경보 기준: 답을 잃은 뒤 쓸 곳을 바꿔 저장해도 앞 저장의 붉은 줄은 남음 · 그 쓸 곳으로 돌아가 다시 저장하면 내려감", async ({ page }) => {
  await open(page, "rules");
  const box = page.locator(".card", { has: page.getByText("노트 미흡 감점", { exact: true }) }).locator("input[type=number]"), save = page.getByRole("button", { name: "저장", exact: true }), at = page.getByLabel("기준을 쓸 곳", { exact: true });
  const press = async () => { await save.click(LOAD); await page.getByRole("dialog", { name: "평가·경보 기준 바꾸기" }).getByRole("button", { name: "바꾸기", exact: true }).click(LOAD); };
  const to = async (v: number, drop: boolean) => { await at.selectOption(String(v), LOAD); if (drop) await page.getByRole("dialog", { name: "고친 것 버리기" }).getByRole("button", { name: "버리고 옮기기" }).click(LOAD); await expect(at).toHaveValue(String(v), LOAD); await expect(box).toBeEnabled(LOAD); };
  await to(0, false); await box.fill("3"); const x = await lostReply(page, "rulesSave"); await press(); await expect.poll(() => x.n, LOAD).toBe(1); await expect(band(page)).toContainText("저장됐는지 알 수 없습니다", LOAD);
  await to(S.term, true); await box.fill("2"); await sent(page, "rulesSave", press); await expect(page.locator("#toasts")).toContainText("저장했습니다", LOAD); await page.waitForTimeout(800);
  await expect(band(page), "과정 공통 저장은 아직 모름").toHaveCount(1); await shot(page, "기준_쓸곳바꿈_앞줄남음");
  // 과정 공통으로 돌아가면 들어간 값(3)이 보임 → 고쳐 다시 저장(학기가 하나뿐이고 그 학기가 따로 정했으므로 다시 계산되는 기록이 없어 묻지 않음)
  await to(0, false); await expect(box).toHaveValue("3", LOAD); await box.fill("4"); await sent(page, "rulesSave", () => save.click(LOAD)); await expect(band(page)).toHaveCount(0, LOAD); await expect(other(page)).toHaveCount(0);
});

test("그만둠 · 다시 수강: 답만 잃고 날짜를 고쳐 다시 → 고친 날짜로", async ({ page, request }) => {
  const kid = async () => ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((r) => r.student_id === S.ids[4])!;
  const hist = async () => ((await call(request, "classHistory", { course_id: S.course, term_id: S.term, student_id: S.ids[4] })).moves as J[]).map((m) => `${m.on_date} ${m.kind}`);
  await open(page, "roster"); await page.getByLabel("그만둔 학생도 보기").check(LOAD);
  for (const [what, label, a, b] of [["그만둠", "그만둔 날", -10, -9], ["다시 수강", "다시 듣는 날", -5, -4]] as [string, string, number, number][]) {
    await page.locator("main").getByRole("button", { name: `${KIDS[4]} ${what}`, exact: true }).click(LOAD);
    const d = page.getByRole("dialog", { name: what, exact: true }), ok = d.getByRole("button", { name: what, exact: true });
    await d.getByLabel(label).fill(day(a)); await lose(page, "rosterSave", ok); await d.getByLabel(label).fill(day(b)); await again(page, "rosterSave", ok); await expect(d).toHaveCount(0, LOAD);
  }
  expect([(await kid()).status, await hist()]).toEqual(["active", [`${day(-9)} 그만둠`, `${day(-4)} 입반`]]);
});

test("반 옮기기 · 휴회: 답만 잃고 그대로 다시 → 한 줄 · 고쳐 다시 → 앞 것이 들어갔다고 알리고 새 내역을 보임", async ({ page, request }) => {
  const hist = async (i: number) => ((await call(request, "classHistory", { course_id: S.course, term_id: S.term, student_id: S.ids[i] })).moves as J[]).map((m) => `${m.on_date} ${m.kind}`);
  const d = page.getByRole("dialog", { name: "반 옮기기 · 휴회" }), go = d.getByRole("button", { name: "옮기기", exact: true });
  const fill = async (i: number) => { await page.getByRole("button", { name: `반 옮기기·쉬기: ${KIDS[i]}` }).click(LOAD); await d.getByLabel("옮길 반").selectOption(String(S.b), LOAD); await d.getByLabel("옮긴 날").fill(day(-6)); await d.getByLabel("승급").check(); };
  await open(page, "roster");
  await fill(1); await lose(page, "classMove", go); await again(page, "classMove", go); await expect(d).toHaveCount(0, LOAD); expect(await hist(1)).toEqual([`${day(-6)} 승급`]);
  await fill(2); await lose(page, "classMove", go); await d.getByLabel("옮긴 날").fill(day(-5)); await sent(page, "classMove", () => go.click());
  await expect(page.getByText("앞서 보낸 것이 이미 들어갔습니다").first()).toBeVisible(LOAD); await expect(band(page), "앞 저장의 붉은 줄이 내려감").toHaveCount(0, LOAD); await expect(other(page)).toHaveCount(0); await expect(d.getByTestId("move-now-class")).toHaveText("가상을반", LOAD); await shot(page, "반옮기기_앞것이_들어감");
  expect(await hist(2)).toEqual([`${day(-6)} 승급`]);
  await d.getByRole("tab", { name: "휴회 · 복귀" }).click(); await d.getByLabel("휴회 시작 날").fill(day(-3)); const ps = d.getByRole("button", { name: "휴회 넣기" });
  await lose(page, "classPauseSet", ps); await again(page, "classPauseSet", ps); await expect(d.getByTestId("move-now-status")).toContainText("휴회 중", LOAD); expect((await hist(2)).filter((x) => x.endsWith("휴회"))).toEqual([`${day(-3)} 휴회`]);
});

test("리포트 범위 고치기: 답만 잃고 그대로 · 더 고쳐 다시 → 저장 · 다른 분이 고쳤으면 알림", async ({ page, request }) => {
  const sets = async () => (await call(request, "reportSets", { term_id: S.term })).sets as J[], W = (i: number) => ({ term_id: S.term, on: day([-21, -14, -7][i]!), week: `${i + 1}주차` });
  await call(request, "reportSetSave", { term_id: S.term, name: "가상 리포트", mocks_only: false, from: W(0), to: W(2), mock_ids: [], target: "class", class_ids: [S.a], student_ids: [] });
  await open(page, "report");
  const d = page.getByRole("dialog", { name: "리포트 범위 고치기" }), save = d.getByRole("button", { name: "저장", exact: true }), name = d.getByLabel("리포트 이름"), edit = (n: string) => page.getByRole("button", { name: `${n} 범위 고치기` }).click(LOAD);
  const shut = () => expect(d).toHaveCount(0, LOAD);
  await edit("가상 리포트"); await name.fill("가상 리포트 가"); await lose(page, "reportSetSave", save); await again(page, "reportSetSave", save); await shut(); expect((await sets()).map((s) => s.name)).toEqual(["가상 리포트 가"]);
  await edit("가상 리포트 가"); await d.getByLabel("시작 주").selectOption({ index: 1 }); await lose(page, "reportSetSave", save); await name.fill("가상 리포트 나"); await again(page, "reportSetSave", save); await shut();
  expect((await sets()).map((s) => [s.name, s.from_week])).toEqual([["가상 리포트 나", "2주차"]]);
  await edit("가상 리포트 나"); await name.fill("가상 리포트 다"); await lose(page, "reportSetSave", save);
  const s = (await sets())[0]!; await call(request, "reportSetSave", { term_id: S.term, no: s.no, ver: s.ver, name: "가상 다른 분", mocks_only: false, from: W(1), to: W(2), mock_ids: [], target: "class", class_ids: [S.a], student_ids: [] });
  await name.fill("가상 리포트 라"); await sent(page, "reportSetSave", () => save.click()); await expect(page.locator("#toasts")).toContainText("그사이 다른 분이 이 리포트를 고쳐 저장하지 않았습니다", LOAD); expect((await sets()).map((x) => x.name)).toEqual(["가상 다른 분"]);
});

test("붙여넣기: 답만 잃었으면 '아무것도 넣지 않았습니다'라고 하지 않음 · 그대로 다시 누르면 들어감 · 서버가 막은 것은 전처럼", async ({ page }) => {
  await open(page, `week/now/${S.a}/${S.sub}/${S.wk[1]}`);
  await page.getByRole("button", { name: /붙여넣기/ }).first().click(LOAD);
  const d = page.getByRole("dialog", { name: "엑셀에서 붙여넣기" }), put = d.getByRole("button", { name: "넣기", exact: true });
  await d.getByLabel("붙여넣을 내용").fill(`${KIDS[0]}\tB`); await lose(page, "recordsPaste", put);
  await expect(d).toContainText("붙여넣은 값이 저장됐는지 알 수 없습니다. 연결되면 [넣기]를 다시 눌러 주세요", LOAD); await expect(d).not.toContainText("아무것도 넣지 않았습니다."); await shot(page, "붙여넣기_답을잃음");
  await sent(page, "recordsPaste", () => put.click(LOAD)); await expect(d).toContainText("1명에게 넣었습니다", LOAD); await expect(other(page)).toHaveCount(0); await expect(page.locator("#net .net-band"), "다 들어갔으면 붉은 띠도 걷힘").toHaveCount(0);
});

// 늦게 닿은 저장 · 다른 분이 바꾼 것을 덮지 않게 화면이 보던 순서 · 이름을 같이 보냄(2027-01-01)
test("반 순서: 답만 잃고 그대로 다시 → 한 칸만 · 잇달아 눌러도 됨 · 다른 분이 바꿨으면 알리고 지금 순서를 보인 뒤 다시 누르면 됨", async ({ page, request }) => {
  const now = async () => ((await call(request, "classMeta")).classes as J[]).filter((c) => c.course_id === S.course), names = async () => (await now()).map((c) => c.name as string);
  while ((await now()).length < 3) await call(request, "classSetup", { kind: "class", course_id: S.course, name: `가상순서${(await now()).length}`, sort: 99 });
  await open(page, "setup"); const ks = page.getByRole("table", { name: "반 목록" }), up = (n: string) => ks.getByRole("button", { name: `${n} 위로`, exact: true });
  const [a, b, c, ...z] = await names() as [string, string, string], rows = (...n: string[]) => expect(ks.locator("tbody tr td:first-child")).toHaveText([...n, ...z], LOAD);
  await rows(a, b, c); await lose(page, "classOrder", up(c)); expect(await names(), "서버에는 들어감").toEqual([a, c, b, ...z]); await rows(a, b, c);
  await again(page, "classOrder", up(c)); await rows(a, c, b); expect(await names()).toEqual([a, c, b, ...z]);
  await up(c).click(); await up(b).click(); await rows(c, b, a); await expect.poll(names, LOAD).toEqual([c, b, a, ...z]); // 답을 기다리지 않고 잇달아
  const ids = (await now()).map((x) => x.id as number); await call(request, "classOrder", { course_id: S.course, ids: [ids[1], ids[0], ...ids.slice(2)] });
  await sent(page, "classOrder", () => up(a).click()); await expect(page.locator("#toasts")).toContainText("그사이 반 순서가 바뀌어 저장하지 않았습니다. 지금 순서를 확인한 뒤 다시 눌러 주세요.", LOAD);
  await rows(b, c, a); expect(await names(), "다른 분 순서를 덮지 않음").toEqual([b, c, a, ...z]); await shot(page, "반순서_다른분이_바꿈");
  await sent(page, "classOrder", () => up(a).click()); await rows(b, a, c); expect(await names()).toEqual([b, a, c, ...z]);
});

test("주차 이름 바꾸기: 답만 잃고 그대로 · 고쳐 다시 → 됨 · 다른 분이 바꿨으면 지금 이름을 알리고 한 번 더 누르면 바뀜", async ({ page, request }) => {
  const id = ((await call(request, "weekSave", { term_id: S.term, category: "수학", label: "가상이름주" })).weeks as J[]).find((w) => w.label === "가상이름주")!.id;
  const now = async () => ((await call(request, "classTerm", { term_id: S.term })).weeks as J[]).find((w) => w.id === id)!.label;
  await open(page, "math"); const d = page.getByRole("dialog", { name: "주차 이름 바꾸기" }), save = d.getByRole("button", { name: "저장", exact: true }), box = d.locator("input").first();
  const start = async (n: string) => { await page.locator("main table.plan").getByText(n, { exact: true }).click(LOAD); await expect(box).toHaveValue(n); };
  await start("가상이름주"); await box.fill("가상이름주 보강"); await lose(page, "weekSave", save); expect(await now()).toBe("가상이름주 보강"); await again(page, "weekSave", save); await expect(d).toHaveCount(0, LOAD); expect(await now()).toBe("가상이름주 보강");
  await start("가상이름주 보강"); await box.fill("가상이름주 하나"); await lose(page, "weekSave", save); await box.fill("가상이름주 둘"); await again(page, "weekSave", save); await expect(d).toHaveCount(0, LOAD); expect(await now()).toBe("가상이름주 둘");
  await start("가상이름주 둘"); await call(request, "weekSave", { term_id: S.term, category: "수학", id, label: "가상이름주 남" });
  await box.fill("가상이름주 나"); const green = page.locator("#toasts .toast.ok"); await expect(green, "앞 저장의 초록 알림이 사라진 뒤에 누름").toHaveCount(0, LOAD); await sent(page, "weekSave", () => save.click());
  await expect(page.getByText("그사이 주차 이름이 바뀌어 저장하지 않았습니다(지금 이름: 가상이름주 남). 그래도 바꾸려면 [저장]을 한 번 더 누르세요.").first()).toBeVisible(LOAD); expect(await now()).toBe("가상이름주 남"); await expect(box).toHaveValue("가상이름주 나"); await expect(green, "막힌 저장은 초록 알림을 내지 않음").toHaveCount(0); await shot(page, "주차이름_다른분이_바꿈");
  await expect(save).toBeEnabled(LOAD); await sent(page, "weekSave", () => save.click()); await expect(d).toHaveCount(0, LOAD); expect(await now()).toBe("가상이름주 나");
});
