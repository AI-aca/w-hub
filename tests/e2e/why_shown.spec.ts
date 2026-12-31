// 누르기 전에 까닭이 보이는지(가상 자료): 되는 줄 알고 눌렀다가 거절당하거나, 빈 칸이 말없이 나가던 자리들.
//   ① 성적표 [AI 로 … 만들기]: AI 키 · 지시문이 없으면 꺼지고 까닭 · 갈 곳  ② 문항 창: 세부영역 목록이 비었음 · AI 도움을 못 쓰는 까닭
//   ③ [홈페이지로 보내기]: 서버 설정이 없음  ④ 문항 입력: 지운 시험 [되살리기]  ⑤ 학부모 안내장: 빈 칸이 있으면 묻고 종이에는 빼기
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";

test.describe.configure({ mode: "serial", timeout: 90_000 });
test.beforeAll(resetDb);
const OWNER = "owner@test.kr", A = "weiz", LOAD = { timeout: 15_000 };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const shoot = shooter("why_shown");
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const S: J = {};
/** 두 너비 사진(작업공간 · 센터 이름은 화면에서만 가림) */
async function shots(page: Page, name: string): Promise<void> {
  await page.addStyleTag({ content: ".top .ws-switch, .top .chip.wsname { visibility: hidden }" });
  for (const [w, h] of [[1707, 897], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate((names) => { const t = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let x = t.nextNode(); x; x = t.nextNode()) for (const n of names) if (x.nodeValue?.includes(n)) x.nodeValue = x.nodeValue.split(n).join("센터 1"); }, S.hide as string[]);
    await shoot(page, `${name}_${w}`);
  }
  await page.setViewportSize({ width: 1707, height: 897 });
}
const prompt = (keys: string[]) => { for (const k of keys) sql(`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ('${WS}', 'diag', '${k}', 1, '가상 지시문', '${OWNER}') on conflict do nothing`); };

