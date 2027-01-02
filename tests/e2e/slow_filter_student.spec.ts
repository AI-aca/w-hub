// 학생 목록 · 학생 등록 창 · 학생 한 명 화면의 탭을 답이 늦은 채 걷는다: 찾기 · 센터 · 줄 세우기, 엑셀 붙여 등록, 입시 명단에 넣기, 명단에서 빼기, 바뀐 내역 거르기, 입시 등록 · 끝냄 · 입시 관리, 탭마다 다른 학생으로, 학생 링크 복사.
//   늦은 답이 옮겨 간 학생의 화면 · 치던 글을 덮지 않아야 한다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { calYear as Y } from "./naesin_year";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 150_000 });
const WS = "weiz", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", A = "가상학하나", B = "가상학두리", C = "가상학세찬", snap = shooter("slow_filter_student");
/** 사진은 두 너비로(1707 · 1280) */
const shot = async (p: Page, n: string): Promise<void> => { await snap(p, `${n}_1707`); await p.setViewportSize({ width: 1280, height: 720 }); await snap(p, `${n}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  test.setTimeout(240_000); resetDb(); sql("update core.workspace_areas set ready = true");
  const rq = await playwright.request.newContext(); S.owner = await token(rq, OWNER, "가상원장"); const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.owner, WS);
  [S.c1, S.c2] = ((await c("me")).centers as J[]).filter((x) => x.workspace_id === WS);
  for (const [n, ce, sc] of [[A, S.c1, "가상갑중"], [B, S.c1, "가상을중"], [C, S.c2, "가상갑중"]]) S[n] = (await c("studentSave", { name: n, center_id: ce.id, school_name: sc, memo: `${n} 메모` })).id;
  await c("classSetup", { kind: "course", name: "가상 학생과정" }); const course = ((await c("classMeta")).courses as J[])[0].id;
  await c("classSetup", { kind: "term", course_id: course, name: "가상 올해학기", starts_on: `${Y}-01-01`, ends_on: `${Y}-12-31` }); for (const n of ["가상ㄱ반", "가상ㄴ반"]) await c("classSetup", { kind: "class", course_id: course, name: n });
  const cls = (n: string, m: J) => (m.classes as J[]).find((x) => x.name === n)!.id, m = await c("classMeta"); await c("rosterAdd", { course_id: course, student_ids: [S[A], S[B]] });
  for (const [n, k] of [[A, "가상ㄱ반"], [B, "가상ㄴ반"]]) await c("rosterSave", { course_id: course, student_id: S[n], field: "class_id", value: cls(k, m) });
  let g = await c("mockGet", { id: (await c("mockCreate", { school_year: Y + 2, round: 1, title: "가상 모의" })).id });
  g = await c("mockConfigSave", { id: g.exam.id, ver: g.exam.ver, revs: g.exam.revs, school_year: Y + 2, round: 1, title: g.exam.title, date: g.exam.date ?? null, conv: g.exam.conv, memo: "", areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: [{ id: null, no: "1", area: "대수", max: 100 }], sci: [{ id: null, no: "1", area: "물리", max: 100 }] }, cutoffs: [] });
  g = await c("mockTakerAdd", { id: g.exam.id, student_ids: [S[A], S[B]] }); const at = (n: string) => (g.takers as J[]).find((x) => x.student_id === S[n])!.id;
  await c("mockPaste", { id: g.exam.id, cells: ([[A, 71], [B, 82]] as [string, number][]).flatMap(([n, v]) => ["math", "sci"].map((k) => ({ attempt_id: at(n), item_id: g.items[k][0].id, value: v, from: null }))) });
  await c("naesinSubjectSave", { center_id: S.c1.id, name: "수학", layout: "basic" }); sql(`insert into org.schools (workspace_id, center_id, name, level, sort) values ('${WS}', ${S.c1.id}, '가상갑중', '중', 1) on conflict do nothing`);
  const ex = (await c("naesinExamEnsure", { center_id: S.c1.id, school_year: Y, semester: 1, period: "중간", subject: "수학" })).id;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status) select ${ex}, v.s::uuid, ${S.c1.id}, (select id from org.schools where workspace_id = '${WS}' and name = '가상갑중' limit 1), '중2', v.n, '정상' from (values ('${S[A]}', 63), ('${S[B]}', 94)) v(s, n)`);
  for (const n of [A, B]) await c("studentTrackSave", { student_id: S[n], school_year: Y + 2 });
  for (const [n, t] of [[A, "가상갑과학고"], [B, "가상을과학고"]]) { const g0 = ((await c("studentGet", { id: S[n] })).tracks.sci_regs as J[])[0]; S[`${n}t`] = g0.id; await c("admProfileSave", { track_id: g0.id, ver: g0.profile_ver ?? 0, target_school: t }); }
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });

