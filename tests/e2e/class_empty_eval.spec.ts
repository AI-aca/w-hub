// 실전특강 첫 사용 다듬기(총괄 12-23 task_da798b5c563f) — PC 1707.
//   1. 안내뿐인 본문: 과목 · 반이 없으면 진도 [+ 주차 추가] · 요일별 시간표 [+ 시간대 추가] · 날짜별 수업 [+ 회차 추가]가 흐리고, 본문은 실전특강 설정으로 가는 길
//   2. 학생 넣기 창 이름 붙여넣기: 한 명 = 저절로 체크 · 같은 이름 둘 = 고르게 · 명부에 없는 이름 = '없음'(새 학생은 만들지 않음)
//   3. 평가: 그 학기 기록이 하나도 없는 학생 = 최종 '기록 없음' · 석차 '-' · '성적 기록 n명'에 안 셈 · 반 통계에서 빠짐
// 자료는 모두 가상(가명 학생 · 가명 강사 · 가명 센터 '달빛(지역)'). 사진은 SHOTS_DIR 아래 class_empty_eval/(작업공간 · 씨앗 센터 이름 가림).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/class_empty_eval`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const day = (n: number) => new Date(Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date())) + n * 864e5).toISOString().slice(0, 10);

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const MASK = ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}"
  + ".top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}";
let n = 0;
async function shot(page: Page, name: string) {
  await page.waitForTimeout(800); // 그린 뒤 늦게 시작하는 읽기(막대는 조금 뒤에 뜬다)까지 기다림
  await expect(page.locator(".loading, main.main[aria-busy=true], main.main[data-net], .net-bar")).toHaveCount(0, { timeout: 30_000 }); // 다 그린 뒤 찍음
  mkdirSync(OUT, { recursive: true });
  await page.evaluate((hide: string[]) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) for (const h of hide) if (x.nodeValue?.includes(h)) x.nodeValue = x.nodeValue.split(h).join("센터"); }, S.hide ?? []);
  await page.addStyleTag({ content: MASK });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}_${name}.png` });
}
async function open(page: Page, url: string) {
  await page.goto(url);
  await expect(page.locator(".loading, main.main[aria-busy=true], .net-bar")).toHaveCount(0, { timeout: 30_000 });
}
const STU = ["가상붙갑", "가상붙을", "가상붙병", "가상붙정"];

test.beforeAll(() => { resetDb(); });

test("준비: 학생 명부(같은 이름 둘 포함) · 과정 · 학기만", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true`);
  const me = await call(request, "me");
  S.cid = (me.centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === "달빛(지역)")!.id;
  S.hide = (me.centers as J[]).map((c) => String(c.name)).filter((x) => !/달빛|물빛/.test(x));
  S.stu = {} as Record<string, string>;
  for (const nm of STU) S.stu[nm] = (await call(request, "studentSave", { name: nm, center_id: S.cid, school_name: "가상붙중학교", entry_year: 2026 })).id;
  S.dup1 = (await call(request, "studentSave", { name: "가상동명", name_no: 1, center_id: S.cid, school_name: "가상하나중학교", entry_year: 2026 })).id;
  S.dup2 = (await call(request, "studentSave", { name: "가상동명", name_no: 2, center_id: S.cid, school_name: "가상두울중학교", entry_year: 2026 })).id;
  await call(request, "classSetup", { kind: "course", name: "가상 붙과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 붙학기", starts_on: day(-20), ends_on: day(80) });
  S.term = (await call(request, "classMeta")).terms[0].id;
});

test("1 과목 · 반이 없으면 주된 단추가 흐리고 본문은 설정으로 가는 길", async ({ page }) => {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await open(page, `/#/weiz/class/${S.term}/math`);
  await expect(page.getByRole("button", { name: "+ 주차 추가" })).toBeDisabled();
  await expect(page.locator("main .empty a", { hasText: "실전특강 설정" })).toHaveAttribute("href", /\/setup$/);
  await shot(page, "진도_과목없음_주차추가_흐림");
  await open(page, `/#/weiz/class/${S.term}/summary`);
  await expect(page.getByRole("button", { name: "+ 시간대 추가" })).toBeDisabled();
  await expect(page.locator("main .empty")).toContainText("반 · 과목이 없습니다");
  await expect(page.locator("main .empty a", { hasText: "실전특강 설정" })).toHaveAttribute("href", /\/setup$/);
  await expect(page.getByTestId("batch-why")).toHaveCount(0); // 본문이 길을 보이므로 '시간대를 먼저'는 숨김
  await shot(page, "요일틀_반과목없음_시간대추가_흐림");
  await open(page, `/#/weiz/class/${S.term}/detail`);
  await expect(page.getByRole("button", { name: "+ 회차 추가" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "+ 휴강 추가" })).toBeEnabled(); // 휴강은 반 · 과목 없이도 넣는다
  await expect(page.locator("main .empty a", { hasText: "실전특강 설정" })).toHaveAttribute("href", /\/setup$/);
  await shot(page, "날짜별회차_반과목없음_회차추가_흐림");
});

