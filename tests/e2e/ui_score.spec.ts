// 화면 점수표 측정(항목 117): 고른 화면을 폭 1707 · 390 에서 열어 그려진 화면의 계산된 값을 모은다(ui_probe.ts). 점수는 tools/ui-score.mjs 가 매긴다.
//   UI_SCORE_OUT 이 있을 때만 돈다(npm run ui-score 가 넣음). 화면 = UI_SCORE_SCREENS '이름=작업공간열쇠/주소꼬리' 쉼표 목록 · 폭 = UI_SCORE_WIDTHS.
//   가상 자료는 frame_seed(FRAME_SEED · FRAME_ADM)와 같다. 계정 = 원장(가상). UI_SCORE_ONE=1 이면 센터 하나만 맡은 가상 계정.
//   작업공간 열쇠(ws.json)는 UI_SCORE_BASE(판 폴더들을 담는 폴더)에 둔다 — 판마다 새 폴더를 만들므로.
//   더 재는 것(12-19): 없애라고 하신 이름(docs/ui-score/없앤이름.json)이 화면 글자에 있나 · 지우는 동작을 누르면 묻는가(묻고 나면 취소).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { loginAs, prepare } from "./fixtures";
import { OWNER } from "./click_audit_seed";
import { frameWs, homeKinds, oneCenter } from "./frame_seed";
import { uiProbe } from "./ui_probe";
import { stuckGap, uiProbe2 } from "./ui_probe2";
import { uiProbe3 } from "./ui_probe3";

const OUT = process.env.UI_SCORE_OUT ?? "";
test.skip(!OUT, "UI_SCORE_OUT 이 있을 때만(npm run ui-score)");
test.setTimeout(20 * 60_000);
const WIDTHS = (process.env.UI_SCORE_WIDTHS ?? "1707,390").split(",").map(Number);
const H: Record<number, number> = { 1707: 960, 390: 844, 1920: 1080, 1440: 900 };
const PARTS: [string, string][] = [["주된 단추", "main .hrow .btn.pri"], ["보통 단추", "main .btn:not(.pri):not(.qc):not(:disabled)"], ["글 링크", "main :is(a.lnk, button.lnk)"],
  ["고르기", "main .cond select"], ["알약", "main .chip"], ["거름 알약", "main .qchips"], ["센터 표시", "main .hctr"], ["표 머리", "main table thead tr"], ["표 줄", "main table tbody tr:has(td + td + td)"],
  ["왼쪽 묶음", "aside.side .sgrp"]];
// 센터 하나만 맡은 계정(UI_SCORE_ONE)에서 보이는 목록 표의 '센터' 칸 머리(총괄 msg_e5e7a4d3bfdf 2 — 센터가 하나면 칸마다 같은 이름이 되풀이됨)
const CENTER_COL = `(() => [...document.querySelectorAll("main table thead th")].filter((th) => th.textContent.trim() === "센터" && th.getClientRects().length).map((th) => { const t = th.closest("table"); return (t.getAttribute("aria-label") || t.className || "table") + " › 센터"; }))()`;
const GONE: { name: string; where: "top" | "all"; re?: string }[] = JSON.parse(readFileSync("docs/ui-score/없앤이름.json", "utf8")).names;
const SCREENS = (process.env.UI_SCORE_SCREENS ?? "home=A/home,record=A/record,naesin=A/naesin/input").split(",").map((s) => { const i = s.indexOf("="); return [s.slice(0, i), s.slice(i + 1)]; }); // 이름은 첫 "=" 앞 — 주소에 "=" 가 있어도(?v=f. 꼴) 주소 전체를 받음

/** 화면 '이름=열쇠/주소!누를 이름'(앞에 ~ 를 붙이면 그 글이 든 이름): 연 뒤 본문(또는 열린 창)에서 그 이름의 단추·링크 하나를 눌러 그 상태(창이 열린 상태 등)를 잰다 — 창 안 표도 같은 점수표로(총괄 msg_8d4680aa2bfc).
 *  창이 열리면 창 밖을 누르는 점검(안내 · 지우기 · 접기)은 아래 modal 로 건너뛴다 */
