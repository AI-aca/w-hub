// 실전특강 걷기 — 다른 걸음 시험이 화면만 열었거나 값까지 견주지 않은 일. 자료는 모두 가상(지어낸 학생 · 선생님 · 반).
//   250 '보이는 수업'에서 남은 회차 전부 · 252 달력 칸의 수업 회차 · 휴강 · 254 요일 틀 칸의 과목 · 선생님 · 메모 고치기와 비우기 · 261 선생님별 회차 표 ·
//   281 명단 기준일을 바꾸면 석차 명단이 그날의 반으로 · 283 관리 대상 [요약 복사]의 글 = 화면의 줄 · 298 과정 이름 고치기 · 숨기기, 과목 · 반 삭제와 숨기기 ·
//   299 경보 기준 네 칸 저장 → 관리 대상의 말이 바뀜 · 300 모의고사 석차 기준 바꾸기
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "default", timeout: 150_000 });
const OWNER = "owner@test.kr", WS = "weiz", S: J = {}, shot = shooter("class_gap");
const day = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(Date.now() + n * 86_400_000);
const wd = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
let call: (a: string, b?: J) => Promise<J>;
const meta = () => call("classMeta");
const url = (p: string) => `/#/${WS}/class/${S.term}/${p}`;
const dlg = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
/** 회차 여섯: 지난 하나 · 앞으로 다섯(7일 간격) */
const DAYS = [-7, 7, 14, 21, 28, 35].map(day), HOLI = day(42);

