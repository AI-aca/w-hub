// 7-B 화면 시험: 작업공간 B(외고·국제고) 입시 — 목록(센터 거르기 없음·학급 거르기·반별 인원)·표 보기 4개·합불 2칸(서류 전형·최종 합격)
//   ·지원학교 미정 4가지 막음(최종 제출·AI 도움받기·AI 체크리스트·자소서 기반 예상질문)·160점 근거 카드 4장(열람 = 근거 문장만, 관리 = 점수/배점)
//   ·입시 설정의 공통과제·공통면접질문·모의면접 일정·입학요강·학생 링크 메뉴 4개(공통과제 답 저장·답 첨삭 읽기)·학생 한 명 [입시] 탭.
//   ·7-D [생기부 진단]의 생기부 PDF 카드: 업로드(학기 없이)·원본 보기(10분 주소 새 창)·읽은 글 보기(관리)·AI 자동 채점(관리, 작업·저장소는 가짜 응답).
// 자료는 모두 지어낸 가상 자료(학교 이름도 가상: 별빛국제고·하늘외고). 입시 영역은 이 시험 DB 에서만 켠다. AI 는 부르지 않는다(막힘만 확인).
// 화면마다 1440·1280·390·360 너비에서 화면 기준 검사(가로 넘침·표 꺾임 포함) 0건. 사진은 SHOTS_DIR(없으면 test-results/shots) 아래 admission_yonsei/.
import { execFileSync } from "node:child_process";
import { prPhoto } from "./pr_photo";
import { mkdirSync } from "node:fs";
import { testDb } from "./test_db";
import { expect, test, type APIRequestContext, type Locator, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb, rosterOneLine } from "./fixtures";
import { menuPaper, stuPaper } from "./print_engines";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { addPromptsSql, dropPromptsSql, PROMPTS_B } from "./ai_prompts";
import { fakePdf } from "./fake_pdf";
import { failShown } from "./toast_kit";
import { prShot } from "./pr_shot";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_yonsei`;
const shot = async (page: Page, name: string, full = true) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const WS = "yonsei", YR = 2028, SCH1 = "별빛국제고", SCH2 = "하늘외고";
const TT = "📝 Q1. [가상 대분류 - 가상 중분류] 가상 소제목";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function clean(page: Page, where: string) {
  const f = (await audit(page)).findings;
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);
}
/** 네 너비(1440·1280·390·360)에서 화면 기준 검사(가로 넘침·표 꺾임 포함) + 사진. 끝나면 기본 너비로 */
async function widths(page: Page, where: string, name: string) {
  for (const [w, h] of [[1440, 900], [1280, 800], [390, 844], [360, 780]]) {
    await page.setViewportSize({ width: w, height: h });
    // 너비를 바꾼 직후 한 번 다시 그려질 때까지는 잠깐 넘칠 수 있어, 화면 기준 위반이 0건이 될 때까지 기다린다(계속 넘치면 실패)
    await expect.poll(async () => (await audit(page)).findings.map((x) => `${x.rule} ${x.sig} ${x.sample}`), { message: `${where} ${w}: 화면 기준 위반`, timeout: 5_000 }).toEqual([]);
    await shot(page, `${name}_${w}`);
  }
  await page.setViewportSize({ width: 1360, height: 860 });
}
async function open(page: Page, email: string, path = `/#/${WS}/record`) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
async function openStu(page: Page, link: string) {
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(link)}`);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const rows = (page: Page) => page.locator(".content table.t tbody tr");
const row = (page: Page, name: string) => rows(page).filter({ hasText: name });
/** 위 띠 입시 메뉴로 그 목록을 연다(표 보기 줄 대신, 항목 117) */
const view = async (page: Page, v: string) => {
  await page.locator(".top").getByRole("link", { name: v === "지원 결과" ? "지원·합격" : v, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/(${({ 생기부: "record", 자소서: "essay", 면접: "interview" } as Record<string, string>)[v] ?? "apply"})(\\?.*)?$`));
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
};
const heads = (page: Page) => page.locator(".content table.t").first().locator("thead th");

