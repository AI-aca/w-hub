// 작업공간 B(외고·국제고) 참고용 학생: 자소서 · 면접(예상질문 · 공통과제 · 모의면접) · 합격 결과 · 문자 · 링크 칸은 '-' 이고 거름 칩에 세지 않음 ·
//   자소서 · 면접 주소를 바로 열면 까닭 · 학생 화면 탭은 '대상 아님' · 참고 표시를 켤 때 묻고, 풀면 모두 다시 됨. 서버 거절은 tests/server/admission_yonsei_ops_test.ts.
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 adm_ref_student/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prPhoto } from "./pr_photo";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/adm_ref_student`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string> = {};
const YR = 2028, SCH = "별빛국제고", WHY = "참고용 학생은 쓰지 않습니다", N = "가상참갑", R = "가상참을";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "yonsei", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, path: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await go(page, path);
}
async function go(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const row = (page: Page, name: string) => page.locator(".content table.t tbody tr").filter({ hasText: name });
const refs = (page: Page, name: string) => row(page, name).locator("[data-ref]");
const chip = (page: Page, name: string) => page.getByRole("group", { name: "빠른 거름" }).getByRole("button").filter({ hasText: new RegExp(`^${name}\\d+$`) });

test("준비: 입시 영역 켜기(시험 DB 만) · 가상 학생 둘(보통 · 참고용)과 예상질문 · 공통과제 · 모의면접 날짜", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id = 'yonsei'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as { workspace_id: string; id: number }[]).find((c) => c.workspace_id === "yonsei")!.id;
  await call(request, "admAsgSave", { school_year: YR, sig: "", items: [{ label: "공통과제 1", content: "가상 과제" }] });
  await call(request, "admMockDaySave", { school_year: YR, day_date: "2028-10-05", category: "외고", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: ["가상면접관"] });
  for (const [k, n] of [["n", N], ["r", R]]) {
    S[k] = String((await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id);
    await call(request, "studentTrackSave", { student_id: S[k], school_year: YR });
  }
  for (const k of ["n", "r"]) {
    const t = ((await call(request, "admList")).rows as { student_id: string; track_id: number }[]).find((x) => x.student_id === S[k])!.track_id;
    S["t" + k] = String(t);
    await call(request, "admProfileSave", { track_id: t, ver: 0, target_school: SCH, is_reference: k === "r" });
    sql(`insert into admission.interviews (track_id, kind, questions_json) values (${t}, 'record', '[{"qNum":1,"mainQuestion":"가상 질문"}]')`);
  }
});

test("목록: 참고용 학생은 합격 결과 · 링크 · 문자 · 자소서 · 면접 칸이 '-' · 칩에 세지 않음 · 보통 학생은 그대로", async ({ page }) => {
  await open(page, `/#/yonsei/apply?y=${YR}`);
  await expect(refs(page, R), "서류 전형 · 최종 합격 · 링크 · 문자").toHaveCount(4);
  await expect(refs(page, R).first()).toHaveText("-");
  await expect(refs(page, R).first()).toHaveAttribute("title", WHY);
  await expect(row(page, R).getByRole("combobox")).toHaveCount(0);
  await expect(row(page, R).getByRole("button", { name: `${R} 지원학교 · 담당 고치기` }), "정보 고치기는 됨").toBeVisible();
  await expect(row(page, N).getByRole("combobox")).toHaveCount(2);
  await expect(refs(page, N)).toHaveCount(0);
  await expect(chip(page, "결과 안 넣은 학생")).toHaveText(/1$/);
  await expect(page.locator("[data-ref-note]")).toHaveText("참고용 학생은 자소서 · 예상질문 · 공통과제 · 모의면접 · 합격 결과 · 링크 · 문자를 쓰지 않습니다.");
  await shot(page, "합격링크");
  await go(page, `/#/yonsei/essay?y=${YR}`);
  await expect(refs(page, R), "상태 · 쓴 비율 · 글자 수 · 고친 횟수 · 마지막 저장 · 첨삭 · 보기").toHaveCount(7);
  await expect(refs(page, N)).toHaveCount(0);
  await shot(page, "자소서");
  await go(page, `/#/yonsei/interview?y=${YR}`);
  // 질문 수와 답 수는 한 칸씩(한 칸에 한 가지)
  const heads = await page.locator(".content table.t thead th").allInnerTexts(), at = heads.findIndex((h) => h.startsWith("생기부 질문"));
  expect(heads.slice(at).map((h) => h.replace(/[^가-힣 ]/g, "").trim())).toEqual(["생기부 질문", "생기부 답 수", "생기부 답", "자소서 질문", "자소서 답 수", "자소서 답"]);
  await expect(row(page, N).locator("td").nth(at)).toHaveText("1개");
  await expect(row(page, N).locator("td").nth(at + 1)).toHaveText("0개");
  await expect(refs(page, R), "공통과제 둘 · 생기부 셋 · 자소서 셋").toHaveCount(8);
  await expect(row(page, R)).not.toContainText("1개");
  await expect(chip(page, "만듦")).toHaveText(/1$/);
  await shot(page, "면접");
  for (const w of [1707, 1280] as const) await prPhoto(page, 922, `interview-list-${w}`, w);
});