test.beforeAll(async ({ playwright }) => {
  await resetDb();
  const rq = await playwright.request.newContext(), tk = await token(rq, OWNER, "원장");
  call = (a, b = {}) => apiCall(rq, a, b, tk, WS);
  S.cen = ((await call("me")).centers as J[]).find((c) => c.workspace_id === WS)!.id;
  await call("classSetup", { kind: "course", name: "가상 빈칸과정" });
  S.course = (await meta()).courses[0].id;
  await call("classSetup", { kind: "term", course_id: S.course, name: "가상학기", starts_on: day(-60), ends_on: day(90) });
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"], ["빈과목", "기타"]]) await call("classSetup", { kind: "subject", course_id: S.course, name, category });
  for (const name of ["가상일반", "가상이반", "가상빈반"]) await call("classSetup", { kind: "class", course_id: S.course, name });
  for (const name of ["가상갑쌤", "가상을쌤"]) await call("staffSave", { name });
  const m = await meta(), of = (k: string, n: string) => (m[k] as J[]).find((x) => x.name === n)!.id;
  S.term = m.terms[0].id;
  [S.k1, S.k2] = [of("classes", "가상일반"), of("classes", "가상이반")];
  [S.alg, S.phy] = [of("subjects", "대수"), of("subjects", "물리")];
  [S.gap, S.eul] = [of("staff", "가상갑쌤"), of("staff", "가상을쌤")];
  S.wd = wd(DAYS[0]);
  await call("slotSave", { term_id: S.term, weekday: S.wd, start_t: "10:00", end_t: "12:00", cells: [{ class_id: S.k1, subject_id: S.alg, staff_id: S.gap }] });
  // 갑: 일반 여섯 회 + 셋째 회차는 이반도(같은 시간 두 반) · 을: 이반 다섯 회
  for (const [i, d] of DAYS.entries()) {
    await call("sessionSave", { term_id: S.term, on_date: d, start_t: "10:00", end_t: "12:00", week_label: `${i + 1}주`, cells: [
      { class_id: S.k1, subject_id: S.alg, staff_id: S.gap }, { class_id: S.k2, subject_id: S.phy, staff_id: i === 2 ? S.gap : S.eul }] });
  }
  await call("sessionSave", { term_id: S.term, kind: "holiday", on_date: HOLI, start_t: "", end_t: "", week_label: "", note: "가상 휴원", cells: [] });
  S.stu = {};
  for (const [n, k] of [["가상하나", S.k1], ["가상두리", S.k1], ["가상세찬", S.k1], ["가상네모", S.k2]] as [string, number][]) {
    const id = (await call("studentSave", { name: n, center_id: S.cen, school_name: "가상중" })).id;
    await call("rosterAdd", { course_id: S.course, student_ids: [id] });
    const r = ((await call("rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === id)!;
    await call("rosterSave", { course_id: S.course, student_id: id, ver: r.ver, class_id: k });
    S.stu[n] = id;
  }
  // 모의고사 두 회: 가상두리가 크게 내려감(경보)
  const rows = (x: Record<string, [number, number]>) => Object.entries(x).map(([n, [a, b]]) => ({ student_id: S.stu[n], m: a, s: b }));
  await seedTermMock(call, { term_id: S.term, school_year: 2097, round: 1, date: day(-30), mathMax: 40, sciMax: 30, rows: rows({ 가상하나: [20, 15], 가상두리: [40, 30], 가상세찬: [20, 15], 가상네모: [30, 20] }) });
  await seedTermMock(call, { term_id: S.term, school_year: 2097, round: 2, date: day(-6), mathMax: 40, sciMax: 30, rows: rows({ 가상하나: [38, 28], 가상두리: [4, 3], 가상세찬: [36, 27], 가상네모: [30, 20] }) });
});

test("250 · 252 수업 현황: '남은 회차 전부'면 앞으로의 수업이 모두 · 달력 칸에 그날 수업과 휴강", async ({ page }) => {
  await openAs(page, OWNER, url("overview"));
  const pick = page.getByLabel("보이는 수업"), rows = page.locator(".card", { has: page.getByRole("heading", { name: "다가오는 수업" }) }).locator("tbody tr");
  await expect(rows).toHaveCount(4);
  await pick.selectOption({ label: "남은 회차 전부" });
  await expect(rows).toHaveCount(5);
  for (const [i, d] of DAYS.slice(1).entries()) await expect(rows.nth(i)).toContainText(`${i + 2}번째 수업`), await expect(rows.nth(i)).toContainText(d.slice(5));
  await expect(rows.first()).toContainText("대수 (가상갑쌤)");
  await expect(page.locator(".kpi", { hasText: "지난 수업" })).toContainText("1번");
  await expect(page.locator(".kpi", { hasText: "지난 수업" })).toContainText("전체 6번");
  await shot(page, "250_남은회차전부");
  for (const [d, kind] of [[DAYS[1], "class"], [HOLI, "holiday"]] as const) {
    await page.goto(url(`calendar/${d.slice(0, 7)}`));
    const cell = page.locator(`.cal-day[data-date="${d}"]`).first(), it = cell.locator(`.cal-s[data-kind=${kind}]`);
    await expect(it).toHaveCount(1);
    console.log("[달력]", d, JSON.stringify(await cell.innerText()));
    if (kind === "class") await expect(it).toContainText("10:00"); else await expect(it).toContainText("가상 휴원");
    await shot(page, `252_달력_${kind}`);
  }
});

test("254 요일별 시간표 칸: 과목 · 선생님 · 메모 고치기 → 새로 고쳐도 그대로 · 칸 비우기", async ({ page }) => {
  await openAs(page, OWNER, url("summary"));
  const cell = page.getByRole("button", { name: /10:00 가상일반 칸 고치기/ }), d = page.locator("dialog[open]").last(), saved = async () => ((await call("classTerm", { term_id: S.term })).slots as J[])[0].cells as J[];
  await cell.click();
  await d.getByLabel("과목").selectOption({ label: "물리" });
  await d.getByLabel("선생님").selectOption({ label: "가상을쌤" });
  await d.getByLabel(/메모/).fill("가상 메모");
  await shot(page, "254_칸고치기");
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await page.reload();
  await expect(cell).toContainText("물리");
  await expect(cell).toContainText("가상을쌤");
  console.log("[칸]", JSON.stringify(await saved()));
  expect((await saved()).find((c) => c.class_id === S.k1)).toMatchObject({ subject_id: S.phy, staff_id: S.eul });
  await cell.click();
  await expect(d.getByLabel(/메모/)).toHaveValue("가상 메모");
  await d.getByRole("button", { name: /비우기/ }).click();
  if (await dlg(page, /비울까요|비우기/).count()) await dlg(page, /비울까요|비우기/).locator(".df button").last().click();
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(cell).not.toContainText("물리");
  expect((await saved()).filter((c) => c.class_id === S.k1 && c.subject_id)).toEqual([]);
});

test("261 선생님별: 맡은 수업 수 · 시간(같은 시간 두 반은 한 번) · 남은 수업 · 회차 줄 · 선생님을 바꾸면 그 선생님 것", async ({ page }) => {
  await openAs(page, OWNER, url(`byteacher/${S.gap}`));
  const k = (t: string) => page.locator(".kpi", { hasText: t }), rows = page.locator(".card", { has: page.getByRole("heading", { name: /수업$/ }) }).first().locator("tbody tr");
  await expect(k("맡은 수업")).toContainText("6번");
  await expect(k("맡은 수업")).toContainText("반마다 세면 7번");
  await expect(k("맡은 시간")).toContainText("12시간");
  await expect(k("남은 수업")).toContainText("5번");
  await expect(rows).toHaveCount(6); // 지난 회차는 숨긴 채 열림: 앞으로 다섯 회 + 셋째 회차의 둘째 반
  await expect(rows.filter({ hasText: "물리" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "물리" })).toContainText("가상이반");
  await shot(page, "261_갑");
  await page.getByLabel(/지난 회차/).uncheck();
  await expect(rows).toHaveCount(7);
  await page.getByLabel("선생님", { exact: true }).selectOption({ label: "가상을쌤" });
  await expect(k("맡은 수업")).toContainText("5번");
  await expect(k("맡은 시간")).toContainText("10시간");
  await expect(k("남은 수업")).toContainText("4번");
  await expect(rows.filter({ hasText: "대수" })).toHaveCount(0);
});

test("281 합친 석차: 명단 기준일을 앞날로 돌리면 그날의 반 명단으로 석차 · 오늘로 돌리면 지금 명단", async ({ page }) => {
  // 가상세찬은 사흘 전에 일반 → 이반
  const h = await call("classHistory", { course_id: S.course, student_id: S.stu.가상세찬 });
  await call("classMove", { course_id: S.course, student_id: S.stu.가상세찬, to_class: S.k2, on_date: day(-3), kind: "기타", from_ver: h.ver });
  await openAs(page, OWNER, url("rank"));
  const pick = page.getByLabel("같이 석차 낼 반"), on = page.getByLabel("명단 기준일"), names = async () => (await page.locator(".tbox table.t tbody tr").allInnerTexts()).map((t) => /가상(하나|두리|세찬|네모)/.exec(t)?.[0]).filter(Boolean).sort();
  await pick.selectOption({ label: "가상일반 (이 반만)" });
  await expect.poll(names).toEqual(["가상두리", "가상하나"]);
  await on.fill(day(-5));
  await on.dispatchEvent("change");
  await expect.poll(names).toEqual(["가상두리", "가상세찬", "가상하나"]);
  await shot(page, "281_닷새전");
  await on.fill(day(0));
  await on.dispatchEvent("change");
  await expect.poll(names).toEqual(["가상두리", "가상하나"]);
  await pick.selectOption({ label: "가상이반 (이 반만)" });
  await expect.poll(names).toEqual(["가상네모", "가상세찬"]);
});

test("283 관리 대상 [요약 복사]: 복사한 글의 건수 · 줄 = 화면의 처리할 것", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__copied.push(t); return Promise.resolve(); } } });
  });
  await openAs(page, OWNER, url("care"));
  const open = Number(/\d+/.exec(await page.locator(".kpi", { hasText: "처리할 것" }).locator(".v").innerText())![0]);
  expect(open).toBeGreaterThan(0);
  await page.getByRole("button", { name: "요약 복사" }).click();
  await expect(page.locator("#toasts")).toContainText("요약을 복사했습니다.");
  const text = (await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).at(-1)!, lines = text.split("\n");
  console.log("[복사한 글]\n" + text);
  expect(lines[0]).toContain(`모든 반 · 처리할 것 ${open}건`);
  expect(lines.length - 1).toBe(open);
  expect(text).toContain("가상두리");
  await expect(page.locator(".content table tbody tr").filter({ hasText: /가상/ })).toHaveCount(open);
  await shot(page, "283_관리대상");
});