async function openBy(page: Page, want: string): Promise<void> {
  const exact = !want.startsWith("~"), name = exact ? want : want.slice(1); // "~고치기" = 이름에 그 글이 든 것(예: "가상학생 고치기")
  const b = page.locator("main, dialog[open]").getByRole("button", { name, exact }).or(page.locator("main").getByRole("link", { name, exact })).first();
  await b.click({ timeout: 10_000 }).catch(() => {});
  await page.locator("dialog[open], .side-panel, aside.panel").first().waitFor({ timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(700);
}

/** 머리 줄 단추 자리 차례(총괄 판정 102516 2 — 같은 화면 · 같은 폭에서 계정이 달라도 같아야 함): 머리 줄(.hrow)의 제목 · 센터 · 저장 표시 · 단추를
 *  줄(세로 가운데 8px 안)마다 왼쪽부터 적는다. 예 "제목 센터 저장 표시 / 바뀐 내역 + 줄 추가" */
const HEAD_SIG = `(() => { const h = document.querySelector("main .head .hrow"); if (!h) return "";
  const parts = []; for (const e of h.querySelectorAll(".title, .hctr, .hsave, .hacts :is(button, a), .btn.pri, :scope > a")) {
    const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const name = e.matches(".title") ? "제목" : e.matches(".hctr") ? "센터" : e.matches(".hsave") ? "저장 표시" : (e.textContent || "").trim().replace(/\\s+/g, " ");
    parts.push({ t: r.top + r.height / 2, l: r.left, name }); }
  parts.sort((a, b) => a.t - b.t || a.l - b.l); const rows = [];
  for (const x of parts) { const row = rows.find((r) => Math.abs(r.t - x.t) <= 8); if (row) row.items.push(x); else rows.push({ t: x.t, items: [x] }); }
  return rows.map((r) => r.items.sort((a, b) => a.l - b.l).map((x) => x.name).join(" ")).join(" / "); })()`;

/** 접은 왼쪽 목록의 이름 조건(총괄 결정 msg_4cb28463b030, 규칙바꾼기록 20): 접은 목록 안의 줄 · 펼치기 단추에 한해 셋을 모두 갖추면 이름 있는 것으로 본다 —
 *  ① title 과 aria-label 이 같고 줄은 펼친 모습의 글자(.tx)와도 같음 ② 올리면 그 이름이 뜸(.minitip) ③ 한 목록 안 줄의 그림이 서로 다름.
 *  갖춘 것에만 data-uiscore-mini 를 붙여 잼(ui_probe 글자 없는 누르는 것에서 뺌). 줄마다 올린 모습을 찍는다 */
async function miniNames(page: Page, hoverShot: string): Promise<{ sel: string; ok: boolean; why: string }[]> {
  const items = page.locator("aside.side.mini :is(a.item.nav, button.tog)");
  const out: { sel: string; ok: boolean; why: string; icon: string; i: number }[] = [];
  for (let i = 0; i < await items.count(); i++) {
    const el = items.nth(i);
    if (!(await el.isVisible())) continue;
    const v = await el.evaluate((e) => ({ tog: e.matches("button.tog"), title: e.getAttribute("title") ?? "", aria: e.getAttribute("aria-label") ?? "",
      tx: (e.querySelector(".tx")?.textContent ?? "").trim(), icon: e.querySelector("svg")?.innerHTML ?? "", sel: `${e.tagName.toLowerCase()}.${[...e.classList].join(".")} "${e.getAttribute("aria-label") ?? ""}"` }));
    await el.hover();
    await page.waitForTimeout(150);
    const tip = await page.locator(".minitip:not([hidden])").first().innerText().catch(() => "");
    // 올린 모습: 첫 줄(펼치기 단추 말고)은 hoverShot, 나머지(줄 · 아래 칸 톱니 · 펼치기 단추)는 -n 붙여 모두(총괄 판정 msg_e5e7a4d3bfdf 1 · 5 — 맨 위 · 맨 아래 말풍선이 잘리지 않는지)
    await page.screenshot({ path: !v.tog && !out.some((o) => o.icon) ? hoverShot : hoverShot.replace(/\.png$/, `-${i}.png`) });
    const why = [!v.aria || v.title !== v.aria ? "title · aria-label 다름" : "", !v.tog && v.tx !== v.aria ? "펼친 글자와 다름" : "", tip.trim() !== v.aria ? "올려도 이름 안 뜸" : ""].filter(Boolean).join(" · ");
    out.push({ sel: v.sel, ok: !why, why, icon: v.tog ? "" : v.icon, i });
  }
  for (const o of out) if (o.icon && out.filter((x) => x.icon === o.icon).length > 1) { o.ok = false; o.why = [o.why, "같은 그림 되풀이"].filter(Boolean).join(" · "); }
  for (const o of out) if (o.ok) await items.nth(o.i).evaluate((e) => e.setAttribute("data-uiscore-mini", "1"));
  await page.mouse.move(-10, -10);
  return out.map(({ sel, ok, why }) => ({ sel, ok, why }));
}

test("화면 점수표 측정", async ({ page, request }) => {
  mkdirSync(OUT, { recursive: true });
  const ws = await frameWs(request, process.env.UI_SCORE_BASE ?? OUT);
  const who = process.env.UI_SCORE_ONE ? await oneCenter(request, ws.A as string) : OWNER;
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, who.email, who.name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  const raw: Record<string, unknown> = {};
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: H[w] ?? 900 });
    for (const [name, tail] of SCREENS) {
      const [path, click] = tail.split("!"), [k, ...rest] = path.split("/");
      await page.goto(`/#/${ws[k]}/${rest.join("/")}`);
      await expect(page.locator("main.main .loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 20_000 }).catch(() => {});
      if (click) await openBy(page, click);
      await page.mouse.move(-10, -10); // 사진에 마우스 올림 모양이 남지 않게(마우스를 창 밖으로)
      await page.waitForTimeout(700);
      // 읽는 중(본문 옅게 data-net · 띠 .net-bar)이 끝난 뒤에만 찍는다 — 읽는 중에 찍힌 사진은 글자가 옅어 판정을 그르친다(043214 내신 KPI 회색)
      await page.waitForFunction(() => !document.querySelector("main.main[data-net], main.main[aria-busy=true], .net-bar"), null, { timeout: 20_000 }).catch(() => {});
      mkdirSync(`${OUT}/shots`, { recursive: true });
      const shot = `${OUT}/shots/${name}-${w}.png`;
      await page.screenshot({ path: shot });
      // 첫 화면 밖(본문 맨 아래)도 한 장 — 총괄이 사진으로 판정할 때 씀. 점수에는 안 씀. 본문은 main 의 .content 안에서 굴러가므로 그것을 끝까지 내렸다가 되돌린다
      //   본문이 굴러가는 곳 = .content(보통) 또는 main 전체(좁은 화면에서 쪽 전체가 굴러가는 화면 — 홈 390, 총괄 12-19 M3)
      const roll = () => [...document.querySelectorAll<HTMLElement>("main.main .content, main.main")].find((m) => m.scrollHeight > m.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(m).overflowY));
      const down = await page.evaluate(`(() => { const m = (${roll})(); if (!m) return false; m.scrollTop = m.scrollHeight; return true; })()`) === true;
      let gap: unknown[] = []; // 끝 사진 상태에서 붙은 줄 위 틈(총괄 판정 msg_61bd3f17c784 2 — 굴리지 않는 화면은 빈 목록)
      if (down) { await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/shots/${name}-${w}-end.png` }); gap = await page.evaluate(stuckGap); await page.evaluate(`(${roll})()?.scrollTo(0, 0)`); await page.waitForTimeout(300); }
      const probe = { ...await page.evaluate(uiProbe), ...await page.evaluate(uiProbe2), ...await page.evaluate(uiProbe3), stuckGap: gap }; // 둘째 묶음(ui_probe2 — 총괄 12-19 H1~P6)
      // 안내류 단추(안내·도움·사용법)가 여는 것: 눌러서 열린 창의 제목(또는 바뀐 주소)을 적고 닫는다 — 글자만 다른 같은 기능을 찾음(B)
      const helps: { zone: string; text: string; opens: string }[] = [];
      // 주소가 창을 여는 화면(생기부 보기 ?v=… 등): 창이 열린 채면 창 밖은 눌리지 않아(모달) 누르는 점검(안내 · 지우기 · 더 보기 · 접기)을 건너뜀 — 창 안은 probe 가 잰다
      const modal = await page.locator("dialog[open]").count() > 0;
      const hs = page.locator("header.top :is(a,button), aside.side :is(a,button), main .head :is(a,button)").filter({ hasText: /안내|도움|사용법/ });
      for (let i = 0; !modal && i < await hs.count(); i++) {
        const b = hs.nth(i);
        if (!(await b.isVisible())) continue;
        const text = (await b.innerText()).trim(), zone = await b.evaluate((e) => e.closest("header.top") ? "top" : e.closest("aside.side") ? "side" : "head");
        const before = page.url();
        await b.click();
        await page.waitForTimeout(400);
        const dlg = page.locator("dialog[open]").last();
        const opens = await dlg.count() ? (await dlg.locator("h1,h2,h3,.dh,.dt").first().innerText().catch(() => "창")).trim() : page.url() !== before ? page.url() : "";
        helps.push({ zone, text, opens });
        await page.keyboard.press("Escape");
        await page.waitForTimeout(200);
        if (page.url() !== before) { await page.goto(before); await page.waitForTimeout(700); }
      }
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); // 다음 화면 사진에 초점 테두리가 남지 않게
      await page.mouse.move(-10, -10); // 마우스 올림 모양도 남지 않게
      // 점검 그림 재료: 화면마다 같은 종류 요소 하나씩 잘라 둔다(주된 단추 · 보통 단추 · 글 링크 · 고르기 · 알약 · 거름 알약 · 센터 표시 · 표 머리 · 표 줄 · 왼쪽 묶음)
      mkdirSync(`${OUT}/parts`, { recursive: true });
      for (const [k, css] of PARTS) {
        const el = page.locator(css).first();
        if (await el.count() && await el.isVisible()) await el.screenshot({ path: `${OUT}/parts/${w}-${k}-${name}.png` }).catch(() => {});
      }
      // 없애라고 하신 이름(G): 위 띠·왼쪽·본문에 보이는 글자 그대로 찾음
      const seen = { all: await page.locator("body").innerText(), top: await page.locator("header.top").innerText().catch(() => "") };
      const forbidden = GONE.filter((g) => (g.re ? new RegExp(g.re, "u").test(seen[g.where]) : seen[g.where].includes(g.name))).map((g) => g.name);
      // 지우는 동작을 누르면 묻는가(C): 처음 보이는 지우는 단추를 눌러 확인 창(dialog) 또는 브라우저 확인이 뜨는지 보고 취소
      let delAsk: { sel: string; asked: boolean; how: string } | null = null;
      const del = page.locator("main :is(button, a[href]):not([disabled])").filter({ hasText: /(삭제|지우기|없애기)\s*$/ }).first();
      if (!modal && await del.count() && await del.isVisible()) {
        let how = "";
        const onDlg = (d: { dismiss: () => Promise<void> }) => { how = "브라우저 확인"; void d.dismiss(); };
        page.once("dialog", onDlg);
        const label = (await del.innerText()).trim();
        await del.click();
        // 서버에 먼저 물은 뒤 확인 창을 띄우는 화면(모의고사 설정의 문항 삭제)은 창이 늦게 뜬다: 0.4초만 보고 지나가면 '안 물음'으로 적히고 늦게 뜬 창이 뒤의 누르기를 모두 막는다
        for (let i = 0; i < 50 && !how && !(await page.locator("dialog[open]").count()); i++) await page.waitForTimeout(200);
        await page.waitForTimeout(400);
        if (await page.locator("dialog[open]").count()) { how = "확인 창"; await page.keyboard.press("Escape"); await expect(page.locator("dialog[open]")).toHaveCount(0); }
        page.off("dialog", onDlg);
        delAsk = { sel: label, asked: !!how, how };
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.mouse.move(-10, -10); // 누른 지우는 단추 위에 마우스가 남아 다음 사진(표 민 사진)에 그 줄만 올림 꼴이 찍히던 것(총괄 061139)
      }
      // 사진으로 못 보던 것(총괄 051252): 390 메뉴 줄을 끝까지 민 것 · 옆으로 밀리는 표를 끝까지 민 것 · 이어서 하기 [더 보기]를 펼친 것. 점수에는 안 씀
      const side = async (css: string, tag: string) => {
        const moved = await page.evaluate((c) => { const e = document.querySelector<HTMLElement>(c); if (!e || e.scrollWidth <= e.clientWidth + 1) return false; e.scrollLeft = e.scrollWidth; return true; }, css);
        if (!moved) return;
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/shots/${name}-${w}-${tag}.png` });
        await page.evaluate((c) => { document.querySelector<HTMLElement>(c)?.scrollTo({ left: 0 }); }, css);
      };
      await side("header.top nav.menu", "menu");
      await side("main .gridwrap", "side");
      const more = page.locator("main button.hr-more[aria-expanded=false]").first();
      if (!modal && await more.count() && await more.isVisible()) {
        await more.click();
        await page.waitForTimeout(400);
        await page.mouse.move(-10, -10); // 펼친 사진에 마우스 올림 꼴이 남지 않게
        await page.screenshot({ path: `${OUT}/shots/${name}-${w}-more.png`, fullPage: true });
        // 펼친 뒤 끝(접기가 보이게 — 총괄 061139): 본문이 굴러가는 곳을 [접기]까지 내림
        await page.locator("main button.hr-more[aria-expanded=true]").first().evaluate((e) => e.scrollIntoView({ block: "end" })).catch(() => {});
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/shots/${name}-${w}-more-end.png` });
        await page.locator("main button.hr-more[aria-expanded=true]").first().click().catch(() => {});
        await page.evaluate(`(${roll})()?.scrollTo(0, 0)`);
        await page.mouse.move(-10, -10);
      }
      // 왼쪽 목록을 접은 화면(총괄 061139 — 요구 19 · 20): 넓은 폭에서 접기 단추가 있으면 접고 찍은 뒤 다시 펼침
      const tog = page.locator("aside.side button.tog").first();
      if (!modal && w > 767 && await tog.count() && await tog.isVisible()) {
        await tog.click();
        await page.waitForTimeout(400);
        await page.mouse.move(-10, -10);
        await page.screenshot({ path: `${OUT}/shots/${name}-${w}-fold.png` });
        const miniNamed = await miniNames(page, `${OUT}/shots/${name}-${w}-fold-hover.png`);
        // 접은 모습도 잰다(총괄 판정 msg_2925fc00eb13 1 — 접은 생기부 표 오른쪽 빈 폭을 점수가 못 봄): 같은 화면의 다른 한 판 "이름~접음"
        raw[`${name}~접음@${w}`] = { ...await page.evaluate(uiProbe), ...await page.evaluate(uiProbe2), ...await page.evaluate(uiProbe3), stuckGap: [], helps, shot: `${OUT}/shots/${name}-${w}-fold.png`, route: rest.join("/"), forbidden, delAsk, miniNamed, centerCol: process.env.UI_SCORE_ONE ? await page.evaluate(CENTER_COL) : [] };
        await page.evaluate(() => { for (const e of document.querySelectorAll("[data-uiscore-mini]")) e.removeAttribute("data-uiscore-mini"); });
        await page.locator("aside.side button.tog").first().click();
        await page.waitForTimeout(400);
        await page.mouse.move(-10, -10);
      }
      raw[`${name}@${w}`] = { ...probe, helps, shot, route: rest.join("/"), forbidden, delAsk, headSig: await page.evaluate(HEAD_SIG), centerCol: process.env.UI_SCORE_ONE ? await page.evaluate(CENTER_COL) : [] };
    }
  }
  writeFileSync(`${OUT}/raw.json`, JSON.stringify(raw, null, 1));
  // 점검 그림: 폭마다 한 장 — 줄 = 요소 종류, 칸 = 화면. 같은 종류가 화면끼리 같은 꼴인지 눈으로 견줌
  const names = SCREENS.map(([n]) => n);
  for (const w of WIDTHS) {
    const cell = (k: string, n: string) => existsSync(`${OUT}/parts/${w}-${k}-${n}.png`)
      ? `<td><div class=c><img src="data:image/png;base64,${readFileSync(`${OUT}/parts/${w}-${k}-${n}.png`).toString("base64")}"></div></td>` : "<td class=x>없음</td>";
    const doc = `<meta charset=utf-8><style>body{font:14px sans-serif;margin:16px;background:#fff}td,th{border:1px solid #ccc;padding:8px;vertical-align:top}.c{max-width:560px;overflow:hidden}img{display:block}.x{color:#999}</style>
      <h3>점검 그림 ${w}px — 같은 종류 요소를 화면끼리</h3><table><tr><th></th>${names.map((n) => `<th>${n}</th>`).join("")}</tr>
      ${PARTS.map(([k]) => `<tr><th>${k}</th>${names.map((n) => cell(k, n)).join("")}</tr>`).join("")}</table>`;
    await page.setViewportSize({ width: 1800, height: 900 });
    await page.setContent(doc);
    await page.screenshot({ path: `${OUT}/compare-${w}.png`, fullPage: true });
  }
});

// 계정 종류별 홈(총괄 결정 msg_be2c5afd2fa6 6 — 진행 줄 칸 수 6~1): UI_SCORE_KINDS=1 일 때만. 그 권한의 가상 계정(frame_seed homeKinds)으로 들어가 홈 1707 을 재고 찍어
//   같은 판(raw.json)에 "home~종류@1707" 로 더한다. 앞 시험이 raw.json 을 쓴 뒤에 돈다
test("계정 종류별 홈", async ({ browser, request }) => {
  test.setTimeout(10 * 60_000);
  test.skip(!process.env.UI_SCORE_KINDS, "UI_SCORE_KINDS 가 있을 때만");
  const ws = JSON.parse(readFileSync(`${process.env.UI_SCORE_BASE ?? OUT}/ws.json`, "utf8")); // 앞 시험이 넣은 자료 그대로(다시 넣지 않음)
  const raw = JSON.parse(readFileSync(`${OUT}/raw.json`, "utf8"));
  for (const k of await homeKinds(request, ws)) {
    const ctx = await browser.newContext({ viewport: { width: 1707, height: 960 } }), page = await ctx.newPage();
    await prepare(page);
    await page.goto("/");
    await loginAs(page, k.email, k.name);
    await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
    await page.goto(`/#/${ws[k.ws]}/home`);
    await expect(page.locator("main.main .loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(1500);
    await page.mouse.move(-10, -10);
    const shot = `${OUT}/shots/home~${k.tag}-1707.png`;
    await page.screenshot({ path: shot });
    const seen = { all: await page.locator("body").innerText(), top: await page.locator("header.top").innerText().catch(() => "") };
    const forbidden = GONE.filter((g) => (g.re ? new RegExp(g.re, "u").test(seen[g.where]) : seen[g.where].includes(g.name))).map((g) => g.name);
    raw[`home~${k.tag}@1707`] = { ...await page.evaluate(uiProbe), ...await page.evaluate(uiProbe2), ...await page.evaluate(uiProbe3), stuckGap: [], helps: [], shot, route: "home", forbidden, delAsk: null };
    await ctx.close();
  }
  // 한 센터 계정의 머리 줄 차례(총괄 판정 102516 2): 같은 화면 · 같은 폭을 그 계정으로 열어 headSig 만 적는다(원장 판 줄의 headSigOne)
  const one = await oneCenter(request, ws.A as string), ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }), page = await ctx.newPage();
  await prepare(page);
  await page.goto("/");
  await loginAs(page, one.email, one.name);
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeVisible();
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: H[w] ?? 900 });
    for (const [name, tail] of SCREENS) {
      const [k, ...rest] = tail.split("!")[0].split("/");
      if (!raw[`${name}@${w}`]) continue;
      await page.goto(`/#/${ws[k]}/${rest.join("/")}`);
      await page.waitForFunction(() => !document.querySelector("main.main[data-net], main.main[aria-busy=true], .net-bar, main.main .loading"), null, { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(700);
      raw[`${name}@${w}`].headSigOne = await page.evaluate(HEAD_SIG);
    }
  }
  await ctx.close();
  writeFileSync(`${OUT}/raw.json`, JSON.stringify(raw, null, 1));
});
