// 찾기 시험 아홉째에서 고친 것: 홈 › 이어서 하기의 줄이 그 줄 이름이 말하는 일을 하는 화면을 연다('합불 고치기' 줄이 생기부를 열던 것) — 기록 종류마다 실제로 눌러 열린 화면의 제목과 그 학생을 본다
//   · 작업공간 B 홈 '오늘 일일보고' 판의 누르는 곳 둘(일별 보고 · 월별 보고) · 관리 대상 한 학생 보기의 띠에 전체 몇 건 가운데 몇 건인지. 자료는 모두 가상.
import { type APIRequestContext, expect as baseExpect, type Locator, test, type Page } from "@playwright/test";
import { call, type J, OWNER, seedBase, seedNormal, sql } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";

const expect = baseExpect.configure({ timeout: 20_000 }); // 첫 불러오기가 느린 컴퓨터
const S: J = {};
const YEAR = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());
const SIZES = [1707, 1280];
let api: (rq: APIRequestContext, action: string, body?: J, ws?: string) => Promise<J>;

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  Object.assign(S, await seedNormal(request, owner, me));
  api = (rq, action, body = {}, ws = S.wsA) => call(rq, owner, action, body, ws);
  const m = await api(request, "classMeta");
  S.term = (m.terms as J[]).find((t) => t.name === "가상 학기")!.id;
  S.math = (m.subjects as J[]).find((x) => x.name === "대수")!.id;
  S.sci = (m.subjects as J[]).find((x) => x.name === "물리")!.id;
  const t = await api(request, "classTerm", { term_id: S.term });
  S.ses = (t.sessions as J[])[0].id;
  S.sesDay = (t.sessions as J[])[0].on_date;
  const rows = (await api(request, "admList", { school_year: YEAR + 2 })).rows as J[];
  S.adm = rows.find((r) => r.student_id === S.ids[0]);
  S.mock = ((await api(request, "mockList")).rows as J[]).find((e) => e.school_year === YEAR)?.id;
});
const clear = () => sql("delete from assess.attempt_log; delete from exam_analysis.paper_log; delete from class.change_log; delete from core.audit_log");
/** 이어서 하기에 줄이 하나만 남게: 지금까지의 기록을 지우고(시험 DB) 하나를 넣는다. detail 은 서버가 남기는 모양 그대로 */
function only(area: string, action: string, detail: J, ws = S.wsA): void {
  clear();
  sql(`insert into core.audit_log (email, workspace_id, area, action, detail) values ('${OWNER.email}', '${ws}', '${area}', '${action}', '${JSON.stringify(detail)}'::jsonb)`);
}
const shots = async (page: Page, n: string) => {
  for (const w of SIZES) {
    await page.setViewportSize({ width: w, height: 897 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${n} ${w} 옆으로 넘침`).toBe(true);
    // 나타나는 중에 흐리게 찍히지 않게(스크롤에 묶인 움직임은 끝나지 않으므로 1초까지만)
    await page.evaluate(() => Promise.race([Promise.allSettled(document.getAnimations().map((a) => a.finished)), new Promise((r) => setTimeout(r, 1000))]).then(() => undefined));
    await page.screenshot({ path: `test-results/shots/find9_${n}_${w}.png` });
  }
  await page.setViewportSize({ width: 1707, height: 897 });
};
async function start(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, OWNER.email, OWNER.email);
  await expect(page.locator(".home .ht-head")).toBeVisible();
}
/** 홈을 새로 받아 이어서 하기의 그 줄(하나뿐)을 누른다 */
async function press(page: Page, did: string, shot = ""): Promise<void> {
  await page.goto(`/#/${S.wsA}/home`);
  await page.reload();
  const row = page.locator(".home-recent .hr-list a");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(did);
  if (shot) await shots(page, shot);
  await row.click();
}
/** 화면에 보이는 이름이 기록 이름과 다른 것(lib/action_names.ts) */
const SHOWN: Record<string, string> = { "업무 일정 저장": "일정 저장", "주차 일괄 생성": "여러 주 수업 한꺼번에 만들기" };
const h1 = (page: Page) => page.locator(".main h1").first();
const tab = (page: Page, name: string): Locator => page.locator(".main").getByRole("tab", { name, exact: true });
const body = (page: Page) => page.locator(".main table tbody tr");

test("이어서 하기 › 입시: 합불 · 입시 정보 · 끝냄은 지원·합격의 그 학생 줄, 자소서는 그 학생 자소서, 생기부는 생기부", async ({ page, request }) => {
  test.setTimeout(240_000);
  await start(page);
  const a = S.adm;
  const name = "가상학생11", isApply = async (y: number) => {
    await expect(h1(page)).toContainText("합격·링크");
    await expect(page).toHaveURL(new RegExp(`/apply\\?y=${y}&s=${a.student_id}`));
    await expect(body(page)).toHaveCount(1);
    await expect(body(page).first()).toContainText(name);
  };
  // 합불 고치기: 실제로 고쳐서 남은 기록 → 누르면 그 자리에서 이어서 고칠 수 있음(합불 고르기 칸)
  clear();
  const cur = ((await api(request, "admList", { school_year: YEAR + 2 })).rows as J[]).find((r) => r.track_id === a.track_id)!;
  await api(request, "admPassSave", { track_id: a.track_id, key: "result_1st", value: "합", ver: cur.ver });
  await press(page, "합불 고치기", "1_홈_합불고치기");
  await isApply(YEAR + 2);
  await expect(page.locator(".main select.pass").first()).toBeVisible();
  await shots(page, "1_누른화면_지원합격");
  only("admission", "입시 정보 고치기", { track_id: a.track_id });
  await press(page, "입시 정보 고치기");
  await isApply(YEAR + 2);
  // 끝낸 등록도 그 학생 줄이 보인다(끝낸 학생도 보기)
  sql(`update people.student_tracks set status = 'done' where id = ${a.track_id}`);
  only("admission", "입시 관리 끝냄", { track_id: a.track_id });
  await press(page, "입시 관리 끝냄");
  await isApply(YEAR + 2);
  await expect(page.getByLabel("끝낸 학생도 보기")).toBeChecked();
  await shots(page, "1_누른화면_끝낸학생");
  sql(`update people.student_tracks set status = 'active' where id = ${a.track_id}`);
  only("admission", "입시 다시 관리", { track_id: a.track_id });
  await press(page, "입시 다시 관리");
  await isApply(YEAR + 2);
  for (const act of ["자소서 첨삭 달기", "자소서 저장", "자소서 최종 제출", "자소서 선생님 잠금"]) {
    only("admission", act, { track_id: a.track_id });
    await press(page, act);
    await expect(page).toHaveURL(new RegExp(`/essay/${a.student_id}/${a.track_id}`));
    await expect(h1(page)).toContainText(name);
  }
  await shots(page, "1_누른화면_자소서");
  only("admission", "생기부 진단", { student_id: a.student_id });
  await press(page, "생기부 진단");
  await expect(page).toHaveURL(new RegExp(`/record/${a.student_id}`));
  await expect(h1(page)).toContainText(name);
});

test("이어서 하기 › 실전특강 · 모의고사: 진도 · 조치 · 시간표 · 일정 · 총평 · 지망 · 시험 설정이 그 일을 하는 화면", async ({ page, request }) => {
  test.setTimeout(240_000);
  await start(page);
  // 조치 기록: 실제로 남긴 기록 → 관리 대상(전체 — 막 조치한 줄도 보임)
  clear();
  const al = ((await api(request, "alertsTerm", { term_id: S.term })).alerts as J[]).find((x) => x.student_id === S.ids[0])!; // 화면의 [조치 기록 쓰기]와 같게 그 경보에
  await api(request, "followupSave", { term_id: S.term, student_id: S.ids[0], subject_id: al.subject_id, staff_id: null, on_date: TODAY, kind: "보충수업", body: "가상 보충 40분", alert_key: al.id });
  await press(page, "조치 기록", "2_홈_조치기록");
  await expect(h1(page)).toHaveText("평가");
  await expect(tab(page, "관리 대상")).toHaveAttribute("aria-selected", "true");
  await expect(body(page).filter({ hasText: "가상 보충 40분" }).first()).toContainText("가상학생11");
  await shots(page, "2_누른화면_관리대상");
  const plan = async (cat: string) => {
    await expect(h1(page)).toHaveText("진도·안내장");
    await expect(page.getByRole("table", { name: `${cat} 진도 표` })).toBeVisible();
  };
  for (const [act, d, cat] of [["진도 저장", { subject_id: S.math }, "수학"], ["진도 저장", { subject_id: S.sci }, "과학"], ["진도 주차 저장", { category: "과학" }, "과학"]] as [string, J, string][]) {
    only("class", act, { term_id: S.term, ...d });
    await press(page, act);
    await plan(cat);
  }
  await shots(page, "2_누른화면_진도_과학");
  for (const [area, act, d, title, t] of [
    ["class", "업무 일정 저장", { on_date: S.sesDay }, "수업 현황", "달력"],
    ["class", "시간표 요약 저장", {}, "시간표", "요일별 시간표"],
    ["class", "시간표 상세 저장", { session_id: S.ses, on_date: S.sesDay }, "시간표", "날짜별 수업"],
    ["class", "휴강 저장", { session_id: S.ses, on_date: S.sesDay }, "시간표", "날짜별 수업"],
    ["class", "주차 일괄 생성", {}, "시간표", "날짜별 수업"],
    ["scores_weekly", "리포트 총평 저장", { k: 1 }, "학생 리포트", "리포트"],
    ["scores_weekly", "지망 학교 저장", {}, "평가", "반별 성적"],
  ] as [string, string, J, string, string][]) {
    only(area, act, { [area === "class" ? "term_id" : "term"]: S.term, ...d });
    await press(page, SHOWN[act] ?? act);
    await expect(h1(page), act).toHaveText(title);
    await expect(tab(page, t), act).toHaveAttribute("aria-selected", "true");
    if (act === "시간표 상세 저장") {
      await expect(page.locator(`tr.here[data-ses="${S.ses}"]`)).toBeVisible();
      await shots(page, "2_누른화면_날짜별회차");
    }
  }
  only("scores_mock", "모의 시험 설정", { id: S.mock });
  await press(page, "모의고사 시험 설정");
  await expect(page).toHaveURL(new RegExp(`/mock/${S.mock}/settings`));
  await expect(h1(page)).toHaveText("모의고사 설정");
  await shots(page, "2_누른화면_모의고사설정");
});

test("작업공간 B 홈 › 오늘 일일보고: 위는 오늘 일별 보고 · 아래 '마감 전'은 그 달 월별 보고(마감하는 곳)", async ({ page }) => {
  await start(page);
  const card = page.locator('.hm-prog [data-key="daily"]'), home = async () => { await page.goto(`/#/${S.wsB}/home`); await expect(card).toBeVisible(); };
  await home();
  const links = card.getByRole("link");
  await expect(links).toHaveCount(2);
  await expect(links.nth(0)).toContainText("일별 보고");
  await expect(links.nth(1)).toContainText(`${Number(TODAY.slice(5, 7))}월 마감 전`);
  await expect(links.nth(1)).toContainText("월별 보고");
  // 누르는 곳 둘이 겹치지 않고 사이에 줄이 있다
  const [p, q] = [(await links.nth(0).boundingBox())!, (await links.nth(1).boundingBox())!];
  expect(q.y).toBeGreaterThanOrEqual(p.y + p.height - 0.5);
  expect(await links.nth(1).evaluate((e) => parseFloat(getComputedStyle(e).borderTopWidth))).toBeGreaterThan(0);
  await shots(page, "3_홈_일일보고칸");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(links.nth(1)).toBeVisible();
  await page.screenshot({ path: "test-results/shots/find9_3_홈_일일보고칸_390.png" });
  await page.setViewportSize({ width: 1707, height: 897 });
  await links.nth(1).click();
  await expect(h1(page)).toHaveText("월별 보고");
  await expect(page).toHaveURL(new RegExp(`/daily/month\\?d=${TODAY}`));
  await expect(page.getByRole("button", { name: "이 달 마감" })).toBeVisible();
  await shots(page, "3_누른화면_월별보고");
  await home();
  await links.nth(0).click();
  await expect(h1(page)).toHaveText("일별 보고");
  await expect(page).toHaveURL(new RegExp(`/daily/day\\?d=${TODAY}`));
});

test("관리 대상 › 한 학생만 볼 때: 띠의 전체 건수 = 왼쪽 [평가] 숫자, 그 학생 건수 = 표 줄 수", async ({ page }) => {
  await start(page);
  await page.goto(`/#/${S.wsA}/class/${S.term}/care/class/all?f=open`);
  await expect(body(page).first()).toBeVisible();
  const all = await body(page).count(), mine = await body(page).filter({ hasText: "가상학생11" }).count();
  expect(all).toBeGreaterThan(mine);
  const badge = page.getByRole("navigation").getByRole("link", { name: /^평가/ });
  await expect(badge).toContainText(String(all));
  await page.goto(`/#/${S.wsA}/class/${S.term}/care/class/all?f=open&s=${S.ids[0]}`);
  await expect(page.getByTestId("care-one")).toContainText(`가상학생11 학생의 것만 보입니다. 처리할 것 전체 ${all}건 가운데 ${mine}건입니다.`);
  await expect(body(page)).toHaveCount(mine);
  await expect(badge).toContainText(String(all));
  await shots(page, "4_관리대상_한학생");
});
