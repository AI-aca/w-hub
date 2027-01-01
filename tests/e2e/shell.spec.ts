import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const menu = (page: Page) => page.getByRole("navigation", { name: "메뉴" });

test("처음 로그인한 선생님은 승인 대기", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "로그인" })).toBeVisible();
  await shot(page, "01_로그인");
  await loginAs(page, "kim@test.kr", "김선생");
  await expect(page.getByRole("heading", { name: "승인 대기 중" })).toBeVisible();
});

test("로그인 화면: 390·360px 휴대폰에서 옆으로 넘치지 않음", async ({ page }) => {
  await prepare(page);
  for (const w of [390, 360]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "로그인" })).toBeVisible();
    const r = await page.evaluate(() => {
      const box = document.querySelector(".gatebox")!.getBoundingClientRect();
      const inner = Math.max(...[...document.querySelectorAll(".gatebox *")].map((e) => e.getBoundingClientRect().right));
      return { sw: document.documentElement.scrollWidth, iw: window.innerWidth, box: box.right, left: box.left, inner };
    });
    await shot(page, `01_로그인_${w}`);
    expect(r.sw, `${w}px 로그인 가로 넘침`).toBeLessThanOrEqual(r.iw);
    expect(r.left).toBeGreaterThanOrEqual(0);
    expect(r.box).toBeLessThanOrEqual(r.iw);
    expect(r.inner, `${w}px 로그인 상자 안 내용이 상자 밖으로`).toBeLessThanOrEqual(r.box);
  }
});

test("원장: 홈 · 작업공간 전환", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await expect(page.locator(".ws-switch")).toBeVisible();
  await expect(menu(page)).toContainText("학생");
  await expect(menu(page)).toContainText("관리");
  // 홈 = homeData(항목 117 공용 틀): 맨 위 '진행' 판 줄 · 지금 바로 할 일(묶음 머리의 수) · 이어서 하기. 옛 숫자 카드(.kpi)와 '내 업무' 권한 표는 없음
  await expect(page.locator(".ht-g[data-key=pending] .ht-n")).toHaveText("1개");
  await expect(page.getByRole("region", { name: "진행" })).toBeVisible();
  await expect(page.locator(".home .kpi")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "지금 바로 할 일" })).toBeVisible();
  await expect(page.getByRole("region", { name: "이어서 하기" })).toBeVisible();
  await expect(page.locator(".main")).not.toContainText("내 업무");
  await expect(page.locator(".main table")).toHaveCount(0);
  // 영역 표시 이름(migration 0011): 주말반 → 실전특강. 꺼진 입시·미완성 표현은 보이지 않는다(화면_기준 1-6)
  await expect(page.locator(".main")).not.toContainText("영재학교·과학고 입시");
  await expect(page.locator(".main")).not.toContainText("옮기는 중");
  await expect(page.locator(".main")).not.toContainText("준비 중");
  await expect(page.locator(".main")).not.toContainText("주말반");
  // 내 권한은 오른쪽 위 내 계정 메뉴 안으로(원장 = 전체 권한)
  await page.getByRole("button", { name: "내 계정" }).click();
  await expect(page.locator(".top .me .pop .myperm")).toContainText("전체 권한 (원장)");
  await page.getByRole("button", { name: "내 계정" }).click();
  await expect(page.locator(".top .me .pop")).toHaveCount(0);
  await shot(page, "02_원장_홈");
  await page.locator(".ws-switch").getByRole("tab", { name: "연세국제" }).click();
  await expect(page).toHaveURL(/#\/yonsei\/home$/);
  // 작업공간 B도 같은 메뉴 표에서 켜진 메뉴만(문제은행·일정 메뉴는 없앰, 꺼진 입시는 숨김)
  await expect(page.locator(".main")).not.toContainText("문제은행");
  await expect(page.locator(".main")).not.toContainText("실전특강");
  await expect(menu(page)).not.toContainText("입시");
  await shot(page, "03_원장_작업공간 B_홈");
  await page.reload();
  await expect(page.locator(".ws-switch .on")).toHaveText("연세국제");
});

