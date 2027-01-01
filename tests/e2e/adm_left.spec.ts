// 항목 116 입시 전수 대조에서 남은 것(통합 가지로 다시 대조, 보고서 reports/redesign) — 고치기 전에 틀린 것을 먼저 잡는 화면 시험.
//   E8 참고용 학생은 자소서 칸이 '-'(원본 과학고 대시보드, 문서 52 399줄) · 숫자 칩에도 세지 않음.
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 adm_left/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { prPhoto } from "./pr_photo";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/adm_left`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string | number> = {};
const SCH = "가상남은과고";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = String(S.owner), ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, email: string, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const row = (page: Page, name: string) => page.locator(".content table.t tbody tr").filter({ hasText: name });
const chip = (page: Page, name: string) => page.getByRole("group", { name: "빠른 거름" }).getByRole("button").filter({ hasText: new RegExp(`^${name}\\d+$`) });

test("준비: 입시 영역 켜기(시험 DB 만)·가상 학생(보통·참고용)·지원학교 문항", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as { workspace_id: string; name: string; id: number }[];
  const cid = centers.find((c) => c.workspace_id === "weiz")!.id; // 작업공간 A 의 첫 센터(이름은 시험 DB 것)
  for (const [k, n] of [["A", "가상남갑"], ["R", "가상남참고"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id as number;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  }
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: "가상 동기", content: "가상 지원 동기를 쓰세요.", limit_chars: 100, details: [] }] });
  const rows = (await call(request, "admList")).rows as { student_id: number; track_id: number }[];
  for (const k of ["A", "R"]) {
    S["t" + k] = rows.find((r) => r.student_id === S[k])!.track_id;
    await call(request, "admProfileSave", { track_id: S["t" + k], ver: 0, target_school: SCH, ...(k === "R" ? { is_reference: true } : {}) });
  }
});

test("E8 참고용 학생: 자소서 칸은 '-'(상태·글자수·선생님 수정·마지막 저장) · 작성전 칩에 세지 않음 · 보통 학생은 그대로", async ({ page }) => {
  await open(page, "owner@test.kr", "/#/weiz/record");
  await page.locator(".top").getByRole("link", { name: "자소서", exact: true }).click();
  await expect(page.locator(".content table.t thead th")).toHaveText(["학생", "센터", "학교", "지원학교", "자소서 상태", "쓴 비율", "쓴 글자 수(모든 문항)", "선생님이 고친 횟수", "마지막 저장", "첨삭", "보기"]);
  const cells = (name: string) => row(page, name).locator("td");
  await expect(cells("가상남갑").nth(4)).toHaveText("작성전");
  for (const i of [4, 5, 6, 7, 8]) await expect(cells("가상남참고").nth(i), `참고용 칸 ${i}`).toHaveText("-");
  await expect(chip(page, "작성전")).toHaveText("작성전1");
  await chip(page, "작성전").click();
  await expect(row(page, "가상남참고")).toHaveCount(0);
  await expect(row(page, "가상남갑")).toHaveCount(1);
  await shot(page, "E8_참고용_자소서칸");
  // '-' 의 까닭 한 줄: 참고용 학생이 표에 있을 때만(위에서 작성전 칩으로 거르면 없음)
  const note = page.locator("[data-ref-note]");
  await expect(note).toHaveCount(0);
  await chip(page, "작성전").click();
  await page.getByRole("group", { name: "빠른 거름" }).getByRole("button").first().click();
  await expect(note).toHaveText("참고용 학생은 자소서 · 예상질문 · 링크 · 문자를 쓰지 않습니다.");
  await shot(page, "E8_참고용_까닭줄");
  // 면접 목록도 '-', 지원·합격의 합불 고르기는 참고용 학생도 그대로(옛 과학고 사이트와 같음)
  await page.locator(".top").getByRole("link", { name: "면접", exact: true }).click();
  await expect(row(page, "가상남참고").locator("[data-ref]")).toHaveCount(4);
  await expect(row(page, "가상남갑").locator("[data-ref]")).toHaveCount(0);
  await shot(page, "E8_참고용_면접칸");
  await page.goto(`/#/weiz/essay/${S.R}/${S.tR}`);
  await expect(page.locator(".content").getByRole("status").filter({ hasText: "참고용 학생은 쓰지 않습니다" })).toBeVisible();
  await page.goto("/#/weiz/apply");
  await expect(row(page, "가상남참고").getByRole("combobox")).not.toHaveCount(0);
  await expect(note).toBeVisible();
  await shot(page, "E8_참고용_합격칸");
});

