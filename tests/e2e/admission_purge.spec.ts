// 입시 [완전히 삭제](원장님 12-28): 관리 권한이 잘못 올린 생기부 원본 · 합격 사례 원본 · 입학요강/기출 파일을 저장소에서 정말 없앤다. 두 작업공간.
//   확인 창(파일 이름 · 삭제되는 것 · 남는 것 · 되돌릴 수 없음, 기본은 취소) → 목록 · 숨긴 것 카드 → 새로 고침 뒤. 입력 권한은 못 누르고 까닭이 보임.
// 자료는 모두 가상. 사진은 SHOTS_DIR 아래 admission_purge/. BEFORE=1 이면 고치기 전 화면에서 같은 자리 사진만 찍는다.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { prShot } from "./pr_shot";
import { API, SIGN, STORE, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const expect = baseExpect.configure({ timeout: 30_000 });
const BEFORE = !!process.env.BEFORE;
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/admission_purge${BEFORE ? "/고치기전" : ""}`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string> = {}, ED = "purge-ed@test.kr";
const A = "가온별", B = "다온별", TEXT = (n: string) => `학교생활기록부 ${n} 가상중학교 ${"가상 탐구 문장. ".repeat(40)}`;

async function shot(page: Page, name: string, l?: Locator): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  for (const w of [1280, 1707]) {
    await page.setViewportSize({ width: w, height: 897 });
    if (l) await l.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${name}_${w}.png` });
  }
}
async function open(page: Page, path: string, who = ["owner@test.kr", "원장"]): Promise<void> {
  test.setTimeout(180_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, who[0], who[1]);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0);
}
/** 시험 서버의 가짜 저장소에 파일을 진짜로 넣는다(없는 파일을 삭제하면 서버가 실패로 알리므로) */
async function put(bucket: string, path: string): Promise<void> {
  const FAKE_KEY = "fake-service-key"; // tests/server/fake_storage.ts 의 가짜 열쇠
  const h = { authorization: `Bearer ${FAKE_KEY}`, apikey: FAKE_KEY }, enc = path.split("/").map(encodeURIComponent).join("/");
  const u = (await (await fetch(`${STORE}/object/upload/sign/${bucket}/${enc}`, { method: "POST", headers: h })).json()) as { url: string };
  const r = await fetch(`${STORE}${u.url}`, { method: "PUT", body: new Uint8Array([1]) });
  if (!r.ok && r.status !== 409) throw new Error(`가짜 저장소 ${path}: ${r.status}`);
}
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
/** 확인 창: 처음 커서는 취소 → 취소면 그대로 → 다시 열어 삭제 */
async function purge(page: Page, openIt: () => Promise<void>, has: string[], name: string): Promise<void> {
  await openIt();
  const d = dlg(page, "완전히 삭제");
  for (const t of [...has, "되돌릴 수 없습니다"]) await expect(d).toContainText(t);
  await expect(d.locator('[data-act="purge-no"]'), "처음 커서는 취소").toBeFocused();
  await shot(page, name);
  await d.locator('[data-act="purge-no"]').click();
  await expect(d).toHaveCount(0);
  await openIt();
  await d.locator('[data-act="purge-go"]').click();
  await expect(page.locator(".toast").last()).toContainText("완전히 삭제했습니다");
  await expect(d).toHaveCount(0);
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(240_000);
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'admission'`);
  const login = async (email: string, name: string) => {
    const cred = await (await request.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
    return (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token as string;
  };
  S.owner = await login("owner@test.kr", "원장");
  const call = async (action: string, body: J = {}, ws = "weiz"): Promise<J> => {
    const j = await (await request.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws, ...body } })).json();
    if (j.ok === false) throw new Error(`${action}: ${j.error}`);
    return j;
  };
  const centers = (await call("me")).centers as { workspace_id: string; id: number }[];
  for (const [n, ws] of [[A, "weiz"], [B, "yonsei"]]) {
    S[n] = (await call("studentSave", { name: n, center_id: centers.find((c) => c.workspace_id === ws)!.id, school_name: "가상중학교" }, ws)).id as string;
    await call("studentTrackSave", { student_id: S[n], school_year: 2028 }, ws);
    sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at) values
      ('${S[n]}', '${ws === "weiz" ? "B" : "ALL"}', '${S[n]}/wrong.pdf', '잘못 올린 파일.pdf', 1000, '${TEXT(n)}', now()), ('${S[n]}', '${ws === "weiz" ? "A" : "ALL"}', '${S[n]}/diag.pdf', '진단한 파일.pdf', 1000, '${TEXT(n)}', now())`);
  }
  sql(`insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json) select student_id, id, 'A', 200, 'pass', '{"currentTotal":200}' from admission.record_files where student_id = '${S[A]}' and file_name = '진단한 파일.pdf'`);
  sql(`insert into admission.exemplar_files (workspace_id, outcome, display_name, school_name, storage_bucket, storage_path, parsed_text, parse_status)
    select 'weiz', 'sci_final', x, '가상중', 'exemplars', x || '.pdf', '${TEXT("가상합격")}', 'done' from unnest(array['가상합격하나', '가상합격둘']) x`);
  sql(`insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content) select 'weiz', id, 'math_inquiry', 'text', 'sci_final', '가상 사례 문장' from admission.exemplar_files where display_name = '가상합격하나'`);
  sql(`insert into admission.materials (workspace_id, kind, school_name, file_name, storage_bucket, storage_path, file_size) values
    ('weiz', 'guide', '가상고', '2027 가상고 요강.pdf', 'materials', 'guide/a.pdf', 1000), ('weiz', 'guide', '가상고', '2028 가상고 요강.pdf', 'materials', 'guide/b.pdf', 1000)`);
  for (const n of [A, B]) for (const f of ["wrong", "diag", "case"]) await put("records", `${S[n]}/${f}.pdf`);
  for (const f of ["가상합격하나", "가상합격둘"]) await put("exemplars", `${f}.pdf`);
  await put("materials", "guide/a.pdf");
  await login(ED, "가상입력");
  await call("userSave", { email: ED, status: "approved", memberships: ["weiz", "yonsei"].map((w) => ({ workspace_id: w, area: "admission", role: "editor", center_ids: null })) });
});
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'admission'`));

for (const [n, ws, card, no] of [[A, "weiz", "올린 생기부", "1"], [B, "yonsei", "올린 생기부", "4"]] as const) {
  test(`생기부 원본(${ws === "weiz" ? "작업공간 A" : "작업공간 B"}): 확인 창 → 진단 없는 파일은 줄까지 · 새로 고쳐도 없음`, async ({ page }) => {
    await open(page, `/#/${ws}/record/${S[n]}`);
    const box = page.getByLabel(card, { exact: true }).first(), row = box.locator("tbody tr").filter({ hasText: "잘못 올린 파일.pdf" });
    await expect(row).toHaveCount(1);
    await row.locator('[data-act="record-file-manage"]').click();
    await shot(page, `${no}1_파일관리`);
    if (BEFORE) return;
    await page.keyboard.press("Escape");
    await expect(dlg(page, "파일 관리")).toHaveCount(0);
    await purge(page, async () => { await row.locator('[data-act="record-file-manage"]').click(); await dlg(page, "파일 관리").locator('[data-act="record-purge"]').click(); }, ["잘못 올린 파일.pdf", "진단 기록이 없어 목록 줄까지"], `${no}2_확인창`);
    await expect(row).toHaveCount(0);
    await page.reload();
    await expect(box.locator("tbody tr").filter({ hasText: "진단한 파일.pdf" })).toHaveCount(1);
    await expect(row).toHaveCount(0);
    await shot(page, `${no}3_삭제뒤`, box);
  });
}

