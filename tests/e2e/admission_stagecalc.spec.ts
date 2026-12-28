// 생기부 진단 반영 학기별 화면 값(총괄 msg_31176ba7d5f3 (1)): 손으로 셈한 가상 근거(tests/server/wadmission/stage_hand.ts)를 반영 학기 넷(1-2·2-1·2-2·3-1)으로
//   채점해 넣고, 화면의 진단 결과표 3종(학부모용·선생님용·관리자용)과 점수 근거 탭에 그려진 영역 점수·총점이 손 계산과 같은지 본다.
//   진단 작업(AI)까지 이어진 저장 값은 서버 시험 admission_stagecalc_test.ts 가 본다. 여기서는 저장된 값이 화면에 그대로 나오는지.
// 자료는 모두 지어낸 가상 자료(학생 이름·학교·근거 글).
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { auditPdfFile, auditPrint } from "./print_audit";
import { API, SIGN, WEB } from "./urls";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { advicePrep, adviceOf, FINAL_CHECKS_FILL } from "../../supabase/functions/api/lib/admission_advice";
import { AREA, AREA_REM, BEST, BEST_BAND, HAND, STAGES, TERM, TOTAL } from "../server/wadmission/stage_hand";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_stagecalc`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const MODES = [["parent", "학부모용"], ["teacher", "선생님용"], ["admin", "관리자용"]] as const;

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const num = (s: string | null) => Number((s ?? "").replace(/[^\d-]/g, ""));

test("준비: 입시 영역 켜기(시험 DB 만)·관리 계정·가상 학생 하나·반영 학기 넷의 진단(손 계산 근거로 채점)", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const ca = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz").id;
  await token(request, "sc-ad@test.kr", "셈관리");
  await call(request, "userSave", { email: "sc-ad@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", role: "admin", center_ids: null }, { workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
  S.sid = (await call(request, "studentSave", { name: "가상셈나", center_id: ca, school_name: "가상셈중학교" })).id;
  await call(request, "studentTrackSave", { student_id: S.sid, school_year: 2028 });
  STAGES.forEach((st, i) => {
    const s = { ...scoreByStage(HAND, st, DEFAULT_SCORING), gate: gateByStage(HAND, st) };
    const adv = adviceOf(advicePrep(s, st, HAND, {}, () => 0), { summary: "가상 종합 의견입니다.", itemAdvice: [], plan: [], finalChecks: [] }); // 점검 글은 모두 채운 글
    sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text, parsed_at, uploaded_by)
         values ('${S.sid}', '${st}', '${S.sid}/sc_${st}.pdf', '가상 ${TERM[st]}.pdf', '가상 생기부 글자 가상셈나 가상셈중', now(), 'sc-ad@test.kr')`);
    sql(`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, extracted_json, advice_json, model, created_by, created_by_role, created_at)
         select '${S.sid}', (select id from admission.record_files where student_id = '${S.sid}' and stage = '${st}'), '${st}', ${s.currentTotal}, '${s.gate.status}', ${q(s)}, ${q(HAND)}, ${q(adv)},
                'test-model', 'sc-ad@test.kr', 'admin', now() - interval '${10 - i} minute'`);
  });
  const ds = (await call(request, "admStudent", { student_id: S.sid })).diagnoses as J[];
  for (const st of STAGES) S[st] = ds.find((x) => x.stage === st).id;
});

async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const rows: string[] = [];
/** 점수 근거 탭의 총점(진단 요약 카드 오른쪽 큰 글자 — 큰 창은 .bs-tot) */
const basisTotal = (page: Page) => page.locator('[aria-label="진단 요약"] .cb > div:last-child > b').first();

