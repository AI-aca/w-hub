// 홈 입시 할 일 세 묶음(항목 117 뼈대 5): '자소서 · 첨삭 대기' · '면접 · 답 확인 대기' · '지원·합격 · 합불 미입력'.
//   홈 묶음의 수 = [모두 보기 ›]로 닿은 목록(같은 조건의 빠른 거름 칩이 켜진 채)의 줄 수 · 줄을 누르면 그 학생의 자소서·면접 화면.
//   할 일이 있을 때·없을 때 홈 사진(두 작업공간, 1280·768). 자료는 모두 가상(이름·학교). 입시 영역은 이 시험 DB 에서만 켠다.
//   목록 칩: 자소서 '첨삭 대기' · 면접 '답 확인 대기'(주소 f=rw) · 지원·합격 '합불 미입력'(f=nr) — 두 작업공간 모두(PR #174 뒤).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`);
});
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'admission' and workspace_id in ('weiz', 'yonsei')`));
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = { tr: {} };
const OUT = `${process.env.SHOTS_DIR ?? "test-results/shots"}/home_admtodo`;
const WS_KO: Record<string, string> = { weiz: "작업공간A", yonsei: "작업공간B" };

async function call(rq: APIRequestContext, ws: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const todo = (page: Page, name: string) => page.getByRole("region", { name });
const ADM = ["자소서 · 첨삭 대기", "면접 · 내가 볼 답이 있는 학생", "지원·합격 · 결과 안 넣은 학생"];
/** 홈 묶음 → 그 목록(묶음의 '모두 보기'가 가는 주소): 같은 조건의 칩이 켜져 있고(칩 수 = 홈 수) 표 줄 수 = 홈 수 · 그 줄에 홈 묶음의 학생들.
 *  '모두 보기'는 묶음에 다 못 보인 줄이 있을 때만 나온다(항목 117 공용 틀 — 묶음 머리의 수 · 처음 몇 줄 + 모두 보기). 줄이 다 보이면 링크가 없고 같은 주소로 바로 간다 */
async function sameAsList(page: Page, ws: string, name: string, n: number, path: string, f: string, chip: string, who: string[]) {
  await page.goto(`/#/${ws}/home`);
  await expect(todo(page, name).locator(".ht-n b")).toHaveText(String(n));
  const more = todo(page, name).locator("a.ht-more");
  if (n > await todo(page, name).locator(".ht-list li:not([hidden])").count()) {
    await expect(more).toHaveAttribute("href", `#/${ws}/${path}?y=all&f=${f}`);
    await more.click();
  } else {
    await expect(more, "줄이 다 보이면 모두 보기 없음").toHaveCount(0);
    await page.goto(`/#/${ws}/${path}?y=all&f=${f}`);
  }
  const c = page.locator(".qchips button.qc", { hasText: chip });
  await expect(c, `${ws} ${chip} 칩 켜짐`).toHaveAttribute("aria-pressed", "true");
  await expect(c.locator("b"), `${ws} ${chip} 칩 수 = 홈 수`).toHaveText(String(n));
  const rows = page.locator(".content table.t tbody tr");
  await expect(rows, `${ws} ${path} 목록 줄 수 = 홈 수`).toHaveCount(n);
  for (const w of who) await expect(rows.filter({ hasText: w })).toHaveCount(1);
}

async function shots(page: Page, tag: string) {
  mkdirSync(OUT, { recursive: true });
  for (const ws of ["weiz", "yonsei"]) for (const w of [1280, 768]) {
    await page.setViewportSize({ width: w, height: 900 });
    await page.goto(`/#/${ws}/home`);
    await expect(page.locator(".home-todo")).toBeVisible();
    await page.screenshot({ path: `${OUT}/${WS_KO[ws]}_${tag}_${w}.png`, fullPage: true });
  }
}

