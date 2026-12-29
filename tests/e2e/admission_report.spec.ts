// 6-4 화면 시험: 입시 › 생기부 진단 › 진단 결과표 2종(학부모용·선생님용 — 관리자용은 없앰, 점수 근거는 관리 권한만).
//   ① 원본 글자 대조: 같은 가상 진단을 원본 화면 함수(tests/server/wadmission/report_original.js — 7f88baf viewResult 를 그대로 떼어 옴)로 그린 HTML 과
//      W-HUB 화면을 쪽(section)마다 글자 조각 목록으로 잘라 비교한다(인쇄되지 않는 단추 줄·noprint 는 뺌). 새 형식 실행 계획 한 건 + 옛 형식·관문 없음 한 건.
//   ② 보기 규칙: 선생님용 응답에 30항목 점수·배점 숫자가 없음(서버가 안 보냄), 없앤 관리자용 주소는 선생님용으로, 인쇄·PDF 단추는 학부모용만, 선생님용 인쇄는 안내 한 줄만.
//   ③ PDF(외부 도구 없이) 내려받기 · 인쇄(문서 제목 = 파일 이름) · 합격자 근거 창(사례 있음/빈 상태) · 조언 다시 만들기(가짜 작업 응답) · 학생 화면의 진단 결과표 단추 · 목록의 '진단 대기'.
//   ④ 화면 기준 자동 검사(uiux_audit) 위반 0, 사진: SHOTS_DIR(없으면 test-results/shots) 아래 admission_report/.
// 자료는 모두 지어낸 가상 자료. 실제 AI·저장소는 부르지 않는다. 입시 영역은 이 시험 DB 에서만 켠다.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { audit } from "./uiux_audit";
import { noMarginBoxes } from "./print_engines";
import { API, SIGN, WEB } from "./urls";
import * as O0 from "../server/wadmission/report_original.js";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score";
import { adviceOf, advicePrep, type Scores } from "../../supabase/functions/api/lib/admission_advice";
import { makeExtract, rng } from "../server/wadmission/gen";

// deno-lint-ignore no-explicit-any
const O: any = O0;
test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_report`;
const shot = async (page: Page, name: string, full = true) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;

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
async function open(page: Page, email: string, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const rep = (did: number, mode: string) => `/#/weiz/record/${S.A}/report/${did}/${mode}`;

/** 쪽마다 글자 조각 목록(브라우저 안): noprint·주석 빼고, 붙은 글자 합치고, 공백 한 칸·앞뒤 공백 없앰 */
const PAGE_TEXT = (roots: Element[]) => roots.map((root) => {
  const c = root.cloneNode(true) as Element;
  // .hs-note = 남은 학기 최대 도달 아래 한 줄 — 원본에 없는 일부러 다른 글(원장님 12-22 17번)이라 대조에서 뺌
  c.querySelectorAll(".noprint, .hs-note").forEach((e) => e.remove());
  const cw = document.createTreeWalker(c, NodeFilter.SHOW_COMMENT), cm: Node[] = [];
  while (cw.nextNode()) cm.push(cw.currentNode);
  cm.forEach((n) => n.parentNode!.removeChild(n));
  c.normalize();
  const tw = document.createTreeWalker(c, NodeFilter.SHOW_TEXT), out: string[] = [];
  while (tw.nextNode()) { const t = (tw.currentNode.nodeValue ?? "").replace(/\s+/g, " ").trim(); if (t) out.push(t); }
  return out;
});
/** 일부러 다름(화면 이름 통일 12-25): 종이 제목 · 쪽 꼬리 · 사례 부족 줄의 "뽑으면" · 총평 제목(항목 172: 종합 의견 → 총평) 네 글만 새 이름 — 나머지는 원본과 글자까지 같아야 함 */
/** 원장님이 사진으로 고르신 결과표 말(12-29) — 원본 글 → 새 글. 새 글이 빈 것은 그 조각이 없어짐 */
const PICKED: [string, string][] = [["① 내신(성취도) 관문", "① 내신으로 지원할 수 있나"], ["② 생기부 총점", "② 생기부 점수"], ["내신 관문 통과 후 평가", ""], ["내신 기준에서 위기 단계입니다.", "지금 내신으로는 지원이 어렵습니다."],
  ["주의 (B 2개)", "아슬아슬 (B 2개)"], ["현재 통과", "지금 가능"], ["남은 학기 최대 도달", "남은 학기를 다 채우면"], ["최대 도달 시 지원 구간", "다 채웠을 때 지원 구간"]];
const picked = (t: string) => PICKED.reduce((x, [a, b]) => x.replace(a, b), t === "위기" ? "어려움" : t).trim();
const newNames = (pages: string[][]) => pages.map((p) => p.map(picked).filter(Boolean).map((t) => t === "생활기록부 진단 리포트" ? "생기부 진단 결과표" : t === "생활기록부 진단 · 가상가" ? "생기부 진단 · 가상가" : /^[④⑤] 종합 의견$/.test(t) ? t.replace("종합 의견", "총평") : t.replace("합격 사례를 더 추출하면", "합격 사례를 더 뽑으면")));
/** W-HUB 화면 쪽 글자 vs 원본 HTML 쪽 글자 */
async function compare(page: Page, d: J, mode: string) {
  const html: string = await O.viewResultHtml({ student_id: "x", stage: d.stage, scores_json: d.scores, advice_json: d.advice }, { name: "가상가", school: "가상중학교", center_name: "송도" }, mode);
  return await page.evaluate(([h, fn]) => {
    // deno-lint-ignore no-explicit-any
    const f = new Function(`return ${fn}`)() as (r: Element[]) => string[][];
    const o = document.createElement("div");
    o.innerHTML = h;
    const pick = (r: ParentNode, sel: string) => [...r.querySelectorAll(sel)].map((e) => (e.textContent ?? "").replace(/\s+/g, " ").trim());
    return {
      w: f([...document.querySelectorAll(".dg .dg-page")]), o: f([...o.querySelectorAll("section.page")]),
      wBan: pick(document, ".dg-warn, .dg-pnote"), oBan: pick(o, ".admwarn, .pnote"),
    };
  }, [html, PAGE_TEXT.toString()] as const);
}

