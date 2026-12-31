// 찾기 시험 여섯째에서 고친 것: 입시 학년도는 넣는 화면과 상관없이 학생 학년으로(3절 1) · 성적 통계 시험 단추의 응시 수(A08) · 진단 전 학생의 [다시 올리기](A23)
//   · 모의고사 바뀐 내역의 센터는 지금 이름(3절 2) · 옛 사이트보다 더 누르던 일 셋을 두 번에(A17 · A46 · A48). 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, sql, token } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";

const expect = baseExpect.configure({ timeout: 20_000 }); // 첫 불러오기가 느린 컴퓨터
const S: J = {};
const db = testDb();
test.afterAll(() => db.end());
const now = new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric" }).formatToParts(new Date());
const part = (t: string) => Number(now.find((x) => x.type === t)!.value);
/** 학년이 걸린 해(3월에 오름) — 중2 의 입시 학년도 = GY + 2 */
const GY = part("month") >= 3 ? part("year") : part("year") - 1;
/** 학년을 모를 때의 입시 학년도 = 달력 해 + 1(1월에 넘어감 — web/src/shared/core/grade.ts nextAdmYear). 1 ~ 2월에는 중3 의 학년도(GY + 1)보다 한 해 뒤 */
const NEXT = part("year") + 1;

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
});
async function open(page: Page, path: string, email: string = OWNER.email, w = 1707): Promise<void> {
  await page.setViewportSize({ width: w, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/${path}`);
  await expect(page.locator(".main h1").first()).toBeVisible();
}
const shot = (page: Page, n: string) => page.screenshot({ path: `test-results/shots/find6_${n}.png` });
const yearsOf = async (id: string) => (await db`select school_year::int as y from people.student_tracks where student_id = ${id} order by 1`).map((r) => r.y).join();
async function stu(rq: APIRequestContext, ws: string, cid: number, name: string, entry: number | null): Promise<string> {
  return (await call(rq, await token(rq, OWNER.email), "studentSave", { name, center_id: cid, school_name: "가상중", entry_year: entry }, ws)).id as string;
}

for (const side of ["A", "B"] as const) test(`입시 학년도(작업공간 ${side}): 중2 는 학생 화면 · 지원·합격 어디서 넣어도 같은 학년도 · 보던 명단과 다르면 넣기 전에 알림`, async ({ page, request }) => {
  test.setTimeout(120_000);
  const ws = side === "A" ? S.wsA : S.wsB, cid = side === "A" ? S.cA : S.cB;
  const one = await stu(request, ws, cid, `가상학년하나${side}`, GY - 1), two = await stu(request, ws, cid, `가상학년둘${side}`, GY - 1), none = await stu(request, ws, cid, `가상학년셋${side}`, null);
  await call(request, await token(request, OWNER.email), "studentTrackSave", { student_id: await stu(request, ws, cid, `가상다음해${side}`, GY - 2), school_year: GY + 1 }, ws); // 다음 학년도 명단이 비지 않게
  // ① 학생 화면의 [입시 등록] 처음 값
  await open(page, `${ws}/students/${one}`);
  await page.getByRole("button", { name: /입시 등록$/ }).first().click();
  const d1 = page.locator("dialog[open]");
  await expect(d1.getByRole("combobox", { name: /입시 학년도/ })).toHaveValue(String(GY + 2));
  await d1.getByRole("button", { name: /등록$/ }).last().click();
  await expect.poll(() => yearsOf(one)).toBe(String(GY + 2));
  // ② 지원·합격(다음 학년도 명단)에서 [이미 있는 학생]
  await page.goto(`/#/${ws}/apply?y=${GY + 1}`);
  await expect(page.locator(".main, .head").getByRole("combobox", { name: "입시 학년도" }).first()).toHaveValue(String(GY + 1));
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" }), away = reg.getByTestId("year-away"), yr = reg.getByLabel("입시 학년도");
  // [한 명] 탭: 학년을 고르면 그 학년도 + 알림
  await reg.getByLabel("1번째 줄 학년").selectOption("m2");
  await expect(yr).toHaveValue(String(GY + 2));
  await expect(away).toContainText(`이 학생은 ${GY + 2}학년도 입시 명단에 들어갑니다. 지금 보는 ${GY + 1}학년도 명단에는 나오지 않습니다.`);
  await reg.getByLabel("1번째 줄 학년").selectOption("m3");
  await expect(away).toHaveCount(0);
  await reg.getByRole("tab", { name: "입시 명단에 넣기" }).click();
  await reg.getByLabel("학생 검색").fill("가상학년");
  await reg.getByRole("radio", { name: new RegExp(`가상학년셋${side}`) }).check(); // 학년을 모르면 다음 학년도 + 그 말
  await expect(yr).toHaveValue(String(NEXT));
  await expect(reg.getByTestId("pick-year")).toContainText("학년이 적혀 있지 않아");
  await reg.getByRole("radio", { name: new RegExp(`가상학년둘${side}`) }).check();
  await expect(yr).toHaveValue(String(GY + 2));
  await expect(reg.getByTestId("pick-year")).toContainText("지금 학년(중2)으로 정한 학년도입니다");
  await expect(away).toContainText(`가상학년둘${side} 학생은 ${GY + 2}학년도 입시 명단에 들어갑니다`);
  await shot(page, `1_학년도_${side}_1707`);
  await page.setViewportSize({ width: 1280, height: 897 }); await shot(page, `1_학년도_${side}_1280`);
  await reg.getByRole("button", { name: `${GY + 2}학년도 명단에 넣기` }).click();
  await expect(reg).toHaveCount(0);
  expect(await yearsOf(two)).toBe(String(GY + 2));
  expect(await yearsOf(none)).toBe("");
  await expect(page.getByTestId("other-years")).toContainText(`${GY + 2}학년도 · `); // 명단 위 안내(이름은 셋까지라 앞선 시험의 학생이 있으면 이 학생은 '외 N명'에 들어감)
  await page.waitForTimeout(600); // 닫히는 창이 사라진 뒤
  await shot(page, `3_다른학년도_${side}_1280`);
  await page.setViewportSize({ width: 1707, height: 897 }); await shot(page, `3_다른학년도_${side}_1707`);
});

test("입시 학년도: 직접 고른 학년도는 그대로 · 여러 명 탭에서 학년이 섞이면 어느 학생이 다른지 알림", async ({ page }) => {
  await open(page, `${S.wsA}/apply`);
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" }), yr = reg.getByLabel("입시 학년도");
  await reg.getByRole("tab", { name: "여러 명" }).click();
  await reg.getByLabel("1번째 줄 이름").fill("가상섞임가");
  await reg.getByLabel("1번째 줄 학년").selectOption("m3");
  await reg.getByLabel("2번째 줄 이름").fill("가상섞임나");
  await reg.getByLabel("2번째 줄 학년").selectOption("m2");
  await expect(yr).toHaveValue(String(NEXT)); // 학년이 섞이면 모를 때와 같은 학년도, 그와 다른 학생을 알림(3월부터는 중2, 1 ~ 2월에는 중3)
  const [odd, oddYear] = NEXT === GY + 1 ? ["가상섞임나", GY + 2] : ["가상섞임가", GY + 1];
  await expect(reg.getByTestId("year-off")).toContainText(`학년으로 정한 학년도와 다릅니다: ${odd} ${oddYear}학년도. 이대로 등록하면 모두 ${NEXT}학년도로 들어갑니다`);
  await shot(page, "1_학년섞임_1707");
  await reg.getByRole("tab", { name: "입시 명단에 넣기" }).click();
  await yr.selectOption(String(GY + 3));
  await reg.getByRole("radio").first().check();
  await expect(yr).toHaveValue(String(GY + 3));
  await expect(reg.getByTestId("pick-year")).toHaveText("직접 고른 학년도입니다.");
});

for (const w of [1707, 1280]) test(`성적 통계: 시험 단추에 응시 수(${w})`, async ({ page }) => {
  await open(page, `${S.wsA}/naesin/stats`, OWNER.email, w);
  const g = page.getByRole("group", { name: "시험", exact: true });
  await expect(g.getByRole("button", { name: /^1학기 중간 · \d+명$/ })).toBeVisible();
  await expect(g.getByRole("button", { name: "2학기 기말", exact: true })).toBeVisible(); // 응시가 없는 시험은 이름만
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, `2_A08_성적통계_${w}`);
  await page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "성적 입력", exact: true }).click();
  await expect(g.getByRole("button", { name: "1학기 중간", exact: true })).toBeVisible(); // 입력 화면은 전과 같음
});

