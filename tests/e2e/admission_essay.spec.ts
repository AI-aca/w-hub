// 6-9 화면 시험: 입시 › 학생 목록의 '자소서' 보기 · 자소서 편집창(문항·세부 문항·글자 수·과거 버전·저장·덮어쓰기 경고·피드백·첨삭·AI·잠금·반려) · 뷰어·인쇄 · 권한 · 좁은 화면.
// 자료는 모두 지어낸 가상 자료. 실제 AI 는 부르지 않는다: AI 결과는 시험 DB 에 가상 결과 한 줄을 넣어 보이는 모양만 보고, [AI 도움받기]는 지시문이 없을 때 서버가 쉬운 말로 멈추는 것까지만
// (AI 를 부르는 흐름·두 번 막기는 서버 시험 tests/server/admission_psedit_test.ts 에서 가짜 AI 로). 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 admission_essay/.
import { execFileSync } from "node:child_process";
import { auditPrint, savedPdf } from "./print_audit";
import { mkdirSync } from "node:fs";
import { testDb } from "./test_db";
import { expect, test, type APIRequestContext, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { pressLogout } from "./leave_kit";
import { prPhoto } from "./pr_photo";
import { noMarginBoxes } from "./print_engines";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";
import { prShot } from "./pr_shot";
import { annotPieces, layoutAnnots, pickQuote } from "../../web/src/areas/admission/annot_layout";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_essay`;
const shot = async (page: Page, name: string, full = true) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const db = testDb();
test.afterAll(() => db.end());
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const SCH = "가상자소과고", Q1 = "가상 동기", Q2 = "가상 탐구";
const ED_ = () => TXT + " 가상 선생님 고침." + " 가상 덧붙임 문장".repeat(5);
const TXT = "가상 학생이 쓴 지어낸 자기소개서 첫 문장입니다. 탐구를 좋아해서 가상 실험을 했습니다. 가상 문장을 조금 더 씁니다.";

const ED = ED_();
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
/** 6-B: 이 화면들은 다시 만들었으므로 칸·단추 높이·글자 크기 6단계(uiux 전체 점검 규칙)도 0건 */
async function sizes(page: Page, where: string) {
  const f = (await audit(page, true)).findings.filter((x) => x.rule.startsWith("규격_"));
  expect(f.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 규격(높이·글자) 위반`).toEqual([]);
}
async function open(page: Page, email: string, path = "/#/weiz/record") {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const row = (page: Page, name: string) => page.locator(".content table.t tbody tr").filter({ hasText: name });
// 누른 뒤 주소가 자소서 목록으로 바뀐 것을 먼저 본다(앞 화면 표로 통과하지 않게 — 총괄 msg_e50430880eb0)
const essayView = async (page: Page) => { await page.locator(".top").getByRole("link", { name: "자소서", exact: true }).click(); await expect(page).toHaveURL(/#\/weiz\/essay(\?.*)?$/); };
const edUrl = (k = "A") => `/#/weiz/essay/${S[k]}/${S["t" + k]}`;
const okAsk = async (page: Page, title: string, btn: string) => { const d = dlg(page, title); await expect(d).toBeVisible(); await d.getByRole("button", { name: btn }).click(); };

test("준비: 입시 영역 켜기(시험 DB 만)·계정(열람·입력·관리)·가상 학생(소라·다래)·학교 문항(세부 문항 포함)·지원학교·가상 글", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as J[];
  const cid = (n: string) => centers.find((c) => c.workspace_id === "weiz" && c.name === n).id;
  const m = (role: string, ids: number[] | null = null) => ({ workspace_id: "weiz", area: "admission", role, center_ids: ids });
  for (const [e, ms, n] of [["es-vw@test.kr", [m("viewer")], "자소열람"], ["es-ed@test.kr", [m("editor")], "자소입력"], ["es-ad@test.kr", [m("admin")], "자소관리"],
    ["es-sed@test.kr", [m("editor", [cid("송도")])], "소라입력"]] as [string, J[], string][]) {
    await token(request, e, n);
    await call(request, "userSave", { email: e, status: "approved", memberships: [...ms, { workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] });
    await token(request, e, n);
  }
  for (const [k, n, c] of [["A", "가상자갑", "송도"], ["B", "가상자을", "청라"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: cid(c), school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  }
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [
    { label: Q1, content: "가상 지원 동기와 노력을 쓰세요.", limit_chars: 100, details: [] },
    { label: Q2, content: "가상 탐구 경험을 쓰세요.", limit_chars: "", details: [{ title: "가상 소문항 1", limit_chars: 50 }, { title: "가상 소문항 2", limit_chars: 50 }] }] });
  const rows = (await call(request, "admList")).rows as J[];
  for (const k of ["A", "B"]) { S["t" + k] = rows.find((r) => r.student_id === S[k]).track_id; await call(request, "admProfileSave", { track_id: S["t" + k], ver: 0, target_school: SCH }); }
  // 학생이 쓴 글(학생 화면 6-11 대신 시험 DB 에 한 줄) + 선생님이 고친 글 + 가상 AI 결과 한 줄 + 첨삭 하나
  await db`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_at) values (${S.tA}, ${SCH}, ${Q1}, ${"가상 학생 첫 글입니다."}, '학생', now() - interval '1 day')`;
  const g = await call(request, "admEssayGet", { track_id: S.tA });
  await call(request, "admEssaySave", { track_id: S.tA, base: g.base, items: [{ school: SCH, label: Q1, content: TXT }] });
  await db`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model) values (${S.tA}, 'help', ${SCH}, ${Q1}, ${"### 🎯 가상 AI 결과\n- 💡 **가상 굵은 조언** 입니다\n---\n- 가상 둘째 조언"}, 'test-model')`;
  await call(request, "admAnnotSave", { track_id: S.tA, school: SCH, label: Q1, quote: "탐구를 좋아해서", occurrence: 0, color: "blue", memo: "가상 첨삭 메모" });
});

test("자소서 보기(입력): 원본 칸 · 상태·글자수 현황·선생님 수정 · 줄을 누르면 편집창", async ({ page }) => {
  await open(page, "es-ed@test.kr");
  await essayView(page);
  // 위 띠 입시 메뉴의 첫 목록(옛 전체 목록·표 보기 줄은 없앰, 항목 117): 제목 = 왼쪽에서 켜진 줄 이름
  await expect(page.getByRole("heading", { name: "자소서" })).toBeVisible();
  await expect(page.locator(".content table.t thead th")).toHaveText(["학생", "센터", "학교", "지원학교", "자소서 상태", "쓴 비율", "쓴 글자 수(모든 문항)", "선생님이 고친 횟수", "마지막 저장", "첨삭", "보기"]); // 첫 화면 학년도 = 지금 학년도(검수 Rv162 ⑤) → 표의 학년도 칸은 '입시가 안 끝난 학생 모두'일 때만(lean, 설계 2-2)
  // '관리 중 전체'를 고르면 학년도 칸이 돌아오고 이름은 네 목록 모두 '입시 학년도'(확인 검수 Cf162 N3). 아래 시험은 다시 지금 학년도로
  const yr = page.locator(".cond").getByLabel("입시 학년도", { exact: true });
  await yr.selectOption("");
  await expect(page.locator(".content table.t thead th")).toHaveText(["학생", "센터", "학교", "입시 학년도", "지원학교", "자소서 상태", "쓴 비율", "쓴 글자 수(모든 문항)", "선생님이 고친 횟수", "마지막 저장", "첨삭", "보기"]);
  await yr.selectOption("2028");
  // 통계 상자 대신 숫자 붙은 빠른 거름 칩(같은 셈, 항목 117)
  await expect(page.getByRole("group", { name: "빠른 거름" }).getByRole("button")).toHaveText([/^전체\d+$/, /^작성전\d+$/, /^작성중\d+$/, /^최종 제출\d+$/, /^첨삭 대기\d+$/, /^학생이 못 고침\d+$/]);
  const a = row(page, "가상자갑");
  await expect(a).toContainText("작성중");
  await expect(a).toContainText(`${Math.round(TXT.length / 200 * 100)}%`); // 비율과 글자 수는 칸이 따로
  await expect(a).toContainText(`${TXT.length} / 200자`);
  await expect(a).toContainText("1회");
  await expect(row(page, "가상자을")).toContainText("작성전");
  await clean(page, "자소서 보기");
  await shot(page, "01_자소서_목록");
  await prShot(page, 862, "essay-list");
  await a.click();
  await expect(page).toHaveURL(new RegExp(`/essay/${S.A}/${S.tA}(\\?.*)?$`));
  await expect(page.getByRole("heading", { name: "가상자갑", exact: true })).toBeVisible();
  await expect(page.locator("aside.side"), "편집창은 왼쪽 칸 없이").toHaveCount(0);
});

test("편집창(입력): 문항·세부 문항·글자 수 · 저장(확인 창) · 덮어쓰기 경고 · 과거 버전 · 피드백 · 첨삭 · AI 결과·지시문 없음 · 잠금", async ({ page }) => {
  await open(page, "es-ed@test.kr", edUrl());
  const ta = page.getByRole("textbox", { name: "자소서 글" });
  await expect(ta).toHaveValue(TXT);
  // 글자 수 한도가 있는 자소서 글 칸은 처음 높이 6줄(글이 짧아도 — 총괄 msg_da32c6d43ecb), 그 뒤로는 글에 맞춰 늘어남
  expect(await ta.evaluate((el) => el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight))).toBeGreaterThanOrEqual(6);
  await expect(page.locator(".ps-cnt").last()).toHaveText(`전체 ${TXT.length}자 / 100자`);
  await ta.fill(ED);
  // 저장하지 않은 고침은 띠 대신 머리 저장 표시(항목 170) — 저장 단추가 켜짐
  await expect(page.getByText("저장하지 않은 고친 글이 있습니다.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "저장", exact: true })).toBeEnabled();
  await expect(page.locator(".ps-cnt.over")).toHaveCount(1); // 100자 넘으면 빨강(저장은 됨)
  await expect(page.locator(".ps-cnt.over"), "색만이 아니라 글로도").toContainText("제한을 넘었습니다(저장은 됩니다)");
  // 그사이 학생이 저장 → 덮어쓰기 경고
  await db`insert into admission.essays (track_id, school_name, question_label, content, writer) values (${S.tA}, ${SCH}, ${Q1}, ${"가상 학생이 그사이 쓴 글"}, '학생')`;
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await okAsk(page, "자소서 저장", "저장");
  const w = dlg(page, "다른 분이 먼저 저장했습니다");
  await expect(w).toContainText("학생이 이 학생의 자소서를 먼저 저장했습니다");
  await w.getByRole("button", { name: "그래도 저장" }).click();
  await expect(page.locator(".toast").last()).toContainText("저장했습니다.");
  await expect.poll(async () => (await db`select writer, content from admission.essays where track_id = ${S.tA} order by id desc limit 1`)[0]).toEqual({ writer: "선생님", content: ED });
  // 주 단추 [저장하기]는 머리 오른쪽(34px .btn.pri 하나) · 저장 표시는 서버가 답한 뒤 '저장됨'
  await expect(page.locator(".head").getByRole("button", { name: "저장", exact: true })).toHaveClass(/btn pri/);
  await expect(page.locator(".btn.pri")).toHaveCount(1);
  await expect(page.locator(".head .savest")).toHaveText("저장됨");
  await sizes(page, "편집창");
  // 과거 버전: 최신부터, 선생님 저장 표시
  const hist = page.getByRole("combobox", { name: "이전 버전" });
  await expect(hist.locator("option")).toHaveText([/이전 버전 4개/, /선생님\(자소입력\) 저장 \(최신\)/, /학생 저장/, /선생님\(원장\) 저장/, /학생 저장/]);
  // 세부 문항: 칸마다 제목·글자 수
  await page.getByRole("combobox", { name: "문항" }).selectOption(`${SCH}|${Q2}`);
  await page.getByRole("textbox", { name: "가상 소문항 1" }).fill("가상 소문항 첫째 글");
  await page.getByRole("textbox", { name: "가상 소문항 2" }).fill("가상 둘째");
  await expect(page.locator(".ps-part .ps-cnt")).toHaveText(["11자 / 50자", "5자 / 50자"]);
  await expect(page.locator(".ps-cnt").last()).toHaveText("전체 16자 / 100자");
  // 피드백(같은 저장 단추로)
  await page.getByRole("tab", { name: "선생님 의견" }).click();
  await page.getByRole("textbox", { name: "문항별 선생님 의견" }).fill("가상 피드백 글");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(dlg(page, "자소서 저장")).toContainText(`글: ${Q2} · 선생님 의견: ${Q2}`);
  await okAsk(page, "자소서 저장", "저장");
  await expect(page.locator(".toast").last()).toContainText("저장했습니다.");
  await expect.poll(async () => (await db`select content from admission.essays where track_id = ${S.tA} and question_label = ${Q2}`)[0]?.content).toBe("가상 소문항 첫째 글[상세분할]가상 둘째");
  await expect.poll(async () => (await db`select feedback from admission.essay_feedback where track_id = ${S.tA} and question_label = ${Q2}`)[0]?.feedback).toBe("가상 피드백 글");
  // 저장 실패(연결 끊김 흉내): 고친 글은 칸에 그대로 · 머리 표시 '저장 안 됨' → 눌러서 다시 → 서버가 답한 뒤에만 '저장됨'
  await page.route(API, (r) => { let a = ""; try { a = r.request().postDataJSON()?.action ?? ""; } catch { /* 무시 */ } return a === "admEssaySave" ? r.abort() : r.fallback(); });
  await page.getByRole("textbox", { name: "가상 소문항 2" }).fill("가상 둘째 고침");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await okAsk(page, "자소서 저장", "저장");
  await expect(page.locator(".head .savest")).toHaveText("저장 안 됨");
  await expect(page.getByRole("textbox", { name: "가상 소문항 2" })).toHaveValue("가상 둘째 고침");
  // 실패 0.3초 뒤에 뜨는 띠를 기다린 뒤 다시 누른다(그 안에 누르면 띠가 안 떠, 빠른 컴퓨터에서만 통과하던 자리) → 바로 그 저장이 다시 되면 띠도 거둔다(총괄 12-31)
  await expect(page.locator("#net .net-band")).toContainText("저장됐는지 알 수 없습니다");
  await page.unroute(API);
  await page.locator(".head").getByRole("button", { name: /저장 안 됨/ }).click();
  await okAsk(page, "자소서 저장", "저장");
  await expect(page.locator(".head .savest")).toHaveText("저장됨");
  await expect(page.locator("#net .net-band"), "같은 저장이 다시 됨 → 띠 없음").toHaveCount(0);
  await expect.poll(async () => (await db`select content from admission.essays where track_id = ${S.tA} and question_label = ${Q2} order by id desc limit 1`)[0]?.content).toBe("가상 소문항 첫째 글[상세분할]가상 둘째 고침");
  // 첨삭: 문장 고르기 → 색·메모
  await page.getByRole("combobox", { name: "문항" }).selectOption(`${SCH}|${Q1}`);
  await page.getByRole("tab", { name: /문장 표시/ }).click();
  await expect(page.locator(".ps-alist li")).toContainText(["가상 첨삭 메모"]);
  await expect(page.locator("mark.ps-mk.blue")).toHaveText("1탐구를 좋아해서");
  await page.getByRole("textbox", { name: "자소서 글" }).evaluate((el: HTMLTextAreaElement) => { const s = el.value.indexOf("가상 실험"); el.focus(); el.setSelectionRange(s, s + 5); el.dispatchEvent(new Event("mouseup", { bubbles: true })); });
  await page.getByRole("button", { name: "색·메모 달기" }).click();
  const ad = dlg(page, "첨삭 달기");
  await ad.getByRole("radio", { name: /초록/ }).click();
  await ad.getByLabel("메모(2,000자까지)").fill("가상 둘째 첨삭");
  await ad.getByRole("button", { name: "저장" }).click();
  await expect(page.locator(".toast").last()).toContainText("첨삭을 달았습니다.");
  await expect(page.locator("mark.ps-mk.green")).toContainText("가상 실험");
  await expect.poll(async () => (await db`select quote, color from admission.annotations where track_id = ${S.tA} order by id desc limit 1`)[0]).toEqual({ quote: "가상 실험", color: "green" });
  // 두 선생님이 같은 첨삭을 고침(총괄 msg_359c0fe7c4a9): 창을 연 사이 다른 선생님이 먼저 고침 → 창 안에 까닭(예상질문 답 첨삭과 같은 글) · 쓴 메모 그대로 ·
  //   저장 막힘 · 앞 사람 글이 남음 → [새로 불러오기] 하면 앞 사람 글이 보임
  await page.locator(".ps-alist li").filter({ hasText: "가상 첨삭 메모" }).getByRole("button", { name: "고치기" }).click();
  const fixDlg = dlg(page, "첨삭 고치기");
  await fixDlg.getByLabel("메모(2,000자까지)").fill("가상 늦은 메모");
  await db`update admission.annotations set memo = '가상 다른 선생님 메모', updated_at = updated_at + interval '1 second' where track_id = ${S.tA} and memo = '가상 첨삭 메모'`;
  await fixDlg.getByRole("button", { name: "저장" }).click();
  await expect(fixDlg.getByRole("alert")).toContainText("다른 분이 이 첨삭을 먼저 고쳤습니다. 다시 불러온 뒤 고치세요.");
  await expect(fixDlg.getByLabel("메모(2,000자까지)"), "쓴 메모 그대로").toHaveValue("가상 늦은 메모");
  await expect(fixDlg.getByRole("button", { name: "저장" })).toBeDisabled();
  expect((await db`select count(*)::int as n from admission.annotations where track_id = ${S.tA} and memo = '가상 다른 선생님 메모'`)[0].n, "앞 사람 글이 남음").toBe(1);
  await shot(page, "02a_첨삭_동시고침");
  await fixDlg.getByRole("button", { name: "다시 불러오기" }).click();
  await expect(fixDlg).toHaveCount(0);
  await page.getByRole("tab", { name: /문장 표시/ }).click();
  await expect(page.locator(".ps-alist li")).toContainText(["가상 다른 선생님 메모"]);
  // AI: 가상 결과는 제목·목록·굵게로 보임 · 지시문이 없으면 쉬운 말로 멈춤(AI 를 부르지 않음)
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  await page.reload();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await page.getByRole("tab", { name: "AI 의견 받기" }).click();
  const res = page.getByLabel("AI 의견 받기 결과");
  await expect(res.locator("h4")).toHaveText("가상 AI 결과");
  await expect(res.locator("li b")).toHaveText("가상 굵은 조언");
  await expect(res, "나눔줄(---)은 글자로 보이지 않음").not.toContainText("---");
  await expect(res).toContainText("가상 둘째 조언");
  await expect(res, "그림 글자는 보일 때 뗌(원장님 12-18)").not.toContainText(/\p{Extended_Pictographic}/u);
  await prPhoto(page, 910, "essay-ai-help");
  // 지시문이 없으면 단추를 잠그고 까닭 한 줄(공용 ailock.ts — 서버가 응답 ready 에 시작할 때와 같은 판정을 실음). 입력 권한은 설정 링크 없음(설정은 관리 화면)
  await expect(page.locator(".ps-side").getByRole("button", { name: "AI 의견 받기" })).toBeDisabled();
  const why = page.locator(".ps-side [data-ai-block=prompt_missing]");
  await expect(why).toContainText("AI 지시문이 아직 없습니다(자소서 AI 의견 받기)");
  await expect(why.getByRole("link")).toHaveCount(0);
  // 서버도 그대로 멈춤(잠금을 건너뛰고 보내도 AI 를 부르지 않음)
  await expect(call(page.request, "admEssayAi", { track_id: S.tA, kind: "help", school: SCH, label: Q1, text: ED, req: "lock-check" }, S.owner)).rejects.toThrow("AI 지시문이 아직 없습니다(자소서 AI 의견 받기)");
  expect((await db`select count(*)::int as n from core.jobs where kind like 'essay_%'`)[0].n, "작업을 만들지 않음").toBe(0);
  await clean(page, "편집창");
  await shot(page, "02_편집창_AI");
  // 선생님 잠금
  await page.getByRole("button", { name: "학생이 못 고치게 하기" }).click();
  const ld = dlg(page, "학생이 못 고치게 하기");
  await ld.getByLabel(/학생에게 보일 메모/).fill("가상 잠금 메모");
  // 잠그지 못하면 창이 닫히지 않고 까닭이 보이며 쓴 메모가 남음 → 그대로 다시 누르면 잠김
  const no = (r: Route) => (r.request().postData() ?? "").includes('"admEssayLock"') ? r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false, error: "가상 잠금 실패" }) }) : r.fallback();
  await page.route("**/*", no);
  await ld.getByRole("button", { name: "못 고치게 하기" }).click();
  await expect(ld.getByRole("alert")).toBeVisible();
  await expect(ld.getByLabel(/학생에게 보일 메모/)).toHaveValue("가상 잠금 메모");
  await shot(page, "02_잠금_실패");
  await page.unroute("**/*", no);
  await ld.getByRole("button", { name: "못 고치게 하기" }).click();
  await expect(ld).toHaveCount(0);
  await expect(page.locator(".toast").last()).toContainText("학생은 이제 읽기만 할 수 있습니다.");
  await expect(page.locator(".head")).toContainText("학생이 못 고침");
  await expect(page.locator(".head"), "그림 글자 없음(항목 170)").not.toContainText("🔒");
  await expect(page.getByText("메모: 가상 잠금 메모")).toBeVisible();
  await page.getByRole("tab", { name: /문장 표시/ }).click();
  await clean(page, "편집창(잠금)");
  await shot(page, "03_편집창_잠금_첨삭");
  sql(`update core.settings set value = '""'::jsonb where key = 'gemini_key'`);
});

