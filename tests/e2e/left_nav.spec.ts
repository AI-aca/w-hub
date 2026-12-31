// 사이트 공통 왼쪽 목록 틀(docs/화면_기준.md 3장 2번, 항목 117): 위 칸(.s1) · 가운데(일하는 줄, 묶음 제목) · 바닥에 붙은 아래 칸(.s3, 'OO 설정').
//   ① 묶음이 둘 이상이면 줄 수와 상관없이 묶음 제목이 늘 보이고, 항목과 모양이 다르다(작은 글자·아이콘 없음·누를 수 없음·둘째부터 위에 가는 선)
//   ② 'OO 설정'은 아래 칸에 있고 왼쪽 바닥에 붙는다 — 왼쪽을 접어도(아이콘만) 설정으로 가는 길이 남는다
//   ③ 머리 경로 = '위 메뉴 › 묶음', 아래 칸 화면은 '위 메뉴'만 ④ 휴대폰(390px) 서랍에서도 묶음 제목·아래 칸이 그대로
//   메뉴: 모의고사 · 내신 · 실전특강(입시는 다른 일꾼 차례라 여기서 보지 않음). 사진: SHOTS_DIR/ln_*.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });

/** 메뉴마다 기대하는 왼쪽(원장 = 모든 권한): 묶음 제목 · 묶음별 줄 · 아래 칸 줄 */
const MENUS = [
  { key: "mock", nav: "모의고사 화면", menu: "모의고사", groups: [["입력", ["성적 입력", "시험 목록"]], ["성적 보기", ["종합성적", "순위별 정리", "성적표", "성적 추이"]]], bottom: ["모의고사 설정"] },
  { key: "naesin", nav: "내신 화면", menu: "내신", groups: [["내신 성적", ["성적 입력", "성적 통계", "학교별 점수 변화", "학생별 점수 변화", "우수자 명단"]], ["기출 분석", ["문항 입력", "문항 리포트", "출제 통계", "기출 시험 목록"]]], bottom: ["내신 설정"] },
  { key: "class", nav: "실전특강 화면", menu: "실전특강", groups: [["수업", ["수업 현황", "시간표", "진도·계획"]], ["성적", ["주간 기록", "평가 기록 대시보드", "학생 리포트"]], ["운영", ["학생·반편성", "특이사항·요청"]]], bottom: ["실전특강 설정"] },
] as const;

/** 실전특강 설정에서 가상 과정·학기 하나(class.spec 과 같은 길) */
async function classTerm(page: Page) {
  const dlg = page.locator("dialog[open]");
  for (const [card, name] of [["과정", "2028 가상반"], ["학기", "[1차] 가상 학기"]]) {
    await page.locator(".card", { has: page.getByRole("heading", { name: card, exact: true }) }).getByRole("button", { name: `+ ${card} 추가` }).click();
    await dlg.getByLabel("이름").fill(name);
    await dlg.getByRole("button", { name: "저장" }).click();
    await expect(dlg).toHaveCount(0, { timeout: 10_000 });
  }
  await expect(page.locator(".head h1")).toHaveText("수업 현황");
}

test("준비: 영역 켜기", () => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_mock', 'scores_naesin', 'analysis', 'class', 'scores_weekly')`);
});

