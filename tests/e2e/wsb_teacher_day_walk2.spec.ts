// 작업공간 B(외고 · 국제고) 선생님의 하루 2(총괄 task_8091bee6a698): 앞 걷기(wsb_teacher_day_walk — 홈 · 일일보고 · 온라인 진단 · 내신 입력 · 입시 목록)가
//   센터 하나 편집 선생님으로 누르지 않은 곳을 차례로 끝까지 누른다: 빈 화면(다음 할 일) → 학생 등록 · 고치기 → 내신 입력 · 통계 · 기출 분석(영어)
//   → 생기부 올리기 · 결과표 · 자소서 저장 · 첨삭 · 예상질문 · 모의면접 · 지원·합격 → 일일보고 · 온라인 진단 화면 → 원장의 관리(센터·학교·강사 · 권한).
//   화면마다 본다: 새로 고친 뒤 값 · 권한 밖 단추 · 1707x897 에서 아래 잘림 · 겹친 굴림(fit_kit) · 500/NaN/undefined · 둘째 센터 학생이 새는지.
// AI 는 시험 서버 안의 가짜(tests/local/fake_ai.ts — 실제 키 없음). 자료는 모두 가상. 사진은 작업공간 · 씨앗 센터 이름을 가린다.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { measure, measureDialog } from "./fit_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { calYear } from "./naesin_year";

const expect = baseExpect.configure({ timeout: 30_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 30_000, viewport: { width: 1707, height: 897 } });
const WS = "yonsei";
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/wsb_teacher_day_walk2`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const T = { email: "wt-day2@test.kr", name: "가상비쌤" };
const SCH = "가상비중학교", FOR = "가상외국어고", C2 = "가상센터둘";
const WHO = "가상비갑", MATE = "가상비을", OTHER = "가상비정"; // 갑 = 선생님이 화면에서 등록 · 을 = 같은 센터 · 정 = 둘째 센터
const AREAS = ["students", "scores_naesin", "analysis", "admission", "daily", "bank", "scores_diag"];
const year = calYear;
const call = (rq: Parameters<typeof token>[0], action: string, body: J = {}) => apiCall(rq, action, body, S.owner, WS);
/** fake_ai.ts 표지(adm_walk 와 같은 글) */
const PROMPTS: Record<string, string> = { pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>", iq_ps: "<<IQ>>", iq_record: "<<IQ>>", essay_help: "<<ESSAY>>", essay_check: "<<ESSAY>>" };

// ---- 걸음 기록 ----
const steps: J[] = [], BAD: string[] = [];
let clicks = 0, typed = 0, n = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string }) => { clicks++; await l.selectOption(v as never); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); console.log(`[걸음] ${step} | ${clicks} | ${typed} | ${kept} | ${note}`); clicks = 0; typed = 0; writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1)); };
const idle = async (page: Page) => { await page.waitForTimeout(350); await expect(page.locator(".loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 60_000 }); }; // 옮긴 화면이 '불러오는 중'을 그리기 전에 지나치지 않게
const top = (page: Page, name: string) => page.locator(".top .menu").getByRole("link", { name, exact: true });
const side = (page: Page, name: string) => page.locator("aside").getByRole("link", { name, exact: true });
const dlg = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const row = (page: Page, who: string) => page.locator(".content table.t tbody tr").filter({ has: page.getByText(who, { exact: true }) });
const saved = (page: Page) => expect(page.locator(".head .savest, .hsave .savest").first()).toHaveText("저장됨", { timeout: 60_000 }); // 바쁜 PC 에서는 줄마다 저장이 1~3초
const text = async (page: Page) => (await page.locator("main.main").innerText()).replace(/\s+/g, " ");
const reload = async (page: Page) => { await page.reload(); await idle(page); };
const go = async (page: Page, path: string) => { await page.goto(`/#/${WS}/${path}`); await idle(page); };