test("준비: 입시 영역 켜기(시험 DB 만)·계정(작업공간 B 열람·입력·관리)·가상 학교 2곳·가상 학생 3명·채점·공통과제·공통면접질문·예상질문 답 첨삭·링크", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === WS).id;
  const m = (area: string, role: string) => ({ workspace_id: WS, area, role, center_ids: null });
  for (const [k, e, r, n] of [["vw", "ys-vw@test.kr", "viewer", "외고열람"], ["ed", "ys-ed@test.kr", "editor", "외고입력"], ["ad", "ys-ad@test.kr", "admin", "외고관리"]]) {
    await token(request, e, n);
    await call(request, "userSave", { email: e, status: "approved", memberships: [m("admission", r), m("students", "viewer")] });
    S[k] = await token(request, e, n);
  }
  for (const [n, q] of [[SCH1, "가상 지원 동기"], [SCH2, "가상 학업 계획"]]) {
    await call(request, "admEssaySchoolSave", { school_name: n, school_year: "", include_spaces: true, questions: [{ label: q, content: "가상 문항", limit_chars: 500, details: [] }] }, S.ad);
  }
  for (const [k, n] of [["F1", "가상외가"], ["F2", "가상외나"], ["F3", "가상외다"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: YR });
  }
  const list = (await call(request, "admList", {}, S.ad)).rows as J[];
  for (const k of ["F1", "F2", "F3"]) S["t" + k] = list.find((r) => r.student_id === S[k]).track_id;
  await call(request, "admProfileSave", { track_id: S.tF1, target_school: SCH1, teacher_name: "가상 담당", class_group: "A반", ver: 0 }, S.ad);
  await call(request, "admProfileSave", { track_id: S.tF2, class_group: "B반", ver: 0 }, S.ad);
  await call(request, "admProfileSave", { track_id: S.tF3, target_school: SCH2, ver: 0 }, S.ad);
  await call(request, "admForeignSave", { student_id: S.F1, basis: { englishGrades: { "2-1": "A", "2-2": "B", "3-1": "A" }, koreanGrades: { "3-1": "B" }, socialGrades: {}, attendance: { unexcusedLates: 1 }, schoolViolence: "" }, report: "가상 보고" }, S.ad);
  await call(request, "admAsgSave", { school_year: YR, sig: "", items: [{ label: "공통과제 1", content: "가상 과제 하나" }] }, S.ad);
  await call(request, "admCiqSave", { school_year: YR, school_name: "전체", sig: "|0", questions: ["가상 공통 질문 하나"] }, S.ad);
  // 예상질문 답 첨삭(iv_annot): 생기부 기반 질문 하나·학생 답 하나에 입력 권한이 첨삭 하나
  const QS = [{ qNum: 1, mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목", mainQuestion: "가상 면접 질문", intention: "가상 의도", tailQuestions: [] }];
  await db`insert into admission.interviews (track_id, kind, questions_json) values (${S.tF1}, 'record', ${db.json(QS)})`;
  await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S.tF1}, 'record', ${TT}, '가상 외고 학생 답 하나')`;
  await call(request, "admIqAnnotSave", { track_id: S.tF1, kind: "record", question_title: TT, quote: "답 하나", occurrence: 0, color: "blue", memo: "가상 첨삭 메모" }, S.ed);
  for (const k of ["F1", "F2"]) S["L" + k] = (await call(request, "admLink", { track_id: S["t" + k] }, S.ad)).token;
});

test("입시 목록(입력): 센터 거르기·센터 칸 없음 · 학급 거르기·반별 인원 · 표 보기 4개 · 합불 2칸 · 지원학교 '미정'(작업공간 A 와 같은 흐린 글)", async ({ page }) => {
  await open(page, "ys-ed@test.kr");
  await expect(page.getByRole("heading", { name: "생기부 진단" })).toBeVisible();
  await expect(page.getByLabel("센터", { exact: true }), "작업공간 B 는 센터 거르기 없음").toHaveCount(0);
  await expect(page.getByLabel("내신으로 지원")).toHaveCount(0);
  await expect(page.getByRole("tablist", { name: "학교 구분" }), "영재학교·과학고 구분 없음").toHaveCount(0);
  await expect(page.locator(".top .mgrp").getByRole("link")).toHaveText(["생기부", "자소서", "면접", "지원·합격"]);
  await expect(page.getByLabel("학급별 인원")).toContainText("A반 1명");
  await expect(page.getByLabel("학급별 인원")).toContainText("B반 1명");
  // 무엇을 센 수인지 앞에 이름(칩 '전체'와 다름 — 학년도 전체, 총괄 결정)
  await expect(page.getByLabel("학급별 인원")).toHaveText(/^(\d{4}학년도 전체|모든 학년도) · 학급별: 전체 \d+명, /);
  for (const v of ["생기부", "지원 결과", "자소서", "면접"]) {
    await view(page, v);
    await expect(rows(page)).toHaveCount(3);
    expect(await heads(page).allInnerTexts(), `${v}: 센터 칸 없음`).not.toContain("센터");
  }
  await view(page, "지원 결과");
  await expect.poll(() => heads(page).allInnerTexts()).toEqual(expect.arrayContaining(["학급", "지원학교", "서류 전형", "최종 합격", "담당 선생님"]));
  // 다섯째 묶음: 숫자 상자 대신 작업공간 A 와 같은 빠른 거름 칩(같은 셈) · 목록 위 안내 글 없음(입시 사용 안내에 있음)
  const chips = page.getByRole("group", { name: "빠른 거름" });
  await expect(chips.getByRole("button")).toHaveText([/^전체3$/, /^서류 전형 합격\d+$/, /^최종 합격\d+$/, /^불합격\d+$/, /^결과 안 넣은 학생\d+$/, /^지원학교 미정\d+$/]);
  await expect(page.locator(".kpis")).toHaveCount(0);
  await expect(page.locator(".content")).not.toContainText("외고·국제고 입시 관리 학생(학생 › 구분에서 등록한 학생)");
  const goal = (await heads(page).allInnerTexts()).findIndex((x) => x.trim().startsWith("지원학교")); // 담당 선생님 칸도 '미정'이라 칸을 짚어 봄
  await expect(row(page, "가상외나").locator("td").nth(goal).locator(".note", { hasText: /^미정$/ })).toBeVisible();
  await expect(row(page, "가상외나").locator(".chip.bad")).toHaveCount(0);
  const a = row(page, "가상외가");
  await a.getByLabel("가상외가 서류 전형 합불").selectOption("합");
  await expect(page.locator(".hsave")).toHaveText("저장됨");
  await chips.getByRole("button", { name: /^서류 전형 합격/ }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("가상외가");
  await expect(page.getByLabel("학급별 인원"), "칩으로 좁혀도 학급별 인원 줄은 학년도 전체").toContainText("전체 3명");
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.addStyleTag({ content: ".top .ws-switch [role=tab],.chip.wsname{font-size:0}.top .ws-switch [role=tab]::after,.chip.wsname::after{font-size:12px;content:'작업공간 B'}" }); // 사진에 작업공간 이름을 남기지 않음
  await shot(page, "03b_반별인원_이름_칩과_다른_수", false);
  await page.setViewportSize({ width: 1360, height: 860 });
  await chips.getByRole("button", { name: /^서류 전형 합격/ }).click();
  await expect(rows(page)).toHaveCount(3);
  await expect.poll(async () => (await db`select result_1st from admission.profiles where track_id = ${S.tF1}`)[0].result_1st).toBe("합");
  // 2차 칸은 화면에 없고 연쇄·옮긴 옛 자료로만 들어온다: 2차 '불'(최종 칸 잠김)인 학생도 '불합격' 칩에 든다(합불 미입력에도, 불합격에도 안 드는 학생이 없게 — #179 검수)
  await db`update admission.profiles set result_2nd = '불' where track_id = ${S.tF2}`;
  await page.reload();
  await view(page, "지원 결과");
  await expect(chips.getByRole("button", { name: /^불합격/ })).toHaveText(/^불합격1$/);
  await chips.getByRole("button", { name: /^불합격/ }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("가상외나");
  await chips.getByRole("button", { name: /^불합격/ }).click();
  await db`update admission.profiles set result_2nd = '' where track_id = ${S.tF2}`;
  await page.reload();
  await view(page, "지원 결과");
  await expect(chips.getByRole("button", { name: /^불합격/ })).toHaveText(/^불합격0$/);
  await widths(page, "지원 결과", "01_합격링크");
  // 학급 거르기: A반만 → 1명 · 학급 미정 → 가상외다
  await page.getByLabel("학급", { exact: true }).selectOption("A반");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("가상외가");
  await page.getByLabel("학급", { exact: true }).selectOption("-");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("가상외다");
  await page.getByLabel("학급", { exact: true }).selectOption("");
  await view(page, "생기부");
  await expect(row(page, "가상외가")).toContainText("점");
  // 점수 칸에는 점수만, 동점일 때 보는 성적 넷은 옆 칸(12-30 — 한 칸에 둘이고 괄호가 무엇인지 알 수 없었음)
  const hs = await heads(page).allInnerTexts(), cell = (h: string) => row(page, "가상외가").locator("td").nth(hs.findIndex((x) => x.trim().startsWith(h)));
  await expect(cell("생기부 점수")).toHaveText(/^\d+(\.\d)?점$/);
  await expect(cell("동점일 때 보는 성적")).toHaveText(/^([A-E]|미정)(-([A-E]|미정)){3}$/);
  await expect(page.getByTestId("adm-score-note")).toContainText("160점 만점");
  await expect(chips.getByRole("button")).toHaveText([/^전체3$/, /^진단 끝\d+$/, /^진단할 학생\d+$/, /^주의\d+$/, /^지원학교 미정\d+$/]);
  // 줄 끝 '생기부 원본' 칸(원본 있으면 글 링크, 없으면 '-' — 한 칸에 한 종류, 총괄 msg_c95a9ad83beb 2)
  await expect.poll(() => heads(page).allInnerTexts()).toEqual(expect.arrayContaining(["학생", "생기부 원본"]));
  expect((await heads(page).allInnerTexts()).slice(0, 3), "앞 세 칸 = 학생 · 학교 · 학급(입시 네 목록 같음, 항목 117 점검 1 — 이름 → 센터 → 학교 → 학년(학급))").toEqual(["학생", "학교", "학급"]);
  await expect(page.locator(".head").getByRole("button", { name: "공통면접질문" }), "공통면접질문 단추는 면접 목록에만").toHaveCount(0);
  await widths(page, "생기부", "02_생기부");
  await view(page, "면접");
  await expect.poll(() => heads(page).allInnerTexts()).toEqual(expect.arrayContaining(["학급", "담당 선생님", "공통과제 답", "공통과제 보기"]));
  await widths(page, "면접", "03_면접");
  await view(page, "자소서");
  await widths(page, "자소서", "04_자소서");
  // 위 띠 [생기부]·[자소서]·[면접](항목 117): 그 메뉴의 첫 목록 · 제목 = 왼쪽에서 켜진 줄 이름 · 표 보기 줄 없음
  const nav = page.locator("nav[aria-label='입시 화면']");
  for (const [m, t, h] of [["생기부", "생기부 진단", "생기부 점수"], ["자소서", "자소서", "자소서 상태"], ["면접", "예상질문·답", "공통과제 답"]]) {
    await view(page, m);
    await expect(page.getByRole("heading", { name: t, exact: true })).toBeVisible();
    await expect(nav.locator("a.on, a[aria-current=page]")).toHaveText(t);
    await expect(page.getByRole("tablist", { name: "표 보기" })).toHaveCount(0);
    expect(await heads(page).allInnerTexts(), `${m}: 그 일의 칸`).toContain(h);
    await expect(rows(page)).toHaveCount(3);
  }
  await widths(page, "왼쪽 면접", "04b_왼쪽_면접");
});

// 기능 지도 427 · 403: 작업공간 B [문자 복사](머리말 · 추가 안내는 B 설정 글) · 자소서 [체크리스트] 탭(배제 사항 0점 위험 먼저 · 범주마다 표 · 완료/보완/위기)
test("작업공간 B 문자 복사 · 자소서 체크리스트 탭(입력)", async ({ page }) => {
  await db`insert into core.settings (key, value) values ('admission_sms_head_yonsei', ${db.json("가상 B 머리말")}), ('admission_sms_notice_yonsei', ${db.json("가상 B 추가 안내")})
    on conflict (key) do update set value = excluded.value`;
  const CK = { exclusions: { items: [{ level: "감점 위험", sentence: "가상 감점 문장", reason: "가상 까닭 둘" }, { level: "0점 위험", sentence: "가상 영점 문장", reason: "가상 까닭 하나" }] },
    checklist: [{ category: "가상 범주 하나", item: "가상 항목 가", status: "완료", feedback: "가상 확인 가" }, { category: "가상 범주 하나", item: "가상 항목 나", status: "보완 필요", feedback: "가상 확인 나" },
      { category: "가상 범주 둘", item: "가상 항목 다", status: "위기", feedback: "가상 확인 다" }], summary: "가상 총평" };
  await db`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model) values (${S.tF1}, 'checklist', ${SCH1}, '가상 지원 동기', ${JSON.stringify(CK)}, 'test-model')`;
  try {
    await page.addInitScript(() => {
      const w = window as unknown as { __copied: string[] }; w.__copied = [];
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (t: string) => { w.__copied.push(t); return Promise.resolve(); } } });
    });
    await open(page, "ys-ed@test.kr");
    await view(page, "지원 결과");
    await rows(page).filter({ hasText: "가상외가" }).getByRole("button", { name: /가상외가.*문자에 붙일 글 복사/ }).click();
    await expect(page.locator(".toast").last()).toContainText("문자 글과 링크를 복사했습니다.");
    const sms = (await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).at(-1) ?? "";
    expect(sms.startsWith("[가상 B 머리말]\n\n외고·국제고 합격을 위한 개별 관리 링크를 보내드립니다."), sms.slice(0, 80)).toBe(true);
    expect(sms).toContain("가상 B 추가 안내\n* 모바일");
    expect(sms).toMatch(/가상외가 학생의 링크\n\n링크 주소 - .+\?student=[A-Za-z0-9_-]{24}\n/);
    // 체크리스트 탭
    await page.goto(`/#/${WS}/essay/${S.F1}/${S.tF1}`);
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    const side = page.locator(".ps-chk"); // 폭 1200 부터는 왼쪽 칸에 늘 보임
    const ex = side.locator(".ck-ex");
    await expect(ex).toContainText("쓰면 안 되는 내용이 있습니다. 아래 문장을 고치거나 빼세요.");
    await expect(ex, "그림 글자 없음(원장님 12-18)").not.toContainText(/\p{Extended_Pictographic}/u);
    await expect(ex.locator(".chip")).toHaveText(["0점 위험 1", "감점 위험 1"]);
    await expect(ex.locator("li")).toHaveText(["가상 영점 문장 — 가상 까닭 하나", "가상 감점 문장 — 가상 까닭 둘"]);
    await expect(side.getByRole("table", { name: "가상 범주 하나 점검" }).locator(".ck-st")).toHaveText(["완료", "더 다듬을 것"]);
    await expect(side.getByRole("table", { name: "가상 범주 둘 점검" }).locator(".ck-st")).toHaveText(["꼭 고칠 것"]);
    await expect(side).toContainText("총평 가상 총평");
    await shot(page, "20_B_체크리스트");
    await prShot(page, 920, "check-strip");
    expect((await side.locator(".ck-grid").first().locator(":scope>*").evaluateAll((xs) => xs.map((x) => getComputedStyle(x).borderRightWidth))).slice(0, 6), "칸 사이 세로 선").toEqual(["1px", "1px", "0px", "1px", "1px", "0px"]);
    expect(await side.locator(".ck-grid").first().evaluate((g) => { const [a, b] = [...g.children].map((x) => x.getBoundingClientRect()); return Math.abs(b.left - a.right) < 1; }), "가로 선이 칸 사이에서 끊기지 않음").toBe(true);
    await prShot(page, 920, "check-grid");
  } finally {
    await db`delete from core.settings where key in ('admission_sms_head_yonsei', 'admission_sms_notice_yonsei')`;
    await db`delete from admission.ai_results where track_id = ${S.tF1} and kind = 'checklist' and model = 'test-model'`;
  }
});

test("지원학교 바꾸기: [입시 정보] 창에서 학교를 바꾸면 확인 창 · 취소하면 저장 안 됨", async ({ page, request }) => {
  await open(page, "ys-ed@test.kr");
  await view(page, "지원 결과");
  await row(page, "가상외다").getByRole("button", { name: "지원학교 · 담당" }).click();
  const d = dlg(page, "지원학교 · 담당");
  await expect(d).toBeVisible();
  await expect(d.getByTestId("tgt-add"), "학교를 더할 수 없는 분께는 누가 하는지").toHaveText("찾는 학교가 없으면 전체 센터를 맡은 입시 관리 권한이 있는 분께 자소서 설정에 학교를 추가해 달라고 요청하세요.");
  for (const w of [1707, 1280]) { await page.setViewportSize({ width: w, height: 897 }); await page.waitForFunction(() => !document.querySelector("dialog[open]")?.getAnimations().length); await shot(page, `05a_지원학교_창_입력_${w}`, false); } // 창이 다 뜬 뒤에
  await d.getByLabel("지원학교").selectOption(SCH1);
  await d.locator(".df .btn.pri").click();
  const c = dlg(page, "지원학교 바꾸기");
  await expect(c).toContainText(`'${SCH2}'에서 '${SCH1}'`);
  await shot(page, "05_지원학교_바꾸기_확인", false);
  await c.getByRole("button", { name: "취소" }).click();
  await expect(dlg(page, "지원학교 · 담당")).toBeVisible();
  expect(((await call(request, "admList", {}, S.ad)).rows as J[]).find((r) => r.track_id === S.tF3).target_school, "취소하면 그대로").toBe(SCH2);
});

test("지원학교 미정 4가지 막음: 자소서 AI 도움받기·체크리스트 · 자소서 기반 예상질문 · 학생 최종 제출 (쓰기·저장은 됨)", async ({ page, browser }) => {
  // 학생 메모(기능 지도 473): 학생이 쓴 메모가 작업공간 B 편집창 오른쪽에도 읽기만으로 보임(학생 쓰기 흐름은 adm_stulink_walk)
  await db`insert into admission.profiles (track_id, student_memo, created_by, updated_by) values (${S.tF2}, ${"가상 B 학생 메모"}, 'student', 'student')
    on conflict (track_id) do update set student_memo = excluded.student_memo`;
  await open(page, "ys-ed@test.kr", `/#/${WS}/essay/${S.F2}/${S.tF2}`);
  await expect(page.getByLabel("학생 메모", { exact: true })).toContainText("가상 B 학생 메모");
  await expect(page.getByLabel("학생 메모", { exact: true }).getByRole("textbox")).toHaveCount(0);
  await expect(page.locator(".head .chip", { hasText: "지원학교 미정" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "최종 제출·AI 의견 받기·AI 점검·자소서로 만드는 예상질문은 지원학교를 정한 뒤" })).toBeVisible();
  for (const b of await page.getByRole("button", { name: /AI 의견 받기|AI로 빠진 것 점검하기/ }).all()) await expect(b).toBeDisabled();
  await widths(page, "자소서 편집(미정)", "06_자소서_미정");
  await page.goto(`/#/${WS}/interview/${S.F2}/${S.tF2}`);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByRole("status").filter({ hasText: "지원학교가 미정입니다. 지원·합격 › 지원 결과 표의 [고치기]에서 정해 주세요." })).toBeVisible();
  await expect(page.locator(".head .chip", { hasText: "지원학교 미정" }), "작업공간 A 와 같은 칩 — 미지정·빨강 아님").toBeVisible();
  await expect(page.locator(".head").getByText("미지정")).toHaveCount(0);
  await widths(page, "예상질문(미정)", "07_예상질문_미정");
  const p2 = await browser.newPage();
  await openStu(p2, S.LF2);
  await p2.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  await expect(p2.getByText("최종 제출")).toBeVisible();
  await expect(p2.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" })).toHaveCount(0);
  await expect(p2.getByRole("button", { name: "저장", exact: true })).toBeVisible();
  await widths(p2, "학생 자소서(미정)", "08_학생_자소서_미정");
  await p2.close();
});

