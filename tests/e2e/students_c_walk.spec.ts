// 학생 메뉴 걷기 셋째 — 넣기 → 저장 → 새로 고침 뒤 그대로 → 다른 화면에 같은 값 → 고치기 → 지우기를 화면으로 끝까지. 자료는 모두 가상.
//   두 작업공간: 20 · 28 명단에서 빼기 · 다시 넣기 · 24 여러 명 등록 표에 엑셀 붙여넣기 · 25 이미 있는 학생을 입시 명단에 넣기
//   작업공간 A: 27 두 사람이 같은 학생을 고침 · 29 바뀐 내역 · 43 학생 링크 복사 · 45 다른 메뉴 표의 이름 → 요약 옆 창
//   작업공간 B: 32 입시 끝냄 · 다시 관리
// 쓰는 식: 저장이 끝나기 전에 또 누름 · 순서 바꿔 넣기 · 빈칸 · 이름이 같은 학생 둘 · 뒤로 가기.
import { execFileSync } from "node:child_process";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { calYear } from "./naesin_year";
import { back, day, fresh, goto, noDialog, OWNER, seedCourse, slow, top } from "./class_walk_kit";

test.describe.configure({ mode: "default", timeout: 150_000 });
const A = "weiz", B = "yonsei", shot = shooter("students_c_walk"), S: J = {}, AY = String(calYear + 1);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let on: (ws: string, a: string, b?: J) => Promise<J>;
const head = (page: Page) => page.locator("main .head"), toasts = (page: Page) => page.locator("#toasts");
const rows = (page: Page) => page.locator(".main table tbody tr"), find = (page: Page) => page.getByLabel("학생 검색");
const get = async (ws: string, id: string) => (await on(ws, "studentGet", { id })) as J;
const list = async (ws: string, q: string) => ((await on(ws, "studentList", { q })).rows as J[]).filter((r) => r.name.startsWith(q));
const box = (page: Page) => page.getByLabel("명단에서 뺀 학생도 보기");

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(150_000); // 준비에도 걸음과 같은 시간(가상 자료를 하나씩 저장함)
  await resetDb();
  sql("update core.workspace_areas set ready = true where area in ('admission', 'daily', 'students')");
  const rq = await playwright.request.newContext(), tk = await token(rq, OWNER, "원장");
  on = (ws, a, b = {}) => apiCall(rq, a, b, tk, ws);
  const cs = (await on(A, "me")).centers as J[];
  for (const ws of [A, B]) {
    S[ws] = cs.find((c) => c.workspace_id === ws)!;
    for (const [k, name, school] of [["첫", "가상겹침", "가상첫중"], ["둘", "가상겹침", "가상둘중"], ["다른", "가상다른", "가상첫중"]]) S[ws + k] = (await on(ws, "studentSave", { name, center_id: S[ws].id, school_name: school, memo: "처음 메모" })).id;
  }
});
test.afterAll(() => sql("update core.workspace_areas set ready = false where area = 'admission'"));

