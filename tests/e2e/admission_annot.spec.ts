// 항목 116 화면 시험: 첨삭 색이 쓰는 칸 안에 바로 보임(선생님 자소서 편집창 · 학생 링크 자소서 · 예상질문 답 선생님·학생 링크) · 칠한 곳에 커서 → 메모 · 목록 누르면 그 문장으로
//   · 색 자리가 글자와 맞음(글을 고친 뒤 · 칸 안을 굴린 뒤 · 글자 크기를 바꾼 뒤 · 한글 조합 중 · 390px · 150% 확대) · 예상질문 답이 한 칸에만 보임
//   · 영재학교 지원 학생의 자소서(영재학교만 · 둘 다 → 학교 고르기, 학생 링크도).
// 색 자리 확인: 칸 뒤 층의 칠한 글자 위 점에서 브라우저가 고르는 칸 글 위치(caretPositionFromPoint)가 그 첨삭 범위 안인지 — 칸 자체로 재므로 뒤 층과 따로 본다.
// 자료는 모두 지어낸 가상 자료. AI 는 부르지 않는다. 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 admission_annot/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { testDb } from "./test_db";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { lateAnswer } from "./more_kit";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_annot`;
const shot = async (page: Page, name: string, full = true) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const SCH = "가상색칠과고", GIFT = "가상색칠영재", Q1 = "가상 동기", Q2 = "가상 탐구", GQ = "가상 영재 문항";
// 칸 안에서 굴러갈 만큼 긴 글(여러 줄). 첨삭: '가상 실험'(빨강, 앞) · '스무째 줄'(초록, 아래 — 굴려야 보임)
const LINES = Array.from({ length: 30 }, (_, i) => `가상 학생이 쓴 ${["첫", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉", "열"][i % 10]}째 문단입니다. ${i === 1 ? "탐구를 좋아해서 가상 실험을 했습니다." : i === 19 ? "스무째 줄에 쓴 가상 문장입니다." : "가상 문장을 조금 더 이어서 씁니다. 한 줄이 꽤 길어지도록 가상 낱말을 더 붙입니다."}`);
const TXT = LINES.join("\n");
const QS = [1, 2].map((i) => ({ qNum: String(i), mainCategory: "가상 대분류", subCategory: `가상 중분류 ${i}`, subTitle: `가상 소제목 ${i}`,
  mainQuestion: `가상 면접 질문 ${i} 입니다?`, intention: `가상 출제 의도 ${i}`, tailQuestions: [`가상 꼬리 질문 ${i}`] }));
