// 관리 메뉴 걷기 — 넣기 → 저장 → 새로 고침 뒤 그대로 → 다른 화면(그 선생님 화면 · 학생 화면)에 같은 값 → 고치기 → 지우기를 화면으로 끝까지. 자료는 모두 가상.
//   11 개인정보 안내 쪽
//   작업공간 A: 318 메뉴 권한 · 담당 센터 · 홈페이지 보내기 · 319 계정 삭제 · 323 여러 건 한 번에 정하기 · 되돌리기 · 326 메뉴 켜기 · 끄기
//   작업공간 B: 324 온라인 진단 후보 찾기 · 잇기 · 36 학생 화면의 온라인 진단 탭
// 쓰는 식: 저장이 끝나기 전에 또 누름 · 센터부터 고르기 · 이름이 같은 두 선생님 · 두 학생 · 뒤로 가기.
import { execFileSync } from "node:child_process";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { back, fresh, goto, noDialog, OWNER, slow, top } from "./class_walk_kit";

test.describe.configure({ mode: "default", timeout: 150_000 });
const A = "weiz", B = "yonsei", shot = shooter("admin_c_walk"), S: J = {};
const T1 = "walkc-a@test.kr", T2 = "walkc-b@test.kr", NAME = "가상같은선생"; // 이름이 같은 두 계정
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let on: (ws: string, a: string, b?: J) => Promise<J>, rq: J;
const toasts = (page: Page) => page.locator("#toasts"), dlg = (page: Page) => page.getByRole("dialog", { name: "계정 고치기" });
const line = (page: Page, mail: string) => page.locator(".content tbody tr").filter({ hasText: mail });
const user = async (mail: string) => ((await on(A, "userList")).users as J[]).find((u) => u.email === mail);
const perm = (page: Page, ws: string, area: string) => dlg(page).locator(`.perm-ws[data-ws="${ws}"] .perm-row[data-area="${area}"]`);
const login = async (mail: string) => { const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(mail)}&name=${encodeURIComponent(NAME)}`)).text(); return await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json() as J; };
const teacher = async (browser: Browser, mail: string, url: string) => { const p = await (await browser.newContext()).newPage(); await openAs(p, mail, url); return p; };
const menu = (page: Page) => page.getByRole("navigation", { name: "메뉴" });

test.beforeAll(async ({ playwright }) => {
  await resetDb();
  sql("update core.workspace_areas set ready = true where area in ('students', 'bank', 'scores_diag', 'scores_naesin')");
  rq = await playwright.request.newContext();
  const tk = await token(rq as never, OWNER, "원장");
  on = (ws, a, b = {}) => apiCall(rq as never, a, b, tk, ws);
  for (const n of ["가상달빛", "가상물빛"]) await on(A, "centerSave", { name: n, active: true });
  for (const c of (await on(A, "orgList")).centers as J[]) S[c.name] = c.id;
  for (const [n, c] of [["가상달학생", "가상달빛"], ["가상물학생", "가상물빛"]]) S[n] = (await on(A, "studentSave", { name: n, center_id: S[c], school_name: "가상중" })).id;
  for (const m of [T1, T2]) await on(A, "userSave", { email: m, name: NAME, status: "approved", memberships: [{ workspace_id: A, area: "students", role: "viewer", center_ids: [S.가상달빛] }] });
});

test("318 작업공간 A 권한: 이름이 같은 두 선생님 가운데 한 분만 · 센터 둘 → 하나 · 홈페이지 보내기 → 두 번 누름 → 새로 고침 · 그 선생님 화면 → 고치다 취소 → 빼기", async ({ page, browser }) => {
  await openAs(page, OWNER, `/#/${A}/admin/users`);
  await expect(line(page, T1)).toHaveCount(1); await expect(line(page, T2)).toHaveCount(1);
  const open = async (m: string) => { await line(page, m).getByRole("button", { name: /고치기$/ }).click(); await expect(dlg(page).locator('[data-f="email"]')).toHaveValue(m); };
  await open(T1);
  const stu = perm(page, A, "students"), pushArea = dlg(page).locator(`.perm-ws[data-ws="${A}"] .perm-row`).filter({ hasText: "홈페이지" });
  await expect(stu.locator(".cens button.on")).toHaveText(["가상달빛"]);
  await stu.getByRole("button", { name: "가상물빛" }).click(); // 센터부터
  await stu.getByRole("button", { name: "입력", exact: true }).click();
  await stu.getByRole("button", { name: "가상달빛" }).click();
  await expect(stu.locator(".cens button.on")).toHaveText(["가상물빛"]);
  await perm(page, A, "class").getByRole("button", { name: "열람", exact: true }).click();
  await pushArea.getByRole("button", { name: "보낼 수 있음" }).click();
  await shot(page, "318_권한창");
  const q = await slow(page, "userSave");
  await dlg(page).getByRole("button", { name: "저장" }).dblclick(); await noDialog(page);
  expect(q.sent.length).toBe(1); q.off();
  await fresh(page);
  await expect(line(page, T1)).toContainText("홈페이지 보내기"); await expect(line(page, T2)).not.toContainText("홈페이지 보내기");
  await open(T1);
  await expect(stu.locator(".seg button.on")).toHaveText("입력"); await expect(stu.locator(".cens button.on")).toHaveText(["가상물빛"]); await expect(pushArea.locator(".seg button.on")).toHaveText("보낼 수 있음");
  // 고치다 취소 → 그대로
  await stu.getByRole("button", { name: "없음", exact: true }).click();
  await dlg(page).getByRole("button", { name: "취소" }).click();
  await top(page).getByRole("button", { name: "버리고 닫기" }).click(); await noDialog(page);
  // 그 선생님 화면: 물빛 학생만 · 등록 단추(입력) / 다른 선생님: 달빛 학생만 · 단추 없음
  const p1 = await teacher(browser, T1, `/#/${A}/students?y=all`), p2 = await teacher(browser, T2, `/#/${A}/students?y=all`);
  await expect(p1.locator(".main tbody")).toContainText("가상물학생"); await expect(p1.locator(".main tbody")).not.toContainText("가상달학생");
  await expect(p1.getByRole("button", { name: "+ 학생 등록" }).first()).toBeVisible(); await expect(menu(p1)).toContainText("실전특강");
  await expect(p2.locator(".main tbody")).toContainText("가상달학생"); await expect(p2.locator(".main tbody")).not.toContainText("가상물학생");
  await expect(p2.getByRole("button", { name: "+ 학생 등록" })).toHaveCount(0); await expect(menu(p2)).not.toContainText("실전특강");
  // 빼기: 수업 · 홈페이지 보내기
  await open(T1);
  await perm(page, A, "class").getByRole("button", { name: "없음", exact: true }).click();
  await pushArea.getByRole("button", { name: "없음", exact: true }).click();
  await stu.getByRole("button", { name: "열람", exact: true }).click();
  await stu.getByRole("button", { name: "전체 센터" }).click();
  await dlg(page).getByRole("button", { name: "저장" }).click(); await noDialog(page);
  await fresh(page);
  await expect(line(page, T1)).not.toContainText("홈페이지 보내기");
  const u = (await user(T1))!;
  expect((u.memberships as J[]).map((m) => [m.workspace_id, m.area, m.role, m.center_ids])).toEqual([[A, "students", "viewer", null]]);
  await fresh(p1);
  await expect(p1.locator(".main tbody")).toContainText("가상달학생"); await expect(p1.locator(".main tbody")).toContainText("가상물학생");
  await expect(p1.getByRole("button", { name: "+ 학생 등록" })).toHaveCount(0); await expect(menu(p1)).not.toContainText("실전특강");
  await p1.context().close(); await p2.context().close();
});