for (const ws of [A, B]) {
  const W = ws === A ? "작업공간 A" : "작업공간 B";

  test(`20 · 28 ${W} 명단에서 빼기: 취소 → 이름이 같은 둘 가운데 하나만 빠짐 · 두 번 누름 · 새로 고침 → 뺀 학생도 보기 → 뒤로 가기 → 다시 넣기`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/students?y=all`);
    await find(page).fill("가상겹침");
    await expect(rows(page)).toHaveCount(2);
    await rows(page).filter({ hasText: "가상둘중" }).getByRole("link").first().click();
    await expect(page).toHaveURL(new RegExp(`/students/${S[ws + "둘"]}`));
    const out = head(page).getByRole("button", { name: "명단에서 빼기", exact: true });
    await out.click();
    await top(page).getByRole("button", { name: "취소" }).click(); await noDialog(page);
    expect((await get(ws, S[ws + "둘"])).student.status, "취소하면 그대로").toBe("active");
    const q = await slow(page, "studentArchive");
    await out.click();
    await top(page).getByRole("button", { name: "명단에서 빼기", exact: true }).dblclick();
    await noDialog(page);
    await expect(head(page)).toContainText("명단에서 뺌");
    expect(q.sent.length, "두 번 눌러도 한 번 보냄").toBe(1);
    q.off();
    await fresh(page);
    await expect(head(page)).toContainText("명단에서 뺌");
    await back(page); // 목록으로
    if (!await find(page).count()) await goto(page, `/#/${ws}/students?y=all`);
    await goto(page, `/#/${ws}/students?y=all`);
    await fresh(page);
    await find(page).fill("가상겹침");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page)).toContainText("가상첫중");
    await box(page).check();
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).filter({ hasText: "가상둘중" })).toContainText("명단에서 뺌");
    await expect(rows(page).filter({ hasText: "가상첫중" })).not.toContainText("명단에서 뺌");
    await shot(page, `20_${ws === A ? "A" : "B"}_뺀학생도`);
    await rows(page).filter({ hasText: "가상둘중" }).getByRole("link").first().click();
    await expect(page).toHaveURL(new RegExp(`/students/${S[ws + "둘"]}`));
    await back(page);
    await expect(box(page), "뒤로 가도 켜 둔 그대로").toBeChecked();
    await page.goForward();
    await head(page).getByRole("button", { name: "명단에 다시 넣기" }).click();
    if (await page.locator("dialog[open]").count()) await top(page).locator(".btn.pri").click();
    await expect(head(page)).not.toContainText("명단에서 뺌");
    await goto(page, `/#/${ws}/students?y=all`);
    await fresh(page);
    if (await box(page).isChecked()) await box(page).uncheck();
    await find(page).fill("가상겹침");
    await expect(rows(page)).toHaveCount(2);
    const g = (await get(ws, S[ws + "둘"])).student;
    expect([g.school_name, g.memo, g.status], "빼기 전 값 그대로").toEqual(["가상둘중", "처음 메모", "active"]);
  });

  test(`24 ${W} 여러 명 등록 표에 붙여넣기: 빈 줄 · 이름이 같은 두 줄 · 붙인 칸 고치기 · 이미 있는 학생은 물음 → 새로 고침 · 목록 → 다시 붙이면 새로 만들지 않음`, async ({ page }) => {
    const n = ws === A ? "가상붙임" : "가상부침", open = async () => {
      await goto(page, `/#/${ws}/students`);
      await page.getByRole("button", { name: "+ 학생 등록" }).first().click();
      const d = page.getByRole("dialog", { name: "학생 등록" });
      await d.getByRole("tab", { name: "여러 명" }).click();
      return d;
    };
    const paste = (l: Locator, t: string) => l.evaluate((el, x) => { const d = new DataTransfer(); d.setData("text/plain", x); (el as HTMLElement).focus(); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }, t);
    await openAs(page, OWNER, `/#/${ws}/students`);
    let d = await open();
    if (await d.getByLabel("모두 이 센터로").count()) await d.getByLabel("모두 이 센터로").selectOption(String(S[ws].id)); // 센터부터
    await d.getByRole("button", { name: "등록", exact: true }).click();
    await expect(d, "빈 표").toContainText("이름을 한 명 이상 입력하세요");
    await paste(d.getByLabel("1번째 줄 이름"), [`${n}가\t가상첫중\t중1`, "", `${n}나\t가상첫중\t중2`, `${n}나\t가상둘중\t중2`, "가상겹침\t가상첫중\t중1"].join("\r\n"));
    const names = async () => await d.getByLabel(/번째 줄 이름$/).evaluateAll((L) => L.map((x) => (x as HTMLInputElement).value));
    console.log(`[24 ${ws} 붙인 뒤]`, JSON.stringify(await names()));
    expect((await names()).filter(Boolean)).toEqual([`${n}가`, `${n}나`, `${n}나`, "가상겹침"]);
    const at = (await names()).indexOf(`${n}가`) + 1;
    await d.getByLabel(`${at}번째 줄 학교`).fill("가상고친중"); // 붙인 칸을 손으로 고침
    await shot(page, `24_${ws === A ? "A" : "B"}_붙인뒤`);
    const q = await slow(page, "studentBulkSave", 900), go = d.getByRole("button", { name: /^등록( 중…)?$/ });
    await go.dblclick(); // 저장이 끝나기 전에 또
    await expect(d).toContainText("같은 학생으로 보입니다", { timeout: 15_000 });
    expect(q.sent.length).toBe(1);
    q.off();
    console.log(`[24 ${ws} 물음]`, JSON.stringify((await d.innerText()).slice(0, 900)));
    expect((await list(ws, "가상겹침")).length, "고르기 전에는 만들지 않음").toBe(2);
    await d.getByRole("button", { name: "등록", exact: true }).click();
    await expect(d).toContainText("어떻게 할지 먼저 고르세요");
    for (const r of await d.getByLabel("이미 있는 학생으로(새로 만들지 않음)").all()) await r.check();
    await shot(page, `24_${ws === A ? "A" : "B"}_물음`);
    await d.getByRole("button", { name: "등록", exact: true }).click();
    await expect(d).toHaveCount(0, { timeout: 15_000 });
    await goto(page, `/#/${ws}/students?y=all`);
    await fresh(page);
    await find(page).fill(n);
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).filter({ hasText: `${n}가` })).toContainText("가상고친중");
    for (const s of ["가상첫중", "가상둘중"]) await expect(rows(page).filter({ hasText: `${n}나` }).filter({ hasText: s })).toHaveCount(1);
    expect((await list(ws, "가상겹침")).length).toBe(2);
    // 같은 표를 다시 붙여도 모두 물어 두 벌이 되지 않음
    d = await open();
    if (await d.getByLabel("모두 이 센터로").count()) await d.getByLabel("모두 이 센터로").selectOption(String(S[ws].id));
    await paste(d.getByLabel("1번째 줄 이름"), [`${n}가\t가상고친중\t중1`, `${n}나\t가상둘중\t중2`].join("\n"));
    await d.getByRole("button", { name: "등록", exact: true }).click();
    await expect(d.getByText("같은 학생으로 보입니다")).toHaveCount(2, { timeout: 15_000 });
    for (const r of await d.getByLabel("빼기", { exact: true }).all()) await r.check();
    await d.getByRole("button", { name: "등록", exact: true }).click();
    console.log(`[24 ${ws} 모두 빼기]`, JSON.stringify((await d.innerText().catch(() => "")).slice(-200)));
    await page.keyboard.press("Escape");
    if (await page.locator("dialog[open]").count()) await top(page).getByRole("button", { name: /버리고|닫기|나가기/ }).first().click().catch(() => null);
    expect((await list(ws, n)).length).toBe(3);
  });

  test(`25 ${W} 이미 있는 학생을 입시 명단에: 안 고름 · 이름이 같은 둘 가운데 고름 · 두 번 누름 → 새로 고침 · 학생 화면 → 또 넣으면 까닭`, async ({ page }) => {
    await openAs(page, OWNER, `/#/${ws}/apply?y=all`);
    const open = async () => {
      await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
      const d = page.getByRole("dialog", { name: "학생 등록" });
      await d.getByRole("tab", { name: "입시 명단에 넣기" }).click();
      return d;
    };
    const d = await open(), put = d.locator("[data-act=reg-pick-save]");
    await expect(put, "고르기 전에는 못 누름").toBeDisabled();
    await d.getByLabel("입시 학년도").selectOption(AY); // 학년도부터
    await d.getByLabel("학생 검색").fill("없는이름"); await expect(d).toContainText("찾는 학생이 없습니다");
    await d.getByLabel("학생 검색").fill("가상겹침");
    await expect(d.getByRole("radio", { name: /가상겹침/ })).toHaveCount(2);
    await d.getByRole("radio", { name: /가상겹침.*가상첫중/ }).check();
    await d.getByRole("radio", { name: /가상겹침.*가상둘중/ }).check(); // 바꿔 고름
    await expect(d.getByLabel("입시 학년도"), "고른 학년도 그대로").toHaveValue(AY);
    await shot(page, `25_${ws === A ? "A" : "B"}_고름`);
    const q = await slow(page, "studentBulkSave");
    await put.dblclick();
    await noDialog(page);
    await expect(toasts(page)).toContainText("입시 명단에 넣었습니다");
    expect(q.sent.length).toBe(1);
    q.off();
    await fresh(page);
    const mine = rows(page).filter({ hasText: "가상겹침" });
    await expect(mine).toHaveCount(1);
    await expect(mine).toContainText("가상둘중");
    await goto(page, `/#/${ws}/students/${S[ws + "둘"]}`);
    await expect(page.locator("main")).toContainText(AY);
    await goto(page, `/#/${ws}/students/${S[ws + "첫"]}`);
    await expect(page.locator("main .head")).toContainText("가상첫중");
    await expect(page.locator("main"), "이름이 같은 다른 학생은 그대로").not.toContainText(`${AY}학년도`);
    await goto(page, `/#/${ws}/apply?y=all`);
    const e = await open();
    await e.getByLabel("학생 검색").fill("가상겹침"); await e.getByRole("radio", { name: /가상겹침.*가상둘중/ }).check(); await e.getByLabel("입시 학년도").selectOption(AY);
    await e.locator("[data-act=reg-pick-save]").click();
    await expect(e.getByRole("status").filter({ hasText: "이미" })).toContainText(`${AY}학년도 입시 명단에 있는 학생`);
    expect(((await on(ws, "admList", { school_year: Number(AY), include_done: true })).rows as J[]).filter((r) => r.name === "가상겹침").length).toBe(1);
  });
}

