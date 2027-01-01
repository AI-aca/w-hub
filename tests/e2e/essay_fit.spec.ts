// 자소서 편집창 오른쪽 칸(학생 메모 + 피드백 · AI 도움받기 · 체크리스트 · 첨삭)이 창 높이 안에 들어오는가(원장님 지적 12-23: 1707×850 에서 아래가 잘리고 스크롤이 둘).
//   안내 띠(최종 제출) · 학교 탭 줄이 있을 때와 없을 때 · 학생 메모가 길 때와 빌 때 × 높이 897(원장님 노트북 크롬의 실제 보이는 높이) · 1000.
//   머리의 주된 단추 [저장하기]는 제목 줄에(둘째 줄로 내려가지 않음), 피드백 칸은 200px 이상. 오른쪽 칸 아래 끝이 창 안에 보이고, 본문 전체가 오른쪽 칸 때문에 굴러가지 않아야 한다.
//   같은 꼴(오른쪽 붙박이 칸): 면접 예상질문 학생 화면도 같이 본다. 자료는 모두 가상. 사진은 SHOTS_DIR 아래 essay_fit/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { calYear } from "./naesin_year";

test.describe.configure({ mode: "serial" });
const WS = "weiz";
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/essay_fit`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const SCI = "가상맞춤과고", GIF = "가상맞춤영재";
const LONG = (w: string, n: number) => Array.from({ length: n }, (_, i) => `${w} ${i + 1}번째 줄입니다. 가상의 글을 길게 늘여 칸이 넘치게 합니다.`).join("\n");
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}" });
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await maskWs(page);
  await page.mouse.move(1, 1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
/** 오른쪽 칸 아래 끝 · 본문 굴림 */
async function measure(page: Page, side: string) {
  return await page.evaluate((sel) => {
    const c = document.querySelector("main.main>.content") as HTMLElement, s = document.querySelector(sel) as HTMLElement;
    const cr = c.getBoundingClientRect(), sr = s.getBoundingClientRect();
    const pri = document.querySelector(".head .hrow .btn.pri")?.getBoundingClientRect(), ti = document.querySelector(".head .hrow>.title")?.getBoundingClientRect();
    const fb = document.querySelector(".ps-side .ps-fb")?.getBoundingClientRect();
    return { sideBottom: Math.round(sr.bottom), view: Math.round(cr.bottom), scroll: c.scrollHeight - c.clientHeight, sideH: Math.round(sr.height),
      priRow: pri && ti ? pri.top < ti.bottom && pri.bottom > ti.top : null, fbH: fb ? Math.round(fb.height) : null };
  }, side);
}

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}'`);
});

test("준비: 가상 학생 하나 · 과학고 · 영재학교 문항 · 긴 학생 메모 · 긴 피드백 · 긴 AI 결과", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const call = (a: string, b: J = {}) => apiCall(request, a, b, S.owner, WS);
  const me = await call("me");
  const c1 = (me.centers as J[]).find((c) => c.workspace_id === WS && c.name === "달빛(지역)").id;
  S.sid = (await call("studentSave", { name: "가상맞춤갑", center_id: c1, school_name: "가상맞춤중학교" })).id;
  await call("studentTrackSave", { student_id: S.sid, school_year: calYear + 2 });
  for (const sch of [SCI, GIF]) {
    await call("admEssaySchoolSave", { school_name: sch, school_year: null, include_spaces: true, questions: [
      { label: "가상 동기", content: "가상 지원 동기와 노력을 쓰세요.", limit_chars: 800, details: [] }] });
  }
  const rows = (await call("admList")).rows as J[];
  S.tid = rows.find((r) => r.student_id === S.sid).track_id;
  await call("admProfileSave", { track_id: S.tid, ver: 0, target_school: SCI });
  const g = await call("admEssayGet", { track_id: S.tid });
  await call("admEssaySave", { track_id: S.tid, base: g.base, items: [{ school: SCI, label: "가상 동기", content: "가상 학생이 쓴 짧은 첫 문단입니다." }] });
  sql(`update admission.profiles set student_memo = '${LONG("가상 학생 메모", 14)}' where track_id = ${S.tid}`);
  sql(`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model) values (${S.tid}, 'help', '${SCI}', '가상 동기', '${"### 가상 AI 결과\n" + LONG("- 가상 조언", 30)}', 'test-model')`);
  const g2 = await call("admEssayGet", { track_id: S.tid });
  // 면접 예상질문 20개(가상) + 첫 질문의 긴 답
  const QS = Array.from({ length: 20 }, (_, i) => ({ qNum: String(i + 1), mainCategory: "가상 대분류", subCategory: `가상 중분류 ${i + 1}`, subTitle: `가상 소제목 ${i + 1}`,
    mainQuestion: `가상 면접 질문 ${i + 1} 입니다?`, intention: `가상 출제 의도 ${i + 1}`, tailQuestions: [`가상 꼬리 질문 ${i + 1}-1`, `가상 꼬리 질문 ${i + 1}-2`] }));
  sql(`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${S.tid}, 'ps', '${JSON.stringify(QS)}'::jsonb, '자소서 최신버전', 'test-model', 'owner@test.kr')`);
  sql(`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S.tid}, 'ps', '📝 Q1. [가상 대분류 - 가상 중분류 1] 가상 소제목 1', '${LONG("가상 학생 답", 25)}')`);
  await call("admEssaySave", { track_id: S.tid, base: g2.base, items: [], feedback: [{ school: SCI, label: "가상 동기", feedback: LONG("가상 피드백", 20), ver: 0 }] });
});