test("160점 근거 카드 4장: 열람은 근거 문장만 · 관리는 점수/배점 · 점수에 드는 학기 안내", async ({ page, browser }) => {
  await open(page, "ys-vw@test.kr", `/#/${WS}/record/${S.F1}`);
  await expect(page.getByLabel("지금 점수")).toContainText("160점 만점 · 2~3학년 네 학기 성적"); // 긴 안내 띠 대신 점수 옆 한 마디(항목 170)
  await rosterOneLine(page);
  const cards = page.getByLabel("점수 근거 카드").locator(".fo-card");
  await expect(cards).toHaveCount(4);
  await expect(page.getByLabel("점수 근거 카드"), "열람: 점수/배점 없음").not.toContainText(/\/ \d+점/);
  // 그림 글자(돋보기·경광등·체크)는 화면에 그릴 때 뗌 — 저장된 글은 그대로(항목 170 · 총괄 msg_94d32029c18d)
  await expect(page.locator(".content"), "생기부 탭에 그림 글자 없음").not.toContainText(/\p{Extended_Pictographic}/u);
  await expect(page.getByLabel("점수 넣기")).toHaveCount(0);
  await expect(page.locator("[data-act=basis-tel]"), "열람: 학생 연락처 없음").toHaveCount(0);
  await widths(page, "160점(열람)", "09_160점_열람");
  await db`update people.students set student_phone = '010-0000-7777' where id = ${S.F1}`;
  const p2 = await browser.newPage();
  await open(p2, "ys-ad@test.kr", `/#/${WS}/record/${S.F1}`);
  await expect(p2.getByLabel("점수 근거 카드").locator(".fo-card")).toHaveCount(4);
  // 옛 외고 점수 근거 창 머리의 학생 연락처(입력 이상). 인쇄에는 나오지 않음
  const tel = p2.getByLabel("지금 점수").locator("[data-act=basis-tel]");
  await expect(tel).toHaveText("연락처: 010-0000-7777");
  await p2.emulateMedia({ media: "print" }); await expect(tel).toBeHidden(); await p2.emulateMedia({ media: null });
  await p2.setViewportSize({ width: 1707, height: 897 }); await shot(p2, "10b_점수근거_연락처_1707", false);
  await p2.setViewportSize({ width: 1360, height: 860 });
  await expect(p2.getByLabel("점수 근거 카드"), "관리: 점수/배점").toContainText(/\/ \d+점/);
  // 동점자 카드(3학년 1학기 국어 B): '컷오프' 대신 쉬운 말
  const tie = p2.locator("[data-card=tie_breaker]");
  await expect(tie.locator("h3 .chip")).toHaveText("동점이면 밀릴 수 있음");
  await expect(tie.locator("li .chip")).toHaveText("동점일 때 불리한 요인");
  await expect(tie).toContainText("점수가 같은 학생이 있으면 밀릴 수 있습니다.");
  await expect(tie).not.toContainText("컷오프");
  await tie.scrollIntoViewIfNeeded(); await prPhoto(p2, 923, "tie-card");
  await expect(p2.getByLabel("점수 넣기")).toBeVisible();
  await expect(p2.locator(".head .btn.pri")).toHaveText("점수 저장");
  // 점수 넣기 표: 칸 이름은 점수 근거 카드와 같은 글 · 빈 값은 '미정' · 네 학기 칸 같은 폭 · 표가 카드 밖으로 넘치지 않음(항목 170 B8)
  const form = p2.getByLabel("점수 넣기");
  await expect(form.locator("thead th")).toHaveText(["과목", "2학년 1학기", "2학년 2학기", "3학년 1학기", "3학년 2학기"]);
  await expect(form.getByLabel("영어 3학년 2학기").locator("option").first()).toHaveText("미정");
  const gw = await form.locator("table.fo-grade").evaluate((t) => ({ cols: [...t.querySelectorAll("thead th")].slice(1).map((h) => Math.round(h.getBoundingClientRect().width)), over: t.parentElement!.scrollWidth - t.parentElement!.clientWidth }));
  expect(Math.max(...gw.cols) - Math.min(...gw.cols), `네 학기 칸 폭 ${gw.cols.join(",")}`).toBeLessThanOrEqual(1);
  expect(Math.min(...gw.cols), "학기 칸이 고르기(76px)보다 좁지 않음").toBeGreaterThanOrEqual(76);
  expect(gw.over, "점수 넣기 표 넘침").toBeLessThanOrEqual(0);
  await expect(form.getByRole("textbox", { name: "총평", exact: true })).toBeVisible();
  await widths(p2, "160점(관리)", "10_160점_관리");
  await p2.close();
  await db`update people.students set student_phone = '' where id = ${S.F1}`;
});