test("27 작업공간 A 두 선생님이 같은 학생을 고침(창 둘): 늦은 쪽은 덮지 않고 고르게 함 · 내가 고친 칸만 → 두 창 새로 고침 → 다른 분 내용으로", async ({ page, browser }) => {
  const id = S[A + "다른"], url = `/#/${A}/students/${id}`, p2 = await (await browser.newContext()).newPage();
  await openAs(page, OWNER, url); await openAs(p2, OWNER, url);
  const D = (p: Page) => p.getByRole("dialog", { name: "학생 정보 고치기" });
  const open = async (p: Page) => { await p.locator("main .head").getByRole("button", { name: "정보 고치기" }).click(); await expect(D(p)).toBeVisible(); };
  const put = (p: Page) => D(p).getByRole("button", { name: "저장", exact: true }).click();
  const school = (p: Page) => D(p).locator('input[name="school_name"]'), memo = (p: Page) => D(p).locator('textarea[name="memo"]'), box = D(page).getByTestId("stu-conflict");
  await open(page); await open(p2);
  await memo(p2).fill("둘째 선생님 메모"); await put(p2); await expect(D(p2)).toHaveCount(0);
  await school(page).fill("가상늦은중"); await put(page);
  await expect(box).toContainText("다른 분이 바꾼 칸 — 메모");
  await expect(box).toContainText("내가 고친 칸 — 학교: 가상늦은중");
  expect((await get(A, id)).student.school_name).toBe("가상첫중");
  await shot(page, "27_고르기");
  await box.getByRole("button", { name: "내가 고친 칸만 내 내용으로" }).click();
  await expect(D(page)).toHaveCount(0);
  for (const p of [page, p2]) { await fresh(p); await expect(p.getByTestId("stu-info")).toContainText("가상늦은중"); await expect(p.getByTestId("stu-info")).toContainText("둘째 선생님 메모"); }
  // 같은 칸을 둘이 고침 → 다른 분 내용으로 → 다시 고쳐 저장
  await open(page); await open(p2);
  await memo(page).fill("첫째 것"); await put(page); await expect(D(page)).toHaveCount(0);
  await memo(p2).fill("둘째 것"); await put(p2);
  const b2 = D(p2).getByTestId("stu-conflict");
  await expect(b2).toBeVisible();
  await b2.getByRole("button", { name: "다른 분 내용으로 (내 것 버림)" }).click();
  await expect(memo(p2)).toHaveValue("첫째 것");
  await memo(p2).fill(""); await put(p2); await expect(D(p2)).toHaveCount(0); // 비우기
  await fresh(page);
  await expect(page.getByTestId("stu-info")).not.toContainText("첫째 것");
  expect((await get(A, id)).student.memo).toBe("");
  await p2.context().close();
});

