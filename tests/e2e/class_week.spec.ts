// 실전특강 주간 기록(짜임 1절 · 부록 A1~A3) 화면 시험(가짜 자료, 실제 학생 아님):
//   옛 주소(성적 입력 input/<회차>/<반> · 입력 현황 status)는 같은 뜻의 새 보기로 간다(총괄 결정 msg_4a25120fc931 — 화면 시험으로 고정)
//   왼쪽 목록에 옛 두 줄이 없고 [주간 기록] 한 줄 · 보기 셋(조건 줄 맨 앞 탭) · 칸을 바꾸면 바로 저장(머리 오른쪽 '쓰면 바로 저장' 자리)
// 파일마다 DB 를 비우고(resetDb) 스스로 과정·학기·반·주차·수업·학생을 만든다.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
type J = Record<string, any>;
const S: J = {};
const LOAD = { timeout: 15_000 };

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function owner(page: Page, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "가상원장");
  await page.goto(`/#/weiz/class/${S.term}/${path}`);
}
const hash = (page: Page) => page.evaluate(() => location.hash);

test("준비: 과정·학기·과목 둘·반 둘·주차 둘(수학 줄)·수업 둘·학생 셋", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "classSetup", { kind: "course", name: "가상 주간과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 주간" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  for (const name of ["가상가반", "가상나반"]) await call(request, "classSetup", { kind: "class", course_id: S.course, name });
  const m = await call(request, "classMeta");
  S.term = m.terms[0].id;
  S.alg = m.subjects.find((x: J) => x.name === "대수").id; S.phy = m.subjects.find((x: J) => x.name === "물리").id;
  S.A = m.classes.find((x: J) => x.name === "가상가반").id; S.B = m.classes.find((x: J) => x.name === "가상나반").id;
  for (const [d, w] of [["2026-11-07", "1주차"], ["2026-11-14", "2주차"]]) {
    await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: w,
      cells: [{ class_id: S.A, subject_id: S.alg }, { class_id: S.B, subject_id: S.phy }] });
  }
  for (const label of ["1주차", "2주차"]) await call(request, "weekSave", { term_id: S.term, category: "수학", label });
  const t = await call(request, "classTerm", { term_id: S.term });
  S.s1 = t.sessions.find((x: J) => x.on_date === "2026-11-07").id;
  S.s2 = t.sessions.find((x: J) => x.on_date === "2026-11-14").id;
  S.w2 = t.weeks.find((x: J) => x.category === "수학" && x.label === "2주차").id;
  S.w1 = t.weeks.find((x: J) => x.category === "수학" && x.label === "1주차").id;
  for (const [name, cls] of [["가상하나", S.A], ["가상두리", S.A], ["가상세찬", S.B]]) {
    const st = await call(request, "studentSave", { name });
    (S.kid ??= {})[name] = st.id;
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [st.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === st.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: st.id, ver: r.ver, class_id: cls });
  }
});

