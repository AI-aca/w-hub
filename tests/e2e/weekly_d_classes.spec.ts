// 반 이름·반 개수 화면 시험: 반이 3개일 때와 5개일 때 시간표·진도·주간 기록(입력 · 입력 현황)·평가 대시보드·리포트·집중관리·과목 경보·반편성·엑셀 백업이 깨지지 않는지.
// 이어서 설정 화면에서 반 이름·약어 바꾸기, 순서 바꾸기, 묶인 자료가 있는 반 숨기기를 해 본다.
// 자료는 서버 기능으로 넣는다(정해진 가짜 자료, 실제 학생 아님). 파일마다 DB 를 비우고(resetDb) 스스로 과정·강사·학생을 만든다.
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { SHEET_MODES } from "./sheet_rules";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
const ORIGIN = WEB;
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const dlg = (page: Page) => page.locator("dialog[open]");

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: ORIGIN }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: ORIGIN }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

const SAT = ["2026-03-07", "2026-03-14", "2026-03-21", "2026-03-28"];
const next = (d: string) => new Date(Date.parse(d + "T00:00:00Z") + 86400e3).toISOString().slice(0, 10);
const FAM = ["가", "나", "다", "라", "마", "바", "사", "아", "자", "차"];

/** 반 n 개짜리 과정 하나: 반마다 학생 2명, 시간표 요약 1줄, 모의 4주(수학·과학), 진도 1주, 성적·조치 기록 */
async function build(rq: APIRequestContext, n: number): Promise<J> {
  const course = `반 ${n}개 시험과정`;
  await call(rq, "classSetup", { kind: "course", name: course });
  const c = (await call(rq, "classMeta")).courses.find((x: J) => x.name === course).id;
  await call(rq, "classSetup", { kind: "term", course_id: c, name: `[시험] 반 ${n}개`, starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(rq, "classSetup", { kind: "subject", course_id: c, name: "대수", category: "수학" });
  await call(rq, "classSetup", { kind: "subject", course_id: c, name: "물리", category: "과학" });
  for (let i = 1; i <= n; i++) await call(rq, "classSetup", { kind: "class", course_id: c, name: `W${i}반`, short: `W${i}`, sort: i });
  const m = await call(rq, "classMeta");
  const term = m.terms.find((t: J) => t.course_id === c).id;
  const cls = m.classes.filter((k: J) => k.course_id === c).map((k: J) => k.id as number);
  const sub = (x: string) => m.subjects.find((s: J) => s.course_id === c && s.name === x).id;
  const stf = (x: string) => m.staff.find((s: J) => s.name === x).id;
  const math = sub("대수"), sci = sub("물리");
  await call(rq, "rulesSave", { course_id: c, ...SHEET_MODES, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 },
    note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 }, mock_default: { [math]: 40, [sci]: 30 } });
  await call(rq, "slotSave", { term_id: term, weekday: 6, start_t: "10:00", end_t: "12:00", cells: cls.map((k: number) => ({ class_id: k, subject_id: math, staff_id: stf("반수학") })) });
  const sess: J[] = [];
  for (const [i, d] of SAT.entries()) {
    const a = await call(rq, "sessionSave", { term_id: term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주`, mock: true, cells: cls.map((k: number) => ({ class_id: k, subject_id: math, staff_id: stf("반수학") })) });
    const b = await call(rq, "sessionSave", { term_id: term, on_date: next(d), start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주`, mock: true, cells: cls.map((k: number) => ({ class_id: k, subject_id: sci, staff_id: stf("반과학") })) });
    sess.push({ math: a.sessions.find((x: J) => x.on_date === d).id, sci: b.sessions.find((x: J) => x.on_date === next(d)).id });
  }
  // 주간 기록의 주 = 진도 수학 주차: 회차 저장이 같은 이름('1주' …)으로 같이 만든다(총괄 결정 12-21 — timetable.ts ensureWeek). 진도는 '1주'에 넣는다
  const wk = (await call(rq, "classTerm", { term_id: term })).weeks.find((w: J) => w.category === "수학" && w.label === "1주").id;
  for (const k of cls) await call(rq, "currSave", { week_id: wk, subject_id: math, class_id: k, content: `진도 ${k}`, ver: 0 });
  const stu: J = {};
  for (const [ci, k] of cls.entries()) {
    stu[k] = [];
    for (let j = 0; j < 2; j++) {
      const s = await call(rq, "studentSave", { name: `${FAM[ci]}반${n}학생${j + 1}` });
      await call(rq, "rosterAdd", { course_id: c, student_ids: [s.id] });
      const r = (await call(rq, "rosterList", { course_id: c })).rows.find((x: J) => x.student_id === s.id);
      await call(rq, "rosterSave", { course_id: c, student_id: s.id, ver: r.ver, class_id: k });
      stu[k].push(s.id);
    }
  }
  for (const [w, x] of sess.entries()) for (const [ci, k] of cls.entries()) {
    const pct = (j: number) => Math.max(20, 90 - ci * 8 - j * 15 - (j ? w * 6 : 0));
    await call(rq, "recordsPaste", { session_id: x.math, class_id: k, field: "mock", rows: stu[k].map((sid: string, j: number) => ({ student_id: sid, value: Math.round(40 * pct(j) / 100) })) });
    await call(rq, "recordsPaste", { session_id: x.sci, class_id: k, field: "mock", rows: stu[k].map((sid: string, j: number) => ({ student_id: sid, value: Math.round(30 * pct(j) / 100) })) });
    await call(rq, "recordsPaste", { session_id: x.math, class_id: k, field: "test", rows: stu[k].map((sid: string, j: number) => ({ student_id: sid, value: pct(j) })) });
  }
  // 실전특강 시험 = 학기에 이은 모의고사(총괄 결정 12-19): 수업 칸 원점수와 같은 값을 주마다 한 회로. 학년도는 반 개수마다 따로(같은 작업공간에서 겹치지 않게)
  for (const [w, d] of SAT.entries()) {
    const rows = cls.flatMap((k: number, ci: number) => stu[k].map((sid: string, j: number) => {
      const p = Math.max(20, 90 - ci * 8 - j * 15 - (j ? w * 6 : 0));
      return { student_id: sid, m: Math.round(40 * p / 100), s: Math.round(30 * p / 100) };
    }));
    await seedTermMock((a, b) => call(rq, a, b), { term_id: term, school_year: 2080 + n, round: w + 1, date: d, mathMax: 40, sciMax: 30, rows });
  }
  await call(rq, "followupSave", { term_id: term, student_id: stu[cls[0]][1], subject_id: math, staff_id: stf("반수학"), on_date: "2026-03-25", kind: "보충수업", body: "오답 보충" });
  const rep = await seedReport((a, b) => call(rq, a, b), term);
  return { course: c, term, cls, stu, rep };
}