/** 화면 하나를 본다: 깨진 값 · 둘째 센터 학생 · 맞춤(창이 열려 있으면 창) → 사진. all = 원장(모든 센터) */
async function look(page: Page, name: string, all = false) {
  const d = page.locator("dialog[open]"), inDlg = await d.count() > 0;
  const t = inDlg ? await d.last().innerText() : await page.locator("main.main").innerText();
  expect.soft(t, `${name}: 깨진 값`).not.toMatch(/NaN|undefined|\bnull\b|Infinity|\[object Object\]/);
  if (!all) expect.soft(t, `${name}: 둘째 센터 학생`).not.toContain(OTHER);
  const m = inDlg ? await measureDialog(page) : await measure(page);
  expect.soft(m.hits, `${name}: 1707x897 맞춤 ${m.detail.join(" · ")}`).toEqual([]);
  await page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.top .chip.wsname{font-size:0}.top .chip.wsname::after{font-size:13px;content:'작업공간 B'}" });
  await page.evaluate((hide: string[][]) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) for (const [h, to] of hide) if (x.nodeValue?.includes(h)) x.nodeValue = x.nodeValue.split(h).join(to); }, S.hide ?? []);
  await page.mouse.move(1, 1);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/${String(++n).padStart(2, "0")}_${name}.png` });
}
async function open(page: Page, email = T.email, name = T.name) {
  await prepare(page);
  page.on("response", (r) => { if (r.status() >= 500) BAD.push(`${r.status()} ${(r.request().postData() ?? "").replace(/"token":"[^"]+"/, "").slice(0, 120)}`); });
  page.on("pageerror", (e) => BAD.push(`pageerror ${e.message.slice(0, 160)}`));
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Google 계정으로 로그인/ })).toBeVisible({ timeout: 60_000 });
  await loginAs(page, email, name);
  await go(page, "home");
}

test.beforeAll(() => {
  resetDb();
  mkdirSync(OUT, { recursive: true });
  sql(`update core.workspace_areas set ready = true where area in (${AREAS.map((a) => `'${a}'`).join(", ")}) and workspace_id = '${WS}'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ${Object.entries(PROMPTS).map(([k, c]) => `('${WS}', 'admission', '${k}', 1000, '${c}')`).join(", ")}`);
});
test.afterAll(() => {
  writeFileSync(`${OUT}/bad.txt`, BAD.join("\n"), "utf8");
  sql(`delete from ai.prompts where area = 'admission' and version = 1000`);
  sql(`delete from core.settings where key in ('gemini_key', 'gemini_model')`);
});

test("준비: 둘째 센터 · 센터 하나만 맡은 편집 선생님(학생은 아직 없음)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "centerSave", { name: C2, active: true });
  const cs = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === WS);
  S.c1 = cs.find((c) => c.name !== C2)!.id; S.c2 = cs.find((c) => c.name === C2)!.id;
  S.hide = [...cs.filter((c) => c.name !== C2).map((c) => [String(c.name), "센터 1"]), ...((await call(request, "me")).workspaces as J[]).map((w) => [String(w.name), w.id === WS ? "작업공간 B" : "작업공간 A"])];
  await token(request, T.email, T.name);
  await call(request, "userSave", { email: T.email, name: T.name, status: "approved", memberships: AREAS.filter((a) => a !== "bank").map((area) => ({ workspace_id: WS, area, role: "editor", center_ids: ["daily", "scores_diag"].includes(area) ? null : [S.c1] })) });
});