test("준비: 진단 시험지 · 응시 하나 · 내신 시험 하나 · 실전특강 반", async ({ request }) => {
  S.T = await diagAccounts(request, "why");
  S.p = await diagPaper(request, S.T.owner, "가상 까닭 시험지", 30);
  await diagTake(request, S.T.de, S.p.pid, "가상까닭학생", { [S.p.q[0]]: "2" });
  sql(`update core.workspace_areas set ready = true where workspace_id = '${A}' and area in ('scores_naesin', 'analysis')`);
  const o = S.o = await token(request, OWNER), rq = (a: string, b: J) => apiCall(request, a, b, o, A);
  const centers = ((await rq("me", {})).centers as J[]).filter((c) => c.workspace_id === A);
  S.hide = centers.map((c) => String(c.name)).sort((x, y) => y.length - x.length);
  S.cid = centers[0].id;
  await rq("naesinSubjectSave", { center_id: S.cid, name: "수학", layout: "basic", sort: 10 });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${A}', ${S.cid}, '가상까닭중', '중')`);
  S.school = ((await rq("naesinPick", { area: "analysis" })).schools as J[]).find((s) => s.name === "가상까닭중")!.id;
  S.key = { school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" };
  await rq("anaSave", { ...S.key, base: 0, comment: "가상 총평 그대로", questions: ["1", "2", "3"].map((no) => ({ no, form: "객관식", source: "", qtype: "계산", unit: "", difficulty: "중", variant: "", content: "", note: "" })) });
  await rq("classSetup", { kind: "course", name: "가상 까닭과정" });
  S.course = (await rq("classMeta", {})).courses[0].id;
  await rq("classSetup", { kind: "term", course_id: S.course, name: "[시험] 까닭" });
  for (const name of ["대수", "물리"]) await rq("classSetup", { kind: "subject", course_id: S.course, name, category: "수학" });
  await rq("classSetup", { kind: "class", course_id: S.course, name: "가상가반" });
  S.term = (await rq("classMeta", {})).terms[0].id;
});

test("① 성적표 AI 단추: 키가 없으면 · 지시문이 없으면 꺼지고 까닭(관리 권한은 설정으로 가는 길) · 다 있으면 켜지고 까닭 없음", async ({ page }) => {
  const url = `/#/${WS}/diag/report?p=${S.p.pid}`;
  const report = async (email = "") => { // 빈 값 = 지금 계정 그대로 새로 고침
    if (email) await openAs(page, email, url);
    else await page.reload();
    await page.getByTestId("diag-report-list").locator("tr", { hasText: "가상까닭학생" }).getByRole("button", { name: "보기" }).click();
    return page.getByRole("dialog", { name: "진단 성적표" });
  };
  sql("delete from core.settings where key in ('gemini_key', 'gemini_model')");
  await page.setViewportSize({ width: 1707, height: 897 });
  let v = await report("why-de@test.kr");
  await expect(v.locator("[data-ai-block=ai_off]")).toContainText("AI 키");
  for (const id of ["diag-comment-ai", "diag-comment-ai-overall", "diag-comment-ai-section-Reading"]) await expect(v.getByTestId(id)).toBeDisabled();
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`);
  prompt(["overall"]);
  v = await report();
  const why = v.locator("[data-ai-block=prompt_missing]");
  await expect(why).toContainText("영역별 코멘트");
  await expect(why.getByRole("link"), "편집 권한은 설정을 못 고치므로 글만").toHaveCount(0);
  await why.scrollIntoViewIfNeeded();
  await shots(page, "1_성적표_지시문없음");
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto("about:blank"); // 주소의 # 뒤만 바뀌면 앞 계정이 남으므로 새로 엶
  v = await report("why-dm@test.kr");
  await expect(why.getByRole("link", { name: "온라인 진단 설정 › AI 지시문" })).toHaveAttribute("href", new RegExp(`/${WS}/diag/settings\\?t=ai`));
  prompt(["section"]);
  v = await report();
  await expect(v.getByTestId("diag-comment-ai")).toBeEnabled();
  await expect(v.locator("[data-ai-block]")).toHaveCount(0);
});

test("② 문항 창: 세부영역 목록이 비었으면 알림(넣으면 없어짐) · 지시문이 없는 AI 도움만 꺼지고 까닭", async ({ page, request }) => {
  prompt(["q_analyze"]);
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, OWNER, `/#/${WS}/diag/questions?p=${S.p.pid}`);
  const edit = async (title: string) => { await page.getByTestId("diag-questions").locator("tr", { hasText: title }).getByRole("button", { name: "고치기" }).click(); return page.getByRole("dialog", { name: /번 문항 고치기/ }); };
  let q = await edit("가상 독해 질문");
  await expect(q.getByTestId("diag-q-sub-none")).toContainText("목록이 비어 있습니다");
  await expect(q.locator("[data-ai-block=prompt_missing]")).toContainText("모범답안 제안");
  await expect(q.getByTestId("diag-ai-q_analyze")).toBeEnabled();
  await expect(q.getByTestId("diag-ai-q_model")).toBeDisabled();
  await shots(page, "2_문항창_목록비었음");
  const c = (await apiCall(request, "bankConfigGet", {}, S.T.owner, WS)).config;
  await apiCall(request, "bankConfigSave", { ver: c.ver, proper_nouns: c.proper_nouns, sub_types: { Reading: ["가상 주제"] } }, S.T.owner, WS);
  prompt(["q_choices", "q_model", "q_refine"]);
  await page.keyboard.press("Escape");
  await expect(q).toHaveCount(0);
  q = await edit("가상 독해 질문");
  await expect(q.locator("#diag-subs option")).toHaveCount(1);
  await expect(q.getByTestId("diag-q-sub-none")).toHaveCount(0);
  await expect(q.locator("[data-ai-block]")).toHaveCount(0);
});

const at = (key: string) => `/#/${A}/naesin/${key}?c=${S.cid}&y=${year}&s=${encodeURIComponent("수학")}&l=${encodeURIComponent("중")}&sc=${S.school}&g=2&e=${encodeURIComponent("1-중간")}`;

test("③ 홈페이지 보내기: 서버 설정이 없으면 단추가 꺼지고 까닭이 글로(문항 리포트 · 우수자 명단)", async ({ page }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, OWNER, at("qreport"));
  const b = page.getByRole("button", { name: "홈페이지로 보내기", exact: true });
  await expect(b).toBeDisabled(LOAD);
  await expect(b).toHaveAccessibleDescription(/홈페이지 보내기 설정이 서버에 아직 없어/);
  await expect(page.locator("main").getByText("홈페이지 보내기 설정이 서버에 아직 없어 보낼 수 없습니다")).toBeVisible();
  await shots(page, "3_리포트_홈페이지설정없음");
  await page.goto(at("honor"));
  const h = page.getByRole("button", { name: "홈페이지에 명단 보내기" });
  await expect(h).toBeDisabled(LOAD);
  await expect(page.locator("main").getByText("홈페이지 보내기 설정이 서버에 아직 없어 보낼 수 없습니다")).toBeVisible();
});