const enter = async (p: Page, path: string) => { await openAs(p, OWNER, `/#/${WS}/${path}`, 45_000); await listen(p); };
const to = async (p: Page, path: string) => { await p.evaluate((u) => { location.hash = u; }, `#/${WS}/${path}`); await p.waitForTimeout(300); };
const head = (p: Page) => p.locator("main .head"), toasts = (p: Page) => p.locator("#toasts"), one = (n: string) => `students/${S[n]}?y=all&k=all`, main = (p: Page) => p.locator("main");
const side = (p: Page, n: string) => p.getByRole("navigation", { name: "학생 명단" }).getByRole("link").filter({ hasText: n }).first();
const edit = async (p: Page) => { await head(p).getByRole("button", { name: "정보 고치기" }).click(); const d = p.getByRole("dialog", { name: "학생 정보 고치기" }); await expect(d).toBeVisible(LOAD); return d.getByLabel("메모", { exact: true }); };
const memo = async (n: string) => (await call("studentGet", { id: S[n] })).student.memo;
const rows = (p: Page) => p.locator(".main table tbody tr");

test("1 (19 · 21) 학생 목록: 명단을 받는 중에 찾기 · 센터 · 표 머리를 누름 → 답이 온 뒤 친 글과 고른 것 그대로 · 결과도 맞음", async ({ page }) => {
  await enter(page, "students?y=all&k=all"); await expect(rows(page)).toHaveCount(3, LOAD); const box = page.getByLabel("명단에서 뺀 학생도 보기"), q = page.getByLabel("학생 검색"), ce = page.getByRole("combobox", { name: "센터", exact: true });
  const h = await holdAnswers(page, ["studentList"]); await box.check(); await h.wait(1); await q.pressSequentially("가상갑", { delay: 30 }); await ce.selectOption(String(S.c1.id)); await h.free(); await page.waitForTimeout(800);
  await expect.soft(q).toHaveValue("가상갑"); await expect.soft(ce).toHaveValue(String(S.c1.id)); await expect.soft(rows(page)).toHaveCount(1); await expect.soft(rows(page)).toContainText(A); await shot(page, "1_찾은뒤");
  await q.fill(""); const g = await holdAnswers(page, ["studentList"]); await box.uncheck(); await g.wait(1); await page.getByRole("columnheader", { name: /이름/ }).locator("button, [role=button]").or(page.getByRole("columnheader", { name: /이름/ })).first().click(); await ce.selectOption(""); await g.free(); await page.waitForTimeout(800); await expect.soft(rows(page)).toHaveCount(3);
  const names = (await rows(page).allInnerTexts()).map((t) => t.match(/가상학(?:하나|두리|세찬)/)?.[0]); expect.soft([[...names].sort(), [...names].sort().reverse()].some((x) => JSON.stringify(x) === JSON.stringify(names)), `이름 차례(${names})`).toBe(true); await quiet(page, "실패 글 없음");
});