test("반영 학기 넷 × 진단 결과표 3종 · 점수 근거 탭: 화면의 영역 점수·총점 = 손 계산", async ({ page }) => {
  test.setTimeout(180_000);
  mkdirSync(OUT, { recursive: true });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "sc-ad@test.kr", "셈관리");
  for (const st of STAGES) {
    const got: Record<string, string> = {};
    for (const [mode, ko] of MODES) {
      await open(page, `/#/weiz/record/${S.sid}/report/${S[st]}/${mode}`);
      const ring = page.locator(".dg-ring .c b").first();
      await expect(ring, `${TERM[st]} ${ko} 총점`).toHaveText(String(TOTAL[st]));
      const areas = (await page.locator(".dg-ar:not(.tot) .dg-arn em").allTextContents()).slice(0, 3).map(num);
      expect(areas, `${TERM[st]} ${ko} 영역 점수`).toEqual(AREA[st]);
      const tot = num(await page.locator(".dg-ar.tot .dg-arn em").first().textContent());
      expect(tot, `${TERM[st]} ${ko} 전체 합계 막대`).toBe(TOTAL[st]);
      // 남은 학기 최대 도달(bestCase) · 그때 지원 구간 · 영역 막대의 '남은 학기에 최대 +N점' = 손 계산(3-1 은 '최종 반영 점수' · '남은 학기 없음')
      const hs = page.locator(".dg-hs > div");
      await expect(hs.filter({ hasText: st === "ALL" ? "최종 반영 점수" : "남은 학기 최대 도달" }).locator("b"), `${TERM[st]} ${ko} 남은 학기 최대`).toHaveText(`${BEST[st]}점`);
      await expect(hs.filter({ hasText: "최대 도달 시 지원 구간" }).locator("b")).toHaveText(BEST_BAND[st]);
      // 숫자 아래 한 줄(원장님 12-22 17번 — 학부모용·선생님용 모두, 남은 학기가 없는 3-1 은 없음)
      await expect(page.getByTestId("dg-best-note")).toHaveText(st === "ALL" ? [] : ["활동 개수를 늘렸을 때"]);
      const rem = (await page.locator(".dg-ar:not(.tot) .dg-arf span:nth-child(2)").allTextContents()).slice(0, 3);
      expect(rem, `${TERM[st]} ${ko} 영역별 남은 학기 최대`).toEqual(st === "ALL" ? ["남은 학기 없음", "남은 학기 없음", "남은 학기 없음"] : AREA_REM[st].map((n) => `남은 학기에 최대 +${n}점`));
      await expect(page.locator(".dg-ar.tot .dg-arf span:nth-child(2)").first()).toHaveText(st === "ALL" ? "남은 학기 없음" : `남은 학기에 최대 +${BEST[st] - TOTAL[st]}점`);
      // 남은 학기가 없는 3-1: 항목 없는 '우선 보완 항목별 방법' 제목과 실행 계획·남은 학기를 말하는 점검 글 둘을 내지 않음(총괄 12-25). 다른 학기는 그대로
      const fin = st === "ALL";
      await expect(page.locator(".dg").getByText("우선 보완 항목별 방법"), `${TERM[st]} ${ko} 보완 항목 제목`).toHaveCount(fin ? 0 : 1);
      for (const [i, c] of FINAL_CHECKS_FILL.entries()) await expect(page.locator(".dg").getByText(c), `${TERM[st]} ${ko} 점검 글 ${i + 1}`).toHaveCount(fin && i < 2 ? 0 : 1);
      if (fin && mode === "parent") await page.screenshot({ path: `${OUT}/${TERM[st]}_${ko}.png`, fullPage: true });
      got[mode] = `${areas.join(" · ")} = ${tot} (최대 ${BEST[st]})`;
      if (st === "B") await page.screenshot({ path: `${OUT}/${TERM[st]}_${ko}.png`, fullPage: false });
    }
    await open(page, `/#/weiz/record/${S.sid}/basis/${S[st]}`);
    await expect(basisTotal(page), `${TERM[st]} 점수 근거 총점`).toHaveText(`${TOTAL[st]}점`);
    const rep = (await page.locator(".bs-rep").first().innerText()).replace(/\s+/g, " ");
    const m = [/학업역량 \(210점 만점\): (-?\d+) 점/, /진로적합성 \(75점 만점\): (-?\d+) 점/, /인성 \(115점 만점\): (-?\d+) 점/].map((re) => Number(rep.match(re)?.[1]));
    expect(m, `${TERM[st]} 점수 근거 영역 점수`).toEqual(AREA[st]);
    await page.screenshot({ path: `${OUT}/${TERM[st]}_점수근거.png`, fullPage: false });
    rows.push(`| ${TERM[st]} | ${AREA[st].join(" · ")} = ${TOTAL[st]} | ${got.parent} | ${got.teacher} | ${got.admin} | ${m.join(" · ")} = ${num(await basisTotal(page).textContent())} |`);
  }
  console.log(["[화면 값]", "| 반영 학기 | 손 계산 | 학부모용 | 선생님용 | 관리자용 | 점수 근거 |", "|---|---|---|---|---|---|", ...rows].join("\n"));
});

