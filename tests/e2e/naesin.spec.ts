// 5-A 화면 시험: 성적 › 내신 첫 화면(센터·학년도·과목·시험 4개, 요약·줄 읽기), 학생 탭 '내신' 구분(계산, 지금 학년도 내신 줄이 있는 학생).
// scores_naesin 영역은 운영에서 꺼져 있다(ready=false). 꺼져 있으면 성적 메뉴에 '모의고사/내신' 고르기가 없고(운영 화면 변화 0),
// 이 시험에서만 켠 뒤 화면을 본다. 센터 범위(소라만 계정)·내신만 있는 계정(고르기 없이 바로 내신)·작업공간 B(센터 고르기 없음)도 본다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, email: string, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
}

test("준비: 모의고사 영역만 켜짐(운영과 같음)·계정·과목·학교·학생·내신 줄", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  S.c = Object.fromEntries(centers.map((c) => [`${c.workspace_id}:${c.name}`, c.id]));
  for (const [e, ms] of [
    ["ns-sadm@test.kr", [{ workspace_id: "weiz", area: "scores_naesin", role: "admin", center_ids: [S.c["weiz:송도"]] }, { workspace_id: "weiz", area: "students", role: "viewer" }]],
    ["ns-vw@test.kr", [{ workspace_id: "weiz", area: "scores_naesin", role: "viewer" }]],
  ] as [string, J[]][]) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: ms });
  }
  for (const c of ["송도", "청라"]) for (const [i, [n, l]] of [["수학", "basic"], ["과학", "basic"]].entries()) await call(request, S.owner, "naesinSubjectSave", { center_id: S.c["weiz:" + c], name: n, layout: l, sort: i + 1 });
  await call(request, S.owner, "naesinSubjectSave", { center_id: S.c["yonsei:세종"], name: "영어", layout: "english" }, "yonsei");
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.c["weiz:송도"]}, '소라중', '중'), ('weiz', ${S.c["weiz:송도"]}, '소라고', '고'), ('weiz', ${S.c["weiz:청라"]}, '다래중', '중')`);
  const stu: string[] = [];
  for (const n of ["내신가", "내신나", "내신다", "내신라"]) stu.push((await call(request, S.owner, "studentSave", { name: n, center_id: S.c["weiz:송도"] })).id);
  const ex = await call(request, S.owner, "naesinExamEnsure", { center_id: S.c["weiz:송도"], school_year: year, semester: 1, period: "중간", subject: "수학" });
  const sid = (n: string) => `(select id from org.schools where name = '${n}')`;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, detail_subject) values
    (${ex.id}, '${stu[0]}', ${S.c["weiz:송도"]}, ${sid("소라중")}, '중2', 100, '정상', '담당A', ''),
    (${ex.id}, '${stu[1]}', ${S.c["weiz:송도"]}, ${sid("소라중")}, '중2', 92.5, '정상', '담당A', ''),
    (${ex.id}, '${stu[2]}', ${S.c["weiz:송도"]}, ${sid("소라고")}, '고1', 81, '정상', '담당B', '수학Ⅰ'),
    (${ex.id}, '${stu[3]}', ${S.c["weiz:송도"]}, ${sid("소라고")}, '고1', 95, '특강신청', '', '수학Ⅰ')`);
  const ch = await call(request, S.owner, "naesinExamEnsure", { center_id: S.c["weiz:청라"], school_year: year, semester: 1, period: "중간", subject: "수학" });
  void ch;
});

// 위쪽 메뉴 [내신] 하나(옛 [성적 › 내신] + 옛 [분석], docs/화면_기준.md 1-2). 왼쪽 = 화면 목록, 센터·학년도·과목·학교·학년·시험 4개는 머리의 조건 줄(3-0).
const cond = (page: Page, name: string) => page.getByRole("group", { name: "조건" }).getByRole("group", { name });
const nav = (page: Page) => page.getByRole("navigation", { name: "내신 화면" });

