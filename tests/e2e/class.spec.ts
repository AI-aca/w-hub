import { expect, test, type Page, type Request } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { API } from "./urls";
import { testDb } from "./test_db";
import { closeChecks, type DlgCase, noOverflow, saveChecks } from "./dlg_checks";
import { seedTermMock } from "./term_mock_seed";
import { okIfAsked } from "./ask_ok";
import { prShot } from "./pr_shot";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const side = (page: Page) => page.getByLabel("실전특강 화면");
const dlg = (page: Page) => page.locator("dialog[open]");
const isAction = (r: Request, action: string) => (r.postDataJSON() as { action?: string } | null)?.action === action;

async function owner(page: Page) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "실전특강" }).click();
}
async function add(page: Page, card: string, fill: Record<string, string>, select?: string) {
  await page.locator(".card", { has: page.getByRole("heading", { name: card, exact: true }) }).getByRole("button", { name: `+ ${card} 추가` }).click();
  for (const [label, v] of Object.entries(fill)) await dlg(page).getByLabel(label, { exact: true }).fill(v);
  if (select) await dlg(page).getByLabel("구분").selectOption(select);
  await dlg(page).getByRole("button", { name: "저장" }).click();
  // 안 닫히면 그때 떠 있던 알림을 실패 내용에 남긴다(느린 서버에서 한 번 원인 모르게 안 닫힌 적이 있어서)
  await expect(dlg(page)).toHaveCount(0, { timeout: 10_000 }).catch(async (e) => {
    throw new Error(`${card} 대화상자가 안 닫힘. 그때 알림: ${JSON.stringify(await page.locator(".toast").allTextContents())}\n${String(e)}`);
  });
  // 저장 뒤 주소를 바꾸는 창(새 과정 · 지운 학기)도 '저장 중' 물음 없이 닫힘(항목 117 — 응답을 받으면 바쁨을 끈 뒤 옮김)
  await expect(page.getByRole("dialog", { name: "화면을 옮길까요?" })).toHaveCount(0);
}

test("원장: 수업 설정 — 과정·학기·과목·반", async ({ page }) => {
  await owner(page);
  await expect(page.getByRole("heading", { name: "실전특강 설정" })).toBeVisible();
  await add(page, "과정", { "이름": "2028 영재학교반" });
  await add(page, "학기", { "이름": "[1차] 26년 8~12월" });
  await expect(page.getByRole("heading", { name: "수업 현황" })).toBeVisible();
  await side(page).getByRole("link", { name: "실전특강 설정", exact: true }).click();
  await add(page, "과목", { "이름": "대수학" }, "수학");
  await add(page, "과목", { "이름": "물리" }, "과학");
  await add(page, "반", { "이름": "P반(Photon)" });
  await add(page, "반", { "이름": "Q반(Quantum)" });
  // 전에 넣어 둔 그림 글자(원장님 12-18): 고치는 칸도 보이는 곳도 없고, 과목을 고쳐 저장해도 저장된 값은 그대로
  const db = testDb();
  try {
    await db`update class.subjects set emoji = '🧮' where name = '대수학'`;
    await page.reload();
    const sub = page.getByRole("table", { name: "과목 목록" });
    await sub.getByRole("button", { name: "대수학 고치기" }).click();
    await expect(dlg(page).getByText("이모지")).toHaveCount(0);
    await dlg(page).getByLabel("이름").fill("대수");
    await dlg(page).getByRole("button", { name: "저장" }).click();
    await expect(sub).toContainText("대수");
    await expect(dlg(page)).toHaveCount(0);
    await expect(sub).not.toContainText("🧮");
    expect((await db`select emoji from class.subjects where name = '대수'`)[0].emoji, "이미 든 값은 지워지지 않음").toBe("🧮");
  } finally { await db.end(); }
  await shot(page, "11_수업_설정");
});

test("시간표 요약 → 여러 주 수업 한꺼번에 만들기 → 상세", async ({ page }) => {
  await owner(page);
  await side(page).getByRole("link", { name: "시간표" }).click();
  await page.getByRole("button", { name: "+ 시간대 추가" }).click();
  await dlg(page).getByLabel("요일").selectOption({ label: "토요일" });
  await dlg(page).getByLabel("시작").fill("18:30");
  await dlg(page).getByLabel("끝").fill("21:30");
  // 바쁨 값이 없던 저장 창(항목 117 leave 꼭 받기): [저장] 두 번 눌러도 요청 하나 · 저장 중 닫기 물음 · 닫힌 뒤 커서는 연 단추로
  const slotBtn = () => page.getByRole("button", { name: "+ 시간대 추가" });
  await saveChecks(page, { name: "시간대 추가", open: () => slotBtn().click(), opener: slotBtn, save: () => dlg(page).getByRole("button", { name: "저장" }), action: "slotSave" });
  await page.locator("table.tt tbody tr").first().locator("td").nth(1).click();
  await dlg(page).getByLabel("과목").selectOption({ label: "대수" });
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(page.locator("table.tt tbody")).toContainText("대수");
  await shot(page, "12_시간표_요약");
  await page.getByRole("button", { name: "여러 주 수업 한꺼번에 만들기" }).click();
  await dlg(page).getByLabel("토요일 날짜").fill("2026-08-22");
  await dlg(page).getByRole("button", { name: "복사해 만들기" }).click();
  await expect(page.getByRole("heading", { name: "시간표" })).toBeVisible();
  await expect(page.locator("table.tt tbody tr")).toHaveCount(1);
  await expect(page.locator("table.tt tbody")).toContainText("2026-08-22 (토)");
  await expect(page.locator("table.tt tbody"), "과목 앞 그림 글자 없음").not.toContainText("🧮");
  await prShot(page, 920, "timetable");
  await page.getByRole("button", { name: "+ 휴강 추가" }).click();
  await dlg(page).getByLabel("날짜").fill("2026-09-26");
  await dlg(page).getByLabel("휴강 사유").fill("추석연휴 휴강");
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(page.locator("td.holnote")).toHaveText("추석연휴 휴강");
  await shot(page, "13_시간표_상세");
});

test("수업 현황: 다가오는 수업의 반·과목 칸을 누르면 그 회차·그 반의 주간 기록(덧붙임 9-9)", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-08-20T10:00:00+09:00")); // 첫 회차(08-22)가 '다가오는 수업'에 들게
  await owner(page);
  await side(page).getByRole("link", { name: "수업 현황", exact: true }).click();
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "다가오는 수업" }) });
  const go = card.locator("tbody a.lnk").first();
  await expect(go).toBeVisible();
  await expect(go).toHaveAttribute("aria-label", /주간 기록$/);
  await go.click();
  await expect(page).toHaveURL(/\/week\/now\/\d+\/\d+\/s\d+/);
  await expect(page.locator(".head h1")).toHaveText("주간 기록"); // 옛 성적 입력 = 주간 기록
  const u = await apiCall(page, "userSave", { email: "cls-only@test.kr", name: "가상수업열람", status: "approved", memberships: [{ workspace_id: "weiz", area: "class", role: "viewer" }] });
  expect(u.ok).toBe(true);
});

