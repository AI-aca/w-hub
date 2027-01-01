// 화면에 보이는 줄과 단추가 쓰는 줄이 같은가(할 일 65번의 같은 꼴): 검색 · 반을 바꿔도 이미 고른 학생이 맨 위에 남음(학생 넣기 · 리포트 만들기) · 입시 명단에 넣기는 고른 학생 이름이 단추 옆에 ·
//   거른 것과 상관없이 모두에 미치는 삭제 · 만들기는 묻는 글에 그렇게 적음 · 계정 권한의 닫은 센터는 '(닫음)'으로 보여 끌 수 있음. 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, test, type Page } from "@playwright/test";
import { pickedFirst } from "../../web/src/areas/class/picked_first";
import { call as callAs, type J, OWNER, seedBase, seedNormal, sql, token } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
const S: J = {}, KIDS = ["가상고름가", "가상고름나", "가상고름다"];
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const call = async (rq: APIRequestContext, action: string, body: J = {}): Promise<J> => await callAs(rq, S.owner, action, body, S.wsA);
async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await page.goto(`/#/${path}`);
  await expect(page.locator(".main h1").first()).toBeVisible();
}
const photo = async (page: Page, name: string) => { await prPhoto(page, 0, `${name}_1707`); await prPhoto(page, 0, `${name}_1280`, 1280); };
/** 눌러서 나가는 첫 요청의 몸 */
const sent = (page: Page, action: string) => page.waitForRequest((r) => r.method() === "POST" && (r.postData() ?? "").includes(`"action":"${action}"`)).then((r) => JSON.parse(r.postData()!) as J);

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me), { owner });
  sql(`update core.workspace_areas set ready = true where workspace_id = '${S.wsA}' and area in ('class', 'scores_weekly', 'students', 'admission')`);
  await call(request, "classSetup", { kind: "course", name: "가상 고름과정" });
  const c = S.course = (await call(request, "classMeta")).courses.find((x: J) => x.name === "가상 고름과정").id;
  await call(request, "classSetup", { kind: "term", course_id: c, name: "가상 고름학기", starts_on: plus(-20), ends_on: plus(60) });
  for (const [name, category] of [["대수", "수학"], ["기하", "수학"]]) await call(request, "classSetup", { kind: "subject", course_id: c, name, category });
  for (const name of ["고름1반", "고름2반"]) await call(request, "classSetup", { kind: "class", course_id: c, name });
  const m = await call(request, "classMeta"), id = (k: string, n: string) => m[k].find((x: J) => x.course_id === c && x.name === n).id;
  Object.assign(S, { term: id("terms", "가상 고름학기"), k1: id("classes", "고름1반"), k2: id("classes", "고름2반"), s1: id("subjects", "대수"), s2: id("subjects", "기하") });
  for (const [i, name] of KIDS.entries()) {
    const sid = (await call(request, "studentSave", { name, center_id: S.cA, school_name: "가상중" })).id; S[name] = sid;
    await call(request, "rosterAdd", { course_id: c, student_ids: [sid] });
    await call(request, "rosterSave", { course_id: c, student_id: sid, field: "class_id", value: i < 2 ? S.k1 : S.k2 });
  }
  for (const name of ["가상새학생하나", "가상새학생둘", "가상새학생셋"]) S[name] = (await call(request, "studentSave", { name, center_id: S.cA, school_name: "가상중" })).id;
  const cells = [S.k1, S.k2].map((class_id) => ({ class_id, subject_id: S.s1, staff_id: null }));
  await call(request, "slotSave", { term_id: S.term, weekday: 6, start_t: "10:00", end_t: "12:00", cells });
  await call(request, "sessionSave", { term_id: S.term, on_date: plus(-3), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells });
  const w = (await call(request, "classTerm", { term_id: S.term })).weeks.find((x: J) => x.category === "수학").id;
  for (const class_id of [S.k1, S.k2]) for (const subject_id of [S.s1, S.s2]) await call(request, "currSave", { term_id: S.term, week_id: w, subject_id, class_id, content: "가상 진도", ver: 0 });
});

test("셈: 고른 학생은 맨 위에 남고, 이번에도 맞으면 새 줄로 한 번만", () => {
  const was = [{ id: "a", v: 1 }, { id: "b", v: 1 }, { id: "c", v: 1 }], on = (x: { id: string }) => x.id === "a" || x.id === "c";
  expect(pickedFirst(was, [{ id: "c", v: 2 }, { id: "d", v: 2 }], on)).toEqual([{ id: "a", v: 1 }, { id: "c", v: 2 }, { id: "d", v: 2 }]);
  expect(pickedFirst(was, [], on).map((x) => x.id)).toEqual(["a", "c"]);
  expect(pickedFirst([], was, on).map((x) => x.id), "고른 학생이 앞 목록에 없으면 차례 그대로").toEqual(["a", "b", "c"]);
  expect(pickedFirst(was, was, () => false)).toEqual(was);
});