test("모의고사 바뀐 내역: 센터 이름을 바꾼 뒤에는 지금 이름으로(기록은 그대로)", async ({ page, request }) => {
  const tk = await token(request, OWNER.email), old = String((await db`select name from org.centers where id = ${S.cA}`)[0].name), neu = "가상새이름센터";
  const id = await stu(request, S.wsA, S.cA, "가상이름바뀜", GY - 1);
  await call(request, tk, "mockTakerAdd", { id: S.mock, student_ids: [id] }, S.wsA);
  sql(`update org.centers set name = '${neu}' where id = ${S.cA}`);
  try {
    await open(page, `${S.wsA}/mock/${S.mock}/input`);
    await page.getByRole("button", { name: "바뀐 내역", exact: true }).click();
    const d = page.getByRole("dialog", { name: "바뀐 내역" });
    await expect(d.getByText(`넣음(${neu}`).first()).toBeVisible();
    await expect(d.getByText(`넣음(${old}`)).toHaveCount(0);
    await shot(page, "4_바뀐내역_1707");
    await page.setViewportSize({ width: 1280, height: 897 }); await shot(page, "4_바뀐내역_1280");
    expect((await db`select 1 from assess.attempt_log where field = 'taker_add' and after ->> 'center' = ${old}`).length).toBeGreaterThan(0); // 저장된 기록은 고치지 않음
  } finally { sql(`update org.centers set name = '${old}' where id = ${S.cA}`); }
});