test("준비: 입시 영역 켜기(시험 DB 만)·계정(열람·관리)·가상 학생·가상 진단 2건(새 형식 실행 계획 / 옛 형식·관문 없음)·가상 합격 사례", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as J[];
  S.song = centers.find((c) => c.workspace_id === "weiz" && c.name === "송도").id;
  const m = (role: string) => ({ workspace_id: "weiz", area: "admission", role, center_ids: null });
  for (const [e, role, n] of [["rp-vw@test.kr", "viewer", "입시열람"], ["rp-ad@test.kr", "admin", "입시관리"]]) {
    await token(request, e, n);
    await call(request, "userSave", { email: e, status: "approved", memberships: [m(role), { workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
    await token(request, e, n);
  }
  S.A = (await call(request, "studentSave", { name: "가상가", center_id: S.song, school_name: "가상중학교" })).id;
  S.B = (await call(request, "studentSave", { name: "가상나", center_id: S.song, school_name: "가상중학교" })).id;
  for (const k of ["A", "B"]) await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  // 진단 1: 2-1까지, 내신 주의(B 2개), 조언 새 형식. AI 문장에 '+N점'·'연결 항목' 모양, 사례 칩에 날짜·학교 이름(원본이 거르는 것)을 섞는다
  const r = rng(6404), ex = makeExtract(rng(63), true);
  ex.allGrades = [["1-1", "국어", "A"], ["1-1", "수학", "A"], ["1-2", "영어", "B"], ["1-2", "과학", "A"], ["2-1", "사회", "B"], ["2-1", "물리", "A"]].map(([term, subject, grade]) => ({ term, subject, grade }));
  const s1: Scores = { ...scoreByStage(ex, "B", DEFAULT_SCORING), gate: gateByStage(ex, "B") };
  const prep = advicePrep(s1, "B", ex, { clubs: ["가상탐구반", "가상과학반"], sci_research: ["가상 빛 실험 탐구"] }, r);
  const adv = adviceOf(prep, {
    summary: "가상 종합 의견입니다. 탐구 활동을 늘리면 점수가 오릅니다 (최대 +12점). 연결 항목 7·8번을 먼저 보완하십시오.",
    itemAdvice: prep.items.map((i, k) => ({ no: i.no, advice: `가상 보완 방법 ${k + 1}: 꾸준히 기록을 남기십시오 (+${k + 1}점) (연결 항목 ${i.no}번).` })),
    plan: prep.plan.tasks.map((t) => ({ id: t.id, what: t.id === 1 ? "남은 학기 전 과목 A 유지하기" : "", how: `가상 실행 방법 ${t.id} (최대 +2점)` })),
    finalChecks: ["가상 점검: 학기마다 기록을 확인하십시오.", "가상 점검 둘 (연결 항목 4번)"],
  });
  adv.itemAdvice.forEach((x, k) => { if (k < 2) x.examples = [...x.examples, "가상 대회 (2025.05.01)", "가상중학교 과학 축제", "가상 독서 모임 (합격자 기록 사례)"]; });
  adv.exampleShortage = [{ category: "clubs", label: "동아리 이름", have: 2, need: 3 }] as never;
  // 진단 2: 2-2까지, 관문 자료 없음, 옛 형식(학기 카드) 실행 계획
  const s2: J = { ...scoreByStage(ex, "C", DEFAULT_SCORING) };
  const adv2 = { summary: "가상 옛 요약 (+5점)", itemAdvice: [{ no: 27, title: "가상 27", advice: "안 보임", examples: [] }, { no: 9, title: "가상 도서", advice: "가상 도서 조언", examples: ["가상 수학책"] }],
    roadmap: [{ term: "3-1", focus: "가상 중점 (최대 +3점)", actions: ["가상 할 일 하나 (항목 4번)", { what: "가상 할 일 둘", why: "가상 이유 (+2점)", how: "가상 방법" }], checks: ["가상 학기 말 점검"] }] };
  S.d1 = { stage: "B", scores: s1, advice: adv };
  S.d2 = { stage: "C", scores: s2, advice: adv2 };
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by)
       values ('${S.A}', 'B', '${S.A}/2_B_bbbb.pdf', '[생기부] 가상가 가상중 2학년 1학기까지.pdf', 1534567, '가상 생기부 글자 가상가 가상중', now(), 'rp-ad@test.kr')`);
  for (const [d, ago] of [[S.d1, "1 hour"], [S.d2, "1 minute"]] as [J, string][]) {
    sql(`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, advice_json, model, created_by, created_by_role, created_at)
      select '${S.A}', (select id from admission.record_files where student_id = '${S.A}' limit 1), '${d.stage}', ${d.scores.currentTotal}, '${d.scores.gate?.status ?? ""}', ${q(d.scores)}, ${q(d.advice)},
             'test-model', 'rp-ad@test.kr', 'admin', now() - interval '${ago}'`);
  }
  const ds = (await call(request, "admStudent", { student_id: S.A })).diagnoses as J[];
  S.id1 = ds.find((x) => x.stage === "B").id; S.id2 = ds.find((x) => x.stage === "C").id;
  sql(`insert into admission.exemplars (workspace_id, category, kind, content) select 'weiz', 'clubs', 'name', '가상 동아리 ' || g from generate_series(1, 9) g`);
});

for (const [who, mode] of [["rp-vw@test.kr", "parent"], ["rp-vw@test.kr", "teacher"]] as const) {
  test(`원본 글자 대조: ${mode} (진단 2건: 새 형식 실행 계획 / 옛 형식·관문 없음)`, async ({ page }) => {
    const res = page.waitForResponse((r) => r.url().includes("/api") && (r.request().postData() ?? "").includes('"admReport"'));
    await open(page, who, rep(S.id1, mode));
    const body = await (await res).json();
    if (mode === "teacher") expect(JSON.stringify(body.report.items), "선생님용 응답에 30항목 점수·배점 숫자 없음").not.toContain('"current"');
    if (mode === "parent") expect(body.report.items, "학부모용 응답에 30항목 없음").toBeNull();
    await expect(page.locator(".dg .dg-page").first()).toBeVisible();
    const c = await compare(page, S.d1, mode);
    expect(c.w.length, "쪽 수").toBe(c.o.length);
    for (let i = 0; i < c.o.length; i++) expect(c.w[i], `${mode} ${i + 1}쪽 글자`).toEqual(newNames(c.o)[i]);
    expect(c.wBan, "위 띠·인쇄 안내(원본의 '교사용'은 원장님 결정으로 '선생님용', 관리자용은 없앰 — 일부러 다름)").toEqual((c.oBan as string[]).map((t) => t.replaceAll("교사용·관리자용", "선생님용").replaceAll("교사용", "선생님용")));
    // 글자만 같고 자리가 틀린 것(예: 공용 class 와 겹쳐 제목이 화면 위에 붙음)을 잡는다: 제목·상자가 모두 자기 쪽 안에 보임
    const out = await page.evaluate(() => [...document.querySelectorAll(".dg .dg-page :is(.dg-sec,.dg-gate,.dg-hero,.dg-sub,.dg-adv,.dg-ac)")].filter((e) => {
      const r = e.getBoundingClientRect(), p = e.closest(".dg-page")!.getBoundingClientRect(), st = getComputedStyle(e);
      return st.position === "fixed" || st.display === "none" || r.top < p.top || r.bottom > p.bottom + 1 || r.height === 0;
    }).map((e) => (e.textContent ?? "").slice(0, 30)));
    expect(out, "쪽 밖에 있거나 안 보이는 제목·상자").toEqual([]);
    await clean(page, `진단 결과표 ${mode}`);
    await shot(page, `0${["parent", "teacher"].indexOf(mode) + 1}_진단 결과표_${mode === "parent" ? "학부모용" : "선생님용"}`);
    // 옛 형식·관문 없음
    await page.goto(rep(S.id2, mode));
    await expect(page.locator(".dg-rth").first()).toBeVisible();
    const c2 = await compare(page, S.d2, mode);
    expect(c2.w).toEqual(newNames(c2.o));
    await clean(page, `진단 결과표 옛 형식 ${mode}`);
    if (mode === "teacher") await shot(page, "04_진단 결과표_옛형식_선생님용");
  });
}

test("교사(열람): 관리자용 탭 없음·옛 주소는 선생님용으로·인쇄/PDF 단추 없음·인쇄하면 안내 한 줄·합격자 근거 창", async ({ page }) => {
  await open(page, "rp-vw@test.kr", rep(S.id1, "teacher"));
  await expect(page.getByRole("button", { name: "PDF로 저장" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "인쇄" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "조언 다시 만들기" }), "조언 다시 만들기는 관리만").toHaveCount(0);
  await expect(page.getByRole("tab", { name: "학부모용" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "관리자용" })).toHaveCount(0);
  await page.goto(rep(S.id1, "admin"));
  await expect(page).toHaveURL(new RegExp(`/report/${S.id1}/teacher(\\?|$)`));
  await expect(page.locator(".dg-warn")).toContainText("선생님용 보기");
  // 인쇄 모양: 선생님용은 진단 결과표 대신 안내 한 줄
  await page.goto(rep(S.id1, "teacher"));
  await expect(page.locator(".dg .dg-page").first()).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".dg-pnote")).toBeVisible();
  await expect(page.locator(".dg .dg-page").first()).toBeHidden();
  await shot(page, "05_인쇄모양_선생님용");
  await page.emulateMedia({ media: "screen" });
  // 합격자 근거 창: 4번(동아리, 사례 9개 → 무작위 7개 + 다른 사례 보기) · 8번(사례 없음)
  await page.locator('.dg-cell[data-no="4"]').click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toContainText("합격자 근거");
  await expect(dlg.locator(".dg-xq li")).toHaveCount(7);
  await expect(dlg).toContainText("저장된 합격 사례 중 무작위 7개");
  await expect(dlg.getByRole("button", { name: "다른 사례 보기" })).toBeVisible();
  await clean(page, "합격자 근거 창");
  await shot(page, "06_합격자근거", false);
  await page.keyboard.press("Escape");
  await expect(dlg).toHaveCount(0);
  await page.locator('.dg-cell[data-no="8"]').click();
  await expect(page.getByRole("dialog")).toContainText("이 항목에 저장된 합격 사례가 아직 없습니다.");
  await expect(page.getByRole("dialog")).toContainText("저장된 합격 사례 중 무작위 0개");
  await shot(page, "07_합격자근거_빈상태", false);
  await page.keyboard.press("Escape");
  await expect(page.locator('.dg-cell[data-no="1"].xp'), "1번은 사례 연결 없음").toHaveCount(0);
});

test("학부모용: 인쇄(확인 → 문서 제목 = 파일 이름) · PDF 내려받기(A4, 쪽 나눔) · 인쇄 모양", async ({ page }) => {
  await open(page, "rp-vw@test.kr", rep(S.id1, "parent"));
  await page.evaluate(() => { const w = window as unknown as J; w.__printed = []; window.print = () => { w.__printed.push(document.title); }; });
  await page.getByRole("button", { name: "인쇄", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("학부모용 진단 결과표입니다. 인쇄하시겠습니까?");
  await page.getByRole("dialog").getByRole("button", { name: "인쇄" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as J).__printed)).toEqual(["[진단 결과표] 가상가 가상중 2학년 1학기까지"]);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".side")).toBeHidden();
  await expect(page.locator(".dg-tabs")).toBeHidden();
  await shot(page, "08_인쇄모양_학부모용");
  // 쪽 꼬리는 쪽 여백 칸에(둘러보기 12-17 결정 4): 종이 안 꼬리는 인쇄에서 숨김 · 여백 칸 = '생기부 진단 · 이름' + n / 전체 쪽
  await expect(page.locator("body"), "여백 칸을 그리는 브라우저(Chrome)에서 [인쇄]로 찍을 때만 종이 안 꼬리를 숨김").toHaveClass(/\bdg-mbox\b/);
  await expect(page.locator(".dg .dg-pf").first()).toBeHidden();
  expect(await page.evaluate(() => [...document.querySelectorAll("head style")].map((x) => x.textContent ?? "").find((t) => t.includes("@page dg{@bottom-left")) ?? "")).toContain("@bottom-left{content:\"생기부 진단 · 가상가\"");
  // 이름 줄 = 이름 한 줄 + 칩 한 줄: 긴 이름(영문 섞어 20자쯤)·긴 학교여도 높이(본문 높이)가 그대로 — 이름 길이가 쪽 수를 바꾸지 않음. 줄어드는 것은 이름뿐, 칩은 잘리지 않음
  const stuH = () => page.locator(".dg .dg-stu").first().evaluate((e) => Math.round(e.getBoundingClientRect().height));
  const h0 = await stuH();
  const cut = () => page.locator(".dg .dg-stu").first().evaluate((e) => [e.querySelector("h2")!, ...e.querySelectorAll(".dg-pill")].map((x) => x.scrollWidth > x.clientWidth + 1 || x.getBoundingClientRect().right > e.getBoundingClientRect().right + 1));
  expect(await cut(), "보통 이름: 이름·칩 모두 안 잘림").toEqual([false, false, false, false]);
  for (const [nm, school] of [["가상Alexander가상Christopher", "가상국제영재과학고등학교부설중학교"], ["가상가".repeat(12), "가상아주긴이름국제중학교부설영재"]]) {
    await page.locator(".dg .dg-stu").first().evaluate((e, [a, b]) => { e.querySelector("h2")!.textContent = a; e.querySelector(".dg-pill")!.textContent = b; }, [nm, school]);
    expect(await stuH(), `긴 이름(${nm.length}자)에도 이름 줄 높이 그대로`).toBe(h0);
    expect((await cut()).slice(1), "칩(학교·센터·반영 학기)은 잘리지 않음").toEqual([false, false, false]);
  }
  await page.reload();
  await expect(page.locator(".dg .dg-page").first()).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  // PDF
  await page.getByRole("button", { name: "PDF로 저장" }).click();
  await expect(page.getByRole("dialog")).toContainText("학부모용 진단 결과표입니다. PDF로 저장하시겠습니까?");
  const dl = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("dialog").getByRole("button", { name: "PDF로 저장" }).click();
  const d = await dl;
  expect(d.suggestedFilename()).toBe("[진단 결과표] 가상가 가상중 2학년 1학기까지.pdf");
  const buf = readFileSync(await d.path());
  expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
  const pages = buf.toString("latin1").split("/Type /Page ").length - 1;
  expect(pages, "학부모용 = 1쪽 + 종합 의견 + 실행 계획(길면 나뉨)").toBeGreaterThanOrEqual(3);
  // 첫 쪽 그림을 사진 폴더에 꺼내 둔다(사람 눈 확인용)
  const s = buf.indexOf(Buffer.from([0xff, 0xd8, 0xff])), e = buf.indexOf(Buffer.from("\nendstream"), s);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/09_PDF_1쪽.jpg`, buf.subarray(s, e));
  // 빈 쪽이 아님: 첫 쪽 그림에서 흰색이 아닌 점의 비율(진단 결과표 1쪽은 글자·상자로 꽤 찬다)
  const ink = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = "data:image/jpeg;base64," + b64;
    await img.decode();
    const cv = document.createElement("canvas");
    cv.width = 200; cv.height = 283;
    const g = cv.getContext("2d")!;
    g.drawImage(img, 0, 0, 200, 283);
    const d = g.getImageData(0, 0, 200, 283).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 230 || d[i + 1] < 230 || d[i + 2] < 230) n++;
    return n / (200 * 283);
  }, buf.subarray(s, e).toString("base64"));
  expect(ink, "PDF 첫 쪽이 비어 있지 않음").toBeGreaterThan(0.03);
  await expect(page.getByRole("button", { name: "PDF로 저장" })).toBeEnabled();
});