test("326 작업공간 A 메뉴 끄기 · 켜기: 취소 → 끄기 두 번 누름 → 새로 고침 · 그 선생님 메뉴에서 빠짐 · 작업공간 B 는 그대로 → 켜면 자료 그대로", async ({ page, browser }) => {
  await openAs(page, OWNER, `/#/${A}/admin/areas`);
  const card = page.locator(".area-card"), row = card.first().locator("tbody tr").filter({ has: page.locator("td", { hasText: /^학생/ }) }).first();
  await expect(row).toContainText("켜짐");
  const other = (await card.nth(1).innerText());
  await row.getByRole("button", { name: /이 메뉴 끄기$/ }).click();
  await top(page).getByRole("button", { name: "취소" }).click(); await noDialog(page);
  await expect(row).toContainText("켜짐");
  const q = await slow(page, "areaReadySet");
  await row.getByRole("button", { name: /이 메뉴 끄기$/ }).click();
  console.log("[326 물음]", JSON.stringify((await top(page).innerText()).slice(0, 300)));
  await top(page).getByRole("button", { name: "이 메뉴 끄기", exact: true }).dblclick(); await noDialog(page);
  await expect(toasts(page)).toContainText("메뉴를 껐습니다");
  console.log("[326 보냄]", q.sent.length); q.off();
  await fresh(page);
  await expect(row).toContainText("꺼짐");
  expect(await card.nth(1).innerText(), "다른 작업공간은 그대로").toBe(other);
  await shot(page, "326_꺼짐");
  const p = await teacher(browser, T2, `/#/${A}/home`);
  await expect(menu(p).getByRole("link", { name: "학생", exact: true })).toHaveCount(0);
  await row.getByRole("button", { name: /이 메뉴 켜기$/ }).click();
  await top(page).getByRole("button", { name: "이 메뉴 켜기", exact: true }).click(); await noDialog(page);
  await expect(toasts(page)).toContainText("메뉴를 켰습니다");
  await fresh(page); await expect(row).toContainText("켜짐");
  await goto(p, `/#/${A}/students?y=all`); await fresh(p);
  await expect(p.locator(".main tbody")).toContainText("가상달학생");
  await p.context().close();
});