test("진단한 파일: 진단은 남고 숨긴 것 카드에 '원본 삭제됨'(다시 보이기 없음)", async ({ page }) => {
  test.skip(BEFORE);
  await open(page, `/#/weiz/record/${S[A]}`);
  const box = page.getByLabel("올린 생기부", { exact: true }).first(), row = box.locator("tbody tr").filter({ hasText: "진단한 파일.pdf" });
  await purge(page, async () => { await row.locator('[data-act="record-file-manage"]').click(); await dlg(page, "파일 관리").locator('[data-act="record-purge"]').click(); }, ["진단 1건"], "14_진단있음_확인창");
  await expect(row).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("진단 기록").locator("tbody tr")).toHaveCount(1);
  const hid = page.getByLabel("숨긴 생기부·진단");
  await hid.getByRole("button", { name: /숨긴 것 보기/ }).click();
  await expect(hid.locator("tbody tr")).toContainText("원본 삭제됨");
  await expect(hid.getByRole("button", { name: /다시 보이기|완전히 삭제/ })).toHaveCount(0);
  await shot(page, "15_숨긴것카드", hid);
});

test("합격한 학생 목록에 등록된 생기부 · 숨긴 진단만 있는 파일: 확인 창이 서버가 센 대로 무엇이 남는지 적음", async ({ page }) => {
  test.skip(BEFORE);
  sql(`with r as (insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at) values ('${S[A]}', 'ALL', '${S[A]}/case.pdf', '사례로 쓰는 파일.pdf', 1000, '${TEXT(A)}', now()) returning id, student_id, storage_bucket, storage_path),
    d as (insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, scores_json, status) select student_id, id, 'ALL', 200, 'pass', '{"currentTotal":200}', 'archived' from r),
    x as (insert into admission.exemplar_files (workspace_id, source, track_id, record_file_id, outcome, storage_bucket, storage_path, parse_status) select 'weiz', 'auto', t.id, r.id, 'sci_final', r.storage_bucket, r.storage_path, 'done' from r join people.student_tracks t on t.student_id = r.student_id and t.track = 'sci' returning id)
    insert into admission.exemplars (workspace_id, file_id, category, kind, outcome, content) select 'weiz', id, 'math_inquiry', 'text', 'sci_final', '가상 자동 사례 ' || g from x, generate_series(1, 2) g`);
  await open(page, `/#/weiz/record/${S[A]}`);
  const row = page.getByLabel("올린 생기부", { exact: true }).first().locator("tbody tr").filter({ hasText: "사례로 쓰는 파일.pdf" });
  await purge(page, async () => { await row.locator('[data-act="record-file-manage"]').click(); await dlg(page, "파일 관리").locator('[data-act="record-purge"]').click(); }, ["진단 1건(숨긴 진단도 셈)", "저장한 문장 2개도 남습니다", "합격한 학생 목록에 다시 이어집니다"], "16_합격사례로쓰는파일_확인창");
  await expect(row).toHaveCount(0);
  await page.goto("/#/weiz/record/cases");
  await expect(page.locator(".content tbody tr").filter({ hasText: A }).first()).toContainText("원본 삭제됨");
});