test("1 빈 화면: 자료가 하나도 없을 때 메뉴마다 다음에 할 일(또는 누가 하는지)이 보임", async ({ page }) => {
  test.setTimeout(900_000);
  await open(page);
  await look(page, "빈_홈");
  const ADM = /\[\+ 학생 등록\]으로 '외고·국제고' 입시 학생을 등록하세요/; // 학생 입력 + 입시 입력이면 직접 등록(목록 19)
  const say: [string, string, RegExp][] = [
    ["학생", "students", /\[\+ 학생 등록\]/], ["내신 성적", "naesin/input", /내신 설정\(관리 권한\)/], ["기출 분석", "naesin/qinput", /내신 설정\(관리 권한\)/],
    ["진단 응시 관리", "diag/sessions", /시험지를 만들면 여기서 고릅니다\(문제은행 권한\)/], ["진단 설정", "diag/settings", /관리 권한/],
    ["생기부", "record", ADM], ["자소서", "essay", ADM], ["면접", "interview", ADM], ["모의면접", "interview/mock", /\[\+ 날짜 추가\]/],
    ["지원합격", "apply", ADM], ["입학요강", "apply/materials", /관리 권한/], ["일일보고", "daily", /일일보고 설정에서 한 번 넣으면/],
  ];
  for (const [nm, path, re] of say) { await go(page, path); expect.soft(await text(page), `${nm}: 다음에 할 일`).toMatch(re); await look(page, `빈_${nm}`); }
  done("1. 빈 화면 열셋", "-", "메뉴마다 다음에 할 일");
});

test("2 학생: 등록 → 정보 고치기 → 새로 고침 · 입시 등록 칸을 켤 수 있음 · 센터 고르기에 둘째 센터 없음", async ({ page, request }) => {
  test.setTimeout(900_000);
  // 다른 메뉴의 일: 원장이 학교 · 지원학교 문항 · 다른 학생 둘을 넣어 둠
  for (const c of [S.c1, S.c2]) await call(request, "schoolSave", { name: SCH, level: "중", center_id: c, active: true });
  await call(request, "admEssaySchoolSave", { school_name: FOR, school_year: null, include_spaces: true, questions: [{ label: "자기주도학습", content: "가상 자기주도학습 문항입니다.", limit_chars: 800, details: [] }] });
  for (const [nm, c] of [[MATE, S.c1], [OTHER, S.c2]] as const) {
    const sid = (await call(request, "studentSave", { name: nm, center_id: c, school_name: SCH, entry_year: year - 1 })).id;
    await call(request, "studentTrackSave", { student_id: sid, school_year: year + 2 });
  }
  await open(page);
  await press(top(page, "학생"));
  await idle(page);
  await press(page.locator(".head").getByRole("button", { name: "+ 학생 등록" }));
  const d = dlg(page, "학생 등록");
  await type(d.getByLabel("1번째 줄 이름"), WHO);
  await type(d.getByLabel("1번째 줄 학교"), SCH);
  await pick(d.getByLabel("1번째 줄 학년"), { label: "중2" });
  const cSel = d.getByLabel("센터", { exact: true });
  const centers = (await cSel.count()) ? (await cSel.locator("option").allTextContents()).join(" / ") : "(칸 없음)";
  expect.soft(centers, "센터 고르기에 둘째 센터 없음").not.toContain(C2);
  const both = d.getByLabel("외고·국제고 입시 등록까지 함께");
  await expect.soft(both, "입시 입력 권한이 있는 선생님은 입시 등록도 할 수 있음(목록 19) — 학생 메뉴에서 연 창이라 꺼진 채").toBeEnabled();
  await expect.soft(both).not.toBeChecked();
  await look(page, "학생_등록창");
  await press(d.getByRole("button", { name: "등록", exact: true }));
  await expect(d).toHaveCount(0);
  await reload(page);
  await expect(row(page, WHO)).toHaveCount(1);
  await look(page, "학생_목록");
  done("2a. 학생 등록", "새로 고친 뒤 줄 남음", `센터: ${centers}`);
  await press(row(page, WHO).getByRole("link", { name: WHO }));
  await idle(page);
  await look(page, "학생_한명");
  await press(page.locator(".head").getByRole("button", { name: "정보 고치기" }));
  const e = dlg(page, "학생 정보 고치기");
  await type(e.getByLabel("학부모 연락처", { exact: true }), "010-0000-4444");
  await look(page, "학생_고치기창");
  await press(e.getByRole("button", { name: "저장", exact: true }));
  await expect(e).toHaveCount(0);
  await reload(page);
  expect(await text(page)).toContain("010-0000-4444");
  S.sid = page.url().match(/[0-9a-f]{8}-[0-9a-f-]{27}/)![0];
  for (const t of await page.locator("main.main").getByRole("tab").allInnerTexts()) {
    await press(page.locator("main.main").getByRole("tab", { name: t.trim() }).first()); await idle(page); await page.waitForTimeout(400);
    await look(page, `학생_탭_${t.trim().replace(/[^\p{L}]/gu, "")}`);
  }
  done("2b. 정보 고치기(학부모 연락처) · 탭", "새로 고친 뒤 남음");
});