test("29 작업공간 A 바뀐 내역: 고친 차례대로 앞 → 뒤 · 이름이 같은 다른 학생 것은 없음 · 반에 넣은 일은 '실전특강' 거르기 · 새로 고침", async ({ page }) => {
  const id = S[A + "첫"];
  await on(A, "classSetup", { kind: "course", name: "가상내역과정" });
  const course = ((await on(A, "classMeta")).courses as J[]).find((c) => c.name === "가상내역과정")!.id;
  await on(A, "classSetup", { kind: "term", course_id: course, name: "가상학기", starts_on: day(-30), ends_on: day(60) });
  await on(A, "classSetup", { kind: "class", course_id: course, name: "가상1반" });
  const cls = ((await on(A, "classMeta")).classes as J[]).find((c) => c.name === "가상1반" && c.course_id === course)!.id;
  await on(A, "rosterAdd", { course_id: course, student_ids: [id] });
  await on(A, "rosterSave", { course_id: course, student_id: id, field: "class_id", value: cls });
  await on(A, "studentSave", { ...(await get(A, S[A + "둘"])).student, memo: "남의 메모" });
  await openAs(page, OWNER, `/#/${A}/students/${id}`);
  const edit = async (m: string) => {
    await head(page).getByRole("button", { name: "정보 고치기" }).click();
    await top(page).locator('textarea[name="memo"]').fill(m); await top(page).getByRole("button", { name: "저장", exact: true }).click(); await noDialog(page);
  };
  await edit("가상 둘째 메모"); await edit(""); // 쓰고 이어서 비움
  await fresh(page);
  await head(page).getByRole("button", { name: "바뀐 내역" }).click();
  const d = page.getByRole("dialog", { name: "바뀐 내역" }), tr = d.locator("tbody tr"), seg = d.getByRole("group", { name: "바뀐 내역 거르기" });
  await expect(tr.filter({ hasText: "처음 메모 → 가상 둘째 메모" })).toHaveCount(1);
  console.log("[29]", JSON.stringify(await seg.getByRole("button").allInnerTexts()), JSON.stringify(await tr.allInnerTexts()));
  await expect(d).not.toContainText("남의 메모");
  await expect(tr.filter({ hasText: /가상 둘째 메모 → / })).toHaveCount(1);
  const all = await tr.count();
  await shot(page, "29_모두");
  await seg.getByRole("button", { name: "실전특강" }).click();
  await expect(d).toContainText("가상1반"); await expect(d).not.toContainText("둘째 메모");
  const c = await tr.count();
  await seg.getByRole("button", { name: "학생 정보" }).click();
  await expect(d).toContainText("둘째 메모"); await expect(d).not.toContainText("가상1반");
  expect(c + await tr.count(), "두 거르기를 더하면 전체").toBe(all);
  await page.keyboard.press("Escape"); await noDialog(page);
  await expect(page).toHaveURL(new RegExp(`/students/${id}`));
});