test("저장소에 파일이 없으면: 삭제하지 못했다고 알리고, 다시 누르면 목록 줄까지 정리", async ({ page }) => {
  test.skip(BEFORE);
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at) values ('${S[A]}', 'B', '${S[A]}/none.pdf', '저장소에 없는 파일.pdf', 1000, '${TEXT(A)}', now())`);
  await open(page, `/#/weiz/record/${S[A]}`);
  const row = page.getByLabel("올린 생기부", { exact: true }).first().locator("tbody tr").filter({ hasText: "저장소에 없는 파일.pdf" }), d = dlg(page, "완전히 삭제");
  await row.locator('[data-act="record-file-manage"]').click();
  await dlg(page, "파일 관리").locator('[data-act="record-purge"]').click();
  await d.locator('[data-act="purge-go"]').click();
  await expect(d.getByRole("alert")).toContainText("저장소에서 이 파일을 찾지 못해");
  await shot(page, "17_저장소에_없음");
  await d.locator('[data-act="purge-go"]').click();
  await expect(page.locator(".toast").last()).toContainText("완전히 삭제했습니다");
  await expect(d).toHaveCount(0);
});

test("합격 사례: 저장한 문장이 있으면 줄이 '원본 삭제됨'으로 · 없으면 줄까지", async ({ page }) => {
  await open(page, "/#/weiz/record/exemplars");
  const main = page.locator(".content"), row = (t: string) => main.locator("tbody tr").filter({ hasText: t });
  await expect(row("가상합격하나").first()).toBeVisible();
  await shot(page, "21_합격사례");
  if (BEFORE) return;
  for (const [t, keep] of [["가상합격하나", "문장 1건"], ["가상합격둘", "목록 줄까지"]]) await purge(page, () => page.getByRole("button", { name: new RegExp(`${t}.*완전히 삭제`) }).click(), [t, keep], `22_${t}_확인창`);
  await page.reload();
  // 남은 줄은 숨긴 파일 쪽으로 옮겨 감
  await page.getByLabel("숨긴 파일 보기").check();
  await expect(row("가상합격하나").first()).toContainText("원본 삭제됨");
  await expect(row("가상합격하나").first().getByRole("button"), "원본이 없으니 누를 단추도 없음").toHaveCount(0);
  await expect(row("가상합격하나").first(), "삭제한 원본에 글자 수 경고를 붙이지 않음").not.toContainText("너무 짧음");
  await expect(row("가상합격둘")).toHaveCount(0);
  await shot(page, "23_합격사례_삭제뒤");
  // 왼쪽 목록의 [합격 사례] 화면: 그 줄이 바로 '원본 삭제됨'으로 보임
  await page.goto("/#/weiz/record/cases");
  await expect(row("가상합격하나").first()).toContainText("원본 삭제됨");
  await expect(row("가상합격하나").first().getByRole("button", { name: "원본 보기" })).toHaveCount(0);
  await expect(row("가상합격둘")).toHaveCount(0);
  await shot(page, "24_합격사례목록_삭제뒤");
});