test("3 내신: 성적 입력 → 통계 · 추이 · 우수자 명단 → 기출 분석(영어) 문항 입력 · 리포트 · 통계 · 목록", async ({ page, request }) => {
  test.setTimeout(900_000);
  for (const c of [S.c1, S.c2]) await call(request, "naesinSubjectSave", { center_id: c, name: "영어", layout: "english" });
  for (const [kind, names] of [["form", ["객관식", "서술형"]], ["source", ["교과서 3과", "외부 지문"]], ["qtype", ["주제", "빈칸"]], ["difficulty", ["상", "중", "하"]]] as [string, string[]][])
    await call(request, "anaCodesSave", { kind, subject: "영어", level: "중", names });
  await open(page);
  await press(top(page, "내신"));
  await idle(page);
  for (const [nm, v] of [[WHO, "91"], [MATE, "88.5"]]) {
    await pick(page.getByLabel("새 줄 학교").first(), { label: SCH });
    await pick(page.getByLabel("새 줄 학년").first(), "2");
    await type(page.getByLabel("새 줄 이름").first(), "가상비");
    await expect(page.getByRole("option", { name: /^가상비[갑을정]/ }).first()).toBeVisible();
    expect.soft((await page.getByRole("option", { name: /^가상비/ }).allTextContents()).join(" / "), "이름 고르기에 둘째 센터 학생 없음").not.toContain(OTHER);
    await type(page.getByLabel("새 줄 이름").first(), nm);
    await press(page.getByRole("option", { name: new RegExp(`^${nm}`) }).first());
    await type(page.getByLabel(`${SCH} 중2 ${nm} 점수`), v);
    await page.getByLabel(`${SCH} 중2 ${nm} 점수`).blur();
    await saved(page);
  }
  await reload(page);
  for (const [nm, v] of [[WHO, "91"], [MATE, "88.5"]]) await expect(page.getByLabel(`${SCH} 중2 ${nm} 점수`)).toHaveValue(v);
  await look(page, "내신_성적입력");
  done("3a. 내신 성적 둘", "새로 고친 뒤 남음");
  for (const s of ["성적 통계", "학교별 점수 변화", "학생별 점수 변화", "우수자 명단"]) { await press(side(page, s)); await idle(page); await page.waitForTimeout(400); await look(page, `내신_${s.replace(" ", "")}`); if (s === "성적 통계") expect(await text(page), "평균 (91+88.5)/2 = 89.75").toMatch(/89\.[78]/); }
  done("3b. 성적 통계 · 추이 둘 · 우수자 명단", "-", "평균 손 계산 89.75");
  await press(side(page, "문항 입력"));
  await idle(page);
  const head = page.locator("main .head"), main = page.locator(".main");
  await pick(head.getByLabel("학교", { exact: true }), { label: SCH });
  await pick(head.getByLabel("학년", { exact: true }), "2");
  await expect(main.getByLabel("1번째 줄 출처")).toBeVisible();
  await look(page, "기출_문항입력_빈시험");
  for (const [i, q] of [["1", "객관식", "교과서 3과", "주제", "중", "가상 영어 문항 하나"], ["2", "서술형", "듣기", "빈칸", "상", "가상 영어 문항 둘"]].entries()) {
    const f = (k: string) => main.getByLabel(`${i + 1}번째 줄 ${k}`, { exact: true });
    await type(f("번호"), q[0]);
    for (const [k, v] of [["형태", q[1]], ["출처", q[2]], ["유형", q[3]], ["난이도", q[4]]]) await pick(f(k), v);
    await type(f("세부 내용"), q[5]); await f("세부 내용").blur();
    await saved(page);
  }
  await type(main.getByLabel("문항 분석 총평"), "가상 총평입니다."); await main.getByLabel("문항 분석 총평").blur();
  await saved(page);
  await reload(page);
  await expect(main.getByLabel("2번째 줄 출처")).toHaveValue("듣기");
  await expect(main.getByLabel("2번째 줄 세부 내용")).toHaveValue("가상 영어 문항 둘");
  await expect(main.getByLabel("문항 분석 총평")).toHaveValue("가상 총평입니다.");
  await look(page, "기출_문항입력");
  S.btn = (await main.locator("button").evaluateAll((b) => b.filter((x) => (x as HTMLElement).offsetParent).map((x) => (x as HTMLElement).innerText.trim()))).filter(Boolean);
  done("3c. 기출 분석(영어) 문항 둘 · 총평", "새로 고친 뒤 남음", `단추: ${[...new Set(S.btn as string[])].join(" / ")}`);
  for (const s of ["문항 리포트", "출제 통계", "기출 시험 목록"]) { await press(side(page, s)); await idle(page); await page.waitForTimeout(400); await look(page, `기출_${s.replaceAll(" ", "")}`); if (s === "문항 리포트") expect(await text(page)).toContain("가상 총평입니다."); }
  expect.soft(await side(page, "내신 설정").count(), "편집 선생님에게 [내신 설정] 없음").toBe(0);
  done("3d. 문항 리포트 · 출제 통계 · 기출 시험 목록", "-");
});