test("32 작업공간 B 입시 끝냄 · 다시 관리: 취소 → 끝냄 두 번 누름 → 새로 고침 · 지원·합격 목록에서 빠짐 · '끝낸 학생도 보기' → 뒤로 가기 → 다시 관리", async ({ page }) => {
  const id = S[B + "다른"];
  await openAs(page, OWNER, `/#/${B}/students/${id}`);
  const card = page.getByTestId("stu-foreign-reg"), reg = page.getByRole("dialog", { name: "입시 등록" }), ay = Number(AY);
  await card.getByRole("button", { name: "입시 등록", exact: true }).click();
  await reg.getByLabel("외고·국제고 입시 학년도").selectOption(AY);
  await reg.getByLabel("담당 선생님").fill("가상담당");
  const q0 = await slow(page, "studentBulkSave");
  await reg.getByRole("button", { name: /^(입시 )?등록/ }).last().dblclick();
  await expect(reg).toHaveCount(0);
  expect(q0.sent.length).toBe(1); q0.off();
  await fresh(page);
  await expect(card).toContainText(`입시 ${AY}학년도`); await expect(card).toContainText("관리 중");
  const row = rows(page).filter({ hasText: "가상다른" }), apply = async () => { await goto(page, `/#/${B}/apply?y=all`); await fresh(page); };
  await apply(); await expect(row).toHaveCount(1); await expect(row).toContainText("가상담당");
  await goto(page, `/#/${B}/students/${id}`);
  await card.getByRole("button", { name: "끝냄", exact: true }).click();
  await top(page).getByRole("button", { name: "취소" }).click(); await noDialog(page);
  await expect(card).toContainText("관리 중");
  const q = await slow(page, "studentTrackSave");
  await card.getByRole("button", { name: "끝냄", exact: true }).click();
  await top(page).getByRole("button", { name: "끝내기" }).dblclick(); await noDialog(page);
  await expect(card.getByRole("button", { name: "다시 관리" })).toBeVisible();
  expect(q.sent.length).toBe(1); q.off();
  await fresh(page);
  await expect(card.getByRole("button", { name: "다시 관리" })).toBeVisible();
  await apply(); await expect(row).toHaveCount(0);
  const seen = page.getByLabel(/끝낸 학생도 보기/);
  await seen.check(); await expect(row).toHaveCount(1); await expect(row).toContainText("가상담당");
  await shot(page, "32_끝낸학생도");
  await seen.uncheck(); await expect(row).toHaveCount(0);
  await goto(page, `/#/${B}/students/${id}`);
  await card.getByRole("button", { name: "다시 관리" }).click();
  await expect(card.getByRole("button", { name: "끝냄", exact: true })).toBeVisible();
  await apply(); await expect(row).toHaveCount(1); await expect(row, "넣은 담당 그대로").toContainText("가상담당");
  expect(((await on(B, "admList", { school_year: ay, include_done: true })).rows as J[]).filter((r) => r.name === "가상다른").length).toBe(1);
});