test("옛 주소 input/<회차>/<반> → 그 회차가 든 주 · 그 반 · 그 칸 과목의 [주간 입력] 보기", async ({ page }) => {
  await owner(page, `input/${S.s2}/${S.B}`);
  await expect.poll(() => hash(page), LOAD).toBe(`#/weiz/class/${S.term}/week/now/${S.B}/${S.phy}/${S.w2}`);
  await expect(page.locator("main h1")).toHaveText("주간 기록");
  await expect(page.locator(".head .cond").getByRole("tab", { name: "한 주씩 쓰기", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("가상세찬 출결", { exact: true })).toBeVisible(LOAD);
  await expect(page.getByLabel("가상하나 출결", { exact: true })).toHaveCount(0); // 다른 반 학생은 없음
});

test("옛 주소 status → [안 쓴 곳 보기], 옛 주소 input(회차 없음) → 주간 기록 처음 보기", async ({ page }) => {
  await owner(page, "status");
  await expect.poll(() => hash(page), LOAD).toMatch(new RegExp(`^#/weiz/class/${S.term}/week/fill/\\d+/\\d+/(all|mine)$`));
  await expect(page.locator(".head .cond").getByRole("tab", { name: "안 쓴 곳 보기", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("table", { name: "주간 기록 안 쓴 곳" })).toBeVisible(LOAD);
  await page.goto(`/#/weiz/class/${S.term}/input`);
  await expect.poll(() => hash(page), LOAD).toMatch(new RegExp(`^#/weiz/class/${S.term}/week/now/\\d+/\\d+/\\d+$`));
  await expect(page.locator("main h1")).toHaveText("주간 기록");
});

test("왼쪽 목록: 옛 [성적 입력] · [입력 현황] 줄 없이 [주간 기록] 한 줄, 칸을 바꾸면 바로 저장 · 새로 열어도 그대로", async ({ page }) => {
  await owner(page, `week/now/${S.A}/${S.alg}/${S.w2}`);
  const side = page.locator("aside.side");
  await expect(side.getByRole("link", { name: "주간 기록", exact: true })).toBeVisible(LOAD);
  await expect(side.getByRole("link", { name: "성적 입력", exact: true })).toHaveCount(0);
  await expect(side.getByRole("link", { name: "입력 현황", exact: true })).toHaveCount(0);
  await expect(page.locator(".head .hsave")).toContainText("쓰는 대로 저장됩니다");
  await expect(page.locator(".head .btn.pri")).toHaveCount(0); // 칸 넣기 화면: 주된 단추 없음
  await page.getByLabel("가상하나 출결", { exact: true }).selectOption("지각");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await page.reload();
  await expect(page.getByLabel("가상하나 출결", { exact: true })).toHaveValue("지각", LOAD);
  // 보기 바꾸기: [한 항목씩 쓰기] = 학생 × 주차, 반 · 과목은 그대로
  await page.locator(".head .cond").getByRole("tab", { name: "한 항목씩 쓰기", exact: true }).click();
  await expect.poll(() => hash(page), LOAD).toBe(`#/weiz/class/${S.term}/week/item/${S.A}/${S.alg}/att`);
  await expect(page.getByRole("table", { name: "가상가반 대수 출결 표" })).toBeVisible(LOAD);
});

// 총괄 12-23(PR 400 사진 확인): 빈 출결에 '출석'을 둘 차례로 고르면 'N명 입력'이 둘 늘어난다(입력 수는 저장 뒤 다시 읽은 표에서 오므로 '저장됨'보다 잠깐 늦을 수 있음)
test("빈 출결 둘에 차례로 '출석' → 'N명 입력'이 0 에서 2 로 · 새로 고쳐도 그대로", async ({ page }) => {
  await owner(page, `week/now/${S.A}/${S.alg}/${S.w1}`); // 2주차는 앞 시험이 가상하나 출결을 넣었다
  const note = page.getByTestId("week-note");
  await expect(note).toContainText("0/2명 입력", LOAD);
  for (const n of ["가상하나", "가상두리"]) {
    const s = page.waitForResponse((r) => r.url() === API && (r.request().postDataJSON() as J | null)?.action === "recordSave");
    await page.getByLabel(`${n} 출결`, { exact: true }).selectOption("출석");
    await s;
  }
  await expect(note, "둘째 저장 뒤 다시 읽은 표의 입력 수").toContainText("2/2명 입력", LOAD);
  await page.reload();
  await expect(page.getByTestId("week-note")).toContainText("2/2명 입력", LOAD);
});

// 찾기 시험 A37(항목 117): 칸 저장이 끝난 뒤 표를 새로 받는 사이, 고른 값이 '-'(옛 서버 값)로 돌아가 보이던 것.
//   저장 응답은 왔는데 새 표(weekSheet)가 아직 오지 않은 때를 붙잡아 만든다 — 출결 다음 바로 과제를 고른 꼴(앞 칸 저장 뒤 받는 표가 뒤 칸 저장 전 것)
test("항목 117 A37: 저장 뒤 새 표를 받는 사이에도 고른 값이 그대로 · 늦게 온 옛 표가 새 값을 덮지 않음", async ({ page }) => {
  await owner(page, `week/now/${S.A}/${S.alg}/${S.w2}`);
  const att = page.getByLabel("가상두리 출결", { exact: true }), hw = page.getByLabel("가상두리 과제", { exact: true });
  await expect(att).toBeVisible(LOAD);
  const held: (() => void)[] = [];
  let hold = true;
  await page.route(API, async (r) => {
    if (hold && (r.request().postDataJSON() as J | null)?.action === "weekSheet") await new Promise<void>((ok) => held.push(ok));
    return r.continue();
  });
  const saved = (f: string) => page.waitForResponse((r) => r.url() === API && (r.request().postDataJSON() as J | null)?.action === "recordSave" && (r.request().postDataJSON() as J).field === f);
  const a = saved("att");
  await att.selectOption("지각");
  await a;
  const h = saved("hw");
  await hw.selectOption("C");
  await h;
  await expect.poll(() => held.length, LOAD).toBeGreaterThan(0); // 앞 칸 저장 뒤 새 표를 받으러 감(붙잡힘)
  await page.waitForTimeout(300); // 저장 응답 뒤 다시 그리기까지
  await expect(att, "저장 뒤 새 표를 기다리는 동안에도 고른 출결").toHaveValue("지각");
  await expect(hw, "저장 뒤 새 표를 기다리는 동안에도 고른 과제").toHaveValue("C");
  // 저장이 끝난 칸은 새 표를 기다리는 동안 옅어지지 않는다(전: 방금 고른 줄의 고르기 칸만 aria-busy 로 흐림 — 뜻 없는 진하기 차이, 셋째 찾기 시험 뒤 사진)
  await expect(att, "저장 끝난 출결 칸은 바쁜 모양 없음").not.toHaveAttribute("aria-busy", "true");
  await expect(hw, "저장 끝난 과제 칸은 바쁜 모양 없음").not.toHaveAttribute("aria-busy", "true");
  hold = false;
  for (const ok of held.splice(0)) ok(); // 앞 칸 저장 뒤 떠난 표(과제가 들기 전) — 늦게 옴
  await page.waitForTimeout(300);
  await expect(hw, "늦게 온 옛 표가 새 과제를 덮지 않음").toHaveValue("C");
  await expect(att).toHaveValue("지각");
  await page.reload();
  await expect(att).toHaveValue("지각", LOAD);
  await expect(hw).toHaveValue("C");
});

// 다섯 명 동시 저장 시험(12-25) 뒤: 저장할 때 빈 출결과 '출석'을 다른 값으로 견준다. 내가 '지각'을 넣고 새 표가 오기 전에 곧바로 '결석'으로 바꿔도 내 저장과 부딪히지 않고,
//   그사이 다른 분이 '출석'을 넣은 빈칸에 '지각'을 넣으면 덮지 않고 충돌 창이 뜬다
test("빈 출결(흐린 출석): 지각 → 곧바로 결석은 그대로 저장 · 다른 분이 넣은 출석은 덮지 않고 충돌 창", async ({ page, request }) => {
  await owner(page, `week/now/${S.B}/${S.phy}/${S.w2}`);
  const att = page.getByLabel("가상세찬 출결", { exact: true }), dlg = page.getByTestId("weekly-conflict");
  const blank = async () => { await expect(att).toHaveAttribute("data-def", "def", LOAD); await expect(att).toHaveValue("출석"); }; // 넣지 않은 칸 = 흐린 기본값
  await blank();
  const cell = { session_id: S.s2, class_id: S.B };
  const db = async () => (await call(request, "weeklySheet", cell)).records.find((r: J) => r.student_id === S.kid.가상세찬)?.att ?? null;
  const held: (() => void)[] = [];
  let hold = true;
  await page.route(API, async (r) => {
    if (hold && (r.request().postDataJSON() as J | null)?.action === "weekSheet") await new Promise<void>((ok) => held.push(ok));
    return r.continue();
  });
  const saved = () => page.waitForResponse((r) => r.url() === API && (r.request().postDataJSON() as J | null)?.action === "recordSave");
  for (const v of ["지각", "결석"]) {
    const s = saved();
    await att.selectOption(v);
    expect((await s).status(), v).toBe(200);
    await expect.poll(() => held.length, LOAD).toBeGreaterThan(0); // 저장이 끝나 새 표를 받으러 감(붙잡힘 — 보이는 표는 아직 빈칸)
  }
  hold = false;
  for (const ok of held.splice(0)) ok();
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await expect(dlg).toHaveCount(0);
  expect(await db()).toBe("결석");
  // 빈칸으로 돌려 놓고 다시 연 뒤, 다른 분이 '출석'을 넣음
  await call(request, "recordSave", { ...cell, student_id: S.kid.가상세찬, field: "att", value: null });
  await page.reload();
  await blank();
  await call(request, "recordSave", { ...cell, student_id: S.kid.가상세찬, field: "att", value: "출석" });
  await att.selectOption("지각");
  await expect(dlg).toBeVisible(LOAD);
  await expect(page.locator("dialog[open]")).toContainText("출석");
  expect(await db(), "고르기 전에는 다른 분 값 그대로").toBe("출석");
  await page.getByRole("button", { name: "내 값(지각)으로 바꾸기" }).click();
  await expect.poll(db, LOAD).toBe("지각");
  await expect(dlg).toHaveCount(0);
});

// 총괄 12-23 ①: 횟수 칸에 넣은 0 은 '-'(빈칸)가 아니라 0 으로 보인다(0 도 'N명 입력'에 세므로). 지우면 빈칸('-')으로
test("횟수 칸: 넣은 0 은 0 으로 보이고 새로 고쳐도 0 · 지우면 빈칸", async ({ page }) => {
  await owner(page, `week/now/${S.A}/${S.alg}/${S.w2}`);
  const beh = page.getByLabel("가상두리 태도 지적", { exact: true });
  await expect(beh).toBeVisible(LOAD);
  const saved = () => page.waitForResponse((r) => r.url() === API && (r.request().postDataJSON() as J | null)?.action === "recordSave" && (r.request().postDataJSON() as J).field === "beh");
  let s = saved();
  await beh.fill("0"); await beh.press("Tab");
  await s;
  await expect(beh, "저장 뒤에도 0").toHaveValue("0");
  await page.reload();
  await expect(beh, "새로 고쳐도 0 (빈칸 '-' 아님)").toHaveValue("0", LOAD);
  s = saved();
  await beh.fill(""); await beh.press("Tab");
  await s;
  await page.reload();
  await expect(beh, "지운 칸은 빈칸").toHaveValue("", LOAD);
});