test("4 입시: 생기부 올리기(학기 고르기 없음) → 결과표 → 자소서 저장 · 첨삭 → 예상질문 → 모의면접 → 지원·합격", async ({ page, request, browser }) => {
  test.setTimeout(900_000);
  await call(request, "studentTrackSave", { student_id: S.sid, school_year: year + 2 }); // 입시 등록은 원장이 해 둠(선생님이 하는 길은 students_bulk 가 봄)
  await open(page);
  await press(top(page, "생기부"));
  await idle(page);
  await look(page, "생기부_목록");
  await press(row(page, WHO).locator('[data-act="record-up"]'));
  const up = dlg(page, `${WHO} 생기부 올리기`);
  await expect(up).toBeVisible();
  expect.soft(await up.getByLabel("반영 학기").count(), "외고·국제고는 학기 고르기 없음").toBe(0);
  expect.soft(await up.getByRole("button", { name: /진단하기/ }).count(), "편집 선생님에게 진단 단추 없음").toBe(0);
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), press(up.getByRole("button", { name: "PDF 고르기" }))]);
  await fc.setFiles({ name: "가상비갑.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 ${WHO} ${SCH} ` + "가상 입시 갑 생기부 영어 세특·창체·행특 글. ".repeat(8)) });
  await look(page, "생기부_올리기창");
  await press(up.getByRole("button", { name: "올리기", exact: true }));
  await expect(up).toHaveCount(0, { timeout: 60_000 });
  await go(page, "record"); await reload(page);
  const line = async () => (await row(page, WHO).innerText()).replace(/\s+/g, " ");
  const after = await line();
  expect.soft(await row(page, WHO).locator('[data-act="record-diag"]').count(), "편집 선생님 줄에 [진단하기] 없음").toBe(0);
  await look(page, "생기부_올린뒤");
  done("4a. 생기부 올리기", "새로 고친 뒤 남음", after);
  // 진단은 관리 권한(원장)이 함(가짜 AI) → 선생님 화면에 점수 · 결과표
  const op = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1707, height: 897 } })).newPage();
  await open(op, "owner@test.kr", "원장");
  await go(op, "record");
  await row(op, WHO).locator('[data-act="record-diag"]').click();
  await expect.poll(async () => { await reload(page); return (await line()).includes("진단 전"); }, { timeout: 180_000, intervals: [5_000] }).toBe(false);
  await op.context().close();
  await look(page, "생기부_진단뒤");
  const scored = await line();
  await press(row(page, WHO).locator("td").first());
  await expect(page.locator("main.main h1")).toContainText(WHO);
  await idle(page);
  expect.soft(await page.getByLabel("점수 넣기").count(), "편집 선생님에게 점수 넣기 없음").toBe(0);
  await look(page, "생기부_학생");
  done("4b. (원장 진단 뒤) 목록 점수 · 학생 화면", "새로 고친 뒤 보임", scored);
  await press(top(page, "자소서"));
  await idle(page);
  await look(page, "자소서_목록");
  await press(row(page, WHO).locator("td").first());
  await idle(page);
  const TXT = "가상 갑은 영어 신문을 읽고 매주 한 편씩 요약했습니다.";
  await type(page.locator("textarea.ps-ta").first(), TXT);
  await press(page.getByRole("button", { name: "저장", exact: true }));
  await press(dlg(page, "자소서 저장").getByRole("button", { name: "저장", exact: true }));
  await saved(page);
  await reload(page);
  const ta = page.locator("textarea.ps-ta").first();
  await expect(ta).toHaveValue(TXT);
  await look(page, "자소서_저장뒤");
  done("4c. 자소서 쓰기 → 저장", "새로 고친 뒤 남음");
  await press(page.getByRole("tab", { name: /문장 표시/ }));
  await ta.evaluate((el: HTMLTextAreaElement) => { const s = el.value.indexOf("영어 신문"); el.focus(); el.setSelectionRange(s, s + 5); el.dispatchEvent(new Event("mouseup", { bubbles: true })); });
  await press(page.getByRole("button", { name: "색·메모 달기" }));
  await type(dlg(page, "첨삭 달기").getByLabel("메모(2,000자까지)"), "가상 첨삭 메모");
  await look(page, "자소서_첨삭창");
  await press(dlg(page, "첨삭 달기").getByRole("button", { name: "저장" }));
  await expect(dlg(page, "첨삭 달기")).toHaveCount(0);
  await reload(page);
  await press(page.getByRole("tab", { name: /문장 표시/ }));
  await expect(page.locator(".ps-side")).toContainText("가상 첨삭 메모");
  await look(page, "자소서_첨삭뒤");
  done("4d. 첨삭 달기", "새로 고친 뒤 남음");
  await press(top(page, "면접"));
  await idle(page);
  await look(page, "면접_목록");
  await press(row(page, WHO).locator("td").first());
  await idle(page);
  expect.soft(await page.getByRole("button", { name: /질문 만들기|^만들기$/ }).count(), "편집 선생님에게 질문 만들기 없음").toBe(0);
  await expect.soft(page.locator("[data-act=iq-make-who]").first(), "누가 만드는지 한 줄").toBeVisible();
  await look(page, "면접_예상질문");
  await go(page, "interview/mock");
  await press(page.locator(".head").getByRole("button", { name: "+ 날짜 추가" }));
  const dd = dlg(page, "모의면접 날짜 추가");
  await type(dd.getByLabel("날짜", { exact: true }), `${year + 1}-10-05`);
  await type(dd.getByLabel("시작", { exact: true }), "09:00");
  await type(dd.getByLabel("끝", { exact: true }), "10:00");
  await type(dd.getByLabel("면접관"), "가상면접관비");
  await look(page, "모의면접_날짜창");
  await press(dd.getByRole("button", { name: "저장" }));
  await expect(dd).toHaveCount(0);
  await idle(page);
  const cell = page.getByLabel(/09:00 가상면접관비 학생$/);
  const seenSlot = await cell.count();
  const opts = seenSlot ? (await cell.locator("option").allTextContents()).join(" / ") : await text(page);
  await look(page, "모의면접_날짜뒤");
  done("4e. 면접 예상질문 · 모의면접 날짜 추가", "-", `칸 ${seenSlot} · ${opts.slice(0, 200)}`);
  expect.soft(opts, "모의면접 고르기에 둘째 센터 없음").not.toContain(OTHER);
  await pick(cell, { label: (await cell.locator("option").allTextContents()).find((t) => t.startsWith(WHO))! });
  await saved(page);
  await reload(page);
  await expect(cell.locator("option:checked"), "새로 고친 뒤 칸의 학생").toContainText(WHO);
  done("4e-2. 모의면접 칸에 학생", "새로 고친 뒤 남음");
  await press(top(page, "지원·합격"));
  await idle(page);
  for (const k of ["서류 전형 합불", "최종 합격 합불"]) { await pick(page.getByLabel(new RegExp(`${WHO}.* ${k}$`)), "합"); await expect(page.locator(".head")).toContainText("저장됨"); }
  await reload(page);
  for (const k of ["서류 전형 합불", "최종 합격 합불"]) await expect(page.getByLabel(new RegExp(`${WHO}.* ${k}$`))).toHaveValue("합");
  await look(page, "지원합격");
  await press(row(page, WHO).getByRole("button", { name: /지원학교 · 담당 고치기|고치기/ }));
  await expect(page.locator("dialog[open]")).toBeVisible();
  await pick(page.locator("dialog[open]").getByLabel("지원학교"), FOR);
  await look(page, "지원합격_입시정보창");
  await press(page.locator("dialog[open]").getByRole("button", { name: "저장", exact: true })); await press(dlg(page, "지원학교 정하기").getByRole("button", { name: "정하기", exact: true }));
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await reload(page);
  await expect(row(page, WHO)).toContainText(FOR);
  done("4f. 지원·합격 서류 · 최종 합 · 지원학교 정하기", "새로 고친 뒤 남음");
});