test("고친 글을 두고 다른 화면에 갔다 오면 이어서 · 목록에 잠금 배지", async ({ page }) => {
  await open(page, "es-ed@test.kr", edUrl());
  await page.getByRole("textbox", { name: "자소서 글" }).fill("가상 저장 안 한 글");
  await page.locator(".head .crumb").getByRole("link", { name: "자소서" }).click(); // 경로 = 지금 입시 메뉴(누르면 그 목록, 항목 117)
  await expect(page.locator(".toast").last()).toContainText("저장하지 않은 자소서 글이 이 창에 남아 있습니다.");
  await essayView(page);
  await expect(row(page, "가상자갑").locator(".chip.warn", { hasText: /^학생이 못 고침$/ })).toBeVisible(); // 잠금 칩 글 자체를 보는 시험 // 잠금 칩은 상태 칸 끝(그림 글자 없이, 항목 170)
  await row(page, "가상자갑").locator("td").first().click(); // 줄을 누르면 편집창(작성전 줄도 — [첨삭] · [자소서 보기] 칸은 '-', 총괄 msg_26c80c9147f9)
  await expect(page.getByRole("textbox", { name: "자소서 글" })).toHaveValue("가상 저장 안 한 글");
  // 로그아웃도 먼저 묻는다(창 닫기 경고만 거는 화면): [머무르기]면 글 그대로 · [버리고 로그아웃]이면 로그인 화면
  const out = page.getByRole("dialog", { name: "로그아웃할까요?" });
  await pressLogout(page);
  await expect(out).toContainText("저장하지 않은 내용이 있거나 저장하는 중입니다.");
  await prPhoto(page, 885, "logout-essay");
  await out.getByRole("button", { name: "머무르기" }).click();
  await expect(page.getByRole("textbox", { name: "자소서 글" })).toHaveValue("가상 저장 안 한 글");
  await pressLogout(page);
  await out.getByRole("button", { name: "버리고 로그아웃" }).click();
  await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible();
});