test("학생 넣기: 검색을 바꿔도 체크한 학생이 맨 위에 남고, 보이는 대로 들어감", async ({ page }) => {
  await open(page, `${S.wsA}/class/${S.term}/roster`);
  await page.getByRole("button", { name: "+ 학생 넣기" }).click();
  const d = page.getByRole("dialog", { name: "학생 넣기" }), names = d.locator("label.item"), find = async (q: string) => { await d.getByLabel("학생 검색").fill(q); await d.getByRole("button", { name: "검색", exact: true }).click(); };
  await find("가상새학생하나"); await expect(names).toHaveCount(1);
  await names.first().getByRole("checkbox").check();
  await find("가상새학생둘");
  await expect(names).toHaveText([/가상새학생하나/, /가상새학생둘/]);
  await expect(names.nth(0).getByRole("checkbox")).toBeChecked();
  await names.nth(1).getByRole("checkbox").check();
  await find("가상없는이름");
  await expect(names).toHaveText([/가상새학생하나/, /가상새학생둘/]);
  await expect(d.getByTestId("add-none")).toHaveText("찾는 학생이 없습니다. 위는 이미 고른 학생입니다.");
  await names.nth(0).getByRole("checkbox").uncheck();
  await find("가상새학생셋"); // 체크를 끈 학생은 다시 찾을 때 빠진다
  await expect(names).toHaveText([/가상새학생둘/, /가상새학생셋/]);
  await expect(d.getByText("1명 고름")).toBeVisible();
  await names.nth(1).getByRole("checkbox").check();
  await photo(page, "1_학생넣기");
  const q = sent(page, "rosterAdd");
  await d.getByRole("button", { name: "넣기", exact: true }).click();
  expect((await q).student_ids.sort()).toEqual([S.가상새학생둘, S.가상새학생셋].sort());
  await expect(d).toHaveCount(0);
});

test("리포트 만들기 · 학생: 반과 이름으로 추려도 체크한 학생이 맨 위에 남고, 보이는 대로 저장됨", async ({ page }) => {
  await open(page, `${S.wsA}/class/${S.term}/report`);
  await page.getByRole("button", { name: "리포트 만들기" }).click();
  const d = page.getByRole("dialog", { name: "리포트 만들기" }), names = d.locator(".picks.kids label");
  await d.getByRole("radio", { name: "학생", exact: true }).check();
  await d.getByLabel("반으로 추리기").selectOption({ label: "고름1반" });
  await expect(names).toHaveText([/가상고름가/, /가상고름나/]);
  await names.filter({ hasText: "가상고름가" }).getByRole("checkbox").check();
  await d.getByLabel("반으로 추리기").selectOption({ label: "고름2반" });
  await expect(names).toHaveText([/가상고름가/, /가상고름다/]);
  await names.filter({ hasText: "가상고름다" }).getByRole("checkbox").check();
  await d.getByLabel("학생 이름 검색").fill("없는이름");
  await expect(names).toHaveText([/가상고름가/, /가상고름다/]);
  await expect(d.getByText("찾는 학생이 없습니다.")).toBeVisible();
  await d.getByLabel("학생 이름 검색").fill("");
  await photo(page, "2_리포트만들기");
  const q = sent(page, "reportSetSave");
  await d.getByRole("button", { name: "만들기", exact: true }).click();
  expect((await q).student_ids.sort()).toEqual([S.가상고름가, S.가상고름다].sort());
  await expect(d).toHaveCount(0);
});

test("입시 명단에 넣기: 검색을 바꿔도 누구를 넣는지 단추 옆에 적힘", async ({ page }) => {
  await open(page, `${S.wsA}/apply`);
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const d = page.getByRole("dialog", { name: "학생 등록" }), who = d.getByTestId("pick-who");
  await d.getByRole("tab", { name: "입시 명단에 넣기" }).click();
  await expect(who).toHaveCount(0);
  await d.getByLabel("입시 학년도").selectOption({ index: 1 });
  await d.getByLabel("학생 검색").fill("가상고름가");
  await d.getByRole("radio").first().check();
  await expect(who).toHaveText("고른 학생: 가상고름가");
  await d.getByLabel("학생 검색").fill("가상고름나");
  await expect(d.getByRole("radio")).toHaveCount(1);
  await expect(who, "목록에 안 보여도 이름이 남음").toHaveText("고른 학생: 가상고름가");
  await photo(page, "3_입시명단에넣기");
  const q = sent(page, "studentBulkSave");
  await d.locator("[data-act=reg-pick-save]").click();
  expect((await q).rows.map((x: J) => x.existing_id)).toEqual([S.가상고름가]);
});

