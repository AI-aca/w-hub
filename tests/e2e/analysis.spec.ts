// 5-D 화면 시험: 분석 › 문항 — 사이드바 고르기·문항 입력(저장·저장 안 됨 표시·빈 줄 빼기)·다른 분이 먼저 저장 경고·엑셀(CSV) 업로드와 업로드 전으로 되돌리기·
// 직전 저장본 띠·문항 리포트(범례 글자색 = 기본 글자색, 이미지·PDF 파일 이름)·출제 통계(이미지 파일 이름)·시험 목록·설정(관리)·열람은 보기만.
// 값 하나하나의 원본 대조는 paper_compare.spec.ts. analysis 영역은 운영에서 꺼져 있고(ready=false) 이 시험에서만 켠다.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Download, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 분석 화면 열고 송도 · 학년도 · 문항중 · 2학년 · 1학기 중간 고르기 */
async function open(page: Page, email: string, tab = "input", exam = true) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(`/#/weiz/analysis/${tab}`);
  await page.getByLabel("센터", { exact: true }).selectOption({ label: "송도" });
  await page.getByLabel("학년도", { exact: true }).selectOption(String(year));
  const sc = page.getByLabel("학교", { exact: true });
  await sc.selectOption((await sc.locator("option", { hasText: "문항중" }).getAttribute("value"))!);
  await page.getByRole("group", { name: "학년", exact: true }).getByRole("button", { name: "2학년" }).click();
  if (exam) await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
}
const key = () => ({ school_id: S.school, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" });

test("준비: 분석 영역 켜기·계정(관리·입력·열람)·과목·학교·선택 목록", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'analysis'`);
  S.owner = await token(request, "owner@test.kr");
  const centers = (await call(request, S.owner, "me")).centers as J[];
  S.c = Object.fromEntries(centers.map((c) => [`${c.workspace_id}:${c.name}`, c.id]));
  for (const [e, role] of [["an-adm@test.kr", "admin"], ["an-ed@test.kr", "editor"], ["an-ed2@test.kr", "editor"], ["an-vw@test.kr", "viewer"]]) {
    await token(request, e);
    await call(request, S.owner, "userSave", { email: e, status: "approved", memberships: [{ workspace_id: "weiz", area: "analysis", role, center_ids: null }] });
  }
  const cid = S.c["weiz:송도"];
  await call(request, S.owner, "naesinSubjectSave", { center_id: cid, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${cid}, '문항중', '중')`);
  const boot = await call(request, S.owner, "naesinBoot", { area: "analysis" });
  S.school = (boot.schools as J[]).find((s) => s.name === "문항중")!.id;
  for (const [kind, names] of [["form", ["객관식", "서술형"]], ["qtype", ["계산", "추론", "개념"]], ["difficulty", ["상", "중", "하"]],
    ["unit", ["[중2] 수와 식 (22개정)", "[중2] 일차함수 (22개정)", "[중1] 정수 (22개정)"]]] as [string, string[]][]) {
    await call(request, S.owner, "anaCodesSave", { kind, subject: "수학", level: "중", names });
  }
});

test("문항 입력(입력 권한): 새 시험 5줄 → 한 줄 채우면 '저장 안 됨' → 저장(빈 줄은 빠짐) → 단원 목록은 그 학년·개정만", async ({ page }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.locator("h2")).toHaveText("문항중 2학년 1학기 중간고사");
  await expect(main.getByRole("table", { name: "문항 입력 표" }).locator("tbody tr")).toHaveCount(5);
  await expect(main.getByLabel("1번째 줄 단원").locator("option")).toHaveText(["", "[중2] 수와 식 (22개정)", "[중2] 일차함수 (22개정)"]);
  await main.getByLabel("1번째 줄 번호").fill("1");
  await main.getByLabel("1번째 줄 형태").selectOption("객관식");
  await main.getByLabel("1번째 줄 유형").selectOption("계산");
  await main.getByLabel("1번째 줄 단원").selectOption("[중2] 일차함수 (22개정)");
  await main.getByLabel("1번째 줄 난이도").selectOption("상");
  await main.getByLabel("1번째 줄 문항 내용").fill("기울기 구하기");
  await main.getByLabel("문항 분석 총평").fill("기본 개념 위주의 시험입니다.");
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toBeVisible();
  await shot(page, "90_분석_문항입력_저장전");
  await main.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByText("저장했습니다. (1문항)")).toBeVisible();
  await expect(main.getByRole("table", { name: "문항 입력 표" }).locator("tbody tr")).toHaveCount(1);
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toHaveCount(0);
  await expect(page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" })).toHaveAttribute("title", "1문항 · 총평") // 기록 있는 시험 표시(조건 줄);
  await shot(page, "91_분석_문항입력_저장후");
});