test("입학요강 · 기출: 목록에서 사라짐", async ({ page }) => {
  await open(page, "/#/weiz/apply/materials");
  const row = page.locator("tbody tr").filter({ hasText: "2027 가상고 요강.pdf" });
  await expect(row).toHaveCount(1);
  await shot(page, "31_입학요강");
  if (BEFORE) return;
  await purge(page, () => page.getByRole("button", { name: "2027 가상고 요강.pdf 완전히 삭제" }).click(), ["2027 가상고 요강.pdf"], "32_입학요강_확인창");
  await page.reload();
  await expect(page.locator("tbody tr").filter({ hasText: "2028 가상고 요강.pdf" })).toHaveCount(1);
  await expect(row).toHaveCount(0);
  await shot(page, "33_입학요강_삭제뒤");
});

test("입력 권한: [완전히 삭제]가 꺼져 있고 까닭이 보임", async ({ page }) => {
  test.skip(BEFORE);
  sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at) values ('${S[A]}', 'B', '${S[A]}/ed.pdf', '입력이 보는 파일.pdf', 1000, '${TEXT(A)}', now())`);
  await open(page, `/#/weiz/record/${S[A]}`, [ED, "가상입력"]);
  const row = page.locator("tr").filter({ hasText: "입력이 보는 파일.pdf" }), mng = row.getByRole("button", { name: "입력이 보는 파일.pdf 파일 관리" });
  await expect(mng, "창의 첫 일은 다시 읽기라 단추 이름은 '삭제'가 아님").toHaveText("관리");
  await expect(row.locator("td").nth(5), "진단할 수 없으면 빈칸").toHaveText("");
  await prShot(page, 920, "record-files");
  await mng.click();
  await expect(dlg(page, "파일 관리").locator('[data-act="record-purge"]')).toBeDisabled();
  await expect(dlg(page, "파일 관리")).toContainText("관리 권한만 삭제할 수 있습니다");
  await shot(page, "51_입력권한");
});