test("5 일일보고 · 온라인 진단: 있는 자료로 화면마다 맞춤 · 권한 밖 단추", async ({ page, request }) => {
  test.setTimeout(900_000);
  const pid = (await call(request, "bankPaperSave", { client_key: `wt2${Date.now()}`, values: { name: "가상비 시험지", classification: "A", target_grade: "중2", time_limit_min: 20 } })).id;
  await call(request, "bankQuestionSave", { paper_id: pid, client_key: `wt2q${Date.now()}`, values: { section: "Listening", qtype: "객관형", difficulty: "중", score: 2, title_html: "가상 질문", choices: ["가상 하나", "가상 둘"], answer: "2" } });
  await open(page);
  await press(top(page, "일일보고"));
  await idle(page);
  await press(page.locator(".head").getByRole("button", { name: "+ 그날 줄" }));
  const c = (f: string) => page.getByLabel(`1번째 줄 ${f}`, { exact: true });
  await pick(c("유형"), "regular");
  await type(c("학생"), WHO); await c("학생").press("Tab");
  await type(c("수강료"), "250,000"); await c("수강료").press("Tab");
  await expect(page.locator(".savest.ok")).toHaveText("저장됨");
  await reload(page);
  await expect(c("수강료")).toHaveValue("250,000");
  await look(page, "일일보고_일별");
  for (const s of ["주별 보고", "월별 보고"]) { await press(side(page, s)); await idle(page); await look(page, `일일보고_${s.slice(0, 2)}`); }
  expect.soft(await page.getByRole("button", { name: "이 달 마감" }).count(), "편집 선생님에게 [이 달 마감] 없음").toBe(0);
  expect.soft(await side(page, "일일보고 설정").count(), "편집 선생님에게 설정 없음").toBe(0);
  done("5a. 일일보고 줄 · 주별 · 월별", "새로 고친 뒤 남음");
  await press(top(page, "온라인 진단"));
  await idle(page);
  await pick(page.getByTestId("diag-paper-pick"), { label: "가상비 시험지" });
  await idle(page);
  const links = await page.getByRole("navigation", { name: "온라인 진단 화면" }).getByRole("link").allInnerTexts();
  for (const l of links) { await press(side(page, l.trim())); await idle(page); await page.waitForTimeout(400); await look(page, `진단_${l.trim().replace(/[^\p{L}]/gu, "")}`); }
  expect.soft(links.join(" "), "편집 선생님에게 시험지 · 문항 관리 없음").not.toMatch(/시험지 관리|문항 관리/);
  done("5b. 온라인 진단 화면 모두", "-", links.map((x) => x.trim()).join(" / "));
});