test("묻는 글: 주차 · 시간대 · 회차 삭제와 여러 주 만들기는 거른 것과 상관없이 모두라고 적음 · 관리 대상은 [처리할 것 복사]", async ({ page }) => {
  test.setTimeout(120_000); // 창 다섯을 열고 사진까지
  await open(page, `${S.wsA}/class/${S.term}/math`);
  await page.getByRole("button", { name: "1주차 이름 바꾸기 · 삭제" }).click();
  await page.getByRole("dialog", { name: "주차 이름 바꾸기" }).getByRole("button", { name: "삭제", exact: true }).click();
  const week = page.getByRole("dialog", { name: "주차 삭제" });
  await expect(week).toContainText("그 주 진도 4칸을 모두 삭제할까요? 화면에서 고른 반 · 과목과 상관없이 이 주차의 모든 반 · 과목 진도가 삭제됩니다.");
  await photo(page, "4_주차삭제");
  await week.getByRole("button", { name: "취소" }).click();
  await page.getByRole("dialog", { name: "주차 이름 바꾸기" }).getByRole("button", { name: "취소" }).click();
  for (const [at, title, name] of [["summary", "시간대 삭제", "5_시간대삭제"], ["detail", "회차 삭제", "6_회차삭제"]]) {
    await page.goto(`/#/${S.wsA}/class/${S.term}/${at}`);
    if (at === "detail") await page.getByLabel("반", { exact: true }).selectOption({ label: "고름1반" });
    await page.getByRole("button", { name: /(시간|날짜·시간) 고치기$/ }).first().click();
    await page.getByRole("dialog", { name: /고치기$/ }).getByRole("button", { name: "삭제", exact: true }).click();
    const d = page.getByRole("dialog", { name: title });
    await expect(d).toContainText("줄과 반 칸 2개를 삭제할까요? 화면에서 고른 반과 상관없이 이 줄의 모든 반 칸이 삭제됩니다.");
    await photo(page, name);
    await d.getByRole("button", { name: "취소" }).click();
    await page.getByRole("dialog", { name: /고치기$/ }).getByRole("button", { name: "취소" }).click();
  }
  await page.getByRole("button", { name: "여러 주 수업 한꺼번에 만들기" }).click();
  const b = page.getByRole("dialog", { name: "여러 주 수업 한꺼번에 만들기" });
  await expect(b).toContainText("화면에서 고른 요일 · 반과 상관없이 모든 요일 · 모든 반의 수업을 만듭니다(숨긴 반은 빼고).");
  await photo(page, "7_여러주만들기");
  await b.getByRole("button", { name: "취소" }).click();
  await page.goto(`/#/${S.wsA}/class/${S.term}/care`);
  await expect(page.locator(".head").getByRole("button", { name: "처리할 것 복사" })).toBeVisible();
  await photo(page, "8_관리대상");
});

