// 학생 등록 · 입시 등록: 서버까지 가서 저장된 뒤 답만 끊긴 다음, 값을 고쳐 다시 넣어도 하나(lib/student_resend.ts, 2027-01-01). 여러 명은 먼저 묻는다. 학생 · 계정 화면은 두 작업공간이 함께 쓰므로 모두 두 작업공간에서 돈다. 자료는 모두 가상
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { gradeYear } from "../../web/src/shared/core/grade";
import { call, OWNER, token, type J } from "./click_audit_seed";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API } from "./urls";

for (const WS of ["weiz", "yonsei"]) test.describe(`작업공간 ${WS === "weiz" ? "A" : "B"}`, () => {
  test.describe.configure({ mode: "serial" });
  const A = WS === "weiz";
  test.beforeAll(async () => { await resetDb(); execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", `update core.workspace_areas set ready = true where workspace_id = '${WS}' and area = 'admission'`]); }); // 입시 메뉴를 켠 채로
  const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/student_resend`;
  const shot = async (page: Page, n: string) => { mkdirSync(OUT, { recursive: true }); for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${WS}_${n}_${w}.png` }); } };
  const S: J = {};
  const names = async (rq: Parameters<typeof call>[0]) => ((await call(rq, S.tk, "studentList", {}, WS)).rows as J[]).map((r) => r.name as string).filter((n) => n.startsWith("가상")).sort();
  /** 다음 한 번의 a 요청은 서버까지 가되 답은 버린다. 돌려줌 = 끊긴 횟수 */
  async function loser(page: Page): Promise<{ next(a: string): void; n(): number }> {
    let n = 0; const lose = new Set<string>();
    await page.route(API, async (r) => { const a = (r.request().postDataJSON() as J | null)?.action as string; if (!lose.delete(a)) return r.fallback(); await r.fetch(); n++; await r.abort("internetdisconnected"); });
    return { next: (a) => { lose.add(a); }, n: () => n };
  }
  const start = async (page: Page, to: string) => { await prepare(page); await page.setViewportSize({ width: 1707, height: 897 }); await page.goto("/"); await loginAs(page, OWNER.email, OWNER.name); await page.goto(`/#/${WS}/${to}`); };

  test("준비: 가상 학생 하나", async ({ request }) => { S.tk = await token(request, OWNER.email, OWNER.name); S.a = (await call(request, S.tk, "studentSave", { name: "가상있던이", entry_year: 2025 }, WS)).id; });

  test("한 명: 답만 끊긴 뒤 이름을 고쳐 다시 [등록]하면 한 번 묻고, [앞 학생 고치기]면 그 학생을 고쳤다고 알림", async ({ page, request }) => {
    await start(page, "students"); const L = await loser(page), d = page.getByRole("dialog", { name: "학생 등록" }), go = d.getByRole("button", { name: "등록", exact: true }), q = page.getByRole("dialog", { name: "앞서 보낸 학생을 고칠까요?" });
    await page.getByRole("button", { name: "+ 학생 등록" }).first().click();
    await d.getByLabel("1번째 줄 이름").fill("가상틀린이"); L.next("studentBulkSave"); await go.click();
    await expect.poll(L.n).toBe(1); await expect(go).toBeEnabled(); expect(await names(request)).toEqual(["가상있던이", "가상틀린이"]);
    await d.getByLabel("1번째 줄 이름").fill("가상바른이"); await go.click();
    await expect(q).toContainText("그때 보낸 '가상틀린이' 학생이 이미 명단에 들어갔을 수 있습니다."); await shot(page, "05_한명_묻기"); await q.getByRole("button", { name: "취소" }).click();
    await expect(q).toHaveCount(0); await expect(d.getByLabel("1번째 줄 이름")).toHaveValue("가상바른이"); expect(await names(request), "취소하면 보내지 않음").toEqual(["가상있던이", "가상틀린이"]);
    await go.click(); await q.getByRole("button", { name: "앞 학생 고치기" }).click();
    await expect(d).toHaveCount(0); await expect(page.locator("#toasts")).toContainText("앞서 보낸 등록이 이미 들어가 있어, 새로 만들지 않고 그 학생을 고쳤습니다(가상틀린이 → 가상바른이).");
    await expect(page.locator("#net .net-band"), "앞 저장이 어떻게 됐는지 답이 왔으니 붉은 줄도 거둠").toHaveCount(0);
    await shot(page, "01_한명_고쳤다고_알림"); expect(await names(request)).toEqual(["가상바른이", "가상있던이"]);
  });

  test("한 명: 답만 끊긴 뒤 다른 학생 이름을 쓰면 [새로 넣기]로 둘 다 남고 · 이름이 같으면 안 묻고 그 학생을 고침", async ({ page, request }) => {
    await start(page, "students"); const L = await loser(page), d = page.getByRole("dialog", { name: "학생 등록" }), go = d.getByRole("button", { name: "등록", exact: true }), q = page.getByRole("dialog", { name: "앞서 보낸 학생을 고칠까요?" });
    const open = async (n: string) => { await page.getByRole("button", { name: "+ 학생 등록" }).first().click(); await d.getByLabel("1번째 줄 이름").fill(n); L.next("studentBulkSave"); const k = L.n(); await go.click(); await expect.poll(L.n).toBe(k + 1); await expect(go).toBeEnabled(); };
    const mine = async (p: string) => ((await call(request, S.tk, "studentList", {}, WS)).rows as J[]).filter((r) => (r.name as string).startsWith(p)).map((r) => [r.name, r.school_name]).sort();
    await open("가상앞사람"); await d.getByLabel("1번째 줄 이름").fill("가상앞다음"); await go.click(); await q.getByRole("button", { name: "'가상앞다음' 새로 넣기" }).click();
    await expect(d).toHaveCount(0); expect((await mine("가상앞")).map((x) => x[0])).toEqual(["가상앞다음", "가상앞사람"]);
    await open("가상같은이"); await d.getByLabel("1번째 줄 학교").fill("가상중"); await go.click();
    await expect(d).toHaveCount(0); await expect(q).toHaveCount(0); expect(await mine("가상같은")).toEqual([["가상같은이", "가상중"]]);
  });

  test("여러 명: 답만 끊긴 뒤 그대로 다시 누르면 안 묻고 끝남 · 고친 줄이 있으면 먼저 묻고, 취소하면 보내지 않음", async ({ page, request }) => {
    await start(page, "students"); const L = await loser(page), d = page.getByRole("dialog", { name: "학생 등록" }), go = d.getByRole("button", { name: "등록", exact: true }), q = page.getByRole("dialog", { name: "앞서 보낸 등록을 먼저 확인할까요?" });
    const open = async (a: string, b: string) => {
      await page.getByRole("button", { name: "+ 학생 등록" }).first().click(); await d.getByRole("tab", { name: "여러 명" }).click();
      const all = d.getByLabel("모두 이 센터로"); if (await all.count() && await all.isEnabled()) await all.selectOption({ index: 1 });
      await d.getByLabel("1번째 줄 이름").fill(a); await d.getByLabel("2번째 줄 이름").fill(b); L.next("studentBulkSave"); const n = L.n(); await go.click(); await expect.poll(L.n).toBe(n + 1); await expect(go).toBeEnabled();
    };
    await open("가상여럿하나", "가상여럿둘"); await go.click(); await expect(d).toHaveCount(0); await expect(q).toHaveCount(0);
    expect((await names(request)).filter((n) => n.startsWith("가상여럿"))).toEqual(["가상여럿둘", "가상여럿하나"]); await expect(page.locator("#net .net-band"), "그대로 다시 보내 저장됐으니 붉은 줄도 거둠").toHaveCount(0);
    await open("가상다음하나", "가상다음둘"); await d.getByLabel("2번째 줄 이름").fill("가상다음셋"); await go.click();
    await expect(q).toContainText("고친 줄 1개(가상다음셋)를 등록하면 고치기 전 학생과 고친 학생이 둘 다 남을 수 있습니다."); await shot(page, "02_여러명_묻기");
    await q.getByRole("button", { name: "취소" }).click(); await expect(q).toHaveCount(0); await expect(d.getByLabel("2번째 줄 이름")).toHaveValue("가상다음셋"); expect((await names(request)).filter((n) => n.startsWith("가상다음"))).toEqual(["가상다음둘", "가상다음하나"]);
    await go.click(); await q.getByRole("button", { name: "그대로 등록" }).click(); await expect(d).toHaveCount(0);
    expect((await names(request)).filter((n) => n.startsWith("가상다음"))).toEqual(["가상다음둘", "가상다음셋", "가상다음하나"]);
  });

  test("계정 추가: 답만 끊긴 뒤 주소를 고쳐 넣으면, 앞 주소의 계정이 남아 있다고 알림", async ({ page }) => {
    await start(page, "admin/users"); const L = await loser(page), d = page.getByRole("dialog", { name: "계정 추가" }), go = d.getByRole("button", { name: "저장", exact: true });
    await page.getByRole("button", { name: "+ 계정 추가" }).click(); await d.getByLabel(/이메일/).first().fill("ka-wrong@test.kr"); L.next("userSave"); await go.click();
    await expect.poll(L.n).toBe(1); await expect(go).toBeEnabled(); await d.getByLabel(/이메일/).first().fill("ka-right@test.kr"); await go.click();
    await expect(d).toHaveCount(0); await expect(page.locator("#toasts")).toContainText("앞서 보낸 ka-wrong@test.kr 계정도 이미 들어가 있습니다."); await shot(page, "04_계정_앞주소_남음");
  });

  test("학생 화면 [입시 등록] · 입시 메뉴 '입시 명단에 넣기': 답만 끊긴 뒤 학년도를 고쳐 다시 넣어도 등록은 하나", async ({ page, request }) => {
    const Y = (n: number) => String(gradeYear() + n); // 고르기에 있는 학년도는 학년 해부터 3년 뒤까지(shared/ui/admyear.ts)
    const regs = async () => { const x = await call(request, S.tk, "studentGet", { id: S.a }, WS); return (A ? x.tracks.sci_regs : x.adm_regs) as J[]; }, years = async () => (await regs()).map((r) => String(r.school_year));
    await start(page, `students/${S.a}`); const L = await loser(page), card = A ? page.getByLabel("학생 구분") : page.getByTestId("stu-foreign-reg"), d = page.getByRole("dialog", { name: "입시 등록" }), go = d.getByRole("button", { name: "입시 등록", exact: true }), year = d.getByRole("combobox").first();
    await card.getByRole("button", { name: "입시 등록", exact: true }).click(); await year.selectOption(Y(3)); L.next(A ? "studentTrackSave" : "studentBulkSave"); await go.click();
    await expect.poll(L.n).toBe(1); await expect(go).toBeEnabled(); expect(await years()).toEqual([Y(3)]);
    await year.selectOption(Y(2)); await go.click(); await expect(d).toHaveCount(0); await expect(card).toContainText(`입시 ${Y(2)}학년도`); await expect(card).not.toContainText(`입시 ${Y(3)}학년도`); expect(await years()).toEqual([Y(2)]);
    await shot(page, "03_입시등록_하나");
    await page.goto(`/#/${WS}/apply`); await page.locator(".head").getByRole("button", { name: "+ 학생 등록" }).click();
    const r = page.getByRole("dialog", { name: "학생 등록" }), put = r.locator("[data-act=reg-pick-save]"); await r.getByRole("tab", { name: "입시 명단에 넣기" }).click();
    await r.getByRole("radio", { name: /가상있던이/ }).check(); await r.getByLabel("입시 학년도").selectOption(Y(1)); L.next("studentBulkSave"); await put.click(); await expect.poll(L.n).toBe(2); await expect(put).toBeEnabled();
    await r.getByLabel("입시 학년도").selectOption(Y(3)); await put.click(); await expect(r).toHaveCount(0); expect((await years()).sort()).toEqual([Y(2), Y(3)].sort());
  });

  // 101명 이상(옛 생기부분석은 줄 수를 막지 않음): 화면이 100명씩 나눠 차례로 보낸다. 251줄 = 세 번
  test("여러 명 251줄: 한 번 누르면 나눠서 끝까지 · 가운데에서 답을 잃거나 막히면 어디까지 들어갔고 어느 줄이 왜 안 됐는지 보임 · 다시 누르면 이어서, 둘이 되지 않음", async ({ page, request }) => {
    test.setTimeout(240_000); const long = { timeout: 60_000 };
    const nm = (i: number) => `가상줄${String(i).padStart(3, "0")}`, kids = async () => (await names(request)).filter((n) => n.startsWith("가상줄"));
    await start(page, "students"); const d = page.getByRole("dialog", { name: "학생 등록" }), go = d.getByRole("button", { name: /^등록/ }), row = (i: number) => d.getByRole("row").nth(i - 1);
    const sent: J[][] = []; let plan: ("ok" | "lost" | "busy")[] = [], hold: Promise<void> | undefined;
    await page.route(API, async (r) => {
      const b = r.request().postDataJSON() as J | null; if (b?.action !== "studentBulkSave") return r.fallback();
      sent.push(b.rows as J[]); const how = plan.shift() ?? "ok"; if (hold && sent.length === 2) await hold;
      if (how === "busy") return r.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "다른 분이 같은 학생을 저장하는 중입니다. 잠시 뒤 다시 눌러 주세요.", code: "busy" }) });
      if (how === "ok") return r.fallback(); await r.fetch(); await r.abort("internetdisconnected");
    });
    await page.getByRole("button", { name: "+ 학생 등록" }).first().click(); await d.getByRole("tab", { name: "여러 명" }).click();
    const all = d.getByLabel("모두 이 센터로"); if (await all.count() && await all.isEnabled()) await all.selectOption({ index: 1 });
    const text = Array.from({ length: 251 }, (_, i) => `${nm(i === 250 ? 4 : i + 1)}\t가상중\t중2`).join("\n"); // 마지막 줄은 넷째 줄과 같은 학생
    await d.getByLabel("1번째 줄 이름").evaluate((el, t) => { const dt = new DataTransfer(); dt.setData("text/plain", t); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
    await expect(d.getByRole("row")).toHaveCount(251, long);
    // ① 가운데 묶음의 답을 잃음
    let free = () => {}; hold = new Promise((f) => { free = f; }); plan = ["ok", "lost"]; await go.click();
    await expect(go).toHaveText("등록 중… 100 / 251명", long); await shot(page, "06_나눠_보내는_중"); free(); await expect(go).toHaveText("등록", long);
    expect(sent.map((x) => x.length), "멈춘 뒤 셋째 묶음은 보내지 않음").toEqual([100, 100]); expect((await kids()).length, "서버에는 200명").toBe(200);
    await expect(d).toContainText("100명을 등록했고, 그다음에서 멈췄습니다. 서버의 답을 받지 못했습니다(인터넷 연결을 확인해 주세요). 들어갔는지 모르는 줄: '가상줄101' ~ '가상줄200' 100줄 · 아직 보내지 않은 줄: '가상줄201' ~ '가상줄004' 51줄. [등록]을 다시 누르면 남은 줄만 이어서 등록합니다(이미 들어간 학생은 두 번 넣지 않음).");
    await expect(d.locator(".dlg-err"), "줄이 많아도 창 맨 위에 보임").toBeInViewport(); await expect(d.locator(".dlg-err")).toContainText("100명을 등록했고, 그다음에서 멈췄습니다.");
    await expect(d.getByRole("row")).toHaveCount(151); await expect(d.getByLabel("1번째 줄 이름", { exact: true })).toHaveValue(nm(101));
    await expect(row(100)).toContainText("답을 받지 못해 들어갔는지 모릅니다."); await expect(row(101)).toContainText("아직 보내지 않았습니다."); await shot(page, "07_답을_잃고_멈춤");
    await row(100).scrollIntoViewIfNeeded(); await shot(page, "08_줄마다_까닭");
    // ② 앞 묶음을 다시 보냈는데 이번에는 막힘 — 앞 것이 들어갔는지는 아직 모르므로 '등록되지 않은 줄'이라고 하지 않음
    plan = ["busy"]; await go.click(); await expect(d).toContainText("등록하다가 멈췄습니다. 다른 분이 같은 학생을 저장하는 중입니다. 잠시 뒤 다시 눌러 주세요. 들어갔는지 모르는 줄: '가상줄101' ~ '가상줄200' 100줄", long);
    await expect(row(1)).toContainText("앞서 보낸 것이 들어갔는지는 아직 모릅니다."); expect(sent.pop()).toEqual(sent[1]);
    // 다시 누르면 앞 묶음 그대로 먼저, 이어서 나머지 — 나머지가 막히면 그 까닭
    plan = ["ok", "busy"]; await go.click(); await expect(d).toContainText("100명을 등록했고, 그다음에서 멈췄습니다. 다른 분이 같은 학생을 저장하는 중입니다. 잠시 뒤 다시 눌러 주세요. 등록되지 않은 줄: '가상줄201' ~ '가상줄004' 51줄.", long);
    expect(sent[2], "같은 줄 · 같은 열쇠").toEqual(sent[1]); expect((await kids()).length).toBe(200); await expect(page.locator("#net .net-band"), "앞 저장이 어떻게 됐는지 알았으니 붉은 줄을 거둠").toHaveCount(0);
    await expect(d.getByRole("row")).toHaveCount(51); await expect(row(1)).toContainText("다른 분이 같은 학생을 저장하는 중입니다."); await shot(page, "09_막혀서_멈춤");
    // ③ 끝까지: 같은 학생 한 줄만 남아 사람이 고름
    await go.click(); await expect(d).toContainText("50명을 등록했습니다. 표에 남은 1줄은 등록되지 않았습니다(줄 아래 사유 확인).", long);
    await expect(d.getByRole("row")).toHaveCount(1); await expect(d).toContainText("같은 학생으로 보입니다: 가상줄004"); await expect(d).not.toContainText("다른 분이 같은 학생을 저장하는 중입니다."); await shot(page, "10_한_줄_남음");
    const k = await kids(); expect([k.length, new Set(k).size]).toEqual([250, 250]);
    await d.getByLabel(/^이름이 같은 다른 학생으로 새로/).check(); await go.click(); await expect(d).toHaveCount(0, long); await expect(page.locator("#toasts")).toContainText("1명을 등록했습니다."); expect((await kids()).length).toBe(251);
  });

  test("여러 명 101줄: 막힘 없이 한 번 누르면 끝남 · 창이 닫히고 101명을 등록했다고 알림", async ({ page, request }) => {
    test.setTimeout(120_000); const long = { timeout: 60_000 };
    await start(page, "students"); const d = page.getByRole("dialog", { name: "학생 등록" });
    await page.getByRole("button", { name: "+ 학생 등록" }).first().click(); await d.getByRole("tab", { name: "여러 명" }).click();
    const all = d.getByLabel("모두 이 센터로"); if (await all.count() && await all.isEnabled()) await all.selectOption({ index: 1 });
    const text = Array.from({ length: 101 }, (_, i) => `가상백${String(i + 1).padStart(3, "0")}\t가상중\t중2`).join("\n");
    await d.getByLabel("1번째 줄 이름").evaluate((el, t) => { const dt = new DataTransfer(); dt.setData("text/plain", t); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
    await expect(d.getByRole("row")).toHaveCount(101, long); await d.getByRole("button", { name: "등록", exact: true }).click();
    await expect(d).toHaveCount(0, long); await expect(page.locator("#toasts")).toContainText("101명을 등록했습니다."); await shot(page, "11_101명_끝");
    expect((await names(request)).filter((n) => n.startsWith("가상백")).length).toBe(101);
  });
});