test("2 학생 넣기 창 이름 붙여넣기: 한 명 체크 · 같은 이름 고르기 · 없음", async ({ page, request }) => {
  await call(request, "staffSave", { name: "가상붙강사" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상붙1반" });
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  // 과목 · 반이 생기면 같은 단추가 눌린다
  await open(page, `/#/weiz/class/${S.term}/math`);
  await expect(page.getByRole("button", { name: "+ 주차 추가" })).toBeEnabled();
  await open(page, `/#/weiz/class/${S.term}/summary`);
  await expect(page.getByRole("button", { name: "+ 시간대 추가" })).toBeEnabled();
  await open(page, `/#/weiz/class/${S.term}/roster`);
  await page.getByRole("button", { name: "+ 학생 넣기" }).click();
  const dlg = page.getByRole("dialog", { name: "학생 넣기" });
  await expect(dlg.locator("label.item").first()).toBeVisible();
  const posts: string[] = [];
  page.on("request", (r) => { const b = r.postData() ?? ""; if (b.includes("rosterCandidates")) posts.push(b); });
  // 엑셀 이름 열(둘째 칸은 버림) · 빈 줄 · 같은 줄 두 번 · 명부에 없는 이름
  await dlg.getByLabel("이름 붙여넣기").fill(`가상붙갑\t중2\n가상붙을\n\n가상동명\n가상붙갑\n가상없는이름`);
  await dlg.getByRole("button", { name: "명부에서 찾아 고르기" }).click();
  await expect(dlg.getByTestId("paste-sum")).toHaveText("4명 중 2명 골랐습니다 · 같은 이름 1개는 아래에서 고르세요");
  expect(posts.length, "이름마다 한 번씩(같은 줄은 한 번)").toBe(4);
  await expect(dlg.getByTestId("paste-dup")).toHaveText("같은 이름: 가상동명 2명");
  await expect(dlg.getByTestId("paste-miss")).toContainText("가상없는이름");
  await expect(dlg.locator("label.item", { hasText: "가상붙갑" }).locator("input")).toBeChecked();
  await expect(dlg.locator("label.item", { hasText: "가상붙을" }).locator("input")).toBeChecked();
  const dups = dlg.locator("label.item", { hasText: "가상동명" });
  await expect(dups).toHaveCount(2);
  await expect(dups.locator("input:checked")).toHaveCount(0); // 같은 이름은 저절로 고르지 않음
  await expect(dlg).toContainText("2명 고름");
  await dups.filter({ hasText: "가상두울중" }).locator("input").check();
  await expect(dlg).toContainText("3명 고름");
  await shot(page, "학생추가_이름붙여넣기");
  // '이름 (2)' = 동명 번호로 바로 하나
  await dlg.getByLabel("이름 붙여넣기").fill("가상동명 (1)");
  await dlg.getByRole("button", { name: "명부에서 찾아 고르기" }).click();
  await expect(dlg.getByTestId("paste-sum")).toHaveText("1명 중 1명 골랐습니다");
  await expect(dlg).toContainText("4명 고름");
  await dlg.locator(".df").getByRole("button", { name: "넣기" }).click();
  await expect(page.locator(".toast", { hasText: "4명을 넣었습니다." })).toBeVisible();
  const rows = (await call(request, "rosterList", { course_id: S.course })).rows as J[];
  expect(rows.map((r) => r.student_id).sort()).toEqual([S.stu["가상붙갑"], S.stu["가상붙을"], S.dup1, S.dup2].sort());
  const all = (await call(request, "studentList", {})).rows as J[] | undefined;
  if (all) expect(all.filter((r) => r.name === "가상없는이름")).toHaveLength(0); // 새 학생을 만들지 않음
});

test("3 평가: 기록 없는 학생은 '기록 없음' · 석차 — · 성적 기록 수에 안 셈", async ({ page, request }) => {
  const m = await call(request, "classMeta");
  const cls = m.classes[0].id, sub = m.subjects[0].id, tch = m.staff[0].id;
  // 다섯째 학생(가상붙병)도 반에 넣는다 — 넷 중 갑 · 을만 기록, 동명 둘 · 병은 기록 없음
  await call(request, "rosterAdd", { course_id: S.course, student_ids: [S.stu["가상붙병"]] });
  const rows = (await call(request, "rosterList", { course_id: S.course })).rows as J[];
  for (const r of rows) await call(request, "rosterSave", { course_id: S.course, student_id: r.student_id, ver: r.ver, class_id: cls });
  const ss = await call(request, "sessionSave", { term_id: S.term, on_date: day(-3), start_t: "10:00", end_t: "12:00", week_label: "1주", cells: [{ class_id: cls, subject_id: sub, staff_id: tch }] });
  const sid = ss.sessions.find((x: J) => x.on_date === day(-3)).id;
  await call(request, "recordSave", { session_id: sid, class_id: cls, student_id: S.stu["가상붙갑"], field: "hw", value: "A" });
  await call(request, "recordSave", { session_id: sid, class_id: cls, student_id: S.stu["가상붙을"], field: "att", value: "출석" }); // 출석만 — 점수 흔적은 없어도 기록 있음
  const ev = await call(request, "evalClass", { term_id: S.term, class_id: cls });
  const by = Object.fromEntries((ev.rows as J[]).map((r) => [r.student_id, r]));
  expect([by[S.stu["가상붙갑"]].nrec, by[S.stu["가상붙을"]].nrec, by[S.dup1].nrec, by[S.stu["가상붙병"]].nrec]).toEqual([1, 1, 0, 0]);
  expect(ev.st.n, "반 통계는 기록 있는 둘만").toBe(2);
  expect(by[S.dup1].final, "넣은 값이 하나도 없으면 최종도 없음(항목 186 새 기본)").toBeNull();
  expect(ev.st.final).toBeCloseTo((by[S.stu["가상붙갑"]].final + by[S.stu["가상붙을"]].final) / 2, 6);

  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await open(page, `/#/weiz/class/${S.term}/dash/${cls}`);
  await expect(page.locator(".kpi").first()).toContainText("5명");
  await expect(page.locator(".kpi").first()).toContainText("성적 기록 2명");
  const tr = (name: string) => page.locator("table.ev tbody tr", { has: page.getByText(name, { exact: true }) });
  await expect(page.locator("table.ev tbody tr")).toHaveCount(5);
  for (const nm of ["가상동명", "가상붙병"]) {
    const row = nm === "가상동명" ? page.locator("table.ev tbody tr", { hasText: "가상동명" }) : tr(nm);
    await expect(row.locator("td").last().locator("..")).toContainText("기록 없음");
    await expect(row.first().locator("td").first()).toHaveText("-");
  }
  // 오답노트 미흡 · 이론노트 미흡 칸도 기록 없는 학생은 0 이 아니라 '-'(다른 칸과 같게), 기록 있는 학생은 수
  const heads = await page.locator("table.ev thead th").allInnerTexts();
  for (const h of ["오답노트 미흡", "이론노트 미흡"]) {
    const i = heads.findIndex((x) => x.includes(h));
    expect(i, h).toBeGreaterThan(-1);
    await expect(tr("가상붙병").locator("td").nth(i), `기록 없음 ${h}`).toHaveText("-");
    await expect(tr("가상붙갑").locator("td").nth(i), `기록 있음 ${h}`).toHaveText(/^\d+$/);
  }
  await expect(tr("가상붙갑").locator("td").first()).toHaveText(/^[12]$/);
  // 기록 없는 학생은 어느 정렬이든 맨 아래
  await page.locator("table.ev thead th", { hasText: "총점" }).click();
  await expect(page.locator("table.ev tbody tr").nth(3)).toContainText("기록 없음");
  await expect(page.locator("table.ev tbody tr").nth(1)).not.toContainText("기록 없음");
  await page.locator("table.ev thead th", { hasText: "총점" }).click();
  await expect(page.locator("table.ev tbody tr").nth(1)).not.toContainText("기록 없음");
  await expect(page.locator("table.ev tbody tr").nth(4)).toContainText("기록 없음");
  await expect(page.locator("main")).not.toContainText(/NaN|undefined/);
  await shot(page, "평가_기록없음");
});