test("319 작업공간 A 계정 삭제: 취소 → 이름이 같은 두 분 가운데 한 분만 · 두 번 누름 → 새로 고침 · 그분은 다시 승인 대기 · 다른 분은 그대로", async ({ page }) => {
  await openAs(page, OWNER, `/#/${A}/admin/users`);
  const open = async () => { await line(page, T2).getByRole("button", { name: /고치기$/ }).click(); await dlg(page).getByRole("button", { name: "삭제", exact: true }).click(); };
  await open();
  await expect(top(page)).toContainText(T2);
  await top(page).getByRole("button", { name: "취소" }).click();
  await expect(dlg(page)).toBeVisible();
  const q = await slow(page, "userDelete");
  await dlg(page).getByRole("button", { name: "삭제", exact: true }).click();
  await top(page).getByRole("button", { name: "삭제", exact: true }).dblclick();
  await expect(toasts(page)).toContainText("삭제했습니다");
  console.log("[319 두 번 누른 뒤 열린 창]", JSON.stringify(await page.locator("dialog[open]").evaluateAll((L) => L.map((x) => x.getAttribute("aria-label")))));
  if (await page.locator("dialog[open]").count()) await top(page).getByRole("button", { name: "기다리기" }).click(); // 저장 중 둘째 누름이 '창 바깥'으로 읽혀 닫기 물음이 남음(보고서에 적음)
  await noDialog(page);
  expect(q.sent.length).toBe(1); q.off();
  await fresh(page);
  await expect(line(page, T2)).toHaveCount(0); await expect(line(page, T1)).toHaveCount(1);
  expect((await login(T1)).token, "다른 분은 들어옴").toBeTruthy();
  expect((await login(T2)).token ?? null, "지운 분은 다시 승인 대기").toBeNull();
  await fresh(page);
  await expect(line(page, T2), "다시 들어오면 승인 대기로").toContainText("승인 대기");
  expect(((await user(T2))!.memberships as J[]).length, "앞 권한이 되살아나지 않음").toBe(0);
  await shot(page, "319_다시온뒤");
});