test("71·25·92 생기부 목록에서만 숨기기: 숨긴 학생은 생기부 목록에서 빠지고 자소서 목록엔 그대로 · 생기부 설정 '숨긴 학생' 표 [다시 보이기] → 생기부 목록에 돌아옴", async ({ page, request }) => {
  const rows = (await call(request, "admList")).rows as { track_id: number; ver: number }[];
  const v = rows.find((r) => r.track_id === S.tA)!.ver;
  await call(request, "admRecordListHide", { track_id: S.tA, hidden: true, ver: v });
  await open(page, "owner@test.kr", "/#/weiz/record");
  await expect(row(page, "가상남참고")).toHaveCount(1);
  await expect(row(page, "가상남갑"), "생기부 목록에서 빠짐").toHaveCount(0);
  await page.locator(".top").getByRole("link", { name: "자소서", exact: true }).click();
  await expect(row(page, "가상남갑"), "자소서 목록엔 그대로").toHaveCount(1);
  await page.goto("/#/weiz/record/settings");
  const card = page.getByRole("region", { name: "숨긴 학생" }).or(page.locator('[aria-label="숨긴 학생"]'));
  const t = card.getByRole("table", { name: "숨긴 학생 목록" });
  await expect(t.locator("tbody tr")).toHaveCount(1);
  await expect(t.locator("tbody tr").first()).toContainText("가상남갑");
  await expect(t.locator("tbody tr").first()).toContainText("2028");
  await shot(page, "71_숨긴학생_표");
  await t.getByRole("button", { name: "가상남갑 다시 보이기" }).click();
  await expect(t).toHaveCount(0);
  await expect(card.getByRole("status")).toHaveText("숨긴 학생이 없습니다.");
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(row(page, "가상남갑"), "생기부 목록에 돌아옴").toHaveCount(1);
});

test("167 지원·합격 [연락처] 표: 지원학교 둘·수학/과학 선생님·학부모/학생 연락처 한 표(입력 이상) · 열람에게는 표 고르기 없음", async ({ page, request }) => {
  const s = (await call(request, "studentGet", { id: S.A })).student as J;
  await call(request, "studentSave", { id: S.A, ver: s.ver, name: s.name, center_id: s.center_id, school_name: s.school_name, student_phone: "010-0000-1111", parent_phone: "010-0000-2222" });
  const rows = (await call(request, "admList")).rows as { track_id: number; ver: number }[];
  await call(request, "admProfileSave", { track_id: S.tA, ver: rows.find((r) => r.track_id === S.tA)!.ver, target_school: SCH, gifted_school: "가상영재학교", math_teacher: "가상수학쌤", science_teacher: "가상과학쌤" });
  await open(page, "owner@test.kr", "/#/weiz/apply");
  const seg = page.getByRole("tablist", { name: "지원·합격 표" });
  // 요구 12: 본문의 고르기 줄은 글자 폭만큼(전에는 이 줄만 본문 폭 전체로 늘어나 다른 화면과 달랐음)
  expect((await seg.boundingBox())!.width).toBeLessThan(320);
  await seg.getByRole("tab", { name: "연락처" }).click();
  await expect(page.locator(".content table.t thead th")).toHaveText(["학생", "센터", "학교", "영재학교 지원학교", "과학고 지원학교", "수학 선생님", "과학 선생님", "학부모 연락처", "학생 연락처", "지원학교 · 담당"]);
  const a = row(page, "가상남갑").locator("td");
  // 앞 세 칸 = 학생 · 센터 · 학교(입시 네 목록 같은 lean, 총괄 msg_880f9b7b7a47)
  await expect(a.nth(2)).toContainText("가상중");
  await expect(a.nth(3)).toHaveText("가상영재학교");
  await expect(a.nth(4)).toHaveText(SCH);
  await expect(a.nth(5)).toHaveText("가상수학쌤");
  await expect(a.nth(6)).toHaveText("가상과학쌤");
  await expect(a.nth(7)).toHaveText("010-0000-2222");
  await expect(a.nth(8)).toHaveText("010-0000-1111");
  await expect(row(page, "가상남참고").locator("td").nth(7)).toHaveText("-");
  await shot(page, "167_학생정보_표");
  await seg.getByRole("tab", { name: "지원 결과" }).click();
  await expect(page.getByRole("tablist", { name: "학교 구분" })).toBeVisible();
});