for (const M of MENUS) {
  test(`${M.menu}: 묶음 제목이 늘 보이고 항목과 모양이 다름 · '${M.bottom[0]}'은 바닥에 붙은 아래 칸 · 경로 · 접어도 설정 아이콘 · 390 서랍`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepare(page);
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await page.goto(`/#/weiz/${M.key}`);
    if (M.key === "class") await classTerm(page); // 줄 주소에 학기가 들어가므로 가상 과정·학기를 먼저 만든다
    const side = page.locator("aside.side"), nav = page.getByRole("navigation", { name: M.nav });
    await expect(nav.locator(".grp")).toHaveText(M.groups.map(([g]) => g));
    // 묶음마다 role=group + 제목으로 이름(화면 읽기 프로그램이 묶음 경계를 읽음, 검수 L-4): 그 묶음의 줄 수가 같다
    for (const [g, items] of M.groups) await expect(nav.getByRole("group", { name: g, exact: true }).locator("a.item")).toHaveCount(items.length);
    // ① 묶음 차례·줄(묶음 제목 바로 뒤에 그 묶음의 줄들)
    const order = await nav.locator(".s2 :is(.grp, a.item)").evaluateAll((l) => l.map((e) => (e.classList.contains("grp") ? `#${e.textContent?.trim()}` : e.querySelector(".tx")?.textContent?.trim() ?? "")));
    expect(order).toEqual(M.groups.flatMap(([g, items]) => [`#${g}`, ...items]));
    // ① 모양(항목 117 공용 틀 frame.css — 묶음마다 상자, 상자 안 위에 제목): 항목보다 크지 않은 글자 · 굵게(항목보다 굵음) · 아이콘 없음 · 누를 수 없음(링크 아님).
    //    옛 '둘째 묶음부터 위 가는 선 · 16px 여백'은 묶음 상자로 바뀌어 보지 않음
    const look = await nav.locator(".grp").evaluateAll((l) => l.map((e) => {
      const cs = getComputedStyle(e);
      return { fs: parseFloat(cs.fontSize), fw: Number(cs.fontWeight), svg: e.querySelectorAll("svg").length, link: !!e.closest("a"), bt: parseFloat(cs.borderTopWidth), pt: parseFloat(cs.paddingTop) };
    }));
    const itemFs = await nav.locator(".s2 a.item .tx").first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    for (const [i, g] of look.entries()) {
      expect(g.fs, `${M.menu} 묶음 ${i + 1} 글자`).toBeLessThanOrEqual(itemFs);
      expect(g.fw).toBeGreaterThanOrEqual(700);
      expect([g.svg, g.link]).toEqual([0, false]);
    }
    // ① 어느 줄도 두 줄로 꺾이지 않고 이름이 줄 안에 들어간다(이름은 줄이지도 꺾지도 않으므로 긴 이름은 여기서 걸림)
    expect(await nav.locator("a.item").evaluateAll((l) => l.filter((e) => { const t = e.querySelector(".tx")!, r = t.getBoundingClientRect(); return r.height > 26 || r.right > e.getBoundingClientRect().right - 4; }).map((e) => e.textContent?.trim())), `${M.menu}: 꺾이거나 줄 밖으로 나간 이름`).toEqual([]);
    // ② 아래 칸: 설정 줄이 .s3 에 있고 가운데(.s2)에는 없다. 아래 칸 바닥 = 왼쪽 바닥
    const s3 = nav.locator(".s3");
    await expect(s3.locator("a.item .tx")).toHaveText([...M.bottom]);
    await expect(nav.locator(".s2 a.item", { hasText: M.bottom[0] })).toHaveCount(0);
    const [sb, ab] = await Promise.all([s3.boundingBox(), side.boundingBox()]);
    expect(Math.abs(sb!.y + sb!.height - (ab!.y + ab!.height)), "아래 칸이 바닥에 붙음").toBeLessThanOrEqual(1);
    // ⑤ 묶음이 한눈에 나뉨(항목 117 공용 틀 frame.css — 묶음마다 옅은 바탕 상자, 상자 사이 여백 > 상자 안 줄 사이, 제목은 상자 안 위 · 줄 아이콘보다 왼쪽).
    //    옛 '묶음 사이 센 선 · 흐린 남색 제목'은 상자로 바뀌어 보지 않음. 아래 칸은 위 선으로 가운데와 나뉨
    const sep = await nav.evaluate((n) => {
      const it0 = n.querySelector<HTMLElement>(".s2 a.item")!, icon = it0.getBoundingClientRect().left + parseFloat(getComputedStyle(it0).paddingLeft);
      const items = [...n.querySelectorAll(".s2 a.item")].map((e) => e.getBoundingClientRect());
      const gaps = items.slice(1).map((r, i) => r.top - items[i].bottom).filter((g) => g < 8);
      const boxes = [...n.querySelectorAll<HTMLElement>(".sgrp")].map((b, i, all) => {
        const g = b.querySelector<HTMLElement>(".grp"), r = g?.getBoundingClientRect();
        return { i, bg: getComputedStyle(b).backgroundColor !== "rgba(0, 0, 0, 0)", gap: i > 0 ? b.getBoundingClientRect().top - all[i - 1].getBoundingClientRect().bottom : 99,
          inTop: !!g && !!r && r.top - b.getBoundingClientRect().top < 8, left: !!g && !!r && r.left + parseFloat(getComputedStyle(g).paddingLeft) <= icon + 1 };
      });
      return { boxes, maxGap: Math.max(0, ...gaps), s3: parseFloat(getComputedStyle(n.querySelector(".s3")!).borderTopWidth) > 0 };
    });
    expect(sep.boxes.length, `${M.menu} 묶음 상자 수`).toBe(M.groups.length);
    for (const b of sep.boxes) {
      expect([b.bg, b.inTop, b.left], `${M.menu} 묶음 ${b.i + 1}: 옅은 바탕 상자 · 제목이 상자 안 위 · 줄 아이콘보다 왼쪽`).toEqual([true, true, true]);
      if (b.i > 0) expect(b.gap, `${M.menu} 묶음 ${b.i + 1} 상자 사이 > 묶음 안 줄 사이(${sep.maxGap})`).toBeGreaterThan(sep.maxGap + 8);
    }
    expect(sep.s3, `${M.menu} 아래 칸: 위 선으로 나뉨`).toBe(true);
    await shot(page, `ln_${M.key}_왼쪽_1440`);
    // ③ 경로: 묶음 줄 = '위 메뉴 › 묶음', 아래 칸 = '위 메뉴'
    const [g2, items2] = M.groups[1];
    await nav.getByRole("link", { name: items2[0], exact: true }).last().click();
    await expect(page.locator(".head h1")).toHaveText(items2[0]);
    await expect(page.locator(".head .crumb"), `${g2}: 왼쪽 목록이 있는 화면은 경로 줄 없음(항목 117 공용 틀 — 켜진 줄이 곧 자리)`).toHaveCount(0);
    await s3.getByRole("link", { name: M.bottom[0], exact: true }).click();
    await expect(page.locator(".head h1")).toHaveText(M.bottom[0]);
    await expect(page.locator(".head .crumb")).toHaveCount(0);
    // ② 접어도(아이콘만) 설정 아이콘은 남는다
    await side.getByRole("button", { name: "화면 목록 접기" }).click();
    await expect(side).toHaveClass(/mini/);
    await expect(nav.locator(".grp").first()).toBeHidden();
    await expect(s3.getByRole("link", { name: M.bottom[0] })).toBeVisible();
    await shot(page, `ln_${M.key}_왼쪽접힘_1440`);
    await side.getByRole("button", { name: "화면 목록 펼치기" }).click();
    await expect(side).not.toHaveClass(/mini/);
    // ④ 휴대폰 서랍: 묶음 제목·아래 칸이 그대로, 화면 안에
    await page.setViewportSize({ width: 390, height: 844 });
    // 좁은 화면으로 바꾸면 왼쪽이 저절로 접히고 [화면 목록] 단추가 생긴다. 바로 앞에서 펼친 채로 남으면(왼쪽이 본문 위에 겹쳐 열린 상태) 이미 서랍이 열린 것
    const open = page.locator("main button.sidebtn");
    await expect(open.or(page.locator("aside.side.over"))).toBeVisible();
    if (await open.isVisible()) await open.click();
    await expect(nav.locator(".grp")).toHaveText(M.groups.map(([g]) => g));
    await expect(s3.getByRole("link", { name: M.bottom[0] })).toBeInViewport();
    await shot(page, `ln_${M.key}_왼쪽_390`);
  });
}

