// 품질 고치기 1차 화면 시험(가짜 자료, 실제 학생 아님): 주차 이름 같이 바꾸기, 성적 칸 '고치기 전 값' 충돌,
// 학생 연락처·학교 이름 정리, 보관 해제 때 같은 학생 거절. 파일마다 DB 를 비우고(resetDb) 스스로 과정·학생을 만든다.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { SHEET_RULES } from "./sheet_rules";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const dlg = (page: Page) => page.locator("dialog[open]").last();
const ren = (page: Page) => page.getByRole("dialog", { name: "주차 이름 바꾸기" });

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function owner(page: Page) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
}

test("준비: 과정·학기·반·토/일 회차(같은 주차)·수강생", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "품질 시험과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES }); // 엑셀 방식 과정(손 계산 기준)
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 1차" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상A반" });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id; S.sub = m.subjects[0].id; S.cls = m.classes[0].id;
  for (const d of ["2026-11-07", "2026-11-08", "2026-11-14"]) {
    await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: d === "2026-11-14" ? "2주차" : "1주차", cells: [{ class_id: S.cls, subject_id: S.sub }] });
  }
  const t = await call(request, "classTerm", { term_id: S.term });
  S.sat = t.sessions[0].id;
  const st = await call(request, "studentSave", { name: "가상수강" });
  S.stu = st.id;
  await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
  const r = (await call(request, "rosterList", { course_id: S.course })).rows[0];
  await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: S.cls });
});