test("쪽 여백 칸을 못 그리는 브라우저(Firefox·Safari 흉내): [인쇄]는 종이 안 꼬리 그대로 · 여백 칸 꾸밈 없음", async ({ page }) => {
  await page.addInitScript(noMarginBoxes);
  await open(page, "rp-vw@test.kr", rep(S.id1, "parent"));
  await page.evaluate(() => { const w = window as unknown as J; w.__printed = []; window.print = () => { w.__printed.push(document.title); }; });
  await page.getByRole("button", { name: "인쇄", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "인쇄" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as J).__printed.length)).toBe(1);
  await expect(page.locator("body")).not.toHaveClass(/\bdg-mbox\b/);
  expect(await page.evaluate(() => [...document.querySelectorAll("head style")].some((x) => (x.textContent ?? "").includes("@page dg{@bottom-left"))), "여백 칸 꾸밈을 넣지 않음").toBe(false);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".dg .dg-pf span").first(), "종이 안 꼬리(이름 · 쪽)가 인쇄에 남음").toBeVisible();
  await page.emulateMedia({ media: "screen" });
});

test("관리: 조언 다시 만들기(확인 → 만드는 중 → 끝나면 새로 읽음, 가짜 작업 응답) · 좁은 화면", async ({ page }) => {
  await open(page, "rp-ad@test.kr", rep(S.id1, "teacher"));
  let n = 0;
  await page.route(API, async (route) => {
    const b = route.request().postDataJSON();
    if (b?.action === "admAdviceRedo") return route.fulfill({ json: { ok: true, job_id: "00000000-0000-4000-8000-000000000009" } });
    if (b?.action === "admJobGet") {
      n++;
      const done = n >= 2;
      return route.fulfill({ json: { ok: true, job: { id: b.job_id, kind: "record_advice", status: done ? "done" : "running", step: done ? 1 : 0, steps: 1, message: done ? "조언을 새로 만들었습니다." : "③ 학기별 조언을 만드는 중…", error: null, result: {}, created_at: "", started_at: null, finished_at: null, now: "" } } });
    }
    return route.continue();
  });
  await page.getByRole("button", { name: "조언 다시 만들기" }).click();
  await expect(page.getByRole("dialog")).toContainText("조언(보완 방법·실행 계획)만 새로 만듭니다. 점수는 바뀌지 않습니다.");
  await page.getByRole("dialog").getByRole("button", { name: "다시 만들기" }).click();
  await expect(page.getByRole("button", { name: "만드는 중… (몇 분 걸릴 수 있습니다)" })).toBeDisabled();
  await shot(page, "10_조언다시만들기_진행", false);
  await expect(page.locator("#toasts")).toContainText("조언을 새로 만들었습니다.", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "조언 다시 만들기" })).toBeEnabled();
  await page.unroute(API);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(rep(S.id1, "parent"));
  await expect(page.locator(".dg .dg-page").first()).toBeVisible();
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "좁은 화면에서 가로로 넘치지 않음").toBeLessThanOrEqual(0);
  await shot(page, "11_좁은화면_학부모용", false);
});