test("내신 영역이 꺼져 있으면(운영 지금 상태) 위쪽 메뉴에 내신이 없고, 모의고사 화면은 그대로", async ({ page }) => {
  await open(page, "owner@test.kr", "/#/weiz/mock");
  await expect(page.locator("nav.menu")).toContainText("모의고사");
  await expect(page.locator("nav.menu")).not.toContainText("내신");
  await expect(page.locator(".main")).toContainText("학년도 시험이 없습니다");
  await page.goto("/#/weiz/naesin");
  await expect(page.getByTestId("denied")).toBeVisible(); // 꺼진 메뉴 주소는 안내만(성적 입력 화면을 그리지 않음)
  await expect(page.locator(".main")).not.toContainText("성적 입력");
  await shot(page, "62_내신_영역꺼짐_성적화면그대로");
});

test("영역을 켜면: 내신 첫 화면(조건 줄 = 센터·학년도·과목·학교·학년·시험 4개, 요약·줄), 고른 조건은 주소에", async ({ page }) => {
  sql(`update core.workspace_areas set ready = true where area in ('scores_naesin')`);
  await open(page, "owner@test.kr", "/#/weiz/naesin/nonexistent");
  // 없는 세부 주소는 모의고사·실전특강·관리와 같은 안내(shell/denied.ts unknownScreen, 미리 훑기 ②), 주소는 그대로
  await expect(page.getByTestId("denied")).toHaveAttribute("data-kind", "missing");
  await expect(page.getByTestId("denied")).toContainText("‘내신’에 그런 화면이 없습니다");
  await expect(page).toHaveURL(/#\/weiz\/naesin\/nonexistent$/);
  await page.goto("/#/weiz/naesin");
  await expect(page.locator("nav.menu")).toContainText("내신");
  await expect(nav(page).getByRole("link", { name: "성적 입력", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".side select, .side input")).toHaveCount(0); // 왼쪽에는 고르는 칸이 없다
  await page.getByLabel("센터").selectOption({ label: "송도" });
  await expect(page.locator(".main h1")).toHaveText("성적 입력"); // 제목 = 화면 이름(시험·과목은 조건 줄 — 화면_기준 3장 3번)
  await expect.poll(() => decodeURIComponent(page.url())).toMatch(/[?&]s=수학/);
  const kpis = page.locator(".kpis");
  await expect(kpis).toContainText("응시3명");
  await expect(kpis).toContainText("통계에서 뺀 줄 1줄"); // 줄 4 · 응시 3(항목 117: '입력 n명' 대신 통계에서 뺀 줄 수 — 같은 수 두 번 없게)
  await expect(kpis).toContainText("평균91.2"); // (100+92.5+81)/3 = 91.1666 → 원본 f1 = 91.2 (특강신청 95 는 빠짐, C-03)
  await expect(kpis).toContainText("만점1명");
  await expect(kpis).toContainText("90점 이상2명");
  await expect(kpis).toContainText("66.7%");
  // 중·고 줄이 같이 있으면 표가 중학교 · 고등학교 두 덩이(항목 117 총괄 12-19) — 두 표를 합쳐 셈, 고등 열은 고등학교 표에만
  const t = page.locator('table[aria-label^="내신 성적"]');
  await expect(t.locator("tbody tr[data-row]")).toHaveCount(4);
  await expect(page.locator(".content")).toContainText("90점대");
  await expect(page.locator(".content")).toContainText("특강신청");
  await expect(page.getByRole("table", { name: "내신 성적 고등학교" }).locator("thead")).toContainText("상세 과목");
  const ex = cond(page, "시험");
  await expect(ex.getByRole("button", { name: "1학기 중간" })).toHaveAttribute("aria-pressed", "true");
  await expect(ex.getByRole("button", { name: "1학기 중간" })).toHaveAttribute("title", "4명"); // 기록이 있는 시험 표시
  await shot(page, "63_내신_첫화면_요약과줄");
  await ex.getByRole("button", { name: "2학기 기말" }).click();
  await expect(page.locator(".main")).toContainText("이 시험에 입력된 성적이 없습니다");
  await page.getByRole("group", { name: "조건" }).getByLabel("과목").selectOption("과학"); // 과목은 고르기 칸(항목 117 — 시험만 늘 보이는 탭)
  await expect(page.locator(".main h1")).toHaveText("성적 입력");
  await expect.poll(() => decodeURIComponent(page.url())).toMatch(/[?&]e=2-기말/);
  await expect.poll(() => decodeURIComponent(page.url())).toMatch(/[?&]s=과학/);
  // 같은 메뉴 안에서 화면을 옮겨도 고른 조건이 이어진다
  await nav(page).getByRole("link", { name: "성적 통계", exact: true }).click();
  await expect(cond(page, "시험").getByRole("button", { name: "2학기 기말" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: "조건" }).getByLabel("과목")).toHaveValue("과학");
  // 새로 열어도(주소 그대로) 풀리지 않는다
  await page.reload();
  await expect(page.locator(".cond-v")).toContainText(`${year}학년도 · 과학`); // 무엇을 보는지는 조건 줄 요약(제목은 화면 이름)
  // 시험은 요약 글이 아니라 늘 보이는 시험 탭에(요약에 두 번 적지 않음 — 항목 117 총괄 12-19 P5)
  await expect(page.locator(".cond-v")).not.toContainText("2학기 기말");
  await expect(cond(page, "시험").getByRole("button", { name: "2학기 기말" })).toHaveAttribute("aria-pressed", "true");
  await page.locator("nav.menu").getByRole("link", { name: "모의고사" }).click();
  await expect(page.locator(".main")).toContainText("학년도 시험이 없습니다");
});

test("센터 범위(소라만)·내신만 있는 계정·학생 탭 '내신' 구분", async ({ page }) => {
  await open(page, "ns-sadm@test.kr", "/#/weiz/naesin");
  await expect(page.locator("nav.menu")).not.toContainText("모의고사"); // 모의고사 권한이 없으면 메뉴 없음
  await expect(page.locator(".cond-v")).toContainText("수학");
  await expect(cond(page, "시험").getByRole("button", { name: "1학기 중간" })).toHaveAttribute("aria-pressed", "true"); // 시험은 요약이 아니라 늘 보이는 시험 탭(항목 117 P5)
  await expect(page.getByLabel("센터")).toHaveCount(0); // 볼 수 있는 센터가 하나면 고르기 없음
  await expect(page.locator('table[aria-label^="내신 성적"]').locator("tbody tr[data-row]")).toHaveCount(4);
  await shot(page, "64_내신_소라만계정");
  await page.goto("/#/weiz/students");
  const pick = page.getByRole("combobox", { name: "구분" });
  await expect(pick).toContainText("내신 · 4명");
  await pick.selectOption("naesin");
  await expect(page.locator(".main")).toContainText("내신가");
  await shot(page, "65_학생_구분_내신4");
});

test("작업공간 B: 센터 고르기 없이 영어 과목", async ({ page }) => {
  await open(page, "owner@test.kr", "/#/yonsei/naesin");
  await expect(page.getByLabel("센터")).toHaveCount(0);
  await expect(page.getByRole("group", { name: "조건" }).getByLabel("과목")).toHaveValue("영어");
  await expect(page.locator(".cond-v")).toContainText("영어");
  await expect(page.locator(".main")).toContainText("이 시험에 입력된 성적이 없습니다");
  await expect(page.locator(".main"), "학교가 없으면 표의 빈 줄에서 안내(고르기 줄 아님)").toContainText("이 센터에 등록된 학교가 없습니다");
  await expect(page.locator(".cond")).not.toContainText("없습니다");
  await shot(page, "66_내신_작업공간 B_센터고르기없음");
});

test("좁은 화면(1100px 아래): 펼친 왼쪽에서 화면을 고르면 왼쪽이 저절로 닫히고, 시험은 조건 줄에서 바로 고름", async ({ page }) => {
  await open(page, "owner@test.kr", "/#/weiz/naesin");
  await page.setViewportSize({ width: 900, height: 860 });
  await expect(page.locator("aside.side.mini")).toHaveCount(1);
  await page.getByRole("button", { name: "화면 목록 펼치기" }).click();
  await expect(page.locator("aside.side.over")).toHaveCount(1);
  await nav(page).getByRole("link", { name: "성적 통계", exact: true }).click();
  await expect(page.locator(".main h1")).toHaveText("성적 통계");
  await expect(page.locator(".main .crumb")).toHaveCount(0); // 왼쪽 화면 목록이 있는 화면은 경로 글을 두지 않음(총괄 결정 12-19 — 위 띠·왼쪽 목록이 자리를 알림)
  await expect(page.locator("aside.side.mini")).toHaveCount(1);
  await shot(page, "67_내신_좁은화면_화면고르면_왼쪽닫힘");
  await nav(page).getByRole("link", { name: "성적 입력", exact: true }).click();
  await cond(page, "시험").getByRole("button", { name: "1학기 기말" }).click();
  await expect(cond(page, "시험").getByRole("button", { name: "1학기 기말" })).toHaveAttribute("aria-pressed", "true"); // 시험은 요약 글이 아니라 탭에(P5)
  const gr = page.getByRole("group", { name: "조건" }).getByLabel("학년", { exact: true }); // 학년은 고르기 칸(항목 117 — 시험만 늘 보이는 탭)
  await gr.selectOption({ label: "1학년" });
  await expect(gr.locator("option:checked")).toHaveText("1학년");
  // 넓은 화면에서는 왼쪽이 펼쳐진 채
  await page.setViewportSize({ width: 1360, height: 860 });
  await cond(page, "시험").getByRole("button", { name: "2학기 중간" }).click();
  await expect(cond(page, "시험").getByRole("button", { name: "2학기 중간" })).toHaveAttribute("aria-pressed", "true"); // 시험은 요약 글이 아니라 탭에(P5)
  await expect(page.locator("aside.side.mini")).toHaveCount(0);
});

test("관리 › 변경 기록: 화면에 보이는 한국어 칸 이름·값·센터 이름으로도 찾아짐(기록 원문은 영어 칸 이름)", async ({ page }) => {
  // 가상 기록 3줄(시험 DB에만): 원문은 문항 분석 서버 log(...)가 남기는 모양 그대로(영어 칸 이름·코드 값)
  sql(`insert into core.audit_log(email, workspace_id, area, action, detail) values
    ('owner@test.kr','weiz','analysis','문항 분석 저장','{"key": "가상고A 1학기 중간", "n": 25, "force": false}'),
    ('owner@test.kr','weiz','analysis','문항 분석 선택 목록 저장','{"kind": "unit", "subject": "가상과목B", "level": "중", "n": 3}'),
    ('owner@test.kr','weiz','analysis','학원 표시 이름 저장', jsonb_build_object('center_id', (select id from org.centers where workspace_id = 'weiz' and name = '송도'), 'memo', '가상C'))`);
  await open(page, "owner@test.kr", "/#/weiz/admin/logs");
  const t = page.locator(".card table");
  const search = async (q: string) => { const i = page.getByLabel("검색", { exact: true }); await i.fill(q); await i.press("Enter"); };
  await search("문항 수"); // 원문은 "n" — 화면에는 '문항 수'
  await expect(t).toContainText("가상고A");
  await expect(t).toContainText("문항 수: 25");
  await expect(t).not.toContainText("가상과목B"); // 같은 "n" 이라도 선택 목록 저장에서는 '항목 수'로 보이므로 빠짐
  await search("단원"); // 원문은 "unit"
  await expect(t).toContainText("가상과목B");
  await expect(t).not.toContainText("가상고A");
  await search("덮어씀"); // 원문은 "force"
  await expect(t).toContainText("가상고A");
  await search("송도"); // 원문은 센터 번호
  await expect(t).toContainText("가상C");
  await search("가상과목B"); // 원문 그대로의 값도 전처럼 찾아짐
  await expect(t).toContainText("가상과목B");
  // 미리 훑기 ⑨: 검색·종류는 머리 조건 줄에 있고 주소에 남는다(새로 열어도 그대로)
  await expect(page.locator(".head .cond").getByLabel("검색", { exact: true })).toHaveValue("가상과목B");
  await expect(page).toHaveURL(/admin\/logs\?q=/);
  await page.reload();
  await expect(page.getByLabel("검색", { exact: true })).toHaveValue("가상과목B");
  await expect(t).toContainText("가상과목B");
  await expect(t).not.toContainText("가상고A");
  // 입시 기록의 track_id·school 은 한국어로, 표에 없는 칸 이름은 영어 그대로 내보내지 않음
  sql(`insert into core.audit_log(email, workspace_id, area, action, detail) values
    ('owner@test.kr','weiz','admission','자소서 문항 저장','{"track_id": 7, "school": "가상학교D", "zz_new_key": 1}')`);
  await search("가상학교D");
  await expect(t).toContainText("입시 등록 번호: 7");
  await expect(t).toContainText("학교: 가상학교D");
  await expect(t).toContainText("기타 항목: 1");
  await expect(t).not.toContainText("track_id");
  await expect(t).not.toContainText("zz_new_key");
  await shot(page, "68_관리_변경기록_한국어검색");
});