test("생기부 PDF(7-D): 입력 = 업로드·원본 보기 · 관리 = 읽은 글 보기·AI 자동 채점 → 점수·이력·채점 입력 새로 읽음 (작업·저장소는 가짜 응답)", async ({ page, browser }) => {
  test.setTimeout(120_000); // 네 너비 검사 두 번 + 작업 진행 확인(3초 주기)
  // AI 키(시험 DB 만, 끝에 지움)와 읽은 가상 생기부 한 줄(학생 가상외다)
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(addPromptsSql(WS, PROMPTS_B)); // AI 잠금을 푸는 지어낸 지시문(끝에 지움)
  // 진단 최소(100자, 서버 FO_MIN_TEXT)를 넘는 길이 — 짧으면 [진단] 대신 까닭이 보인다(admission_shorttext.spec.ts)
  const TXT = "가상 읽은 글(가상외다 가상중): 2학년 영어 A, 3학년 1학기 국어 B 가 적힌 가상의 생활기록부 글자입니다. 가상 세특·창체·행특 문장이 여러 줄 이어지는 가상의 생활기록부 본문입니다. 가상 끝 줄.";
  const [f] = await db`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by)
    values (${S.F3}, 'ALL', ${S.F3 + "/1_ALL_e2e.pdf"}, '[생기부] 가상외다 가상중 전 학기.pdf', 123456, ${TXT}, now(), 'ys-ed@test.kr') returning id::int as id`;
  try {
    // ── 입력: 업로드 · 원본 보기 (읽은 글 보기·AI 채점 단추 없음)
    const seen: string[] = [];
    await open(page, "ys-ed@test.kr", `/#/${WS}/record/${S.F3}`);
    const card = page.getByLabel("올린 생기부");
    await expect(card).toContainText("[생기부] 가상외다 가상중 전 학기.pdf");
    await prPhoto(page, 898, "record-files-b");
    await expect(card.getByRole("button", { name: "진단", exact: true })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "읽은 글 보기" })).toHaveCount(0);
    await page.route(`${WEB}/__fake_store/**`, (r: Route) => { seen.push(`${r.request().method()} ${r.request().headers()["content-type"] ?? ""}`.trim()); return r.fulfill({ status: 200, contentType: "application/pdf", body: "%PDF-1.4 가상" }); });
    await page.route(API, async (r: Route) => {
      const b = r.request().postDataJSON() as J;
      if (b.action === "admUploadUrl") { seen.push(`url ${b.stage} ${b.diagnose}`); return r.fulfill({ json: { ok: true, path: `${S.F3}/9_ALL_test.pdf`, url: `${WEB}/__fake_store/upload` } }); }
      if (b.action === "admRecordAdd") { seen.push(`add ${b.path}`); return r.fulfill({ json: { ok: true, record_file_id: 999, job_id: "00000000-0000-4000-8000-000000000071" } }); }
      if (b.action === "admRecordUrl") { seen.push(`view ${b.record_file_id}`); return r.fulfill({ json: { ok: true, url: `${WEB}/__fake_store/view.pdf`, seconds: 600, file_name: "가상.pdf" } }); }
      if (b.action === "admJobGet") {
        const now = new Date().toISOString();
        return r.fulfill({ json: { ok: true, job: { id: b.job_id, kind: "record_parse", status: "done", step: 1, steps: 1, message: "PDF 읽기를 마쳤습니다.", error: null, result: { record_file_id: 999 }, created_at: now, started_at: now, finished_at: now, now } } });
      }
      return r.continue();
    });
    await card.getByRole("button", { name: "생기부 다시 올리기", exact: true }).click();
    const box = page.getByLabel("생기부 올리기");
    await expect(box.getByLabel("반영 학기"), "작업공간 B 는 학기 고르기 없음").toHaveCount(0);
    await box.getByRole("button", { name: "올리기", exact: true }).click();
    await expect(box.getByRole("alert")).toHaveText("PDF 파일을 고르세요.");
    // 한도 20MB(옛 외고 사이트와 같음): 넘으면 지금 크기를 알리고 올리지 않음
    await box.getByLabel("생기부 PDF").setInputFiles({ name: "가상 큰 파일.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(20 * 1024 * 1024 + 1) });
    await expect(box, "이름 옆 크기도 안내와 같은 수").toContainText("가상 큰 파일.pdf (20.1MB)");
    await box.getByRole("button", { name: "올리기", exact: true }).click();
    await expect(box.getByRole("alert")).toHaveText("파일이 20MB를 넘습니다(지금 20.1MB). 용량을 줄여 주세요.");
    for (const [width, height] of [[1280, 800], [1707, 897]]) { await page.setViewportSize({ width, height }); await shot(page, `26b_생기부PDF_20MB넘음_${width}`, false); }
    await box.getByLabel("생기부 PDF").setInputFiles({ name: "가상.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 가상") });
    await expect(page.locator(".content .btn.pri"), "주 단추는 화면에 1개 이하").toHaveCount(0);
    await widths(page, "생기부 올리기(입력)", "26_생기부PDF_업로드");
    await box.getByRole("button", { name: "올리기", exact: true }).click();
    await expect(page.getByLabel("작업 진행")).toContainText("PDF 읽기를 마쳤습니다.");
    expect(seen).toEqual(["url ALL false", "PUT application/pdf", `add ${S.F3}/9_ALL_test.pdf`]);
    const [pop] = await Promise.all([page.waitForEvent("popup"), page.getByLabel("올린 생기부").getByRole("button", { name: "원본 보기" }).click()]);
    await expect.poll(() => pop.url()).toContain("/__fake_store/view.pdf");
    expect(seen).toContain(`view ${f.id}`);
    await pop.close();

    // ── 관리: 읽은 글 보기(진짜 서버) · AI 자동 채점(작업은 가짜 — 끝날 때 채점 한 줄을 넣고 '끝남'을 돌려줌)
    const p2 = await browser.newPage();
    await open(p2, "ys-ad@test.kr", `/#/${WS}/record/${S.F3}`);
    const c2 = p2.getByLabel("올린 생기부");
    await c2.getByRole("button", { name: "읽은 글 보기" }).click();
    const d = p2.getByRole("dialog");
    await expect(d).toContainText("읽은 글 — [생기부] 가상외다 가상중 전 학기.pdf");
    await expect(d).toContainText(TXT);
    await p2.keyboard.press("Escape");
    await expect(p2.getByLabel("지금 점수")).toContainText("아직 점수 기록이 없습니다");
    let ticks = 0, did = 0;
    const started: string[] = [];
    await p2.route(API, async (r: Route) => {
      const b = r.request().postDataJSON() as J;
      if (b.action === "admDiagStart") { started.push(`${b.record_file_id} ${b.diagnose}`); return r.fulfill({ json: { ok: true, job_id: "00000000-0000-4000-8000-000000000072" } }); }
      if (b.action === "admJobGet") {
        const now = new Date().toISOString(), st = new Date(Date.now() - 20_000).toISOString();
        if (++ticks < 2) return r.fulfill({ json: { ok: true, job: { id: b.job_id, kind: "record_fo", status: "running", step: 0, steps: 1, message: "AI가 성적·출결을 뽑고 160점을 계산하는 중…", error: null, result: null, created_at: st, started_at: st, finished_at: null, now } } });
        if (!did) {
          did = (await call(p2.request, "admForeignSave", { student_id: S.F3, record_file_id: f.id, basis: { englishGrades: { "2-1": "A", "2-2": "B", "3-1": "A" }, koreanGrades: { "3-1": "A" }, socialGrades: { "3-1": "A" }, attendance: {}, schoolViolence: "" }, report: "가상 사정관 총평" }, S.ad)).id;
          await db`update admission.diagnoses set model = 'test-model' where id = ${did}`;
        }
        return r.fulfill({ json: { ok: true, job: { id: b.job_id, kind: "record_fo", status: "done", step: 1, steps: 1, message: "진단을 마쳤습니다: 생기부 점수 156점 · 동점일 때 보는 성적 미정-미정-A-A", error: null, result: { record_file_id: f.id, diagnosis_id: did }, created_at: st, started_at: st, finished_at: now, now } } });
      }
      return r.continue();
    });
    await c2.getByRole("button", { name: "진단", exact: true }).click();
    await expect(p2.getByLabel("작업 진행")).toContainText("AI가 성적·출결을 뽑고 160점을 계산하는 중");
    await expect(c2.getByRole("button", { name: "진단", exact: true }), "채점 중에는 막음").toBeDisabled();
    await expect(p2.getByLabel("작업 진행")).toContainText("진단을 마쳤습니다", { timeout: 15_000 });
    expect(started).toEqual([`${f.id} true`]);
    await expect(p2.getByLabel("지금 점수")).toContainText("156점", { timeout: 10_000 });
    await expect(p2.getByLabel("점수 기록")).toContainText("AI");
    await expect(p2.getByLabel("점수 넣기").getByLabel("영어 2학년 2학기"), "점수 넣기 칸도 새 진단 값").toHaveValue("B");
    await expect(p2.getByRole("textbox", { name: "총평", exact: true })).toHaveValue("가상 사정관 총평");
    await expect(p2.locator(".btn.pri")).toHaveText(["점수 저장"]);
    await widths(p2, "생기부 PDF·AI 채점(관리)", "27_생기부PDF_AI채점");
    await p2.close();
  } finally {
    await db`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
    sql(dropPromptsSql(WS, PROMPTS_B));
  }
});

// #170·#174 검수: 작업공간 B 생기부 목록 줄 단추를 실제로 누름 — [생기부 올리기] 창 · [진단하기](관리, 작업은 가짜) → 학생 화면에서 진행 · [생기부 보기] 큰 창(저장소는 가짜)
test("작업공간 B 생기부 목록 줄 단추: [생기부 올리기] 창 · [진단하기] → 학생 화면 · [생기부 원본] 글 링크 → 큰 창", async ({ page }) => {
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(addPromptsSql(WS, PROMPTS_B)); // AI 잠금을 푸는 지어낸 지시문(끝에 지움)
  try {
    await open(page, "ys-ad@test.kr");
    // 가상외나: 채점 기록·올린 파일 없음 → [생기부 올리기](주 단추 색 없음) · 원본 칸 '-'
    const b = row(page, "가상외나");
    await expect(b.locator('[data-act="record-diag"]')).toHaveCount(0);
    await expect(b.locator('[data-act="record-file"]')).toHaveCount(0);
    await expect(b.locator('[data-act="record-up"]')).not.toHaveClass(/\bpri\b/);
    await b.locator('[data-act="record-up"]').click();
    const up = page.getByRole("dialog", { name: "가상외나 생기부 올리기" });
    await expect(up).toBeVisible();
    await expect(up.getByLabel("반영 학기"), "작업공간 B 는 학기 고르기 없음").toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(up).toHaveCount(0);
    // 읽은 가상 파일 하나를 넣고 목록을 새로 → [진단하기] · [생기부 원본] 링크(다시 올리기는 학생 화면 [생기부] 탭에만)
    const [f] = await db`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by)
      values (${S.F2}, 'ALL', ${S.F2 + "/1_ALL_e2e.pdf"}, '[생기부] 가상외나 목록 단추.pdf', 1234, ${"가상외나 가상중 읽은 글 ".repeat(15)}, now(), 'ys-ad@test.kr') returning id::int as id`;
    const started: string[] = [];
    const pdf = `${WEB}/__fake_pdf/fo.pdf`;
    // 가상 2쪽 PDF. 틀 안 보이기를 막는 머리·내려받기 머리를 붙여도(브라우저 PDF 보기 <object> 는 대체 글만 보이던 경우) 창 안에 그려져야 한다(#169 일 2)
    await page.route(`${WEB}/__fake_pdf/**`, (r: Route) => r.fulfill({ status: 200, contentType: "application/pdf", body: fakePdf(2),
      headers: { "x-frame-options": "DENY", "content-disposition": "attachment", "access-control-allow-origin": "*" } }));
    await page.route(API, async (r: Route) => {
      const q = r.request().postDataJSON() as J;
      if (q.action === "admDiagStart") { started.push(`${q.record_file_id} ${q.diagnose}`); return r.fulfill({ json: { ok: true, job_id: "00000000-0000-4000-8000-000000000081" } }); }
      if (q.action === "admJobGet") {
        const now = new Date().toISOString();
        return r.fulfill({ json: { ok: true, job: { id: q.job_id, kind: "record_fo", status: "running", step: 0, steps: 1, message: "가상 진단 진행 중", error: null, result: null, created_at: now, started_at: now, finished_at: null, now } } });
      }
      if (q.action === "admRecordUrl") return r.fulfill({ json: { ok: true, url: q.download ? `${pdf}?download=1` : pdf, seconds: 600, file_name: "가상.pdf" } });
      return r.continue();
    });
    await page.reload();
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    await expect(b.locator('[data-act="record-diag"]')).toBeVisible();
    await expect(b.locator('[data-act="record-up"]')).toHaveCount(0);
    await expect(b.locator('[data-act="record-file"]')).toHaveClass(/\blnk\b/);
    // 원본 링크 → 큰 창: 원본을 창 안에 쪽마다 그림(pdf.js) · 대체 글 없음 · [새 창으로 열기]는 같은 주소 · 닫으면 목록 그대로
    await b.locator('[data-act="record-file"]').click();
    const big = page.getByRole("dialog", { name: "생기부 보기" });
    const doc = big.getByRole("document", { name: /생기부 원본$/ });
    await expect(doc).toHaveAttribute("aria-busy", "false", { timeout: 15_000 });
    await expect(doc.getByRole("img")).toHaveCount(2);
    await expect(doc.getByRole("img", { name: "1쪽 / 2쪽" })).toHaveAttribute("data-drawn", "1");
    await expect(big).not.toContainText("이 기기");
    await expect(big.getByRole("link", { name: "새 창으로 열기" })).toHaveAttribute("href", pdf);
    await widths(page, "생기부 보기 큰 창", "28_생기부보기_큰창");
    // [내려받기](옛 외고 사이트 미리 보기 창의 [다운로드])
    const [got] = await Promise.all([page.waitForEvent("download"), big.getByRole("button", { name: "내려받기", exact: true }).click()]);
    expect(got.url()).toBe(`${pdf}?download=1`);
    await expect(big, "받은 뒤에도 창은 그대로").toBeVisible();
    const was = page.viewportSize()!;
    await page.setViewportSize({ width: 1707, height: 897 });
    await shot(page, "28b_생기부보기_내려받기_1707", false);
    await page.setViewportSize(was);
    await page.keyboard.press("Escape");
    await expect(big).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`#/${WS}/record(\\?.*)?$`));
    // [진단하기]: 그 파일로 진단을 시작하고 학생 화면으로 감(진행 카드는 서버의 작업 줄을 읽어 보이는데 여기선 시작을 가짜로 받아 줄이 없음 — 진행 보기는 7-D 시험)
    const go = b.getByRole("button", { name: "진단하기" });
    await expect(go).not.toHaveClass(/\bpri\b/);
    await go.click();
    await expect(page.locator("#toasts")).toContainText("진단을 시작했습니다");
    await expect(page).toHaveURL(new RegExp(`#/${WS}/record/${S.F2}(\\?.*)?$`));
    expect(started).toEqual([`${f.id} true`]);
  } finally {
    await db`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
    sql(dropPromptsSql(WS, PROMPTS_B));
    await db`delete from admission.record_files where student_id = ${S.F2} and file_name = '[생기부] 가상외나 목록 단추.pdf'`; // 뒤 시험의 가상외나(원본 없음)를 그대로
  }
});

test("설정(관리): 생기부 설정에 400점 구간 없음 · 면접 설정의 공통과제 고쳐 저장 · 공통면접질문 더해 저장", async ({ page }) => {
  await open(page, "ys-ad@test.kr", `/#/${WS}/record/settings`);
  await expect(page.getByRole("heading", { name: "생기부 설정" })).toBeVisible();
  await expect(page.getByLabel("AI 지시문", { exact: true })).toBeVisible();
  await expect(page.getByText("400점")).toHaveCount(0);
  const li = page.getByLabel("다른 곳에 있는 설정").getByRole("listitem").filter({ hasText: "지원학교 고르기 목록" });
  await expect(li).toHaveText("지원학교 고르기 목록 → 찾는 학교가 없으면 자소서 설정에서 학교를 추가하세요.");
  for (const w of [1707, 1280]) { await page.setViewportSize({ width: w, height: 897 }); await shot(page, `11_다른곳설정_${w}`, false); }
  await widths(page, "생기부 설정", "11_설정_기본");
  await page.goto(`/#/${WS}/record/settings`); await li.getByRole("link", { name: "자소서 설정" }).click();
  await expect(page.getByRole("button", { name: "+ 학교 추가" }), "링크가 가는 화면에서 바로 추가").toBeVisible();
  await page.goto(`/#/${WS}/apply`); await row(page, "가상외다").getByRole("button", { name: "지원학교 · 담당" }).click();
  await expect(dlg(page, "지원학교 · 담당").getByTestId("tgt-add")).toHaveText("찾는 학교가 없으면 자소서 설정에서 학교를 추가하세요.");
  for (const w of [1707, 1280]) { await page.setViewportSize({ width: w, height: 897 }); await page.waitForFunction(() => !document.querySelector("dialog[open]")?.getAnimations().length); await shot(page, `05b_지원학교_창_관리_${w}`, false); }
  await dlg(page, "지원학교 · 담당").getByRole("button", { name: "닫기" }).first().click();
  // #163 검수: 작업공간 B 의 자소서 설정(학교별 문항·글자수)·지원·합격 설정(입시 전체 백업·문자 추가 안내)도 열린다(예전에는 B 기본 탭이 같이 보였음)
  await page.goto(`/#/${WS}/essay/settings`);
  await expect(page.getByRole("heading", { name: "자소서 설정" })).toBeVisible();
  await expect(page.locator('.card[aria-label$="별 자소서 문항 및 글자 수"]')).toBeVisible();
  await expect(page.locator(".phold"), "조언 자리 표시 안내는 생기부 설정에만").toHaveCount(0);
  await widths(page, "자소서 설정", "11b_설정_자소서");
  await page.goto(`/#/${WS}/apply/settings`);
  await expect(page.getByRole("heading", { name: "지원·합격 설정" })).toBeVisible();
  await expect(page.locator('.card[aria-label="엑셀로 내보내기"]')).toBeVisible();
  await expect(page.locator('.card[aria-label="학생에게 보낼 문자 글"]')).toBeVisible();
  await widths(page, "지원·합격 설정", "11c_설정_지원합격");
  await page.goto(`/#/${WS}/interview/settings`);
  const seg = page.getByRole("tablist", { name: "면접 설정 갈래" });
  // #163 검수 D1: 공통과제는 설정이 아니다 — 면접 왼쪽 '공통과제' 줄(항목 170 총괄 msg_a4987f725cdb: 설정의 옮긴 곳 안내 줄은 지움)
  await expect(seg.getByRole("tab")).toHaveText(["예상질문 지시문", "공통면접질문"]);
  await expect(page.getByRole("note").getByRole("link", { name: "공통과제" })).toHaveCount(0);
  await page.locator("nav[aria-label='입시 화면']").getByRole("link", { name: "공통과제" }).click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/interview/assign(\\?.*)?$`));
  await expect(page.getByRole("heading", { level: 1, name: "공통과제", exact: true })).toBeVisible();
  await expect(page.locator("nav[aria-label='입시 화면'] a.on")).toHaveText("공통과제");
  const asg = page.getByRole("main").getByLabel("공통과제", { exact: true }); // 왼쪽 줄 링크도 같은 이름
  await expect(asg.getByLabel("1번째 과제 내용")).toHaveValue("가상 과제 하나");
  await asg.getByRole("button", { name: "+ 과제 추가" }).click();
  await asg.getByLabel("2번째 과제 내용").fill("가상 과제 둘");
  await asg.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("공통과제를 저장했습니다");
  // 저장 성공은 알림 하나만(카드 안 '저장했습니다.' 없음) · 개수 줄은 학년도 없이 · 칸 이름표 · 내용 칸 처음 4줄(항목 170 B4)
  await expect(asg.getByRole("status"), "저장 성공은 알림 하나만").toHaveCount(0);
  await expect(asg).toContainText("과제 2개 / 20개");
  await expect(asg).not.toContainText("학년도 입시 · 과제");
  await expect(page.locator(".head"), "머리 칩(안내 글과 같은 말) 없음").not.toContainText("학생 답은 학생 한 명");
  await expect(asg.locator("label.fld > span", { hasText: "과제 이름" })).toHaveCount(2);
  expect(await asg.getByLabel("2번째 과제 내용").evaluate((t) => t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight)), "내용 칸 처음 높이 4줄 이상").toBeGreaterThanOrEqual(4);
  await expect.poll(async () => (await db`select label from admission.assignments where school_year = ${YR} order by sort`).map((r) => r.label)).toEqual(["공통과제 1", "공통과제 2"]);
  await widths(page, "면접 › 공통과제", "12_면접_공통과제");
  await page.goto(`/#/${WS}/interview/settings`);
  await seg.getByRole("tab", { name: "공통면접질문" }).click();
  const ciq = page.getByLabel("공통면접질문", { exact: true });
  await expect(ciq.getByLabel("1번째 질문", { exact: true })).toHaveValue("가상 공통 질문 하나");
  await ciq.getByRole("button", { name: "+ 1문항" }).click();
  await ciq.getByLabel("2번째 질문", { exact: true }).fill("가상 공통 질문 둘");
  await ciq.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.locator("#toasts")).toContainText("공통면접질문을 저장했습니다");
  await widths(page, "입시 설정(공통면접질문)", "13_설정_공통면접질문");
});

const guideOf = (page: Page) => {
  const g = dlg(page, "사용 안내"), task = (name: string) => g.getByRole("group", { name: /^이 메뉴/ }).getByRole("button", { name, exact: true });
  const show = async (menu: string) => { await page.goto(`/#/${WS}/${menu}`); await page.locator("header.top").getByRole("button", { name: "사용 안내" }).click(); await expect(g).toBeVisible(); };
  return { g, task, show };
};
test("사용 안내(관리): 작업공간 B 생기부 · 자소서 · 지원·합격의 [따라 하기] 걸음마다 그림", async ({ page }) => {
  const { g, task, show } = guideOf(page);
  await open(page, "ys-ad@test.kr", `/#/${WS}/home`);
  for (const [menu, name, steps, photo] of [["record", "생기부 점수 넣고 근거 보기", 4, "guide-record"], ["essay", "자소서 보고 첨삭하기", 5, "guide-essay"], ["apply", "지원학교·결과 넣고 링크·문자 보내기", 3, "guide-apply"]] as const) {
    await show(menu);
    await task(name).click();
    await expect(g.locator(".gd-step"), name).toHaveCount(steps);
    await expect(g.locator(".gd-step video"), `${name}: 걸음마다 그림`).toHaveCount(steps);
    await expect(g.locator(".gd-note"), name).toHaveCount(0);
    await expect.poll(() => g.locator(".gd-step video").first().evaluate((v: HTMLVideoElement) => v.readyState), `${name}: 첫 그림이 뜸`).toBeGreaterThanOrEqual(2);
    for (const w of [1707, 1280] as const) await prShot(page, 867, w === 1707 ? photo : `${photo}-1280`, w);
    await page.keyboard.press("Escape");
    await expect(g).toHaveCount(0);
  }
});
test("사용 안내(입력): 작업공간 B 자소서 걸음은 보이고 생기부 점수 넣기 걸음은 없음", async ({ page }) => {
  const { g, task, show } = guideOf(page);
  await open(page, "ys-ed@test.kr", `/#/${WS}/home`);
  await show("essay");
  await expect(task("자소서 보고 첨삭하기")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(g).toHaveCount(0);
  await show("record");
  await expect(g.getByRole("button", { name: "생기부 점수 넣고 근거 보기", exact: true }), "점수 넣기 걸음은 관리 권한만").toHaveCount(0);
});

test("공통면접질문 보기(입력): 면접 목록 머리 단추 → 보기 창", async ({ page }) => {
  await open(page, "ys-ed@test.kr", `/#/${WS}/interview`);
  await page.locator(".head").getByRole("button", { name: "공통면접질문" }).click();
  const d = dlg(page, "공통면접질문");
  await expect(d.getByLabel("지원학교"), "처음부터 '전체'(입시 둘러보기 117)").toHaveValue("전체");
  // 고르기 앞 이름표 · 학년도 글은 화면 조건 줄과 같은 꼴(항목 170 B4)
  await expect(d.locator("label > span")).toHaveText(["학년도", "지원학교"]);
  await expect(d.getByLabel("입시 학년도").locator("option:checked")).toHaveText(/^\d{4}학년도 입시$/);
  await expect(d).toContainText("가상 공통 질문 하나");
  await d.getByLabel("지원학교").selectOption(SCH1);
  await expect(d).toContainText("가상 공통 질문 둘");
  await expect(d.locator(".chip", { hasText: "모든 학교 질문" })).toHaveCount(2);
  await expect(d.getByRole("link", { name: "공통 질문 고치기" }), "고치기 링크는 관리만").toHaveCount(0);
  await clean(page, "공통면접질문 보기");
  await shot(page, "14_공통면접질문_보기", false);
});

test("공통면접질문 보기(관리): 보기 창의 [공통 질문 고치기] → 면접 설정 › 공통면접질문 갈래", async ({ page }) => {
  await open(page, "ys-ad@test.kr", `/#/${WS}/interview`);
  await page.locator(".head").getByRole("button", { name: "공통면접질문" }).click();
  const d = dlg(page, "공통면접질문");
  await d.getByLabel("지원학교").selectOption(SCH1);
  await expect(d).toContainText("가상 공통 질문 둘");
  await shot(page, "14b_공통면접질문_보기_관리", false);
  await d.getByRole("link", { name: "공통 질문 고치기" }).click();
  await expect(d).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#/${WS}/interview/settings(\\?.*)?$`));
  await expect(page.getByRole("tablist", { name: "면접 설정 갈래" }).getByRole("tab", { name: "공통면접질문" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("공통면접질문", { exact: true }).getByLabel("1번째 질문", { exact: true })).toHaveValue("가상 공통 질문 하나");
  await clean(page, "공통 질문 고치기 → 면접 설정");
});

test("모의면접 일정(입력): 날짜 추가 → 칸에 학생 고르면 저장 · 학교별 실제 면접일", async ({ page }) => {
  await open(page, "ys-ed@test.kr", `/#/${WS}/interview/mock`);
  await expect(page.getByRole("heading", { name: "모의면접 일정" })).toBeVisible();
  await page.locator(".head").getByRole("button", { name: "+ 날짜 추가" }).click();
  const d = dlg(page, "모의면접 날짜 추가");
  await d.getByLabel("날짜", { exact: true }).fill("2028-10-05");
  await d.getByLabel("시작", { exact: true }).fill("09:00");
  await d.getByLabel("끝", { exact: true }).fill("10:00");
  await d.getByLabel("면접관").fill("가상면접관1, 가상면접관2");
  await shot(page, "15_모의면접_날짜창", false);
  await d.getByRole("button", { name: "저장" }).click();
  await expect(d).toHaveCount(0);
  const cell = page.getByLabel(/09:00 가상면접관1 학생$/);
  await cell.selectOption({ label: `가상외가 · ${SCH1}` });
  await expect.poll(async () => (await db`select count(*)::int as n from admission.mock_interview_slots where student_id = ${S.F1}`)[0].n).toBe(1);
  await expect(page.getByLabel(/09:00 가상면접관1 차수$/)).toHaveValue("1");
  await expect(page.getByLabel("실제 면접일", { exact: true })).toContainText(SCH1);
  // 실제 면접일이 모의면접 날과 같으면(10/5) 확인 필요에 나옴
  // 날짜 칸(117 2절 표 21): 고른 날짜는 서버 확인 필요 셈이 읽는 'M/D' 글자로 저장
  await page.getByLabel(`${SCH1} 실제 면접일`).fill("2028-10-05");
  await page.getByLabel(`${SCH1} 실제 면접일`).blur();
  await expect(page.getByLabel("확인 필요")).toBeVisible();
  await expect.poll(async () => (await db`select actual_date from admission.mock_interview_schools where school_name = ${SCH1}`)[0]?.actual_date).toBe("10/5");
  // 날짜로 읽히지 않는 저장 글자는 칸 옆에 글자 그대로(지워지지 않음)
  await db`update admission.mock_interview_schools set actual_date = '10월 말', ver = ver + 1 where school_name = ${SCH1}`;
  await page.reload();
  await expect(page.getByLabel(`${SCH1} 실제 면접일`)).toHaveValue("");
  await expect(page.getByLabel("실제 면접일", { exact: true })).toContainText("저장된 글: 10월 말");
  await page.getByLabel(`${SCH1} 실제 면접일`).fill("2028-10-05");
  await page.getByLabel(`${SCH1} 실제 면접일`).blur();
  await expect(page.getByLabel("확인 필요")).toBeVisible();
  await expect.poll(async () => (await db`select actual_date from admission.mock_interview_schools where school_name = ${SCH1}`)[0]?.actual_date).toBe("10/5");
  // 키보드로 한 글자씩 치는 동안은 저장하지 않고(브라우저는 숫자마다 change 를 냄), 칸을 떠날 때 한 번만 저장(#216 검수 7)
  const f = page.getByLabel(`${SCH1} 실제 면접일`), box = page.getByLabel("실제 면접일", { exact: true });
  let saves = 0;
  const count = (r: { url(): string; postDataJSON(): unknown }) => { if (r.url() === API && (r.postDataJSON() as J | null)?.action === "admMockSchoolSave") saves++; };
  page.on("request", count);
  // 날짜 칸 구획 차례는 로캘을 따른다(한국어 연·월·일, 검사 서버 리눅스는 시험 로캘 ko-KR 이어도 월/일/연) — 시험이 차례에 기대지 않게
  //   첫 구획부터 ↑ 로 값의 어디가 바뀌는지 보고 ↓ 로 되돌려 차례를 알아낸 뒤, 월·일 구획으로 가서 친다(↑↓ 는 change 만 — 저장은 칸을 떠날 때)
  const first = () => f.click({ position: { x: 14, y: 12 } });
  await first();
  const yy = (await f.inputValue()).slice(0, 4); // 칸의 해 = 입시 학년도 앞 해(면접 보는 해) — 그대로 두고 월·일만 친다
  const order: string[] = [];
  for (let i = 0; i < 2; i++) {
    const a = await f.inputValue();
    await page.keyboard.press("ArrowUp");
    const b = await f.inputValue();
    await page.keyboard.press("ArrowDown");
    order.push(a.slice(0, 4) !== b.slice(0, 4) ? "y" : a.slice(5, 7) !== b.slice(5, 7) ? "m" : "d");
    if (i === 0) await page.keyboard.press("Tab");
  }
  order.push(["y", "m", "d"].find((k) => !order.includes(k))!);
  const seg = async (k: string, s: string) => { await first(); for (let i = 0; i < order.indexOf(k); i++) await page.keyboard.press("Tab"); await page.keyboard.type(s, { delay: 60 }); };
  await seg("m", "10");
  await seg("d", "18");
  await expect(f).toHaveValue(`${yy}-10-18`);
  await page.waitForTimeout(300);
  expect(saves, "치는 동안 저장 없음").toBe(0);
  await f.blur();
  await expect.poll(async () => (await db`select actual_date from admission.mock_interview_schools where school_name = ${SCH1}`)[0]?.actual_date).toBe("10/18");
  await page.waitForTimeout(500);
  expect(saves, "칸을 떠날 때 한 번").toBe(1);
  page.off("request", count);
  // 저장된 '10/18' = 날짜 칸에 그대로, '저장된 글' 줄 없음
  await page.reload();
  await expect(f).toHaveValue(`${yy}-10-18`);
  await expect(box).not.toContainText("저장된 글");
  // 그 달에 없는 날('9/31')은 날짜로 읽지 않고 글자 그대로(#216 검수 1)
  await db`update admission.mock_interview_schools set actual_date = '9/31', ver = ver + 1 where school_name = ${SCH1}`;
  await page.reload();
  await expect(f).toHaveValue("");
  await expect(box).toContainText("저장된 글: 9/31");
  // 뒤에 글이 붙은 값('10/18 오후 2시')은 날짜 칸 + 저장된 글 그대로 + 새로 저장하면 날짜만 남는다는 말(#216 검수 2)
  await db`update admission.mock_interview_schools set actual_date = '10/18 오후 2시', ver = ver + 1 where school_name = ${SCH1}`;
  await page.reload();
  await expect(f).toHaveValue(`${yy}-10-18`);
  await expect(box).toContainText("저장된 글: 10/18 오후 2시 — 날짜를 새로 저장하면 날짜만 남습니다");
  await shot(page, "16b_실제면접일_붙은글", false);
  // 손대지 않고 칸을 떠나면 저장하지 않음(붙은 글이 남음)
  await f.focus(); await f.blur();
  await page.waitForTimeout(500);
  expect((await db`select actual_date from admission.mock_interview_schools where school_name = ${SCH1}`)[0]?.actual_date).toBe("10/18 오후 2시");
  // 값을 바꾸면 칸 옆에 [저장](달력에서 고른 뒤 칸을 떠나지 않아도 저장할 수 있게) → 누르면 저장 한 번 · 단추 사라짐
  const sv = page.getByRole("button", { name: `${SCH1} 면접일 저장` });
  await expect(sv).toHaveCount(0);
  saves = 0;
  page.on("request", count);
  await f.fill(`${yy}-10-20`);
  await expect(sv).toBeVisible();
  await sv.click();
  await expect.poll(async () => (await db`select actual_date from admission.mock_interview_schools where school_name = ${SCH1}`)[0]?.actual_date).toBe("10/20");
  await expect(sv).toHaveCount(0);
  await f.blur();
  await page.waitForTimeout(500);
  expect(saves, "[저장] 한 번(칸을 떠나도 다시 보내지 않음)").toBe(1);
  page.off("request", count);
  await widths(page, "모의면접 일정", "16_모의면접");
});

/** 막기·풀기에 같은 함수를 써야 page.unroute 가 찾는다 */
const apiUrl = (u: URL) => u.href === API;
/** 저장 동작 하나만 막는다(500 또는 끊김). 다시 읽기 등 나머지 요청은 그대로 서버로 */
async function failOnly(page: Page, action: string, how: "500" | "abort") {
  await page.unroute(apiUrl);
  await page.route(apiUrl, (r: Route) => {
    if ((r.request().postDataJSON() as J)?.action !== action) return r.continue();
    return how === "500" ? r.fulfill({ status: 500, contentType: "text/plain", body: "" }) : r.abort();
  });
}

test("모의면접 일정 칸 저장 중 서버 오류(500)·연결 끊김: 오류 안내·[저장 안 됨] · 저장 안 됨 → 연결이 돌아오면 다시 골라 저장", async ({ page }) => {
  await open(page, "ys-ed@test.kr", `/#/${WS}/interview/mock`);
  const cell = page.getByLabel(/09:00 가상면접관2 학생$/);
  const pick = `가상외다 · ${SCH2}`;
  const saved = async () => (await db`select count(*)::int as n from admission.mock_interview_slots where student_id = ${S.F3}`)[0].n;
  const st = page.locator(".head .savest");
  const rounds = page.getByLabel(/ 차수$/);
  await expect(rounds, "앞 시험에서 넣은 칸 하나").toHaveCount(1);
  // ① 서버 오류(500, 본문 없음)
  await failOnly(page, "admMockSlotSave", "500");
  await cell.selectOption({ label: pick });
  await expect(page.locator("#toasts"), "오류 안내").toContainText("요청에 실패했습니다 (500)");
  await expect(st, "공용 저장 표시").toHaveText("저장 안 됨");
  await expect(page.getByRole("heading", { name: "모의면접 일정" }), "화면은 그대로(다시 읽기는 됨)").toBeVisible();
  await expect(rounds, "저장 안 된 칸에 차수 표시 없음").toHaveCount(1);
  expect(await saved()).toBe(0);
  // ② 연결 끊김(요청이 서버에 닿지 않음)
  await failOnly(page, "admMockSlotSave", "abort");
  await cell.selectOption({ label: pick });
  await expect(failShown(page).last(), "끊김 안내").toContainText("서버에 연결하지 못했습니다");
  await expect(st).toHaveText("저장 안 됨");
  await expect(rounds).toHaveCount(1);
  expect(await saved()).toBe(0);
  await clean(page, "모의면접 일정(끊김)");
  await shot(page, "16b_모의면접_끊김");
  // ③ 연결이 돌아오면 다시 골라 저장 → 저장됨·차수 표시·DB 반영
  await page.unroute(apiUrl);
  await cell.selectOption({ label: pick });
  await expect(st).toHaveText("저장됨");
  await expect(rounds).toHaveCount(2);
  await expect.poll(saved).toBe(1);
});

test("면접 › 공통과제 저장 중 서버 오류(500)·연결 끊김: 고친 글·'저장하지 않은' 안내 그대로 + 오류 안내 → 연결이 돌아오면 다시 저장", async ({ page }) => {
  const TXT = "가상 끊김 뒤에도 남아 있어야 하는 과제 내용";
  await open(page, "ys-ad@test.kr", `/#/${WS}/interview/assign`);
  const asg = page.getByLabel("공통과제", { exact: true });
  const box = asg.getByLabel("2번째 과제 내용");
  await expect(box).toHaveValue("가상 과제 둘");
  await box.fill(TXT);
  const btn = asg.getByRole("button", { name: "저장", exact: true });
  const saved = async () => (await db`select count(*)::int as n from admission.assignments where school_year = ${YR} and content = ${TXT}`)[0].n;
  // ① 서버 오류(500, 본문 없음)
  await failOnly(page, "admAsgSave", "500");
  await btn.click();
  await expect(asg.getByRole("alert"), "오류 안내").toContainText("요청에 실패했습니다 (500)");
  await expect(box, "고친 글은 칸에 그대로").toHaveValue(TXT);
  await expect(asg.getByText("저장하지 않은 고친 내용이 있습니다."), "아직 저장 안 된 표시").toBeVisible();
  await expect(btn, "다시 누를 수 있음").toBeEnabled();
  expect(await saved()).toBe(0);
  // ② 연결 끊김(요청이 서버에 닿지 않음)
  await failOnly(page, "admAsgSave", "abort");
  await btn.click();
  await expect(asg.getByRole("alert"), "끊김 안내").toContainText("서버에 연결하지 못했습니다");
  await expect(box, "끊긴 뒤에도 고친 글은 그대로").toHaveValue(TXT);
  await expect(asg.getByText("저장하지 않은 고친 내용이 있습니다.")).toBeVisible();
  expect(await saved()).toBe(0);
  await clean(page, "입시 설정 공통과제(끊김)");
  await shot(page, "12b_설정_공통과제_끊김");
  // ③ 연결이 돌아오면 다시 저장 → 저장 안내·DB 반영·'저장하지 않은' 안내 사라짐
  await page.unroute(apiUrl);
  await btn.click();
  await expect(page.locator("#toasts")).toContainText("공통과제를 저장했습니다");
  await expect.poll(saved).toBe(1);
  await expect(asg.getByText("저장하지 않은 고친 내용이 있습니다.")).toHaveCount(0);
});

// #163 확인 검수 N4: 공통과제도 공용 '떠날 때 묻기'(dialog.ts guardLeave) — 왼쪽 줄·뒤로 가기·로그아웃 모두 같은 물음, [버리고 옮기기]면 저장 안 됨
test("면접 › 공통과제: 고친 과제를 두고 옮기기·뒤로 가기·로그아웃은 먼저 물음", async ({ page }) => {
  await open(page, "ys-ad@test.kr", `/#/${WS}/interview`);
  await page.goto(`/#/${WS}/interview/assign`);
  const asg = page.getByLabel("공통과제", { exact: true });
  const box = asg.getByLabel("2번째 과제 내용");
  await expect(box).toBeVisible();
  const before = await box.inputValue();
  await box.fill("가상 옮기기 전 고친 과제");
  const dlg = page.getByRole("dialog");
  const nav = page.locator("nav[aria-label='입시 화면']");
  const stay = async () => {
    await expect(dlg).toContainText("저장하지 않은 공통과제가 있습니다.");
    await dlg.getByRole("button", { name: "머무르기" }).click();
    await expect(page).toHaveURL(new RegExp(`#/${WS}/interview/assign(\\?.*)?$`));
    await expect(box).toHaveValue("가상 옮기기 전 고친 과제");
  };
  await nav.getByRole("link", { name: "예상질문·답" }).click();
  await stay();
  await page.goBack();
  await stay();
  await page.getByRole("button", { name: "내 계정" }).click();
  await page.getByRole("button", { name: "로그아웃" }).click();
  await expect(page.getByRole("dialog", { name: "로그아웃할까요?" })).toContainText("로그아웃하면 고친 내용이 없어집니다.");
  await stay();
  await nav.getByRole("link", { name: "예상질문·답" }).click();
  await dlg.getByRole("button", { name: "버리고 옮기기" }).click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/interview(\\?.*)?$`));
  expect((await db`select count(*)::int as n from admission.assignments where content = ${"가상 옮기기 전 고친 과제"}`)[0].n).toBe(0);
  await page.goBack();
  await expect(box).toHaveValue(before);
});

// #170·#174 검수 L2: 저장 응답을 기다리는 동안 칸·학년도·단추를 막아, 그사이 친 글이 저장 뒤 서버 값으로 덮여 사라지지 않게
test("면접 › 공통과제: 저장 중에는 칸·학년도·단추가 막힘 · 끝나면 다시 풀림", async ({ page }) => {
  await open(page, "ys-ad@test.kr", `/#/${WS}/interview/assign`);
  const asg = page.getByLabel("공통과제", { exact: true });
  const box = asg.getByLabel("2번째 과제 내용");
  await expect(box).toBeVisible();
  await box.fill("가상 저장 중 막힘");
  await page.route(API, async (r: Route) => {
    if ((r.request().postDataJSON() as J | null)?.action === "admAsgSave") await new Promise((x) => setTimeout(x, 1500));
    await r.continue();
  });
  await asg.getByRole("button", { name: "저장", exact: true }).click();
  await expect(box).toHaveAttribute("readonly", "");
  await expect(asg.getByLabel("2번째 과제 이름")).toHaveAttribute("readonly", "");
  await expect(asg.getByRole("button", { name: "+ 과제 추가" })).toBeDisabled();
  await expect(asg.getByRole("button", { name: "2번째 과제 삭제" })).toBeDisabled();
  await expect(asg.getByRole("button", { name: "2번째 과제 위로 옮기기" })).toBeDisabled();
  await expect(page.locator("#toasts")).toContainText("공통과제를 저장했습니다", { timeout: 10_000 });
  await expect(box).not.toHaveAttribute("readonly");
  await expect(box).toHaveValue("가상 저장 중 막힘");
  await expect(asg.getByRole("button", { name: "+ 과제 추가" })).toBeEnabled();
  await page.unroute(API);
});

test("입학요강(입력): 기출 탭 없음 · 제목 '입학요강' · 사용안내도 작업공간 B 판", async ({ page, browser }) => {
  await open(page, "ys-ed@test.kr", `/#/${WS}/apply/materials`);
  await expect(page.getByRole("heading", { name: "입학요강" })).toBeVisible();
  await expect(page.getByText("기출", { exact: false })).toHaveCount(0);
  await expect(page.locator("nav[aria-label='입시 화면'] a")).toHaveText(["지원 결과", "입학요강"]); // 위 띠 [지원·합격] 왼쪽(항목 117)
  await widths(page, "입학요강", "17_입학요강");
  await page.goto(`/#/${WS}/record/guide`);
  await expect(page.locator(".loading")).toHaveCount(0);
  await expect(page.locator(".content")).toContainText("서류 전형");
  await expect(page.locator(".content")).not.toContainText("400점");
  // 자소서 안내(기능 지도 739) · 관리 안내는 관리만(470)
  await expect(page.locator(".content")).toContainText("자소서 고치기·첨삭·학생이 못 고치게 하기·최종 제출한 글 돌려주기는 영재학교·과학고와 같습니다. 외고·국제고 학교 문항은 띄어쓰기를 빼고 셉니다");
  await expect(page.locator(".content")).not.toContainText("5. 설정(관리");
  await widths(page, "사용안내", "18_사용안내");
  const ap = await browser.newPage(); // 관리 계정은 새 창에서(같은 창은 이미 로그인됨)
  await open(ap, "ys-ad@test.kr", `/#/${WS}/record/guide`);
  await expect(ap.locator(".content")).toContainText("5. 설정(관리, 메뉴마다 왼쪽 아래)");
  await expect(ap.locator(".content")).toContainText("면접 › 왼쪽 '공통과제'(관리)");
  await ap.close();
});

test("학생 링크: 메뉴 4개 · 공통과제 답 저장 · 생기부 기반 연습의 답 첨삭 읽기(iv_annot)", async ({ page }) => {
  await openStu(page, S.LF1);
  await expect(page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button")).toHaveText(["자소서", "과제 및 예상질문 연습", "입학요강", "사용안내"]);
  // 작업공간 B 는 센터 1곳뿐이라 센터명 줄 없음(원장님 확정 E-8 ①)
  await expect(page.getByLabel("내 자소서").locator("dt")).toHaveText(["현재 학교", "지원학교", "최종여부", "쓴 글자 수(모든 문항)", "자소서 보기", "쓰기"]);
  await widths(page, "학생 첫 화면", "19_학생_첫화면");
  await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "과제 및 예상질문 연습" }).click();
  await expect(page.getByRole("heading", { name: "과제 및 예상질문 연습" })).toBeVisible();
  const card = page.getByLabel("내 과제 및 예상질문 연습");
  await expect(card).toContainText("가상 담당");
  await widths(page, "학생 과제·예상질문", "20_학생_과제예상질문");
  await card.getByRole("button", { name: "연습하기" }).first().click();
  await expect(page.getByRole("heading", { name: /공통과제 연습/ })).toBeVisible();
  await page.getByLabel("공통과제 1 내 답").fill("가상 학생 공통과제 답");
  await page.getByRole("button", { name: "답 저장" }).click();
  await expect.poll(async () => (await db`select answer from admission.assignment_answers where track_id = ${S.tF1}`).map((r) => r.answer)).toContain("가상 학생 공통과제 답");
  await widths(page, "학생 공통과제", "21_학생_공통과제");
  // [인쇄] = 공용 종이 틀(출력물 둘러보기 12-17 결정 (가)): 과제 | 내 답 · 누구 것 · 만든 날 · 로고 없음
  await menuPaper(page, "공통과제"); // 브라우저 메뉴 인쇄(Ctrl+P)도 같은 종이
  await stuPaper(page, page.getByRole("button", { name: "인쇄", exact: true }), "공통과제", "가상외가", async (pp) => {
    await expect(pp.locator("tbody tr")).toHaveCount(2);
    await expect(pp).toContainText("가상 학생 공통과제 답");
  });
  await page.getByRole("button", { name: "← 닫기" }).click();
  await page.evaluate(() => dispatchEvent(new Event("beforeprint"))); // 연습 창을 닫은 첫 화면: 메뉴 인쇄는 화면 그대로(종이를 넣지 않음)
  await expect(page.locator("#paper-print")).toHaveCount(0);
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await page.getByLabel("내 과제 및 예상질문 연습").getByRole("button", { name: "연습하기" }).nth(1).click();
  await expect(page.getByText("첨삭 1").first()).toBeVisible();
  await widths(page, "학생 생기부 기반 연습", "22_학생_첨삭");
  await menuPaper(page, "생기부 예상 면접 질문");
  await stuPaper(page, page.getByRole("button", { name: "인쇄", exact: true }), "생기부 예상 면접 질문", "가상외가", async (pp) => {
    await expect(pp.locator("tbody tr")).toHaveCount(1);
    await expect(pp).toContainText("가상 외고 학생 답 하나");
  });
  await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "입학요강" }).click();
  await expect(page.getByText("기출")).toHaveCount(0);
  await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "사용안내" }).click();
  await expect(page.getByText("기출")).toHaveCount(0);
  await widths(page, "학생 사용안내", "23_학생_사용안내");
});