const T1 = "📝 Q1. [가상 대분류 - 가상 중분류 1] 가상 소제목 1";
const ANS = "가상 학생이 쓴 지어낸 답입니다. 둘째 문장도 가상으로 씁니다.";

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
async function openStu(page: Page, link = S.link) {
  await prepare(page);
  await page.goto(`/?student=${encodeURIComponent(link)}`);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const nav = (page: Page, name: string) => page.getByRole("navigation", { name: "학생 메뉴" }).getByRole("button", { name, exact: true });
const edUrl = (k = "A") => `/#/weiz/essay/${S[k]}/${S["t" + k]}`;
const iqUrl = (k = "A") => `/#/weiz/interview/${S[k]}/${S["t" + k]}`;

/** 쓰는 칸 하나의 색 자리 확인. 돌려줌: 어긋난 것(bad) · 점으로 확인한 수(checked) · 칠한 곳 수(marks) */
async function align(ta: Locator): Promise<{ bad: string[]; checked: number; marks: number }> {
  await ta.page().waitForTimeout(120); // 그림 차례 한 번(뒤 층은 다음 그림 차례에 맞춘다)
  return ta.evaluate((t: HTMLTextAreaElement) => {
    const bd = t.previousElementSibling as HTMLElement, inn = bd?.firstElementChild as HTMLElement | null;
    if (!bd?.classList.contains("an-bd") || !inn) return { bad: ["뒤 층 없음"], checked: 0, marks: 0 };
    const out: string[] = [];
    const cs = getComputedStyle(t), cb = getComputedStyle(bd), a = t.getBoundingClientRect(), b = bd.getBoundingClientRect();
    const txt = inn.textContent ?? "";
    if (txt !== t.value && txt !== t.value + " ") out.push("뒤 층 글이 칸 글과 다름");
    if ([a.left - b.left, a.top - b.top, a.width - b.width, a.height - b.height].some((d) => Math.abs(d) > 0.6)) out.push(`자리·크기 다름 ${JSON.stringify([a.left - b.left, a.top - b.top, a.width - b.width, a.height - b.height])}`);
    for (const k of ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "paddingLeft", "paddingTop", "borderLeftWidth", "borderTopWidth", "whiteSpace", "wordBreak", "overflowWrap"] as const) {
      if (cs[k] !== cb[k]) out.push(`${k} ${cs[k]} ≠ ${cb[k]}`);
    }
    const pad = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    if (t.scrollHeight > t.clientHeight + 1 && Math.abs(inn.offsetHeight + pad - t.scrollHeight) > 1.5) out.push(`줄바꿈 높이 ${inn.offsetHeight + pad} ≠ ${t.scrollHeight}`);
    if (!(inn.style.transform || "").includes(`${-t.scrollTop}px`)) out.push(`굴림 안 맞음 ${inn.style.transform} / ${t.scrollTop}`);
    // 칠한 곳(mark)의 칸 글 범위 → 그 글자 위 점에서 칸이 고르는 위치가 범위 안인지
    let at = 0;
    const marks: { s: number; e: number; el: Element }[] = [];
    const w = document.createTreeWalker(inn, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
      const p = n.parentElement!.closest("mark");
      if (p) { const m = marks.find((x) => x.el === p); if (m) m.e = at + n.data.length; else marks.push({ s: at, e: at + n.data.length, el: p }); }
      at += n.data.length;
    }
    let checked = 0;
    // deno-lint-ignore no-explicit-any
    const cpp = (x: number, y: number) => (document as any).caretPositionFromPoint(x, y) as { offsetNode: Node; offset: number } | null;
    for (const m of marks) {
      for (const r of m.el.getClientRects()) {
        if (r.top < Math.max(a.top, 0) + 3 || r.bottom > Math.min(a.bottom, innerHeight) - 3 || r.left < 0 || r.right > innerWidth || r.width < 8) continue; // 칸 안·창 안에 보이는 줄만(창 밖 점은 브라우저가 위치를 주지 않음)
        for (const x of [r.left + 3, (r.left + r.right) / 2, r.right - 3]) {
          const cp = cpp(x, r.top + r.height / 2);
          if (!cp || cp.offsetNode !== t) { out.push("점이 칸 밖"); continue; }
          checked++;
          if (cp.offset < m.s || cp.offset > m.e) out.push(`색 자리 어긋남: 칠한 곳 ${m.s}~${m.e}, 그 점의 칸 글 위치 ${cp.offset}`);
        }
      }
    }
    return { bad: out, checked, marks: marks.length };
  });
}
const aligned = async (ta: Locator, where: string, minChecked = 1) => {
  const r = await align(ta);
  expect(r.bad, `${where}: 색 자리`).toEqual([]);
  expect(r.checked, `${where}: 점으로 확인한 수`).toBeGreaterThanOrEqual(minChecked);
  return r;
};
/** 칠한 곳 하나를 눌러 커서를 두면 메모가 뜸 */
async function tipAt(page: Page, ta: Locator, nth: number): Promise<Locator> {
  const r = await ta.evaluate((t: HTMLTextAreaElement, i: number) => {
    const m = (t.previousElementSibling as HTMLElement).querySelectorAll("mark")[i].getClientRects()[0];
    return { x: m.left + m.width / 2, y: m.top + m.height / 2 };
  }, nth);
  await page.mouse.click(r.x, r.y);
  const tip = page.locator("#an-tip");
  await expect(tip).toBeVisible();
  return tip;
}