// 소수 꼬리(보이는 자리만) + 인쇄물 점검: 받은 점수에 꼬리(120.30000000000001)가 있어도 결과표 막대 · 결과 요약 · 목록 총점은 짧게(numText).
//   셈은 서버 값 그대로 — 응답만 바꿔 본다(DB 는 그대로). 이어서 결과표 학부모용 [인쇄] · 선생님용(인쇄 안내 한 줄만)을 A4 로 점검
test("입시 막대 · 결과 요약 · 목록 총점: 소수 꼬리 없이 · 결과표 학부모용 · 선생님용 인쇄물 점검(A4 미리보기)", async ({ page }) => {
  test.setTimeout(240_000);
  const PRINT_OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`;
  const tail = (o: unknown): void => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) { o.forEach(tail); return; }
    const x = o as J;
    if (typeof x.currentTotal === "number") { x.currentTotal = 120.30000000000001; x.bestCaseTotal = 130.60000000000002; if (Array.isArray(x.areaCurrent) && typeof x.areaCurrent[0] === "number") x.areaCurrent[0] += 0.30000000000000004; }
    if (x.last && typeof x.last.total === "number") x.last.total = 120.30000000000001;
    for (const v of Object.values(x)) tail(v);
  };
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "sc-ad@test.kr", "셈관리");
  await page.route(API, async (route) => {
    const b = route.request().postDataJSON() as J | null;
    if (!String(b?.action ?? "").startsWith("adm")) return route.continue();
    const res = await route.fetch(), j = await res.json();
    tail(j);
    await route.fulfill({ response: res, json: j });
  });
  const st = STAGES[1];
  for (const [path, where] of [[`/#/weiz/record/${S.sid}/report/${S[st]}/parent`, ".dg"], [`/#/weiz/record/${S.sid}`, "[aria-label='결과 요약']"], ["/#/weiz/record", ".content table"]] as const) {
    await open(page, path);
    await expect(page.locator(where).first()).toContainText("120.3");
    expect(await page.locator(".content").first().innerText(), `${path}: 소수 꼬리 없음`).not.toMatch(/\d\.\d{6,}/);
  }
  await page.unroute(API);
  await open(page, `/#/weiz/record/${S.sid}/report/${S[st]}/parent`);
  await page.evaluate(() => { window.print = () => {}; });
  await page.getByRole("button", { name: "인쇄", exact: true }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "인쇄", exact: true }).click();
  await auditPrint(page, PRINT_OUT, "A_결과표_학부모용", { paper: ".dg .dg-page" });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await open(page, `/#/weiz/record/${S.sid}/report/${S[st]}/teacher`);
  await auditPrint(page, PRINT_OUT, "A_결과표_선생님용", { paper: ".dg-pnote", allowPages: 1 });
});

// 결과표 학부모용 [PDF로 저장](그림 PDF — 인쇄와 다른 길): 받은 파일을 열어 쪽 수 · A4 · 빈 쪽 · 쪽 경계에서 잘린 글자 + 미리보기 사진
test("결과표 학부모용 [PDF로 저장]: 저장된 파일을 열어 쪽 수 · 잘림 확인", async ({ page, request }) => {
  test.setTimeout(240_000);
  const PRINT_OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`;
  const me = await call(request, "me");
  const names = [...(me.workspaces as J[]).map((w) => String(w.name)), ...(me.centers as J[]).map((c) => String(c.name))].filter((x) => x.length > 1);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "sc-ad@test.kr", "셈관리");
  await open(page, `/#/weiz/record/${S.sid}/report/${S[STAGES[1]]}/parent`);
  await expect(page.locator(".dg .dg-page").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "PDF로 저장" }).first()).toBeEnabled();
  const pages = await page.locator(".dg .dg-page").count();
  // 그림 PDF 안의 이름은 사진에서 가릴 수 없어, 저장 전에 화면 글(글자 마디)의 작업공간 · 센터 이름만 바꿔 둔다(끝나면 다시 엶)
  await page.evaluate((ns) => {
    const w = document.createTreeWalker(document.querySelector(".dg")!, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) for (const x of ns) if (n.nodeValue!.includes(x)) n.nodeValue = n.nodeValue!.split(x).join("이름 X");
  }, names);
  const dl = page.waitForEvent("download", { timeout: 120_000 });
  await page.getByRole("button", { name: "PDF로 저장" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "PDF로 저장", exact: true }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/\.pdf$/);
  const bytes = new Uint8Array(readFileSync(await file.path()));
  await auditPdfFile(page, PRINT_OUT, "A_결과표_학부모용_PDF로저장", bytes, { minPages: pages, maxPages: pages * 2 });
  await open(page, `/#/weiz/record/${S.sid}`);
});