test("다른 분이 먼저 저장: 저장 누르면 경고 창(최신 불러오기/덮어쓰기/취소) → 최신 내용 불러오기, 직전 저장본 띠", async ({ page, request }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("1번째 줄 문항 내용")).toHaveValue("기울기 구하기");
  const other = await token(request, "an-ed2@test.kr");
  const st = await call(request, other, "anaStamp", key());
  await call(request, other, "anaSave", { ...key(), base: st.ver, comment: "다른 분 총평", questions: [{ no: "1", content: "다른 분 문항" }, { no: "2", content: "둘째" }] });
  await main.getByLabel("1번째 줄 문항 내용").fill("내가 고친 문항");
  await main.getByRole("button", { name: "저장", exact: true }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toContainText("다른 분(an-ed2@test.kr)이 먼저 저장했습니다(2문항)");
  await expect(dlg.getByRole("button", { name: "내 내용으로 덮어쓰기" })).toBeVisible();
  await shot(page, "92_분석_저장충돌_경고");
  await dlg.getByRole("button", { name: "최신 내용 불러오기" }).click();
  await expect(main.getByLabel("1번째 줄 문항 내용")).toHaveValue("다른 분 문항");
  await expect(main.getByLabel("문항 분석 총평")).toHaveValue("다른 분 총평");
  await expect(main.locator(".an-bar.bk")).toContainText("직전 저장본 보관 중");
  await expect(main.locator(".an-bar.bk")).toContainText("1문항");
  await shot(page, "93_분석_최신불러오기_직전저장본");
});