test("준비: 반 3개 과정·반 5개 과정을 서버 기능으로 넣기", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  await call(request, "staffSave", { name: "반수학" }); await call(request, "staffSave", { name: "반과학" });
  S[3] = await build(request, 3);
  S[5] = await build(request, 5);
});

async function ownerAt(page: Page, term: number, path: string) {
  await page.goto(`/#/weiz/class/${term}/${path}`);
}

for (const n of [3, 5]) {
  test(`반 ${n}개: 수업·평가 화면이 모두 반 ${n}개로 나옴`, async ({ page, request }) => {
    const errs: string[] = [];
    page.on("pageerror", (e) => errs.push(String(e)));
    await prepare(page);
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
    const T = S[n].term;
    const heading = (t: string) => expect(page.getByRole("heading", { name: t, exact: true })).toBeVisible();

    await ownerAt(page, T, "summary"); await heading("시간표");
    await expect(page.locator("table.tt thead th")).toHaveCount(n + 2); // 요일·시간 · 반들 · 고치기(원장은 고칠 수 있음)
    await expect(page.locator("table.tt thead")).toContainText(`W${n}반`);
    await shot(page, `60_반${n}개_시간표요약`);
    await ownerAt(page, T, "detail"); await heading("시간표");
    await expect(page.locator("table.tt thead th")).toHaveCount(n + 6); // 주차 · 날짜 · 시간 · 반들 · 모의고사 · 해설 수업 날 · 고치기(구분 칸은 '중요' 회차가 있을 때만)
    await ownerAt(page, T, "math"); await heading("진도·계획");
    await expect(page.getByLabel(`1주 W${n}반`)).toHaveValue(`진도 ${S[n].cls[n - 1]}`);
    await shot(page, `61_반${n}개_진도`);
    // 옛 성적 입력 · 입력 현황 = 주간 기록(옛 주소는 같은 보기로)
    await ownerAt(page, T, "input"); await heading("주간 기록");
    await expect(page.locator("table.wk tbody tr")).toHaveCount(2);
    await ownerAt(page, T, "status"); await heading("주간 기록");
    const st = page.getByRole("table", { name: "주간 기록 안 쓴 곳" });
    await expect(st.locator("thead th")).toHaveCount(n * 2 + 3); // 주차 · 시작 날짜 · 때 + 반마다 수학·과학
    await expect(st.locator("thead th").last()).toContainText(`W${n}반`);
    await expect(st.locator("thead th").last()).toHaveAttribute("title", "반과학");
    await shot(page, `62_반${n}개_입력현황`);
    await ownerAt(page, T, `dash/${S[n].cls[n - 1]}`); await heading("평가 기록 대시보드");
    const clsPick = page.locator(".head .cond").getByLabel("반", { exact: true });
    await expect(clsPick.locator("option")).toHaveText(["전체", ...Array.from({ length: n }, (_, i) => `W${i + 1}반`)]); // 맨 앞은 "전체"(원장님 12-31). 평가의 반 고르기는 고르기 칸(보기 탭과 모양을 나눔)
    await expect(clsPick).toHaveValue(String(S[n].cls[n - 1]));
    await expect(page.locator("table.ev tbody tr")).toHaveCount(2);
    await shot(page, `63_반${n}개_평가_반명단`);
    await ownerAt(page, T, `report/${S[n].cls[n - 1]}/${S[n].rep}`); await heading("학생 리포트");
    await expect(clsPick.locator("option")).toHaveCount(n); // 리포트의 반 고르기도 고르기 칸(0044)
    // 학생 리포트는 목록 → 이름을 누르면 보기 창(화면_기준 4-8): 창 안 리포트의 반 표시
    await page.locator(".rp-list button.pv-open").first().click();
    await expect(page.locator("dialog.pv .rp-id .pill.t").first()).toHaveText(`W${n}반`);
    await shot(page, `65_반${n}개_리포트`);
    await page.locator("dialog.pv").getByRole("button", { name: "닫기", exact: true }).click();
    await expect(page.locator("dialog.pv")).toHaveCount(0);
    // 평가 › 관리 대상(옛 집중관리 · 과목 경보): 반 고르기 = 전체 + 반 n개 · 반 하위 5(반에 2명 — 5명 이하라 반 평균보다 낮은 학생2 만, 원장님 12-22 18번)
    await ownerAt(page, T, "care/class/all?f=all"); await heading("평가 기록 대시보드");
    await expect(page.locator(".head .cond").getByLabel("반", { exact: true }).locator("option")).toHaveCount(n + 1);
    await expect(page.locator("table.fu tbody tr[data-kind=\"low5\"]")).toHaveCount(n);
    await expect(page.locator("table.fu tbody tr[data-kind=\"low5\"]").filter({ hasText: "학생1" })).toHaveCount(0);
    await shot(page, `66_반${n}개_관리대상`);
    await ownerAt(page, T, "care/teacher/all"); await heading("평가 기록 대시보드");
    await shot(page, `67_반${n}개_관리대상_선생님별`);
    await ownerAt(page, T, "roster"); await heading("학생·반편성");
    await expect(page.locator(`.kpi[title="W${n}반"] .v`)).toHaveText("2명"); // 위 숫자 칸: 반마다 인원
    await shot(page, `68_반${n}개_반편성`);
    // 조건 줄 거르기(짜임 4-4 · 7절): 반 · 이름 찾기 → 줄 수 · 거른 뒤 빈 칸 글. 끝나면 전체로 되돌림(고름은 창 안에서 기억)
    const rc = page.locator(".head .cond");
    await rc.getByLabel("반", { exact: true }).selectOption({ label: `W${n}반` });
    await expect(page.locator("table.roster tbody tr")).toHaveCount(2);
    await rc.getByLabel("명단에서 검색").fill("가상없는이름");
    await expect(page.locator(".content .empty")).toContainText("조건에 맞는 학생이 없습니다");
    await rc.getByLabel("명단에서 검색").fill("");
    await rc.getByLabel("반", { exact: true }).selectOption("all");
    await expect(page.locator("table.roster tbody tr")).toHaveCount(2 * n);
    // 엑셀 백업(서버): 반 이름이 시트에 들어가고 반 수와 관계없이 시트 7개(복습 테스트 더함)
    const b = await call(request, "weeklyBackup", { term_id: T });
    expect(b.sheets.length).toBe(7);
    expect(JSON.stringify(b.sheets)).toContain(`W${n}반`);
    expect(errs, "화면 오류 없음").toEqual([]);
  });
}