test("6 관리: 선생님에게는 없음 · 원장은 학교 · 선생님 넣기 → 선생님 권한 창 → 선생님 화면에 바로", async ({ page, browser }) => {
  test.setTimeout(900_000);
  await open(page);
  expect.soft(await page.locator(".top").getByRole("link", { name: "관리", exact: true }).count(), "선생님 위 띠에 관리 없음").toBe(0);
  await page.goto(`/#/${WS}/admin/users`); await idle(page);
  await look(page, "관리_선생님이_주소로");
  expect.soft(await text(page), "주소로 와도 계정 목록 안 보임").not.toContain("owner@test.kr");
  const op = await (await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1707, height: 897 } })).newPage();
  await open(op, "owner@test.kr", "원장");
  await press(op.locator(".top").getByRole("link", { name: "관리", exact: true }));
  await expect(side(op, "바뀐 내역")).toBeVisible();
  const SCR = ["계정·권한", "센터·학교·선생님", "메뉴 켜기·끄기", "같은 학생 확인", "바뀐 내역", "관리 설정"];
  for (const a of SCR) { await press(side(op, a)); await idle(op); await look(op, `관리_${a}`, true); }
  done("6a. 관리 화면 여섯", "-", SCR.join(" / "));
  // 학교 · 강사 넣기 → 새로 고침
  await press(side(op, "센터·학교·선생님"));
  await idle(op);
  for (const [kind, nm] of [["학교", "가상비둘중학교"], ["선생님", "가상비강사"]]) {
    await press(op.locator(".card").filter({ has: op.getByRole("heading", { name: kind, exact: true }) }).getByRole("button", { name: kind === "선생님" ? "+ 선생님 추가" : "+ 추가" }));
    const d = dlg(op, `${kind} 추가`);
    await type(d.locator("[data-f=name]"), nm);
    await look(op, `관리_${kind}추가창`, true);
    await press(d.getByRole("button", { name: "저장", exact: true }));
    await expect(d).toHaveCount(0);
  }
  await reload(op);
  for (const nm of ["가상비둘중학교", "가상비강사"]) expect(await text(op)).toContain(nm);
  done("6b. 학교 · 선생님 추가", "새로 고친 뒤 남음");
  // 권한: 이 선생님의 일일보고를 없음으로 → 선생님이 새로 고치면 메뉴에서 빠짐 → 되돌리면 다시 보임
  await go(page, "home");
  for (const [lv, n] of [["없음", 0], ["입력", 1]] as const) {
    await press(side(op, "계정·권한"));
    await idle(op);
    await press(op.getByRole("button", { name: `${T.name} 고치기` }));
    const d = dlg(op, "계정 고치기");
    await press(d.locator(".perm-row").filter({ has: op.locator('b:text-is("일일보고")') }).last().getByRole("button", { name: lv, exact: true }));
    if (!n) await look(op, "관리_계정창", true);
    await press(d.getByRole("button", { name: "저장", exact: true }));
    await expect(d).toHaveCount(0);
    await reload(page);
    await expect(top(page, "학생")).toBeVisible();
    await expect(top(page, "일일보고"), `일일보고 ${lv}`).toHaveCount(n);
  }
  done("6c. 선생님 권한 바꾸기(일일보고 없음 → 입력)", "선생님 메뉴에 바로");
  await op.context().close();
  expect(BAD, "500 · 화면 오류").toEqual([]);
});