test("저장 실패(품질 5-D): 창으로 알리고 입력은 그대로·임시 저장본, [다시 저장] → 저장. AI 키가 없으면 존칭·오타 분석 창 없이 저장하고 '건너뜀' 안내", async ({ page }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("1번째 줄 문항 내용")).toHaveValue("다른 분 문항");
  let broken = true, spellCalls = 0, probes = 0;
  await page.route("**/api", async (r) => {
    const body = String(r.request().postData() ?? "");
    if (body.includes("\"anaSpell\"")) { if (body.includes("\"items\":[]")) probes++; else spellCalls++; }
    if (!broken || !body.includes("\"anaSave\"")) return r.fallback();
    await r.fulfill({ status: 500, json: { ok: false, error: "서버 오류가 발생했습니다. 잠시 뒤 다시 시도해 주세요.", code: "server" } });
  });
  await main.getByLabel("2번째 줄 문항 내용").fill("저장 실패 시험 문항"); // 1번째 줄은 뒤 시험(업로드)이 보므로 그대로
  await main.getByRole("button", { name: "저장", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "저장하지 못했습니다" });
  await expect(dlg).toContainText("서버 오류가 발생했습니다. 잠시 뒤 다시 시도해 주세요.");
  await expect(dlg).toContainText("임시 저장본으로도 남겨 두었습니다");
  await expect(page.getByRole("dialog", { name: "존칭 및 오타 분석" })).toHaveCount(0);
  await shot(page, "96_분석_저장실패_창");
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("whub.analysis.draft.") && localStorage.getItem(k)!.includes("저장 실패 시험 문항")))).toBe(true);
  await dlg.getByRole("button", { name: "확인" }).click();
  await expect(main.getByLabel("2번째 줄 문항 내용")).toHaveValue("저장 실패 시험 문항");
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toBeVisible();
  // 브라우저 저장이 막히면(사생활 창 등) '임시 저장본을 남기지 못했다'고 사실대로(검수 낮음 1)
  await page.evaluate(() => { (window as unknown as { __set: unknown }).__set = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error("막힘"); }; });
  await main.getByRole("button", { name: "저장", exact: true }).click();
  await expect(dlg).toContainText("임시 저장본을 남기지 못했으니");
  await expect(dlg).not.toContainText("임시 저장본으로도 남겨 두었습니다");
  await page.evaluate(() => { Storage.prototype.setItem = (window as unknown as { __set: Storage["setItem"] }).__set; });
  // 다시 저장(창의 단추) → 이번엔 서버가 받음
  broken = false;
  await dlg.getByRole("button", { name: "다시 저장" }).click();
  await expect(page.getByText("AI 키가 없어 존칭·오타 분석은 건너뜀")).toBeVisible();
  await expect(page.getByText(/저장했습니다\. \(2문항/)).toBeVisible();
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toHaveCount(0);
  await expect(main.getByLabel("2번째 줄 문항 내용")).toHaveValue("저장 실패 시험 문항");
  expect(spellCalls, "AI 키가 없으면 글을 보내 분석하지 않음").toBe(0);
  expect(probes, "저장마다 키가 있는지 먼저 물음(글 없이)").toBeGreaterThan(0);
  await page.unroute("**/api");
  // 화면을 연 채 키를 새로 넣은 경우(검수 낮음 2): 새로고침 없이 다음 저장부터 분석함. 바깥 AI 로 나가지 않게 서버 답은 이 브라우저에서 흉내
  const sent: string[] = [];
  await page.route("**/api", async (r) => {
    const body = String(r.request().postData() ?? "");
    if (!body.includes("\"anaSpell\"")) return r.fallback();
    sent.push(body.includes("\"items\":[]") ? "묻기" : "분석");
    await r.fulfill({ json: { ok: true, fixes: [] } });
  });
  await main.getByLabel("2번째 줄 문항 내용").fill("키를 넣은 뒤 문항");
  const saved = page.waitForResponse((r) => String(r.request().postData() ?? "").includes("\"anaSave\""));
  await main.getByRole("button", { name: "저장", exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toHaveCount(0);
  expect(sent, "키가 있다는 답이면 글을 보내 분석함").toEqual(["묻기", "분석"]);
  await page.unroute("**/api");
});

test("저장 뒤 다시 받기(남은 화면 일): 표를 지우지 않고 받는다 · 받는 동안 고친 칸은 지우지 않고 '저장 안 됨'으로 남김 → 다시 저장은 경고 없이", async ({ page }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("2번째 줄 문항 내용")).toHaveValue("키를 넣은 뒤 문항");
  // 저장 뒤 다시 받기(anaGet)를 1.5초 늦춘다 — 그동안 표가 '불러오는 중'으로 바뀌지 않고, 칸을 고칠 수 있어야 함
  let slow = false;
  await page.route("**/api", async (r) => {
    if (!slow || !String(r.request().postData() ?? "").includes("\"anaGet\"")) return r.fallback();
    slow = false;
    await new Promise((ok) => setTimeout(ok, 1500));
    await r.fallback();
  });
  await main.getByLabel("2번째 줄 문항 내용").fill("다시 받기 전 문항");
  slow = true;
  const got = page.waitForResponse((r) => String(r.request().postData() ?? "").includes("\"anaGet\""));
  await main.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByText(/저장했습니다\. \(2문항/)).toBeVisible();
  await expect(page.locator(".main .loading")).toHaveCount(0);
  await main.getByLabel("2번째 줄 비고").fill("받는 동안 고친 비고");
  await got;
  await expect(main.getByRole("button", { name: "저장", exact: true })).toBeEnabled();
  await expect(main.getByLabel("2번째 줄 비고")).toHaveValue("받는 동안 고친 비고");
  await expect(main.getByLabel("2번째 줄 문항 내용")).toHaveValue("다시 받기 전 문항");
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toBeVisible();
  await page.unroute("**/api");
  // 저장 표시는 새것으로 바뀌었으므로 다시 저장해도 '다른 분이 먼저 저장' 경고가 뜨지 않음(서버도 충돌 없이 받음)
  const saved = page.waitForResponse((r) => String(r.request().postData() ?? "").includes("\"anaSave\""));
  await main.getByRole("button", { name: "저장", exact: true }).click();
  const j = await (await saved).json();
  expect([j.ok, !!j.conflict, j.n]).toEqual([true, false, 2]);
  await expect(page.getByRole("dialog", { name: "다른 분이 먼저 저장했습니다" })).toHaveCount(0);
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toHaveCount(0);
  await expect(main.getByLabel("2번째 줄 비고")).toHaveValue("받는 동안 고친 비고");
});

/** 저장 뒤 다시 받기(anaGet)를 붙잡아 두고, 그 사이에 hold() 를 한 뒤 놓아 준다(한 번만). 받기를 끊으려면 abort = true */
async function holdRefetch(page: Page, hold: () => Promise<void>, abort = false): Promise<void> {
  let armed = true;
  await page.route("**/api", async (r) => {
    if (!armed || !String(r.request().postData() ?? "").includes("\"anaGet\"")) return r.fallback();
    armed = false;
    await hold();
    if (abort) await r.abort("internetdisconnected"); else await r.fallback();
  });
}

