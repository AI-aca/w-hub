// 진단 결과표(학부모용 · 선생님용)에는 산정 근거 쪽이 없다(원장님 12-29) — 화면 · PDF · 서버 응답 모두. 30개 항목의 탐색 범위 · 생기부 문장은 [점수 근거]에서만 본다.
// 관리자용 결과표는 없고, 점수 · 배점은 입시 관리 권한만(원장님 12-29 "옛 사이트처럼"): 점수 근거는 새 진단 · 옮겨 온 채점 모두 열되 관리가 아니면 점수 없는 카드("옛 생기부분석 학생 쪽도 마찬가지로") — 두 계정(관리 · 열람) × 자료 셋(새 진단 · 옮겨 온 채점 · 성적 없는 학기)으로 탭 · 옛 주소 · 서버를 본다.
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 report_basis/.
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prShot } from "./pr_shot";
import { testDb } from "./test_db";
import { API, SIGN, WEB } from "./urls";
import { gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const PR = 932; // 이 시험의 [고치러 가기] 사진
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/report_basis`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); };
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
/** 생기부에서 뽑은 문장(가상) — 결과표 응답 어디에도 없어야 한다 */
const Q = ["가상문장 수열 탐구", "가상문장 빛 탐구", "가상문장 모둠 활동"];
const EX = {
  allGrades: ["2-1", "2-2", "3-1"].flatMap((term) => [["수학", "A"], ["과학", "A"], ["국어", term === "2-1" ? "B" : "A"]].map(([subject, grade]) => ({ term, subject, grade }))),
  mathGrades: ["2-1 수학 A", "2-2 수학 A", "3-1 수학 A"], sciGrades: ["2-1 과학 A", "2-2 과학 A", "3-1 과학 A"], gradeDropsExtracted: { korEng: ["2-1 국어 B"] },
  mathResearchExtracted: [Q[0]], sciResearchExtracted: [Q[1]], groupProjectsExtracted: [Q[2]], mathSeteukExtracted: { "2-1": { deepArr: ["가상문장 깊은 탐구"], basicArr: [], negativeArr: [] } },
};
/** 옮겨 온 채점의 종합 평가 글(가상) — 항목 점수가 실제로 적히던 꼴들을 섞었다. 권한이 없으면 점수만 빠지고 글은 찌꺼기 없이 읽혀야 한다 */
const SCI_REPORT = ["# 가상 학생 종합 평가", "가상 총평입니다. (+3점)", "**🔥 종합 생기부 평가 점수**: 1 점 / 400점 만점", "", "**학업역량 (210점 만점)**: 1 점", "- **수학 성취도**: 25점 / 40점 — 2-1 성적이 낮습니다.",
  "- 세특 우수성 (깊은 탐구: +3점, 아쉬운 내용: -2점) / 5점", "- 소계: 3점", "", "**진로적합성 (75점 만점)**: 1 점", "- 과학 탐구 활동: 10점 / 15점", "- 40점 만점에 25점", "", "**인성 (115점 만점)**: 1 점",
  "- 미인정 지각 (−10점 × 2회)", "- 봉사 활동 꾸준함 [+3점]", "- 국어 B로 10점을 잃었습니다.", "", '> "[2-1학기] 소계 3점 (가상 깊은 탐구: +3점)"'].join("\n");
const ADV = { summary: "가상 요약입니다.", itemAdvice: [{ no: 9, title: "수/과학 독서활동", advice: "가상 도서 조언입니다. 독서 2권을 더하면 (최대 +4점) 채울 수 있습니다.", examples: [] }], roadmap: [{ what: "가상 독서 기록 남기기", term: "2-2", how: "가상 방법입니다. (독서: +2점, 탐구: +2점)", why: "수/과학 독서활동 25/40점, 남은 점수 4점입니다. 가장 먼저 채울 항목입니다." }], finalChecks: ["가상 점검입니다."] };

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function raw(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const r = await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } });
  return { status: r.status(), j: await r.json() };
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const { j } = await raw(rq, action, body);
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const AD = "bs-ad@test.kr", VW = "bs-vw@test.kr";
async function open(page: Page, email: string, path: string) {
  await page.setViewportSize({ width: 1707, height: 897 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0);
}

test("준비: 두 계정(관리 · 열람) · 가상 진단 셋(새 진단 2-1까지 · 옮겨 온 채점 · 성적 없는 학기가 있는 진단)", async ({ request }) => {
  await db`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = (await call(request, "me")).centers.find((c: J) => c.workspace_id === "weiz").id;
  for (const [e, role] of [[AD, "admin"], [VW, "viewer"]]) {
    await token(request, e);
    await call(request, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", role, center_ids: null }, { workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
    S[e] = await token(request, e);
  }
  const sci = { ...EX, gradeDropsExtracted: { korEng: ["2-1 국어 B (-10점)"] } }; // 옮겨 온 채점의 문장에는 점수 글자가 섞여 있다
  const no = { ...EX, allGrades: EX.allGrades.filter((g) => g.term !== "2-1"), mathGrades: EX.mathGrades.slice(1), sciGrades: EX.sciGrades.slice(1) };
  for (const [k, name, ex, engine] of [["rec", "가상근거", EX, "record"], ["sci", "가상옮김", sci, "sci"], ["no", "가상빈학기", no, "record"]] as [string, string, J, string][]) {
    const sid = (await call(request, "studentSave", { name, center_id: cid, school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: sid, school_year: 2028 });
    const sc = scoreByStage(ex, "B"), gate = gateByStage(ex, "B"), rec = engine === "record";
    const adv = { ...ADV, exampleShortage: [{ category: "clubs", label: "가상 분류", have: 1, need: 3 }] };
    const [d] = await db`insert into admission.diagnoses (student_id, engine, stage, total, gate_status, extracted_json, scores_json, advice_json, report_md)
      values (${sid}, ${engine}, ${rec ? "B" : "ALL"}, ${sc.currentTotal}, ${gate.status}, ${db.json(ex)}, ${db.json((rec ? { ...sc, gate } : {}) as never)}, ${rec ? db.json(adv) : null},
        ${rec ? "학업역량은 가상 총평입니다. (+3점) 수학에서 15점을 잃었습니다. 수학 성취도(25/40점)를 먼저 챙기세요. [종합 총평] 가상 결론입니다." : SCI_REPORT}) returning id::int as id`;
    S[k] = { sid, did: d.id, name };
  }
});

for (const [mode, ko, last] of [["parent", "학부모용", "⑤"], ["teacher", "선생님용", "⑥"]]) {
  test(`${ko} 결과표: 마지막 쪽은 실행 계획 · 산정 근거 쪽과 생기부 문장이 없음${mode === "parent" ? " · PDF 에도 산정 근거 쪽 없음" : ""}`, async ({ page }) => {
    await open(page, AD, `/#/weiz/record/${S.rec.sid}/report/${S.rec.did}/${mode}`);
    const pages = page.locator(".dg .dg-page");
    await expect(pages.first()).toBeVisible();
    if (mode === "teacher") { await page.evaluate(() => document.fonts.ready); await pages.nth(1).scrollIntoViewIfNeeded(); await shot(page, "선생님용_항목쪽"); }
    await pages.last().scrollIntoViewIfNeeded();
    await shot(page, `${ko}_마지막쪽`);
    const n = await pages.count();
    if (mode === "parent") {
      const dl = page.waitForEvent("download");
      await page.getByRole("button", { name: "PDF로 저장" }).click();
      const pdf = readFileSync((await (await dl).path())!).toString("latin1").split("/Type /Page ").length - 1;
      console.log(`${ko}: 화면 ${n}쪽 · PDF ${pdf}쪽`);
      // 긴 쪽은 A4 두 장으로 나뉜다(글꼴에 따라 한 장 다름). 산정 근거 쪽이 있을 때는 화면 4쪽 · PDF 7쪽이었다
      expect(pdf, "PDF 쪽 수").toBeGreaterThanOrEqual(3); expect(pdf, "PDF 쪽 수").toBeLessThanOrEqual(5);
    } else console.log(`${ko}: 화면 ${n}쪽`);
    expect(n, "쪽 수").toBe(mode === "parent" ? 3 : 4);
    await expect(pages.last().locator(".dg-sec").first()).toContainText(`${last} 남은 학기 실행 계획`);
    for (const t of ["산정 근거", "사례 부족", "+3점"]) await expect(page.locator(".dg")).not.toContainText(t);
    await expect(page.locator(".dg"), "그대로 두는 것").toContainText("영역별 총평");
    const r = JSON.stringify(await call(page.request, "admReport", { diagnosis_id: S.rec.did, mode }));
    for (const q of [...Q, "탐색 범위", "교과학습발달상황", '"current"', '"max"', "사례 부족", "가상 분류"]) expect(r.includes(q), `응답에 '${q}'`).toBe(false);
  });
}

test("[점수 근거](관리): 영역 셋으로 나눈 30개 항목마다 탐색 범위 · 생기부 문장 · 점수 · 배점 · 채점 기준 · 남은 점수, 끝에 사례 부족 분류", async ({ page }) => {
  await open(page, AD, `/#/weiz/record/${S.rec.sid}/basis/${S.rec.did}`);
  const cards = page.locator(".bs-card");
  await expect(cards).toHaveCount(30);
  await expect(page.locator(".bs-area")).toHaveText(["영역 1 · 학업역량", "영역 2 · 진로적합성", "영역 3 · 인성"]);
  await expect(cards.locator(".bs-range")).toHaveCount(30);
  await expect(cards.locator(".bs-desc")).toHaveCount(30);
  await expect(cards.locator(".chip.info")).toHaveCount(30);
  const left = scoreByStage(EX, "B").items.filter((i) => i.remaining > 0);
  await expect(cards.locator(".bs-rem")).toHaveText(left.map((i) => `남은 학기 최대 +${i.remaining}점`));
  await expect(page.getByLabel("사례 부족 분류")).toHaveText("사례 부족 분류: 가상 분류 1/3건 — 합격생 문장을 더 모으면 채워집니다.");
  for (const q of Q) await expect(cards.filter({ hasText: q })).toHaveCount(1);
  await page.getByLabel("사례 부족 분류").scrollIntoViewIfNeeded();
  await shot(page, "관리_점수근거_종합평가");
  await cards.first().scrollIntoViewIfNeeded();
  await shot(page, "관리_점수근거_항목");
});

for (const k of ["rec", "sci", "no"]) {
  const ko = ({ rec: "새 진단", sci: "옮겨 온 채점", no: "성적 없는 학기가 있는 진단" } as J)[k], sci = k === "sci";
  test(`${ko}: 관리는 점수 · 배점까지, 권한이 없으면 점수 없는 카드만(창 · 화면 · 서버) · 관리자용은 누구에게도 없음`, async ({ page, browser, request }) => {
    const { sid, did } = S[k], home = `/#/weiz/record/${sid}`;
    // 서버에 직접
    const ask = { student_id: sid, diagnosis_id: did };
    const no = await raw(request, "admSciBasis", ask, S[VW]);
    const cs = no.j.basis.cards as J[], all = JSON.stringify(cs);
    expect([no.status, cs.length, cs.every((c) => Object.keys(c).sort().join() === "quote,title")], "제목과 찾은 내용만 옴").toEqual([200, 30, true]);
    for (const t of ["소계", "-10점", '"score"', '"max"', '"desc"', '"range"', '"remaining"', "탐색 범위"]) expect(all.includes(t), `응답에 '${t}'`).toBe(false);
    for (const q of Q) expect(all.includes(q), `찾은 내용 '${q}'`).toBe(true);
    expect([no.j.basis.shortage ?? [], no.j.basis.report.includes("+3점"), no.j.basis.report.includes(sci ? "가상 총평입니다." : "가상 결론입니다.")], "종합 평가 글").toEqual([[], false, true]);
    expect((await raw(request, "admSciBasis", ask, S[AD])).j.basis.cards.length).toBe(30);
    for (const e of [AD, VW]) expect((await raw(request, "admReport", { diagnosis_id: did, mode: "admin" }, S[e])).status, `관리자용 ${e}`).toBe(410);
    // 관리: 진단 기록의 링크 → 창의 탭
    await open(page, AD, home);
    const link = (p: Page) => p.getByLabel("진단 기록").locator('[data-act="diag-report"]');
    await expect(link(page)).toHaveText(sci ? "점수 근거 보기" : "결과표 보기");
    await link(page).click();
    await expect(page.getByRole("dialog").getByRole("tab")).toHaveText(sci ? ["점수 근거"] : ["학부모용", "선생님용", "점수 근거"]);
    if (!sci) await page.getByRole("dialog").getByRole("tab", { name: "점수 근거" }).click();
    await expect(page.getByRole("dialog", { name: "점수 근거" }).locator(".bs-card")).toHaveCount(30);
    if (k === "no") await expect(page.getByRole("dialog", { name: "점수 근거" }).getByLabel("성적 누락 안내")).toContainText("2-1");
    await shot(page, `관리_${ko}`);
    if (sci) { await page.getByRole("dialog").locator(".bs-card").filter({ hasText: "10. 수학 세특" }).scrollIntoViewIfNeeded(); await shot(page, `관리_${ko}_카드`); }
    // 열람
    const p2 = await browser.newPage();
    await open(p2, VW, "/#/weiz/record");
    await expect(p2.locator(".content table.t tbody tr").filter({ hasText: S[k].name })).toBeVisible();
    // 목록: 결과표가 있는 진단의 줄에는 점수 근거가 없고, 옮겨 온 채점의 줄만 점수 없는 점수 근거로 간다(학생 화면과 같은 규칙)
    for (const [x, t] of [["rec", "결과표 보기"], ["no", "결과표 보기"], ["sci", "점수 근거 보기"]]) {
      const tr = p2.locator(".content table.t tbody tr").filter({ hasText: S[x].name });
      await expect(tr.locator("a.lnk", { hasText: /보기$/ }).first(), `목록 ${x}`).toHaveText(t);
      if (x !== "sci") await expect(tr, `목록 ${x}`).not.toContainText("점수 근거");
    }
    await expect(p2.locator(".content").getByText("점수 근거"), "목록에서 점수 근거는 옮겨 온 채점의 줄 하나").toHaveCount(1);
    await p2.goto(home);
    await expect(p2.getByLabel("진단 기록").locator("tbody tr")).toHaveCount(1);
    await expect(p2.getByRole("group", { name: "생기부 보기" }).getByRole("button"), "학생 화면의 고르기").toHaveText(["생기부 진단", "점수 근거"]);
    await expect(p2.getByLabel("진단 기록"), "볼 수 없는 까닭을 여는 말로 두지 않음").not.toContainText("관리자용");
    await shot(p2, `열람_${ko}_학생화면`);
    if (sci) await expect(link(p2)).toHaveText("점수 근거 보기");
    else {
      await expect(link(p2)).toHaveText("결과표 보기");
      await link(p2).click();
      await expect(p2.getByRole("dialog").getByRole("tab")).toHaveText(["학부모용", "선생님용", "점수 근거"]);
      if (k === "no") await expect(p2.getByRole("dialog").getByLabel("성적 누락 안내")).toContainText("2-1");
      await p2.getByRole("dialog").getByRole("tab", { name: "선생님용" }).click();
      await expect(p2.getByRole("dialog").locator(".dg-warn").first()).toContainText("선생님용 보기");
      await shot(p2, `열람_${ko}_결과표창`);
      if (k === "rec") for (const [name, t] of [["총평", "가상 결론입니다."], ["실행계획", "가장 먼저 채울 항목입니다."]]) {
        const at = p2.getByRole("dialog").locator(".dg").getByText(t).last();
        await at.scrollIntoViewIfNeeded(); await expect(at).toBeVisible();
        await expect(at, name).not.toContainText(/25\/40점|남은 점수|수학에서|수학 성취도/); // AI 가 쓴 글은 점수가 든 문장째 빠진다
        await shot(p2, `열람_선생님용결과표_${name}`);
      }
    }
    {
      if (sci) await link(p2).click(); else await p2.getByRole("dialog").getByRole("tab", { name: "점수 근거" }).click();
      const dlg = p2.getByRole("dialog", { name: "점수 근거" });
      await expect(dlg.getByRole("tab")).toHaveText(sci ? ["점수 근거"] : ["학부모용", "선생님용", "점수 근거"]);
      for (const at of ["큰 창", "화면"]) {
        const box = at === "큰 창" ? dlg : p2.locator(".content");
        if (at === "화면") await p2.goto(`${home}/basis/${did}`);
        await expect(box.locator(".bs-card")).toHaveCount(30);
        await expect(box.getByLabel("종합 평가", { exact: true })).toContainText(sci ? "가상 총평입니다." : "가상 결론입니다.");
        for (const q of Q) await expect(box.locator(".bs-card").filter({ hasText: q })).toHaveCount(1);
        await expect(box.locator(".bs-card").filter({ hasText: "10. 수학 세특" })).toContainText("[2-1학기]");
        await expect(box.locator(".bs-card").filter({ hasText: "기재 내용 없음" }).first()).toBeAttached();
        await expect(box.locator(".bs-card .chip, .bs-range, .bs-desc, .bs-rem")).toHaveCount(0);
        for (const t of ["소계", "-10점", "+3점", "탐색 범위", "사례 부족", "다시 계산함"]) await expect(box, `${at}에 '${t}'`).not.toContainText(t);
        const rest = (await box.getByLabel("종합 평가", { exact: true }).innerText()).split("\n").filter((l) => !/^\s*(학업역량|진로적합성|인성|(🔥 )?종합 생기부 평가 점수)/.test(l)).join("\n");
        expect(rest, "영역 세 줄 · 총점 말고는 점수 글자가 없음").not.toMatch(/\d\s*점/);
        if (sci) for (const t of ["세특 우수성 (깊은 탐구, 아쉬운 내용)", "미인정 지각", "국어 B로 점수를 잃었습니다."]) expect(rest, "글은 남음").toContain(t);
        await shot(p2, `열람_${ko}_점수근거_${at === "큰 창" ? "창" : "화면"}_종합평가`);
        await box.locator(".bs-card").filter({ hasText: "10. 수학 세특" }).scrollIntoViewIfNeeded();
        await shot(p2, `열람_${ko}_점수근거_${at === "큰 창" ? "창" : "화면"}_카드`);
        if (k === "rec" && at === "큰 창") await prShot(p2, 905, "basis-teacher");
      }
    }
    // 주소로 직접: 점수 근거 큰 창도 같은 카드, 관리자용(화면 · 큰 창)은 선생님용으로
    await p2.goto(`${home}?v=b.${sid}.${did}`);
    await expect(p2.getByRole("dialog", { name: "점수 근거" }).locator(".bs-card")).toHaveCount(30);
    if (!sci) for (const p of [page, p2]) {
      await p.goto(`${home}/report/${did}/admin`);
      await expect(p).toHaveURL(new RegExp(`/report/${did}/teacher(\\?|$)`));
      await expect(p.locator(".dg-warn").first()).toContainText("선생님용 보기");
      await expect(p.getByRole("tab", { name: "관리자용" })).toHaveCount(0);
      await expect(p.getByRole("button", { name: "조언 다시 만들기" }), "조언 다시 만들기는 관리만").toHaveCount(p === page ? 1 : 0);
      await p.goto(`${home}?v=r.${sid}.${did}.admin`);
      await expect(p.getByRole("dialog", { name: "진단 결과표" }).locator(".dg-warn").first()).toContainText("선생님용 보기");
    }
    await p2.close();
  });
}

// 목록은 가장 최근 결과의 종류를 보지 않고 늘 결과표 창으로 열어, 옮겨 온 채점은 서버가 거절해 오류 글만 나왔다
for (const [ko, email] of [["관리", AD], ["열람", VW]] as const) {
  test(`입시 목록(${ko}): 최근 결과가 옮겨 온 채점이면 [점수 근거 보기]로 열림 · 새 진단은 [결과표 보기] 그대로 · 전에 복사한 결과표 주소도 점수 근거로`, async ({ page }) => {
    await open(page, email, "/#/weiz/record");
    const link = (k: string) => page.locator(".content table.t tbody tr", { hasText: S[k].name }).locator("a.lnk", { hasText: /보기$/ }).first();
    const big = (name: string) => page.getByRole("dialog", { name });
    // [고치러 가기]는 입력 권한이 있을 때만(총괄 12-31)
    const fix = async (name: string, to: string) => {
      const a = big(name).getByRole("link", { name: "고치러 가기" });
      if (email === AD) await expect(a).toHaveAttribute("href", new RegExp(`${to}$`)); else await expect(a, "볼 수만 있는 계정").toHaveCount(0);
    };
    const good = async () => {
      await expect(big("점수 근거").locator(".bs-card")).toHaveCount(30);
      await expect(big("점수 근거").getByRole("tab"), "결과표가 없으므로 탭은 점수 근거 하나").toHaveText(["점수 근거"]);
      await expect(page.getByText("옛 과학고 채점 결과는 아직")).toHaveCount(0);
      await fix("점수 근거", `/record/${S.sci.sid}/basis/${S.sci.did}`);
      await expect(big("점수 근거").locator(".bs-desc"), "점수 · 배점 설명은 관리 권한만").toHaveCount(email === AD ? 30 : 0);
    };
    await link("sci").click();
    await good();
    await shot(page, `목록_옮겨온채점_${ko}`);
    await page.goto(`/#/weiz/record?v=r.${S.sci.sid}.${S.sci.did}.parent`);
    await page.reload();
    await good();
    await page.goto("/#/weiz/record");
    await expect(link("sci")).toHaveText("점수 근거 보기");
    await expect(link("rec")).toHaveText("결과표 보기");
    await link("rec").click();
    await expect(big("진단 결과표").locator(".dg .dg-page").first()).toBeVisible();
    await expect(big("진단 결과표").getByRole("tab")).toHaveText(["학부모용", "선생님용", "점수 근거"]);
    await fix("진단 결과표", `/record/${S.rec.sid}`);
    await prShot(page, PR, `report-window-${email === AD ? "admin" : "viewer"}`);
    await page.goto(`/#/weiz/record?v=f.${S.rec.sid}`);
    await expect(big("생기부 보기").locator(".bv-t")).toContainText(S.rec.name);
    await fix("생기부 보기", `/record/${S.rec.sid}`);
  });
}