test("2 (24) 여러 명 등록: 엑셀을 붙여 등록하는 답이 늦은 사이 창을 닫고 다른 학생으로 · 다시 열어 또 붙임 → 한 번씩만 들어감", async ({ page }) => {
  await enter(page, "students?y=all&k=all"); const d = page.getByRole("dialog", { name: "학생 등록" }), open = async () => { await page.getByRole("button", { name: "+ 학생 등록" }).first().click(); await d.getByRole("tab", { name: "여러 명" }).click(); if (await d.getByLabel("모두 이 센터로").count()) await d.getByLabel("모두 이 센터로").selectOption(String(S.c1.id)); };
  const paste = (t: string) => d.getByLabel("1번째 줄 이름").evaluate((el, x) => { const o = new DataTransfer(); o.setData("text/plain", x); (el as HTMLElement).focus(); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: o, bubbles: true, cancelable: true })); }, t);
  await open(); await paste("가상붙인가\t가상갑중\t중1\n가상붙인나\t가상을중\t중2"); const h = await holdAnswers(page, ["studentBulkSave"]); await d.getByRole("button", { name: /^등록( 중…)?$/ }).dblclick(); await h.wait(1); expect.soft(h.hit.length).toBe(1);
  await page.keyboard.press("Escape"); await page.waitForTimeout(300); const ask = page.locator("dialog[open]").last(); console.log("2 닫을 때:", (await ask.innerText().catch(() => "")).slice(0, 160).replace(/\s+/g, " ")); const go = ask.getByRole("button", { name: "닫기", exact: true }).last(); if (await go.count()) await go.click(); await page.waitForTimeout(300);
  if (!await d.count()) await to(page, one(B)); await h.free(); await page.waitForTimeout(1200); if (await d.count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); } else { await expect.soft(head(page)).toContainText(B); await to(page, "students?y=all&k=all"); }
  const n = async () => ((await call("studentList")).rows as J[]).filter((r) => r.name.startsWith("가상붙인")).map((r) => [r.name, r.school_name]).sort(); await expect.poll(n, LOAD).toEqual([["가상붙인가", "가상갑중"], ["가상붙인나", "가상을중"]]);
  await expect.soft(rows(page).filter({ hasText: "가상붙인" }), "목록에도 보임").toHaveCount(2, LOAD); await shot(page, "2_등록뒤");
});

test("3 (25) 입시 명단에 넣기: 명단을 받는 중에 이름을 침 · 넣는 답이 늦은 사이 닫고 다른 메뉴로 → 고른 학생만 들어가고 간 화면 그대로", async ({ page }) => {
  await enter(page, "apply?y=all"); const d = page.getByRole("dialog", { name: "학생 등록" }); let h = await holdAnswers(page, ["studentList"]);
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click(); await d.getByRole("tab", { name: "입시 명단에 넣기" }).click(); await h.wait(1); await d.getByLabel("학생 검색").fill("가상학세"); await h.free(); await expect.soft(d.getByLabel("학생 검색"), "받는 동안 친 글").toHaveValue("가상학세"); await expect(d.getByRole("radio")).toHaveCount(1, LOAD);
  await d.getByRole("radio", { name: new RegExp(C) }).check(); await d.getByLabel("입시 학년도").selectOption(String(Y + 2)); h = await holdAnswers(page, ["studentBulkSave"]); await d.locator("[data-act=reg-pick-save]").click(); await h.wait(1);
  await page.keyboard.press("Escape"); await page.waitForTimeout(300); const go = page.locator("dialog[open]").last().getByRole("button", { name: "닫기", exact: true }).last(); if (await go.count()) await go.click(); await expect(d).toHaveCount(0, LOAD); await to(page, one(A)); await expect(head(page)).toContainText(A, LOAD); const m = await edit(page); await m.fill("가상 쓰던 메모 셋");
  await h.free(); await page.waitForTimeout(1500); await shot(page, "3_답이온뒤"); await expect.soft(m, "쓰던 메모 그대로").toHaveValue("가상 쓰던 메모 셋"); await expect.soft(head(page)).toContainText(A);
  const t = async (n: string) => ((await call("studentGet", { id: S[n] })).tracks.sci_regs as J[]).map((x) => x.school_year); expect.soft([await t(C), await t(A)]).toEqual([[Y + 2], [Y + 2]]);
});