test("43 작업공간 A 학생 링크 복사: 이름이 같은 두 학생의 주소가 다름 · 로그인 없는 창에서 그 학생 화면 · 다시 복사해도 같은 주소 → 입시를 끝내면 닫힘", async ({ page, browser }) => {
  for (const k of ["첫", "둘"]) await on(A, "studentTrackSave", { student_id: S[A + k], school_year: Number(AY), adm_work: "manage" }).catch(() => null); // 25 가 둘째를 이미 넣었으면 그대로
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] }; w.__copied = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__copied.push(t); return Promise.resolve(); } } });
  });
  await openAs(page, OWNER, `/#/${A}/students/${S[A + "첫"]}/apply`);
  const copy = async (k: string) => {
    await goto(page, `/#/${A}/students/${S[A + k]}/apply`);
    const n = await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied.length);
    await page.getByRole("button", { name: "학생 링크 복사" }).first().click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __copied: string[] }).__copied.length)).toBeGreaterThan(n);
    return (await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).at(-1)!;
  };
  const a = await copy("첫"), b = await copy("둘"), a2 = await copy("첫");
  expect(a).not.toBe(b); expect(a2, "다시 복사해도 앞 주소가 살아 있음(같은 주소)").toBe(a);
  await shot(page, "43_복사");
  for (const [url, mine, other] of [[a, "가상첫중", "가상둘중"], [b, "가상둘중", "가상첫중"]]) {
    const cx = await browser.newContext(), p = await cx.newPage();
    await prepare(p); await p.goto(url);
    await expect(p.locator("body")).toContainText("가상겹침", { timeout: 20_000 });
    const t = await p.locator("body").innerText();
    console.log("[43]", mine, JSON.stringify(t.slice(0, 160)));
    expect(t).not.toContain(other);
    await p.reload(); await expect(p.locator("body")).toContainText("가상겹침", { timeout: 20_000 });
    if (mine === "가상첫중") await shot(p, "43_학생화면");
    await cx.close();
  }
  const t = ((await get(A, S[A + "첫"])).tracks.sci_regs as J[]).find((x) => String(x.school_year) === AY)!;
  await on(A, "studentTrackSave", { student_id: S[A + "첫"], school_year: Number(AY), status: "done", ver: t.ver });
  const cx = await browser.newContext(), p = await cx.newPage();
  await prepare(p); await p.goto(a);
  await expect(p.locator("body")).toContainText(/닫힌|닫혔|열 수 없|선생님/, { timeout: 20_000 });
  await expect(p.locator("body")).not.toContainText("가상겹침");
  console.log("[43 끝낸 뒤]", JSON.stringify((await p.locator("body").innerText()).slice(0, 200)));
  await cx.close();
});