test("원장: 한 선생님에게 학생(소라)·내신·실전특강 권한", async ({ page }) => {
  await prepare(page);
  await page.goto("/#/weiz/admin/users");
  await loginAs(page, "owner@test.kr");
  await page.goto("/#/weiz/admin/users");
  await page.getByRole("row", { name: /kim@test.kr/ }).getByRole("button", { name: /고치기$/ }).click(); // 줄 누르기 대신 [고치기](항목 117 짜임 글 26)
  const d = page.getByRole("dialog", { name: "계정 고치기" });
  const weiz = d.locator('.perm-ws[data-ws="weiz"]');
  const stu = weiz.locator('.perm-row[data-area="students"]');
  await stu.getByRole("button", { name: "입력" }).click();
  await stu.getByRole("button", { name: "송도" }).click();
  await weiz.locator('.perm-row[data-area="scores_naesin"]').getByRole("button", { name: "입력" }).click();
  await weiz.locator('.perm-row[data-area="scores_weekly"]').getByRole("button", { name: "입력" }).click();
  await shot(page, "04_권한_편집");
  await d.getByRole("button", { name: "저장" }).click();
  await expect(d).toBeHidden();
  await expect(page.getByRole("row", { name: /kim@test.kr/ })).toContainText("승인");
  await shot(page, "05_계정_목록");
});

test("선생님: 작업공간 A만 보이고, 담당 센터 학생만 등록", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "kim@test.kr");
  await expect(page.locator(".ws-switch")).toHaveCount(0);
  await expect(menu(page)).toContainText("학생");
  await expect(menu(page)).not.toContainText("관리");
  // 홈 카드·내 권한은 켜진 영역만 — 시험 DB 에서 꺼져 있는 성적·내신은 카드에도 내 권한에도 없다
  // 항목 117 홈: 숫자 카드 대신 진행 판(.pg) · 재원 학생 상자(data-key=students)
  await expect(page.locator(".home .pg[data-key=students]")).toBeVisible();
  await expect(page.locator(".home .pg", { hasText: "내신" })).toHaveCount(0);
  await page.getByRole("button", { name: "내 계정" }).click();
  const perm = page.locator(".top .me .pop .myperm");
  await expect(perm.locator('li[data-area="scores_weekly"]')).toContainText("성적·실전특강");
  await expect(perm.locator('li[data-area="scores_weekly"]')).toContainText("입력");
  await expect(perm.locator('li[data-area="scores_naesin"]')).toHaveCount(0);
  await expect(perm).not.toContainText("전체 권한");
  await page.getByRole("button", { name: "내 계정" }).click();
  await shot(page, "06_선생님_홈");
  await menu(page).getByRole("link", { name: "학생" }).click();
  // [+ 학생 등록] = 목록 위 창(항목 117 뼈대 9절). 담당 센터만 고를 수 있음. 등록 뒤 보던 목록에 새 줄 → 그 줄로 학생 화면
  await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
  const reg = page.getByRole("dialog", { name: "학생 등록" });
  await expect(reg.getByLabel("센터", { exact: true }).locator("option")).toHaveText(["송도"]);
  await reg.getByLabel("1번째 줄 이름", { exact: true }).fill("홍길동");
  await reg.getByLabel("1번째 줄 학교", { exact: true }).fill("소라고");
  await reg.getByLabel("중1 입학 연도", { exact: true }).fill("2026");
  await reg.getByRole("button", { name: "등록", exact: true }).click();
  await expect(reg).toHaveCount(0);
  await page.locator(".main table tbody tr", { hasText: "홍길동" }).click();
  await expect(page.getByRole("heading", { name: "홍길동" })).toBeVisible();
  // 학생 한 명 화면은 읽는 모양으로 열고 고치기는 [정보 고치기] 창 [저장](뼈대 확정 3절 · 원장님 결정)
  await expect(page.getByRole("button", { name: "저장", exact: true })).toHaveCount(0);
  await page.locator("main .head").getByRole("button", { name: "정보 고치기" }).click();
  const ed = page.getByRole("dialog", { name: "학생 정보 고치기" });
  await ed.locator('textarea[name="memo"]').fill("물리 강함");
  await ed.getByRole("button", { name: "저장", exact: true }).click();
  await expect(ed).toHaveCount(0);
  // 바뀐 내역은 머리 보조 단추로 여는 옆 창(공용 history_drawer, 항목 117 뼈대 9절)
  await page.locator(".head").getByRole("button", { name: "바뀐 내역" }).click();
  await expect(page.getByRole("dialog", { name: "바뀐 내역" })).toContainText("메모");
  await expect.poll(async () => { const b = await page.getByRole("dialog", { name: "바뀐 내역" }).boundingBox(); return b ? Math.round(b.x + b.width) : 0; }).toBe(page.viewportSize()!.width); // 다 밀려 들어온 뒤 찍음
  await shot(page, "07_학생_바뀐내역");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "바뀐 내역" })).toHaveCount(0);
  await expect(page.getByTestId("stu-info")).toContainText("물리 강함");
  await page.locator(".toast").first().waitFor({ state: "detached" });
  await shot(page, "08_학생_기본정보");
});