test("A17 모의고사 새로 만들기: 성적 입력에서 두 번", async ({ page }) => {
  await open(page, `${S.wsA}/mock`);
  const b = page.locator(".head").getByRole("button", { name: "+ 새 시험 만들기" });
  await expect(b).toBeVisible();
  await shot(page, "5_A17_성적입력_1707");
  await page.setViewportSize({ width: 1280, height: 897 }); await shot(page, "5_A17_성적입력_1280");
  await b.click();
  await page.getByRole("dialog", { name: "새 시험 만들기" }).getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("시험을 만들었습니다");
  await expect(page.locator(".main h1")).toHaveText("모의고사 설정");
});

test("A46 새 선생님 승인: 홈의 신청 줄 → 승인하고 저장(두 번) · 권한이 없으면 알림 · 새로 고쳐도 창이 다시 열리지 않음", async ({ page, request }) => {
  await token(request, "f6-new@test.kr", "가상신청하나");
  await token(request, "f6-two@test.kr", "가상신청둘");
  await open(page, `${S.wsA}/home`);
  await page.locator('.ht-g[data-key="pending"] .ht-list a').filter({ hasText: "가상신청둘" }).click();
  const d = page.getByRole("dialog", { name: "계정 고치기" });
  await expect(d.locator('[data-f="email"]')).toHaveValue("f6-two@test.kr");
  await expect(page).toHaveURL(/admin\/users$/);
  await expect(d.getByTestId("no-perm")).toBeVisible();
  await shot(page, "5_A46_승인창_1707");
  await page.setViewportSize({ width: 1280, height: 897 }); await shot(page, "5_A46_승인창_1280");
  await d.locator('.perm-row[data-area="students"]').first().getByRole("button", { name: "입력" }).click();
  await expect(d.getByTestId("no-perm")).toHaveCount(0);
  await d.getByRole("button", { name: "승인하고 저장" }).click();
  await expect(d).toHaveCount(0);
  expect((await db`select status from core.users where email like 'f6-%' order by email`).map((r) => r.status)).toEqual(["pending", "approved"]); // 하나 · 둘
  await page.reload();
  await expect(page.getByRole("row", { name: /f6-two@test\.kr/ })).toBeVisible();
  await expect(d).toHaveCount(0);
});

test("A48 선생님 더하기: 이름만 쓰고 바로 추가 · 빈 이름은 막음 · [+ 추가] 창은 그대로", async ({ page }) => {
  await open(page, `${S.wsA}/admin/org`);
  const card = page.locator("[data-org=staff]"), go = card.getByRole("button", { name: "이름만 넣고 바로 추가" });
  await go.click();
  await expect(page.locator("#toasts")).toContainText("추가할 선생님 이름을 쓰세요");
  await card.getByLabel("추가할 선생님 이름").fill("가상국어");
  await go.click();
  await expect(card.getByRole("row", { name: /가상국어/ })).toHaveCount(1);
  await expect(card.getByLabel("추가할 선생님 이름")).toHaveValue("");
  await expect(card.getByRole("button", { name: "+ 선생님 추가" })).toBeVisible();
  await shot(page, "5_A48_선생님_1707");
  await page.setViewportSize({ width: 1280, height: 897 }); await shot(page, "5_A48_선생님_1280");
});

test("A23 생기부 목록(입력 권한): 파일은 있고 진단 전이면 [다시 올리기]", async ({ page, request }) => {
  const id = await stu(request, S.wsA, S.cA, "가상다시올림", GY - 2);
  await call(request, await token(request, OWNER.email), "studentTrackSave", { student_id: id, school_year: GY + 1 }, S.wsA);
  sql(`insert into admission.record_files (student_id, stage, storage_bucket, storage_path, file_name, file_size, uploaded_by) values ('${id}', 'ALL', 'records', 'f6/a.pdf', 'a.pdf', 10, 'owner@test.kr')`);
  await open(page, `${S.wsA}/record?y=${GY + 1}`);
  const row = page.getByRole("row", { name: /가상다시올림/ });
  await expect(row.locator('[data-act="record-reup"]')).toHaveText("다시 올리기");
  await shot(page, "2_A23_생기부목록_1707");
  await page.setViewportSize({ width: 1280, height: 897 }); await shot(page, "2_A23_생기부목록_1280");
  await row.locator('[data-act="record-reup"]').click();
  await expect(page.getByRole("button", { name: /생기부 (다시 )?올리기/ }).first()).toBeVisible();
});