/** 원장 밖의 계정(검수 L-5): 묶음 제목은 그대로, 아래 칸('모의고사 설정')은 입력부터(12-28) · 열람은 없음 / 묶음 하나뿐 = 제목 없이 상자 하나(항목 117 점검 21) */
async function account(rq: APIRequestContext, email: string, memberships: Record<string, unknown>[]) {
  const tk = async (e: string) => {
    const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(e)}&name=${encodeURIComponent(e)}`)).text();
    return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token as string;
  };
  await tk(email);
  const r = await (await rq.post(API, { headers: { origin: WEB }, data: { action: "userSave", token: await tk("owner@test.kr"), ws: "weiz", email, name: email, status: "approved", memberships } })).json();
  expect(r.ok, `${email} 계정`).not.toBe(false);
}
for (const [who, role] of [["입력", "editor"], ["열람", "viewer"]] as const) {
  test(`모의고사 ${who} 계정: 묶음 제목은 그대로 · 아래 칸(설정) ${role === "editor" ? "있음" : "없음"}`, async ({ page, request }) => {
    const email = `ln-${role}@test.kr`;
    await account(request, email, [{ workspace_id: "weiz", area: "scores_mock", role, center_ids: null }]);
    await prepare(page);
    await page.goto("/");
    await loginAs(page, email, email);
    await page.goto("/#/weiz/mock");
    const nav = page.getByRole("navigation", { name: "모의고사 화면" }), M = MENUS[0];
    await expect(nav.locator(".grp")).toHaveText(M.groups.map(([g]) => g));
    for (const [g, items] of M.groups) await expect(nav.getByRole("group", { name: g, exact: true }).locator("a.item")).toHaveCount(items.length);
    const set = role === "editor" ? 1 : 0; // 모의고사 설정은 입력 권한부터
    await expect(nav.locator(".s3 a")).toHaveCount(set);
    await expect(nav.getByRole("button", { name: "사용 안내" })).toHaveCount(0); // [사용 안내]는 위 띠 단추 하나(항목 117 — 같은 곳으로 가는 두 번째 길 없음)
    await expect(nav.getByRole("link", { name: M.bottom[0] })).toHaveCount(set);
  });
}
test("묶음 하나뿐인 계정(내신 성적만): 묶음 제목 없이 상자 하나에 줄 5개(항목 117 점검 21)", async ({ page, request }) => {
  await account(request, "ln-one@test.kr", [{ workspace_id: "weiz", area: "scores_naesin", role: "admin", center_ids: null }]);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "ln-one@test.kr", "ln-one@test.kr");
  await page.goto("/#/weiz/naesin");
  const nav = page.getByRole("navigation", { name: "내신 화면" });
  await expect(nav.locator(".s2 a.item .tx")).toHaveText([...MENUS[1].groups[0][1]]);
  await expect(nav.locator(".grp")).toHaveCount(0);
  await expect(nav.locator(".s2 .sgrp")).toHaveCount(1);
  await expect(nav.locator(".s2 .sgrp a.item")).toHaveCount(5);
});
test("왼쪽 목록이 없는 홈 · 학생 목록의 본문 폭 = 왼쪽 목록이 있는 화면의 본문 폭(1707, 펼침 · 접음) · 양옆 여백이 같음(요구 1)", async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  /** 머리와 본문 안쪽(여백 뺀) 왼쪽 끝 · 폭, 화면 오른쪽 끝까지 남는 폭 */
  const body = async (path: string) => {
    await page.goto(`/#/weiz/${path}`);
    await expect(page.locator("main.main > .content")).toBeVisible();
    await expect(page.locator("main.main > .content > .loading")).toHaveCount(0);
    return page.evaluate(() => [".head", ".content"].map((s) => {
      const e = document.querySelector<HTMLElement>(`main.main > ${s}`)!, cs = getComputedStyle(e), r = e.getBoundingClientRect();
      const l = r.left + parseFloat(cs.paddingLeft), right = r.right - parseFloat(cs.paddingRight);
      return { l: Math.round(l), w: Math.round(right - l), rest: Math.round(document.documentElement.clientWidth - right) };
    }));
  };
  await page.setViewportSize({ width: 1707, height: 897 });
  for (const fold of ["펼침", "접음"]) {
    await body("naesin/input");
    if (fold === "접음") await page.locator(".side .tog[aria-expanded=true]").click();
    const want = (await body("naesin/input"))[1].w;
    for (const path of ["home", "students"]) for (const b of await body(path)) {
      expect(b.w, `${fold} ${path}: 본문 폭`).toBe(want);
      expect(b.l, `${fold} ${path}: 양옆 여백 같음`).toBe(b.rest);
    }
  }
  // 1599 아래는 폭을 다 쓴다(홈 할 일 글이 잘림)
  await page.setViewportSize({ width: 1440, height: 900 });
  expect((await body("students"))[1].l).toBe(32);
});
test("1366×768: 실전특강 왼쪽 목록이 굴리지 않고 다 들어감(아래 칸까지)", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/class");
  const nav = page.getByRole("navigation", { name: "실전특강 화면" });
  await expect(nav.locator(".s3 a.item")).toBeVisible();
  const fit = await nav.locator(".s2").evaluate((e) => ({ sh: e.scrollHeight, ch: e.clientHeight }));
  expect(fit.sh, `가운데 내용 ${fit.sh} ≤ 보이는 높이 ${fit.ch}`).toBeLessThanOrEqual(fit.ch);
  await expect(nav.locator(".s2 a.item").last()).toBeInViewport({ ratio: 1 });
});