test("주소로 바로 열기 · 학생 화면 탭 · 모의면접 고르기: 까닭이 보이고 새로 넣을 수 없음", async ({ page }) => {
  await open(page, `/#/yonsei/essay/${S.r}/${S.tr}`);
  for (const p of [`essay/${S.r}/${S.tr}`, `essay/${S.r}/${S.tr}/view`, `interview/${S.r}/${S.tr}`]) {
    await go(page, `/#/yonsei/${p}`);
    await expect(page.locator(".content").getByRole("status").filter({ hasText: WHY }), p).toBeVisible();
    await expect(page.locator(".content textarea")).toHaveCount(0);
  }
  await shot(page, "면접_주소로");
  await go(page, `/#/yonsei/interview/mock?y=${YR}`);
  const cell = page.getByLabel(/09:00 가상면접관 학생$/);
  await expect(cell.locator("option").filter({ hasText: N })).toHaveCount(1);
  await expect(cell.locator("option").filter({ hasText: R })).toHaveCount(0);
});

test("참고 표시를 풀면 다시 쓰고, 다시 켤 때는 먼저 물음(취소하면 그대로)", async ({ page, request }) => {
  await open(page, `/#/yonsei/apply?y=${YR}`);
  const info = page.getByRole("dialog", { name: "지원학교 · 담당" }), ask = page.getByRole("dialog", { name: "참고용 학생으로 표시" });
  const edit = async () => { await row(page, R).getByRole("button", { name: `${R} 지원학교 · 담당 고치기` }).click(); await expect(info).toBeVisible(); };
  await edit();
  await info.getByRole("checkbox").click();
  await expect(ask, "끌 때는 묻지 않음").toHaveCount(0);
  await info.getByRole("button", { name: "저장", exact: true }).click();
  await expect(info).toHaveCount(0);
  await expect(row(page, R).getByRole("combobox")).toHaveCount(2);
  await edit();
  await info.getByRole("checkbox").click();
  await expect(ask).toContainText("이미 있는 자료는 삭제하지 않고");
  await shot(page, "켤때_묻기");
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(info.getByRole("checkbox")).not.toBeChecked();
  await info.getByRole("checkbox").click();
  await ask.getByRole("button", { name: "참고용으로 표시" }).click();
  await expect(info.getByRole("checkbox")).toBeChecked();
  await info.getByRole("button", { name: "저장", exact: true }).click();
  await expect(info).toHaveCount(0);
  await expect(refs(page, R)).toHaveCount(4);
  const me = ((await call(request, "admList")).rows as { student_id: string; is_reference: boolean }[]).find((x) => x.student_id === S.r)!;
  expect(me.is_reference).toBe(true);
});