test("계정 권한: 닫은 센터는 골라져 있던 계정에만 '(닫음)'으로 보이고, 끄고 저장하면 그 센터만 빠짐 · 마지막 하나는 꺼지지 않음", async ({ page, request }) => {
  await call(request, "centerSave", { name: "가상닫을센터" }); await call(request, "centerSave", { name: "가상열린센터" });
  const list = (await call(request, "userList")).centers as J[], cen = (n: string) => list.find((x) => x.name === n)!.id as number, shut = cen("가상닫을센터"), on = cen("가상열린센터");
  for (const [email, name, ids] of [["pk1@test.kr", "가상닫힌샘", [shut, on]], ["pk2@test.kr", "가상열린샘", [on]]] as [string, string, number[]][]) {
    await token(request, email);
    await call(request, "userSave", { email, name, status: "approved", memberships: [{ workspace_id: S.wsA, area: "students", role: "viewer", center_ids: ids }] });
  }
  await call(request, "centerSave", { id: shut, name: "가상닫을센터", active: false });
  await open(page, `${S.wsA}/admin/users`);
  const d = page.getByRole("dialog", { name: "계정 고치기" }), cens = d.locator(`.perm-ws[data-ws="${S.wsA}"] .perm-row[data-area="students"] .cens`);
  await page.getByRole("button", { name: "가상열린샘 고치기" }).click();
  await expect(cens.getByRole("button", { name: "가상열린센터" })).toBeVisible();
  await expect(cens.getByRole("button", { name: /가상닫을센터/ }), "고른 적 없는 닫은 센터는 새로 못 고름").toHaveCount(0);
  await d.getByRole("button", { name: "취소" }).click();
  await page.getByRole("button", { name: "가상닫힌샘 고치기" }).click();
  const off = cens.getByRole("button", { name: "가상닫을센터(닫음)", exact: true });
  await expect(off).toHaveClass(/\bon\b/);
  await photo(page, "9_권한_닫은센터");
  await off.click(); await expect(off).not.toHaveClass(/\bon\b/); // 창을 닫기 전에는 남아 있어 되돌릴 수 있다
  // 마지막 하나는 꺼지지 않고 까닭 한 줄 — 전체 센터는 직접 눌러야 켜진다
  const open1 = cens.getByRole("button", { name: "가상열린센터" }), all = cens.getByRole("button", { name: "전체 센터" }), why = cens.getByTestId("last-center"), lit = /\bon\b/;
  await open1.click();
  await expect(open1).toHaveClass(lit); await expect(all).not.toHaveClass(lit);
  await expect(why).toHaveText("센터는 하나 이상 골라야 합니다. 모든 센터를 보게 하려면 [전체 센터]를 누르세요.");
  await photo(page, "12_권한_마지막센터");
  await all.click();
  await expect(all).toHaveClass(lit); await expect(open1).not.toHaveClass(lit); await expect(why).toHaveCount(0);
  await open1.click(); await expect(open1).toHaveClass(lit); await expect(all).not.toHaveClass(lit);
  const q = sent(page, "userSave");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  expect((await q).memberships.find((x: J) => x.area === "students").center_ids).toEqual([on]);
  await expect(d).toHaveCount(0);
});

/** 이 저장의 답을 붙잡아 둔다 → 놓는 함수 */
async function hold(page: Page, action: string): Promise<() => void> {
  let go = () => {}; const gate = new Promise<void>((ok) => { go = ok; });
  await page.route((u) => u.href.includes("/api") || u.href.includes("/functions/"), async (r) => { if ((r.request().postData() ?? "").includes(`"action":"${action}"`)) await gate; await r.continue(); });
  return go;
}

test("여러 명 등록: 답을 기다리는 동안 칸이 막히고, 들어간 줄이 빠져도 남은 줄의 글이 그대로", async ({ page }) => {
  await open(page, `${S.wsA}/students`);
  await page.getByRole("button", { name: "+ 학생 등록" }).click();
  const d = page.getByRole("dialog", { name: "학생 등록" }), nm = (i: number) => d.getByLabel(`${i}번째 줄 이름`);
  await d.getByRole("tab", { name: "여러 명" }).click();
  await d.getByLabel("모두 이 센터로").selectOption(String(S.cA));
  for (const [i, v] of [["1", "가상줄하나"], ["2", "가상새학생하나"], ["3", "가상새학생둘"]]) { await nm(Number(i)).fill(v); await d.getByLabel(`${i}번째 줄 학교`).fill("가상중"); } // 2 · 3 은 이미 있는 학생 → 어떻게 할지 물으며 남음
  const go = await hold(page, "studentBulkSave");
  await d.getByRole("button", { name: "등록", exact: true }).click();
  for (const x of [nm(1), nm(2), d.getByLabel("3번째 줄 학교"), d.getByLabel("2번째 줄 학년"), d.getByRole("button", { name: "2번째 줄 삭제" })]) await expect(x).toBeDisabled();
  await photo(page, "10_여러명등록_기다림");
  go();
  await expect(nm(3)).toHaveCount(0);
  await expect(nm(1)).toHaveValue("가상새학생하나"); await expect(nm(2)).toHaveValue("가상새학생둘");
  await expect(nm(1)).toBeEnabled();
});

test("특이사항 [확인]: 답을 기다리는 동안 모든 [확인]이 막혀 다음 글이 확인되지 않음", async ({ page, request }) => {
  for (const body of ["가상특이하나", "가상특이둘"]) await call(request, "incidentSave", { course_id: S.course, on_date: today, kind: "기타", level: "normal", class_id: "", student_id: "", body });
  await open(page, `${S.wsA}/class/${S.term}/incidents?st=open`);
  const ok = page.getByRole("button", { name: `${today} 기타 확인` });
  await expect(ok).toHaveCount(2);
  const go = await hold(page, "incidentCheck");
  await ok.first().click();
  for (const i of [0, 1]) await expect(ok.nth(i)).toBeDisabled();
  await photo(page, "11_특이사항_기다림");
  go();
  await expect(ok).toHaveCount(1); await expect(ok).toBeEnabled();
  expect((await call(request, "notesList", { course_id: S.course })).incidents.filter((x: J) => !x.checked_at)).toHaveLength(1);
});