test("4 (28) 명단에서 빼기 · 다시 넣기: 답이 늦은 사이 다른 학생으로 가서 [정보 고치기]에 씀 → 쓰던 글 그대로 · 누른 학생만", async ({ page }) => {
  await enter(page, one(C)); await expect(head(page)).toContainText(C, LOAD); let h = await holdAnswers(page, ["studentArchive"]);
  await head(page).getByRole("button", { name: "명단에서 빼기", exact: true }).click(); await page.locator("dialog[open]").getByRole("button", { name: "명단에서 빼기", exact: true }).click(); await h.wait(1); await page.keyboard.press("Escape"); await page.waitForTimeout(300); const go = page.locator("dialog[open]").last().getByRole("button", { name: "닫기", exact: true }).last(); if (await go.count()) await go.click(); await expect(page.getByRole("dialog")).toHaveCount(0, LOAD);
  await side(page, A).click(); await expect(head(page)).toContainText(A, LOAD); let m = await edit(page); await m.fill("가상 쓰던 메모 하나"); await h.free(); await expect(toasts(page)).toContainText("명단에서 뺐습니다.", LOAD); await page.waitForTimeout(1500); await shot(page, "4_빼는답이온뒤");
  await expect.soft(m, "다른 학생 창에 쓰던 메모 그대로").toHaveValue("가상 쓰던 메모 하나"); await expect.soft(head(page)).toContainText(A); const save = page.getByRole("dialog", { name: "학생 정보 고치기" }).getByRole("button", { name: "저장", exact: true }); if (await save.count()) { await save.click(); await page.waitForTimeout(800); } expect.soft(await memo(A), "[저장]하면 쓴 메모가 들어감").toBe("가상 쓰던 메모 하나");
  expect.soft([(await call("studentGet", { id: S[C] })).student.status, (await call("studentGet", { id: S[A] })).student.status]).toEqual(["archived", "active"]); await page.keyboard.press("Escape").catch(() => undefined);
  await page.goto(`/#/${WS}/students/${S[C]}?y=all&k=all&ar=1`); await page.reload(); await expect(head(page)).toContainText(C, LOAD); h = await holdAnswers(page, ["studentArchive"]); await head(page).getByRole("button", { name: "명단에 다시 넣기" }).click(); await h.wait(1); await side(page, B).click(); await expect(head(page)).toContainText(B, LOAD); m = await edit(page); await m.fill("가상 쓰던 메모 두리"); await h.free(); await expect(toasts(page)).toContainText("명단에 다시 넣었습니다.", LOAD); await page.waitForTimeout(1500);
  await expect.soft(m, "다시 넣는 답도 쓰던 메모를 지우지 않음").toHaveValue("가상 쓰던 메모 두리"); await shot(page, "4_다시넣는답이온뒤");
});

test("5 (29) 바뀐 내역 옆 창: 받는 중에 거르기를 누름 · 닫고 다른 학생의 것을 엶 → 거른 줄만 · 그 학생의 것", async ({ page }) => {
  await call("studentSave", { ...(await call("studentGet", { id: S[A] })).student, memo: "가상 하나만의 내역" }).catch(() => undefined);
  await enter(page, one(A)); await expect(head(page)).toContainText(A, LOAD); const d = page.getByRole("dialog", { name: "바뀐 내역" }), open = () => head(page).getByRole("button", { name: "바뀐 내역" }).click(), lines = d.getByRole("table", { name: "바뀐 내역" }).locator("tbody tr");
  let h = await holdAnswers(page, ["studentGet"]); await open(); await h.wait(1); await d.getByRole("button", { name: "실전특강", exact: true }).click(); await h.free(); await expect(lines.first()).toContainText("실전특강", LOAD); for (const t of await lines.allInnerTexts()) expect.soft(t, "실전특강 줄만").not.toContain("학생 정보");
  await page.keyboard.press("Escape"); await expect(d).toHaveCount(0, LOAD); h = await holdAnswers(page, ["studentGet"]); await open(); await h.wait(1); await page.keyboard.press("Escape"); await expect(d).toHaveCount(0, LOAD); await side(page, B).click(); await page.waitForTimeout(300); await h.free(); await expect(head(page)).toContainText(B, LOAD); await open(); await expect(lines.first()).toBeVisible(LOAD); await expect.soft(d).toContainText(B); await expect.soft(d, "앞 학생의 내역이 섞이지 않음").not.toContainText("가상 하나만의 내역"); await shot(page, "5_다른학생내역");
});

