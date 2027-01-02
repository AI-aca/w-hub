// 학생 쪽에서 사실과 다르게 말하거나 막힌 채 남던 것 넷(할 일 목록 114번 · 틀381 · 382 · 384 · 385). 모두 창을 연 사이 다른 분이 같은 학생을 만들거나 바꾼 때다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { calYear as Y } from "./naesin_year";

test.describe.configure({ mode: "default", timeout: 120_000 });
const WS = "weiz", OWNER = "owner@test.kr", S: J = {}, LOAD = { timeout: 30_000 }, AY = Y + 2, snap = shooter("student_pick_true"), MOVE = "가상옮길하나", TRACK = "가상관리하나";
/** 사진은 두 너비로(1707 · 1280) */
const shot = async (p: Page, n: string): Promise<void> => { await snap(p, `${n}_1707`); await p.setViewportSize({ width: 1280, height: 720 }); await snap(p, `${n}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };
const day = (n: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(Date.now() + n * 86_400_000);
let call: (a: string, b?: J) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", "update core.workspace_areas set ready = true"], { stdio: "inherit" });
  const rq = await playwright.request.newContext(); S.tk = await token(rq, OWNER, "가상원장"); const c = (a: string, b: J = {}) => apiCall(rq, a, b, S.tk, WS);
  const cen = ((await c("me")).centers as J[]).find((x) => x.workspace_id === WS)!; S.cen = cen.id; S.cenName = cen.name;
  await c("classSetup", { kind: "course", name: "가상 과정" }); const co = ((await c("classMeta")).courses as J[]).find((x) => x.name === "가상 과정")!.id;
  await c("classSetup", { kind: "term", course_id: co, name: "가상학기", starts_on: day(-60), ends_on: day(60) }); for (const name of ["가상일반", "가상이반", "가상삼반"]) await c("classSetup", { kind: "class", course_id: co, name });
  const m = await c("classMeta"), id = (n: string) => (m.classes as J[]).find((x) => x.course_id === co && x.name === n)!.id; Object.assign(S, { co, a: id("가상일반"), b: id("가상이반"), c: id("가상삼반"), term: (m.terms as J[]).find((x) => x.course_id === co)!.id });
  for (const n of [MOVE, TRACK]) S[n] = (await c("studentSave", { name: n, center_id: S.cen, school_name: "가상중" })).id;
  await c("rosterAdd", { course_id: co, student_ids: [S[MOVE]] }); await c("rosterSave", { course_id: co, student_id: S[MOVE], field: "class_id", value: S.a }); await c("studentTrackSave", { student_id: S[TRACK], school_year: AY });
  await rq.dispose();
});
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.tk, WS); await page.setViewportSize({ width: 1707, height: 897 }); });

const reg = (p: Page) => p.getByRole("dialog", { name: "학생 등록" }), toasts = (p: Page) => p.locator("#toasts");
const regOpen = async (p: Page) => { await openAs(p, OWNER, `/#/${WS}/students`, 45_000); await p.getByRole("button", { name: "+ 학생 등록" }).first().click(); await expect(reg(p)).toBeVisible(LOAD); };
const write = async (p: Page, n: string) => { const d = reg(p); await d.getByLabel("1번째 줄 이름").fill(n); await d.getByLabel("1번째 줄 학교").fill("가상새중"); await d.getByLabel("학생 연락처").fill("010-0000-0007"); await d.getByLabel("메모", { exact: true }).fill("가상 내가 쓴 메모"); };
const other = async (n: string, v: J = {}) => (await call("studentSave", { name: n, center_id: S.cen, school_name: "가상새중", ...v })).id as string;
const submit = (p: Page) => reg(p).getByRole("button", { name: "등록", exact: true }).click();
const find = async (n: string): Promise<J[]> => ((await call("studentList", { include_archived: true })).rows as J[]).filter((x) => x.name === n);

test("한 명: 쓰는 사이 다른 분이 같은 학생을 등록 → 고르기 전에 쓴 연락처 · 메모가 안 들어간다고 보이고, 끝 알림도 등록했다고 하지 않음(틀381)", async ({ page }) => {
  const n = "가상고름하나"; await regOpen(page); await write(page, n); const id = await other(n, { memo: "가상 다른 분 메모" }); await submit(page); const d = reg(page);
  await expect(d.getByTestId("same-unput")).toHaveText("'이미 있는 학생으로'를 고르면 지금 쓴 연락처 · 메모는 넣지 않습니다. 그 학생의 값은 그대로 둡니다.", LOAD); await shot(page, "1_고르기전");
  await d.getByLabel(/^이미 있는 학생으로/).check(); await submit(page); await expect(d).toHaveCount(0, LOAD);
  await expect(toasts(page)).toContainText("이미 있는 학생 가상고름하나를 골라 새로 만들지 않았습니다. 쓴 연락처 · 메모는 넣지 않았습니다."); await expect(toasts(page)).not.toContainText("명을 등록했습니다"); await shot(page, "1_끝알림");
  const s = (await call("studentGet", { id })).student; expect([s.student_phone, s.memo, (await find(n)).length]).toEqual(["", "가상 다른 분 메모", 1]);
});

test("여러 명 · 입시 등록까지: 새 학생과 고른 학생을 따로 세고, 이미 등록된 학생은 그대로 두었다고 알림 · 쓴 것이 없는 줄에는 안내가 없음(틀381)", async ({ page }) => {
  const [n1, n2, n3] = ["가상줄새로", "가상줄있던", "가상줄이미"], school_name = ""; await other(n2, { school_name }); const id3 = await other(n3, { school_name }); await call("studentTrackSave", { student_id: id3, school_year: AY });
  await regOpen(page); const d = reg(page); await d.getByRole("tab", { name: "여러 명" }).click(); await d.getByLabel("모두 이 센터로").selectOption(String(S.cen)); await d.getByLabel("영재학교·과학고 입시 등록까지 함께").check(); await d.getByLabel("입시 학년도").selectOption(String(AY));
  for (const [i, n] of [n1, n2, n3].entries()) await d.getByLabel(`${i + 1}번째 줄 이름`).fill(n); await d.getByLabel("2번째 줄 학년").selectOption("m2"); await d.getByLabel("입시 학년도").selectOption(String(AY)); await submit(page);
  await expect(d).toContainText("1명을 등록했습니다. 표에 남은 2줄은 등록되지 않았습니다", LOAD); await expect(d.getByTestId("same-unput")).toHaveCount(1); await expect(d.getByTestId("same-unput")).toContainText("지금 쓴 학년은 넣지 않습니다");
  for (const r of await d.getByLabel(/^이미 있는 학생으로/).all()) await r.check(); await shot(page, "2_여러명"); await submit(page); await expect(d).toHaveCount(0, LOAD);
  await expect(toasts(page)).toContainText(`이미 있는 학생 2명을 골라 새로 만들지 않았습니다. 그 줄에 쓴 학년은 넣지 않았습니다. 입시 ${AY}학년도에는 1명을 등록했고, 1명은 이미 등록되어 있어 그대로 두었습니다.`); await shot(page, "2_끝알림");
  for (const n of [n1, n2, n3]) expect((await find(n)).length, n).toBe(1);
});

test("한 명: 고르는 사이 다른 분이 그 학생을 명단에서 뺌 → 까닭이 보이고 창과 쓴 것이 남음 · 다시 누르면 새 학생으로(틀382)", async ({ page }) => {
  const n = "가상고름세찬", id = await other(n); await regOpen(page); await write(page, n); await submit(page); const d = reg(page); await expect(d).toContainText("같은 학생으로 보입니다", LOAD);
  await call("studentArchive", { id, archived: true }); await d.getByLabel(/^이미 있는 학생으로/).check(); await submit(page);
  await expect(d).toContainText("명단에서 뺀 학생입니다. 그 학생을 쓰려면 학생 화면에서 [명단에 다시 넣기]를 누르고, 새 학생으로 넣으려면 [등록]을 다시 누르세요.", LOAD); await expect(toasts(page)).not.toContainText("등록했습니다"); await expect(d.getByLabel("메모", { exact: true })).toHaveValue("가상 내가 쓴 메모"); await shot(page, "3_뺀학생");
  expect((await call("studentGet", { id, include_archived: true })).student.status).toBe("archived"); await submit(page); await expect(d).toHaveCount(0, LOAD); await expect(toasts(page)).toContainText("1명을 등록했습니다.");
  const on = (await find(n)).filter((x) => x.status === "active"); expect(on.length).toBe(1); expect(on[0].id).not.toBe(id); expect((await call("studentGet", { id: on[0].id })).student.memo).toBe("가상 내가 쓴 메모");
});

test("입시 관리 끄기: 그사이 다른 분이 지원 학교를 고쳐 막힘 → 새로 고치지 않아도 다시 누르면 꺼짐(틀384)", async ({ page }) => {
  const regOf = async () => ((await call("studentGet", { id: S[TRACK] })).tracks.sci_regs as J[])[0]; await openAs(page, OWNER, `/#/${WS}/students/${S[TRACK]}?y=all&k=all`, 45_000); const card = page.getByLabel("학생 구분"), box = card.getByRole("checkbox").first(); await expect(box).toBeChecked(LOAD);
  const g = await regOf(); await call("admProfileSave", { track_id: g.id, ver: g.profile_ver ?? 0, target_school: "가상갑과학고" }); const off = async () => { await box.click(); await page.getByRole("button", { name: "생기부 진단만으로" }).click(); };
  const fresh = page.waitForResponse((r) => r.request().postData()?.includes('"studentGet"') ?? false, LOAD); await off(); await expect(toasts(page)).toContainText("다른 분이 먼저 고쳤습니다", LOAD); await fresh; await expect(box).toBeChecked(); await expect(box).toBeEnabled(LOAD); await shot(page, "4_막힌뒤");
  await off(); await expect.poll(async () => (await regOf()).work_manage, LOAD).toBe(false); await expect(box).not.toBeChecked(); await shot(page, "4_다시누른뒤");
});

test("반 옮기기: 고른 바로 그 반으로 다른 분이 먼저 옮김 → 칸이 비면 보낼 반도 비어 다시 고르라고 함 · 다른 반을 고르면 옮겨짐(틀385)", async ({ page }) => {
  const hist = async () => await call("classHistory", { course_id: S.co, term_id: S.term, student_id: S[MOVE] }), sent: J[] = []; await openAs(page, OWNER, `/#/${WS}/students/${S[MOVE]}/class`, 45_000);
  const c = page.getByTestId("stu-course").first(), d = page.getByRole("dialog", { name: "반 옮기기 · 휴회" }), go = d.locator(".df").getByRole("button", { name: "옮기기" }), to = d.getByLabel("옮길 반"); await expect(c).toContainText("가상일반", LOAD); await c.getByRole("button", { name: "반 옮기기·쉬기" }).click();
  await to.selectOption(String(S.b)); await d.getByLabel("승급").check(); await call("classMove", { course_id: S.co, term_id: S.term, student_id: S[MOVE], from_ver: (await hist()).ver, to_class: S.b, on_date: day(-1), kind: "기타", note: "가상 다른 분" });
  await go.click(); await expect(d.getByTestId("move-now-class")).toHaveText("가상이반", LOAD); await expect(to).toHaveValue("");
  page.on("request", (r) => { const b = r.postDataJSON?.() as J | null; if (b?.action === "classMove") sent.push(b); }); await go.click(); await expect(d).toContainText("옮길 반을 고르세요."); expect(sent).toEqual([]); await shot(page, "5_다시고르라고");
  await expect(d.getByLabel("승급")).toBeChecked(); await to.selectOption(String(S.c)); await go.click(); await expect(d).toHaveCount(0, LOAD); expect([(await hist()).class_id, sent.length]).toEqual([S.c, 1]);
});