test("167 열람 계정: 지원·합격에 표 고르기 없음 · 연락처가 화면에 없음(서버도 보내지 않음 — 서버 시험 admission_left_test ⑤)", async ({ page, request }) => {
  await token(request, "al-vw@test.kr", "남은열람");
  await call(request, "userSave", { email: "al-vw@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", role: "viewer", center_ids: null }] });
  await open(page, "al-vw@test.kr", "/#/weiz/apply");
  await expect(row(page, "가상남갑")).toHaveCount(1);
  await expect(page.getByRole("tablist", { name: "지원·합격 표" })).toHaveCount(0);
  await expect(page.locator(".content")).not.toContainText("010-0000");
});

test("167 작업공간 B 지원·합격 [연락처] 표: 학생·학급·학교·지원학교·담당 선생님·학부모/학생 연락처 한 표(옛 외고 학생정보 탭, 문서 54 92줄)", async ({ page, request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = 'yonsei'`);
  const cid = ((await call(request, "me")).centers as { workspace_id: string; id: number }[]).find((c) => c.workspace_id === "yonsei")!.id;
  const tk = String(S.owner), yo = (a: string, b: J = {}) => call(request, a, b, tk, "yonsei");
  const sid = (await yo("studentSave", { name: "가상남외", center_id: cid, school_name: "가상중학교", student_phone: "010-0000-7777", parent_phone: "010-0000-8888" })).id;
  await yo("studentTrackSave", { student_id: sid, school_year: 2028 });
  const t = ((await yo("admList")).rows as { student_id: string; track_id: number }[]).find((r) => r.student_id === sid)!.track_id;
  await yo("admEssaySchoolSave", { school_name: "가상남외고", school_year: "", include_spaces: true, questions: [{ label: "가상 동기", content: "가상", limit_chars: 500, details: [] }] });
  await yo("admProfileSave", { track_id: t, target_school: "가상남외고", teacher_name: "가상담당", class_group: "가상반", ver: 0 });
  await open(page, "owner@test.kr", "/#/yonsei/apply");
  await page.getByRole("tablist", { name: "지원·합격 표" }).getByRole("tab", { name: "연락처" }).click();
  await expect(page.locator(".content table.t thead th")).toHaveText(["학생", "학교", "학급", "지원학교", "담당 선생님", "학부모 연락처", "학생 연락처", "지원학교 · 담당"]);
  const c = row(page, "가상남외").locator("td");
  await expect(c.nth(2)).toHaveText("가상반"); // 학생 · 학교 · 학급(항목 117 점검 1 — 학급은 학교 뒤)
  await expect(c.nth(3)).toHaveText("가상남외고");
  await expect(c.nth(4)).toHaveText("가상담당");
  await expect(c.nth(5)).toHaveText("010-0000-8888");
  await expect(c.nth(6)).toHaveText("010-0000-7777");
  await shot(page, "167_B_연락처담당_표");
});

test("71 학생 화면 [생기부] 탭 머리 보조 단추: [생기부 목록에서 숨기기](확인 창) → 목록에서 빠짐 → [생기부 목록에 다시 보이기] → 목록에 돌아옴 · 열람 계정은 단추 없음", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "owner@test.kr", "/#/weiz/record");
  await row(page, "가상남갑").locator("td").first().click(); // 줄을 누르면 학생 화면 [생기부] 탭
  const hideB = page.getByRole("button", { name: "생기부 목록에서 숨기기" });
  await expect(hideB).toBeVisible({ timeout: 15_000 });
  await expect(hideB, "보조 단추(주 단추 아님)").not.toHaveClass(/pri/);
  expect(await page.locator(".btn.pri").count(), "주 단추는 화면에 하나를 넘지 않음([생기부 다시 올리기]는 보조 btn sm — 543026ab)").toBeLessThanOrEqual(1);
  await shot(page, "71_학생화면_숨기기단추");
  await hideB.click();
  const d = page.getByRole("dialog", { name: "생기부 목록에서 숨기기" });
  await expect(d).toContainText("자소서·면접·지원·합격과 학생 링크, 진단 기록은 그대로입니다");
  await prPhoto(page, 965, "words-hide"); await prPhoto(page, 965, "words-hide-1280", 1280);
  await d.getByRole("button", { name: "숨기기" }).click();
  await expect(page.locator("#toasts")).toContainText("생기부 목록에서 숨겼습니다.");
  const showB = page.getByRole("button", { name: "생기부 목록에 다시 보이기" });
  await expect(showB).toBeVisible();
  const back = page.url();
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(row(page, "가상남참고")).toHaveCount(1);
  await expect(row(page, "가상남갑"), "생기부 목록에서 빠짐(새로 고침 없이)").toHaveCount(0);
  await page.goto(back);
  await showB.click();
  await expect(page.locator("#toasts")).toContainText("생기부 목록에 다시 보이게 했습니다.");
  await expect(hideB).toBeVisible();
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(row(page, "가상남갑"), "다시 보임").toHaveCount(1);
});

test("71 두 학년도에 관리 중인 학생(PR #195 검수 1): [생기부 목록에서 숨기기] 한 번에 두 학년도 줄 모두 빠짐(전체 학년도·학년도마다) · 다시 보이기도 둘 다", async ({ page, request }) => {
  test.setTimeout(120_000);
  const cid = ((await call(request, "me")).centers as { workspace_id: string; id: number }[]).find((c) => c.workspace_id === "weiz")!.id;
  const sid = (await call(request, "studentSave", { name: "가상남쌍", center_id: cid, school_name: "가상중학교" })).id;
  for (const y of [2028, 2029]) await call(request, "studentTrackSave", { student_id: sid, school_year: y });
  const list = async (y: string) => {
    await page.goto(`/#/weiz/record?y=${y}`);
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    await expect(row(page, "가상남갑"), `목록이 그려짐(${y})`).toHaveCount(y === "2029" ? 0 : 1);
    return row(page, "가상남쌍");
  };
  await open(page, "owner@test.kr", "/#/weiz/record?y=all");
  await row(page, "가상남쌍").locator("td").first().click();
  const hideB = page.getByRole("button", { name: "생기부 목록에서 숨기기" });
  await expect(hideB).toBeVisible({ timeout: 15_000 });
  await hideB.click();
  await page.getByRole("dialog", { name: "생기부 목록에서 숨기기" }).getByRole("button", { name: "숨기기" }).click();
  await expect(page.locator("#toasts")).toContainText("생기부 목록에서 숨겼습니다.");
  const back = page.url();
  for (const y of ["all", "2028", "2029"]) await expect(await list(y), `${y}: 두 학년도 모두 빠짐`).toHaveCount(0);
  await page.goto(back);
  await page.getByRole("button", { name: "생기부 목록에 다시 보이기" }).click();
  await expect(page.locator("#toasts")).toContainText("생기부 목록에 다시 보이게 했습니다.");
  for (const y of ["all", "2028", "2029"]) await expect(await list(y), `${y}: 다시 보임`).toHaveCount(1);
});

