// 6-8 화면 시험: 입시 › 학생 목록의 '합격·링크' 보기(원본 과학고 대시보드 칸) · [입시 정보] 창 · [입학요강·기출] 탭 · 설정의 자소서 문항·문자 추가 안내 · 좁은 화면.
//   합불(고르면 바로 저장, 1차 불 → 2차·최종 잠김), 링크·문자 복사(복사한 글을 화면 안에서 받아 확인), 지원학교 거르기, 입시 관리 끝내기·다시 관리(관리, 화면 말은 [학생]과 같은 '끝냄'),
//   권한마다 보이는 것(열람 = 합불 보기만·링크 없음, 입력 = 고르기·복사·입시 정보, 관리 = 끝내기·학년도·올리기·설정).
// 자료는 모두 지어낸 가상 자료. 실제 저장소는 부르지 않는다: 자료 올리기의 주소·저장소 PUT·등록은 page.route 로 가짜 응답(서버 쪽 흐름은 tests/server/admission_sci_test.ts).
// 입시 영역은 운영에서 꺼져 있고(ready=false) 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 admission_sci/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { testDb } from "./test_db";
import { fakePdf } from "./fake_pdf";
import { expect, test, type APIRequestContext, type Locator, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { prShot } from "./pr_shot";
import { closeChecks, type DlgCase, noOverflow, saveChecks } from "./dlg_checks";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_sci`;
const shot = async (page: Page, name: string, full = true) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function clean(page: Page, where: string) {
  const f = (await audit(page)).findings;
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);
}
/** 복사한 글을 화면 안에 모아 둔다(브라우저 클립보드 권한 없이) */
async function open(page: Page, email: string, path = "/#/weiz/record") {
  await page.addInitScript(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__copied.push(t); return Promise.resolve(); } } });
  });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const copied = (page: Page) => page.evaluate(() => (window as unknown as { __copied: string[] }).__copied);
// 입시 화면 목록 = 왼쪽(화면 다시 만들기 1): 예전 머리 탭 자리
const tabs = (page: Page) => page.locator("nav[aria-label='입시 화면'] a");
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const row = (page: Page, name: string) => page.locator(".content table.t tbody tr").filter({ hasText: name });
// 누른 뒤 주소가 그 목록으로 바뀐 것을 먼저 본다 — 앞 목록 표가 남은 동안 줄을 재면 앞 목록으로 통과할 수 있음(admission_work 120 과 같은 꼴, 총괄 msg_e50430880eb0)
const sciView = async (page: Page) => { await page.locator(".top").getByRole("link", { name: "지원·합격", exact: true }).click(); await expect(page).toHaveURL(/#\/weiz\/apply(\?.*)?$/); };
/** 그 줄의 '다른 구분의 최종' 칸(영재학교 탭 = '과학고 최종', 과학고 탭 = '영재학교 최종') */
const otherFin = async (page: Page, r: Locator) => r.locator("td").nth((await page.locator(".content table.t thead th").allInnerTexts()).findIndex((t) => /^(영재학교|과학고) 최종/.test(t)));
/** 학교 구분(영재학교 | 과학고) 고르기 — 지금 보는 구분이 늘 보임 */
const kind = async (page: Page, k: "영재학교" | "과학고") => {
  await page.getByRole("tablist", { name: "학교 구분" }).getByRole("tab", { name: k }).click();
  await expect(page.getByRole("tablist", { name: "학교 구분" }).getByRole("tab", { name: k })).toHaveAttribute("aria-selected", "true");
};
/** 빠른 거름 칩의 숫자(통계 상자 대신, 항목 117) */
const chipsOf = (page: Page) => page.getByRole("group", { name: "빠른 거름" });
const kv = (page: Page, k: string) => chipsOf(page).getByRole("button", { name: new RegExp(`^${k} ?\\d`) }).locator("b");

test("준비: 입시 영역 켜기(시험 DB 만)·계정(열람·입력·관리)·가상 학생(소라·다래·참고용)·학교별 문항 하나", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as J[];
  const cid = (n: string) => centers.find((c) => c.workspace_id === "weiz" && c.name === n).id;
  const m = (role: string) => ({ workspace_id: "weiz", area: "admission", role, center_ids: null });
  for (const [e, r, n] of [["sci-vw@test.kr", "viewer", "과학열람"], ["sci-ed@test.kr", "editor", "과학입력"], ["sci-ad@test.kr", "admin", "과학관리"]]) {
    await token(request, e, n);
    await call(request, "userSave", { email: e, status: "approved", memberships: [m(r), { workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
    await token(request, e, n);
  }
  for (const [k, n, c] of [["A", "가상과갑", "송도"], ["B", "가상과을", "청라"], ["R", "가상과참", "송도"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: cid(c), school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  }
  const rows = (await call(request, "admList")).rows as J[];
  for (const k of ["A", "B", "R"]) S["t" + k] = rows.find((r) => r.student_id === S[k]).track_id;
  await call(request, "admProfileSave", { track_id: S.tR, ver: 0, is_reference: true });
  // 합불은 그 구분의 지원학교가 있어야 고를 수 있다: 갑·을은 과학고 지원(영재학교 지원학교는 아래 시험에서 갑에게)
  await db`insert into admission.targets (track_id, school_name) values (${S.tA}, '가상과학고'), (${S.tB}, '가상둘째과고')`;
  await call(request, "admEssaySchoolSave", { school_name: "가상과학고", school_year: null, include_spaces: true, questions: [{ label: "가상 자기주도", content: "가상 문항", limit_chars: 1500, details: [] }] });
  await call(request, "admSmsNoticeSave", { notice: "가상 추가 안내 문장" });
});

test("지원 결과(입력): 원본 칸 · 학교 구분(영재학교·과학고) · 합불 고르면 저장(1차 불 → 2차·최종 잠김) · 영재학교 합격이면 과학고 지원 안 함 · 링크·문자 · 입시 정보 · 지원학교 거르기", async ({ page }) => {
  await open(page, "sci-ed@test.kr");
  await sciView(page);
  // 위 띠 입시 메뉴의 첫 목록(옛 전체 목록·표 보기 줄은 없앰, 항목 117): 제목 = 왼쪽에서 켜진 줄 이름
  await expect(page.getByRole("heading", { name: "지원 결과" })).toBeVisible();
  // 학교 구분: 영재학교가 먼저, 처음은 영재학교 탭 — 영재학교 지원학교가 있는 학생이 없으면 과학고(원장님 12-22 11번, 아래 '영재학교만' 시험). 같은 자리의 지원학교·1차·2차·최종이 고른 구분의 것(칸을 여섯 개 늘어놓지 않음)
  await expect(page.getByRole("tablist", { name: "학교 구분" }).getByRole("tab")).toHaveText(["영재학교", "과학고"]);
  await expect(page.getByRole("tablist", { name: "학교 구분" }).getByRole("tab", { name: "과학고" }), "지금 보는 구분 = 켜진 탭(따로 칩 없음)").toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".kindbar .chip")).toHaveCount(0);
  await expect(page.locator("[data-ai-block]"), "지원 결과는 AI 를 쓰지 않아 AI 키 띠 없음").toHaveCount(0);
  await expect(page.locator(".content table.t thead th")).toHaveText(["학생", "센터", "학교", "과학고 지원학교", "1차", "2차", "최종", "영재학교 최종", "링크 복사", "문자 글", "고치기"]); // 첫 화면 학년도 = 지금 학년도(검수 Rv162 ⑤) → 표의 학년도 칸은 '입시가 안 끝난 학생 모두'일 때만(lean, 설계 2-2)
  // '관리 중 전체'를 고르면 학년도 칸이 돌아오고 이름은 네 목록 모두 '입시 학년도'(확인 검수 Cf162 N3). 아래 시험은 다시 지금 학년도로
  const yr = page.locator(".cond").getByLabel("입시 학년도", { exact: true });
  await yr.selectOption("");
  await expect(page.locator(".content table.t thead th")).toHaveText(["학생", "센터", "학교", "입시 학년도", "과학고 지원학교", "1차", "2차", "최종", "영재학교 최종", "링크 복사", "문자 글", "고치기"]);
  await yr.selectOption("2028");
  // 통계 상자 대신 숫자 붙은 빠른 거름 칩(같은 셈, 항목 117) — 합격·링크에는 진단 숫자 대신 합격 숫자(PR #55 검수 낮음 3)
  await expect(page.locator(".kpis")).toHaveCount(0);
  await expect(chipsOf(page).getByRole("button")).toHaveText([/^전체\d+$/, /^영재학교 최종 합격\d+$/, /^과학고 최종 합격\d+$/, /^합격한 학생 모두\d+$/, /^과학고에 지원할 학생\d+$/, /^지원학교 미정\(과학고\)\d+$/, /^결과 안 넣은 학생\d+$/]);
  await expect(page.locator(".content table.t tbody tr").last(), "참고용 학생은 맨 뒤").toContainText("가상과참");
  const a = row(page, "가상과갑");
  await a.getByLabel("가상과갑 과학고 1차 합불").selectOption("불");
  await expect(page.locator(".hsave"), "6-A: 서버가 답한 뒤 머리 오른쪽 공용 저장 표시").toHaveText("저장됨");
  await expect(a.getByLabel("가상과갑 과학고 2차 합불")).toBeDisabled();
  await expect(a.getByLabel("가상과갑 과학고 최종 합불")).toHaveValue("불");
  await expect(page).toHaveURL(/#\/weiz\/apply(\?.*)?$/); // 고르기는 학생 화면으로 넘어가지 않음
  // 영재학교로 바꾸면 같은 자리가 영재학교 칸 · 그 오른쪽 '과학고 최종' 칸에 불(원장님 12-29: 최종 칸에 붙여 '- 과학고 불'로 보이지 않게)
  await kind(page, "영재학교");
  await expect(page.locator(".content table.t thead th")).toHaveText(["학생", "센터", "학교", "영재학교 지원학교", "1차", "2차", "최종", "과학고 최종", "링크 복사", "문자 글", "고치기"]);
  await expect(await otherFin(page, a)).toHaveText("불합격");
  // 영재학교 지원학교가 없으면 영재학교 합불은 고르는 칸 대신 빈칸(까닭은 마우스 글) — 지원학교를 넣으면 고를 수 있음
  await expect(a.locator("select")).toHaveCount(0);
  await expect(a.getByTitle("영재학교 지원학교를 먼저 넣으세요")).toHaveText(["", "", ""]);
  await clean(page, "지원 결과(영재학교, 지원학교 없음)");
  await shot(page, "01a_영재학교_지원학교없음");
  await prShot(page, 862, "apply-list");
  await prShot(page, 862, "apply-list-1280", 1280);
  await db`update admission.profiles set gifted_school = '가상영재학교' where track_id = ${S.tA}`;
  await page.goto("about:blank");
  await page.goto("/#/weiz/apply");
  await kind(page, "영재학교");
  await expect(a.getByLabel("가상과갑 영재학교 1차 합불"), "과학고 1차 '불'이어도 영재학교는 따로").toBeEnabled();
  // 1280: 합불을 고르는 칸이 있어도 표가 옆으로 넘치지 않아 끝의 [고치기]까지 다 보임
  const was = page.viewportSize()!;
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => page.locator(".content table.t").evaluate((t) => { let e = t.parentElement; while (e && !/auto|scroll/.test(getComputedStyle(e).overflowX)) e = e.parentElement; return e ? e.scrollWidth - e.clientWidth : -1; }), { message: "1280 에서 표가 넘친 폭(px)" }).toBeLessThanOrEqual(1);
  await prShot(page, 862, "apply-list-pick-1280", 1280);
  await page.setViewportSize(was);
  await a.getByLabel("가상과갑 영재학교 1차 합불").selectOption("합");
  await expect(a.getByLabel("가상과갑 영재학교 2차 합불")).toHaveValue("대기");
  await expect.poll(async () => (await db`select gifted_1st from admission.profiles where track_id = ${S.tA}`)[0].gifted_1st, "1차 저장 뒤 최종 고르기(입시 칸 ver)").toBe("합");
  await a.getByLabel("가상과갑 영재학교 최종 합불").selectOption("합");
  await expect.poll(async () => (await db`select gifted_1st, gifted_2nd, gifted_final, result_1st from admission.profiles where track_id = ${S.tA}`)[0])
    .toEqual({ gifted_1st: "합", gifted_2nd: "대기", gifted_final: "합", result_1st: "불" });
  // 합격 숫자: 영재학교·과학고 따로, 합계는 한 명은 한 번. 영재학교 합격 학생은 과학고 지원에서 뺌
  await expect(kv(page, "영재학교 최종 합격")).toHaveText("1");
  await expect(kv(page, "합격한 학생 모두")).toHaveText("1");
  await expect(kv(page, "과학고에 지원할 학생")).toHaveText("2");
  await expect(chipsOf(page).locator(".qc-note"), "알약 줄 안에 설명 글 없음(총괄 msg_4e09e65cf885 1)").toHaveCount(0);
  await expect(chipsOf(page).getByRole("button", { name: /^과학고에 지원할/ })).toHaveAttribute("title", "영재학교 최종 합격 학생은 뺌");
  await clean(page, "지원 결과(영재학교)");
  await shot(page, "01a_영재학교_보기");
  // 과학고로 돌아가면: 영재학교 합격 — 과학고 지원 안 함(고를 수 없음) · 이미 있던 과학고 값(불)은 지우지 않고 '확인' 표시
  await kind(page, "과학고");
  await expect(a).toContainText("영재학교 합격 — 과학고 지원 안 함");
  await expect(a.locator("select")).toHaveCount(0);
  // 사람이 넣어 둔 과학고 값은 한 번만, 쉬운 말로(표시 여러 개 붙이지 않음) · 영재학교 합격 글도 줄마다 한 번
  await expect(a.locator(".chip.warn")).toHaveText(["과학고 칸에 값이 남아 있습니다"]);
  await expect(a.getByLabel("가상과갑 과학고 칸에 값이 남아 있습니다: 1차 불합격 · 2차 불합격 · 최종 불합격")).toBeVisible();
  await expect(a.getByText("남은 값: 1차 불합격 · 2차 불합격 · 최종 불합격"), "마우스 없이도 남은 값이 글로 보임").toBeVisible();
  await expect(a.getByText("영재학교 합격 — 과학고 지원 안 함")).toHaveCount(1);
  await expect(await otherFin(page, a), "과학고 탭의 영재학교 최종 칸").toHaveText("합격");
  await expect(kv(page, "과학고 최종 합격")).toHaveText("0");
  await expect.poll(async () => (await db`select result_1st, result_2nd, result_final from admission.profiles where track_id = ${S.tA}`)[0]).toEqual({ result_1st: "불", result_2nd: "불", result_final: "불" });
  await clean(page, "지원 결과(과학고, 영재학교 합격)");
  await shot(page, "01b_과학고_영재학교합격");
  // 영재학교 최종을 다른 값으로 바꾸면 과학고 쪽을 다시 고를 수 있음
  await kind(page, "영재학교");
  await a.getByLabel("가상과갑 영재학교 최종 합불").selectOption("불");
  await expect.poll(async () => (await db`select gifted_final from admission.profiles where track_id = ${S.tA}`)[0].gifted_final).toBe("불");
  await kind(page, "과학고");
  await a.getByLabel("가상과갑 과학고 1차 합불").selectOption("합");
  await expect(a.getByLabel("가상과갑 과학고 2차 합불")).toBeEnabled();
  await expect(a.getByLabel("가상과갑 과학고 2차 합불")).toHaveValue("대기");
  await expect(await otherFin(page, a), "과학고 탭의 영재학교 최종 칸").toHaveText("불합격");
  await expect.poll(async () => (await db`select result_1st, result_2nd, result_final from admission.profiles where track_id = ${S.tA}`)[0]).toEqual({ result_1st: "합", result_2nd: "대기", result_final: "대기" });
  // 링크·문자
  await a.getByRole("button", { name: "가상과갑 링크 복사" }).click();
  await expect(page.locator(".toast").last()).toContainText("학생 링크를 복사했습니다.");
  // 6-A: 링크가 열리는 마지막 날(서버 expires_at)을 공용 날짜 형식으로 알림
  await expect(page.locator(".toast").last()).toContainText(/이 링크는 \d{4}-02-2[89] \([월화수목금토일]\)까지 열립니다\./);
  await a.getByRole("button", { name: "가상과갑 문자에 붙일 글 복사" }).click();
  await expect(page.locator(".toast").last()).toContainText("문자 글과 링크를 복사했습니다.");
  const [link, sms] = await copied(page);
  expect(link).toMatch(new RegExp(`^${WEB.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/?\\?student=[A-Za-z0-9_-]{24}$`));
  const wsName = String((await db`select name from core.workspaces where id = 'weiz'`)[0].name).trim(); // 머리말 = 작업공간 이름(시험 DB) + 센터
  expect(sms.startsWith(`[${wsName} 송도]\n\n과학고 합격을 위한 개별 관리 링크를 보내드립니다.`) && sms.includes("가상 추가 안내 문장\n* 모바일") && sms.includes(`가상과갑 학생의 링크\n\n링크 주소 - ${link}\n`), sms).toBe(true);
  await expect(row(page, "가상과참").getByRole("button", { name: /링크 복사/ })).toHaveCount(0);
  await clean(page, "지원 결과");
  await shot(page, "01_합격링크_입력");
  // 입시 정보(입력): 지원학교·담당 — 학년도·끝내기·새 링크는 없음
  await a.getByRole("button", { name: "가상과갑 지원학교 · 담당 고치기" }).click();
  const d = dlg(page, "지원학교 · 담당");
  await expect(d).toContainText("이름·학교·센터·연락처는");
  await expect(d.getByLabel("입시 학년도")).toHaveCount(0);
  await expect(d.getByRole("button", { name: "입시 끝내기" })).toHaveCount(0);
  await d.getByLabel("영재학교 지원학교").fill("가상영재학교");
  await d.getByLabel("과학고 지원학교").fill("가상과학고");
  await d.getByLabel("수학 선생님").fill("가상수학");
  await clean(page, "입시 정보(입력)");
  await shot(page, "02_입시정보_입력", false);
  const again = page.waitForResponse((r) => (r.request().postData() ?? "").includes('"admList"'));
  await d.getByRole("button", { name: "저장" }).click();
  await expect(d).toHaveCount(0);
  await again; // 저장한 값으로 목록을 다시 받은 뒤에 창을 또 연다(받기 전의 줄로 열면 옛 판이라 서버가 저장을 막는다)
  await expect(row(page, "가상과갑")).toContainText("가상과학고");
  // 정해 둔 지원학교를 바꿀 때: 최종 제출이 풀린다는 것을 먼저 알리고 묻는다(작업공간 B 와 같게 — 예전에는 말없이 풀렸다).
  await a.getByRole("button", { name: "가상과갑 지원학교 · 담당 고치기" }).click();
  await expect(d.getByLabel("수학 선생님")).toHaveValue("가상수학");
  await d.getByLabel("과학고 지원학교").fill("가상과학고둘");
  await d.getByRole("button", { name: "저장" }).click();
  const swap = dlg(page, "지원학교 바꾸기");
  await expect(swap).toContainText("과학고 지원학교를 '가상과학고'에서 '가상과학고둘'로 바꿉니다.");
  await expect(swap).toContainText("최종 제출했으면 최종 제출이 풀립니다. 이미 쓴 글은 삭제되지 않습니다.");
  await clean(page, "지원학교 바꾸기(묻는 창)");
  await prPhoto(page, 0, "ask-school-change");
  await prPhoto(page, 0, "ask-school-change-1280", 1280);
  await swap.getByRole("button", { name: "취소" }).click();
  await expect(d.getByLabel("과학고 지원학교"), "취소하면 창에 고친 글이 그대로(저장 안 함)").toHaveValue("가상과학고둘");
  await d.getByLabel("과학고 지원학교").fill("가상과학고");
  await d.getByLabel("과학 선생님").fill("가상과학");
  await d.getByRole("button", { name: "저장" }).click();
  await expect(d, "학교를 그대로 두고 담당만 고치면 묻지 않고 저장").toHaveCount(0);
  await expect(row(page, "가상과갑")).not.toContainText("가상과학고둘");
  // 지원학교 거르기(왼쪽)
  await page.getByLabel("지원학교", { exact: true }).selectOption("가상과학고");
  await expect(page.locator(".content table.t tbody tr")).toHaveCount(1);
  await page.getByLabel("지원학교", { exact: true }).selectOption("-");
  await expect(page.locator(".content table.t tbody tr")).toHaveCount(1);
  await page.getByLabel("지원학교", { exact: true }).selectOption("");
  // 영재학교로 바꾸면 거르기도 영재학교 지원학교로
  await kind(page, "영재학교");
  await expect(a).toContainText("가상영재학교");
  await page.getByLabel("지원학교", { exact: true }).selectOption("가상영재학교");
  await expect(page.locator(".content table.t tbody tr")).toHaveCount(1);
  await page.getByLabel("지원학교", { exact: true }).selectOption("");
  // 생기부 진단 보기로 돌아가면 원래 칸
  await page.locator(".top").getByRole("link", { name: "생기부", exact: true }).click();
  await expect(page.getByRole("heading", { name: "생기부 진단" })).toBeVisible();
});

test("넓은 화면·좁은 화면: 구분을 바꿔도 칸 너비가 같음 · 센터·학생 이름이 꺾이지 않음 · 연쇄로 들어간 '대기'만 있으면 알림 없음", async ({ page }) => {
  // 가상과을: 과학고 1차·2차·최종이 모두 '대기'(아직 정하지 않음)인 채 영재학교 최종 합 — 알릴 값이 없음
  await db`insert into admission.profiles (track_id, result_1st, result_2nd, result_final, gifted_1st, gifted_2nd, gifted_final, created_by, updated_by)
    values (${S.tB}, '대기', '대기', '대기', '합', '합', '합', 'e2e', 'e2e')
    on conflict (track_id) do update set result_1st = '대기', result_2nd = '대기', result_final = '대기', gifted_1st = '합', gifted_2nd = '합', gifted_final = '합', ver = admission.profiles.ver + 1`;
  try {
    await page.setViewportSize({ width: 1360, height: 860 });
    await open(page, "sci-ed@test.kr");
    await sciView(page);
    await kind(page, "과학고"); // 앞 시험에서 영재학교 지원학교를 넣어 처음 탭은 영재학교(원장님 12-22 11번)
    const b = row(page, "가상과을");
    await expect(b.getByText("영재학교 합격 — 과학고 지원 안 함")).toHaveCount(1);
    await expect(b.locator(".chip.warn"), "'대기'는 알리지 않음").toHaveCount(0);
    const widths = () => page.locator(".content table.t thead th").evaluateAll((ths) => ths.slice(0, 8).map((t) => Math.round(t.getBoundingClientRect().width)));
    const oneLine = () => page.locator(".content table.t tbody tr").evaluateAll((trs) => trs.every((tr) => [0, 1].every((i) => {
      const w = tr.children[i].querySelector("span"); return !!w && w.getClientRects().length === 1; // 꺾이면 줄마다 상자가 생김
    })));
    const sci = await widths();
    expect(await oneLine(), "센터·학생 한 줄").toBe(true);
    const cut = () => page.locator(".content table.t select.pass").evaluateAll((els) => els.map((e) => { // 고른 글(가장 긴 '발표 전')이 칸 안에 다 보이는지: 글 폭과 칸 안쪽 폭을 견줌
      const s = e as HTMLSelectElement, c = getComputedStyle(s), g = document.createElement("canvas").getContext("2d")!; g.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
      return Math.max(...[...s.options].map((x) => g.measureText(x.text).width)) - (s.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight));
    }).filter((n) => n > 0));
    expect(await cut(), "고르기 칸의 글이 잘리지 않음").toEqual([]);
    await shot(page, "09_넓은화면_과학고");
    await kind(page, "영재학교");
    expect(await widths(), "구분을 바꿔도 칸 너비 같음").toEqual(sci);
    expect(await oneLine()).toBe(true);
    await expect(await otherFin(page, b), "영재학교 합격 학생은 과학고 최종을 보이지 않음").toHaveText("");
    await shot(page, "10_넓은화면_영재학교");
    // 1280 도 같음(앞의 1280 시험은 표가 넘치지 않는 것만 봄)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(400); // 폭 맞춤(table_fit.ts)이 끝난 뒤
    const low = await widths();
    await kind(page, "과학고");
    await expect.poll(widths, { message: "1280 에서 구분을 바꿔도 칸 너비 같음" }).toEqual(low);
    await kind(page, "영재학교");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".content table.t").scrollIntoViewIfNeeded();
    await page.locator(".content table.t").evaluate((t) => { t.closest(".card")!.scrollLeft = 330; }); // 표는 카드 안에서 옆으로 밀림 — 합불 칸이 보이게
    await shot(page, "11_좁은화면_영재학교_표");
    await kind(page, "과학고");
    await page.locator(".content table.t").scrollIntoViewIfNeeded();
    await page.locator(".content table.t").evaluate((t) => { t.closest(".card")!.scrollLeft = 330; }); // 표는 카드 안에서 옆으로 밀림 — 합불 칸이 보이게
    await shot(page, "12_좁은화면_과학고_표");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "가로로 넘치지 않음").toBeLessThanOrEqual(0);
  } finally {
    await db`update admission.profiles set result_1st = '', result_2nd = '', result_final = '', gifted_1st = '', gifted_2nd = '', gifted_final = '', ver = ver + 1 where track_id = ${S.tB}`;
  }
});

test("열람: 합불은 보기만 · 링크·문자·관리 칸 없음", async ({ page }) => {
  await open(page, "sci-vw@test.kr");
  await sciView(page);
  await kind(page, "과학고"); // 처음 탭은 영재학교(앞 시험이 영재학교 지원학교를 넣음 — 원장님 12-22 11번)
  await expect(page.locator(".content table.t thead th")).toHaveText(["학생", "센터", "학교", "과학고 지원학교", "1차", "2차", "최종", "영재학교 최종"]);
  await expect(row(page, "가상과갑").locator("select")).toHaveCount(0);
  await expect(row(page, "가상과갑")).toContainText("합격");
  await expect(tabs(page)).toHaveText(["지원 결과", "입학요강·지난 입학시험"]); // 위 띠 [지원·합격] 왼쪽(항목 117)
});

test("관리: 입시 학년도·입시 끝내기(확인 창 → 목록에서 빠짐·링크 막힘) → 끝낸 학생 보기('끝냄') → 다시 관리", async ({ page }) => {
  await open(page, "sci-ad@test.kr");
  await sciView(page);
  await row(page, "가상과을").getByRole("button", { name: "가상과을 링크 복사" }).click();
  await expect.poll(async () => (await db`select count(*)::int as n from people.student_access where student_id = ${S.B} and expires_at > now()`)[0].n).toBe(1);
  await row(page, "가상과을").getByRole("button", { name: "가상과을 지원학교 · 담당 고치기" }).click();
  const d = dlg(page, "지원학교 · 담당");
  await expect(d.getByLabel("입시 학년도")).toHaveValue("2028");
  await clean(page, "입시 정보(관리)");
  await shot(page, "03_입시정보_관리", false);
  await d.getByRole("button", { name: "입시 끝내기" }).click();
  await expect(dlg(page, "입시 끝내기")).toContainText("이 학생의 입시를 끝내시겠습니까?");
  await dlg(page, "입시 끝내기").getByRole("button", { name: "끝내기" }).click();
  // 6-A: 서버 links_closed(막은 링크 수)를 알림
  await expect(page.locator(".toast").last()).toContainText("입시를 끝냈습니다. 학생 링크 1개를 막았습니다.");
  await expect(row(page, "가상과을")).toHaveCount(0);
  expect((await db`select count(*)::int as n from people.student_access where student_id = ${S.B} and expires_at > now()`)[0].n, "링크 막힘").toBe(0);
  await page.locator(".cond").getByText("끝낸 학생도 보기").click();
  await expect(row(page, "가상과을")).toContainText("끝냄");
  await page.locator(".top").getByRole("link", { name: "생기부", exact: true }).click();
  await expect(page).toHaveURL(/#\/weiz\/record(\?.*)?$/); // 앞(지원·합격) 표에도 "끝냄"이 있어 주소가 바뀐 뒤 잼
  await expect(page.getByRole("heading", { name: "생기부 진단" })).toBeVisible();
  await expect(row(page, "가상과을"), "보기마다 같은 말(PR #55 검수 낮음 2)").toContainText("끝냄");
  await sciView(page);
  await expect(row(page, "가상과을").getByRole("button", { name: /링크 복사/ })).toHaveCount(0);
  await row(page, "가상과을").getByRole("button", { name: "가상과을 지원학교 · 담당 고치기" }).click();
  await dlg(page, "지원학교 · 담당").getByRole("button", { name: "다시 관리" }).click();
  await dlg(page, "다시 관리").getByRole("button", { name: "다시 관리" }).click();
  await expect(row(page, "가상과을")).not.toContainText("끝냄");
  expect((await db`select status from people.student_tracks where id = ${S.tB}`)[0].status).toBe("active");
});

test("입학요강·지난 입학시험(관리): 업로드(학교는 파일 이름에서) → 목록·연도·학교 거르기 → 고치기 → 숨기기 → 숨긴 파일 보기 (저장소는 가짜 응답)", async ({ page }) => {
  await open(page, "sci-ad@test.kr", "/#/weiz/apply/materials");
  await expect(page.getByRole("heading", { name: "입학요강·지난 입학시험" })).toBeVisible();
  await expect(page.getByRole("tablist", { name: "자료 종류" }).getByRole("tab", { name: "입학요강" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".content")).toContainText("파일이 없습니다.");
  await expect(page.locator("aside.side select:not(.mtop select), aside.side input:not(.mtop input)"), "학생 거르기와 상관없는 화면은 왼쪽에 거르기 칸 없음(PR #55 검수 알림) — 왼쪽은 화면 목록(위 칸의 입시 학년도는 네 메뉴 공통 자리, 항목 117)").toHaveCount(0);
  await page.route(`${WEB}/__fake_store/**`, (r: Route) => r.fulfill({ status: 200, body: "{}" }));
  let n = 0;
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    if (b.action === "admMatUploadUrl") { n++; return r.fulfill({ json: { ok: true, path: `${b.kind}/170000000000${n}_cccccccccc0${n}.pdf`, url: `${WEB}/__fake_store/${n}` } }); }
    if (b.action === "admMatAdd") {
      const [x] = await db`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size, created_by)
        values ('weiz', ${b.kind}, ${b.school}, ${b.file_name}, 'materials', ${b.path}, 1234567, 'sci-ad@test.kr') returning id::int as id`;
      return r.fulfill({ json: { ok: true, id: x.id, again: false } });
    }
    return r.continue();
  });
  const card = page.getByLabel("입학요강 올리기");
  const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상 " + name) });
  await card.getByLabel("입학요강 PDF 고르기").setInputFiles([pdf("2027 인천진산과학고 입학요강.pdf"), pdf("2026 가상 요강.pdf")]);
  await expect(card.getByLabel("1번째 파일 학교")).toHaveValue("인천진산과고");
  await expect(card.locator("thead th"), "파일 이름과 크기는 한 칸씩").toHaveText(["파일", "크기", "학교", "상태", "다시 보내기", "빼기"]);
  await expect(card.locator("tbody tr").first().locator("td").first()).toHaveText("2027 인천진산과학고 입학요강.pdf");
  await expect(card.locator("tbody tr").first().locator("td").nth(1)).toHaveText("0.0MB");
  await expect(card.getByLabel("2번째 파일 학교")).toHaveValue("");
  await card.getByLabel("2번째 파일 학교").selectOption("서울과고");
  await clean(page, "입학요강 올리기");
  await shot(page, "04_입학요강_업로드");
  for (const w of [1707, 1280] as const) await prPhoto(page, 922, `upload-list-${w}`, w);
  await card.getByRole("button", { name: "2개 올리기" }).click();
  await expect(card.locator("tbody tr .chip.ok")).toHaveCount(2);
  const list = page.getByLabel("입학요강 목록");
  await expect(list.locator("tbody tr")).toHaveCount(2);
  await expect(list.locator("tbody tr").first(), "최근 업로드한 것부터").toContainText("2026 가상 요강.pdf");
  // 한 칸에 한 가지 일(요구 목록 63): 보기 = 글자 링크 꼴, 내려받기·고치기·숨기기는 칸마다 단추 하나 · 올린 사람은 따로 칸
  await expect(list.locator("thead th")).toHaveText(["파일 이름", "학교", "크기", "올린 날", "올린 사람", "보기", "내려받기", "고치기", "숨기기", "완전히 삭제"]);
  await expect(list.locator("tbody tr").first().locator("td").nth(5).locator("button.lnk")).toHaveText("보기");
  await expect(list.locator("tbody tr").filter({ hasText: "인천진산과학고" })).toContainText("인천진산과고");
  await list.getByLabel("연도").selectOption("2026");
  await expect(list.locator("tbody tr")).toHaveText([/2026 가상 요강\.pdf.*서울과고/]);
  await list.getByLabel("연도").selectOption("");
  await list.getByLabel("학교").selectOption("인천진산과고");
  await expect(list.locator("tbody tr")).toHaveCount(1);
  await list.getByLabel("학교").selectOption("");
  await clean(page, "입학요강 목록");
  await shot(page, "05_입학요강_목록");
  await list.getByRole("button", { name: "2026 가상 요강.pdf 고치기" }).click();
  await dlg(page, "파일 고치기").getByLabel("파일 이름").fill("2026 서울과고 요강");
  await dlg(page, "파일 고치기").getByRole("button", { name: "저장" }).click();
  await expect(list).toContainText("2026 서울과고 요강.pdf");
  await list.getByRole("button", { name: "2026 서울과고 요강.pdf 숨기기" }).click();
  await dlg(page, "파일 숨기기").getByRole("button", { name: "숨기기" }).click();
  await expect(list.locator("tbody tr")).toHaveCount(1);
  await list.getByText("숨긴 파일 보기").click();
  await expect(list.locator("tbody tr")).toHaveText([/2026 서울과고 요강\.pdf/]);
  await list.getByRole("button", { name: "2026 서울과고 요강.pdf 다시 보이기" }).click();
  await expect(list.locator("tbody tr")).toHaveText(["파일이 없습니다."]);
  // 기출문제는 따로
  await page.getByRole("tablist", { name: "자료 종류" }).getByRole("tab", { name: "기출문제" }).click();
  await expect(page.getByRole("tablist", { name: "자료 종류" }).getByRole("tab", { name: "기출문제" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("기출문제 목록").locator("tbody tr")).toHaveText(["파일이 없습니다."]);
});

// #168 확인 검수 N7: 등록(admMatAdd)이 서버 오류(5xx)면 [다시 보내기]가 같은 위치로 다시 등록하고, 4xx 로 확실히 거절되면 올린 위치를 잊어 파일부터 새로 올림
test("입학요강 등록 실패: 5xx 는 같은 위치로 다시 등록 · 4xx 면 [다시 보내기]가 파일부터 새로 올림 (저장소·등록은 가짜 응답)", async ({ page }) => {
  await open(page, "sci-ad@test.kr", "/#/weiz/apply/materials");
  await expect(page.getByRole("heading", { name: "입학요강·지난 입학시험" })).toBeVisible();
  const seen: string[] = [];
  let n = 0, adds = 0;
  await page.route(`${WEB}/__fake_store/**`, (r: Route) => { seen.push("put"); return r.fulfill({ status: 200, body: "{}" }); });
  await page.route(API, async (r: Route) => {
    const b = r.request().postDataJSON() as J;
    if (b.action === "admMatUploadUrl") { n++; seen.push(`url${n}`); return r.fulfill({ json: { ok: true, path: `${b.kind}/n7_${n}.pdf`, url: `${WEB}/__fake_store/n7_${n}` } }); }
    if (b.action === "admMatAdd") {
      adds++; seen.push(`add ${String(b.path).split("/").pop()}`);
      if (adds === 1) return r.fulfill({ status: 500, json: { ok: false, error: "가상 서버 오류", code: "server" } });
      if (adds === 2) return r.fulfill({ status: 400, json: { ok: false, error: "가상 거절", code: "bad_request" } });
      return r.fulfill({ json: { ok: true, id: 999999, again: false } });
    }
    return r.continue();
  });
  const card = page.getByLabel("입학요강 올리기");
  await card.getByLabel("입학요강 PDF 고르기").setInputFiles([{ name: "가상 n7 요강.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상 n7") }]);
  await card.getByRole("button", { name: "1개 올리기" }).click();
  await expect(card.locator("tbody tr")).toContainText("가상 서버 오류");
  await card.getByRole("button", { name: "1번째 파일 다시 보내기" }).click();
  await expect(card.locator("tbody tr")).toContainText("가상 거절");
  await card.getByRole("button", { name: "1번째 파일 다시 보내기" }).click();
  await expect(card.locator("tbody tr .chip.ok")).toHaveCount(1);
  expect(seen).toEqual(["url1", "put", "add n7_1.pdf", "add n7_1.pdf", "url2", "put", "add n7_2.pdf"]);
  await page.unroute(API);
});

test("입학요강(열람): 목록·보기만(업로드·내려받기·고치기 없음)", async ({ page }) => {
  await open(page, "sci-vw@test.kr", "/#/weiz/apply/materials");
  const list = page.getByLabel("입학요강 목록");
  await expect(list.locator("tbody tr")).toHaveCount(2);
  await expect(page.getByLabel("입학요강 올리기")).toHaveCount(0);
  await expect(list.getByRole("button", { name: /내려받기|고치기|숨기기/ })).toHaveCount(0);
  await expect(list.locator("thead th"), "권한 없는 일 칸은 빠짐").toHaveText(["파일 이름", "학교", "크기", "올린 날", "올린 사람", "보기"]);
  await expect(list.getByRole("button", { name: /보기$/ })).toHaveCount(2);
  await clean(page, "입학요강(열람)");
});

// 옛 과학고 사이트처럼 화면을 떠나지 않고 본다(script.js 4270~4279줄 — 원본은 구글 문서 뷰어, W-HUB 는 창 안에 직접 그림)
test("입학요강 [보기]: 새 창이 아니라 화면 안 창에 그림 · [새 창으로 열기]는 주소를 새로 받음 · 못 그리면 쉬운 글과 새 창 길", async ({ page, context }) => {
  await open(page, "sci-vw@test.kr", "/#/weiz/apply/materials");
  let n = 0;
  await context.route(`${WEB}/__fake_pdf/**`, (r: Route) => r.fulfill({ status: 200, contentType: "application/pdf", body: r.request().url().includes("bad") ? "PDF 가 아닌 가상 글" : fakePdf(3), headers: { "access-control-allow-origin": "*" } }));
  let bad = false;
  await page.route(API, async (r: Route) => ((r.request().postDataJSON() as J).action === "admMatUrl" ? r.fulfill({ json: { ok: true, url: `${WEB}/__fake_pdf/${bad ? "bad" : "mat"}_${++n}.pdf`, seconds: 600 } }) : r.continue()));
  const pops: string[] = [];
  page.on("popup", (p) => pops.push(p.url()));
  const line = page.getByLabel("입학요강 목록").locator("tbody tr").first();
  const name = (await line.locator("td").first().innerText()).trim();
  await line.getByRole("button", { name: /보기$/ }).click();
  const d = dlg(page, name), doc = d.getByRole("document", { name });
  await expect(doc).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
  await expect(doc.getByRole("img")).toHaveCount(3);
  await expect(doc.getByRole("img", { name: "1쪽 / 3쪽" })).toHaveAttribute("data-drawn", "1");
  expect(pops, "보기는 새 창을 열지 않음").toEqual([]);
  await clean(page, "입학요강 보기 창");
  await shot(page, "05b_입학요강_보기창", false);
  const was = page.viewportSize()!;
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot(page, "05c_입학요강_보기창_1280", false);
  await page.setViewportSize(was);
  const [pop] = await Promise.all([page.waitForEvent("popup"), d.getByRole("button", { name: "새 창으로 열기" }).click()]);
  await expect.poll(() => n, "새 창은 10분 주소를 새로 받음").toBe(2);
  await pop.close();
  await page.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
  bad = true;
  await line.getByRole("button", { name: /보기$/ }).click();
  await expect(d.getByRole("alert")).toHaveText("원본을 창 안에 그리지 못했습니다. 새 창으로 열기", { timeout: 15_000 });
  await page.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
});

test("설정(관리): 과학고별 자소서 문항(문항·상세 추가 → 저장 · 학년도 거르기) · 학생에게 보낼 문자 글 저장", async ({ page }) => {
  await open(page, "sci-ad@test.kr", "/#/weiz/essay/settings");
  await expect(page.getByRole("heading", { name: "자소서 설정" })).toBeVisible();
  const card = page.getByLabel("과학고별 자소서 문항 및 글자 수");
  await expect(card.locator("tbody tr")).toHaveText([/가상과학고\s*기본\s*포함\s*1개/]);
  const addBtn = () => card.getByRole("button", { name: "+ 과학고 추가" });
  const ed = page.getByLabel("자소서 문항 고치기");
  const sciCase: DlgCase = { name: "자소서 문항 고치기", open: () => addBtn().click(), opener: addBtn, edit: () => ed.getByLabel("과학고명").fill("가상 버릴 이름"),
    save: () => ed.getByRole("button", { name: "자소서 문항 저장" }), action: "admEssaySchoolSave" };
  await closeChecks(page, sciCase); // Esc·바깥 누름·고친 뒤 물음(끝나면 고친 채 열려 있음)
  const discard = async () => { await page.keyboard.press("Escape"); await page.getByRole("dialog", { name: "닫을까요?" }).getByRole("button", { name: "버리고 닫기" }).click(); await expect(ed).toHaveCount(0); };
  await discard();
  // 칸 글이 아니라 문항 더하기·빼기만 해도 고친 것(연 때의 값과 댐) — 닫으면 묻는다
  await addBtn().click();
  await ed.getByRole("button", { name: "+ 문항 추가" }).click();
  await expect(ed.getByLabel("2번 문항 이름")).toBeVisible();
  await discard();
  await addBtn().click();
  await expect(ed.getByLabel("2번 문항 이름"), "버리고 닫은 문항 추가는 남지 않음").toHaveCount(0);
  await ed.getByLabel("과학고명").fill("가상둘째과학고");
  await ed.getByLabel("적용 학년도").fill("2028");
  await ed.getByLabel("1번 문항 이름").fill("가상 탐구 경험");
  await ed.getByLabel("1번 문항 내용").fill("가상 문항 내용입니다.");
  await ed.getByRole("button", { name: "+ 작은 문항 추가" }).click();
  await ed.getByLabel("1번 작은 문항 1 제목").fill("가상 소문항");
  await ed.getByLabel("1번 작은 문항 1 글자 수").fill("500");
  await clean(page, "자소서 문항 고치기");
  await shot(page, "06_설정_자소서문항");
  { const vp = page.viewportSize()!; for (const w of [1440, 390]) { await page.setViewportSize({ width: w, height: 844 }); await page.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.timeline instanceof DocumentTimeline && x.effect?.getComputedTiming().iterations !== Infinity).map((x) => x.finished.catch(() => undefined)))); await shot(page, `dlg_sci_${w}`); } await page.setViewportSize(vp); } // 창 사진 1440·390(열리는 움직임이 끝난 뒤)
  { const vp = page.viewportSize()!; await page.setViewportSize({ width: 390, height: 844 }); await noOverflow(ed, "자소서 문항 고치기 창 390"); await page.setViewportSize(vp); }
  await saveChecks(page, sciCase); // 두 번 눌러도 요청 하나 · 저장 중 닫기 물음 · 닫힌 뒤 커서는 [+ 과학고 추가]
  await expect(ed).toHaveCount(0);
  await expect(card.locator("tbody tr")).toHaveCount(2);
  await card.getByRole("tablist", { name: "적용 학년도 거르기" }).getByRole("tab", { name: "2028학년도" }).click();
  await expect(card.locator("tbody tr")).toHaveText([/가상둘째과학고\s*2028\s*포함\s*1개/]);
  const [q] = await db`select q.label, d.title, d.limit_chars from admission.essay_questions q join admission.essay_schools s on s.id = q.school_id
    join admission.essay_question_details d on d.question_id = q.id where s.school_name = '가상둘째과학고'`;
  expect(q).toEqual({ label: "가상 탐구 경험", title: "가상 소문항", limit_chars: 500 });
  // 문자 추가 안내 = 지원·합격 설정(항목 117 PR 3)
  await page.locator(".top").getByRole("link", { name: "지원·합격", exact: true }).click();
  await page.locator(".side").getByRole("link", { name: "지원·합격 설정" }).click();
  await expect(page.getByRole("textbox", { name: "학생에게 보낼 문자 글" })).toHaveValue("가상 추가 안내 문장");
  await page.getByRole("textbox", { name: "학생에게 보낼 문자 글" }).fill("가상 바뀐 안내");
  await page.locator('[aria-label="학생에게 보낼 문자 글"]').getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator('[aria-label="학생에게 보낼 문자 글"]').getByRole("status")).toHaveText("저장했습니다.");
  expect((await db`select value from core.settings where key = 'admission_sms_notice'`)[0].value).toBe("가상 바뀐 안내");
});

test("합불 저장 실패·연결 끊김(품질 1차): 알림이 뜨고 고른 값은 서버 값으로 되돌아감 · DB 그대로", async ({ page }) => {
  await open(page, "sci-ed@test.kr");
  await sciView(page);
  await kind(page, "과학고"); // 처음 탭은 영재학교(앞 시험이 영재학교 지원학교를 넣음 — 원장님 12-22 11번)
  const b = row(page, "가상과을"), sel = b.getByLabel("가상과을 과학고 1차 합불");
  await expect(sel).toHaveValue("대기");
  let mode: "500" | "cut" = "500";
  await page.route(API, async (r: Route) => {
    if (r.request().postDataJSON()?.action !== "admPassSave") return r.continue();
    if (mode === "cut") return r.abort("internetdisconnected");
    return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 서버 오류", code: "server_error" }) });
  });
  // 서버 오류(500)
  await sel.selectOption("합");
  await expect(page.locator(".toast").last()).toContainText("지원 결과 저장 실패: 가상 서버 오류");
  await expect(sel, "서버 값으로 되돌아감").toHaveValue("대기");
  await expect(b.getByLabel("가상과을 과학고 2차 합불")).toBeEnabled();
  await shot(page, "q6_05_합불_저장실패", false);
  // 연결 끊김
  mode = "cut";
  await sel.selectOption("불");
  await expect(page.locator(".toast").last()).toContainText("지원 결과 저장 실패: 서버에 연결하지 못했습니다.");
  await expect(sel).toHaveValue("대기");
  await expect(b.getByLabel("가상과을 과학고 2차 합불"), "1차 '불'로 잠기지 않음").toBeEnabled();
  expect((await db`select coalesce(p.result_1st, '') as r from people.student_tracks t left join admission.profiles p on p.track_id = t.id where t.id = ${S.tB}`)[0].r, "DB 는 그대로").toBe("");
  await page.unroute(API);
});

test("합불 저장 표시·동시 수정(6-A): 다른 사람이 먼저 바꾸면(409) 쉬운 안내 + 최신 값 · 저장 안 됨을 눌러 다시 보내기 · 저장됨", async ({ page, request }) => {
  const [b0] = await db`select result_1st, result_2nd, result_final from admission.profiles where track_id = ${S.tB}`;
  const before = b0 ?? { result_1st: null, result_2nd: null, result_final: null };
  await open(page, "sci-ed@test.kr");
  await sciView(page);
  await kind(page, "과학고"); // 처음 탭은 영재학교(앞 시험이 영재학교 지원학교를 넣음 — 원장님 12-22 11번)
  const b = row(page, "가상과을"), sel = b.getByLabel("가상과을 과학고 1차 합불");
  await expect(sel).toHaveValue("대기");
  // 다른 선생님(원장)이 그사이 같은 학생의 합불을 바꿈 → 이 화면의 값은 옛 것
  const cur = ((await call(request, "admList")).rows as J[]).find((r) => r.track_id === S.tB)!;
  await call(request, "admPassSave", { track_id: S.tB, key: "result_1st", value: "합", ver: cur.ver });
  await sel.selectOption("불");
  await expect(page.locator(".toast").last()).toContainText("다른 분이 먼저 가상과을 학생의 결과를 바꿨습니다. 최신 값을 다시 불러왔으니 확인한 뒤 다시 골라 주세요.");
  await expect(page.locator(".hsave")).toHaveText("저장 안 됨");
  await expect(page.locator(".hsave").getByRole("button"), "충돌은 다시 보내지 않음(남의 값을 덮지 않게)").toHaveCount(0);
  await expect(sel, "최신 값(남이 고른 합)").toHaveValue("합");
  expect((await db`select result_1st from admission.profiles where track_id = ${S.tB}`)[0].result_1st, "남의 값 그대로").toBe("합");
  await clean(page, "합불 동시 수정");
  await shot(page, "q6_06_합불_동시수정", false);
  // 최신 값을 본 뒤 다시 고르면 저장됨
  await b.getByLabel("가상과을 과학고 2차 합불").selectOption("합");
  await expect(page.locator(".hsave")).toHaveText("저장됨");
  await expect.poll(async () => (await db`select result_2nd from admission.profiles where track_id = ${S.tB}`)[0].result_2nd).toBe("합");
  // 저장 실패 → [저장 안 됨]을 누르면 같은 값을 최신 줄에 다시 보냄
  let fail = true;
  await page.route(API, async (r: Route) => {
    if (!fail || r.request().postDataJSON()?.action !== "admPassSave") return r.continue();
    return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 서버 오류", code: "server_error" }) });
  });
  await b.getByLabel("가상과을 과학고 최종 합불").selectOption("합");
  await expect(page.locator(".toast").last()).toContainText("지원 결과 저장 실패: 가상 서버 오류");
  await expect(b.getByLabel("가상과을 과학고 최종 합불")).toHaveValue("대기");
  fail = false;
  await page.locator(".hsave").getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" }).click();
  await expect(page.locator(".hsave")).toHaveText("저장됨");
  await expect(b.getByLabel("가상과을 과학고 최종 합불")).toHaveValue("합");
  await expect.poll(async () => (await db`select result_final from admission.profiles where track_id = ${S.tB}`)[0].result_final).toBe("합");
  await page.unroute(API);
  // 다음 시험을 위해 처음 값으로(시험 DB)
  await db`update admission.profiles set result_1st = ${before.result_1st}, result_2nd = ${before.result_2nd}, result_final = ${before.result_final}, ver = ver + 1 where track_id = ${S.tB}`;
});

test("합불 다시 보내기(PR #110 검수 중간): 저장 실패 뒤 그사이 다른 선생님이 같은 학생 합불을 바꾸면 [저장 안 됨]을 눌러도 덮어쓰지 않고 충돌 안내", async ({ page, request }) => {
  const [b0] = await db`select result_1st, result_2nd, result_final from admission.profiles where track_id = ${S.tB}`;
  const before = b0 ?? { result_1st: null, result_2nd: null, result_final: null };
  await open(page, "sci-ed@test.kr");
  await sciView(page);
  await kind(page, "과학고"); // 처음 탭은 영재학교(앞 시험이 영재학교 지원학교를 넣음 — 원장님 12-22 11번)
  const b = row(page, "가상과을"), sel = b.getByLabel("가상과을 과학고 1차 합불");
  await expect(sel).toHaveValue("대기");
  // 내 저장은 500 으로 실패하는데, 그 직전에 다른 선생님(원장)이 같은 학생 1차를 '불'로 저장함 → 실패 뒤 다시 읽은 목록에는 새 ver 가 들어 있다
  let fail = true;
  await page.route(API, async (r: Route) => {
    if (!fail || r.request().postDataJSON()?.action !== "admPassSave") return r.continue();
    const [cur] = await db`select ver from admission.profiles where track_id = ${S.tB}`;
    await call(request, "admPassSave", { track_id: S.tB, key: "result_1st", value: "불", ver: cur?.ver ?? 0 });
    return r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 서버 오류", code: "server_error" }) });
  });
  await sel.selectOption("합");
  await expect(page.locator(".toast").last()).toContainText("지원 결과 저장 실패: 가상 서버 오류");
  await expect(sel, "다시 읽은 목록 = 남의 값").toHaveValue("불");
  fail = false;
  await page.locator(".hsave").getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" }).click();
  // 다시 보내기는 처음 고를 때의 ver 로 보낸다 → 서버 409 → 충돌 안내, 다시 보내기 단추 없음, 남의 값 그대로
  await expect(page.locator(".toast").last()).toContainText("다른 분이 먼저 가상과을 학생의 결과를 바꿨습니다.");
  await expect(page.locator(".hsave")).toHaveText("저장 안 됨");
  await expect(page.locator(".hsave").getByRole("button")).toHaveCount(0);
  await expect(sel).toHaveValue("불");
  expect((await db`select result_1st from admission.profiles where track_id = ${S.tB}`)[0].result_1st, "남의 값(불) 그대로 — 내 '합'으로 덮지 않음").toBe("불");
  await page.unroute(API);
  await db`update admission.profiles set result_1st = ${before.result_1st}, result_2nd = ${before.result_2nd}, result_final = ${before.result_final}, ver = ver + 1 where track_id = ${S.tB}`;
});

test("좁은 화면(390px): 지원 결과 보기·입학요강이 가로로 넘치지 않음", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "sci-ed@test.kr");
  // 휴대폰에서 위 띠 메뉴를 누르면 그 메뉴의 화면 목록이 펼쳐진다(#190) — 켜진 줄을 눌러 닫고 본문으로(사람이 누르는 차례 그대로)
  const toPage = async () => {
    await expect(page.locator("aside.side.over")).toBeVisible();
    await page.locator("aside.side.over a[aria-current=page]").click();
    await expect(page.locator("aside.side.over")).toHaveCount(0);
  };
  await sciView(page);
  await toPage();
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await over(), "학생 목록").toBeLessThanOrEqual(0);
  // 위 메뉴가 세로로 깨지지 않음(품질 1차 점수표 E6): 머리띠는 정한 높이(560px 아래는 위 줄 + 메뉴 줄 = 92px, 남은 화면 일), 메뉴 글자도 한 줄(줄바꿈 없음)
  // 입시 메뉴 안이면 띠 아래 네 칸 줄(36px)이 더해진다(항목 117)
  expect((await page.locator(".top").boundingBox())!.height, "머리띠 높이").toBeLessThanOrEqual(129);
  for (const a of await page.getByRole("navigation", { name: "메뉴" }).locator("a:visible").all()) expect((await a.boundingBox())!.height, (await a.textContent()) ?? "").toBeLessThanOrEqual(57);
  expect(await page.getByRole("navigation", { name: "메뉴" }).evaluate((n) => [...n.querySelectorAll("a")].filter((a) => a.offsetParent !== null).every((a) => { const r = document.createRange(); r.selectNodeContents(a); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size === 1; })), "메뉴 글자 한 줄").toBe(true);
  // 숫자 칩 글자가 세로로 쌓이지 않음(PR #55 검수 낮음 3 — 통계 상자 대신 칩, 항목 117): 칩 한 줄(높이 34px 이하)
  // 390 에서는 조건 줄(빠른 거름 알약 포함)이 접혀 있다 — 요약 줄을 눌러 편 뒤 본다(항목 117)
  const openCond = async () => { const b = page.locator(".cond-sum"); if (await b.isVisible() && (await b.getAttribute("aria-expanded")) === "false") await b.click(); };
  const oneLine = async () => { await openCond(); expect(await chipsOf(page).getByRole("button").count(), "빠른 거름 알약이 보임").toBeGreaterThan(0); for (const k of await chipsOf(page).getByRole("button").all()) expect((await k.boundingBox())!.height, (await k.textContent()) ?? "").toBeLessThanOrEqual(34); };
  await oneLine();
  await page.locator(".top").getByRole("link", { name: "생기부", exact: true }).click();
  await toPage();
  // 좁은 화면의 거름 알약은 접은 조건 줄 안(항목 117 틀) — [바꾸기]로 펼쳐 봄
  await page.locator(".cond .cond-sum").click();
  await expect(chipsOf(page).getByRole("button", { name: /^진단 끝/ })).toBeVisible();
  await oneLine();
  await sciView(page);
  await toPage();
  await shot(page, "07_좁은화면_목록");
  await kind(page, "영재학교");
  expect(await over(), "학생 목록(영재학교)").toBeLessThanOrEqual(0);
  await oneLine();
  await shot(page, "07b_좁은화면_영재학교");
  await page.goto("/#/weiz/apply/materials");
  await expect(page.getByLabel("입학요강 목록")).toBeVisible();
  expect(await over(), "입학요강").toBeLessThanOrEqual(0);
  await shot(page, "08_좁은화면_입학요강");
});

test("지원 결과 처음 탭 = 영재학교(영재학교 학생이 있을 때) · 영재학교만 지원한 학생은 과학고 탭에서 '영재학교만'으로 흐리게, 미정 수에서 뺌(원장님 12-22 11·12번)", async ({ page, request }) => {
  S.G = (await call(request, "studentSave", { name: "가상과영", center_id: ((await call(request, "admList")).rows as J[]).find((r) => r.student_id === S.A).center_id, school_name: "가상중학교" })).id;
  await call(request, "studentTrackSave", { student_id: S.G, school_year: 2028 });
  S.tG = ((await call(request, "admList")).rows as J[]).find((r) => r.student_id === S.G).track_id;
  await db`insert into admission.profiles (track_id, gifted_school) values (${S.tG}, '가상영재학교') on conflict (track_id) do update set gifted_school = '가상영재학교', ver = admission.profiles.ver + 1`;
  await open(page, "sci-ed@test.kr");
  await sciView(page);
  await expect(page.getByRole("tablist", { name: "학교 구분" }).getByRole("tab", { name: "영재학교" }), "영재학교 지원 학생이 있으면 영재학교 탭으로 열림").toHaveAttribute("aria-selected", "true");
  await expect(row(page, "가상과영")).toContainText("가상영재학교");
  await kind(page, "과학고");
  const g = row(page, "가상과영");
  await expect(g.getByTestId("adm-gifted-only")).toHaveText("영재학교만");
  await expect(g).toHaveClass(/faded/);
  // 미정 칩 수 = 과학고 지원학교 칸이 '미정'인 줄 수(영재학교만 줄은 빠짐)
  const undecided = await page.locator(".content table.t tbody tr").filter({ hasText: /미정/ }).count();
  await expect(kv(page, "지원학교 미정\\(과학고\\)")).toHaveText(String(undecided));
  await expect(page.locator(".content table.t tbody tr.faded")).toHaveCount(1);
  // 영재학교에서 떨어지면 과학고를 정할 차례 — 다시 미정(흐리지 않음)
  await db`update admission.profiles set gifted_1st = '불', ver = ver + 1 where track_id = ${S.tG}`;
  await page.reload();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await kind(page, "과학고");
  await expect(row(page, "가상과영")).not.toHaveClass(/faded/);
  await expect(row(page, "가상과영").getByTestId("adm-gifted-only")).toHaveCount(0);
  await shot(page, "09_영재학교만");
});

test("끝: 시험 DB 영역 다시 끄기", async () => {
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
});