test("뷰어·인쇄: 지원학교 문항마다 저장된 글(세부 문항은 제목) · 인쇄 때 위·왼쪽 칸 숨김", async ({ page }) => {
  await open(page, "es-vw@test.kr", `${edUrl()}/view`);
  await expect(page.getByRole("heading", { name: "가상자갑 학생의 자소서" })).toBeVisible();
  await expect(page.locator(".ev-q h2")).toHaveText([`[${Q1}]`, `[${Q2}]`]);
  await expect(page.locator(".ev-q").nth(0)).toContainText(ED);
  await expect(page.locator(".ev-part b")).toHaveText(["[가상 소문항 1]", "[가상 소문항 2]"]);
  // 머리(공용 head): 경로 = 지금 입시 메뉴(자소서) · 제목 = 학생 이름 · 주 단추 하나 [인쇄]
  await expect(page.locator(".head h1")).toHaveText("가상자갑");
  await expect(page.locator(".head .crumb")).toHaveText("자소서");
  await expect(page.locator(".head").getByRole("button", { name: "인쇄", exact: true })).toHaveClass(/pri/);
  expect((await page.locator(".head .hrow button").allInnerTexts()).slice(-2), "차례는 어디서나 [인쇄] [PDF로 저장]").toEqual(["인쇄", "PDF로 저장"]);
  await expect(page.locator(".btn.pri")).toHaveCount(1);
  await clean(page, "뷰어");
  await sizes(page, "뷰어");
  await shot(page, "04_뷰어");
  // [인쇄] = 공용 종이 틀(둘러보기 12-17 결정 3): 머리 제목 '자기소개서' · 누구 것인지 한 줄 · 글 그대로 · 학교 고르기 단추는 종이에 없음 · 인쇄 창 파일 이름 = [자소서] 이름(학교)
  await page.evaluate(() => { const w = window as unknown as { __pt: string[] }; w.__pt = []; window.print = () => { w.__pt.push(document.title); }; });
  await page.locator(".head").getByRole("button", { name: "인쇄", exact: true }).click();
  const pp = page.locator("#paper-print .paper");
  await expect(pp).toHaveCount(1);
  await expect(pp.locator(".paper-title")).toHaveText("자기소개서");
  // 누구 것인지 한 줄 끝에 날짜 기준 · 본문 첫머리 제목·정보 두 줄은 종이에서 빠짐(같은 정보 두 번 — 항목 170 A10)
  const yr = await page.locator(".ev-meta").first().evaluate((e) => /(\d{4})학년도/.exec(e.textContent ?? "")?.[1]);
  await expect(pp.locator(".paper-info")).toHaveText(new RegExp(`^가상자갑 · 지원학교 ${SCH} · ${yr}학년도 입시 · \\d{4}-\\d{2}-\\d{2} \\(.\\) 기준$`));
  await expect(pp.locator(".ev-q").nth(0)).toContainText(ED);
  await expect(pp.locator("button")).toHaveCount(0);
  await page.emulateMedia({ media: "print" });
  await expect(pp.locator(".ev-title")).toBeHidden();
  await expect(pp.locator(".ev-meta")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: string[] }).__pt)).toEqual([`[자소서] 가상자갑(${SCH})`]);
  await expect(pp, "여백 칸을 그리는 브라우저(Chrome): 쪽 여백 칸에 꼬리 · 종이 안 꼬리는 인쇄에서 뺌").toHaveClass(/\bmbox\b/);
  await auditPrint(page, `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`, "A_자소서보기_선생님"); // 인쇄물 점검(A4 미리보기)
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#paper-print")).toHaveCount(0);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".top")).toBeHidden();
  await expect(page.locator(".head")).toBeHidden();
  await shot(page, "05_뷰어_인쇄");
  await page.emulateMedia({ media: "screen" });
  await savedPdf(page, page.locator(".head").getByRole("button", { name: "PDF로 저장", exact: true }), `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/print_all`, "A_자소서보기_선생님", `[자소서] 가상자갑(${SCH}).pdf`); // 인쇄 창 없이 바로 파일로
  await prPhoto(page, 852, "essay-view", 1280);
  await prPhoto(page, 942, "essay-view"); await prPhoto(page, 942, "essay-view-1280", 1280); await prPhoto(page, 942, "essay-view-390", 390);
  // 쪽 여백 칸을 못 그리는 브라우저(Firefox·Safari 흉내): 흐르는 종이는 쪽 이름 · 여백 칸 꾸밈 없이 종이 안 꼬리 그대로 인쇄
  await page.addInitScript(noMarginBoxes);
  await page.reload();
  await page.evaluate(() => { const w = window as unknown as { __pt: string[] }; w.__pt = []; window.print = () => { w.__pt.push(document.title); }; });
  await page.locator(".head").getByRole("button", { name: "인쇄", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pt: string[] }).__pt.length)).toBe(1);
  await expect(pp).not.toHaveClass(/\bmbox\b/);
  expect(await pp.evaluate((e) => (e as HTMLElement).style.getPropertyValue("page")), "쪽 이름 없음").toBe("");
  expect(await page.evaluate(() => [...document.querySelectorAll("head style")].some((x) => (x.textContent ?? "").includes("@page paper-flow-"))), "여백 칸 꾸밈 없음").toBe(false);
  await page.emulateMedia({ media: "print" });
  await expect(pp.locator(".paper-f"), "종이 안 꼬리(만든 날 · 작업공간)가 인쇄에 남음").toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#paper-print")).toHaveCount(0);
});