test("71 작업공간 B(PR #195 검수 10): 학생 화면 [생기부] 탭에도 [생기부 목록에서 숨기기] → B 생기부 목록에서 빠짐 → 다시 보이기", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "owner@test.kr", "/#/yonsei/record?y=all");
  await row(page, "가상남외").locator("td").first().click();
  const hideB = page.getByRole("button", { name: "생기부 목록에서 숨기기" });
  await expect(hideB).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".btn.pri"), "주 단추는 화면에 하나(점수 저장)").toHaveCount(1);
  await shot(page, "71_B_학생화면_숨기기단추");
  await hideB.click();
  await page.getByRole("dialog", { name: "생기부 목록에서 숨기기" }).getByRole("button", { name: "숨기기" }).click();
  await expect(page.locator("#toasts")).toContainText("생기부 목록에서 숨겼습니다.");
  const back = page.url();
  await page.goto("/#/yonsei/record?y=all");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(".content table.t tbody tr").first(), "목록이 그려짐").toBeVisible();
  await expect(row(page, "가상남외"), "B 생기부 목록에서 빠짐").toHaveCount(0);
  await page.goto(back);
  await page.getByRole("button", { name: "생기부 목록에 다시 보이기" }).click();
  await expect(page.locator("#toasts")).toContainText("생기부 목록에 다시 보이게 했습니다.");
  await page.goto("/#/yonsei/record?y=all");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(row(page, "가상남외"), "다시 보임").toHaveCount(1);
});

test("71 열람 계정: 학생 화면 [생기부] 탭에 숨기기 단추 없음(서버도 403 — 서버 시험 admission_left_test ①)", async ({ page }) => {
  await open(page, "al-vw@test.kr", "/#/weiz/record");
  await row(page, "가상남갑").locator("td").first().click();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1 }), "학생 화면이 열림").toContainText("가상남갑", { timeout: 15_000 });
  await shot(page, "71_열람_학생화면");
  await expect(page.getByRole("button", { name: /생기부 목록에서 숨기기|생기부 목록에 다시 보이기/ }), "열람은 단추 없음").toHaveCount(0);
});