// 옛 외고 사이트 목록의 [생기부 생성] · [자소서 생성](script.js 998~1000 · 4694~4735)
test("작업공간 B 면접 목록 [질문 만들기](관리): 까닭이 있으면 알리고 멈춤 · 확인 창 → 만드는 중 → 끝나면 알림 · 입력 계정에는 없음", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const sent: J[] = [], KIND = "iq_record";
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(addPromptsSql(WS, [KIND]));
  const [f] = await db`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by)
    values (${S.F3}, 'ALL', ${S.F3 + "/1_ALL_iq.pdf"}, '가상.pdf', 1234, '가상 읽은 글(가상외다 가상중): 가상 생활기록부 글', now(), 'ys-ed@test.kr') returning id::int as id`;
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J;
    if (b.action !== "admIqAi") return r.fallback();
    sent.push(b);
    const [j] = await db`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, result, created_by, started_at, heartbeat_at)
      values (${WS}, 'admission', ${KIND}, ${db.json({ track_id: String(S.tF3), req: String(b.req) })}, 'running', 1, '생기부 예상질문 만드는 중…', ${db.json({ run: "e2e" })}, 'ys-ad@test.kr', now(), now()) returning id::text as id`;
    return r.fulfill({ json: { ok: true, job_id: j.id, again: false, running: false } });
  });
  try {
    await open(page, "ys-ad@test.kr", `/#/${WS}/interview`);
    const at = (n: string, k: string, act = "iq-make") => row(page, n).locator(`[data-act="${act}"][data-kind="${k}"]`), d = page.getByRole("dialog", { name: "생기부 예상질문 만들기" });
    // 생기부가 없는 학생 · 지원학교가 미정인 학생 · 이미 질문이 있는 칸
    await expect(at("가상외나", "record", "iq-need-rec")).toHaveText("생기부 필요");
    await at("가상외나", "ps").click();
    await expect(page.locator("#toasts")).toContainText("가상외나 · 지원학교가 미정입니다");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(at("가상외가", "record"), "이미 있으면 단추 대신 질문 수").toHaveCount(0);
    await at("가상외다", "record").click();
    await expect(d).toContainText("가상외다 학생 · 생기부 내용으로 AI 예상질문을 만듭니다(AI 요금이 듭니다).");
    await d.getByRole("button", { name: "취소" }).click();
    expect(sent, "취소하면 보내지 않음").toEqual([]);
    for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await clean(page, `면접 목록 질문 만들기 ${w}`); await shot(page, `24c_면접목록_질문만들기_${w}`, false); }
    const url = page.url();
    await at("가상외다", "record").click();
    await d.getByRole("button", { name: "만들기" }).click();
    await expect(row(page, "가상외다")).toContainText("만드는 중");
    expect(page.url(), "목록을 떠나지 않음").toBe(url);
    expect(sent.map((b) => [b.track_id, b.kind, b.redo, "basis" in b])).toEqual([[S.tF3, "record", false, false]]);
    await db`insert into admission.interviews (track_id, kind, questions_json) select ${S.tF3}, 'record', questions_json from admission.interviews where track_id = ${S.tF1} and kind = 'record'`;
    await db`update core.jobs set status = 'done', message = '끝', result = ${db.json({ count: 1 })}, finished_at = now() where kind = ${KIND} and target->>'track_id' = ${String(S.tF3)}`;
    await expect(page.locator("#toasts")).toContainText("가상외다 · 생기부 예상질문 1개를 만들었습니다", { timeout: 10_000 });
    await expect(at("가상외다", "record")).toHaveCount(0);
    await expect(row(page, "가상외다")).toContainText("질문 보기");
    const p2 = await browser.newPage();
    await open(p2, "ys-ed@test.kr", `/#/${WS}/interview`);
    await expect(row(p2, "가상외나")).toBeVisible();
    await expect(p2.locator("[data-act=iq-make],[data-act=iq-need-rec]"), "만들기는 관리만(옛 사이트와 같음)").toHaveCount(0);
    await p2.close();
  } finally {
    await db`delete from admission.interviews where track_id = ${S.tF3} and kind = 'record'`;
    await db`delete from core.jobs where kind = ${KIND} and target->>'track_id' = ${String(S.tF3)}`;
    await db`delete from admission.record_files where id = ${f.id}`;
    sql(dropPromptsSql(WS, [KIND]));
    sql("delete from core.settings where key in ('gemini_key', 'gemini_model')");
  }
});