test("준비: 두 작업공간에 가상 입시 학생(아직 할 일 없음)", async ({ request }) => {
  const cred = await (await request.get(`${SIGN}?email=${encodeURIComponent("owner@test.kr")}&name=${encodeURIComponent("원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  const centers = (await call(request, "weiz", "me")).centers as J[];
  for (const [ws, n] of [["weiz", "가상할일가"], ["weiz", "가상할일나"], ["weiz", "가상할일다"], ["weiz", "가상할일라"], ["weiz", "가상할일마"],
    ["yonsei", "가상할일바"], ["yonsei", "가상할일사"]] as [string, string][]) {
    const cid = centers.find((c) => c.workspace_id === ws).id;
    const id = (await call(request, ws, "studentSave", { name: n, center_id: cid, school_name: "가상할일중학교" })).id;
    await call(request, ws, "studentTrackSave", { student_id: id, school_year: 2028 });
    S[n] = id;
  }
  for (const ws of ["weiz", "yonsei"]) for (const r of (await call(request, ws, "admList")).rows as J[]) S.tr[r.name] = r.track_id;
});

test("할 일이 없을 때: 입시 세 묶음 없음(두 작업공간) · 사진", async ({ page }) => {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  for (const ws of ["weiz", "yonsei"]) {
    await page.goto(`/#/${ws}/home`);
    await expect(page.locator(".home-todo")).toBeVisible();
    for (const n of ADM) await expect(todo(page, n), `${ws} ${n} 없음`).toHaveCount(0);
  }
  await shots(page, "할일없음");
});

test("할 일이 있을 때: 작업공간 A 자소서 · 면접 — 홈 수 = 칩이 켜진 목록 줄 수 · 줄을 누르면 그 학생 화면", async ({ page }) => {
  test.setTimeout(90_000);
  const tr = (n: string) => S.tr[n] as number;
  // A: 자소서 최종제출 둘(가·나) · 작성중 하나(다) · 면접 답 하나(라) · 과학고 지원학교 있고 합불 빈 학생 둘(가·마)
  sql(`insert into admission.profiles (track_id, essay_status) values (${tr("가상할일가")}, '최종제출'), (${tr("가상할일나")}, '최종제출'), (${tr("가상할일다")}, '작성중')`);
  sql(`insert into admission.interviews (track_id, kind, questions_json) values (${tr("가상할일라")}, 'record', '[{"qNum":"1","mainCategory":"가상대","subCategory":"가상중","subTitle":"가상소"}]'::jsonb)`);
  sql(`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${tr("가상할일라")}, 'record', '📝 Q1. [가상대 - 가상중] 가상소', '가상 답')`);
  sql(`insert into admission.targets (track_id, school_name) values (${tr("가상할일가")}, '가상과고'), (${tr("가상할일마")}, '가상과고')`);
  // B: 자소서 최종제출 하나(바) · 지원학교 있고 합불 빈 학생 하나(사)
  sql(`insert into admission.profiles (track_id, essay_status) values (${tr("가상할일바")}, '최종제출')`);
  sql(`insert into admission.targets (track_id, school_name) values (${tr("가상할일사")}, '가상외고')`);
  // 최종제출 학생의 학생 글(대기 = 글마다 학생 저장 뒤 선생님 손 없음 — 글이 없으면 대기 아님, #179 검수 중간 1). 꼬리표 = 그 학생의 지원학교(없으면 A 는 빈 값 · B 는 '지원학교 미정')
  sql(`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${tr("가상할일가")}, '가상과고', '가상 문항', '가상 학생 글', '학생'), (${tr("가상할일나")}, '', '가상 문항', '가상 학생 글', '학생'), (${tr("가상할일바")}, '지원학교 미정', '통합문항', '가상 학생 글', '학생')`);
  await prepare(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  // 첨삭·답 확인 기록이 아직 없으므로 최종제출(학생 글 있음)·답 있음 학생이 모두 대기(시각 규칙은 서버 시험 home_test 가 자세히 본다)
  for (const [name, n, path, who] of [["자소서 · 첨삭 대기", 2, "essay", "가상할일가"], ["면접 · 내가 볼 답이 있는 학생", 1, "interview", "가상할일라"]] as [string, number, string, string][]) {
    await page.goto("/#/weiz/home");
    await expect(todo(page, name)).toContainText(`${n}건`);
    await expect(todo(page, name).locator(".ht-list a")).toHaveCount(n);
    await sameAsList(page, "weiz", name, n, path, "rw", path === "essay" ? "첨삭 대기" : "내가 볼 답이 있는 학생", path === "essay" ? ["가상할일가", "가상할일나"] : ["가상할일라"]);
    // 줄 하나를 누르면 그 학생의 그 화면(자소서 편집창 · 면접 탭)
    await page.goto("/#/weiz/home");
    await todo(page, name).locator(".ht-list a", { hasText: who }).click();
    await expect(page).toHaveURL(new RegExp(`#/weiz/${path}/${S[who]}/${S.tr[who]}`));
  }
  // 합불 미입력: 작업공간 A(가·마) — 지원·합격 목록의 '합불 미입력' 칩
  await sameAsList(page, "weiz", "지원·합격 · 결과 안 넣은 학생", 2, "apply", "nr", "결과 안 넣은 학생", ["가상할일가", "가상할일마"]);
  // 작업공간 B: 자소서 첨삭 대기(바) · 합불 미입력(사) — 같은 칩 · 같은 수, 면접 답 확인 대기는 없음
  await sameAsList(page, "yonsei", "자소서 · 첨삭 대기", 1, "essay", "rw", "첨삭 대기", ["가상할일바"]);
  await sameAsList(page, "yonsei", "지원·합격 · 결과 안 넣은 학생", 1, "apply", "nr", "결과 안 넣은 학생", ["가상할일사"]);
  await page.goto("/#/yonsei/home");
  await expect(todo(page, "면접 · 내가 볼 답이 있는 학생")).toHaveCount(0);
  await shots(page, "할일있음");
});