test("저장과 다시 받기 사이에 다른 분이 저장(검수 높음 1): 받는 동안 고쳤으면 내 화면은 그대로 두되 알리고, 다시 저장하면 '다른 분이 먼저 저장' 경고 → 다른 분 내용은 덮어쓰지 않음", async ({ page, request }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("2번째 줄 비고")).toHaveValue("받는 동안 고친 비고");
  const other = await token(request, "an-ed2@test.kr");
  let typedNow: () => void = () => {};
  const typed = new Promise<void>((ok) => { typedNow = ok; });
  // 내 저장이 끝난 뒤, 다시 받기 응답이 오기 전에: 다른 분이 저장 → 나는 칸을 고침
  await holdRefetch(page, async () => {
    const st = await call(request, other, "anaStamp", key());
    const j = await call(request, other, "anaSave", { ...key(), base: st.ver, comment: "틈에 저장한 다른 분 총평", questions: [{ no: "1", content: "틈에 저장한 다른 분 문항" }] });
    expect(!!j.conflict, "다른 분 저장은 충돌 없이 됨(내 저장 뒤에 열었으므로)").toBe(false);
    await typed;
  });
  await main.getByLabel("1번째 줄 문항 내용").fill("내가 저장한 문항");
  const got = page.waitForResponse((r) => String(r.request().postData() ?? "").includes("\"anaGet\""));
  await main.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByText(/저장했습니다\. \(2문항/)).toBeVisible();
  await main.getByLabel("2번째 줄 비고").fill("틈에 내가 고친 비고");
  typedNow();
  await got;
  await expect(main.getByRole("button", { name: "저장", exact: true })).toBeEnabled();
  // 내 화면은 그대로(고친 칸 유지) · 다른 분이 저장했다고 알림
  await expect(main.getByLabel("2번째 줄 비고")).toHaveValue("틈에 내가 고친 비고");
  await expect(main.getByLabel("1번째 줄 문항 내용")).toHaveValue("내가 저장한 문항");
  await expect(main.locator(".an-bar.stamp")).toContainText("내가 저장한 바로 뒤에 다른 분(an-ed2@test.kr)이 이 시험을 저장했습니다");
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toBeVisible();
  await page.unroute("**/api");
  await shot(page, "97_분석_다시받기틈_다른분저장");
  // 다시 저장 → 경고 창. 취소하면 서버는 다른 분 내용 그대로
  await main.getByRole("button", { name: "저장", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "다른 분이 먼저 저장했습니다" });
  await expect(dlg).toContainText("다른 분(an-ed2@test.kr)이 먼저 저장했습니다(1문항)");
  await dlg.getByRole("button", { name: "취소" }).click();
  const ed = await token(request, "an-ed@test.kr");
  const now = await call(request, ed, "anaGet", key());
  expect([now.paper.comment, now.questions.map((q: J) => q.content)]).toEqual(["틈에 저장한 다른 분 총평", ["틈에 저장한 다른 분 문항"]]);
  // [최신 내용 불러오기] → 다른 분 내용이 보이고, 내가 고친 것은 임시 저장본으로
  await main.locator(".an-bar.stamp").getByRole("button", { name: "최신 내용 불러오기" }).click();
  await expect(main.getByLabel("1번째 줄 문항 내용")).toHaveValue("틈에 저장한 다른 분 문항");
  await expect(main.getByLabel("문항 분석 총평")).toHaveValue("틈에 저장한 다른 분 총평");
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("whub.analysis.draft.") && localStorage.getItem(k)!.includes("틈에 내가 고친 비고")))).toBe(true);
});

test("저장과 다시 받기 사이에 다른 분이 저장 · 받는 동안 고친 것 없음: 다른 분 최신 내용을 보이고 알림", async ({ page, request }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("1번째 줄 문항 내용")).toHaveValue("틈에 저장한 다른 분 문항");
  const other = await token(request, "an-ed2@test.kr");
  await holdRefetch(page, async () => {
    const st = await call(request, other, "anaStamp", key());
    await call(request, other, "anaSave", { ...key(), base: st.ver, comment: "또 다른 분 총평", questions: [{ no: "1", content: "다른 분 문항" }, { no: "2", content: "둘째" }] });
  });
  await main.getByLabel("1번째 줄 문항 내용").fill("내 문항(곧 다른 분이 이어서 저장)");
  await main.getByRole("button", { name: "저장", exact: true }).click();
  await expect(main.locator(".an-bar.stamp")).toContainText("내가 저장한 바로 뒤에 다른 분(an-ed2@test.kr)이 이 시험을 저장해, 그 최신 내용을 불러왔습니다");
  await expect(main.getByLabel("1번째 줄 문항 내용")).toHaveValue("다른 분 문항");
  await expect(main.getByLabel("문항 분석 총평")).toHaveValue("또 다른 분 총평");
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toHaveCount(0);
  // 이미 최신 내용을 불러왔으니 띠에는 [닫기]만(검수 J6n9 낮음 8)
  await expect(main.locator(".an-bar.stamp").getByRole("button", { name: "최신 내용 불러오기" })).toHaveCount(0);
  await expect(main.locator(".an-bar.stamp").getByRole("button", { name: "닫기" })).toBeVisible();
  await page.unroute("**/api");
});