test("선생님 예상질문 탭: 공통과제 답 카드 · 답 첨삭 공유(iv_annot)", async ({ page }) => {
  await open(page, "ys-vw@test.kr", `/#/${WS}/interview/${S.F1}/${S.tF1}`);
  // 예상질문 화면의 탭 줄 = 학생 한 명 화면의 탭 줄 그대로(항목 117 E9 — 열람은 학생 정보 탭도 볼 수 있는 계정)
  await expect(page.locator(".head .tabs a")).toHaveText(["학생 정보", "생기부", "자소서", "면접", "지원·합격"].map((x) => new RegExp(`^${x}`)));
  await expect(page.locator(".head .tabs a.on")).toHaveText(/^면접/);
  const c = page.getByLabel("공통과제 답");
  await expect(c).toContainText("1/2 답함");
  await c.locator("summary").click();
  await expect(c).toContainText("가상 학생 공통과제 답");
  // [공통과제 답 PDF로 저장](옛 외고 사이트 script.js 5716~5726): 학생 링크와 같은 표(과제 | 답) 한 장, 이름 '[공통과제] 이름.pdf'. 열람도 받음
  for (const [width, height] of [[1280, 800], [1707, 897]]) { await page.setViewportSize({ width, height }); await shot(page, `24b_선생님_공통과제답_${width}`, false); }
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), c.getByRole("button", { name: "공통과제 답 PDF로 저장" }).click()]);
  expect(dl.suggestedFilename()).toBe("[공통과제] 가상외가.pdf");
  await dl.saveAs(`${OUT}/공통과제_선생님.pdf`);
  await page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { name: /생기부로 만든/ }).click();
  await expect(page.getByLabel("첨삭 메모")).toContainText("가상 첨삭 메모");
  await widths(page, "선생님 예상질문", "24_선생님_예상질문");
});