test("299 경보 기준 네 칸: 저장 → 새로 고쳐도 그대로 · 관리 대상의 조건 글과 '며칠 안' 칸이 그 수로", async ({ page }) => {
  await openAs(page, OWNER, url("rules"));
  const card = page.locator(".card", { has: page.locator("b", { hasText: "경보 기준" }) }).last(), box = card.locator("input[type=number]"), want = ["22", "33", "3", "9"];
  await expect(box).toHaveCount(4);
  for (const [i, v] of want.entries()) await box.nth(i).fill(v);
  await page.getByRole("button", { name: "저장", exact: true }).click();
  const ask = dlg(page, "평가·경보 기준 바꾸기");
  const said = page.locator("#toasts").getByText("저장했습니다."), yes = ask.getByRole("button", { name: "바꾸기", exact: true });
  await expect(said.or(yes).first()).toBeVisible(); // 쌓인 기록이 있으면 먼저 물음
  if (await yes.isVisible()) await yes.click();
  await expect(said).toBeVisible();
  await page.reload();
  for (const [i, v] of want.entries()) await expect(box.nth(i)).toHaveValue(v);
  await shot(page, "299_경보기준");
  await page.goto(url("care"));
  await page.getByTestId("care-rule").locator("summary").click();
  const rule = page.getByTestId("care-rule");
  for (const t of ["지난번보다 22점 넘게", "반 평균보다 33점 넘게", "3번 이어서", "9일 안에"]) await expect(rule).toContainText(t);
  await expect(page.locator(".kpi", { hasText: "경보 뒤 9일 안에 조치한 비율" })).toBeVisible();
});