test("권한: 열람은 읽기만(저장·잠금·AI 단추 없음) · 맡지 않은 센터 학생은 열 수 없음 · 반려는 관리", async ({ page, browser }) => {
  await open(page, "es-vw@test.kr", edUrl());
  await expect(page.getByRole("textbox", { name: "자소서 글" })).toHaveAttribute("readonly", "");
  // 잠긴 까닭이 보임(둘러보기 12-17 — 전에는 회색 칸만 있고 왜 못 고치는지 없었음)
  // 까닭은 한 줄만(항목 170 — 최종 제출 > 선생님 잠금 > 끝낸 학생 > 열람): 앞 시험이 잠근 채라 잠금 줄이 먼저, 잠금을 풀면 열람 줄
  await expect(page.getByText("메모: 가상 잠금 메모")).toBeVisible();
  await expect(page.getByTestId("essay-viewer")).toHaveCount(0);
  sql(`update admission.profiles set essay_teacher_lock = false where track_id = ${S.tA}`);
  await page.reload();
  await expect(page.getByTestId("essay-viewer")).toHaveText("열람 권한이라 볼 수만 있습니다(고치려면 관리자에게 입력 권한 요청).");
  sql(`update admission.profiles set essay_teacher_lock = true where track_id = ${S.tA}`); // 뒤 시험이 보던 상태 그대로
  for (const b of ["저장", "학생이 못 고치게 하기", "다시 고치게 하기"]) await expect(page.getByRole("button", { name: b, exact: b === "저장" })).toHaveCount(0);
  // 열람은 AI 도움받기·체크리스트 탭 자체가 없음(피드백·첨삭만 — 입시 둘러보기 117)
  for (const t of ["AI 의견 받기", "빠진 것 점검"]) await expect(page.locator(".ps-side").getByRole("tab", { name: t })).toHaveCount(0);
  const p2 = await browser.newPage();
  await open(p2, "es-sed@test.kr", edUrl("B"));
  await expect(p2.getByText("입시 관리 학생이 아닙니다")).toBeVisible();
  // 손으로 고친 주소(학생 번호와 등록 줄이 다름): '불러오는 중'에 멈추지 않고 알림(PR #56 검수 알림)
  await p2.goto(`/#/weiz/essay/${S.B}/${S.tA}`);
  await expect(p2.getByText("주소의 학생과 입시 등록이 서로 맞지 않습니다")).toBeVisible();
  // 등록 번호가 없거나 숫자가 아닌 주소: 서버를 부르지 않고 '없는 화면' 안내(마지막 검수 낮음-3 — 전에는 400 요청이 끝없이 되풀이)
  let bad400 = 0;
  p2.on("response", (r) => { if (r.status() === 400) bad400++; });
  for (const tail of ["essay", "essay/abc", "interview", "interview/0"]) {
    await p2.goto(`/#/weiz/record/${S.B}/${tail}`);
    await expect(p2.getByTestId("denied"), tail).toHaveAttribute("data-kind", "missing");
    await expect(p2.getByTestId("denied")).toContainText("‘입시’에 그런 화면이 없습니다");
  }
  await p2.waitForTimeout(500);
  expect(bad400, "400 응답 없음").toBe(0);
  await p2.close();
  sql(`update admission.profiles set essay_status = '최종제출' where track_id = ${S.tA}`);
  const p3 = await browser.newPage();
  await open(p3, "es-ed@test.kr", edUrl());
  await expect(p3.getByRole("button", { name: /다시 고치게 돌려주기/ })).toHaveCount(0);
  await p3.close();
  const p4 = await browser.newPage();
  await open(p4, "es-ad@test.kr", edUrl());
  await p4.getByRole("button", { name: /다시 고치게 돌려주기/ }).click();
  await okAsk(p4, "다시 고치게 돌려주기", "돌려주기");
  await expect(p4.locator(".head")).toContainText("작성중");
  await p4.close();
});