test("학생 공통과제 답 저장 중 서버 오류(500)·연결 끊김: 쓰던 답·[저장 안 됨] 그대로 + 오류 안내 → 연결이 돌아오면 다시 저장", async ({ page }) => {
  const TXT = "가상 끊김 뒤에도 남아 있어야 하는 공통과제 답";
  await openStu(page, S.LF1);
  await page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name: "과제 및 예상질문 연습" }).click();
  await page.getByLabel("내 과제 및 예상질문 연습").getByRole("button", { name: "연습하기" }).first().click();
  await expect(page.getByRole("heading", { name: /공통과제 연습/ })).toBeVisible();
  const box = page.getByLabel("공통과제 2 내 답");
  await box.fill(TXT);
  const isApi = (u: URL) => u.href === API;
  const saved = async () => (await db`select count(*)::int as n from admission.assignment_answers where track_id = ${S.tF1} and answer = ${TXT}`)[0].n;
  const retry = page.getByRole("button", { name: "저장 안 됨, 눌러서 다시 시도" });
  // ① 서버 오류(500, 본문 없음)
  await page.route(isApi, (r) => r.fulfill({ status: 500, contentType: "text/plain", body: "" }));
  await page.getByRole("button", { name: "답 저장" }).click();
  await expect(page.locator("#toasts"), "오류 안내").toContainText("요청에 실패했습니다 (500)");
  await expect(retry, "공용 저장 표시: 저장 안 됨(다시 시도 단추)").toBeVisible();
  await expect(box, "쓰던 답은 칸에 그대로").toHaveValue(TXT);
  expect(await saved()).toBe(0);
  // ② 연결 끊김(요청이 서버에 닿지 않음)
  await page.unroute(isApi);
  await page.route(isApi, (r) => r.abort());
  await retry.click();
  await expect(failShown(page).last(), "끊김 안내").toContainText("서버에 연결하지 못했습니다");
  await expect(retry).toBeVisible();
  await expect(box, "끊긴 뒤에도 쓰던 답은 그대로").toHaveValue(TXT);
  await expect(page.getByLabel("공통과제 2", { exact: true }).locator(".chip", { hasText: "고침" }), "아직 저장 안 된 표시").toBeVisible();
  expect(await saved()).toBe(0);
  await clean(page, "학생 공통과제(끊김)");
  await shot(page, "21b_학생_공통과제_끊김");
  // ③ 연결이 돌아오면 [저장 안 됨]을 눌러 다시 저장 → 저장됨·DB 반영
  await page.unroute(isApi);
  await retry.click();
  await expect(page.locator(".ps-top .savest")).toHaveText("저장됨");
  await expect.poll(saved).toBe(1);
});