test("준비: 입시 영역 켜기·입력 계정·가상 학생(둘 다 지원·영재만)·과학고·영재학교 문항·긴 글·첨삭·예상질문 답·답 첨삭·학생 링크", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  await token(request, "an-ed@test.kr", "첨삭입력");
  await call(request, "userSave", { email: "an-ed@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", role: "editor", center_ids: null },
    { workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
  const centers = (await call(request, "me")).centers as J[];
  const cid = centers.find((c) => c.workspace_id === "weiz").id;
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [
    { label: Q1, content: "가상 지원 동기와 노력을 쓰세요.", limit_chars: 3000, details: [] },
    { label: Q2, content: "가상 탐구 경험을 쓰세요.", limit_chars: "", details: [{ title: "가상 소문항 1", limit_chars: 200 }, { title: "가상 소문항 2", limit_chars: 200 }] }] });
  await call(request, "admEssaySchoolSave", { school_name: GIFT, school_year: null, include_spaces: true, questions: [{ label: GQ, content: "가상 영재학교 문항입니다.", limit_chars: 500, details: [] }] });
  for (const [k, n] of [["A", "가상첨갑"], ["B", "가상첨을"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  }
  const rows = (await call(request, "admList")).rows as J[];
  for (const k of ["A", "B"]) S["t" + k] = rows.find((r) => r.student_id === S[k]).track_id;
  await call(request, "admProfileSave", { track_id: S.tA, ver: 0, target_school: SCH, gifted_school: GIFT });
  await call(request, "admProfileSave", { track_id: S.tB, ver: 0, gifted_school: GIFT });
  await db`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by) values
    (${S.tA}, ${SCH}, ${Q1}, ${TXT}, '학생', 'student-link'),
    (${S.tA}, ${SCH}, ${Q2}, ${"  가상 소문항 첫째 글입니다.  [상세분할]가상 소문항 둘째 글에 파랑 첨삭이 있습니다."}, '학생', 'student-link'),
    (${S.tA}, ${GIFT}, ${GQ}, ${"가상 영재학교 자소서 글입니다. 영재 첨삭 자리입니다."}, '학생', 'student-link')`;
  await db`insert into admission.annotations (track_id, school_name, question_label, quote, occurrence, color, memo, created_by_role, created_by) values
    (${S.tA}, ${SCH}, ${Q1}, '가상 실험', 0, 'red', '가상 첨삭 메모: 실험을 더 자세히', '선생님', 'owner@test.kr'),
    (${S.tA}, ${SCH}, ${Q1}, '스무째 줄에 쓴', 0, 'green', '가상 아래쪽 메모', '선생님', 'owner@test.kr'),
    (${S.tA}, ${SCH}, ${Q2}, '파랑 첨삭', 0, 'blue', '가상 세부 문항 메모', '선생님', 'owner@test.kr'),
    (${S.tA}, ${SCH}, ${Q2}, '첫째 글', 0, 'red', '가상 앞 공백 칸 메모', '선생님', 'owner@test.kr'),
    (${S.tA}, ${GIFT}, ${GQ}, '영재 첨삭', 0, 'green', '가상 영재 메모', '선생님', 'owner@test.kr')`;
  await db`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${S.tA}, 'ps', ${db.json(QS)}, 'test-model', 'owner@test.kr')`;
  await db`insert into admission.interview_answers (track_id, kind, question_title, answer) values (${S.tA}, 'ps', ${T1}, ${ANS})`;
  await call(request, "admIqAnnotSave", { track_id: S.tA, kind: "ps", question_title: T1, quote: "지어낸 답", occurrence: 0, color: "green", memo: "가상 답 첨삭 메모" });
  S.link = (await call(request, "admLink", { track_id: S.tA })).token;
});

test("선생님 자소서 편집창(1440): 색이 쓰는 칸 안에 · 글자와 맞음 · 피드백 탭에서도 보임 · 커서 → 메모 · 목록 → 그 문장 · 고친 뒤·굴린 뒤·글자 크기·한글 조합 중에도 맞음", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "an-ed@test.kr", edUrl());
  const ta = page.getByRole("textbox", { name: "자소서 글" }), main = page.locator(".ps-main");
  await expect(main.locator(".an-bd mark.an-mk.red")).toHaveText("가상 실험");
  await expect(main.locator(".an-bd mark.an-mk.green")).toHaveText("스무째 줄에 쓴");
  await expect(page.getByRole("tab", { name: "선생님 의견" })).toHaveAttribute("aria-selected", "true"); // 첨삭 탭이 아니어도 칸 안에 색(점검 an_05)
  await aligned(ta, "처음");
  await clean(page, "편집창 칸 안 색");
  await shot(page, "01_선생님_편집창_1440");
  // 커서 → 메모
  const tip = await tipAt(page, ta, 0);
  await expect(tip).toContainText("가상 첨삭 메모: 실험을 더 자세히");
  await expect(tip.locator(".ps-no.red")).toHaveText("1");
  await shot(page, "02_선생님_커서메모", false);
  // 글을 고침(첨삭 앞에 글 넣기) → 색이 글을 따라감
  await ta.evaluate((t: HTMLTextAreaElement) => { t.focus(); t.setSelectionRange(0, 0); });
  await page.keyboard.type("가상 앞에 넣은 글. ");
  await expect(tip).toBeHidden();
  await expect(main.locator(".an-bd mark.an-mk.red")).toHaveText("가상 실험");
  await aligned(ta, "앞에 글을 넣은 뒤");
  // 줄바꿈을 넣어도
  await page.keyboard.press("Enter");
  await aligned(ta, "줄바꿈을 넣은 뒤");
  // 칸 안 굴림 → 아래 첨삭(초록)이 보이고 자리가 맞음
  // 맨 아래까지가 아니라 초록 첨삭 줄이 칸 가운데 오게 굴린다 — 리눅스 글꼴(CI)은 문단이 두 줄로 꺾여 맨 아래로 굴리면 스무째 문단이 칸 위로 지나가 잴 점이 없었다(checked 0, 윈도 글꼴은 한 줄이라 보임)
  const scrolled = await ta.evaluate((t: HTMLTextAreaElement) => {
    const inn = t.previousElementSibling!.firstElementChild!, mk = inn.querySelector("mark.an-mk.green")!;
    t.scrollTop = Math.max(0, mk.getBoundingClientRect().top - inn.getBoundingClientRect().top - t.clientHeight / 2); t.dispatchEvent(new Event("scroll"));
    return t.scrollHeight > t.clientHeight && t.scrollTop > 0;
  });
  expect(scrolled, "글이 칸보다 길어 칸 안에서 굴러감(초록 첨삭 줄까지)").toBe(true);
  // 칸 아랫부분이 창 안에 보이게(공용 틀 여백으로 칸이 창 아래로 내려가면 아래 첨삭 점이 창 밖이라 잴 것이 없음 — 항목 117)
  await ta.evaluate((t: HTMLTextAreaElement) => t.scrollIntoView({ block: "end" }));
  await aligned(ta, "칸 안을 굴린 뒤");
  // 글자 크기를 바꿔도(칸 크기는 그대로) 따라감
  await page.addStyleTag({ content: ".ps-main .ps-ta{font-size:17px}" });
  await page.waitForTimeout(900);
  await aligned(ta, "글자 크기 17px(굴린 자리)", 0);
  await ta.evaluate((t: HTMLTextAreaElement) => { t.scrollTop = 0; t.dispatchEvent(new Event("scroll")); });
  await aligned(ta, "글자 크기 17px");
  // 한글 조합 중(입력기 흉내): 조합 글자가 칸에 들어간 동안에도 색 자리 맞음
  const cdp = await page.context().newCDPSession(page);
  await ta.evaluate((t: HTMLTextAreaElement) => { t.focus(); t.setSelectionRange(0, 0); });
  await cdp.send("Input.imeSetComposition", { text: "가상한", selectionStart: 3, selectionEnd: 3 });
  await aligned(ta, "한글 조합 중");
  await cdp.send("Input.insertText", { text: "가상한" });
  await aligned(ta, "조합 끝난 뒤");
  // [첨삭] 탭 목록을 누르면 쓰는 칸의 그 문장을 고름(원본 goTo)
  await page.getByRole("tab", { name: /문장 표시/ }).click();
  await page.locator(".ps-side .ps-alist li .ps-qbtn").filter({ hasText: "스무째 줄에 쓴" }).click();
  const sel = await ta.evaluate((t: HTMLTextAreaElement) => t.value.slice(t.selectionStart, t.selectionEnd));
  expect(sel).toBe("스무째 줄에 쓴");
  await aligned(ta, "목록에서 고른 뒤");
  await shot(page, "03_선생님_목록에서_고름", false);
  // 세부 문항(칸 둘): 칸마다 색 · 앞 공백이 있는 칸도 맞음
  await page.getByRole("combobox", { name: "문항" }).selectOption(`${SCH}|${Q2}`);
  const p2 = page.getByRole("textbox", { name: "가상 소문항 2" });
  await expect(p2.locator("xpath=preceding-sibling::div[1]").locator("mark.an-mk.blue")).toHaveText("파랑 첨삭");
  await aligned(p2, "세부 문항 둘째 칸");
  // 앞 공백이 있는 첫째 칸(칸 글 '  가상 소문항 첫째 글…', 저장 글은 칸마다 앞뒤 공백을 뺌): 칠한 글자가 바로 그 문장(PR #151 검수 낮음 4 — 앞 공백 보정이 틀리면 '항 첫째'가 칠해짐)
  const p1 = page.getByRole("textbox", { name: "가상 소문항 1" });
  expect(await p1.inputValue(), "첫째 칸은 앞 공백으로 시작").toMatch(/^ {2}가상/);
  await expect(p1.locator("xpath=preceding-sibling::div[1]").locator("mark.an-mk.red")).toHaveText("첫째 글");
  await aligned(p1, "세부 문항 첫째 칸(앞 공백)");
});