// #163 검수 L1: 칸 수 기준(2칸 = 1099px 아래, 1칸 = 767px 아래) — 768·900·1000px 에서 넘치지 않고 2칸, 1280px 은 3칸
test("중간 폭(768·900·1000·1280px): 진단 결과표 칸 수 · 옆으로 밀리지 않음", async ({ page }) => {
  await open(page, "rp-vw@test.kr", rep(S.id1, "teacher"));
  for (const [w, n] of [[768, 2], [900, 2], [1000, 2], [1280, 3]]) {
    await page.setViewportSize({ width: w, height: 900 });
    await expect(page.locator(".dg .dg-page").first()).toBeVisible();
    const cols = await page.locator(".dg-cells").first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    expect(cols, `${w}: 칸 수`).toBe(n);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${w}: 옆으로 밀리지 않음`).toBe(true);
    await clean(page, `진단 결과표 ${w}`);
    await shot(page, `11m_선생님용_${w}`);
  }
});

test("학생 화면의 진단 결과표 단추(점수 근거는 관리만) · 목록의 '진단 대기'", async ({ page }) => {
  sql(`insert into core.jobs (workspace_id, area, kind, target, status, step, steps, message, result) values ('weiz', 'admission', 'record_diag',
       ${q({ student_id: S.B, record_file_id: 0, stage: "B", diagnose: true })}, 'queued', 1, 2, '③ 조언 단계 대기', ${q({ plan: ["extract", "advice"] })})`);
  await open(page, "rp-vw@test.kr", "/#/weiz/record");
  const row = page.locator(".content table tr", { hasText: "가상나" });
  await expect(row.getByText("진단 대기")).toBeVisible();
  await expect(page.locator(".content")).toContainText("'진단 대기' 학생은 창이 닫혀 진단이 다음 단계에서 쉬고 있습니다. 그 학생 화면을 열면 이어집니다.");
  await clean(page, "목록 진단 대기");
  await shot(page, "12_목록_진단대기", false);
  sql(`update core.jobs set status = 'stopped' where target->>'student_id' = '${S.B}'`);
  await page.goto(`/#/weiz/record/${S.A}`);
  const hist = page.getByLabel("진단 기록");
  // 진단 이력의 결과표 칸 = 글 링크 하나(항목 170 — 목록과 같음). 종류(학부모용·선생님용·점수 근거)는 창 맨 위 탭. 열람은 점수 근거가 없어 이름도 '결과표 보기'
  await expect(hist.getByRole("link", { name: "결과표 보기" }).first()).toBeVisible();
  await expect(page.locator(".content"), "열람 화면에 점수 근거로 가는 자리 없음").not.toContainText("점수 근거");
  await expect(hist.getByRole("link", { name: /^(학부모용|선생님용|관리자용)$/ }), "표 칸에는 링크 하나").toHaveCount(0);
  // 학생 화면 쪽 진단 결과표 = 화면을 옮기지 않고 입시 목록과 같은 큰 겹침(bigView, 항목 117 뼈대 9절 6번) — 주소에 ?v= 만 붙음
  const pv = hist.getByRole("link", { name: "결과표 보기" }).first();
  await pv.click();
  const bv = page.getByRole("dialog", { name: "진단 결과표" });
  await expect(bv.locator(".dg .dg-page").first()).toBeVisible();
  // 종류 고르기는 굴리지 않아도 창 맨 위에 보임(총괄 조건) · 열람은 점수 근거 탭 없음
  for (const t of ["학부모용", "선생님용"]) await expect(bv.getByRole("tab", { name: t }), `${t} 탭이 처음 화면에`).toBeInViewport();
  await expect(bv.getByRole("tab"), "열람은 학부모용 · 선생님용 둘뿐").toHaveText(["학부모용", "선생님용"]);
  await expect(page).toHaveURL(new RegExp(`/record/${S.A}\\?(.*&)?v=r\\.${S.A}\\.${S.id2}\\.parent(&|$)`));
  await expect(hist).toBeVisible(); // 뒤 학생 화면 그대로
  await expect(bv.getByRole("button", { name: "인쇄" })).toBeVisible();
  await expect(bv.getByRole("button", { name: "PDF로 저장" })).toBeVisible();
  await expect(bv.getByRole("link", { name: "고치러 가기" })).toHaveAttribute("href", new RegExp(`/record/${S.A}/report/${S.id2}/parent$`)); // 예전 결과표 화면 주소는 그대로 산다
  await clean(page, "학생 화면 → 진단 결과표 겹침");
  await shot(page, "05_학생화면_결과표겹침_1440");
  // 새로 고쳐도 같은 겹침
  await page.reload();
  await expect(page.getByRole("dialog", { name: "진단 결과표" }).locator(".dg .dg-page").first()).toBeVisible();
  // 볼 권한이 없으면 주소로 와도 안내만 · 서버에 묻지 않음
  let asked = 0;
  page.on("request", (rq) => { try { if (rq.url() === API && rq.postDataJSON()?.action === "admSciBasis") asked++; } catch { /* JSON 아닌 요청 */ } });
  for (const to of [`/#/weiz/record/${S.A}?v=b.${S.A}.${S.id2}`, `/#/weiz/record/${S.A}/basis`]) {
    await page.goto(to);
    await expect(page.getByText("점수 근거는 입시 관리 권한이 있어야 볼 수 있습니다", { exact: false }).last()).toBeVisible();
    await expect(page.locator(".bs-card")).toHaveCount(0);
  }
  expect(asked, "권한이 없으면 점수 근거를 청하지도 않음").toBe(0);
  // 없앤 관리자용의 옛 큰 창 주소는 선생님용으로
  await page.goto(`/#/weiz/record/${S.A}?v=r.${S.A}.${S.id2}.admin`);
  await expect(page.getByRole("dialog", { name: "진단 결과표" }).locator(".dg-warn")).toContainText("선생님용 보기");
  await page.keyboard.press("Escape");
});

test("관리: 결과표 창의 점수 근거 탭 · Esc 로 닫으면 연 링크로 · 받기가 멈춤", async ({ page }) => {
  await open(page, "rp-ad@test.kr", `/#/weiz/record/${S.A}`);
  await page.getByLabel("진단 기록").getByRole("link", { name: "결과표 · 점수 근거" }).first().click();
  await expect(page.getByRole("dialog", { name: "진단 결과표" }).getByRole("tab")).toHaveText(["학부모용", "선생님용", "점수 근거"]);
  // 점수 근거 탭 → 같은 겹침 안 점수 근거, 뒤로 가기 = 닫기
  await page.getByRole("dialog", { name: "진단 결과표" }).getByRole("tab", { name: "점수 근거" }).click();
  await expect(page.getByRole("dialog", { name: "점수 근거" }).getByLabel("진단 요약")).toBeVisible();
  // 점수 근거 탭 머리도 결과표 탭과 같은 종이 꼴(dgHead 제목 줄 · dgStu 이름 상자), 그 아래는 카드(총괄 msg_5cc91d41c578 1)
  const bsum = page.getByRole("dialog", { name: "점수 근거" }).getByLabel("진단 요약");
  await expect(bsum.locator(".dg-rh")).toContainText("점수 근거");
  await expect(bsum.locator(".dg-stu h2")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "점수 근거" }).locator(".card[aria-label=\"30개 세부 항목별 채점 주요 근거\"]")).toBeVisible();
  await shot(page, "06_학생화면_점수근거겹침_1440");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.bv")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/record/${S.A}(\\?(?!.*v=).*)?$`));
  // 연 링크로 커서: 다시 열고 선생님용 탭 → Esc
  await page.getByLabel("진단 기록").getByRole("link", { name: "결과표 · 점수 근거" }).first().click();
  await page.getByRole("dialog", { name: "진단 결과표" }).getByRole("tab", { name: "선생님용" }).click();
  await expect(page.getByRole("dialog", { name: "진단 결과표" }).locator(".dg-warn")).toContainText("선생님용 보기");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.bv")).toHaveCount(0);
  await expect(page.getByLabel("진단 기록").getByRole("link", { name: "결과표 · 점수 근거" }).first()).toBeFocused();
  // 점수 근거 화면 주소에 점수 근거 겹침(?v=b.…)을 붙여 바로 들어와도 받기가 멈춤 — 본문과 겹침이 상태를 따로 둠(#204 검수 3: 예전엔 admSciBasis 를 끝없이 부름)
  let n = 0;
  page.on("request", (rq) => { try { if (rq.url() === API && rq.postDataJSON()?.action === "admSciBasis") n++; } catch { /* JSON 아닌 요청 */ } });
  await page.goto(`/#/weiz/record/${S.A}/basis?v=b.${S.A}.${S.id2}`);
  await expect(page.getByRole("dialog", { name: "점수 근거" }).getByLabel("진단 요약")).toBeVisible();
  await page.waitForTimeout(3_000);
  expect(n, "점수 근거 받기 수(본문 하나 + 겹침 하나, 넉넉히 4)").toBeLessThanOrEqual(4);
});