test("45 작업공간 A 다른 메뉴 표의 이름 → 요약 옆 창: 이름이 같은 두 줄이 저마다 그 학생 · 빨리 이어 누름 · Esc 뒤 표 그대로 → 학생 화면 → 뒤로 가기", async ({ page }) => {
  // 작업공간 A 에서 두 사람이 한 표에 나란히 있는 다른 메뉴 = 실전특강 명단
  const o = await seedCourse((a, b = {}) => on(A, a, b), { name: "가상옆창", classes: ["가1반"], subjects: [["대수", "수학"]] });
  for (const k of ["첫", "둘"]) { await on(A, "rosterAdd", { course_id: o.course, student_ids: [S[A + k]] }); await on(A, "rosterSave", { course_id: o.course, student_id: S[A + k], field: "class_id", value: o.cls["가1반"] }); }
  await openAs(page, OWNER, `/#/${A}/class/${o.term}/roster`);
  const L = page.locator(".main a[data-sheet]").filter({ hasText: "가상겹침" }), url = page.url(), sh = page.locator("dialog[open]");
  await expect(L).toHaveCount(2);
  for (const k of ["첫", "둘"]) {
    await page.locator(`.main a[data-sheet="${S[A + k]}"]`).first().click();
    await expect(sh.getByTestId("stu-sheet")).toBeVisible();
    await expect(sh).toContainText(k === "첫" ? "가상첫중" : "가상둘중");
    expect(page.url()).toBe(url);
    if (k === "둘") await shot(page, "45_옆창");
    await page.keyboard.press("Escape"); await noDialog(page);
  }
  // 앞 답이 오기 전에 다른 이름을 누름 → 늦게 누른 학생만
  const q = await slow(page, "studentGet", 900);
  await page.locator(`.main a[data-sheet="${S[A + "첫"]}"]`).first().click();
  await page.locator(`.main a[data-sheet="${S[A + "둘"]}"]`).first().click();
  await expect(sh.getByTestId("stu-sheet")).toHaveCount(1, { timeout: 10_000 });
  await page.waitForTimeout(1200);
  await expect(sh).toHaveCount(1); await expect(sh).toContainText("가상둘중");
  q.off();
  await sh.getByRole("link", { name: "학생 화면 열기" }).click();
  await expect(page).toHaveURL(new RegExp(`/${A}/(students|class)/${S[A + "둘"]}`));
  await expect(head(page)).toContainText("가상둘중");
  await back(page);
  expect(page.url()).toBe(url);
  await expect(L).toHaveCount(2);
});