test("면접 목록에서 바로 열기(품질 E4): [답 확인]은 누른 칸의 종류(생기부 기반) 탭으로 · 공통과제 [답 보기]는 '공통과제 답'을 펼친 채", async ({ page }) => {
  await open(page, "ys-ed@test.kr", `/#/${WS}/interview`);
  await row(page, "가상외가").getByRole("link", { name: "답 확인" }).click();
  await expect(page.locator(".head .tabs a.on"), "요약 글('질문 1개')이 붙기 전에도 뒤에도 같은 탭").toHaveAttribute("data-tab", "interview");
  await expect(page.locator(".head .tabs a.on")).toHaveText(/^면접/);
  await expect(page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { selected: true }), "자소서 기반이 아니라 누른 칸의 종류").toContainText("생기부로 만든");
  await expect(page.getByLabel("공통과제 답").getByText("가상 학생 공통과제 답"), "그냥 열면 공통과제 답은 접힘").toBeHidden();
  await page.goto(`/#/${WS}/interview`);
  await row(page, "가상외가").getByRole("link", { name: "답 보기" }).click();
  await expect(page.getByLabel("공통과제 답").getByText("가상 학생 공통과제 답"), "[답 보기]로 오면 펼친 채").toBeVisible();
  await clean(page, "면접 탭([답 보기]로 열기)");
});

/** 큰 글씨(품질 E6): CSS 가 px 이라 브라우저 확대만 듣는다 → 150% 확대 = 1440px 화면이 960px 로 줄어든 배치(uiux.spec.ts 의 zoom150 과 같은 꼴) */
test("작업공간 B 150% 확대(960×600): 입시 화면마다 넘침·겹침 등 화면 기준 위반 0 + 사진", async ({ page }) => {
  test.setTimeout(120_000);
  // 화면마다 '자료가 다 그려졌다'는 표시(ready)를 먼저 기다린 뒤 검사한다(PR #143 검수 낮음 5 — 그리기 전 빈 화면을 검사하고 넘어가지 않게)
  const at = async (where: string, name: string, ready: Locator) => {
    await expect(ready, `150% ${where}: 내용이 그려짐`).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    await page.mouse.move(1, 1);
    await expect.poll(async () => (await audit(page)).findings.map((x) => `${x.rule} ${x.sig} ${x.sample}`), { message: `150% ${where}: 화면 기준 위반`, timeout: 5_000 }).toEqual([]);
    await shot(page, `90_150_${name}`);
  };
  await open(page, "ys-ad@test.kr");
  await page.setViewportSize({ width: 960, height: 600 });
  await at("생기부 진단", "학생현황", rows(page).nth(2));
  const screens: [string, string, string, Locator][] = [
    [`${S.F1}`, "생기부 진단", "생기부진단", page.getByLabel("점수 근거 카드").locator(".fo-card").nth(3)],
    [`${S.F1}/essay/${S.tF1}`, "자소서 편집창", "자소서", page.locator(".head .tabs a.on", { hasText: "자소서" })],
    [`${S.F1}/interview/${S.tF1}`, "면접 탭", "면접", page.getByRole("tablist", { name: "예상질문 종류", exact: true })],
    ["mock", "모의면접 일정", "모의면접", page.getByLabel("실제 면접일", { exact: true })],
    ["assign", "공통과제", "공통과제", page.getByLabel("1번째 과제 내용")],
    ["materials", "입학요강", "입학요강", page.getByLabel("입학요강 목록", { exact: true }).locator("table.t")], // 화면 제목 h1 "입학요강"과 업로드 카드 h2 "입학요강 업로드 (관리)"가 이름으로 둘 다 잡히고 불러오기 전에도 보인다 → 목록을 다 불러온 뒤에야 그려지는 표
    ["settings", "생기부 설정", "설정", page.getByLabel("AI 지시문", { exact: true })],
    ["guide", "사용 안내", "사용안내", page.locator(".content").getByText("서류 전형").first()],
  ];
  for (const [p, where, name, ready] of screens) {
    await page.goto(`/#/${WS}/record/${p}`);
    await at(where, name, ready);
  }
  await openStu(page, S.LF1);
  await at("학생 링크 첫 화면", "학생링크", page.getByRole("navigation", { name: "학생 메뉴", exact: true }));
  await page.setViewportSize({ width: 1360, height: 860 });
});

// 차례 4-2(작업공간 B): 학생 한 명 화면은 하나 — 입시 목록·학생 목록 어디서 열어도 같은 화면, 켜진 탭 = 위 띠 메뉴
test("작업공간 B 학생 한 명 화면은 하나: 생기부·자소서·지원·합격·학생 목록에서 열면 그 탭 · 위 띠·경로가 탭을 따름 · [← ○○ 목록]", async ({ page }) => {
  const topOn = page.locator(".top .menu a.on").first(), crumb = page.locator(".head .crumb"), back = page.locator(".side .s1 a.btn");
  const at = (menu: string) => expect(page).toHaveURL(new RegExp(`#/${WS}/${menu}/${S.F1}(\\?[^?]*)?$`));
  for (const [menu, top] of [["record", "생기부"], ["apply", "지원·합격"]] as const) {
    // 로그인은 처음 한 번(두 번째 open 은 이미 로그인된 화면이라 로그인 단추가 없음)
    if (menu === "record") await open(page, "ys-ad@test.kr", `/#/${WS}/${menu}?y=all`);
    else { await page.goto(`/#/${WS}/${menu}?y=all`); await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 }); }
    await rows(page).filter({ hasText: "가상외가" }).first().locator("td").first().click(); // 이름 칸(줄 안의 고르기 칸을 누르지 않게)
    await at(menu);
    await expect(topOn).toHaveText(top);
    await expect(crumb).toHaveText(top);
    await expect(page.locator(`.head .tabs a[data-tab=${menu}]`)).toHaveClass(/\bon\b/);
    await expect(back).toHaveText(`← ${top} 목록`);
    await expect(page.locator(".side nav.s2 .chip")).toHaveCount(0);
  }
  // 생기부 탭 = 160점 채점 본문(작업공간 B 는 점수 근거 고르기 없음)
  await page.locator(".head .tabs a[data-tab=record]").click();
  await at("record");
  await expect(page.getByLabel("지금 점수")).toBeVisible();
  await expect(page.getByRole("group", { name: "생기부 보기" })).toHaveCount(0);
  await expect(back).toHaveText("← 지원·합격 목록"); // 처음 연 목록 그대로
  // 학생 정보 탭 → 위 띠 '학생'
  await page.locator(".head .tabs a[data-tab=info]").click();
  await expect(page).toHaveURL(new RegExp(`#/${WS}/students/${S.F1}(\\?[^?]*)?$`));
  await expect(topOn).toHaveText("학생");
  await expect(crumb).toHaveText("학생");
  await shot(page, "26_하나로_학생정보탭");
});

test("학생 한 명 [입시] 탭: 지원학교·담당·학급 · 서류 전형·최종 합격 · 생기부 진단(160점 점수)", async ({ page }) => {
  // 옛 [입시] 주소는 [생기부] 탭으로 바꿔 적음(뼈대 확정 3절 — 입시 넷이 탭)
  await open(page, "ys-ad@test.kr", `/#/${WS}/students/${S.F1}/admission`);
  await expect(page).toHaveURL(new RegExp(`/record/${S.F1}(\\?[^?]*)?$`));
  await expect(page.locator(".head .tabs a")).toHaveText(["학생 정보", "생기부", "자소서", "면접", "지원·합격"].map((x) => new RegExp(`^${x}`)));
  // [생기부] 탭 = 입시 화면의 생기부 진단 본문(160점 채점 · 점수 근거 카드, 학생 화면은 사이트에 하나 — 차례 4-2)
  await expect(page.getByLabel("지금 점수")).toContainText("생기부 점수");
  const t = page.getByTestId("stu-adm-track");
  await page.locator(".head .tabs a[data-tab=apply]").click();
  await expect(page).toHaveURL(new RegExp(`/apply/${S.F1}(\\?[^?]*)?$`));
  await expect(t).toContainText(SCH1);
  await expect(t).toContainText("담당 선생님");
  await expect(t).toContainText("가상 담당");
  await expect(t).toContainText("학급 A반");
  await expect(t).toContainText("서류 전형 합");
  await rosterOneLine(page);
  await widths(page, "학생 [입시] 탭", "25_학생_입시탭");
  await page.goto(`/#/${WS}/students/${S.F2}/apply`);
  await expect(page.getByTestId("stu-adm-track").locator(".note", { hasText: /^미정$/ }).first()).toBeVisible();
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
});