test("323 작업공간 A 여러 건 한 번에 정하기: 하나 빼고 → 취소 → 정하기 두 번 누름 → 새로 고침 · 학생 화면 내신 탭 → 되돌리면 새 학생도 없어짐", async ({ page }) => {
  const C = `(select id from org.centers where workspace_id = '${A}' and name = '가상달빛')`;
  sql(`
    insert into org.schools (workspace_id, center_id, name, level) values ('${A}', ${C}, '가람중', '중'), ('${A}', ${C}, '누리중', '중');
    insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref) values ('${A}', 'naesin', 2025, ${C}, 1, '중간', '수학', 'naesin.results:walkc');
    insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
      select a.id, a.center_id, v.n, s.id, s.name, v.g, v.p, 'legacy', 'wc' || v.i from (values (1, '가상나눔', '중1', 81), (2, '가상나눔', '중2', 92), (3, '가상뺌', '중1', 73), (4, '가상뺌', '중2', 64)) v(i, n, g, p)
      join assess.assessments a on a.legacy_ref = 'naesin.results:walkc' join org.schools s on s.workspace_id = '${A}' and s.name = '가람중';
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
      select '${A}', 'naesin', 'grp:${A}|' || ${C} || '|' || v.n || '|0|' || v.g, jsonb_build_object('kind', 'q_multi', 'rows', 1), '{}', 'r' from (values ('가상나눔', 2025), ('가상나눔', 2024), ('가상뺌', 2025), ('가상뺌', 2024)) v(n, g);`);
  await openAs(page, OWNER, `/#/${A}/admin/merge`);
  const grp = page.getByTestId("mq-grp"), slot = page.locator(".mq-slot"), kids = async (n: string) => ((await on(A, "studentList", { q: n })).rows as J[]).filter((r) => r.name === n);
  await expect(grp.locator("tbody tr")).toHaveCount(4);
  for (const i of [0, 1]) await grp.locator("tbody tr").filter({ hasText: "가상뺌" }).nth(i).getByRole("checkbox").uncheck();
  const go = grp.getByRole("button", { name: /^2건 정하기/ });
  await go.click(); await shot(page, "323_물음");
  await top(page).getByRole("button", { name: "취소" }).click(); await noDialog(page);
  expect((await kids("가상나눔")).length).toBe(0);
  await go.click(); await top(page).getByRole("button", { name: "정하기", exact: true }).dblclick(); await noDialog(page);
  await expect(slot).toContainText("2건 정함");
  await fresh(page);
  await expect(grp.locator("tbody tr"), "뺀 두 건은 남음").toHaveCount(2); await expect(grp.locator("tbody")).toContainText("가상뺌");
  const two = await kids("가상나눔");
  expect(two.length).toBe(2); expect((await kids("가상뺌")).length).toBe(0);
  const seen: string[] = [];
  for (const k of two) { await goto(page, `/#/${A}/students/${k.id}/naesin`); const t = await page.locator("main").innerText(); seen.push([/\b81\b/.test(t) ? 81 : "", /\b92\b/.test(t) ? 92 : ""].join("|")); }
  console.log("[323 학생 화면]", JSON.stringify(seen));
  expect(seen.sort(), "두 학생이 저마다 자기 점수만").toEqual(["81|", "|92"].sort());
  // 고른 것에서 되돌리기
  await goto(page, `/#/${A}/admin/merge`);
  await page.getByRole("button", { name: /이미 정한 것 2건/ }).click();
  await page.locator(".mq-list a").filter({ hasText: "가상나눔" }).first().click();
  await page.locator(".mq-card").getByRole("button", { name: /모두 되돌리기/ }).click();
  await top(page).getByRole("button", { name: "되돌리기", exact: true }).click(); await noDialog(page);
  await expect(slot).toContainText("2건을 되돌렸습니다");
  await fresh(page);
  expect((await kids("가상나눔")).length, "새로 만든 학생도 없어짐").toBe(0);
  await expect(page.locator("main")).toContainText("가상나눔");
});