test("300 평가에 넣는 모의고사: 석차 기준을 '응시자 전체'로 — 취소하면 그대로, 바꾸면 새로 고쳐도 그대로 · 빼고 다시 넣기", async ({ page }) => {
  await openAs(page, OWNER, url("rules"));
  const sel = page.getByLabel("2097학년도 1회 석차 기준"), other = page.getByLabel("2097학년도 2회 석차 기준"), ask = dlg(page, "석차 기준 바꾸기"), tick = page.getByLabel("2097학년도 1회 평가 · 리포트에 넣기");
  await expect(sel).toHaveValue("course");
  await sel.selectOption("all");
  await ask.getByRole("button", { name: "취소", exact: true }).click();
  await expect(sel).toHaveValue("course");
  await sel.selectOption("all");
  await ask.getByRole("button", { name: "바꾸기", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("석차 기준을 바꿨습니다.");
  await page.reload();
  await expect(sel).toHaveValue("all");
  await expect(other, "다른 회차는 그대로").toHaveValue("course");
  await shot(page, "300_석차기준");
  await tick.click();
  await dlg(page, "평가 · 리포트에서 뺄까요?").getByRole("button", { name: "빼기", exact: true }).click();
  await expect(tick).not.toBeChecked();
  await page.reload();
  await expect(tick).not.toBeChecked();
  await tick.click();
  await dlg(page, "평가 · 리포트에 넣을까요?").getByRole("button", { name: "넣기", exact: true }).click();
  await expect(tick).toBeChecked();
});

test("298 설정의 반 표: 학생이 휴회해도 '학생' 칸의 수가 그대로이고 '그만둔 학생'으로 세지 않음", async ({ page }) => {
  await openAs(page, OWNER, url("setup"));
  const tr = page.getByRole("table", { name: "반 목록" }).locator("tbody tr").filter({ hasText: "가상이반" }), n = tr.locator('[data-use="학생"]');
  await expect(n).toHaveText(/^\d+$/);
  const was = await n.innerText(), kid = async () => ((await call("rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === S.stu.가상네모)!;
  expect(Number(was)).toBeGreaterThan(0);
  const rest = async (paused: boolean) => call("classPause", { course_id: S.course, student_id: S.stu.가상네모, paused, from_ver: (await kid()).ver });
  await rest(true);
  expect((await kid()).status).toBe("paused");
  await page.reload();
  await expect(n).toHaveText(was);
  await expect(page.locator('[data-use="그만둔"]')).toHaveCount(0);
  await shot(page, "298_휴회_학생수");
  await rest(false);
});

test("298 설정: 과정 이름 고치기 · 둘째 과정 숨기기 · 빈 과목 · 빈 반은 완전히 삭제 · 쓰인 과목 · 반은 삭제하지 않고 숨기거나 막음", async ({ page }) => {
  await call("classSetup", { kind: "course", name: "가상 둘째과정" });
  await openAs(page, OWNER, url("setup"));
  const table = (k: string) => page.getByRole("table", { name: `${k} 목록` }), row = (k: string, n: string) => table(k).locator("tbody tr").filter({ hasText: n }), edit = (k: string, n: string) => row(k, n).getByRole("button", { name: `${n} 고치기` }).click();
  const save = async (k: string) => { await dlg(page, `${k} 고치기`).getByRole("button", { name: "저장", exact: true }).click(); await expect(dlg(page, `${k} 고치기`)).toHaveCount(0); };
  await edit("과정", "가상 빈칸과정");
  await dlg(page, "과정 고치기").getByLabel("이름").fill("가상 새이름과정");
  await save("과정");
  await expect(row("과정", "가상 새이름과정")).toHaveCount(1);
  await edit("과정", "가상 둘째과정");
  await dlg(page, "과정 고치기").getByLabel("목록에 보이기").uncheck();
  await save("과정");
  await expect(row("과정", "가상 둘째과정")).toContainText("(숨김)");
  // 삭제: 묶인 것이 없으면 완전히 · 있으면 숨기기
  const del = async (k: string, n: string) => { await edit(k, n); await dlg(page, `${k} 고치기`).getByRole("button", { name: "삭제", exact: true }).click(); };
  await del("과목", "빈과목");
  await expect(dlg(page, "과목 삭제")).toContainText("묶인 자료가 없습니다. 완전히 삭제할까요?");
  await dlg(page, "과목 삭제").getByRole("button", { name: "삭제", exact: true }).click();
  await expect(row("과목", "빈과목")).toHaveCount(0);
  await del("과목", "대수");
  await expect(dlg(page, "과목 숨기기")).toContainText("묶인 자료가 있습니다");
  await dlg(page, "과목 숨기기").getByRole("button", { name: "숨기기", exact: true }).click();
  await expect(row("과목", "대수")).toContainText("(숨김)");
  await del("반", "가상빈반");
  await expect(dlg(page, "반 삭제")).toContainText("완전히 삭제할까요?");
  await dlg(page, "반 삭제").getByRole("button", { name: "삭제", exact: true }).click();
  await expect(row("반", "가상빈반")).toHaveCount(0);
  await del("반", "가상일반");
  await expect(page.locator("dialog[open]").last()).toContainText(/수강 중인 학생 [23]명이 있습니다/);
  await shot(page, "298_학생있는반_삭제막음");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(row("과정", "가상 새이름과정")).toHaveCount(1);
  await expect(row("과정", "가상 둘째과정")).toContainText("(숨김)");
  await expect(row("반", "가상일반")).toHaveCount(1);
  const m = await meta();
  expect([(m.subjects as J[]).filter((x) => x.course_id === S.course).map((x) => [x.name, x.active]).sort(), (m.classes as J[]).filter((x) => x.course_id === S.course).map((x) => x.name).sort()]).toEqual([[["대수", false], ["물리", true]], ["가상이반", "가상일반"]]);
});

test("259 회차 삭제: 점수를 모두 비운 회차는 지워짐 · 복습 테스트 점수만 든 회차는 까닭을 보이고 그대로", async ({ page }) => {
  const add = async (n: number, week: string) => {
    await call("sessionSave", { term_id: S.term, on_date: day(n), start_t: "15:00", end_t: "16:00", week_label: week, cells: [{ class_id: S.k1, subject_id: S.alg, staff_id: S.gap }] });
    return ((await call("classTerm", { term_id: S.term })).sessions as J[]).find((x) => x.week_label === week)!.id as number;
  };
  const empty = await add(-3, "가상비운주"), review = await add(-2, "가상복습주");
  for (const value of ["A", ""]) await call("recordSave", { session_id: empty, class_id: S.k1, student_id: S.stu.가상하나, field: "hw", value });
  await call("reviewSave", { term_id: S.term, subject_id: S.alg, student_id: S.stu.가상하나, no: 1, score: 80, state: "응시", session_id: review });
  await openAs(page, OWNER, url("detail"));
  const past = () => page.getByLabel("지난 회차 숨기기").uncheck(); // 지난 회차는 처음에 숨어 있음
  await past();
  const line = (w: string) => page.locator("table.tt tbody tr").filter({ hasText: w }), edit = dlg(page, "회차 고치기"), ask = dlg(page, "회차 삭제");
  const del = async (w: string) => {
    await line(w).getByRole("button", { name: /날짜·시간 고치기$/ }).click();
    await edit.getByRole("button", { name: "삭제", exact: true }).click();
    await ask.getByRole("button", { name: "삭제", exact: true }).click();
  };
  await del("가상비운주");
  await expect(edit).toHaveCount(0);
  await expect(line("가상비운주")).toHaveCount(0);
  await del("가상복습주");
  await expect(page.locator("body")).toContainText("성적(복습 테스트 포함)이 입력된 회차는 삭제할 수 없습니다. 성적을 먼저 비우세요.");
  await shot(page, "259_복습점수_막힘");
  await page.reload();
  await past();
  await expect(line("가상복습주")).toHaveCount(1);
  await expect(line("가상비운주")).toHaveCount(0);
});
