// 사이트 공통 왼쪽 목록 틀(docs/화면_기준.md 3장 2번, 항목 117): 위 칸(.s1) · 가운데(일하는 줄, 묶음 제목) · 바닥에 붙은 아래 칸(.s3, 'OO 설정').
//   ① 묶음이 둘 이상이면 줄 수와 상관없이 묶음 제목이 늘 보이고, 항목과 모양이 다르다(작은 글자·아이콘 없음·누를 수 없음·둘째부터 위에 가는 선)
//   ② 'OO 설정'은 아래 칸에 있고 왼쪽 바닥에 붙는다 — 왼쪽을 접어도(아이콘만) 설정으로 가는 길이 남는다
//   ③ 머리 경로 = '위 메뉴 › 묶음', 아래 칸 화면은 '위 메뉴'만 ④ 휴대폰(390px) 서랍에서도 묶음 제목·아래 칸이 그대로
//   메뉴: 모의고사 · 내신 · 실전특강(입시는 다른 일꾼 차례라 여기서 보지 않음). 사진: SHOTS_DIR/ln_*.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shots = process.env.SHOTS_DIR;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });

/** 메뉴마다 기대하는 왼쪽(원장 = 모든 권한): 묶음 제목 · 묶음별 줄 · 아래 칸 줄 */
const MENUS = [
  { key: "mock", nav: "모의고사 화면", menu: "모의고사", groups: [["입력", ["성적 입력", "시험 목록"]], ["성적 보기", ["종합성적", "순위별 정리", "성적표", "성적 추이"]]], bottom: ["모의고사 설정"] },
  { key: "naesin", nav: "내신 화면", menu: "내신", groups: [["내신 성적", ["성적 입력", "성적 통계", "학교별 추이", "학생별 추이", "우수자 명단"]], ["기출 분석", ["문항 입력", "문항 리포트", "출제 통계", "기출 시험 목록"]]], bottom: ["내신 설정"] },
  { key: "class", nav: "실전특강 화면", menu: "실전특강", groups: [["수업", ["수업 현황", "시간표", "진도", "학생·반편성"]], ["성적 입력", ["성적 입력", "입력 현황"]], ["성적 보기·보내기", ["평가 대시보드", "실전특강 성적표", "학생 리포트", "집중관리", "과목 경보"]]], bottom: ["실전특강 설정"] },
] as const;

/** 실전특강 설정에서 가상 과정·학기 하나(class.spec 과 같은 길) */
async function classTerm(page: Page) {
  const dlg = page.locator("dialog[open]");
  for (const [card, name] of [["과정", "2028 가상반"], ["학기", "[1차] 가상 학기"]]) {
    await page.locator(".card", { has: page.getByRole("heading", { name: card, exact: true }) }).getByRole("button", { name: "+ 추가" }).click();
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
    // ① 묶음 차례·줄(묶음 제목 바로 뒤에 그 묶음의 줄들)
    const order = await nav.locator(".s2 > *").evaluateAll((l) => l.map((e) => (e.classList.contains("grp") ? `#${e.textContent?.trim()}` : e.querySelector(".tx")?.textContent?.trim() ?? "")));
    expect(order).toEqual(M.groups.flatMap(([g, items]) => [`#${g}`, ...items]));
    // ① 모양: 항목보다 작은 글자 · 굵게 · 아이콘 없음 · 누를 수 없음(링크 아님) · 둘째 묶음부터 위에 가는 선과 16px 여백
    const look = await nav.locator(".grp").evaluateAll((l) => l.map((e) => {
      const cs = getComputedStyle(e);
      return { fs: parseFloat(cs.fontSize), fw: Number(cs.fontWeight), svg: e.querySelectorAll("svg").length, link: !!e.closest("a"), bt: parseFloat(cs.borderTopWidth), pt: parseFloat(cs.paddingTop) };
    }));
    const itemFs = await nav.locator(".s2 a.item .tx").first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
    for (const [i, g] of look.entries()) {
      expect(g.fs, `${M.menu} 묶음 ${i + 1} 글자`).toBeLessThan(itemFs);
      expect(g.fw).toBeGreaterThanOrEqual(700);
      expect([g.svg, g.link]).toEqual([0, false]);
      if (i > 0) expect([g.bt, g.pt], `${M.menu} 묶음 ${i + 1} 위 선·여백`).toEqual([1, 16]);
    }
    // ② 아래 칸: 설정 줄이 .s3 에 있고 가운데(.s2)에는 없다. 아래 칸 바닥 = 왼쪽 바닥
    const s3 = nav.locator(".s3");
    await expect(s3.locator("a.item .tx")).toHaveText([...M.bottom]);
    await expect(nav.locator(".s2 a.item", { hasText: M.bottom[0] })).toHaveCount(0);
    const [sb, ab] = await Promise.all([s3.boundingBox(), side.boundingBox()]);
    expect(Math.abs(sb!.y + sb!.height - (ab!.y + ab!.height)), "아래 칸이 바닥에 붙음").toBeLessThanOrEqual(1);
    await shot(page, `ln_${M.key}_왼쪽_1440`);
    // ③ 경로: 묶음 줄 = '위 메뉴 › 묶음', 아래 칸 = '위 메뉴'
    const [g2, items2] = M.groups[1];
    await nav.getByRole("link", { name: items2[0], exact: true }).last().click();
    await expect(page.locator(".head h1")).toHaveText(items2[0]);
    await expect(page.locator(".head .crumb")).toHaveText(g2 === items2[0] ? M.menu : `${M.menu} › ${g2}`); // 묶음 이름 = 화면 이름이면 위 메뉴만(되풀이 안 함)
    await s3.getByRole("link", { name: M.bottom[0], exact: true }).click();
    await expect(page.locator(".head h1")).toHaveText(M.bottom[0]);
    await expect(page.locator(".head .crumb")).toHaveText(M.menu);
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