test("저장은 됐는데 다시 받기가 끊김(검수 중간 2): 표는 그대로·쉬운 안내와 [다시 시도] → 다시 시도하면 최신을 받고 안내가 사라짐", async ({ page }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("1번째 줄 문항 내용")).toHaveValue("다른 분 문항");
  let typedNow: () => void = () => {};
  const typed = new Promise<void>((ok) => { typedNow = ok; });
  await holdRefetch(page, () => typed, true);
  await main.getByLabel("2번째 줄 문항 내용").fill("끊김 시험 문항");
  await main.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByText(/저장했습니다\. \(2문항/)).toBeVisible();
  await main.getByLabel("2번째 줄 비고").fill("끊기는 동안 고친 비고");
  typedNow();
  const bar = main.locator(".an-bar", { hasText: "저장은 됐습니다" });
  await expect(bar).toContainText("최신 내용을 다시 받지 못했습니다");
  await expect(bar).toContainText("화면의 입력은 그대로 있습니다");
  // 표는 오류 한 줄로 바뀌지 않고 입력이 그대로
  await expect(main.getByRole("table", { name: "문항 입력 표" })).toBeVisible();
  await expect(main.getByLabel("2번째 줄 문항 내용")).toHaveValue("끊김 시험 문항");
  await expect(main.getByLabel("2번째 줄 비고")).toHaveValue("끊기는 동안 고친 비고");
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toBeVisible();
  await shot(page, "98_분석_다시받기끊김_다시시도");
  await page.unroute("**/api");
  // [다시 시도]는 왼쪽 시험 목록(문항 수)도 다시 받는다(검수 J6n9 낮음 7)
  const listAgain = page.waitForRequest((r) => String(r.postData() ?? "").includes("\"anaList\""));
  await bar.getByRole("button", { name: "다시 시도" }).click();
  await listAgain;
  await expect(bar).toHaveCount(0);
  await expect(main.getByLabel("2번째 줄 비고")).toHaveValue("끊기는 동안 고친 비고");
  // 다른 분 저장이 없었으니 다시 저장은 경고 없이
  const saved = page.waitForResponse((r) => String(r.request().postData() ?? "").includes("\"anaSave\""));
  await main.getByRole("button", { name: "저장", exact: true }).click();
  const j = await (await saved).json();
  expect([j.ok, !!j.conflict]).toEqual([true, false]);
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toHaveCount(0);
});

test("시험 열기가 끊김: 오류 안내와 [다시 시도] → 다시 시도하면 표가 열림", async ({ page }) => {
  let broken = true;
  await page.route("**/api", (r) => (broken && String(r.request().postData() ?? "").includes("\"anaGet\"") ? r.abort("internetdisconnected") : r.fallback()));
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByRole("alert")).toContainText("이 시험을 불러오지 못했습니다");
  broken = false;
  await main.getByRole("button", { name: "다시 시도" }).click();
  await expect(main.getByLabel("2번째 줄 문항 내용")).toHaveValue("끊김 시험 문항");
  await page.unroute("**/api");
  // 뒤 시험(업로드)이 보는 1번째 줄 '다른 분 문항'·2문항 상태로 맞춰 둔다
  await expect(main.getByLabel("1번째 줄 문항 내용")).toHaveValue("다른 분 문항");
});

test("저장 응답을 기다리는 동안 고친 칸(검수 J6n9 높음 2): 사라지지 않고 '저장 안 됨'·임시 저장본으로 남음 → 다시 저장하면 경고 없이 저장", async ({ page }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("2번째 줄 문항 내용")).toHaveValue("끊김 시험 문항");
  let go: () => void = () => {}, reached: () => void = () => {};
  const typed = new Promise<void>((ok) => { go = ok; });
  const inFlight = new Promise<void>((ok) => { reached = ok; });
  let armed = true;
  await page.route("**/api", async (r) => {
    if (!armed || !String(r.request().postData() ?? "").includes("\"anaSave\"")) return r.fallback();
    armed = false;
    reached(); // 저장 요청이 이미 나감(서버에는 고치기 전 내용이 감)
    await typed; // 그 응답이 오기 전에 칸을 고친다
    await r.fallback();
  });
  await main.getByLabel("2번째 줄 비고").fill("저장 전 비고");
  await main.getByRole("button", { name: "저장", exact: true }).click();
  await inFlight;
  await expect(main.getByRole("button", { name: "저장 중…" })).toBeVisible();
  await main.getByLabel("2번째 줄 비고").fill("저장 응답 기다리는 동안 고친 비고");
  go();
  await expect(page.getByText(/저장했습니다\. \(2문항/)).toBeVisible();
  await expect(main.getByRole("button", { name: "저장", exact: true })).toBeEnabled();
  await expect(main.getByLabel("2번째 줄 비고")).toHaveValue("저장 응답 기다리는 동안 고친 비고");
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("whub.analysis.draft.") && localStorage.getItem(k)!.includes("저장 응답 기다리는 동안 고친 비고")))).toBe(true);
  await page.unroute("**/api");
  const saved = page.waitForResponse((r) => String(r.request().postData() ?? "").includes("\"anaSave\""));
  await main.getByRole("button", { name: "저장", exact: true }).click();
  const j = await (await saved).json();
  expect([j.ok, !!j.conflict]).toEqual([true, false]);
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toHaveCount(0);
  await expect(main.getByLabel("2번째 줄 비고")).toHaveValue("저장 응답 기다리는 동안 고친 비고");
});