test("설정: 반 이름·약어 바꾸기 → 기존 기록에 바로 반영, 순서 바꾸기, 학생이 남은 반은 막고 옮긴 뒤 숨기기", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  const T = S[3].term;
  await ownerAt(page, T, "setup");
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "반", exact: true }) });
  const rows = card.locator("tbody tr"); // 반 표: 반 · 짧은 이름 · 쓰임(학생 · 시간표 · 진도 · 성적 칸) · 담임 · 고치기 · 올리기 · 내리기
  await expect(rows).toHaveCount(3);
  await expect(rows.first().locator("[data-use=학생]")).toHaveText("2");
  await expect(rows.first().locator("[data-use=시간표]")).toHaveText("9"); // 요약 1 + 상세 8
  await shot(page, "69_반설정_목록");
  // 이름·약어 바꾸기
  await card.getByRole("button", { name: "W1반 고치기" }).click();
  await dlg(page).getByRole("textbox", { name: "이름", exact: true }).fill("Photon");
  await dlg(page).getByLabel(/^짧은 이름/).fill("P");
  await shot(page, "70_반설정_이름바꾸기");
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(dlg(page)).toHaveCount(0);
  await expect(rows.first()).toContainText("Photon");
  // 순서: Photon 을 아래로 → 두 번째
  await page.getByRole("button", { name: "Photon 아래로" }).click();
  await expect(rows.nth(1)).toContainText("Photon");
  // 수강 중 학생이 있는 반 삭제 → 막고 반편성으로 안내
  await card.getByRole("button", { name: "W3반 고치기" }).click();
  await dlg(page).getByRole("button", { name: "삭제" }).click();
  const warn = page.locator("dialog[open]", { hasText: "먼저 다른 반으로 옮기세요" });
  await expect(warn).toContainText("수강 중인 학생 2명");
  await shot(page, "71_반설정_학생있어_막음");
  await warn.getByRole("button", { name: "학생·반편성으로" }).click();
  await expect(dlg(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "학생·반편성", exact: true })).toBeVisible();
  for (const nm of ["다반3학생1", "다반3학생2"]) {
    const row = page.locator("table.roster tbody tr", { hasText: nm });
    // 반이 있는 학생을 다른 반으로 = [반 옮기기 · 휴회] 창(날짜 기본 오늘 · 까닭은 골라야 함)
    await row.getByLabel(`${nm} 반`, { exact: true }).selectOption({ label: "W2반" });
    const mv = page.getByRole("dialog", { name: "반 옮기기 · 휴회" });
    await mv.getByRole("radiogroup", { name: "까닭" }).getByLabel("기타").check();
    await Promise.all([page.waitForResponse((res) => (res.request().postData() ?? "").includes('"classMove"')), mv.getByRole("button", { name: "옮기기", exact: true }).click()]);
    await expect(mv).toHaveCount(0);
  }
  await expect(page.locator('.kpi[title="W3반"] .v')).toHaveText("0명");
  await shot(page, "71b_반편성_학생옮김");
  // 학생을 옮긴 뒤: 묶인 자료(시간표·성적)가 있으므로 지우지 않고 숨기기만
  await ownerAt(page, T, "setup");
  await card.getByRole("button", { name: "W3반 고치기" }).click();
  await dlg(page).getByRole("button", { name: "삭제" }).click();
  await expect(page.locator("dialog[open]", { hasText: "묶인 자료가 있습니다" })).toContainText("시간표 9칸");
  await expect(page.locator("dialog[open]", { hasText: "묶인 자료가 있습니다" })).not.toContainText("학생");
  await shot(page, "71_반설정_숨기기확인");
  await page.locator("dialog[open]", { hasText: "묶인 자료가 있습니다" }).getByRole("button", { name: "숨기기" }).click();
  await expect(card.locator("tbody tr", { hasText: "W3반" })).toContainText("숨김");
  await shot(page, "72_반설정_숨긴뒤");
  // 기존 기록에 새 이름: 시간표 상세 머리글 순서(W2반, Photon), 숨긴 W3반은 빠짐
  await ownerAt(page, T, "detail");
  await expect(page.locator("table.tt thead th").nth(3)).toHaveText("W2반");
  await expect(page.locator("table.tt thead th").nth(4)).toHaveText("Photon");
  await expect(page.locator("table.tt thead th")).toHaveCount(8); // 주차 · 날짜 · 시간 · W2반 · Photon · 모의고사 · 해설 수업 날 · 고치기
  // 주간 기록 › 입력 현황: 칸 머리 = 반 이름 + 과목(새 이름), 숨긴 반은 빠짐
  await ownerAt(page, T, "status");
  const st = page.getByRole("table", { name: "주간 기록 안 쓴 곳" });
  await expect(st.locator("thead")).toContainText("Photon");
  await expect(st.locator("thead")).not.toContainText("W3반");
  await shot(page, "73_반이름_바꾼뒤_입력현황");
});