test("좁은 화면(390)·150% 확대: 선생님 편집창 · 학생 링크 자소서 — 색 자리 맞음 · 옆으로 밀리지 않음", async ({ browser }) => {
  for (const [name, vp] of [["390", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 }], ["150", { viewport: { width: 960, height: 600 }, deviceScaleFactor: 1.5 }]] as const) {
    const ctx = await browser.newContext({ ...vp, locale: "ko-KR", baseURL: `${WEB}/` });
    const page = await ctx.newPage();
    await open(page, "an-ed@test.kr", edUrl());
    const ta = page.getByRole("textbox", { name: "자소서 글" });
    // 쓰는 칸을 창 안으로(960x600 에서는 머리 줄 높이 — 글꼴 · 칩 줄 수 — 에 따라 칠한 줄이 창 아래 끝에 걸려 점으로 확인할 줄이 0 이 됐다. 보려는 것은 색 자리)
    await ta.scrollIntoViewIfNeeded();
    await aligned(ta, `선생님 ${name}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name} 옆으로 밀리지 않음`).toBe(true);
    await ta.evaluate((t: HTMLTextAreaElement) => { t.scrollTop = t.scrollHeight / 2; t.dispatchEvent(new Event("scroll")); });
    await aligned(ta, `선생님 ${name} 굴린 뒤`, 0);
    await ta.evaluate((t: HTMLTextAreaElement) => { t.scrollTop = 0; t.dispatchEvent(new Event("scroll")); });
    await ta.scrollIntoViewIfNeeded();
    await shot(page, `04_선생님_편집창_${name}`, false);
    // 학생 링크 자소서
    await openStu(page);
    await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
    const st = page.getByRole("textbox", { name: "자소서 글" });
    await expect(page.locator(".ps-main .an-bd mark.an-mk.red")).toHaveText("가상 실험");
    await aligned(st, `학생 ${name}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `학생 ${name} 옆으로 밀리지 않음`).toBe(true);
    await st.scrollIntoViewIfNeeded();
    await shot(page, `05_학생_자소서_${name}`, false);
    await ctx.close();
  }
});

test("학생 링크 자소서(1440): 색이 쓰는 칸 안에 · 칠한 곳을 누르면 메모 · 첨삭 메모 목록 → 그 문장 · 영재학교 고르기", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openStu(page);
  await expect(page.getByLabel("내 자소서")).toContainText(GIFT);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  const ta = page.getByRole("textbox", { name: "자소서 글" });
  await aligned(ta, "학생 처음");
  const tip = await tipAt(page, ta, 0);
  await expect(tip).toContainText("가상 첨삭 메모: 실험을 더 자세히");
  await shot(page, "06_학생_자소서_커서메모_1440", false);
  await page.getByRole("tab", { name: /문장 표시/ }).click();
  await page.locator(".ps-side .ps-qbtn").filter({ hasText: "스무째 줄에 쓴" }).click();
  expect(await ta.evaluate((t: HTMLTextAreaElement) => t.value.slice(t.selectionStart, t.selectionEnd))).toBe("스무째 줄에 쓴");
  await aligned(ta, "학생 목록에서 고른 뒤");
  // 학교 고르기(과학고 · 영재학교): 영재학교 문항·글·첨삭
  const tabs = page.getByRole("tablist", { name: "자소서 학교" });
  await expect(tabs.getByRole("tab")).toHaveText([`과학고 · ${SCH}`, `영재학교 · ${GIFT}`]);
  await tabs.getByRole("tab", { name: `영재학교 · ${GIFT}` }).click();
  await expect(page.locator(".ps-prompt")).toHaveText("가상 영재학교 문항입니다.");
  await expect(page.locator(".ps-main .an-bd mark.an-mk.green")).toHaveText("영재 첨삭");
  await aligned(ta, "학생 영재학교 문항");
  await clean(page, "학생 자소서(영재학교)");
  await shot(page, "07_학생_자소서_영재학교_1440");
});

test("예상질문 답(선생님·학생 링크): 답은 한 칸에만 · 색은 칸 안 · 칠한 곳을 누르면 메모(학생 링크 끝까지)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "an-ed@test.kr", iqUrl());
  const d = page.getByLabel("고른 질문"), ta = d.locator(".iq-read");
  await expect(ta).toHaveValue(ANS);
  await expect(d.locator(".ps-prev"), "색칠 미리 보기 칸이 따로 없음(답 두 번 X)").toHaveCount(0);
  await expect(d.locator("textarea")).toHaveCount(1);
  await expect(d.locator(".an-bd mark.an-mk.green")).toHaveText("지어낸 답");
  await aligned(ta, "선생님 답");
  const tip = await tipAt(page, ta, 0);
  await expect(tip).toContainText("가상 답 첨삭 메모");
  await clean(page, "선생님 예상질문 답");
  await shot(page, "08_선생님_예상질문_답_1440");
  // 학생 링크: 예상질문 연습 → 첨삭을 단 질문 → 칠한 곳을 누르면 메모
  await openStu(page);
  await nav(page, "예상질문 연습").click();
  await page.getByLabel("내 예상질문 연습").getByRole("button", { name: "연습하기" }).click();
  await page.getByLabel("질문 목록").locator(".iq-item").filter({ hasText: "첨삭 1" }).click();
  const st = page.getByLabel("내 답");
  await expect(page.getByLabel("고른 질문").locator(".ps-prev")).toHaveCount(0);
  await aligned(st, "학생 답");
  const t2 = await tipAt(page, st, 0);
  await expect(t2).toContainText("가상 답 첨삭 메모");
  await shot(page, "09_학생_예상질문_답_메모_1440", false);
  // 답을 고쳐도(앞에 글) 색이 따라감
  await st.evaluate((t: HTMLTextAreaElement) => { t.focus(); t.setSelectionRange(0, 0); });
  await page.keyboard.type("가상 덧붙임. ");
  await expect(page.getByLabel("고른 질문").locator(".an-bd mark.an-mk.green")).toHaveText("지어낸 답");
  await aligned(st, "학생 답 고친 뒤");
  await page.getByLabel("첨삭 메모").locator(".ps-qbtn").first().click();
  expect(await st.evaluate((t: HTMLTextAreaElement) => t.value.slice(t.selectionStart, t.selectionEnd))).toBe("지어낸 답");
  await page.setViewportSize({ width: 390, height: 844 });
  await st.scrollIntoViewIfNeeded(); // 줄인 뒤 칸이 창 아래에 걸침 — 화면 안으로 굴린 뒤 잼(리눅스 글꼴은 칠이 창 밖이라 잴 점 0, CI run 50647912888)
  await aligned(st, "학생 답 390");
  await shot(page, "10_학생_예상질문_답_390", false);
});

test("영재학교 지원 학생(선생님): 영재만 → \x27지원학교 미정\x27로 막히지 않고 영재학교 문항 · 둘 다 → 학교 고르기 · 목록에 영재 표시 · 뷰어", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "an-ed@test.kr", edUrl("B"));
  await expect(page.getByText("지원학교가 아직 정해지지 않았습니다")).toHaveCount(0);
  await expect(page.locator(".head")).toContainText(`영재학교 ${GIFT}`);
  await expect(page.locator(".ps-prompt")).toHaveText("가상 영재학교 문항입니다.");
  await page.getByRole("textbox", { name: "자소서 글" }).fill("가상 영재학교만 지원한 학생의 글입니다.");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await page.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장" }).click();
  await expect(page.locator(".head .savest")).toHaveText("저장됨");
  expect((await db`select school_name from admission.essays where track_id = ${S.tB}`).map((r) => r.school_name)).toEqual([GIFT]);
  await clean(page, "영재만 학생 편집창");
  await shot(page, "11_영재만_편집창_1440");
  // 둘 다 지원: 학교 고르기
  await page.goto(edUrl());
  await expect(page.locator(".loading")).toHaveCount(0);
  const tabs = page.getByRole("tablist", { name: "자소서 학교" });
  await expect(tabs.getByRole("tab", { name: `과학고 · ${SCH}` })).toHaveAttribute("aria-selected", "true");
  await tabs.getByRole("tab", { name: `영재학교 · ${GIFT}` }).click();
  await expect(page.locator(".ps-prompt")).toHaveText("가상 영재학교 문항입니다.");
  await expect(page.getByRole("combobox", { name: "문항" }).locator("option")).toHaveText([`${GIFT} · ${GQ}`]);
  await shot(page, "12_둘다_영재학교_고름_1440");
  await page.getByRole("link", { name: "보기", exact: true }).click();
  await expect(page.locator(".ev-meta")).toContainText(`영재학교 ${GIFT}`);
  await expect(page.locator(".ev-q h2")).toHaveText([`[${GQ}]`]);
  // 목록(항목 170): 왼쪽 영재학교 자소서 · 과학고 자소서. 영재학교만 지원한 학생은 영재학교 자소서에만 · 지원학교 칸 = 그 학교
  await page.goto("/#/weiz/record");
  await page.locator(".top").getByRole("link", { name: "자소서", exact: true }).click();
  await expect(page.getByRole("heading", { name: "과학고 자소서" })).toBeVisible();
  const rows = page.locator(".content table.t tbody tr");
  const rowB = rows.filter({ hasText: "가상첨을" });
  await expect(rows.filter({ hasText: "가상첨갑" })).toHaveCount(1);
  await expect(rowB, "영재학교만 지원 → 과학고 자소서에 없음").toHaveCount(0);
  // 과학고 자소서 목록에서 연 두 학교 학생은 과학고 탭으로(위에서 영재학교 탭을 골라 둔 학생이어도)
  await rows.filter({ hasText: "가상첨갑" }).locator("td").nth(1).click();
  await expect(page).toHaveURL(new RegExp(`/essay/${S.A}/${S.tA}(\\?.*)?$`));
  await expect(tabs.getByRole("tab", { name: `과학고 · ${SCH}` })).toHaveAttribute("aria-selected", "true");
  await page.locator(".head .crumb").getByRole("link", { name: "자소서" }).click(); // 경로 = 지금 입시 메뉴의 목록
  await expect(page.getByRole("heading", { name: "과학고 자소서" })).toBeVisible();
  await page.locator(".side").getByRole("link", { name: "영재학교 자소서" }).click();
  await expect(page).toHaveURL(/#\/weiz\/essay\/gifted(\?.*)?$/);
  await expect(page.getByRole("heading", { name: "영재학교 자소서" })).toBeVisible();
  await expect(rowB).toContainText(GIFT);
  await expect(rowB).not.toContainText("정보없음");
  await shot(page, "13_자소서_목록_영재");
  // 영재학교 자소서 목록에서 연 두 학교 학생은 영재학교 탭으로
  await rows.filter({ hasText: "가상첨갑" }).locator("td").nth(1).click();
  await expect(page).toHaveURL(new RegExp(`/essay/${S.A}/${S.tA}(\\?.*)?$`));
  await expect(tabs.getByRole("tab", { name: `영재학교 · ${GIFT}` })).toHaveAttribute("aria-selected", "true");
});

test("첨삭 뒤 학생이 글을 고침: 색이 옮겨 갔을 수 있을 때만(같은 문장 두 번 이상·개수 바뀜) 그 칸 아래 한 줄 · [확인]은 그 저장까지 숨김 · 학생이 고치지 않은 문항은 안 보임", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "an-ed@test.kr", edUrl());
  const main = page.locator(".ps-main"), moved = main.getByRole("note").filter({ hasText: "학생이 첨삭 뒤에 글을 고쳤습니다" });
  const reload = async () => { await page.reload(); await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 }); await expect(main.locator(".an-bd mark.an-mk.red")).toHaveText("가상 실험"); };
  await expect(main.locator(".an-bd mark.an-mk.red")).toHaveText("가상 실험");
  await expect(moved).toHaveCount(0); // 첨삭 뒤 학생 저장 없음 → 안 보임(본문에 늘 깔지 않음)
  // 학생이 첨삭 문장은 그대로(한 번) 두고 끝에 글을 더해 저장 → 색은 제자리라 안내 없음(항목 117 — 고치기만 하면 늘 뜨던 것을 좁힘)
  await db`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by) values (${S.tA}, ${SCH}, ${Q1}, ${TXT + "\n끝에 덧붙인 가상 문장입니다."}, '학생', 'student-link')`;
  await reload();
  await expect(moved).toHaveCount(0);
  // 학생이 첨삭한 문장('가상 실험')을 그 앞에 또 써서 저장(학생 링크 저장 대신 시험 DB 에 한 줄) → 색이 앞 문장으로 옮겨 갔을 수 있음(알려진 한계)
  await db`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by) values (${S.tA}, ${SCH}, ${Q1}, ${"가상 실험 이야기를 앞에 또 씁니다.\n" + TXT}, '학생', 'student-link')`;
  await reload();
  await expect(moved).toContainText("학생이 첨삭 뒤에 글을 고쳤습니다. 색이 처음 칠한 문장에 그대로 있는지 확인하세요.");
  await clean(page, "색 자리 확인 한 줄");
  await shot(page, "18_학생고침_색자리_확인");
  // 선생님 [확인] → 그 저장까지 숨김(새로 고쳐도) → 학생이 또 저장하면 다시 보임
  await moved.getByRole("button", { name: "확인" }).click();
  await expect(moved).toHaveCount(0);
  await reload();
  await expect(moved).toHaveCount(0);
  await db`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_by) values (${S.tA}, ${SCH}, ${Q1}, ${"가상 실험 이야기를 앞에 또 씁니다. 한 번 더 고침.\n" + TXT}, '학생', 'student-link')`;
  await reload();
  await expect(moved).toHaveCount(1);
  // 학생이 고치지 않은 문항(세부 문항 칸)에는 안 보임
  await page.getByRole("combobox", { name: "문항" }).selectOption({ label: `${SCH} · ${Q2}` });
  await expect(main.locator(".an-bd mark.an-mk.blue")).toHaveText("파랑 첨삭");
  await expect(moved).toHaveCount(0);
});

test("두 학교 지원 학생(학생 링크): 영재학교 먼저 최종 제출 → 과학고는 계속 써서 저장 → 과학고도 제출 · 학교마다 상태 · 콘솔 오류 0", async ({ page }) => {
  const errs: string[] = [];
  // 'ResizeObserver loop' 같은 오류는 창의 error 사건으로만 온다(pageerror 로 안 잡힘) → 콘솔 오류로 옮겨 센다
  await page.addInitScript(() => addEventListener("error", (e) => console.error(`[창 오류] ${e.message}`)));
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  page.on("pageerror", (e) => errs.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  const st = async () => ({ ...(await db`select essay_status as sci, gifted_essay_status as gift from admission.profiles where track_id = ${S.tA}`)[0] });
  expect(await st()).toEqual({ sci: "작성전", gift: "작성전" });
  await openStu(page);
  await page.getByRole("button", { name: "본인 자소서 쓰기" }).click();
  const tabs = page.getByRole("tablist", { name: "자소서 학교" }), ta = page.getByRole("textbox", { name: "자소서 글" });
  const dlg = (name: string) => page.getByRole("dialog", { name });
  // 1) 영재학교 최종 제출: 경고 글이 고른 학교만 잠긴다고 알림
  await tabs.getByRole("tab", { name: `영재학교 · ${GIFT}` }).click();
  await page.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" }).click();
  await expect(dlg("최종 제출 — 1차 경고")).toContainText(`${GIFT} 자소서를 최종 제출합니다. 다른 학교 자소서는 그대로 쓸 수 있습니다`);
  await shot(page, "14_두학교_영재_제출_경고", false);
  await dlg("최종 제출 — 1차 경고").getByRole("button", { name: "진행" }).click();
  // 제출하는 동안 이어 쓴 글은 들어갈 곳이 없어 버려졌다 → 그동안 칸을 잠금(고칠 것 37번과 같은 꼴 찾기)
  await expect(ta).not.toHaveAttribute("readonly", "");
  await lateAnswer(page, "stuEssaySubmit", () => true, 1500);
  await dlg("최종 제출 — 최종 경고").getByRole("button", { name: "최종 제출" }).click();
  await expect(page.getByRole("button", { name: "제출 중…" })).toBeVisible();
  await expect(ta).toHaveAttribute("readonly", "");
  await expect(page.getByText(`${GIFT} 자소서가 잠겼습니다`)).toBeVisible();
  expect(await st()).toEqual({ sci: "작성전", gift: "최종제출" });
  await expect(page.getByRole("alert").filter({ hasText: "[최종 제출 완료]" })).toContainText(`${GIFT} 자소서는 최종 제출되었습니다`);
  await expect(ta).toHaveAttribute("readonly", "");
  await expect(page.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" })).toHaveCount(0);
  await shot(page, "15_두학교_영재_제출뒤");
  // 390: 학교 고르기·제출 완료 안내가 화면 안(옆으로 밀리지 않음)
  const narrow = async (name: string) => {
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${name}: 390 에서 옆으로 밀리지 않음`).toBe(true);
    await shot(page, name);
    await page.setViewportSize({ width: 1440, height: 900 });
  };
  await narrow("15_두학교_영재_제출뒤_390");
  // 2) 과학고는 계속 씀: 칸이 열려 있고 저장됨
  await tabs.getByRole("tab", { name: `과학고 · ${SCH}` }).click();
  await expect(page.getByRole("alert").filter({ hasText: "[최종 제출 완료]" })).toHaveCount(0);
  await expect(ta).not.toHaveAttribute("readonly", "");
  await ta.evaluate((t: HTMLTextAreaElement) => { t.focus(); t.setSelectionRange(0, 0); });
  await page.keyboard.type("가상 영재 제출 뒤 과학고 글. ");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await dlg("자소서 저장").getByRole("button", { name: "저장" }).click();
  await expect(page.locator(".ps-top .savest")).toHaveText("저장됨");
  expect((await db`select count(*)::int as n from admission.essays where track_id = ${S.tA} and school_name = ${SCH} and writer = '학생' and content like '가상 영재 제출 뒤 과학고 글.%'`)[0].n).toBe(1);
  expect(await st()).toEqual({ sci: "작성중", gift: "최종제출" });
  // 3) 과학고도 제출 → 둘 다 최종제출, 첫 화면 최종여부·글자수 현황이 학교마다
  await page.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" }).click();
  await expect(dlg("최종 제출 — 1차 경고")).toContainText(`${SCH} 자소서를 최종 제출합니다`);
  await dlg("최종 제출 — 1차 경고").getByRole("button", { name: "진행" }).click();
  await dlg("최종 제출 — 최종 경고").getByRole("button", { name: "최종 제출" }).click();
  await expect(page.getByText(`${SCH} 자소서가 잠겼습니다`)).toBeVisible();
  expect(await st()).toEqual({ sci: "최종제출", gift: "최종제출" });
  await expect(ta).toHaveAttribute("readonly", "");
  await page.getByRole("button", { name: "← 닫기" }).click();
  const card = page.getByLabel("내 자소서");
  // 칸은 이름(dt)으로 찾음 — 학생 링크 첫 화면에서 학년도 · 학생명 줄을 뺀 뒤(항목 170 A11 · db285280) 차례 번호가 바뀌어 옛 화면 기준이던 것
  const kv = (k: string) => card.locator(`dt:text-is("${k}") + dd`);
  await expect(kv("최종여부")).toContainText("과학고 최종 제출");
  await expect(kv("최종여부")).toContainText("영재학교 최종 제출");
  await expect(kv("쓴 글자 수(모든 문항)")).toContainText("과학고");
  await expect(kv("쓴 글자 수(모든 문항)")).toContainText("영재학교");
  await clean(page, "두 학교 제출 뒤 첫 화면");
  await shot(page, "16_두학교_둘다_제출_첫화면");
  await narrow("16_두학교_둘다_제출_첫화면_390");
  // 선생님 목록(항목 170): 과학고 자소서 · 영재학교 자소서 목록마다 그 학교 상태 한 칸(학교마다 줄을 나누지 않음)
  await open(page, "an-ed@test.kr", "/#/weiz/record");
  await page.locator(".top").getByRole("link", { name: "자소서", exact: true }).click();
  await expect(page).toHaveURL(/#\/weiz\/essay(\?.*)?$/); // 앞(생기부) 표에도 같은 학생 줄이 있어 주소가 바뀐 뒤 잼(총괄 msg_e50430880eb0)
  await expect(page.getByRole("heading", { name: "과학고 자소서" })).toBeVisible();
  const rowA = page.locator(".content table.t tbody tr").filter({ hasText: "가상첨갑" });
  // 상태 칸은 차례 번호가 아니라 머리 이름(자소서 상태)으로 찾는다 — 목록 칸이 늘거나 줄어도(입시 학년도 칸 등) 같은 칸을 본다
  const stCell = async () => { await expect(rowA).toHaveCount(1); const hs = (await page.locator(".content table.t thead th").allInnerTexts()).map((x) => x.trim()); const i = hs.indexOf("자소서 상태"); expect(i, `자소서 상태 칸: ${hs.join(",")}`).toBeGreaterThan(-1); return rowA.locator("td").nth(i); };
  await expect(rowA.locator(".ps-per")).toHaveCount(0);
  await expect(await stCell()).toHaveText("최종 제출");
  await shot(page, "17_목록_학교마다_상태");
  await page.locator(".side").getByRole("link", { name: "영재학교 자소서" }).click();
  await expect(page.getByRole("heading", { name: "영재학교 자소서" })).toBeVisible();
  await expect(await stCell()).toHaveText("최종 제출");
  expect(errs, "콘솔 오류 0건").toEqual([]);
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
});