// 머리 로고(항목 117 총괄 결정 2 — 센터별 출력물 로고, 0029): 그 학생 센터 로고 → 작업공간 출력물 로고 → 글자 상자(성적표와 같은 차례).
//   PDF 로 저장할 때 로고를 아직 받는 중이면 받기를 기다린 뒤 만든다(글자 상자로 저장되지 않게). 로고는 시험 안에서 만든 뜻 없는 PNG.
function tinyPng(w: number, h: number, rgb: number[]): Buffer {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
test("머리 로고: 센터 로고 → 출력물 로고(공통) → 글자 상자 · PDF 는 로고 받기를 기다린 뒤 만든다", async ({ page }) => {
  test.setTimeout(120_000);
  const COMMON = tinyPng(60, 12, [40, 90, 160]), CENTER = tinyPng(52, 10, [200, 120, 30]);
  const put = (center: string, b: Buffer) => sql(`insert into core.brand_assets (workspace_id, slot, center_id, mime, data, width, height)
    values ('weiz', 'doc', ${center}, 'image/png', decode('${b.toString("base64")}', 'base64'), ${b.readUInt32BE(16)}, ${b.readUInt32BE(20)})`);
  sql(`delete from core.brand_assets`);
  await open(page, "rp-vw@test.kr", rep(S.id1, "parent"));
  const head = page.locator(".dg .dg-page").first().locator(".dg-rh");
  await expect(head.locator(".dg-mark")).toBeVisible();
  await expect(head.locator("img")).toHaveCount(0);
  await expect(head.locator(".dg-mark")).toHaveAttribute("aria-label", /\S/);
  await shot(page, "로고_글자상자", false);
  put("null", COMMON);
  await page.reload();
  await expect(head.locator("img.dg-logo")).toHaveAttribute("src", `data:image/png;base64,${COMMON.toString("base64")}`);
  await expect(head.locator(".dg-mark")).toHaveCount(0);
  put(String(S.song), CENTER);
  await page.reload();
  await expect(head.locator("img.dg-logo")).toHaveAttribute("src", `data:image/png;base64,${CENTER.toString("base64")}`);
  await shot(page, "로고_센터", false);
  // PDF: 기억한 로고를 지우고 brandGet 을 늦춘 채 다시 연다 → 받기 전에는 글자 상자 → [PDF로 저장]은 받기가 끝난 뒤에 파일을 만든다
  const order: string[] = [];
  await page.evaluate(() => localStorage.removeItem("whub_brand"));
  await page.route(API, async (r) => {
    if ((r.request().postData() ?? "").includes('"brandGet"')) { await new Promise((ok) => setTimeout(ok, 8000)); order.push("brand"); }
    return r.continue();
  });
  await page.reload();
  await expect(page.locator(".dg .dg-page").first()).toBeVisible({ timeout: 15_000 });
  await expect(head.locator(".dg-mark"), "받기 전에는 글자 상자").toBeVisible();
  expect(order, "아직 받는 중").toEqual([]);
  await page.getByRole("button", { name: "PDF로 저장" }).click();
  const dl = page.waitForEvent("download", { timeout: 60_000 });
  order.push("click");
  await page.getByRole("dialog").getByRole("button", { name: "PDF로 저장" }).click();
  await dl;
  order.push("download");
  expect(order.indexOf("click"), JSON.stringify(order)).toBeLessThan(order.lastIndexOf("brand"));
  expect(order.lastIndexOf("brand"), JSON.stringify(order)).toBeLessThan(order.indexOf("download"));
  await expect(head.locator("img.dg-logo"), "받은 뒤 화면도 센터 로고").toHaveAttribute("src", `data:image/png;base64,${CENTER.toString("base64")}`);
  await page.unroute(API);
  sql(`delete from core.brand_assets`);
});

// #181 검수 1: [인쇄]도 로고 받기를 기다린 뒤 인쇄 창을 연다(인쇄 창의 'PDF로 저장'도 같은 길) — 인쇄되는 순간의 머리를 기록해 본다
test("인쇄: 로고를 받는 중이면 받은 뒤 인쇄(인쇄 순간 머리 = 센터 로고, 글자 상자 아님)", async ({ page }) => {
  test.setTimeout(90_000);
  const CENTER = tinyPng(48, 10, [30, 150, 90]);
  sql(`delete from core.brand_assets`);
  sql(`insert into core.brand_assets (workspace_id, slot, center_id, mime, data, width, height)
    values ('weiz', 'doc', ${S.song}, 'image/png', decode('${CENTER.toString("base64")}', 'base64'), 48, 10)`);
  await open(page, "rp-vw@test.kr", rep(S.id1, "parent"));
  await page.evaluate(() => localStorage.removeItem("whub_brand"));
  const order: string[] = [];
  await page.route(API, async (r) => {
    if ((r.request().postData() ?? "").includes('"brandGet"')) { await new Promise((ok) => setTimeout(ok, 8000)); order.push("brand"); }
    return r.continue();
  });
  await page.addInitScript(() => {
    const w = window as unknown as J;
    w.__printed = [];
    window.print = () => { w.__printed.push(document.querySelector(".dg .dg-page .dg-rh img.dg-logo")?.getAttribute("src") ?? "글자 상자"); };
  });
  await page.reload();
  const head = page.locator(".dg .dg-page").first().locator(".dg-rh");
  await expect(head.locator(".dg-mark"), "받기 전에는 글자 상자").toBeVisible({ timeout: 15_000 });
  expect(order, "아직 받는 중").toEqual([]);
  await page.getByRole("button", { name: "인쇄", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "인쇄" }).click();
  order.push("click");
  await expect.poll(() => page.evaluate(() => (window as unknown as J).__printed), { timeout: 30_000 }).toEqual([`data:image/png;base64,${CENTER.toString("base64")}`]);
  expect(order.indexOf("click"), JSON.stringify(order)).toBeLessThan(order.lastIndexOf("brand"));
  await page.unroute(API);
  sql(`delete from core.brand_assets`);
});

// #181 총괄 확인: 로고가 없는 작업공간의 PDF 그림에도 머리 글자 상자(.dg-mark — 색 상자 + CSS ::before 의 W)가 들어간다.
//   PDF 첫 쪽 JPEG 를 브라우저에서 풀어 머리 왼쪽 위에서 강조색 상자를 찾고, 그 상자 안에 밝은 글자 점(W)이 있는지 본다.
test("PDF 그림: 로고가 없으면 머리 글자 상자(색 상자 + W)가 그림에 들어감", async ({ page }) => {
  test.setTimeout(90_000);
  sql(`delete from core.brand_assets`);
  await open(page, "rp-vw@test.kr", rep(S.id1, "parent"));
  await page.evaluate(() => localStorage.removeItem("whub_brand"));
  await page.reload();
  await expect(page.locator(".dg .dg-page").first().locator(".dg-rh .dg-mark")).toBeVisible();
  const accent = await page.locator(".dg-rh .dg-mark").first().evaluate((e) => getComputedStyle(e).backgroundColor);
  await page.getByRole("button", { name: "PDF로 저장" }).click();
  const dl = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByRole("dialog").getByRole("button", { name: "PDF로 저장" }).click();
  const buf = readFileSync(await (await dl).path());
  const s = buf.indexOf(Buffer.from([0xff, 0xd8, 0xff])), e = buf.indexOf(Buffer.from("endstream"), s);
  expect(s, "PDF 안 JPEG").toBeGreaterThan(0);
  const jpg = buf.subarray(s, e).toString("base64");
  const m = await page.evaluate(async ([b64, accCss]) => {
    const [r0, g0, b0] = (accCss.match(/\d+/g) ?? []).map(Number);
    const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
    const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
    const x = c.getContext("2d")!; x.drawImage(bmp, 0, 0);
    const X0 = 0; let H = Math.floor(bmp.height * 0.12);
    const W = Math.floor(bmp.width * 0.16), d = x.getImageData(X0, 0, W, H).data;
    // 강조색이 세로로 이어지는(25점 넘게) 세로줄만 본다(밑줄·띠는 세로로 짧다 — W 가 지나는 줄도 위·아래 토막이 남음) → 가장 넓은 묶음 = 글자 상자
    const acc = (i: number, y: number) => { const k = (y * W + i) * 4; return Math.abs(d[k] - r0) < 40 && Math.abs(d[k + 1] - g0) < 40 && Math.abs(d[k + 2] - b0) < 40; };
    // 머리 아래 가로줄 위까지만 본다(줄 아래 학생 이름의 굵은 획이 비슷한 색)
    for (let y = 0; y < H; y++) { let n = 0; for (let i = 0; i < W; i++) if (acc(i, y)) n++; if (n > W * 0.6) { H = y; break; } }
    const col: { i: number; y0: number; y1: number }[] = [];
    for (let i = 0; i < W; i++) {
      let best = 0, bs = 0, run = 0, rs = 0;
      for (let y = 0; y < H; y++) { if (acc(i, y)) { if (!run) rs = y; run++; if (run > best) { best = run; bs = rs; } } else run = 0; }
      if (best >= 25) col.push({ i, y0: bs, y1: bs + best - 1 });
    }
    const grps: (typeof col)[] = [];
    for (const g of col) { const last = grps.at(-1); if (last && g.i <= last.at(-1)!.i + 2) last.push(g); else grps.push([g]); }
    const grp = grps.sort((a, b) => b.length - a.length)[0] ?? [], n = grp.length;
    const minX = grp[0]?.i ?? 0, maxX = grp[n - 1]?.i ?? -1, minY = Math.min(...grp.map((g) => g.y0)), maxY = Math.max(...grp.map((g) => g.y1));
    // 밝은 점은 상자 안쪽 가운데 60% 에서만 센다(둥근 모서리·가장자리 번짐은 빼고 W 글자만)
    const ix = Math.round((maxX - minX) * 0.2), iy = Math.round((maxY - minY) * 0.2);
    let light = 0;
    for (let y = minY + iy; y <= maxY - iy; y++) for (let i = minX + ix; i <= maxX - ix; i++) { const k = (y * W + i) * 4; if (d[k] > 200 && d[k + 1] > 200 && d[k + 2] > 200) light++; }
    return { n, w: maxX - minX + 1, h: maxY - minY + 1, light, scale: bmp.width / 726 };
  }, [jpg, accent] as const);
  console.log("[PDF 글자 상자]", JSON.stringify(m));
  expect(m.n, `강조색 상자(세로줄 수) ${JSON.stringify(m)}`).toBeGreaterThan(60);
  expect(m.h, `상자 높이 ${JSON.stringify(m)}`).toBeGreaterThan(60);
  expect(Math.abs(m.w - m.h), `상자는 정사각형 ${JSON.stringify(m)}`).toBeLessThan(m.w * 0.2);
  expect(m.light, `상자 안쪽 밝은 글자(W) 점 ${JSON.stringify(m)}`).toBeGreaterThan(200); // W 를 뺀 그림으로 재 보니 0, 있으면 1078(항목 117 #181)
});

// #181 검수 5: 지난 센터(운영 중이 아님)의 학생 — 결과표에 센터 이름(서버가 줌)과 그 센터 로고. 시험이 끝나면 센터를 되돌린다
test("지난 센터 학생: 결과표에 센터 이름과 그 센터 로고", async ({ page }) => {
  test.setTimeout(90_000);
  const CENTER = tinyPng(44, 9, [120, 40, 160]);
  sql(`delete from core.brand_assets`);
  sql(`insert into core.brand_assets (workspace_id, slot, center_id, mime, data, width, height)
    values ('weiz', 'doc', ${S.song}, 'image/png', decode('${CENTER.toString("base64")}', 'base64'), 44, 9)`);
  sql(`update org.centers set active = false where id = ${S.song}`);
  try {
    const res = page.waitForResponse((r) => r.url().includes("/api") && (r.request().postData() ?? "").includes('"admReport"'));
    await open(page, "rp-ad@test.kr", rep(S.id1, "parent"));
    const name = (await (await res).json()).student.center as string;
    expect(name, "서버가 센터 이름을 줌").toMatch(/\S/);
    const pg = page.locator(".dg .dg-page").first();
    await expect(pg.locator(".dg-rh img.dg-logo")).toHaveAttribute("src", `data:image/png;base64,${CENTER.toString("base64")}`);
    await expect(pg.locator(".dg-rh img.dg-logo")).toHaveAttribute("alt", new RegExp(`${name}$`));
    await expect(pg).toContainText(name);
  } finally {
    sql(`update org.centers set active = true where id = ${S.song}`);
    sql(`delete from core.brand_assets`);
  }
});