test("④ 문항 입력: 지운 시험은 [되살리기] 한 줄 → 누르면 문항 · 총평이 그대로 · 시험이 있으면 줄이 없음", async ({ page, request }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await openAs(page, OWNER, at("qinput"));
  await expect(page.getByTestId("ana-restore")).toHaveCount(0);
  await expect(page.locator("main .content").getByTestId("ai-why"), "시험지 AI 분석을 못 쓰는 까닭은 본문에").toContainText("[시험지 사진·PDF 올려 분석]");
  await expect(page.getByRole("button", { name: "시험지 사진·PDF 올려 분석" })).toBeDisabled();
  const ver = (await apiCall(request, "anaSheet", S.key, S.o, A)).paper.ver;
  await apiCall(request, "anaDelete", { ...S.key, base: ver }, S.o, A);
  await page.reload();
  const bar = page.getByTestId("ana-restore");
  await expect(bar).toContainText("삭제한 시험의 내용이 남아 있습니다: 문항 3개", LOAD);
  await shots(page, "4_문항입력_되살리기");
  await bar.getByRole("button", { name: "되살리기" }).click();
  await expect(bar).toHaveCount(0, LOAD);
  await expect(page.locator("#toasts")).toContainText("문항 3개와 총평 · 비고를 되살렸습니다.");
  const x = await apiCall(request, "anaSheet", S.key, S.o, A);
  expect([x.questions.length, x.paper.comment, x.backup ?? null]).toEqual([3, "가상 총평 그대로", null]);
});

test("⑤ 학부모 안내장: 빈 칸이 있으면 무엇이 비었는지 묻고(취소하면 인쇄 안 함) · 종이에는 그 칸이 없음 · 다 채우면 묻지 않음", async ({ page, request }) => {
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.addInitScript(() => { const w = window as unknown as { __pp: string[] }; w.__pp = []; window.print = () => { w.__pp.push((document.querySelector("#paper-print") as HTMLElement | null)?.innerText ?? ""); }; });
  const pp = () => page.evaluate(() => (window as unknown as { __pp: string[] }).__pp);
  await openAs(page, OWNER, `/#/${A}/class/${S.term}/letter`);
  const print = page.getByRole("button", { name: "인쇄·PDF", exact: true }), ask = page.getByRole("dialog", { name: "빈 칸이 있는 안내장" });
  await print.click();
  await expect(ask).toContainText("운영 개요, 학생 관리 원칙, 안내 사항, 대수 학부모 안내장에 나갈 한 줄, 물리 학부모 안내장에 나갈 한 줄");
  await shots(page, "5_안내장_빈칸물음");
  await ask.getByRole("button", { name: "취소" }).click();
  await expect(ask).toHaveCount(0);
  expect(await pp()).toEqual([]);
  await print.click();
  await ask.getByRole("button", { name: "그대로 인쇄" }).click();
  await expect.poll(async () => (await pp()).length, LOAD).toBe(1);
  const t = (await pp())[0];
  for (const bad of ["아직", "운영 개요", "학생 관리 원칙", "안내 사항"]) expect(t).not.toContain(bad);
  expect(t).toContain("대수");
  // 다 채우면 묻지 않고 바로 인쇄, 종이에 그 글이 있음
  for (const [part, value] of [["overview", "가상 개요 글"], ["rules", "가상 원칙 글"], ["notice", "가상 안내 글"]]) await apiCall(request, "letterTextSave", { course_id: S.course, part, value, from: "" }, S.o, A);
  for (const x of (await apiCall(request, "classMeta", {}, S.o, A)).subjects as J[]) await apiCall(request, "syllabusSave", { term_id: S.term, subject_id: x.id, field: "summary", value: "가상 요약 글", from: "" }, S.o, A);
  await page.reload();
  await expect(page.locator('article[aria-label="학부모 안내장"]')).toContainText("가상 개요 글", LOAD);
  await print.click();
  await expect.poll(async () => (await pp()).length, LOAD).toBe(1);
  expect(await ask.count()).toBe(0);
  for (const has of ["가상 개요 글", "가상 원칙 글", "가상 안내 글", "가상 요약 글"]) expect((await pp())[0]).toContain(has);
});