async function openEssay(page: Page, h: number) {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: h });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${WS}/essay/${S.sid}/${S.tid}`);
  await expect(page.locator(".ps-side")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".loading")).toHaveCount(0);
}

const MEMO = LONG("가상 학생 메모", 14);
const CASES: { name: string; set: string }[] = [
  { name: "띠없음_탭없음", set: `update admission.profiles set essay_status = '작성중', gifted_school = '', student_memo = '${MEMO}' where track_id = ${"$T"}` },
  { name: "띠있음_탭있음", set: `update admission.profiles set essay_status = '최종제출', gifted_school = '${GIF}', student_memo = '${MEMO}' where track_id = ${"$T"}` },
  { name: "띠있음_탭있음_메모없음", set: `update admission.profiles set essay_status = '최종제출', gifted_school = '${GIF}', student_memo = '' where track_id = ${"$T"}` },
];
for (const cs of CASES) {
  for (const h of [897, 1000]) {
    test(`자소서 편집 오른쪽 칸 ${cs.name} 높이 ${h}: 아래 끝이 창 안 · 본문 굴림 없음`, async ({ page }) => {
      sql(cs.set.replace("$T", String(S.tid)));
      await openEssay(page, h);
      for (const tab of ["선생님 의견", "AI 의견 받기"]) {
        await page.getByRole("tablist", { name: "오른쪽 칸" }).getByRole("tab", { name: tab }).click();
        await page.waitForTimeout(400);
        const m = await measure(page, ".ps-side");
        await shot(page, `자소서_${cs.name}_${h}_${tab.replace(/\s/g, "")}`);
        expect.soft(m.sideBottom, `${tab}: 오른쪽 칸 아래 끝(${m.sideBottom}) ≤ 본문 아래(${m.view})`).toBeLessThanOrEqual(m.view);
        expect.soft(m.scroll, `${tab}: 본문 전체 굴림(오른쪽 칸 때문)`).toBeLessThanOrEqual(0);
        expect.soft(m.priRow, `${tab}: [저장하기]가 제목 줄에`).toBe(true);
        if (tab === "선생님 의견") expect.soft(m.fbH ?? 0, `피드백 칸 높이(${m.fbH})`).toBeGreaterThanOrEqual(200);
      }
    });
  }
}

for (const h of [897, 1000]) {
  test(`면접 예상질문(질문 20개 · 긴 답) 높이 ${h}: 질문 목록 · 고른 질문 칸 아래 끝이 창 안`, async ({ page }) => {
    sql(`update admission.profiles set essay_status = '작성중', gifted_school = '' where track_id = ${S.tid}`);
    await prepare(page);
    await page.setViewportSize({ width: 1707, height: h });
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await page.goto(`/#/${WS}/interview/${S.sid}/${S.tid}`);
    await expect(page.locator(".iq-grid")).toBeVisible({ timeout: 30_000 });
    await page.locator(".iq-item").first().click();
    await expect(page.locator(".iq-detail")).toBeVisible();
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => {
      const c = document.querySelector("main.main>.content") as HTMLElement, cb = c.getBoundingClientRect().bottom;
      const b = (sel: string) => Math.round((document.querySelector(sel) as HTMLElement | null)?.getBoundingClientRect().bottom ?? -1);
      return { view: Math.round(cb), list: b(".iq-list"), detail: b(".iq-detail"), notes: b(".iq-notes"), scroll: c.scrollHeight - c.clientHeight };
    });
    await shot(page, `면접_${h}`);
    for (const k of ["list", "detail", "notes"] as const) expect.soft(m[k], `${k} 아래 끝(${m[k]}) ≤ 본문 아래(${m.view})`).toBeLessThanOrEqual(m.view);
    expect.soft(m.scroll, "본문 전체 굴림").toBeLessThanOrEqual(0);
  });
}