test("옛 주소(즐겨찾기·옛 링크)는 새 자리로 바로 옮긴다 — 세부 주소까지(docs/계획서.md 3-4)", async ({ page }) => {
  test.setTimeout(120_000); // 옛 주소 34가지 × 두 바퀴
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  const cases: [string, RegExp][] = [
    ["/#/weiz/scores", /#\/weiz\/mock$/],
    ["/#/weiz/scores/12/report", /#\/weiz\/mock\/12\/report$/],
    ["/#/weiz/scores/naesin", /#\/weiz\/naesin$/],
    ["/#/weiz/scores/naesin/stats", /#\/weiz\/naesin\/stats$/],
    ["/#/weiz/analysis", /#\/weiz\/naesin\/qinput$/],
    ["/#/weiz/analysis/report", /#\/weiz\/naesin\/qreport$/],
    ["/#/weiz/analysis/list", /#\/weiz\/naesin\/qlist$/],
    ["/#/weiz/analysis/settings", /#\/weiz\/naesin\/qsettings$/],
    ["/#/weiz/calendar", /#\/weiz\/home$/],
    ["/#/weiz/bank", /#\/weiz\/home$/],
    ["/#/weiz/class/7/tasks", /#\/weiz\/class\/7\/overview$/],
    ["/#/yonsei/scores", /#\/yonsei\/naesin$/], // 모의고사가 없는 작업공간
    ["/#/yonsei/analysis/stats", /#\/yonsei\/naesin\/qstats$/],
    // 입시 한 메뉴 시절 주소 → 입시 네 메뉴(생기부·자소서·면접·지원·합격, 뼈대 확정 1절). 학생 번호·조건까지 그대로
    ["/#/weiz/admission", /#\/weiz\/record$/],
    ["/#/weiz/admission?y=2028&q=가상", /#\/weiz\/record\?y=2028&q=/],
    ["/#/weiz/admission/record", /#\/weiz\/record$/],
    ["/#/weiz/admission/essays", /#\/weiz\/essay$/],
    ["/#/weiz/admission/interviews", /#\/weiz\/interview$/],
    ["/#/weiz/admission/bulk", /#\/weiz\/record\/bulk$/],
    ["/#/weiz/admission/exemplars", /#\/weiz\/record\/exemplars$/],
    ["/#/weiz/admission/materials", /#\/weiz\/apply\/materials$/],
    ["/#/weiz/admission/settings", /#\/weiz\/record\/settings$/],
    ["/#/weiz/admission/guide", /#\/weiz\/record\/guide$/],
    ["/#/weiz/admission/s-1", /#\/weiz\/record\/s-1$/],
    ["/#/weiz/admission/s-1/report/5/teacher", /#\/weiz\/record\/s-1\/report\/5\/teacher$/],
    ["/#/weiz/admission/s-1/basis/5", /#\/weiz\/record\/s-1\/basis\/5$/],
    ["/#/weiz/admission/s-1/essay/9", /#\/weiz\/essay\/s-1\/9$/],
    ["/#/weiz/admission/s-1/essay/9/view", /#\/weiz\/essay\/s-1\/9\/view$/],
    ["/#/weiz/admission/s-1/interview/9", /#\/weiz\/interview\/s-1\/9$/],
    ["/#/yonsei/admission/mock", /#\/yonsei\/interview\/mock$/],
    // 입시 메뉴에 맞지 않는 세부 주소(손으로 친 주소) → 그 화면이 매인 메뉴로
    ["/#/yonsei/essay/mock", /#\/yonsei\/interview\/mock$/],
    ["/#/weiz/record/materials", /#\/weiz\/apply\/materials$/],
    ["/#/weiz/apply/bulk", /#\/weiz\/record\/bulk$/],
    ["/#/weiz/record/s-1/essay/9", /#\/weiz\/essay\/s-1\/9$/],
  ];
  for (const [from, to] of cases) {
    await page.goto("about:blank");
    await page.goto(from);
    await expect(page, `${from} → 새 주소`).toHaveURL(to);
  }
  // 뒤로 가기가 옛 주소로 돌아가 다시 옮겨지는 고리를 만들지 않는다(바꿔 넣기) — 모두, 홈에서 들어갔다 [뒤로]면 홈(미리 훑기 ①).
  // 이 바퀴는 화면 안 주소 바꾸기(hashchange)를 본다 — 홈도 화면 안에서 옮긴다(about:blank 를 거쳐 매번 화면 전체를 다시 받으면
  // 이 PC(Windows 개발 서버)에서는 한 번에 2~3초라 두 바퀴 66번이 시험 시간 120초를 넘었다. 처음 여는 주소는 위 바퀴가 본다)
  for (const [from, to] of cases) {
    await page.goto(from.startsWith("/#/yonsei") ? "/#/yonsei/home" : "/#/weiz/home");
    await expect(page.locator(".head h1")).toBeVisible();
    await page.goto(from);
    await expect(page, `${from} → 새 주소`).toHaveURL(to);
    await page.goBack();
    await expect(page, `${from} 에서 [뒤로]`).toHaveURL(/#\/(weiz|yonsei)\/home$/);
    await page.waitForTimeout(300); // 다시 옮겨져 앞으로 밀려나지 않는지
    await expect(page, `${from} 에서 [뒤로] 뒤 그대로`).toHaveURL(/#\/(weiz|yonsei)\/home$/);
  }
});

test("원장: 작업공간 B 학생 명단은 따로", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr");
  await page.goto("/#/weiz/students");
  // 4-A 구분: 처음 화면은 '전체' — 구분이 없는 학생(홍길동)도 보인다(총괄 결정 12-23). 구분을 고르면 거르고, '구분 없음'은 구분 없는 학생만
  await expect(page.getByRole("combobox", { name: "구분" })).toHaveValue("all");
  // 학생 목록은 화면 하나라 왼쪽 칸이 없고, 연도·구분·센터·검색은 머리의 조건 줄(화면_기준 3-0)
  await expect(page.locator(".side")).toHaveCount(0);
  await expect(page.locator(".content")).toContainText("홍길동");
  await page.getByRole("combobox", { name: "구분" }).selectOption("manage");
  await expect(page.locator(".content")).not.toContainText("홍길동");
  await page.getByRole("combobox", { name: "구분" }).selectOption("none");
  await expect(page.locator(".content")).toContainText("홍길동");
  await expect(page).toHaveURL(/[?&]k=none/); // 고른 조건은 주소에 남는다
  await shot(page, "09_작업공간 A_학생목록");
  await page.goto("/#/yonsei/students");
  await expect(page.getByTestId("stu-what")).toContainText("학생 0명");
  await shot(page, "10_작업공간 B_학생목록");
});

test("오래된 브라우저(AbortSignal.timeout 없음, Safari 15.x)에서도 요청이 되고, 60초 응답이 없으면 새로 고침 안내", async ({ page }) => {
  await page.clock.install(); // 60초를 기다리지 않고 시계를 앞으로 돌린다(가짜 시계도 AbortSignal.timeout 을 만들므로 그 뒤에 없앤다)
  // AbortSignal.timeout 을 없앤다(Safari 15.x 처럼). 옛 코드는 여기서 모든 요청이 '서버에 연결하지 못했습니다'가 된다
  await page.addInitScript(() => { Object.defineProperty(AbortSignal, "timeout", { value: undefined, configurable: true, writable: true }); });
  await prepare(page);
  await page.goto("/");
  expect(await page.evaluate(() => typeof (AbortSignal as unknown as { timeout?: unknown }).timeout)).toBe("undefined");
  await loginAs(page, "owner@test.kr");           // 요청이 정상으로 오가야 로그인이 끝난다
  await expect(menu(page)).toContainText("학생");
  // 학생 명단 요청 하나를 응답 없이 붙잡아 두고 61초가 지나게 한다
  await page.route("**/api", async (r) => {
    if ((r.request().postDataJSON() as { action?: string }).action === "studentList") return; // 응답하지 않음
    await r.fallback();
  });
  const asked = page.waitForRequest((r) => (r.postDataJSON() as { action?: string } | null)?.action === "studentList");
  await page.goto("/#/weiz/students");
  await asked;
  await page.clock.fastForward(61_000);
  await expect(page.locator(".main")).toContainText("저장됐을 수 있으니 새로 고침해 확인");
});