test("6 (30 · 32 · 33) 입시 등록 · 끝냄 · 다시 관리 · 입시 관리 끄기: 답이 늦은 사이 같은 학생의 [정보 고치기]에 씀 → 쓰던 글 그대로", async ({ page }) => {
  await enter(page, one(B)); await expect(head(page)).toContainText(B, LOAD); const card = page.getByLabel("학생 구분"), dlg = page.getByRole("dialog", { name: "학생 정보 고치기" }); let i = 0;
  const during = async (act: string, what: string, run: () => Promise<void>, leave: boolean) => {
    const h = await holdAnswers(page, [act]); await run(); await h.wait(1); if (leave) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); const go = page.locator("dialog[open]").last().getByRole("button", { name: "닫기", exact: true }).last(); if (await go.count()) await go.click(); await expect(page.getByRole("dialog")).toHaveCount(0, LOAD); }
    const m = await edit(page), v = `가상 쓰던 글 ${++i}`; await m.fill(v); await h.free(); await page.waitForTimeout(1500); await shot(page, `6_${i}_${what}`); await expect.soft(m, `${what}: 쓰던 글`).toHaveValue(v); await expect.soft(dlg).toBeVisible();
    if (i === 2) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); const n = await page.locator("dialog[open]").count(); expect.soft(n, `${what}: 쓴 채 닫으려 하면 물음`).toBe(2); if (n === 2) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); } await expect.soft(m, "머무르면 글 그대로").toHaveValue(v); }
    const s = dlg.getByRole("button", { name: "저장", exact: true }); if (await s.count()) await s.click(); await page.waitForTimeout(800); if (await dlg.count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); const x = page.locator("dialog.confirm .btn").last(); if (await x.count()) await x.click(); } expect.soft(await memo(B), `${what}: [저장]하면 들어감`).toBe(v);
  };
  const pri = (n: string) => page.locator("dialog[open]").getByRole("button", { name: n, exact: true }).click();
  await during("admProfileSave", "입시관리끔", async () => { await card.getByRole("checkbox").first().click(); await page.locator("dialog[open] .btn.pri, dialog[open] .btn.bad").last().click(); }, false);
  await during("studentTrackSave", "끝냄", async () => { await card.getByRole("button", { name: "끝냄", exact: true }).click(); await pri("끝내기"); }, false);
  await during("studentTrackSave", "다시관리", async () => { await card.getByRole("button", { name: "다시 관리", exact: true }).click(); }, false);
  await during("studentTrackSave", "다른학년도등록", async () => { await card.getByRole("button", { name: /입시 등록$/ }).click(); await page.getByRole("dialog", { name: "입시 등록" }).getByRole("combobox", { name: /입시 학년도/ }).selectOption(String(Y + 1)); await pri("입시 등록"); }, true);
  const t = ((await call("studentGet", { id: S[B] })).tracks.sci_regs as J[]).map((x) => [x.school_year, x.status, x.work_manage !== false]).sort(); expect.soft(t).toEqual([[Y + 1, "active", true], [Y + 2, "active", false]].sort()); await quiet(page, "부딪힘 · 실패 글 없음");
});

test("7 (34 · 37 · 40 · 41 · 42) 학생 한 명의 탭: 답이 늦은 사이 왼쪽 명단에서 다른 학생 · 다른 탭으로 → 옮겨 간 학생의 값만", async ({ page }) => {
  await call("admProfileSave", { track_id: S[`${B}t`], ver: ((await call("studentGet", { id: S[B] })).tracks.sci_regs as J[]).find((x) => x.id === S[`${B}t`])!.profile_ver ?? 0, work_manage: true }).catch(() => undefined);
  const T: [string, string, RegExp | string, RegExp | string][] = [["naesin", "studentScores", "63", "94"], ["mock", "studentScores", "71", "82"], ["class", "studentClass", "가상ㄱ반", "가상ㄴ반"], ["essay", "studentAdmission", "가상갑과학고", "가상을과학고"], ["interview", "studentAdmission", "가상갑과학고", "가상을과학고"], ["apply", "studentAdmission", "가상갑과학고", "가상을과학고"]];
  await enter(page, one(C)); await expect(head(page)).toContainText(C, LOAD);
  for (const [tab, act, a, b] of T) {
    await side(page, A).click(); await expect(head(page)).toContainText(A, LOAD); const h = await holdAnswers(page, [act]); await page.locator(`.head .tabs a[data-tab=${tab}]`).click(); await h.wait(1); await side(page, B).click(); await expect(head(page)).toContainText(B, LOAD); await h.free(); await page.waitForTimeout(700);
    if (await page.locator(`.head .tabs a[data-tab=${tab}][aria-selected=true], .head .tabs a[data-tab=${tab}][aria-current]`).count() === 0) await page.locator(`.head .tabs a[data-tab=${tab}]`).click();
    if (tab === "essay" || tab === "interview") { const ln = (n: string) => main(page).locator(`.content a[href*="${S[n]}"]`); await expect.soft(ln(B).first(), `${tab}: 옮겨 간 학생의 입시 화면으로 가는 줄`).toBeVisible(LOAD); await expect.soft(ln(A), `${tab}: 앞 학생의 줄이 없음`).toHaveCount(0); } // 이 두 탭은 지원학교를 보이지 않는다
    else await expect.soft(main(page).locator(".content"), `${tab}: 옮겨 간 학생의 값`).toContainText(b, LOAD); await expect.soft(main(page).locator(".content"), `${tab}: 앞 학생의 값이 없음`).not.toContainText(a); await shot(page, `7_${tab}`);
    await page.locator(".head .tabs a[data-tab=info]").click(); await page.waitForTimeout(200);
  }
  const g = await holdAnswers(page, ["studentScores"]); await side(page, A).click(); await page.locator(".head .tabs a[data-tab=naesin]").click(); await g.wait(1); await page.locator(".head .tabs a[data-tab=mock]").click(); await g.free(); await expect.soft(page.getByTestId("stu-mock"), "나중에 누른 탭").toContainText("71", LOAD); await quiet(page, "실패 글 없음");
});