test("회차 고치기: 주차 이름을 바꾸면 같은 주차 다른 회차도 같이 바꿀지 묻고, 고른 대로", async ({ page, request }) => {
  await owner(page);
  await page.goto(`/#/weiz/class/${S.term}/detail`);
  await page.getByRole("button", { name: "2026-11-07 (토) 날짜·시간 고치기" }).click(); // 줄 끝 [고치기]
  await dlg(page).getByLabel("주차").fill("첫주");
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(ren(page)).toBeVisible();
  await expect(ren(page)).toContainText("다른 회차 1개");
  await shot(page, "QF_주차이름_같이바꾸기");
  await ren(page).getByRole("button", { name: "1개도 같이 바꾸기" }).click();
  await expect(page.locator(".toast").last()).toContainText("같은 주차 회차 1개도");
  let t = await call(request, "classTerm", { term_id: S.term });
  expect(t.sessions.map((s: J) => s.week_label)).toEqual(["첫주", "첫주", "2주차"]);
  // '이 회차만'
  await page.getByRole("button", { name: "2026-11-08 (일) 날짜·시간 고치기" }).click();
  await dlg(page).getByLabel("주차").fill("둘째");
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await ren(page).getByRole("button", { name: "이 회차만" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  t = await call(request, "classTerm", { term_id: S.term });
  expect(t.sessions.map((s: J) => s.week_label)).toEqual(["첫주", "둘째", "2주차"]);
  // 같은 주차 다른 회차가 없으면 묻지 않음
  await page.getByRole("button", { name: "2026-11-14 (토) 날짜·시간 고치기" }).click();
  await dlg(page).getByLabel("주차").fill("셋째");
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

// 옛 성적 입력 = 주간 기록 › 주간 입력(점수 칸 = 테스트. 그 수업 날짜가 붙은 복습 1차도 이 칸에 보임, recordSave). 위 시험이 회차 주차 이름을 '첫주'로 바꿨으므로 그 이름의 주를 만든다
const weekUrl = () => `/#/weiz/class/${S.term}/week/now/${S.cls}/${S.sub}/${S.wk}`;
const revOf = async (rq: APIRequestContext) => (await call(rq, "weekSheet", { term_id: S.term, class_id: S.cls, subject_id: S.sub, week_id: S.wk })).review.find((x: J) => x.no === 1)?.rows[0]?.score ?? null;
test("주간 기록: 그사이 다른 분이 같은 칸을 바꿨으면 거절하고 그 값을 보여 줌", async ({ page, request }) => {
  S.wk = (await call(request, "weekSave", { term_id: S.term, category: "수학", label: "첫주" })).weeks.find((x: J) => x.category === "수학" && x.label === "첫주").id;
  await call(request, "reviewSave", { term_id: S.term, subject_id: S.sub, student_id: S.stu, no: 1, score: 30, session_id: S.sat }); // 이 수업 날 본 복습 1차(테스트 칸에 보임)
  await owner(page);
  await page.goto(weekUrl());
  const row = page.locator("table.wk tbody tr", { hasText: "가상수강" });
  const test1 = row.getByLabel("테스트");
  await test1.fill("70"); await test1.blur();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  // 다른 분(서버로 직접)이 70 을 보고 85 로 바꿈
  await call(request, "reviewSave", { term_id: S.term, subject_id: S.sub, student_id: S.stu, no: 1, score: 85, session_id: S.sat, from: { score: 70, state: "응시" } });
  await test1.fill("90"); await test1.blur();
  // 덮지 않고 두 값을 보여 고르게 한다(PR #80 검수 R-1). 알림 대신 창으로(알림의 '다시 넣어 주세요'와 엇갈리지 않게)
  const box = page.getByTestId("weekly-conflict");
  await expect(box).toContainText("다른 분이 넣은 값: 85");
  await expect(box).toContainText("내가 넣은 값: 90");
  await expect(test1).toHaveValue("85");
  await shot(page, "QF_성적칸_충돌");
  await page.getByRole("button", { name: "다른 분 값(85) 그대로 두기" }).click();
  await expect(box).toHaveCount(0);
  expect(await revOf(request)).toBe(85);
});

test("주간 기록: 같은 칸을 응답 전에 또 고쳐도(서버가 반올림하는 값 포함) 자기 입력으로 거절되지 않음(검수 PR #38-4)", async ({ page }) => {
  await owner(page);
  const sent: J[] = [];
  // 저장 응답을 늦춰 '응답 전에 또 고치기'를 만든다. 요청은 보낸 차례대로 적어 둔다.
  await page.route(API, async (route) => {
    const b = route.request().postDataJSON() as J;
    if (b?.action !== "recordSave") return route.continue();
    sent.push({ value: Number(b.value), from: b.from });
    await new Promise((ok) => setTimeout(ok, 400));
    await route.continue();
  });
  await page.goto(weekUrl());
  const test1 = page.locator("table.wk tbody tr", { hasText: "가상수강" }).getByLabel("테스트");
  await expect(test1).toHaveValue("85");
  for (const v of ["87.25", "88", "88.04"]) { await test1.fill(v); await test1.blur(); }
  await expect.poll(() => sent.length, { timeout: 10_000 }).toBe(2);
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  await expect(page.locator(".toast").filter({ hasText: "다른 분" })).toHaveCount(0);
  // 같은 칸은 차례로 보내고, 앞 저장이 끝나기 전에 더 새 값이 들어오면 사이 값(88)은 보내지 않는다(PR #80 검수 R-5: 늦게 실패한 옛 값이 새 값을 덮지 않게).
  // from 은 서버가 돌려준 마지막 값(87.25 → 87.3)
  expect(sent).toEqual([{ value: 87.25, from: 85 }, { value: 88.04, from: 87.3 }]);
  await page.unroute(API);
  expect(await revOf(page.request)).toBe(88);
});

test("학생 등록: 연락처 자동 형식·학교 이름 정리, 같은 학생 보관 해제는 쉬운 말로 거절", async ({ page, request }) => {
  await owner(page);
  await page.goto("/#/weiz/students/new"); // 옛 등록 주소 = 목록 위 [학생 등록] 창의 [한 명] 탭(항목 117)
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await reg.getByLabel("1번째 줄 이름", { exact: true }).fill("가상연락");
  await reg.getByLabel("1번째 줄 학교", { exact: true }).fill("  가상   중학교 ");
  await reg.getByLabel("학생 연락처", { exact: true }).fill("01012345678");
  await reg.getByLabel("학부모 연락처", { exact: true }).fill("0212345678");
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  await expect.poll(async () => (await call(request, "studentList")).rows.some((r: J) => r.name === "가상연락")).toBe(true);
  const id = (await call(request, "studentList")).rows.find((r: J) => r.name === "가상연락").id;
  const g = (await call(request, "studentGet", { id })).student;
  expect([g.school_name, g.student_phone, g.parent_phone]).toEqual(["가상 중", "010-1234-5678", "021-234-5678"]);
  // 보관 → 같은 학생 새로 등록 → 옛 학생 보관 해제는 거절
  await call(request, "studentArchive", { id });
  await call(request, "studentSave", { name: "가상연락", center_id: g.center_id, school_name: "가상 중학교" });
  await page.goto(`/#/weiz/students/${id}`);
  await page.reload();
  await page.getByRole("button", { name: "명단에 다시 넣기" }).click();
  if (await dlg(page).count()) await dlg(page).getByRole("button").last().click();
  await expect(page.locator(".toast").last()).toContainText("이미 명단에 있어 다시 넣을 수 없습니다");
  await shot(page, "QF_보관해제_같은학생");
  expect((await call(request, "studentGet", { id })).student.status).toBe("archived");
});