// #163 검수 L2: 두 칸 → 한 칸 기준을 900 → 767px 로 옮겨(화면 폭 기준 넷) 768~900px 은 두 칸이 됐다 — 그 폭에서 넘침·겹침이 없는지
test("중간 폭(768·900px): 편집창 두 칸 · 옆으로 밀리지 않음 · 겹침 없음", async ({ page }) => {
  await open(page, "es-ad@test.kr", edUrl());
  for (const w of [768, 900]) {
    await page.setViewportSize({ width: w, height: 900 });
    await expect(page.locator(".ps-grid.three"), `${w}: 좁힌 폭으로 다시 그려짐`).toHaveCount(0); // 1200 부터는 세 칸 — 두 칸으로 바뀌기 전에 재면 앞 폭의 자리와 섞인다
    await expect(page.locator(".ps-main")).toBeVisible();
    const [a, b] = [await page.locator(".ps-main").boundingBox(), await page.locator(".ps-side").boundingBox()];
    expect(b!.x, `${w}: 오른쪽 칸이 옆에`).toBeGreaterThanOrEqual(a!.x + a!.width - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${w}: 옆으로 밀리지 않음`).toBe(true);
    await clean(page, `편집창 ${w}`);
    await shot(page, `06m_편집창_${w}`);
  }
});

test("빠진 것 점검 결과(작업공간 A): 상태 글은 완료 · 보완 · 위기(대괄호 없음 — 작업공간 B 와 같은 글, 대조표 69번)", async ({ page }) => {
  const body = JSON.stringify({ exclusions: { found: false, detail: "" }, checklist: ["완료", "보완", "위기"].map((status, i) => ({ category: `가상 항목 ${i + 1}`, status, feedback: "가상 확인" })) });
  await db`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model) values (${S.tA}, 'checklist', ${SCH}, ${Q1}, ${body}, 'test-model')`;
  try {
    await open(page, "es-ad@test.kr", edUrl());
    await expect(page.locator(".ps-chk .ck-st"), "폭 1200 부터는 왼쪽 칸에 늘 보임").toHaveText(["완료", "보완", "위기"]);
    await prPhoto(page, 898, "checklist-a");
  } finally {
    await db`delete from admission.ai_results where track_id = ${S.tA} and kind = 'checklist' and model = 'test-model'`;
  }
});

test("처음 저장하면 탭 이름 아래 한 줄이 새로 고침 없이 '저장 월.일'로 바뀜", async ({ page }) => {
  await open(page, "es-ad@test.kr", edUrl("B"));
  const under = page.locator(".head .tabs a[data-tab=essay] small");
  await expect(under).toHaveText("기록 없음");
  await page.getByRole("textbox", { name: "자소서 글" }).fill("가상 첫 글입니다.");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await okAsk(page, "자소서 저장", "저장");
  await expect(page.locator(".toast").last()).toContainText("저장했습니다.");
  await expect(under).toHaveText(/^저장 \d{1,2}\.\d{1,2}$/);
  await db`delete from admission.essays where track_id = ${S.tB}`; // 앞뒤 시험이 보던 상태 그대로
});

test("좁은 화면(390px): 편집창 한 칸 · 옆으로 밀리지 않음", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "es-ad@test.kr", edUrl());
  const [a, b] = [await page.locator(".ps-main").boundingBox(), await page.locator(".ps-side").boundingBox()];
  expect(b!.y, "오른쪽 칸이 아래로").toBeGreaterThan(a!.y + a!.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "옆으로 밀리지 않음").toBe(true);
  await shot(page, "06_편집창_390");
  // 지적 2(PR #111 검수): 뷰어 머리 아래 '… · 2026-12-12 (토) 기준' 의 날짜가 390px 에서 가운데 꺾이지 않음(표_꺾임 0건)
  await page.goto(`${edUrl()}/view`);
  await expect(page.locator(".ev-meta")).toBeVisible();
  await clean(page, "뷰어 390");
  await shot(page, "07_뷰어_390");
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
});

// 6-B: 첨삭 위치 계산을 공용 annot_layout.ts 로 옮겼다. 옮기기 전 코드(essayside.ts layout · essayedit.ts pick · stuedit.ts annots, redesign e3f29b7)를 그대로 떼어 와
//   무작위 가상 글·첨삭·고르기로 새 함수와 결과를 견준다(차이 0). 화면이 필요 없는 계산 시험.
test("첨삭 위치 계산(annot_layout): 옮기기 전 코드와 무작위 2,000건 결과가 같음", () => {
  const SP = "[상세분할]";
  // ── 옮기기 전 코드(그대로) ──
  const oldLayout = (full: string, list: { quote: string; occurrence: number }[]) => {
    const nth = (q: string, n: number) => { let i = -1; for (let k = 0; k <= n; k++) { i = full.indexOf(q, i + 1); if (i < 0) return -1; } return i; };
    const xs = list.map((a) => { const s = nth(a.quote, a.occurrence); return { a, s, e: s >= 0 ? s + a.quote.length : -1, overlap: false, no: 0 }; });
    const found = xs.filter((x) => x.s >= 0).sort((x, y) => x.s - y.s || y.e - x.e), lost = xs.filter((x) => x.s < 0);
    const shown: typeof xs = [];
    let end = -1;
    for (const x of found) { x.overlap = x.s < end; if (!x.overlap) { shown.push(x); end = x.e; } }
    const ordered = [...found, ...lost];
    ordered.forEach((x, i) => { x.no = i + 1; });
    return { shown, ordered };
  };
  const oldStuPieces = (full: string, list: { quote: string; occurrence: number }[]) => {
    const nth = (q: string, n: number) => { let i = -1; for (let k = 0; k <= n; k++) { i = full.indexOf(q, i + 1); if (i < 0) return -1; } return i; };
    const xs = list.map((a) => { const s = nth(a.quote, a.occurrence); return { a, s, e: s >= 0 ? s + a.quote.length : -1, no: 0 }; });
    const found = xs.filter((x) => x.s >= 0).sort((x, y) => x.s - y.s || y.e - x.e), lost = xs.filter((x) => x.s < 0);
    [...found, ...lost].forEach((x, i) => { x.no = i + 1; });
    const parts: string[] = [];
    let at = 0;
    for (const x of found) { if (x.s < at) continue; parts.push(full.slice(at, x.s)); parts.push(`<${x.no}:${full.slice(x.s, x.e)}>`); at = x.e; }
    parts.push(full.slice(at));
    return { parts, list: [...found, ...lost].map((x) => `${x.no}|${x.s}|${x.a.quote}`) };
  };
  const oldPick = (value: string, ss: number, se: number, parts: string[] | null, i: number) => {
    const full = parts ? parts.map((p) => p.trim()).join(SP) : value;
    let base = 0, lead = 0;
    if (parts) { for (let j = 0; j < i; j++) base += parts[j].trim().length + SP.length; lead = value.length - value.replace(/^\s+/, "").length; }
    let s = base + Math.max(0, ss - lead), t = base + Math.max(0, se - lead);
    while (s < t && /\s/.test(full.charAt(s))) s++;
    while (t > s && /\s/.test(full.charAt(t - 1))) t--;
    const quote = full.slice(s, t);
    if (!quote || quote.includes(SP) || quote.length > 2000) return null;
    let occ = 0, k = full.indexOf(quote); while (k >= 0 && k < s) { occ++; k = full.indexOf(quote, k + 1); }
    return { quote, occurrence: occ };
  };
  // ── 무작위 가상 자료(같은 씨앗이면 같은 자료) ──
  let seed = 20261212;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % n; }; // 아래 자리는 고르게 섞이지 않아 위 자리를 씀
  const WORDS = ["가상", "탐구", "실험", " ", "  ", "\n", "문장", "을", "했다.", "가상 탐구", "과학"];
  const make = (n: number) => Array.from({ length: n }, () => WORDS[rnd(WORDS.length)]).join("");
  const S2 = (x: unknown) => JSON.stringify(x);
  let checked = 0;
  const bad: string[] = [];
  const same = (a: string, b: string, what: string) => { if (a !== b && bad.length < 5) bad.push(`${what}: ${a} ≠ ${b}`); };
  for (let round = 0; round < 2000; round++) {
    const parts = rnd(3) === 0 ? [make(4 + rnd(12)), make(4 + rnd(12))] : null;
    const value = parts ? parts[rnd(2)] : make(5 + rnd(25));
    const full = parts ? parts.map((p) => p.trim()).join(SP) : value;
    const list = Array.from({ length: rnd(6) }, () => {
      // 시작 자리를 앞쪽 몇 글자로 자주 모아 같은 자리·겹치는 첨삭(겹침·길이 순서)이 많이 나오게
      const s = rnd(2) === 0 ? rnd(Math.max(1, Math.min(full.length, 4))) : rnd(Math.max(1, full.length)), q = full.slice(s, s + 1 + rnd(8)) || "없는 문장";
      return { quote: rnd(5) === 0 ? "가상 사라진 문장" : q, occurrence: rnd(4) === 0 ? 1 + rnd(2) : 0, color: (["red", "green", "blue"] as const)[rnd(3)], memo: `가상 메모 ${round}` };
    });
    const o = oldLayout(full, list), n = layoutAnnots(full, list);
    same(S2(n.shown.map((x) => [x.s, x.e, x.no, x.a.quote])), S2(o.shown.map((x) => [x.s, x.e, x.no, x.a.quote])), `칠할 것 ${round}`);
    same(S2(n.ordered.map((x) => [x.s, x.e, x.no, x.overlap, x.a.quote])), S2(o.ordered.map((x) => [x.s, x.e, x.no, x.overlap, x.a.quote])), `목록 ${round}`);
    const os = oldStuPieces(full, list);
    same(S2(annotPieces(full, n.shown).map((p) => (typeof p === "string" ? p : `<${p.no}:${full.slice(p.s, p.e)}>`))), S2(os.parts), `학생 미리 보기 ${round}`);
    same(S2(n.ordered.map((x) => `${x.no}|${x.s}|${x.a.quote}`)), S2(os.list), `학생 목록 ${round}`);
    const i = parts ? rnd(2) : 0, v = parts ? parts[i] : value, a = rnd(v.length + 1), b = a + rnd(v.length - a + 1);
    same(S2(pickQuote(v, a, b, parts, i, SP)), S2(oldPick(v, a, b, parts, i)), `고르기 ${round}`);
    checked++;
  }
  expect(bad, "옮기기 전 코드와 차이 0").toEqual([]);
  expect(checked).toBe(2000);
});