test("저장 연타(검수 J6n9 중간 4): 저장 표시 확인이 느려도 두 번 누르면 한 번만 저장", async ({ page }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("2번째 줄 비고")).toHaveValue("저장 응답 기다리는 동안 고친 비고");
  const sent: string[] = [];
  await page.route("**/api", async (r) => {
    const body = String(r.request().postData() ?? "");
    const a = /"action":"(ana\w+)"/.exec(body)?.[1];
    if (a) sent.push(a);
    if (a === "anaStamp") await new Promise((ok) => setTimeout(ok, 500));
    await r.fallback();
  });
  await main.getByLabel("2번째 줄 비고").fill("연타 시험 비고");
  const btn = main.getByRole("button", { name: "저장", exact: true });
  await btn.evaluate((b: HTMLButtonElement) => b.click());
  await page.waitForTimeout(100);
  await main.locator(".an-tools .btn.pri").evaluate((b: HTMLButtonElement) => b.click()); // 같은 단추를 한 번 더(막혔으면 아무 일 없음)
  await expect(page.getByText(/저장했습니다\. \(2문항/)).toBeVisible();
  await expect(main.getByRole("button", { name: "저장", exact: true })).toBeEnabled();
  await page.waitForTimeout(800);
  expect(sent.filter((a) => a === "anaSave").length, `한 번만 저장(${sent.join(",")})`).toBe(1);
  expect(sent.filter((a) => a === "anaStamp").length, "저장 표시 확인도 한 번").toBe(1);
  await page.unroute("**/api");
});