test("3차 점검 C-7: 실전특강 성적 권한이 없으면 다가오는 수업 칸은 글자만(주간 기록 링크 없음)", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-08-20T10:00:00+09:00"));
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "cls-only@test.kr", "가상수업열람");
  await page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "실전특강" }).click();
  await side(page).getByRole("link", { name: "수업 현황", exact: true }).click();
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "다가오는 수업" }) });
  await expect(card.locator("tbody td").nth(5)).not.toHaveText("-"); // 반 칸에 과목(선생님) 글자
  await expect(card.locator("tbody a")).toHaveCount(0);
});

/** 진도 표(table.g.plan)가 표 모양 그대로인지: 머리 칸과 첫 줄 칸의 가로 위치·폭이 같고, 머리와 본문 사이 틈이 없다.
 *  (3-2 C 에서 리포트용 전역 .plan 이 이 표를 flex 로 바꿔 열이 어긋났던 회귀를 잡는 검사) */
async function planAligned(page: Page, what: string): Promise<void> {
  const t = page.locator("table.g.plan");
  await expect(t).toBeVisible();
  const r = await t.evaluate((el) => {
    const box = (c: Element) => { const b = c.getBoundingClientRect(); return [b.left, b.width]; };
    const th = [...el.querySelectorAll("thead tr:last-child > th")].map(box); // 머리 한 줄(주차 · 반 이름)
    const td = [...el.querySelectorAll("tbody tr:first-child > td")].map(box);
    const hb = el.querySelector("thead")!.getBoundingClientRect().bottom, bt = el.querySelector("tbody tr")!.getBoundingClientRect().top;
    return { disp: getComputedStyle(el).display, head: getComputedStyle(el.querySelector("thead")!).display, th, td, gap: bt - hb };
  });
  expect([r.disp, r.head], `${what}: 표 모양`).toEqual(["table", "table-header-group"]);
  expect(r.td.length, `${what}: 칸 수`).toBe(r.th.length);
  for (const [i, [l, w]] of r.th.entries()) {
    expect(Math.abs(r.td[i][0] - l), `${what}: ${i + 1}번째 열 가로 위치`).toBeLessThan(1.5);
    expect(Math.abs(r.td[i][1] - w), `${what}: ${i + 1}번째 열 폭`).toBeLessThan(1.5);
  }
  expect(Math.abs(r.gap), `${what}: 머리와 본문 사이 틈`).toBeLessThan(1.5);
}

test("진도 수학: 주차 추가·칸 자동 저장 / 업무 일정은 없앰", async ({ page }) => {
  await owner(page);
  await side(page).getByRole("link", { name: "진도" }).click();
  const weekBtn = () => page.getByRole("button", { name: "+ 주차 추가" });
  await weekBtn().click();
  await saveChecks(page, { name: "주차 추가", open: () => weekBtn().click(), opener: weekBtn, save: () => dlg(page).getByRole("button", { name: "저장" }), action: "weekSave" }); // 항목 117 leave 꼭 받기
  const cell = page.getByLabel("1주차 P반(Photon)");
  const saved = page.waitForResponse((r) => isAction(r.request(), "currSave"));
  await cell.fill("S-Core 1 (Sec.1 Challenge)");
  await cell.blur();
  await saved;
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨"); // 공용 저장 표시(머리 오른쪽) — 서버가 답한 뒤에만
  await page.reload();
  await expect(page.getByLabel("1주차 P반(Photon)")).toHaveValue("S-Core 1 (Sec.1 Challenge)");
  // 칸을 고치는 도중 늦게 온 다른 응답(왼쪽 '과목 경보' 숫자)이 화면을 다시 그려도 쓰던 글이 남아 저장돼야 함.
  // 11-28 CI 흔들림 원인: 다시 그릴 때 칸이 저장된 값으로 돌아가 change 가 일어나지 않아 저장이 빠졌다. 응답을 붙잡아 그 순서를 매번 만든다.
  let release = () => {};
  const held = new Promise<void>((ok) => { release = ok; });
  await page.route("**/api", async (r) => {
    if (!isAction(r.request(), "alertsTerm")) return r.fallback();
    await held;
    const res = await r.fetch();
    const body = await res.json();
    body.alerts.push({ id: "late", st: "wait", staff_id: null, rs: [], logs: [] });
    await r.fulfill({ response: res, json: body });
  });
  await page.reload();
  await expect(cell).toHaveValue("S-Core 1 (Sec.1 Challenge)");
  await cell.fill("S-Core 1 (Sec.1 늦은 응답)");
  release();
  await expect(side(page).getByRole("link", { name: "평가 기록 대시보드", exact: true }), "왼쪽 [평가]의 숫자(관리 대상 처리할 것 — 학생이 없어 경보 하나)").toContainText("할 일 1");
  const saved2 = page.waitForResponse((r) => isAction(r.request(), "currSave"));
  await cell.blur();
  await saved2;
  await page.unroute("**/api");
  await page.reload();
  await expect(cell).toHaveValue("S-Core 1 (Sec.1 늦은 응답)");
  // 느린 서버(응답 0.7초)에서 내용을 고쳐도 남아야 함
  await page.route("**/api", async (r) => { await new Promise((x) => setTimeout(x, 700)); await r.continue(); });
  const saved3 = page.waitForResponse((r) => isAction(r.request(), "currSave"));
  await page.getByLabel("1주차 P반(Photon)").fill("S-Core 1 (Sec.1~2)");
  await page.getByLabel("1주차 P반(Photon)").blur();
  await saved3; // 느린 저장이 끝난 뒤에 새로 불러온다(전에는 바로 뒤 [중요] 누르기가 그 시간을 벌어 주었음)
  await expect(page.getByRole("button", { name: /중요/ })).toHaveCount(0); // [중요] 칸 · 단추는 뺌(원장님 12-27 항목 208)
  await expect(page.locator("table.g.plan thead")).not.toContainText("중요");
  await expect(page.locator("td.txt.saving")).toHaveCount(0);
  await page.unroute("**/api");
  await page.reload();
  await expect(page.getByLabel("1주차 P반(Photon)")).toHaveValue("S-Core 1 (Sec.1~2)");
  await expect(page.locator(".toast.bad")).toHaveCount(0);
  await shot(page, "14_진도_수학");
  await planAligned(page, "진도 수학 과목별 보기");
  await page.getByRole("combobox", { name: "보기", exact: true }).selectOption({ label: "반별 보기" }); // 보기 방식은 조건 줄 고르기(0044 — 보기 탭과 모양이 겹치지 않게)
  await planAligned(page, "진도 수학 반별 보기");
  await side(page).getByRole("link", { name: "진도" }).click();
  await page.getByRole("combobox", { name: "수학/과학" }).selectOption({ label: "과학" }); // 반별 보기에만 남은 고르기(과목별 보기는 네 과목을 한 고르기에)
  await page.getByRole("button", { name: "+ 주차 추가" }).click();
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await planAligned(page, "진도 과학 반별 보기");
  await page.getByRole("combobox", { name: "보기", exact: true }).selectOption({ label: "과목별 보기" });
  await planAligned(page, "진도 과학 과목별 보기");
  // 업무 일정은 원장님 결정(2026-12-10)으로 없앰: 왼쪽에 없고, 옛 주소는 수업 현황으로 간다
  await expect(side(page).getByRole("link", { name: "업무 일정" })).toHaveCount(0);
  await page.evaluate(() => { location.hash = location.hash.replace(/\/[^/]+$/, "/tasks"); });
  await expect(page.getByRole("heading", { name: "수업 현황" })).toBeVisible();
  await expect(page).toHaveURL(/\/overview$/);
});