test("7-2 (36) 온라인 진단 탭(작업공간 B): 답이 늦은 사이 다른 학생으로 → 그 학생의 응시만", async ({ page, request }) => {
  const c = (a: string, b: J = {}) => apiCall(request, a, b, S.owner, "yonsei"), ce = ((await c("me")).centers as J[]).find((x) => x.workspace_id === "yonsei")!; const ids: string[] = [];
  for (const n of ["가상진하나", "가상진두리"]) ids.push((await c("studentSave", { name: n, center_id: ce.id, school_name: "가상갑중" })).id);
  sql(`with a as (insert into assess.assessments (workspace_id, kind, school_year) values ('yonsei', 'diag', ${Y}) returning id) insert into bank.papers (workspace_id, assessment_id, name) select 'yonsei', id, '가상 진단 시험지' from a;
    insert into assess.attempts (assessment_id, student_id, taker_name, grade_at, test_date, status, source, total_score, max_score, class_name, grade_status) select p.assessment_id, v.s::uuid, v.n, '중1', '${Y}-01-01', 'submitted', 'legacy', v.t, 100, '가상반', 'confirmed' from bank.papers p, (values ('${ids[0]}', '가상진하나', 57), ('${ids[1]}', '가상진두리', 88)) v(s, n, t) where p.name = '가상 진단 시험지'`);
  await openAs(page, OWNER, `/#/yonsei/students/${ids[0]}?y=all&k=all`, 45_000); await listen(page); const h = await holdAnswers(page, ["studentScores"]); await page.locator(".head .tabs a[data-tab=diag]").click(); await h.wait(1); await side(page, "가상진두리").click(); await expect(head(page)).toContainText("가상진두리", LOAD); await h.free(); await page.waitForTimeout(700);
  await page.locator(".head .tabs a[data-tab=diag]").click(); await expect.soft(main(page).locator(".content")).toContainText("88", LOAD); await expect.soft(main(page).locator(".content")).not.toContainText("57"); await quiet(page, "실패 글 없음");
});

test("8 (43) 학생 링크 복사: 답이 늦은 사이 다른 학생으로 가서 그 학생 링크도 복사 → 마지막에 누른 학생의 링크가 남음", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]); await enter(page, `apply/${S[A]}?y=all&k=all&sl=1`); const b = page.locator("[data-act=stu-link-copy]").first(); await expect(b).toBeVisible(LOAD);
  const link = async (n: string) => (await call("admLink", { track_id: S[`${n}t`] })).token as string, [la, lb] = [await link(A), await link(B)], clip = () => page.evaluate(() => navigator.clipboard.readText());
  let first = true; const hold = await holdFirst(page, "admLink"); await b.click(); await hold.got; await side(page, B).click(); await expect(head(page)).toContainText(B, LOAD); await expect(b).toBeVisible(LOAD); await b.click(); await expect.poll(async () => (await clip()).includes(lb), LOAD).toBe(true); first = false; hold.free(); await page.waitForTimeout(1000);
  expect.soft(first).toBe(false); expect.soft((await clip()).includes(lb), "나중에 누른 학생의 링크가 그대로").toBe(true); expect.soft((await clip()).includes(la), "앞 학생의 링크로 바뀌지 않음").toBe(false); await shot(page, "8_링크복사뒤");
});
/** 첫 요청의 답만 붙듦(다음 것은 그대로 지나감) */
async function holdFirst(p: Page, action: string): Promise<{ got: Promise<void>; free: () => void }> {
  let go: () => void = () => {}, ok: () => void = () => {}, n = 0; const gate = new Promise<void>((f) => { go = f; }), got = new Promise<void>((f) => { ok = f; });
  await p.route("**/api", async (r) => { const b = r.request().postDataJSON?.() as J | null; if (b?.action !== action || n++) return r.fallback(); const x = await r.fetch(); ok(); await gate; await r.fulfill({ response: x }).catch(() => undefined); });
  return { got, free: () => go() };
}