test("새 시험 저장 뒤 다시 받기 틈에 다른 분이 지우고 새로 만듦(검수 J6n9 중간 5): 저장 표시 번호가 같아도 알리고, 다시 저장하면 경고 → 다른 분 내용 그대로", async ({ page, request }) => {
  const kk = { ...key(), period: "기말" };
  await open(page, "an-ed@test.kr", "input", false);
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 기말" }).click();
  const main = page.locator(".main");
  await expect(main.getByText("새 시험")).toBeVisible();
  const adm = await token(request, "an-adm@test.kr");
  let go: () => void = () => {};
  const typed = new Promise<void>((ok) => { go = ok; });
  await holdRefetch(page, async () => {
    const st = await call(request, adm, "anaStamp", kk);
    expect(st.ver, "내 첫 저장 = 1번").toBe(1);
    await call(request, adm, "anaDelete", { ...kk, base: st.ver });
    const j = await call(request, adm, "anaSave", { ...kk, base: 0, comment: "지우고 새로 만든 총평", questions: [{ no: "1", content: "새로 만든 문항" }] });
    expect(j.ver, "새로 만들어도 1번").toBe(1);
    await typed;
  });
  await main.getByLabel("1번째 줄 문항 내용").fill("내 새 시험 문항");
  const mine = page.waitForResponse((r) => String(r.request().postData() ?? "").includes("\"anaSave\""));
  await main.getByRole("button", { name: "저장", exact: true }).click();
  const myId = (await (await mine).json()).id ?? 999999;
  await expect(page.getByText(/저장했습니다\. \(1문항/)).toBeVisible();
  await main.getByLabel("1번째 줄 비고").fill("틈에 고친 비고");
  go();
  await expect(main.locator(".an-bar.stamp")).toContainText("내가 저장한 바로 뒤에 다른 분(an-adm@test.kr)이 이 시험을 저장했습니다");
  await page.unroute("**/api");
  await main.getByRole("button", { name: "저장", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "다른 분이 먼저 저장했습니다" });
  await expect(dlg).toBeVisible();
  await dlg.getByRole("button", { name: "취소" }).click();
  const now = await call(request, adm, "anaGet", kk);
  expect([now.paper.comment, now.questions.map((q: J) => q.content)]).toEqual(["지우고 새로 만든 총평", ["새로 만든 문항"]]);
  // 서버도 막는다: 옛 시험 번호(base_id)로 보내면 저장 표시 번호가 같아도 충돌
  const ed = await token(request, "an-ed@test.kr");
  const late = await call(request, ed, "anaSave", { ...kk, base: 1, base_id: myId, comment: "덮어쓰기 시도", questions: [] });
  expect(!!late.conflict, "다른 시험 번호면 서버도 충돌").toBe(true);
  // 뒤 시험(출제 통계 '1시험 수')을 위해 이 기말 시험을 지운다
  await call(request, adm, "anaDelete", { ...kk, base: now.ver });
});

test("엑셀(CSV) 업로드: 지금 시험 행만 미리보기 → 적용 → 업로드 전으로 되돌리기", async ({ page }) => {
  await open(page, "an-ed@test.kr");
  const main = page.locator(".main");
  await expect(main.getByLabel("1번째 줄 문항 내용")).toHaveValue("다른 분 문항");
  const csv = ["학교,학기,중간/기말,학년,번호,형태,유형,단원,난이도,문항 내용",
    `문항중,${year}학년도 1학기,중간,2,1,객관식,계산,[중2] 수와 식,중,"지수법칙, 계산"`,
    `문항중,${year}학년도 1학기,중간,2,2,서술형,추론,[중2] 일차함수,특별,그래프 해석`,
    `문항중,${year}학년도 1학기,기말,2,1,객관식,계산,[중2] 일차함수,하,다른 시험 행`,
    `문항중,${year}학년도 1학기,중간,2,3,객관식,개념,[중2] 일차함수,하,세 번째`, "", "총평,업로드한 총평입니다."].join("\n");
  await main.getByLabel("엑셀(시트) 파일 고르기").first().setInputFiles({ name: "문항.csv", mimeType: "text/csv", buffer: Buffer.from("﻿" + csv, "utf8") });
  const box = main.getByLabel("엑셀 업로드");
  await expect(box).toContainText("문항 3개");
  await expect(box).toContainText("총평 있음");
  await shot(page, "94_분석_업로드_미리보기");
  await box.getByRole("button", { name: "적용" }).click();
  await expect(main.getByText("총 3문항")).toBeVisible();
  await expect(main.getByLabel("2번째 줄 문항 내용")).toHaveValue("그래프 해석");
  await expect(main.getByLabel("문항 분석 총평")).toHaveValue("업로드한 총평입니다.");
  await main.getByRole("button", { name: "↶ 업로드 전으로 되돌리기" }).click();
  await expect(main.getByText("총 2문항")).toBeVisible();
  await expect(main.getByLabel("1번째 줄 문항 내용")).toHaveValue("다른 분 문항");
  await expect(main.getByText("저장하지 않은 변경이 있습니다")).toHaveCount(0);
});

test("문항 리포트: 요약·도넛·문항 표·총평, 범례 글자는 기본 글자색, 이미지(흰 배경)·PDF(검은 배경) 파일 이름", async ({ page, request }) => {
  const ed = await token(request, "an-ed@test.kr");
  const st = await call(request, ed, "anaStamp", key());
  await call(request, ed, "anaSave", { ...key(), base: st.ver, author: "김T", comment: "기본 개념 위주의 시험입니다.\n서술형은 그래프 해석.", questions: [
    { no: "1", form: "객관식", qtype: "계산", unit: "[중2] 수와 식", difficulty: "중", content: "지수법칙" },
    { no: "2", form: "서술형", qtype: "추론", unit: "[중2] 일차함수", difficulty: "상", content: "그래프 해석" },
    { no: "3", form: "객관식", qtype: "개념", unit: "[중2] 일차함수", difficulty: "하", content: "기울기" }] });
  await open(page, "an-vw@test.kr", "report");
  const rs = page.locator(".main .rs");
  await expect(rs.locator(".rs-head h2")).toContainText("문항중 2학년 1학기 중간고사");
  await expect(rs).toContainText("그래프 해석");
  await expect(rs).toContainText("기본 개념 위주의 시험입니다.");
  await expect(rs.locator("svg").first()).toBeVisible();
  // 범례 글자색 = 카드의 기본 글자색(원본은 연분홍으로 물들었다, 문서 59 8절 — 재현하지 않음)
  const legend = rs.locator(".dn .lg em").first();
  await expect(legend).toBeVisible();
  const [lc, base] = await legend.evaluate((e) => [getComputedStyle(e).color, getComputedStyle(e.closest(".rs")!).color]);
  expect(lc).toBe(base);
  await shot(page, "95_분석_문항리포트");
  const got: Download[] = [];
  page.on("download", (d) => got.push(d));
  await page.getByRole("button", { name: "이미지로 저장" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "흰 배경" }).click();
  await expect.poll(() => got.length, { timeout: 20_000 }).toBe(1);
  const base0 = `${year}학년도_문항중_2학년_1학기_중간_수학`;
  expect(got[0].suggestedFilename()).toBe(`${base0}_흰배경.png`);
  const png = readFileSync((await got[0].path())!);
  expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
  if (shots) await got[0].saveAs(`${shots}/96_분석_리포트_저장_흰배경.png`);
  await page.getByRole("button", { name: "PDF로 저장" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "검은 배경" }).click();
  await expect.poll(() => got.length, { timeout: 30_000 }).toBe(2);
  expect(got[1].suggestedFilename()).toBe(`${base0}_검은배경.pdf`);
  expect(readFileSync((await got[1].path())!).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  await expect(page.getByText(/PDF를 저장했습니다\. \(1쪽\)/)).toBeVisible();
});

test("출제 통계: 사이드바 값이 기본 조건 → 시험 수·문항 수·그래프 6개, 조건 바꾸기, 이미지 파일 이름", async ({ page }) => {
  await open(page, "an-vw@test.kr", "stats");
  const main = page.locator(".main");
  // 숫자 카드는 같이 쓰는 부품(.kpis) 하나 — 이름(.k) 다음 숫자(.v)
  await expect(main.locator(".kpis")).toContainText("시험 수1");
  await expect(main.locator(".kpis")).toContainText("총 문항 수3");
  await expect(main.locator(".an-chart")).toHaveCount(6);
  await expect(main.locator(".an-chart h4").first()).toHaveText("형태 비율");
  await shot(page, "97_분석_출제통계");
  const got: Download[] = [];
  page.on("download", (d) => got.push(d));
  await main.getByRole("button", { name: "이미지로 저장" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "흰 배경" }).click();
  await expect.poll(() => got.length, { timeout: 20_000 }).toBe(1);
  expect(got[0].suggestedFilename()).toBe(`${year}학년도_문항중_2학년_1학기_중간_수학_출제통계_흰배경.png`);
  if (shots) await got[0].saveAs(`${shots}/98_분석_출제통계_저장_흰배경.png`);
  await main.getByLabel("중간/기말").selectOption("기말");
  await expect(main.locator(".kpis")).toContainText("시험 수0");
  await expect(main.getByRole("button", { name: "이미지로 저장" })).toBeDisabled();
});

test("시험 목록: 줄을 누르면 그 시험의 문항 리포트로", async ({ page }) => {
  await open(page, "an-vw@test.kr", "list", false);
  const t = page.locator(".main").getByRole("table", { name: "시험 목록" });
  await expect(t.locator("tbody tr")).toHaveCount(1);
  await expect(t.locator("tbody tr").first()).toContainText("1학기 중간");
  await shot(page, "99_분석_시험목록");
  await t.locator("tbody tr").first().click();
  await expect(page).toHaveURL(/#\/weiz\/naesin\/qreport(\?|$)/);
  await expect(page.locator(".main .rs .rs-head h2")).toContainText("문항중 2학년 1학기 중간고사");
});

test("열람 권한: 표는 보기만(저장·업로드·삭제 단추 없음), 설정 탭 없음", async ({ page }) => {
  await open(page, "an-vw@test.kr");
  const main = page.locator(".main");
  await expect(main.getByText("입력 권한이 없어 보기만 합니다")).toBeVisible();
  await expect(main.getByRole("button", { name: "저장", exact: true })).toHaveCount(0);
  await expect(main.getByLabel("엑셀(시트) 파일 고르기")).toHaveCount(0);
  await expect(main.getByLabel("1번째 줄 문항 내용")).toBeDisabled();
  await expect(page.getByRole("navigation", { name: "내신 화면" }).getByRole("link", { name: "내신 설정" })).toHaveCount(0);
});

test("설정(관리 권한): 과목·학교 목록(기록 수)·선택 목록·가져오기·표시 이름, 시험 삭제 단추", async ({ page }) => {
  await open(page, "an-adm@test.kr");
  await expect(page.locator(".main").getByRole("button", { name: "시험 삭제" })).toBeVisible();
  await page.goto("/#/weiz/naesin/qsettings");
  const main = page.locator(".main");
  await expect(main.getByRole("table", { name: "과목 목록" })).toContainText("수학");
  await expect(main.getByRole("table", { name: "학교 목록" })).toContainText("1건");
  await expect(main.getByLabel("선택 목록")).toHaveValue("객관식\n서술형");
  await expect(main).toContainText("기록 가져오기");
  await expect(main).toContainText("키 없음");
  await shot(page, "100_분석_설정");
});

test("영역이 꺼져 있으면(운영 지금 상태) 분석 메뉴가 보이지 않는다", async ({ page }) => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'analysis'`);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "an-adm@test.kr", "an-adm@test.kr");
  await expect(page.locator(".main")).toBeVisible();
  await expect(page.locator('a[href*="/analysis"]')).toHaveCount(0);
});