/** 화면 뒤에서 서버를 바로 부른다(준비용: 학생 등록·반 배정·권한). 토큰은 로그인한 브라우저 것. */
async function apiCall(page: Page, action: string, body: Record<string, unknown> = {}) {
  return await page.evaluate(async ([url, a, b]) => {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...(b as object), action: a, ws: "weiz", token: localStorage.getItem("whub_token") }) });
    return await r.json();
  }, [API, action, body] as const);
}

test("평가: 모의 회차 지정 → 성적 입력(칸마다 저장) → 입력 현황 → 평가 설정", async ({ page }) => {
  await owner(page);
  await expect(side(page).getByRole("link", { name: "수업 현황", exact: true })).toBeVisible();
  const m = await apiCall(page, "classMeta");
  await apiCall(page, "rulesSave", { course_id: m.courses[0].id, ...SHEET_RULES }); // 엑셀 방식 과정(항목 186 — 새 과정 기본은 구성 정리 방식)
  const course = m.courses[0].id, pClass = m.classes.find((c: { name: string }) => c.name.startsWith("P반")).id;
  for (const name of ["김하나", "이두리"]) {
    const s = await apiCall(page, "studentSave", { name });
    await apiCall(page, "rosterAdd", { course_id: course, student_ids: [s.id] });
    await apiCall(page, "rosterSave", { course_id: course, student_id: s.id, ver: 1, class_id: pClass });
  }
  await side(page).getByRole("link", { name: "시간표" }).click();
  await page.getByRole("tab", { name: "날짜별 수업" }).click();
  await page.locator("table.tt tbody tr").first().getByRole("button", { name: /날짜·시간 고치기$/ }).click(); // 줄 끝 [고치기]
  await dlg(page).getByLabel(/모의고사 보는 날/).check();
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(page.locator("table.tt tbody tr").first()).toContainText("모의고사");

  // (회차별 만점 칸은 화면에서 뺐다 — 총괄 결정 12-21, 어느 셈에도 쓰이지 않음. 시험 만점은 모의고사에서)

  // 주간 기록(옛 성적 입력 · 입력 현황 — 짜임 1절): 그 회차·반 칸은 옛 주소(input/<회차>/<반>)로도 열린다. 칸마다 바로 저장
  const db0 = testDb();
  let sess = 0;
  try { sess = Number((await db0`select id from class.sessions where on_date = '2026-08-22' order by id limit 1`)[0].id); } finally { await db0.end(); }
  await page.evaluate(([se, c]) => { location.hash = location.hash.replace(/\/class\/(\d+)\/.*$/, `/class/$1/input/${se}/${c}`); }, [sess, pClass] as const);
  await expect(page.getByRole("heading", { name: "주간 기록" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/week/now/${pClass}/\\d+/\\d+$`));
  await expect(page.locator("table.wk tbody tr")).toHaveCount(2);
  const att = page.getByLabel("김하나 출결", { exact: true });
  await expect(att).toHaveAttribute("data-def", "def"); // 넣지 않은 칸은 기본값(출석)을 흐리게(원장님 12-31)
  await expect(att.locator("option:checked")).toHaveText("출석");
  // 칸마다 저장 응답을 기다린다(안 기다리면 느린 서버에서 아래 새로 고침이 저장 요청을 끊는다)
  const savedField = (f: string) => page.waitForResponse((r) => isAction(r.request(), "recordSave") && (r.request().postDataJSON() as { field?: string }).field === f);
  let saving = savedField("att");
  await att.selectOption("지각");
  await saving;
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  saving = savedField("hw");
  await page.getByLabel("김하나 과제", { exact: true }).selectOption("A");
  await saving;
  saving = savedField("book");
  await page.getByLabel("김하나 교재 미지참", { exact: true }).check();
  await saving;
  // 엑셀에서 붙여넣기: 이름 값(노트 미흡 횟수 — 종합 점수에 들지 않는 칸이라 아래 평가 셈은 그대로)
  await page.getByRole("button", { name: "엑셀에서 붙여넣기" }).click();
  await page.getByLabel("붙여넣을 항목").selectOption("nt");
  await page.getByLabel("붙여넣을 내용").fill("김하나\t1\n이두리\t2");
  await page.getByRole("button", { name: "넣기", exact: true }).click();
  await expect(dlg(page).locator(".note b", { hasText: "2명에게 넣었습니다(이름으로 맞춤)" })).toBeVisible();
  await expect(page.getByLabel("붙여넣을 내용"), "넣은 뒤 칸을 비움").toHaveValue("");
  // 넣은 뒤 다시 읽기(표 · 경보 수)가 끝날 때까지 [넣기]는 바쁨(누름 막기 — net.ts). 끝난 뒤 다음 붙여넣기
  await expect(dlg(page).getByRole("button", { name: "넣기", exact: true })).not.toHaveAttribute("aria-busy", "true");
  await page.getByLabel("붙여넣을 내용").fill("없는학생 50");
  await page.getByRole("button", { name: "넣기", exact: true }).click();
  await expect(dlg(page).locator(".note b", { hasText: "찾지 못했거나 동명이인인 이름: 없는학생" })).toBeVisible();
  await dlg(page).locator(".df").getByRole("button", { name: "닫기", exact: true }).click();
  await page.reload();
  await expect(page.getByLabel("김하나 출결", { exact: true })).toHaveValue("지각");
  await expect(page.getByLabel("김하나 과제", { exact: true })).toHaveValue("A");
  await expect(page.getByLabel("김하나 노트 미흡", { exact: true })).toHaveValue("1");
  await expect(page.getByLabel("김하나 교재 미지참", { exact: true })).toBeChecked();
  await expect(page.getByLabel("이두리 노트 미흡", { exact: true })).toHaveValue("2");
  await shot(page, "16_주간_기록");

  // 입력 현황(주간 기록의 보기): 그 주 · 반 · 과목 n/m → 누르면 그 칸의 주간 입력
  await page.locator(".head .cond").getByRole("tab", { name: "안 쓴 곳 보기", exact: true }).click();
  const done = page.getByRole("table", { name: "주간 기록 안 쓴 곳" }).getByRole("link", { name: /P반\(Photon\) 대수 2\/2명 입력$/ });
  await expect(done).toHaveText("2/2명");
  await shot(page, "17_입력_현황");
  await done.click();
  await expect(page.locator(".head .cond").getByRole("tab", { name: "한 주씩 쓰기", exact: true })).toHaveAttribute("aria-selected", "true");

  await side(page).getByRole("link", { name: "실전특강 설정" }).click();
  await page.getByRole("tab", { name: "평가·경보 기준" }).click();
  const w = page.locator("label", { hasText: /^테스트/ }).locator("input");
  await expect(page.locator("label", { hasText: "발표 점수" }).locator("input")).toHaveValue("5");
  await expect(w).toHaveValue("25"); // 위에서 저장한 엑셀 규칙 = 기록표 종합 AK 의 복습 몫 AG×0.25(짜임 문서 7절·8-4, D7). 복습 점수와 주간 테스트를 함께 세는 과정이라 칸 이름은 '테스트'(키 test)
  await w.fill("30");
  // 항목 가중치 합은 100 이어야 저장(기록표는 비율을 곱해 더한다 — 총괄 결정): 105 면 까닭이 보이고 [저장]이 눌리지 않음
  const why = page.locator("#rules-sum-why");
  await expect(why).toHaveText("항목 가중치 합이 100 이어야 저장됩니다(지금 105)");
  await expect(page.getByRole("button", { name: "저장", exact: true })).toBeDisabled();
  await page.getByLabel("모의고사", { exact: true }).fill("30"); // 모의 35 → 30, 합 100
  await expect(why).toHaveCount(0);
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await okIfAsked(page, "평가·경보 기준 바꾸기", "바꾸기"); // 계산 값을 바꾸는 설정은 걸리는 수와 함께 묻는다(12-23)
  await expect(page.locator(".toast", { hasText: "저장했습니다" }).first()).toBeVisible();
  await page.reload();
  await expect(page.locator("label", { hasText: /^테스트/ }).locator("input")).toHaveValue("30");
  await expect(page.getByLabel("모의고사", { exact: true })).toHaveValue("30");
  await shot(page, "18_평가_설정");

  // 선생님(성적·실전특강 입력만): 수업 메뉴 안에서 평가 화면만 보임
  const u = await apiCall(page, "userSave", { email: "t2@test.kr", name: "선생님", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_weekly", role: "editor" }] });
  expect(u.ok).toBe(true);
});

test("성적 권한만 있는 선생님: 평가 화면만, 시간표는 못 봄", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "t2@test.kr", "선생님");
  await page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "실전특강" }).click();
  await expect(page.getByRole("heading", { name: "주간 기록" })).toBeVisible();
  await expect(side(page).getByRole("link")).toHaveText(["주간 기록", /^평가/, "학생 리포트"]);
});

test("왼쪽 화면 목록 접기·펼치기(기억됨)", async ({ page }) => {
  await owner(page);
  await expect(side(page).getByRole("link", { name: "수업 현황", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "화면 목록 접기" }).click();
  await expect(page.locator("aside.side.mini")).toHaveCount(1);
  await expect(side(page).getByRole("link", { name: "수업 현황", exact: true }).locator(".tx")).toBeHidden();
  await expect(page.getByLabel("과정")).toBeVisible(); // 과정은 넓은 폭에서는 왼쪽 위 칸, 왼쪽을 접으면 조건 줄 맨 앞으로 옮겨 보임(#183)
  await page.reload();
  await expect(page.locator("aside.side.mini")).toHaveCount(1);
  await expect.poll(async () => (await page.locator("aside.side").boundingBox())?.width).toBeLessThan(70);
  await shot(page, "19_메뉴_접힘");
  await side(page).getByRole("link", { name: "시간표" }).click();
  await page.getByRole("tab", { name: "날짜별 수업" }).click();
  await expect(page.getByRole("heading", { name: "시간표" })).toBeVisible();
  await page.getByRole("button", { name: "화면 목록 펼치기" }).click();
  await expect(page.locator("aside.side.mini")).toHaveCount(0);
  await expect(page.getByLabel("과정")).toBeVisible();
});

test("좁은 화면(1100px 아래): 왼쪽이 저절로 접히고, 펼치면 본문 위에 겹쳐 보이며, 다른 화면으로 가면 다시 접힘", async ({ page }) => {
  await owner(page);
  await page.setViewportSize({ width: 900, height: 860 });
  await expect(page.locator("aside.side.mini")).toHaveCount(1);
  await expect(page.getByLabel("과정")).toBeVisible();
  const mainW = await page.locator("main.main").evaluate((m) => m.getBoundingClientRect().width);
  await page.getByRole("button", { name: "화면 목록 펼치기" }).click();
  await expect(page.locator("aside.side.over")).toHaveCount(1);
  await expect(page.getByLabel("과정")).toBeVisible();
  expect(await page.locator("main.main").evaluate((m) => m.getBoundingClientRect().width), "펼쳐도 본문 넓이는 줄지 않음").toBeGreaterThanOrEqual(mainW);
  await side(page).getByRole("link", { name: "시간표" }).click();
  await page.getByRole("tab", { name: "날짜별 수업" }).click();
  await expect(page.getByRole("heading", { name: "시간표" })).toBeVisible();
  await expect(page.locator("aside.side.mini")).toHaveCount(1);
  // 넓은 화면으로 돌아오면 사용자가 고른 넓은 화면 상태(펼침)로
  await page.setViewportSize({ width: 1360, height: 860 });
  await expect(page.locator("aside.side.mini")).toHaveCount(0);
  await expect(page.getByLabel("과정")).toBeVisible();
});

test("관리: 선생님 소속 센터", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "관리" }).click();
  await page.getByRole("link", { name: "센터·학교·선생님" }).click();
  await page.locator(".card", { has: page.getByRole("heading", { name: "선생님", exact: true }) }).getByRole("button", { name: "+ 선생님 추가" }).click();
  await dlg(page).getByLabel("이름").fill("소속선생");
  await dlg(page).getByLabel("소속 센터").selectOption({ label: "송도" });
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(dlg(page)).toHaveCount(0);
  await expect(page.locator("[data-org=staff] tr", { hasText: "소속선생" })).toContainText("송도");
  await page.locator("[data-org=staff]").getByRole("button", { name: "소속선생 고치기" }).click(); // 명부 표 [고치기](항목 117 짜임 글 27)
  await expect(dlg(page).getByLabel("소속 센터").locator("option:checked")).toHaveText("송도");
  await shot(page, "20_선생님_소속센터");
});

test("평가 › 반 명단: 석차·학생 상세·그래프", async ({ page }) => {
  await owner(page);
  // 새 계산(짜임 7절): 테스트 = 복습 테스트(class.review_scores)와 주간 테스트의 평균, 모의 = 학기에 이은 모의고사(총괄 결정 12-19). 두 곳에 가상 점수를 넣는다
  //   (복습 테스트 저장 동작은 다음 묶음이라 이 시험에서는 시험 DB 에 바로 넣음)
  const m = await apiCall(page, "classMeta");
  const term = m.terms[0].id, alg = m.subjects.find((x: { name: string }) => x.name === "대수").id;
  const pClass = m.classes.find((c: { name: string }) => c.name.startsWith("P반")).id;
  const ro = (await apiCall(page, "rosterList", { course_id: m.courses[0].id })).rows as { name: string; student_id: string }[];
  const sid = (n: string) => ro.find((r) => r.name === n)!.student_id;
  const rd = await seedTermMock((a, b) => apiCall(page, a, b), { term_id: term, school_year: 2091, round: 1, date: "2026-08-22", mathMax: 100, sciMax: 120,
    rows: [{ student_id: sid("김하나"), m: 90, s: 96 }, { student_id: sid("이두리"), m: 86, s: 90 }] });
  expect(rd.no).toBe(1);
  const db = testDb();
  try {
    for (const [n, no, v] of [["김하나", 1, 88], ["김하나", 2, 81], ["이두리", 1, 92]] as [string, number, number][]) {
      await db`insert into class.review_scores (term_id, subject_id, student_id, no, score, state, class_id) values (${term}, ${alg}, ${sid(n)}, ${no}, ${v}, '응시', ${pClass})`;
    }
  } finally { await db.end(); }
  await side(page).getByRole("link", { name: "평가 기록 대시보드", exact: true }).click();
  await expect(page.getByRole("heading", { name: "평가 기록 대시보드", exact: true })).toBeVisible();
  await expect(page.locator(".head .cond").getByRole("tab", { name: "반별 성적" })).toHaveAttribute("aria-selected", "true");
  const rows = page.locator("table.ev tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(page.locator(".kpi", { hasText: "P반(Photon) 인원" })).toContainText("2명");
  // 기록표 과목종합 식 그대로(합 100 — 나누지 않고 곱해 더함): 앞 시험에서 위클리테스트(복습) 30 · 모의 30 으로 바꿈
  //   → 출결 5 · 교재 5 · 태도 10 · 과제 15 · 적극성 5 · 복습 30 · 모의 30. 빈 항목은 0점(D6). 대수 한 과목뿐이라 최종 = 대수 종합
  // 김하나: 지각(98)·교재 미지참(95)·태도 100·과제 A(100)·적극성 빈칸(0)·복습 (88+81)/2·모의 (90/100×120 + 96/120×80)/2 = 86
  const kim = (98 * 5 + 95 * 5 + 100 * 10 + 100 * 15 + 0 * 5 + ((88 + 81) / 2) * 30 + ((90 / 100) * 120 + (96 / 120) * 80) / 2 * 30) / 100;
  // 이두리: 출결·교재·태도 100 · 과제 빈칸(B 60 — 이 수업에 다른 기록이 있음) · 적극성 0 · 복습 92(1회만) · 모의 (86/100×120 + 90/120×80)/2 = 81.6
  //   (테스트 = 복습 테스트와 주간 테스트의 평균 — 이 학생들은 주간 테스트를 넣지 않았다. 원점수 45 는 들지 않음: 모의는 시험 회차)
  const lee = (100 * 5 + 100 * 5 + 100 * 10 + 60 * 15 + 0 * 5 + 92 * 30 + ((86 / 100) * 120 + (90 / 120) * 80) / 2 * 30) / 100;
  expect([kim.toFixed(1), lee.toFixed(1)], "손으로 셈: 8580/100 · 8108/100").toEqual(["85.8", "81.1"]);
  await expect(rows.first()).toContainText("김하나");
  // 칸 차례: 석차 · 이름 · 학교 · 평가 상세 · 관리 대상 · 경보 건수 · 대수
  await expect(rows.first().locator("td").nth(6)).toHaveText(kim.toFixed(1));
  await expect(rows.nth(1).locator("td").nth(6)).toHaveText(lee.toFixed(1));
  await rows.nth(1).locator('[data-act="detail"]').click(); // 학생 상세 = 평가 상세 칸의 [보기](줄 누르기 없음 — 짜임 승인 12-20)
  const sheet = page.locator("dialog.ev-sheet");
  await expect(sheet.locator(".dh .note")).toContainText("이두리");
  await expect(sheet.locator("svg[aria-label='과목별 종합 점수']")).toBeVisible();
  await page.waitForFunction(() => !document.querySelector("dialog.ev-sheet")?.getAnimations().length);
  await shot(page, "22_학생_상세");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await page.locator("table.ev th", { hasText: "총점" }).click();
  await expect(rows.first()).toContainText("김하나");
  await page.locator("table.ev th", { hasText: "총점" }).click();
  await expect(rows.first()).toContainText("이두리");
  await shot(page, "21_평가_반명단");
});

// 뼈대 9절 ③: 학생 상세는 옆 창 — 표는 뒤에 그대로, 다른 학생은 창 안의 [앞 학생]·[다음 학생](표 정렬 차례, 주소를 바꿔 적고 같은 창), 새로 고침·주소로 들어와도 같은 창,
//   닫으면 눌러 연 창은 연 기록을 되돌리고(뒤로 한 번 = 들어오기 전 화면) 커서는 연 것으로(넘긴 뒤·주소로 연 창은 지금 학생의 줄로), 화면 읽기 알림(#203 검수 M1·M3·M5·L2·L3·L6)
test("평가 › 반 명단 학생 상세 옆 창: 넘기기·기록·주소·새로 고침·닫으면 커서·읽기 알림·반 바뀜·390", async ({ page }) => {
  test.setTimeout(120_000);
  await owner(page);
  await expect(page).toHaveURL(/\/class\/\d+\/\w+/); // 첫 화면 주소가 자리 잡은 뒤(학기·화면을 붙여 바꿔 적음)
  const before = page.url(); // 평가에 들어오기 전 화면
  await side(page).getByRole("link", { name: "평가 기록 대시보드", exact: true }).click();
  const rows = page.locator("table.ev tbody tr"), see = (i: number) => rows.nth(i).locator('[data-act="detail"]'), sheet = page.locator("dialog.ev-sheet"), sub = sheet.locator(".dh .note");
  const nextBtn = sheet.getByRole("button", { name: /다음 학생/ }), prevBtn = sheet.getByRole("button", { name: /앞 학생/ });
  const settle = () => page.waitForFunction(() => !document.querySelector("dialog.ev-sheet")?.getAnimations().length);
  await expect(rows).toHaveCount(2);
  const dashUrl = page.url();
  await expect(sheet, "학생을 고르기 전에는 옆 창이 없음").toHaveCount(0);
  const n0 = (await rows.nth(0).locator("td.l b").innerText()).trim(), n1 = (await rows.nth(1).locator("td.l b").innerText()).trim();
  await expect(see(0), "평가 상세 [보기]의 읽는 이름").toHaveAttribute("aria-label", `${n0} 성적 자세히`);
  await expect(rows.nth(0), "줄은 누르지 않는다(커서도 받지 않음)").not.toHaveAttribute("tabindex", /.*/);
  // 열기 → 읽기 알림: 머리 아래 줄(이름·반·석차)이 창 설명이고 바뀌면 알림
  await see(0).click();
  await expect(sub).toContainText(n0);
  await expect(page).toHaveURL(/\/dash\/\d+\/[^/]+$/);
  await expect(sub).toHaveAttribute("aria-live", "polite");
  expect(await sheet.getAttribute("aria-describedby"), "창 설명 = 머리 아래 줄").toBe(await sub.getAttribute("id"));
  await expect(rows.nth(0), "표는 뒤에 그대로 보임").toBeVisible();
  await expect(rows.nth(0)).toHaveClass(/pick/);
  await expect(sheet.locator(".db h4").first(), "소제목은 카드와 같은 모양").toHaveCSS("font-size", await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--fs-m").trim()));
  // 넘기기: 같은 창 · 주소만 바뀜 · 끝 단추는 아무 일 없음 · 앞 학생
  const first = await sheet.elementHandle();
  await expect(prevBtn, "첫 학생").toHaveAttribute("aria-disabled", "true");
  const u0 = page.url();
  await settle();
  await prevBtn.click({ force: true }); // 흐린(aria-disabled) 단추도 눌러 봄 — 아무 일 없어야 함
  expect(page.url(), "첫 학생에서 [앞 학생]은 주소 그대로").toBe(u0);
  await nextBtn.click();
  await expect(sub).toContainText(n1);
  expect(page.url(), "학생마다 주소가 바뀜").not.toBe(u0);
  expect(await first!.evaluate((d) => d.isConnected), "창을 닫고 다시 열지 않고 내용만 바꿈").toBe(true);
  await expect(rows.nth(1)).toHaveClass(/pick/);
  await expect(nextBtn, "끝 학생").toHaveAttribute("aria-disabled", "true");
  const u1 = page.url();
  await nextBtn.click({ force: true });
  expect(page.url(), "끝 학생에서 [다음 학생]은 주소 그대로").toBe(u1);
  await expect(sub).toContainText(n1);
  await expect(nextBtn).toBeFocused();
  await prevBtn.click();
  await expect(sub).toContainText(n0);
  await nextBtn.click(); // 세 번 넘김
  await expect(sub).toContainText(n1);
  // 닫기: 눌러 연 창 → 기록을 되돌림(넘긴 만큼 쌓이지 않음) · 넘긴 뒤라 커서는 지금 학생(n1)의 줄
  await settle();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page, "닫으면 주소에서 학생이 빠짐").toHaveURL(dashUrl);
  await expect(see(1), "넘긴 뒤 닫으면 지금 학생 줄의 [보기]로").toBeFocused();
  await page.goBack();
  await expect(page, "[뒤로] 한 번이면 들어오기 전 화면").toHaveURL(before);
  await page.goForward();
  await expect(rows).toHaveCount(2);
  // 첫 학생에서 [뒤로] → 닫힘(넘긴 뒤에도 한 번)
  await see(0).click();
  await expect(sub).toContainText(n0);
  await nextBtn.click();
  await expect(sub).toContainText(n1);
  await settle();
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(dashUrl);
  // 넘기지 않고 닫으면 연 것으로: [보기] → 그 [보기]
  await see(1).click();
  await expect(sub).toContainText(n1);
  await settle();
  await sheet.getByRole("button", { name: "닫기" }).click();
  await expect(see(1), "닫으면 누른 [보기]로 커서").toBeFocused();
  await expect(page).toHaveURL(dashUrl); // 닫으며 되돌린 기록(뒤로)이 끝난 뒤 다음을 누름
  // [보기]에서 Enter 로 열기(글 링크)
  await see(1).focus();
  await page.keyboard.press("Enter");
  await expect(sub).toContainText(n1);
  await settle();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(dashUrl);
  // 정렬 뒤 차례: 최종 내림차순 → 표 첫 줄이 차례 1, [다음 학생]은 표 둘째 줄
  await page.locator("table.ev th", { hasText: "총점" }).click();
  const s0 = (await rows.nth(0).locator("td.l b").innerText()).trim(), s1 = (await rows.nth(1).locator("td.l b").innerText()).trim();
  await see(0).click();
  await expect(sheet.locator(".ev-nav")).toContainText("2명 가운데 1번째");
  await expect(sub).toContainText(s0);
  await nextBtn.click();
  await expect(sub).toContainText(s1);
  await expect(sheet.locator(".ev-nav")).toContainText("2명 가운데 2번째");
  // 새로 고쳐도 같은 옆 창 · 주소로 연 창은 닫으면 학생만 빠지고 커서는 그 줄
  await page.reload();
  await expect(sub, "새로 고쳐도 같은 옆 창").toContainText(s1);
  await settle();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page, "주소로 연 창은 닫으면 학생만 빠짐").toHaveURL(/\/dash\/\d+$/);
  await expect(rows.filter({ hasText: s1 }).locator('[data-act="detail"]'), "주소로 열린 창도 닫으면 그 학생 줄의 [보기]로 커서").toBeFocused();
  // 반 칸이 바른 모양이 아니면(앞 0) 바른 주소로 바꿔 적고, 닫은 뒤 창이 저절로 다시 열리지 않음
  const [, base, cls] = /^(.*\/dash\/)(\d+)$/.exec(page.url())!;
  const sid = (await rows.nth(0).getAttribute("data-sid"))!;
  await page.goto(`${base}0${cls}/${sid}`);
  await expect(sheet).toHaveCount(1);
  await expect(page).toHaveURL(`${base}${cls}/${sid}`);
  await settle();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(`${base}${cls}`);
  await page.waitForTimeout(500);
  await expect(sheet, "닫은 뒤 다시 열리지 않음").toHaveCount(0);
  // 명단에 없는 학생 id → 창 없이 학생을 빼고 알림
  await page.goto(`${base}${cls}/00000000-0000-0000-0000-000000000000`);
  await expect(page.locator("#toasts")).toContainText("이 반 평가 명단에 없는 학생입니다(성적이 아직 없으면 보이지 않습니다)");
  await expect(page).toHaveURL(`${base}${cls}`);
  await expect(sheet).toHaveCount(0);
  // 열린 채 반이 바뀌면(주소) 옆 창은 닫힘
  const clsPick = page.locator(".head .cond").getByLabel("반", { exact: true });
  await clsPick.selectOption({ label: "Q반(Quantum)" });
  await expect(page).not.toHaveURL(`${base}${cls}`);
  const qUrl = page.url();
  await clsPick.selectOption({ label: "P반(Photon)" });
  await expect(rows).toHaveCount(2);
  await see(0).click();
  await expect(sheet).toHaveCount(1);
  await page.evaluate((h) => { location.hash = h; }, new URL(qUrl).hash);
  await expect(sheet, "반이 바뀌면 닫힘").toHaveCount(0);
  await expect(page).toHaveURL(qUrl);
  await page.goto(`${base}${cls}`);
  await expect(rows).toHaveCount(2);
  for (const w of [1440, 390]) {
    await page.setViewportSize({ width: w, height: w > 767 ? 900 : 844 });
    await page.locator("main [data-sid]").first().locator('[data-act="detail"]').click(); // 390 은 학생 카드(표 대신)
    await expect(sheet).toHaveCount(1);
    await settle();
    const box = (await sheet.boundingBox())!;
    if (w <= 767) expect(Math.round(box.width), "390 은 화면 가득").toBe(w);
    else expect(box.x, "1440 은 오른쪽에서 나옴(표가 왼쪽에 보임)").toBeGreaterThan(w / 3);
    expect(await sheet.locator(".db").evaluate((el) => el.scrollWidth - el.clientWidth), `${w} 옆으로 넘치지 않음`).toBeLessThanOrEqual(1);
    await shot(page, `22b_학생_상세_옆창_${w}`);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("평가 › 관리 대상(옛 집중관리 · 과목 경보): 담임 지정, 조치 기록, 경보 조치, 선생님별", async ({ page }) => {
  await owner(page);
  await side(page).getByRole("link", { name: "실전특강 설정", exact: true }).click();
  await page.getByRole("button", { name: "P반(Photon) 고치기" }).click(); // 설정 반 표: 줄 끝 [고치기]
  await dlg(page).getByLabel("반 담임").selectOption({ label: "소속선생" });
  await dlg(page).getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("table", { name: "반 목록" }).locator("tbody tr", { hasText: "P반(Photon)" })).toContainText("소속선생");

  await side(page).getByRole("link", { name: "평가 기록 대시보드", exact: true }).click();
  const cond = page.locator(".head .cond");
  await cond.getByRole("tab", { name: "관리 대상" }).click();
  await expect(page.getByRole("heading", { name: "평가 기록 대시보드", exact: true })).toBeVisible();
  await expect(cond.getByLabel("모아 보기", { exact: true })).toHaveValue("class"); // 강사로 연결되지 않은 원장 = 반별
  await expect(cond.getByLabel("볼 때", { exact: true }), "점수는 반별 성적과 같은 학기 처음 ~ 오늘 하나뿐(원장님 12-31)").toHaveCount(0);
  await cond.getByLabel("반", { exact: true }).selectOption({ label: "P반(Photon)" });
  await cond.getByLabel("상태", { exact: true }).selectOption("all"); // 조치한 줄도 보이게(처리할 것만 보면 기록한 줄은 빠짐)
  const low = page.locator('table.fu tbody tr[data-kind="low5"]');
  // 반 하위 5: P반은 2명(5명 이하)이라 반 평균보다 낮은 이두리만(원장님 12-22 18번 — 예전에는 둘 다). 셈 기준 글에도 그 규칙
  await expect(low).toHaveCount(1);
  await expect(low.first()).toContainText("이두리");
  await expect(page.getByTestId("care-rule")).toContainText("반이 5명 이하이면 반 평균보다 낮은 학생만");
  await expect(page.locator(".kpi", { hasText: "처리할 것" }).locator(".v")).toHaveText("1건");
  // [조치 기록 쓰기] → 조치 기록 창(뼈대 9절). 창 제목은 그 줄의 학생, 저장은 그 학생 번호로만 간다
  const who1 = (await low.first().locator("a[data-sheet]").getAttribute("data-sheet"))!;
  const fu1 = page.locator(`table.fu tbody tr[data-kind="low5"][data-sid="${who1}"]`); // 조치하면 줄 차례가 바뀐다(처리할 것 먼저) — 차례가 아니라 학생으로 집는다
  const fuBtn = () => fu1.getByRole("button", { name: "조치 기록 쓰기" });
  const fuCase: DlgCase = { name: "조치 기록 — 이두리", open: () => fuBtn().click(), opener: fuBtn, edit: () => dlg(page).getByLabel("내용").fill("가상 버릴 글"),
    save: () => dlg(page).getByRole("button", { name: "저장", exact: true }), action: "followupSave" };
  await closeChecks(page, fuCase); // Esc·바깥 누름·고친 뒤 물음(끝나면 고친 채 열려 있음)
  // [버리고 닫기]면 적던 글을 지운다(물음 글 그대로) — 다시 열면 빈 칸
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "버리고 닫기" }).click();
  await expect(dlg(page)).toHaveCount(0);
  await fuBtn().click();
  await expect(dlg(page)).toHaveAttribute("aria-label", "조치 기록 — 이두리");
  await expect(dlg(page).getByLabel("내용"), "버리고 닫은 글은 남지 않음").toHaveValue("");
  await expect(dlg(page).getByLabel("작성 선생님").locator("option:checked")).toHaveText("소속선생");
  await dlg(page).getByLabel("조치 유형").selectOption("학부모 상담");
  await dlg(page).getByLabel("내용").fill("전화 상담 15분");
  { const vp = page.viewportSize()!; for (const w of [1440, 390]) { await page.setViewportSize({ width: w, height: 844 }); await page.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.timeline instanceof DocumentTimeline && x.effect?.getComputedTiming().iterations !== Infinity).map((x) => x.finished.catch(() => undefined)))); await shot(page, `dlg_fu_${w}`); } await page.setViewportSize(vp); } // 창 사진 1440·390(열리는 움직임이 끝난 뒤)
  { const vp = page.viewportSize()!; await page.setViewportSize({ width: 390, height: 844 }); await noOverflow(dlg(page), "조치 기록 창 390"); await page.setViewportSize(vp); }
  const sent1 = page.waitForRequest((r) => r.url() === API && r.postDataJSON()?.action === "followupSave");
  await saveChecks(page, fuCase); // 두 번 눌러도 요청 하나 · 저장 중 닫기 물음 · 닫힌 뒤 커서는 [조치 기록 쓰기]
  expect((await sent1).postDataJSON()).toMatchObject({ student_id: who1, kind: "학부모 상담", body: "전화 상담 15분" });
  await expect(dlg(page)).toHaveCount(0);
  await expect(page.locator(".kpi", { hasText: "조치함" }).locator(".v")).toHaveText("1건 가운데 1건");
  await expect(fu1).toContainText("조치함 · 1건");
  await expect(fu1.locator(".lg-line.row-in"), "방금 적은 기록 줄만 나타나는 움직임").toHaveCount(1);
  await expect(fu1.locator(".lg-line")).toContainText("학부모 상담");
  await shot(page, "23_관리대상_반별");

  // 과제 C·D 2회 연속 → 경보
  const m = await apiCall(page, "classMeta");
  const term = m.terms[0].id, pClass = m.classes.find((c: { name: string }) => c.name.startsWith("P반")).id;
  const sub = m.subjects.find((x: { name: string }) => x.name === "대수").id, stf = m.staff.find((x: { name: string }) => x.name === "소속선생").id;
  const t = await apiCall(page, "sessionSave", { term_id: term, on_date: "2026-08-29", start_t: "18:30", end_t: "21:30", cells: [{ class_id: pClass, subject_id: sub, staff_id: stf }] });
  const s1 = t.sessions.find((x: { on_date: string }) => x.on_date === "2026-08-22").id, s2 = t.sessions.find((x: { on_date: string }) => x.on_date === "2026-08-29").id;
  const kim = ((await apiCall(page, "rosterList", { course_id: m.courses[0].id })).rows as { name: string; student_id: string }[]).find((x) => x.name === "김하나")!.student_id;
  await apiCall(page, "recordSave", { session_id: s1, class_id: pClass, student_id: kim, field: "hw", value: "C" });
  await apiCall(page, "recordSave", { session_id: s2, class_id: pClass, student_id: kim, field: "hw", value: "D" });
  await page.goto(`/#/weiz/class/${term}/care/class/${pClass}?f=open`);
  const row = page.locator('table.fu tbody tr[data-kind="alert"]', { hasText: "김하나" });
  await expect(row).toBeVisible();
  // 왼쪽 [평가] 숫자 = 관리 대상 처리할 것(처음 보기 = 반별 전체 — 학생은 P반뿐이라 이 반의 수와 같음, 총괄 결정 12-20): 둘 다 김하나 — 경보 하나 + 반 하위 하나.
  //   과제가 C · D 라 김하나 85.8 → 72.3, 이두리는 빈 과제가 B 라 81.1 → 반 평균보다 낮은 학생이 김하나로 바뀐다(반 하위는 반 평균 아래만, 원장님 12-22 18번)
  await expect(page.locator(".kpi", { hasText: "처리할 것" }).locator(".v")).toHaveText("2건");
  await expect(side(page).getByRole("link", { name: "평가 기록 대시보드", exact: true }).locator("small")).toHaveText("할 일 2");
  await expect(page.locator('table.fu tbody tr[data-kind="low5"]')).toHaveCount(1);
  await expect(page.locator('table.fu tbody tr[data-kind="low5"]')).toContainText("김하나");
  await expect(row).toContainText("과제 C·D 2회 연속");
  await expect(row).toContainText(/조치 전 · \d+일 지남/);
  await expect(page.locator(".head").getByRole("button", { name: "처리할 것 복사" })).toBeEnabled();
  await shot(page, "24_관리대상_경보");
  await row.getByRole("button", { name: "조치 기록 쓰기" }).click();
  await expect(dlg(page)).toHaveAttribute("aria-label", "조치 기록 — 김하나");
  await dlg(page).getByLabel("내용").fill("과제 재제출 받음");
  await dlg(page).getByLabel("조치 유형").selectOption("과제 재제출");
  const sent2 = page.waitForRequest((r) => r.url() === API && r.postDataJSON()?.action === "followupSave");
  await dlg(page).getByRole("button", { name: "저장", exact: true }).click();
  expect((await sent2).postDataJSON(), "경보 줄의 학생으로 저장").toMatchObject({ student_id: kim, kind: "과제 재제출" });
  await expect(dlg(page)).toHaveCount(0);
  await expect(page.locator('table.fu tbody tr[data-kind="alert"]'), "처리할 것에서 빠짐").toHaveCount(0);
  await cond.getByLabel("상태", { exact: true }).selectOption("all");
  await expect(page.locator('table.fu tbody tr[data-kind="alert"]', { hasText: "김하나" })).toContainText("늦게 조치함");
  // 강사별 · 전체: 강사별 대응 현황(접힌 칸) · 강사를 고르면 그 강사의 과목 하위 3 + 경보
  await cond.getByLabel("모아 보기", { exact: true }).selectOption("teacher");
  await expect(page.locator("details", { hasText: "선생님별 조치 현황" })).toContainText("소속선생");
  await cond.getByLabel("선생님", { exact: true }).selectOption({ label: "소속선생" });
  // 과목 하위 3 도 과목 반 평균보다 낮은 학생만(총괄 결정 12-25): 두 명 가운데 평균 위인 이두리는 안 잡힘
  await expect(page.locator('table.fu tbody tr[data-kind="low3"]', { hasText: "김하나" })).toContainText("P반(Photon)");
  await expect(page.locator('table.fu tbody tr[data-kind="low3"]')).toHaveCount(1);
  await shot(page, "26_관리대상_선생님별");
  // 옛 주간 입력의 '이번 회 경보' 알림 칸은 주간 기록에 없다(경보는 관리 대상 한 곳 — 짜임 승인 12-20). 그 회차·반 칸은 그대로 열림
  await page.goto(`/#/weiz/class/${term}/input/${s2}/${pClass}`);
  await expect(page.getByRole("heading", { name: "주간 기록" })).toBeVisible();
  await expect(page.locator(".callout.al-in")).toHaveCount(0);
});

/** 그 액션의 첫 요청 하나를 붙잡는다(release() 로 보냄). 다른 요청은 그대로. 쓰는 도중에 늦은 응답이 오는 순서를 매번 만든다. */
async function holdFirst(page: Page, action: string) {
  let release = () => {};
  const gate = new Promise<void>((ok) => { release = ok; });
  let first = true;
  await page.route("**/api", async (r) => {
    if (!first || !isAction(r.request(), action)) return r.fallback();
    first = false;
    await gate;
    await r.fallback();
  });
  return { release, off: () => page.unroute("**/api") };
}

test("반편성: 앞 칸 저장 응답이 쓰는 도중에 와도 다음 학생 점수가 남아 저장됨", async ({ page }) => {
  await owner(page);
  await side(page).getByRole("link", { name: "학생·반편성" }).click();
  const kim = page.locator("table.roster tbody tr", { hasText: "김하나" }), lee = page.locator("table.roster tbody tr", { hasText: "이두리" });
  await expect(kim).toBeVisible();
  const h = await holdFirst(page, "rosterSave");
  await kim.getByLabel("김하나 대수").fill("10");
  await kim.getByLabel("김하나 대수").blur();       // 앞 칸 저장(응답 붙잡음)
  await lee.getByLabel("이두리 대수").fill("20");   // 그동안 다음 학생 점수를 치는 중
  h.release();
  await expect(kim.locator("td.tot")).toHaveText("10"); // 앞 칸 응답으로 화면이 다시 그려짐
  const saved = page.waitForResponse((r) => isAction(r.request(), "rosterSave"));
  await lee.getByLabel("이두리 대수").blur();
  await saved;
  await h.off();
  await page.reload();
  await expect(page.locator("table.roster tbody tr", { hasText: "이두리" }).getByLabel("이두리 대수")).toHaveValue("20");
});

test("주간 기록: 한 칸 저장이 실패하면 그 칸만 서버 값으로, 다른 칸에 쓰던 글은 남음", async ({ page }) => {
  await owner(page);
  const db0 = testDb();
  let sess = 0;
  try { sess = Number((await db0`select id from class.sessions where on_date = '2026-08-22' order by id limit 1`)[0].id); } finally { await db0.end(); }
  const m = await apiCall(page, "classMeta"), pClass = m.classes.find((c: { name: string }) => c.name.startsWith("P반")).id;
  await page.goto(`/#/weiz/class/${m.terms[0].id}/input/${sess}/${pClass}`);
  const kim = page.getByLabel("김하나 노트 미흡", { exact: true });
  const lee = page.getByLabel("이두리 노트 미흡", { exact: true });
  await expect(kim).toBeVisible();
  const before = await kim.inputValue();
  let first = true;
  await page.route("**/api", async (r) => {
    if (!first || !isAction(r.request(), "recordSave")) return r.fallback();
    first = false;
    // 서버가 거절하게(없는 칸 이름) 바꿔 보낸다 = 실제 저장 실패
    await r.continue({ postData: JSON.stringify({ ...(r.request().postDataJSON() as object), field: "없는칸" }) });
  });
  await kim.fill("7");
  await kim.blur();                 // 이 저장은 실패
  await lee.fill("3");              // 그동안 다른 칸에 쓰는 중
  await expect(page.locator(".toast.bad")).toBeVisible();
  await expect(kim).toHaveValue(before); // 실패한 칸은 서버 값으로
  await expect(lee).toHaveValue("3");    // 쓰던 칸은 그대로
  const saved = page.waitForResponse((r) => isAction(r.request(), "recordSave"));
  await lee.blur();
  await saved;
  await page.unroute("**/api");
  await page.reload();
  await expect(page.getByLabel("이두리 노트 미흡", { exact: true })).toHaveValue("3");
  await expect(page.getByLabel("김하나 노트 미흡", { exact: true })).toHaveValue(before);
});