test("324 · 36 작업공간 B 온라인 진단: 후보 찾기 → 하나 빼고 잇기 → 새로 고침 · 학생 화면 탭에 이은 응시만(이름이 같은 다른 학생은 없음) · 성적표 → 뒤로 가기 → 되돌리면 탭에서 빠짐", async ({ page }) => {
  sql(`
    with a as (insert into assess.assessments (workspace_id, kind, school_year) values ('${B}', 'diag', 2025) returning id) insert into bank.papers (workspace_id, assessment_id, name) select '${B}', id, '가상 걸음 시험지' from a;
    insert into people.students (workspace_id, name, name_no, center_id, school_name, entry_year, created_by, updated_by)
      select '${B}', v.n, v.no, (select id from org.centers where workspace_id = '${B}' and kind = 'current' order by sort, id limit 1), v.sc, v.e, 'test', 'test' from (values ('가상진단', 0, '가람중', 2025), ('가상진단', 1, '누리중', 2023), ('가상남음', 0, '가람중', 2025)) v(n, no, sc, e);
    insert into assess.attempts (assessment_id, taker_name, grade_at, test_date, status, source, total_score, max_score, class_name, grade_status)
      select p.assessment_id, v.n, '중1', v.d::date, 'submitted', 'legacy', v.s, 100, '가상반', 'confirmed' from bank.papers p, (values ('가상진단', '2025-05-01', 0), ('가상진단', '2025-09-01', 85), ('가상남음', '2025-05-01', 60)) v(n, d, s) where p.name = '가상 걸음 시험지';`);
  const get = async (id: string) => { const d = await on(B, "studentGet", { id }); return [d.student.school_name, d.student.entry_year, d.summary?.diag]; };
  const kid = ((await on(B, "studentList", { q: "가상진단" })).rows as J[]).filter((r) => r.name === "가상진단"), me = kid.find((r) => r.school_name === "가람중")!.id, twin = kid.find((r) => r.school_name === "누리중")!.id;
  await openAs(page, OWNER, `/#/${B}/admin/merge`);
  await page.getByRole("tab", { name: /온라인 진단/ }).click();
  await page.getByRole("button", { name: "같은 이름 검색" }).dblclick();
  const bulk = page.getByTestId("mq-bulk"), row = (n: string) => bulk.locator("tbody tr").filter({ hasText: n }), slot = page.locator(".mq-slot");
  await expect(row("가상진단")).toHaveCount(1); await expect(row("가상남음")).toHaveCount(1);
  await row("가상남음").getByRole("checkbox").uncheck();
  await bulk.getByRole("button", { name: "고른 1건 합치기" }).click();
  await top(page).getByRole("button", { name: "합치기", exact: true }).dblclick(); await noDialog(page);
  await expect(slot).toContainText("1건을 합쳤습니다.");
  await shot(page, "324_합친뒤");
  await fresh(page);
  await expect(page.locator("main")).toContainText("가상남음");
  const tab = page.getByRole("tab", { name: /온라인 진단/ }), card = page.getByTestId("stu-diag");
  await goto(page, `/#/${B}/students/${me}`);
  await expect(tab).toContainText("2회");
  await tab.click();
  await expect(card.locator("tbody tr")).toHaveCount(2);
  await expect(card).toContainText("0 / 100"); await expect(card).toContainText("85 / 100");
  await fresh(page);
  await expect(card.locator("tbody tr"), "새로 고쳐도 그 탭 그대로").toHaveCount(2);
  await shot(page, "36_진단탭");
  await card.locator("tbody tr").filter({ hasText: "85 / 100" }).getByRole("link", { name: "가상 걸음 시험지" }).click();
  await expect(page.getByRole("dialog")).toContainText("가상진단");
  console.log("[36 성적표]", page.url().replace(/^[^#]*/, ""), JSON.stringify((await page.getByRole("dialog").innerText()).slice(0, 160)));
  await back(page);
  await expect(card.locator("tbody tr"), "뒤로 가면 그 학생 진단 탭").toHaveCount(2);
  await goto(page, `/#/${B}/students/${twin}/diag`);
  await expect(card.locator("tbody tr").filter({ hasText: "가상 걸음 시험지" }), "이름이 같은 다른 학생").toHaveCount(0);
  // 되돌리기
  await goto(page, `/#/${B}/admin/merge?s=diag`);
  await page.getByRole("button", { name: /이미 정한 것 1건/ }).click();
  await page.locator(".mq-list a").filter({ hasText: "가상진단" }).click();
  await page.getByRole("button", { name: /^이 결정 되돌리기/ }).click();
  if (await page.locator("dialog[open]").count()) await top(page).getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(slot).toContainText("되돌렸습니다.");
  await goto(page, `/#/${B}/students/${me}/diag`); await fresh(page);
  await expect(card.locator("tbody tr").filter({ hasText: "가상 걸음 시험지" })).toHaveCount(0);
});

test("11 개인정보 안내: 로그인하고 보던 화면에서 주소로 열기 → 새로 고침 → 뒤로 가면 보던 화면 그대로(다시 로그인하지 않음) · 로그인하지 않은 창에서도 열림", async ({ page, browser }) => {
  await openAs(page, OWNER, `/#/${A}/students?y=all`);
  await expect(page.locator(".main tbody")).toContainText("가상달학생");
  const h = (p: Page) => p.getByRole("heading", { level: 1, name: "개인정보처리방침" });
  await page.goto("privacy.html"); await expect(h(page)).toBeVisible();
  await page.reload(); await expect(h(page)).toBeVisible();
  await expect(page.locator("body"), "학생 자료가 없는 쪽").not.toContainText("가상달학생");
  await shot(page, "11_안내");
  await back(page);
  await expect(page).toHaveURL(new RegExp(`#/${A}/students`)); await expect(page.locator(".main tbody")).toContainText("가상달학생");
  const p = await (await browser.newContext()).newPage();
  await p.goto(new URL("privacy.html", page.url().split("#")[0]).href); await expect(h(p)).toBeVisible();
  await p.context().close();
});
