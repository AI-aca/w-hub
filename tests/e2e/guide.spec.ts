// 사용 안내 창(web/src/shell/guide) 시험 + 그림 만들기.
//   늘(CI): ① 글의 단계 · 누르는 동작(guide_steps.ts) · 그림 파일 · 화면 지문(prints.json · looks.json, guide_look.ts)이 하나씩 맞고 그림은 700KB 이하
//   ② 단계를 실제 화면에서 끝까지 눌러 봄(단추가 없어지면 실패, 글의 [ ] 이름을 동작이 안 쓰면 실패, 단계 끝 화면의 뼈대 · 글이 찍을 때와 다르면 '다시 찍어야 함'과 돌릴 명령 한 줄.
//      자리 · 바탕색이 다르면 실패 대신 '다시 찍을 걸음' 목록만 — 기록과 CI 작업 요약에)
//   ③ 창: 위 띠 단추(어느 폭이든 내 계정 단추 바로 앞)·왼쪽 맨 아래 줄에서 열림, 두 갈래(따라 하기 · 규칙 · 셈 설명), 지금 메뉴가 먼저, 권한으로 거른 일, 메뉴에 맞춘 전체 사용법 예시,
//      입시 메뉴의 규칙 글, [그 화면으로 가기], 1440·390 폭, 움직임 줄이기(저절로 재생 안 함·첫 장면은 그려짐), 그림을 못 불러오면 알림.
//   GUIDE_CLIPS=1(npm run guide:clips): ②를 사람 빠르기로 돌리며 단계마다 영상(WebM)과 화면 뼈대 지문을 clips 폴더에 새로 찍는다(보이는 마우스 포함).
import { appendFileSync, copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { whubTmp } from "../../tools/tmp.mjs";
import { Film, SCREEN } from "./guide_film";
import { prShot } from "./pr_shot";
import { atDiff, look, pack, type Saved, settled, textDiff } from "./guide_look";
import { CURSOR, DATA, DAY0, NS, OWNER, S, TASKS, USERS, WS, WSB, seed, setPace, unusedUi } from "./guide_steps";
import { pnMask } from "../../tools/arch-check.mjs";
import { allClips, BY_MENU, clipTasks, GENERAL_BASE, GENERAL_BY_MENU, uiNames } from "../../web/src/shell/guide/content";
import { prPhoto } from "./pr_photo";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
// 시험 DB 되돌리기는 afterAll(검수 Cf164 지적 10): 앞 시험이 실패해 serial 이 뒤 시험을 건너뛰어도 늘 돈다(뒤에 도는 다른 시험 파일이 가명·켠 영역을 물려받지 않게)
test.afterAll(resetDb);
const CLIPS = `${import.meta.dirname}/../../web/src/shell/guide/clips`;
const PRINTS = `${CLIPS}/prints.json`;
const LOOKS = `${CLIPS}/looks.json`;
const REC = process.env.GUIDE_CLIPS === "1";
// GUIDE_ONLY=c-dash,c-focus : 그 일(하려는 일 id)의 그림만 새로 찍는다. 앞 일이 넣은 자료를 뒤 일이 쓰므로 나머지도 눌러는 보되 찍지 않고, 그림 · 지문은 있던 것을 둔다
const ids = (v?: string): string[] => (v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const ONLY = ids(process.env.GUIDE_ONLY);
// GUIDE_SKIP=c-pick,… : 누르지도 않고 건너뛴다(GUIDE_ONLY 와 함께, 고른 일이 그 일의 자료를 쓰지 않을 때만 — 짧게 끝내려고)
const SKIP = ONLY.length ? ids(process.env.GUIDE_SKIP) : [];
const MAX = 700 * 1024;
const json = <T>(path: string): Record<string, T> => JSON.parse(readFileSync(path, "utf8")) as Record<string, T>;
const OUT = process.env.SHOTS_DIR;
if (OUT) mkdirSync(OUT, { recursive: true });
const snap = async (page: Page, name: string) => { if (OUT) await page.screenshot({ path: `${OUT}/${name}.png` }); };
const guide = (page: Page) => page.locator("dialog[open][aria-label='사용 안내']");
const topBtn = (page: Page) => page.locator("header.top").getByRole("button", { name: "사용 안내" });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// 왼쪽 목록 하나에 묶음 둘(고칠 것 17번): '이 메뉴 · ○○' 과 '전체 사용법'
const tasksOf = (page: Page, group: string | RegExp) => guide(page).getByRole("navigation", { name: "하려는 일" }).getByRole("group", { name: group });
const titles = (page: Page) => tasksOf(page, /^이 메뉴/).getByRole("button"), general = (page: Page) => tasksOf(page, "전체 사용법").getByRole("button");
const tab = (page: Page, name: "따라 하기" | "규칙 · 셈 설명") => guide(page).getByRole("tab", { name, exact: true });

/** 기록과(CI 면) 작업 요약에 같이 적는다 */
function tell(lines: string[]): void {
  console.log(lines.join("\n  "));
  const sum = process.env.GITHUB_STEP_SUMMARY;
  if (sum) appendFileSync(sum, `### ${lines[0]}\n${lines.slice(1).map((x) => `- \`${x}\``).join("\n")}\n`);
}

test("준비: 가상 자료(작업공간·센터 가명, 학생 6명, 모의고사 2개, 열람·입력 계정)", async ({ request }) => {
  test.setTimeout(120_000);
  await seed(request);
});

test("단계 = 글 한 줄 + 누르는 동작 하나 + 그림 하나(700KB 이하) + 화면 뼈대 지문, 남는 그림 없음", () => {
  const clips = allClips();
  expect(new Set(clips).size, "그림 이름이 겹침").toBe(clips.length);
  const tasks = clipTasks();
  expect(TASKS.map((t) => t.id), "하려는 일 차례").toEqual(tasks.map((t) => t.id));
  for (const t of tasks) expect(Object.keys(TASKS.find((x) => x.id === t.id)!.steps), t.id).toEqual(t.steps.flatMap((s) => (s.clip ? [s.clip] : [])));
  for (const t of [...tasks, ...GENERAL_BASE]) { expect(t.steps.length, `${t.title}: 단계 3~5개`).toBeGreaterThanOrEqual(3); expect(t.steps.length, t.title).toBeLessThanOrEqual(5); }
  // 메뉴 예시·메뉴별 사용법은 그림이 있으면 단계마다. 공통 글(GENERAL_BASE)은 조건 줄 일만: 작업공간 A 의 b-cond 첫 단계 하나(총괄 결정 — 왼쪽 위 칸과 조건 줄의 자리) · 작업공간 B 의 b-cond-b 는 단계마다(총괄 01-01)
  for (const t of tasks.filter((x) => !GENERAL_BASE.includes(x))) expect(t.steps.every((s) => s.clip), `${t.id}: 그림이 있는 일은 단계마다 그림`).toBe(true);
  expect(GENERAL_BASE.flatMap((t) => t.steps.flatMap((s, i) => (s.clip ? [`${t.id}:${i + 1}:${s.clip}`] : []))), "공통 글의 그림 = 조건 줄 일만").toEqual(["b-cond-b:1:b-cond-b-1", "b-cond-b:2:b-cond-b-2", "b-cond-b:3:b-cond-b-3", "b-cond:1:b-cond-1"]);
  if (REC) return; // 찍는 중에는 파일을 새로 만든다(찍은 뒤 아래 시험에서 본다)
  const files = readdirSync(CLIPS).filter((f) => f.endsWith(".webm")).map((f) => f.replace(/\.webm$/, ""));
  expect(files.sort(), "그림 파일 = 단계 그림").toEqual([...clips].sort());
  for (const c of clips) expect(statSync(`${CLIPS}/${c}.webm`).size, `${c}.webm 크기`).toBeLessThanOrEqual(MAX);
  expect(Object.keys(json(PRINTS)).sort(), "화면 뼈대 지문 = 단계 그림").toEqual([...clips].sort());
  expect(Object.keys(json(LOOKS)).sort(), "글 · 자리 지문 = 단계 그림").toEqual([...clips].sort());
});

test.describe(() => {
  test.use({ viewport: SCREEN });
  test(`단계마다 실제 화면을 끝까지 눌러 봄(단추가 없어지면 실패, 화면 뼈대 · 글이 달라지면 다시 찍어야 함)${REC ? " + 영상 찍기" : ""}`, async ({ page }, info) => {
    test.setTimeout(REC ? 3_000_000 : 600_000);
    await prepare(page);
    if (REC) await page.addInitScript(CURSOR);
    // 찍을 때는 움직임 줄이기(app.css 한곳에서 시간으로 도는 움직임을 끔): 서버를 기다리는 동안 도는 저장 막대·창 열림 움직임이 그림 크기를 키워
    //   서버가 늦은 날 같은 단계가 250KB → 480KB 로 뛰었다(멈춘 화면은 1초에 약 15KB). 단계 글이 가르치는 것은 누르는 차례라 움직임이 없어도 같다
    if (REC) await page.emulateMedia({ reducedMotion: "reduce" });
    setPace(REC ? 1 : 0);
    // 찍는 동안은 임시 폴더에 쓰고 다 찍은 뒤 한꺼번에 옮긴다 — clips 폴더(web/src)에 쓰면 개발 서버가 바뀐 파일로 보고 화면을 새로 불러 단계가 끊긴다
    const tmp = REC ? whubTmp("guide-clips") : ""; // 임시 자리 공용 규칙(tools/tmp.mjs)
    const film = REC ? new Film(page, tmp) : null;
    const saved = json<string[]>(PRINTS), looks = json<Saved>(LOOKS);
    const now: Record<string, string[]> = {}, nowLooks: Record<string, Saved> = {};
    const stale = new Set<string>(), moved: { task: string; line: string }[] = []; // 다시 찍어야 할 일 · 자리만 달라진 걸음
    expect([...ONLY, ...SKIP].filter((x) => !TASKS.some((t) => t.id === x)), "GUIDE_ONLY · GUIDE_SKIP 에 없는 일 id").toEqual([]);
    const shot: string[] = []; // 이번에 찍은 그림
    const keepShots = async (): Promise<void> => {
      await page.close();
      const lost = await film!.done();
      for (const t of TASKS) if (Object.keys(t.steps).some((c) => lost.includes(c))) for (const c of Object.keys(t.steps)) if (shot.includes(c)) shot.splice(shot.indexOf(c), 1); // 줄이지 못한 그림이 있는 일은 통째로 다시(그림과 지문이 어긋나지 않게)
      for (const c of shot) copyFileSync(`${tmp}/${c}.webm`, `${CLIPS}/${c}.webm`);
      const pick = <T>(old: Record<string, T>, cur: Record<string, T>) => Object.fromEntries(allClips().flatMap((c) => { const x = shot.includes(c) ? cur[c] : old[c]; return x ? [[c, x]] : []; })); // 없어진 단계의 지문은 빠진다
      writeFileSync(PRINTS, `${JSON.stringify(pick(saved, now), null, 1)}\n`);
      writeFileSync(LOOKS, `{\n${Object.entries(pick(looks, nowLooks)).map(([c, x]) => `${JSON.stringify(c)}: ${JSON.stringify(x)}`).join(",\n")}\n}\n`); // 그림마다 한 줄
      rmSync(tmp, { recursive: true, force: true });
      const left = TASKS.filter((t) => (!ONLY.length || ONLY.includes(t.id)) && !Object.keys(t.steps).every((c) => shot.includes(c)));
      if (left.length) console.log(`아직 못 찍은 일: GUIDE_ONLY=${left.map((t) => t.id).join(",")}`);
    };
    try {
      await page.goto("/");
      await loginAs(page, OWNER.email, OWNER.name);
      if (REC) await page.waitForLoadState("networkidle"); // 홈이 다른 화면 코드를 미리 받을 때까지 — 시험 서버가 처음 만드는 동안의 '불러오는 중' 이 길게 찍히지 않게
      const last = ONLY.length ? Math.max(...ONLY.map((x) => TASKS.findIndex((t) => t.id === x))) : TASKS.length; // 고른 마지막 일 뒤는 누르지 않는다
      for (const [i, t] of TASKS.entries()) {
        if (i > last || (SKIP.includes(t.id) && !ONLY.includes(t.id))) continue;
        const part: string[] = [];
        const rec = REC && (!ONLY.length || ONLY.includes(t.id));
        if (REC) setPace(rec ? 1 : 0);
        await t.prep(page);
        for (const [clip, act] of Object.entries(t.steps)) {
          await t.pre?.[clip]?.(page);
          // 찍는 크기 = 원래 화면 그대로(guide_film.ts SCREEN). 창에서는 줄어 보이고, 누르면 화면 가득 원래 크기로 보인다
          // 자료가 다 뜬 뒤에 시작하고 끝낸다('계산 중…' · '불러오는 중…' 이 첫 장면이나 끝 장면에 남지 않게 — 창은 첫 장면을 멈춘 그림으로도 보인다). 0.4초는 표 너비 · 고른 줄 색이 자리를 잡는 시간
          if (rec) { await settled(page); await page.waitForTimeout(400); await film!.start(); await page.waitForTimeout(500); }
          // 실패하면 그때 화면을 붙인다(어느 단계의 무엇이 없어졌는지 보이게)
          try { await act(page); } catch (e) { const fail = info.outputPath(`실패_${clip}.png`); await page.screenshot({ path: fail }); await info.attach(`실패_${clip}`, { path: fail, contentType: "image/png" }); throw e; }
          if (rec) { await settled(page); await page.waitForTimeout(500); await film!.stop(clip); part.push(clip); }
          const l = await look(page, DATA);
          now[clip] = l.sk; nowLooks[clip] = pack(l);
          if (REC) continue;
          expect.soft(l.sk, `${clip}: 화면 뼈대(보이는 단추·칸 이름)가 그림을 찍을 때와 다름 — 다시 찍어야 함`).toEqual(saved[clip]);
          if (JSON.stringify(l.sk) !== JSON.stringify(saved[clip])) stale.add(t.id);
          const d = textDiff(l, looks[clip]);
          if (d.fresh.length || d.gone) stale.add(t.id);
          expect.soft({ 없던_글: d.fresh.map((x) => pnMask(x)), 없어진_줄: d.gone }, `${clip}: 화면의 글이 그림을 찍을 때와 다름 — 다시 찍어야 함`).toEqual({ 없던_글: [], 없어진_줄: 0 });
          for (const x of atDiff(l, looks[clip])) moved.push({ task: t.id, line: `${clip}: ${x}` });
        }
        await t.done?.(page);
        shot.push(...part); // 끝까지 찍은 일만
      }
    // 도중에 멈춰도 끝까지 찍은 일은 남긴다(20분 찍은 것을 버리지 않게) — 시험은 그대로 실패하고, 남은 일만 GUIDE_ONLY 로 이어 찍는다
    } finally { if (REC) await keepShots(); }
    if (!ONLY.length) expect(unusedUi(), "단계 글의 [ ] 이름 가운데 동작이 쓰지 않은 것").toEqual([]);
    if (!REC) {
      const cmd = (xs: Iterable<string>) => `GUIDE_ONLY=${[...new Set(xs)].join(",")} npm run guide:clips`;
      if (moved.length) tell(["사용 안내 그림: 자리 · 크기 · 바탕색이 찍을 때와 다른 걸음(실패는 아님 — 보고 다시 찍을지 정함)", ...moved.map((m) => m.line), cmd(moved.map((m) => m.task))]);
      if (stale.size) tell(["사용 안내 그림: 다시 찍어야 할 일", cmd(stale)]);
      return;
    }
    for (const c of shot) expect.soft(statSync(`${CLIPS}/${c}.webm`).size, `${c}.webm 크기(700KB 이하)`).toBeLessThanOrEqual(MAX);
    expect(shot.length, "찍은 그림 수(모자라면 위 '아직 못 찍은 일')").toBe(TASKS.filter((t) => !ONLY.length || ONLY.includes(t.id)).flatMap((t) => Object.keys(t.steps)).length);
  });
});

/** 이미 로그인한 쪽에서 다른 주소로(다시 로그인하지 않음 — 로그인 단추가 없어 기다리다 멈춤) */
async function goTo(page: Page, path: string, w = 1440, h = 900): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(path);
  await expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
}
async function open(page: Page, path: string, w = 1440, h = 900, who: { email: string; name: string } = OWNER): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await prepare(page);
  await page.goto("/");
  await loginAs(page, who.email, who.name);
  await page.goto(path);
  await expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
}

test("창(1440): 위 띠 [사용 안내] → 이 메뉴(모의고사)가 먼저, 하려는 일 바꾸기, 그림 재생, 왼쪽 목록에는 두 번째 단추 없음", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/${WS}/mock/${S.e2}/input`);
  await expect(page.locator(".head").getByRole("button", { name: "사용법 안내" }), "모의고사 옛 [사용법 안내]는 없앰").toHaveCount(0);
  await topBtn(page).click();
  const d = guide(page);
  await expect(d).toBeVisible();
  await expect(d.getByRole("tab")).toHaveText(["따라 하기", "규칙 · 셈 설명"]);
  await expect(tab(page, "따라 하기")).toHaveAttribute("aria-selected", "true");
  await expect(tasksOf(page, "이 메뉴 · 모의고사")).toBeVisible();
  await expect(titles(page)).toHaveText(BY_MENU.mock.tasks.map((t) => t.title));
  await expect(d.locator(".gd-topic"), "걸음 아래에 긴 글이 이어 붙지 않음").toHaveCount(0);
  await titles(page).nth(1).click();
  const steps = d.locator(".gd-step");
  await expect(steps).toHaveCount(BY_MENU.mock.tasks[1].steps.length);
  for (const [i, s] of BY_MENU.mock.tasks[1].steps.entries()) {
    await expect(steps.nth(i).locator(".gd-t")).toContainText(s.text);
    await expect(steps.nth(i).locator("video")).toHaveCount(1);
    await expect(steps.nth(i).locator("video"), "그림 이름은 단계 글을 되풀이하지 않음").toHaveAttribute("aria-label", `움직이는 그림 ${i + 1}`);
    await expect(steps.nth(i).getByRole("link", { name: "그 화면으로 가기" })).toHaveCount(1);
  }
  // 저절로 소리 없이 재생(움직임 줄이기가 아닐 때)
  const v = steps.first().locator("video");
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => !e.paused && e.muted && e.currentTime > 0), { timeout: 10_000 }).toBe(true);
  // 창이 화면 안(넘침 없음)
  const box = (await d.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(1440);
  await v.evaluate((e: HTMLVideoElement) => { e.pause(); e.currentTime = 2.2; });
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.readyState >= 2 && Math.abs(e.currentTime - 2.2) < 0.05)).toBe(true);
  await snap(page, "g01_사용안내_1440_이메뉴");
  if (OUT) await v.screenshot({ path: `${OUT}/g03_그림_한단계_${BY_MENU.mock.tasks[1].steps[0].clip}.png` });
  await expect(general(page), "모의고사가 보이는 계정 = 모의고사 예시 한 벌").toHaveText(GENERAL_BY_MENU.mock.map((t) => t.title));
  await general(page).first().click();
  await expect(d.locator(".gd-steps h3")).toHaveText(GENERAL_BY_MENU.mock[0].title);
  await expect(d.getByRole("button", { name: GENERAL_BY_MENU.mock[0].title })).toHaveAttribute("aria-current", "true");
  await snap(page, "g02_사용안내_1440_전체");
  await page.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
  // 왼쪽 맨 아래 줄의 두 번째 [사용 안내]는 없앰(항목 117 공용 틀 — 같은 곳으로 가는 길은 위 띠 단추 하나, 총괄 msg_29167e16f833)
  await expect(page.locator("aside.side").getByRole("button", { name: "사용 안내" })).toHaveCount(0);
});

// 검수 Cf164 H1(총괄 결정): 없앤 모의고사 옛 사용법 글 전체를 모의고사 '규칙 · 셈 설명'에(17번부터 주제 카드). 대조표 줄마다 글귀 하나 이상.
const MOCK_OLD: [string, string[]][] = [
  ["시험 고르기(조건 줄, 조건이 화면을 옮겨도 이어짐)", ["학년도·시험(차수)·학년을, 화면 제목 옆에서 센터를 고르고", "고른 조건은 화면을 옮겨도 그대로 이어집니다"]],
  ["새 시험 만들기 · 앞 차수 복사(입력)", ["[+ 새 시험 만들기]로 만들고", "앞 차수의 문항 구성·배점·환산 비율을 복사할 수 있습니다"]],
  ["모의고사 설정 전체", ["그 칸만 바로 저장됩니다(저장 단추 없음)", "[내 값으로 바꾸기]·[그대로 두기]를 묻습니다", "학년도·차수가 다른 시험과 겹치면 저장되지 않습니다", "점수가 있는 문항을 삭제하면 그 점수도 함께 삭제되므로"]],
  ["성적 입력: 학생 넣기·칸 저장·0점과 빈칸", ["[+ 학생 넣기]로 학생 명부의 학생을 응시자로 넣고", "0점은 0, 시험을 안 본 문항은 빈칸"]],
  ["성적 입력: 과목 고르기·여러 분 동시 입력·엑셀 붙여넣기", ["[수학만]·[과학만]·[전체]", "여러 분이 같이 넣어도 서로 덮어쓰지 않습니다", "만점을 넘거나 틀린 칸만 빼고 넣은 뒤"]],
  ["종합성적: 석차 전체 기준", ["석차 늘 전체 센터 기준"]],
  ["종합성적: 백분위·엑셀·이름 누르기", ["상위 %(백분위) 석차 ÷ 응시자 수", "[엑셀로 내보내기]", "학생 이름을 누르면 학생 요약이 옆에 열립니다"]], // 이 한 줄만 바뀐 동작에 맞춤(#204 검수 7 총괄 결정)
  ["성적표", ["기본값 = 자기 학년 평균 + 바로 윗학년 평균", "[모두 PDF로 받기]·[모두 이미지로 받기]"]],
  ["성적 추이", ["고른 학년도의 모든 시험을 함께 봅니다", "[다시 불러오기]"]],
  ["시험 목록 열기", ["시험을 열거나"]],
  ["입력 양식·가져오기", ["[점수 엑셀 받기]", "미리 보기(새로 추가/덮어쓰기, 넣을 칸 수, 오류 목록)", "전부 넣거나 전부 안 넣습니다", "파일의 빈칸은 이미 있는 점수를 삭제하지 않습니다", "칸 수와 관계없이 한 파일을 한 번에"]],
  ["바뀐 내역 보기·거르기·더 보기·되돌리기", ["머리의 [바뀐 내역]을 누르면", "[더 보기]로 이전 내역", "이전 값으로 되돌릴 수 있습니다"]],
  ["과거 자료용 센터·보존용 기록", ["성적 보존용 기록", "[과거 자료 보기]를 켤 때만 보입니다"]],
];
const MOCK_OLD_H = ["시험 고르기·만들기", "모의고사 설정(입력)", "성적 입력(입력)", "종합성적·순위별 정리", "성적표", "성적 추이", "시험 목록·가져오기", "바뀐 내역", "과거 자료용 센터·보존용 기록"];

test("규칙 · 셈 설명(모의고사): 옛 사용법 글 아홉 절이 주제 카드로 그대로(열람 계정도 전부) · 갈래는 ←→ 키로 · 주제를 누르면 그 카드로", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/${WS}/mock/${S.e2}/input`, 1280, 900, { email: USERS.viewer, name: USERS.viewer });
  await topBtn(page).click();
  const d = guide(page);
  await expect(tab(page, "따라 하기")).toHaveAttribute("aria-selected", "true");
  await tab(page, "따라 하기").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab(page, "규칙 · 셈 설명")).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, "규칙 · 셈 설명")).toBeFocused();
  const old = d.getByRole("region", { name: "모의고사 규칙 · 셈 설명" }), list = d.getByRole("navigation", { name: "주제" }).getByRole("button");
  await expect(old.locator(".gd-topic h3")).toHaveText(MOCK_OLD_H);
  await expect(list, "왼쪽 주제 목록 = 카드").toHaveText(MOCK_OLD_H);
  const text = (await old.innerText()).replace(/\s+/g, " ");
  for (const [row, ps] of MOCK_OLD) for (const p of ps) expect.soft(text, `대조표 '${row}': ${p}`).toContain(p);
  await list.filter({ hasText: "성적 추이" }).click();
  await expect(old.locator(".gd-topic").filter({ has: page.getByRole("heading", { name: "성적 추이" }) })).toBeInViewport();
  await snap(page, "g12_모의고사_규칙");
  await page.keyboard.press("Escape");
  await topBtn(page).click();
  await tab(page, "규칙 · 셈 설명").click();
  await tab(page, "규칙 · 셈 설명").press("ArrowLeft");
  await expect(tab(page, "따라 하기")).toBeFocused();
  await expect(titles(page).first()).toBeVisible();
});

test("창 모양(1707x897 · 1280x800): 창 크기가 갈래 · 일을 바꿔도 같음 · 왼쪽 목록은 제자리, 오른쪽만 굴러감 · 메뉴마다 규칙 글 · 표", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  test.setTimeout(240_000);
  sql("update core.workspace_areas set ready = true"); // 두 작업공간 모든 영역(시험 DB 만, 끝에 resetDb)
  await open(page, `/#/${WS}/home`, SCREEN.width, SCREEN.height);
  const d = guide(page), pane = d.locator(".gd-pane"), nav = d.locator(".gd-tasks");
  for (const [w, h] of [[SCREEN.width, SCREEN.height], [1280, 800]]) for (const [name, path, rules, table] of [
    ["모의고사", `${WS}/mock/${S.e2}/input`, "모의고사", true], ["실전특강", `${WS}/class/${S.tA2}/dash`, "실전특강", true], ["내신", `${WS}/naesin/stats`, "내신", true],
    ["자소서A", `${WS}/essay`, "입시", true], ["지원합격B", `${WSB}/apply`, "입시", true], ["일일보고", `${WSB}/daily/day?d=${DAY0}`, "일일보고", false],
    ["홈", `${WS}/home`, "", false], ["학생", `${WS}/students`, "", false], ["관리", `${WS}/admin/users`, "", false],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`/#/${path}`);
    await expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
    await topBtn(page).click();
    await d.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
    const size = async () => { const b = (await d.boundingBox())!; return [b.x, b.y, b.width, b.height].map(Math.round); };
    const was = await size(), left = await nav.boundingBox();
    expect(was[1] + was[3], "창이 화면 안").toBeLessThanOrEqual(h);
    await pane.evaluate((e) => { e.scrollTop = e.scrollHeight; });
    expect(await nav.boundingBox(), `${name} ${w}: 굴려도 왼쪽 목록은 제자리`).toEqual(left);
    await general(page).last().click();
    expect(await pane.evaluate((e) => e.scrollTop), "다른 일은 맨 위부터").toBe(0);
    expect(await size(), "일을 바꿔도 창 크기 같음").toEqual(was);
    if (w === SCREEN.width) await snap(page, `w_${name}_1_따라하기_${w}`);
    if (w === SCREEN.width && (name === "실전특강" || name === "모의고사")) await prPhoto(page, 854, name === "모의고사" ? "guide-mock" : "guide-class");
    await tab(page, "규칙 · 셈 설명").click();
    expect(await size(), "갈래를 바꿔도 창 크기 같음").toEqual(was);
    if (!rules) { await expect(d.locator(".empty")).toContainText("규칙 · 셈 설명이 없습니다"); await page.keyboard.press("Escape"); continue; }
    const box = d.getByRole("region", { name: `${rules} 규칙 · 셈 설명` }), topics = d.getByRole("navigation", { name: "주제" }).getByRole("button");
    const n = await topics.count();
    expect(n).toBeGreaterThan(2);
    await expect(box.locator(".gd-topic")).toHaveCount(n);
    if (table) expect(await box.locator(".gd-calc table").count(), `${name}: 셈 규칙은 표`).toBeGreaterThan(0);
    await snap(page, `w_${name}_2_규칙_${w}`);
    for (const i of [n - 1, 1]) {
      await topics.nth(i).click();
      await expect(box.locator(".gd-topic").nth(i).locator("h3"), `${name}: 주제 ${i + 1}`).toBeInViewport();
      await expect(topics.nth(i)).toHaveAttribute("aria-current", "true");
    }
    expect(await pane.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), `${name} ${w}: 옆으로 넘치지 않음`).toBe(true);
    await page.keyboard.press("Escape");
    await expect(d).toHaveCount(0);
  }
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
});

test("갈래 단추는 어느 폭(1280 · 1024 · 768 · 390)에서도 눌리지 않고 둘 다 보이고 눌림(틀58)", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/${WS}/mock/${S.e2}/input`, 1280, 800);
  const d = guide(page);
  for (const [w, h] of [[1280, 800], [1024, 768], [768, 1024], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    await topBtn(page).click();
    await d.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
    await snap(page, `t58_갈래_${w}`);
    const row = (await d.getByRole("tablist").boundingBox())!;
    for (const name of ["따라 하기", "규칙 · 셈 설명"]) {
      const b = (await tab(page, name).boundingBox())!;
      expect(b.height, `${w}: ${name} 높이`).toBeGreaterThanOrEqual(24);
      expect(b.y >= row.y - 1 && b.y + b.height <= row.y + row.height + 1 && b.x + b.width <= w, `${w}: ${name} 이 줄 안에 다 보임`).toBe(true);
    }
    await tab(page, "규칙 · 셈 설명").click();
    await expect(d.locator(".gd-topic").first()).toBeVisible();
    await tab(page, "따라 하기").click();
    await page.keyboard.press("Escape");
    await expect(d).toHaveCount(0);
  }
});

test("입시 › 사용 안내 화면(390 · 360): 긴 주제 이름과 셈 표가 본문을 옆으로 밀지 않음", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  sql(`update core.workspace_areas set ready = true where area = 'admission'`); // 앞 시험이 끝에 꺼 둠 — 여기서도 끝에 끔
  await open(page, `/#/${WS}/record/guide`, 390, 844);
  await expect(page.locator(".content .gd-topic").first()).toBeVisible({ timeout: 15_000 });
  for (const w of [390, 360]) {
    await page.setViewportSize({ width: w, height: 844 });
    const c = page.locator(".main .content");
    expect(await c.evaluate((x) => x.scrollWidth - x.clientWidth), `${w}: 옆으로 넘침`).toBeLessThanOrEqual(1);
    await page.locator(".gd-calc").first().scrollIntoViewIfNeeded();
    await snap(page, `t58_입시안내_${w}`);
  }
  sql(`update core.workspace_areas set ready = false where area = 'admission'`);
});

// 메뉴마다 사용법이 다 생겨(홈·관리까지) 사용법 없는 자리 = 없는 주소(위 띠는 그대로 보임)
test("창: 사용법이 없는 화면(없는 주소)은 전체 사용법이 먼저 · [그 화면으로 가기]는 창을 닫고 그 화면으로", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/${WS}/no-such-menu`);
  await expect(page.getByText("주소가 잘못되었거나 없어진 화면입니다")).toBeVisible();
  await topBtn(page).click();
  const d = guide(page);
  await expect(d.locator(".gd-none")).toContainText("이 메뉴의 사용법은 아직 없습니다");
  await expect(general(page).first(), "전체 사용법 첫 일이 골라져 있음").toHaveAttribute("aria-current", "true");
  await general(page).filter({ hasText: GENERAL_BY_MENU.mock[1].title }).click();
  await d.locator(".gd-step").first().getByRole("link", { name: "그 화면으로 가기" }).click();
  await expect(guide(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#/${WS}/mock/\\d+/input`));
  await expect(page.getByRole("heading", { level: 1, name: "성적 입력" })).toBeVisible();
});

test("홈·관리 '이 메뉴 사용법': 하려는 일·단계·그림 · 관리 일은 원장 계정만(열람 계정은 관리 주소에서도 관리 일이 없음) · [그 화면으로 가기]", async ({ browser, page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  const home = BY_MENU.home.tasks, adm = BY_MENU.admin.tasks;
  expect(home.map((t) => t.id)).toEqual(["h-todo", "h-view"]);
  expect(adm.map((t) => t.id)).toEqual(["a-users", "a-org", "a-logs", "a-settings", "a-merge"]);
  expect(adm.every((t) => t.owner), "관리 일은 모두 원장 계정만").toBe(true);
  // 원장: 홈
  await open(page, `/#/${WS}/home`);
  await topBtn(page).click();
  await expect(tasksOf(page, "이 메뉴 · 홈")).toBeVisible();
  await eachTask(page, home);
  await titles(page).first().click();
  await snap(page, "g15_사용안내_홈_1440");
  await page.keyboard.press("Escape");
  // 원장: 관리 — 센터·학교·강사 일의 첫 단계에서 그 화면으로
  await goTo(page, `/#/${WS}/admin/users`);
  await topBtn(page).click();
  await expect(tasksOf(page, "이 메뉴 · 관리")).toBeVisible();
  await eachTask(page, adm);
  await titles(page).filter({ hasText: adm[1].title }).click();
  await snap(page, "g16_사용안내_관리_1440");
  await guide(page).locator(".gd-step").first().getByRole("link", { name: "그 화면으로 가기" }).click();
  await expect(guide(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#/${WS}/admin/org$`));
  await expect(page.getByRole("heading", { level: 1, name: "센터·학교·선생님" })).toBeVisible();
  // 열람 계정: 홈 일은 둘 다(권한 없이 누구나), 관리 주소에서는 관리 일이 하나도 없음 → 전체 사용법이 먼저, '이 메뉴 사용법'은 아직 없다는 글
  const p = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
  await open(p, `/#/${WS}/home`, 1440, 900, { email: USERS.viewer, name: USERS.viewer });
  await topBtn(p).click();
  await expect(titles(p)).toHaveText(home.map((t) => t.title));
  await p.keyboard.press("Escape");
  await goTo(p, `/#/${WS}/admin/users`);
  await expect(p.getByText("이 화면은 원장님 계정만 씁니다")).toBeVisible();
  await topBtn(p).click();
  await expect(general(p).first()).toHaveAttribute("aria-current", "true");
  await expect(tasksOf(p, "이 메뉴 · 관리").locator(".gd-none")).toContainText("이 메뉴의 사용법은 아직 없습니다");
  await expect(titles(p)).toHaveCount(0);
  await p.context().close();
});

test("권한으로 거름: 열람은 '시험 열기'와 보기 일(종합성적·성적표·추이)만 · 입력은 '되돌리기'·'시험 설정'까지 · 전체 사용법의 창 예시(학생 넣기)는 입력부터", async ({ browser }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  const mock = BY_MENU.mock.tasks, gen = GENERAL_BY_MENU.mock;
  for (const [role, email, menu, all] of [
    ["viewer", USERS.viewer, ["m-open", "m-view", "m-report", "m-trend"], ["g-menu", "g-cond", "g-student"]],
    ["editor", USERS.editor, ["m-open", "m-score", "m-undo", "m-back", "m-view", "m-report", "m-trend", "m-set"], ["g-menu", "g-cond", "g-student", "g-dialog"]],
  ] as const) {
    const page = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
    await open(page, `/#/${WS}/mock/${S.e2}/input`, 1440, 900, { email, name: email });
    await topBtn(page).click();
    await expect(titles(page), `${role}: 이 메뉴 사용법`).toHaveText(mock.filter((t) => (menu as readonly string[]).includes(t.id)).map((t) => t.title));
    await expect(general(page), `${role}: 전체 사용법`).toHaveText(gen.filter((t) => (all as readonly string[]).includes(t.id)).map((t) => t.title));
    if (role === "viewer") await snap(page, "g05_사용안내_열람계정_전체");
    await page.context().close();
  }
});

test("전체 사용법 예시는 켜진 메뉴에 맞춤: 모의고사가 없는 작업공간 B 는 공통 글(첫 일은 글만이라고 알림 · 조건 줄은 이 작업공간 화면의 그림)", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  const baseB = GENERAL_BASE.filter((t) => t.ws !== WS);
  await open(page, `/#/yonsei/home`);
  await expect(page.locator("header.top nav.menu").getByRole("link", { name: "모의고사", exact: true })).toHaveCount(0);
  await topBtn(page).click();
  // 홈에도 사용법이 생겨 '이 메뉴 · 홈' 묶음이 먼저다 — 전체 사용법 묶음의 첫 일을 누른다
  await expect(tasksOf(page, "이 메뉴 · 홈")).toBeVisible();
  await expect(general(page)).toHaveText(baseB.map((t) => t.title));
  await general(page).first().click();
  await expect(guide(page).locator(".gd-step video")).toHaveCount(0);
  await expect(guide(page).locator(".gd-note")).toHaveText("이 일은 그림 없이 글로만 안내합니다.");
  await expect(guide(page).getByRole("link", { name: "그 화면으로 가기" })).toHaveCount(0);
  await snap(page, "g06_사용안내_모의고사없음_공통글");
  // 조건 줄 일: 작업공간 A 의 그림(실전특강 화면)은 이 작업공간에 없는 메뉴라 두지 않고, 이 작업공간의 글과 그림으로 보인다
  await guide(page).getByRole("button", { name: baseB[1].title }).click();
  const st = guide(page).locator(".gd-step");
  await expect(st).toHaveCount(baseB[1].steps.length);
  await expect(guide(page).locator(".gd-step video")).toHaveCount(baseB[1].steps.length);
  await expect(st.first()).toContainText("제목 아래 조건 줄");
  await expect(guide(page).locator(".gd-steps")).not.toContainText(/실전특강|모의고사/);
  await snap(page, "g06b_사용안내_공통글_조건줄_그림");
});

test("실전특강 '이 메뉴 사용법': 하려는 일(과정·학기 고르기 · 성적 입력 · 평가 대시보드 · 시간표 · 진도 · 수강생 · 입력 현황 · 성적표 · 리포트 · 집중관리 · 설정), 단계마다 그림 · 권한으로 거름 · [그 화면으로 가기]는 지금 학기 그대로", async ({ browser, page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  const cls = BY_MENU.class.tasks;
  await open(page, `/#/${WS}/class/${S.tA2}/roster`);
  await topBtn(page).click();
  await expect(tasksOf(page, "이 메뉴 · 실전특강")).toBeVisible();
  await expect(titles(page)).toHaveText(cls.map((t) => t.title));
  for (const t of cls) {
    await titles(page).filter({ hasText: t.title }).click();
    await expect(guide(page).locator(".gd-step")).toHaveCount(t.steps.length);
    await expect(guide(page).locator(".gd-step video"), t.title).toHaveCount(t.steps.filter((x) => x.clip).length); // 아직 글만 있는 일(content_class.ts)은 0
  }
  await snap(page, "g07_사용안내_실전특강");
  // [그 화면으로 가기]: 보고 있던 학기 그대로 평가(반 명단)로
  await titles(page).filter({ hasText: cls.find((t) => t.id === "c-dash")!.title }).click();
  await guide(page).locator(".gd-step").first().getByRole("link", { name: "그 화면으로 가기" }).click();
  await expect(guide(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#/${WS}/class/${S.tA2}/dash$`));
  await expect(page.getByRole("heading", { level: 1, name: "평가 기록 대시보드", exact: true })).toBeVisible();
  // 권한: 평가 열람은 성적 입력 · 리포트 만들기 일이 없음, 평가 입력은 있음(리포트 만들기 · 범위 고치기 · 삭제는 입력 권한 누구나, 원장님 12-30). 둘 다 수업 열람뿐이라 시간표·진도·수강생(수업 입력)과 설정(수업 관리)은 없음
  // 작업공간 B 면접: 모의면접 일정은 입력 권한, 공통면접질문 쓰기는 관리 권한(화면 admission/tabs.ts · common_iq.ts 와 같음)
  expect(BY_MENU.interview.tasks.filter((t) => t.ws === WSB).map((t) => [t.id, t.need?.role])).toEqual([["i-mock", "editor"], ["i-cq", "admin"]]);
  const see = ["c-pick", "c-dash", "c-status", "c-sheet", "c-report", "c-focus"];
  for (const [email, ids] of [[USERS.viewer, see], [USERS.editor, ["c-input", ...see, "c-make", "c-merge"]]] as const) {
    const p = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
    await open(p, `/#/${WS}/class/${S.tA2}/dash`, 1440, 900, { email, name: email });
    await topBtn(p).click();
    await expect(titles(p), email).toHaveText(cls.filter((t) => (ids as readonly string[]).includes(t.id)).map((t) => t.title));
    await p.context().close();
  }
});

/** '이 메뉴 사용법'의 하려는 일마다 단계 수 = 글 단계 수, 그림 = 단계마다 하나 */
async function eachTask(page: Page, tasks: { title: string; steps: unknown[] }[]): Promise<void> {
  await expect(titles(page)).toHaveText(tasks.map((t) => t.title));
  for (const t of tasks) {
    await titles(page).filter({ hasText: t.title }).click();
    await expect(guide(page).locator(".gd-step"), t.title).toHaveCount(t.steps.length);
    await expect(guide(page).locator(".gd-step video"), t.title).toHaveCount(t.steps.length);
  }
}

test("내신·일일보고 '이 메뉴 사용법': 하려는 일·단계·그림 · 권한으로 거름 · [그 화면으로 가기]는 지금 조건(센터·학년도·시험 / 날짜) 그대로 · 작업공간 B 내신도 같은 글(센터 칸 없음) · 1440·390", async ({ browser, page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  test.setTimeout(120_000);
  const ns = BY_MENU.naesin.tasks, dl = BY_MENU.daily.tasks;
  const q = `c=${S.nc}&y=${NS.year}&s=${encodeURIComponent(NS.subject)}&e=${encodeURIComponent("1-기말")}`;
  // 내신(작업공간 A): 성적 통계에서 열어 우수자 명단으로 — 센터·학년도·시험이 그대로
  await open(page, `/#/${WS}/naesin/stats?${q}`);
  await topBtn(page).click();
  await expect(tasksOf(page, "이 메뉴 · 내신")).toBeVisible();
  await eachTask(page, ns);
  await titles(page).filter({ hasText: ns[2].title }).click();
  await snap(page, "g13_사용안내_내신_1440"); await prShot(page, 861, "guide-naesin");
  await guide(page).locator(".gd-step").first().getByRole("link", { name: "그 화면으로 가기" }).click();
  await expect(guide(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#/${WS}/naesin/honor\\?.*c=${S.nc}&y=${NS.year}`));
  await expect(page.getByRole("heading", { level: 1, name: "우수자 명단" })).toBeVisible();
  await expect(page.locator(".head .cond").getByLabel("학년도", { exact: true })).toHaveValue(String(NS.year));
  await expect(page.locator(".head .cond").getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 기말" })).toHaveAttribute("aria-pressed", "true");
  // 390: 창이 화면 가득, 넘침 없음
  await page.setViewportSize({ width: 390, height: 844 });
  await topBtn(page).click();
  await guide(page).evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
  expect(await guide(page).evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await snap(page, "g13b_사용안내_내신_390");
  await page.keyboard.press("Escape");
  // 일일보고(작업공간 B): 일별 보고 3월 10일에서 주별 보고로 — 날짜 그대로
  await goTo(page, `/#/${WSB}/daily/day?d=${DAY0}`);
  await topBtn(page).click();
  await expect(tasksOf(page, "이 메뉴 · 일일보고")).toBeVisible();
  await eachTask(page, dl);
  await titles(page).filter({ hasText: dl.find((t) => t.id === "d-view")!.title }).click();
  await snap(page, "g14_사용안내_일일보고_1440"); await prShot(page, 861, "guide-daily");
  await guide(page).locator(".gd-step").first().getByRole("link", { name: "그 화면으로 가기" }).click();
  await expect(guide(page)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#/${WSB}/daily/week\\?d=${DAY0}$`));
  await expect(page.getByRole("heading", { level: 1, name: "주별 보고" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await topBtn(page).click();
  await guide(page).evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)));
  expect(await guide(page).evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await snap(page, "g14b_사용안내_일일보고_390");
  await page.keyboard.press("Escape");
  // 작업공간 B 내신: 조건 줄에 센터 칸이 없고 하려는 일은 같다(글에 센터 칸을 누르는 단계 없음)
  await goTo(page, `/#/${WSB}/naesin/input`);
  await expect(page.locator(".head .cond").getByLabel("센터", { exact: true })).toHaveCount(0);
  await topBtn(page).click();
  await expect(titles(page)).toHaveText(ns.map((t) => t.title));
  expect(ns.flatMap((t) => t.steps.flatMap((s) => uiNames(s.text))), "내신 글에 [센터] 없음").not.toContain("센터");
  await page.keyboard.press("Escape");
  // 권한: 열람 = 우수자 명단·추이 / 주별·월별 보기, 입력 = 성적·문항 입력·시험지 사진·PDF 올려 분석까지 / 오늘 보고 적기까지(달 마감·일일보고 설정은 관리만)
  for (const [email, nIds, dIds] of [
    [USERS.viewer, ["n-honor", "n-trend", "n-stats", "n-qstats"], ["d-view"]],
    [USERS.editor, ["n-input", "n-paper", "n-honor", "n-trend", "n-stats", "n-qstats", "n-ai", "n-ai-ok", "n-ai-hx"], ["d-day", "d-both", "d-view"]],
  ] as const) {
    const p = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
    await open(p, `/#/${WS}/naesin/stats?${q}`, 1440, 900, { email, name: email });
    await topBtn(p).click();
    await expect(titles(p), `${email} 내신`).toHaveText(ns.filter((t) => (nIds as readonly string[]).includes(t.id)).map((t) => t.title));
    await p.keyboard.press("Escape");
    await p.goto(`/#/${WSB}/daily/day?d=${DAY0}`);
    await expect(p.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
    await topBtn(p).click();
    await expect(titles(p), `${email} 일일보고`).toHaveText(dl.filter((t) => (dIds as readonly string[]).includes(t.id)).map((t) => t.title));
    await p.context().close();
  }
});

test("학생 '이 메뉴 사용법': 하려는 일 여섯(탭 읽기 · 등록 창 · 고치기 창 · 바뀐 내역 옆 창 · 학생 요약 옆 창 · 결과표 큰 창), 단계마다 그림 · 찾기는 전체 사용법에만 · 권한으로 거름", async ({ browser, page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  const st = BY_MENU.students.tasks.filter((t) => t.ws !== WSB); // 작업공간 B 의 글은 아래 시험에서
  expect(st.map((t) => t.id)).toEqual(["s-tabs", "s-add", "s-edit", "s-hist", "s-sheet", "s-report"]);
  expect(st.flatMap((t) => t.steps.map((x) => x.clip)), "찾기 그림(g-stu)은 전체 사용법 것 — 다시 두지 않음").not.toContain("g-stu-1");
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}' and area = 'admission'`); // 결과표 큰 창 일은 입시 권한(시험 DB 만, 끝에 끔)
  await open(page, `/#/${WS}/students`);
  await topBtn(page).click();
  await expect(tasksOf(page, "이 메뉴 · 학생")).toBeVisible();
  await expect(titles(page)).toHaveText(st.map((t) => t.title));
  for (const t of st) {
    await titles(page).filter({ hasText: t.title }).click();
    await expect(guide(page).locator(".gd-step")).toHaveCount(t.steps.length);
    await expect(guide(page).locator(".gd-step video")).toHaveCount(t.steps.length);
  }
  await titles(page).first().click();
  await snap(page, "g09_사용안내_학생");
  // 권한: 학생 열람은 읽기·옆 창 셋, 학생 입력은 등록·고치기까지(입시 권한이 없어 결과표 큰 창은 둘 다 없음)
  for (const [email, ids] of [[USERS.viewer, ["s-tabs", "s-hist", "s-sheet"]], [USERS.editor, ["s-tabs", "s-add", "s-edit", "s-hist", "s-sheet"]]] as const) {
    const p = await (await browser.newContext({ baseURL: test.info().project.use.baseURL })).newPage();
    await open(p, `/#/${WS}/students`, 1440, 900, { email, name: email });
    await topBtn(p).click();
    await expect(titles(p), email).toHaveText(st.filter((t) => (ids as readonly string[]).includes(t.id)).map((t) => t.title));
    await p.context().close();
  }
  sql(`update core.workspace_areas set ready = false where workspace_id = '${WS}' and area = 'admission'`);
});

test("작업공간 B 의 학생 '이 메뉴 사용법': 없는 화면(모의고사 · 실전특강 · 진단 결과표 창)을 예로 들지 않음", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  const st = BY_MENU.students.tasks.filter((t) => t.ws !== WS);
  await open(page, `/#/${WSB}/students`);
  await topBtn(page).click();
  await expect(titles(page)).toHaveText(st.map((t) => t.title));
  for (const t of st) {
    await titles(page).filter({ hasText: t.title }).click();
    await expect(guide(page).locator(".gd-step")).toHaveCount(t.steps.length);
    await expect(guide(page).locator(".gd-step video"), `${t.id}: 단계마다 그림`).toHaveCount(t.steps.length);
    await expect(guide(page).locator(".gd-steps"), t.id).not.toContainText(/실전특강 탭|\[실전특강\]|모의고사/);
  }
});

test("그림을 불러오지 못하면 빈 상자 대신 알림 한 줄", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  // 영상 파일 자체만 막는다(개발 서버의 "?url" 모듈 요청은 그대로 — 막으면 화면이 안 뜸)
  await page.route("**/*.webm*", (r) => (r.request().resourceType() === "media" ? r.fulfill({ status: 404, body: "" }) : r.continue()));
  await open(page, `/#/${WS}/mock/${S.e2}/input`);
  await topBtn(page).click();
  const st = guide(page).locator(".gd-step");
  await expect(st.locator("video")).toHaveCount(0, { timeout: 10_000 });
  await expect(st.locator(".gd-note")).toHaveText(BY_MENU.mock.tasks[0].steps.map(() => "그림을 불러오지 못했습니다. 글을 따라 해 주세요."));
});

test("창(390): 위 띠는 동그라미 단추(44px) 하나로 한 줄, 창은 화면 가득 · 넘침 없음", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/${WS}/mock/${S.e2}/input`, 390, 844);
  const btn = topBtn(page);
  const b = (await btn.boundingBox())!;
  expect([Math.round(b.width), Math.round(b.height)]).toEqual([44, 44]);
  expect(b.x + b.width).toBeLessThanOrEqual(390);
  expect(await page.locator("header.top").evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await btn.click();
  const d = guide(page);
  await expect(d).toBeVisible();
  await d.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished))); // 열리는 움직임이 끝난 뒤 잼(움직이는 동안은 조금 작음)
  const box = (await d.boundingBox())!;
  expect(Math.round(box.width)).toBeGreaterThanOrEqual(388);
  expect(await d.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  expect(await d.locator(".db").evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
  await snap(page, "g04_사용안내_390");
});

test("홈·학생·기출 분석·입시 자소서: 위 띠 단추로 열림(1280·1024) · 입시는 '규칙 · 셈 설명'에 옛 입시 안내 글 · 입시 왼쪽 아래는 '사용 안내' 한 줄", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  test.setTimeout(120_000);
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}'`); // 기출 분석·입시 켜기(시험 DB 만, 끝에 resetDb)
  await open(page, `/#/${WS}/home`, 1280, 800);
  for (const w of [1280, 1024]) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const [name, path, h1] of [["홈", "home", ""], ["학생", "students", "학생"], ["기출 분석", "naesin/qinput", ""], ["입시 자소서", "essay", ""]] as const) {
      await page.goto(`/#/${WS}/${path}`);
      await expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
      if (h1) await expect(page.locator(".head h1")).toHaveText(h1);
      await topBtn(page).click();
      await expect(guide(page), `${w} ${name}`).toBeVisible();
      if (name === "입시 자소서") {
        await expect(tasksOf(page, "이 메뉴 · 자소서")).toBeVisible();
        await tab(page, "규칙 · 셈 설명").click();
        // 권한 범위는 맨 위 한 줄로 남김(검수 Cf164 L4)
        await expect(guide(page).locator(".gd-rules > .gd-note")).toContainText("선생님 안내와 관리 안내");
        if (w === 1280) await snap(page, "g08_사용안내_입시_옛안내글");
      }
      await page.keyboard.press("Escape");
      await expect(guide(page)).toHaveCount(0);
      if (name === "입시 자소서" && w === 1280) {
        await expect(page.locator("aside.side .s3").getByText("입시 사용 안내")).toHaveCount(0);
        await expect(page.locator("aside.side .s3").getByRole("button", { name: "사용 안내" })).toHaveCount(0); // 사용 안내는 위 띠 단추 하나로만(총괄 msg_1703a11cf06b)
      }
    }
  }
});

test("그림을 누르면 화면 가득 커짐: 눌린다는 이름이 보임 · 다시 누르기 · 바깥 · Esc · [닫기]로 접힘(창은 그대로) · 커서가 누른 그림으로 · [멈춤]/[재생] · 1707·1440·390", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await open(page, `/#/${WS}/mock/${S.e2}/input`, SCREEN.width, SCREEN.height);
  await topBtn(page).click();
  const d = guide(page), big = d.locator(".gd-big");
  await general(page).first().click();
  const pic = d.getByRole("button", { name: "움직이는 그림 1 크게 보기", exact: true });
  await expect(pic.getByText("크게 보기"), "올려 보지 않아도 이름이 보임").toBeVisible();
  const small = pic.locator("video");
  const at = (v: Locator) => v.evaluate((e: HTMLVideoElement) => ({ on: !e.paused, t: e.currentTime }));
  await expect.poll(async () => (await at(small)).t, { timeout: 10_000 }).toBeGreaterThan(0.3);
  await snap(page, "z01_안내창_1707");
  await pic.click();
  const v = big.locator("video");
  expect(await big.boundingBox(), "화면을 다 덮음").toEqual({ x: 0, y: 0, ...SCREEN });
  await expect.poll(async () => (await at(v)).on, { timeout: 10_000 }).toBe(true);
  expect((await at(small)).on, "뒤의 작은 그림은 멈춤").toBe(false);
  expect(await v.evaluate((e: HTMLVideoElement) => [e.videoWidth, e.videoHeight]), "원래 화면 크기로 찍은 그림").toEqual([SCREEN.width, SCREEN.height]);
  await expect(big.getByRole("button", { name: "닫기" })).toBeFocused();
  // Tab 은 커진 그림의 단추 둘 안에서만
  await page.keyboard.press("Tab");
  await expect(big.getByRole("button", { name: "움직이는 그림 1 멈춤", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await at(v)).on).toBe(false);
  await expect(big.getByRole("button", { name: "움직이는 그림 1 재생", exact: true }), "단추 글이 그림을 따라감").toBeVisible();
  await v.evaluate((e: HTMLVideoElement) => { e.currentTime = e.duration - 0.3; });
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.readyState >= 2 && !e.seeking)).toBe(true);
  await snap(page, "z02_커진그림_1707");
  // 다시 누르기
  await v.click({ position: { x: 600, y: 400 } });
  await expect(big).toHaveCount(0);
  await expect(d, "창은 그대로").toBeVisible();
  await expect(pic).toBeFocused();
  expect((await at(small)).on, "사람이 멈춘 그림은 멈춘 채").toBe(false);
  // Esc 는 그림만, 한 번 더 누르면 창
  await page.keyboard.press("Enter");
  await expect(big).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(big).toHaveCount(0);
  await expect(d).toBeVisible();
  // 바깥(그림 둘레): 화면 비율이 달라 위아래가 남는 크기에서
  await page.setViewportSize({ width: 1440, height: 1000 });
  await pic.click();
  await big.click({ position: { x: 700, y: 20 } });
  await expect(big).toHaveCount(0);
  await expect(d).toBeVisible();
  // 390: 화면을 덮고, 단추가 화면 안
  await page.setViewportSize({ width: 390, height: 844 });
  await pic.click();
  expect(await big.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  await snap(page, "z03_커진그림_390");
  await big.getByRole("button", { name: "닫기" }).click();
  await expect(big).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(d).toHaveCount(0);
});

/** 주소 바뀜 알림을 0.15초 늦게 받는 브라우저 흉내 */
const LATE_HASH = `(() => { const add = window.addEventListener.bind(window); window.addEventListener = (t, f, o) => add(t, t === "hashchange" ? (e) => setTimeout(() => f(e), 150) : f, o); })()`;

test("지문: 화면 코드를 늦게 받아도 다 뜬 뒤에 잼(g-menu-1 흔들림) · 글 한 줄 · 큰 덩어리 자리 · 바탕색이 바뀌면 알아챔 · 숫자와 가상 이름만 바뀌면 같음", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  // CI 에서 흔들린 때 그대로: 주소 바뀜 알림이 0.15초 늦고, 그 화면 코드는 메뉴를 누르고 1.5초 뒤에 온다(홈이 미리 받는 것까지 붙잡아 둠) — 예전에는 그 사이의 '불러오는 중' 화면을 쟀다
  await page.addInitScript(LATE_HASH);
  let clicked = () => {};
  const later = new Promise<void>((ok) => { clicked = () => { setTimeout(ok, 1500); }; });
  await page.route(/areas\/scores\/view/, async (r) => { await later; await r.continue(); });
  await open(page, `/#/${WS}/home`, SCREEN.width, SCREEN.height);
  await page.locator("header.top nav.menu").getByRole("link", { name: "모의고사", exact: true }).click();
  clicked();
  const l = await look(page, DATA), was = pack(l);
  expect(l.sk, "왼쪽 목록과 본문까지 뜬 화면").toEqual(expect.arrayContaining(["a:성적 입력", "a:종합성적", "h1:성적 입력"]));
  const change = async (f: () => void) => { await page.evaluate(f); const x = await look(page, DATA); return { text: textDiff(x, was), at: atDiff(x, was) }; };
  expect(await change(() => {}), "그대로면 같음").toEqual({ text: { fresh: [], gone: 0 }, at: [] });
  const put = await change(() => { const p = document.createElement("p"); p.id = "t"; p.style.cssText = "position:absolute;right:0;bottom:0;margin:0"; p.textContent = "새로 생긴 설명 12"; document.querySelector("main.main")!.append(p); });
  expect(put).toEqual({ text: { fresh: ["새로 생긴 설명 ＃"], gone: 0 }, at: [] });
  await change(() => { document.getElementById("t")!.remove(); });
  const far = await change(() => { document.querySelector<HTMLElement>("main.main > .head")!.style.cssText = "margin-top:40px;background:#ffeecc"; });
  expect(far.text).toEqual({ fresh: [], gone: 0 });
  expect(far.at.join(), "머리가 40px 내려가고 색이 바뀜").toMatch(/머리 .*#ffeecc/);
});

test("움직임 줄이기: 그림은 저절로 재생하지 않고 첫 장면에 멈춤(재생 단추 있음) · 첫 장면은 빈 상자가 아니라 그려져 있음", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, `/#/${WS}/mock/${S.e2}/input`);
  await topBtn(page).click();
  const v = guide(page).locator(".gd-step video").first();
  await expect(guide(page).getByRole("button", { name: "움직이는 그림 1 재생", exact: true })).toBeVisible();
  await expect.poll(() => v.evaluate((e: HTMLVideoElement) => e.readyState >= 2), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(800);
  expect(await v.evaluate((e: HTMLVideoElement) => ({ paused: e.paused, t: e.currentTime, auto: e.autoplay }))).toEqual({ paused: true, t: 0, auto: false });
  // 첫 장면을 그림판에 옮겨 색이 여럿인지(빈 상자 = 한 가지 색)
  const colors = await v.evaluate((e: HTMLVideoElement) => {
    const c = document.createElement("canvas"); c.width = 80; c.height = 50;
    const x = c.getContext("2d")!; x.drawImage(e, 0, 0, 80, 50);
    const d = x.getImageData(0, 0, 80, 50).data, seen = new Set<string>();
    for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
    return seen.size;
  });
  expect(colors, "첫 장면이 그려짐(색 여럿)").toBeGreaterThan(8);
  await snap(page, "g09_움직임줄이기_첫장면");
});

/** 위 띠: 메뉴가 숨은 것(메뉴 칸 밖) · 메뉴 줄을 밀 수 있는지 · 사용 안내 단추 자리(내 계정 단추 바로 앞) */
const bar = (page: Page) => page.evaluate(() => {
  const menu = document.querySelector<HTMLElement>(".top .menu")!, list = menu.querySelector<HTMLElement>(".mlist")!, m = menu.getBoundingClientRect();
  const btn = document.querySelector<HTMLElement>(".top .guide-btn")!, me = document.querySelector<HTMLElement>(".top .me")!;
  const b = btn.getBoundingClientRect(), r = me.getBoundingClientRect();
  return {
    // 메뉴 줄의 것은 메뉴 줄 칸, 관리(줄 밖 오른쪽 끝)는 메뉴 칸에 대어 잰다
    hidden: [...menu.querySelectorAll<HTMLElement>("a")].filter((a) => a.offsetParent !== null).filter((a) => { const m = (a.closest(".mlist") ?? menu).getBoundingClientRect(), x = a.getBoundingClientRect(); return x.right > m.right + 1 || x.left < m.left - 1; }).map((a) => a.textContent),
    scroll: list.scrollWidth > list.clientWidth + 1,
    btn: [Math.round(b.width), Math.round(b.height)], visible: btn.checkVisibility() && b.right <= innerWidth,
    beforeMe: btn.nextElementSibling === me && b.right <= r.left + 1 && Math.abs(b.top + b.height / 2 - (r.top + r.height / 2)) < 2,
    afterMenu: b.left >= m.right - 1, // 767 아래는 메뉴가 둘째 줄이라 볼 것 없음
    text: getComputedStyle(btn.querySelector("span")!).display !== "none",
  };
});

test("위 띠 단추 자리: 어느 폭이든 내 계정 단추 바로 앞에 보임 — 1400 이상 글 단추 · 1399 아래 동그라미(44px) · 메뉴 7개(모든 영역 켬)는 768~1366 에서 밀지 않고 다 보임", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  test.setTimeout(120_000);
  // 시험 DB 처음 이름(작업공간·센터)으로 — 준비의 가명('작업공간 A' 등)은 그림용이라 실제보다 길다. 이름 '원장'(top_narrow 와 같음)
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}'`); // 시험 DB 만. 끝에 resetDb
  await open(page, `/#/${WS}/students`, 1440, 800, { email: OWNER.email, name: "원장" });
  await expect(page.locator(".top .menu a:visible")).toHaveCount(10, { timeout: 15_000 }); // 홈·학생·모의고사·내신·일일보고·실전특강·입시(네 메뉴 상자)·관리
  const rows: Record<string, unknown>[] = [];
  for (const w of [1440, 1400, 1399, 1366, 1280, 1100, 1099, 1024, 768, 767, 390]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.waitForTimeout(250);
    const m = await bar(page);
    rows.push({ w, ...m });
    expect.soft([m.visible, m.beforeMe], `${w}: 단추가 보이고 내 계정 단추 바로 앞(${JSON.stringify(m)})`).toEqual([true, true]);
    if (w >= 1400) expect.soft(m.text, `${w}: 글 단추`).toBe(true);
    else expect.soft([m.text, ...m.btn], `${w}: 글 없는 동그라미 44px`).toEqual([false, 44, 44]);
    if (w >= 768) expect.soft([m.hidden, m.scroll, m.afterMenu], `${w}: 메뉴가 밀지 않아도 모두 보임 · 단추는 메뉴 오른쪽(${JSON.stringify(m)})`).toEqual([[], false, true]);
    if ([1366, 1280, 1100, 1024, 768].includes(w)) await page.locator("header.top").screenshot({ path: `${OUT ?? test.info().outputPath()}/g07_위띠_${w}.png` });
  }
  if (OUT) writeFileSync(`${OUT}/g07_위띠_측정.json`, JSON.stringify(rows, null, 1));
});

// 총괄 결정(검수 Rv164 뒤): 메뉴는 줄이지 않고, 768 이상에서 메뉴가 다 들어가지 않으면 작업공간 바꾸기를 단추 하나(지금 이름 + ▾ → 목록)로 접는다.
//   이름 길이 4·6·12 글자 두 개씩(가상)으로 768·900·1100 에서 메뉴 전부·관리·사용 안내·내 계정이 끝 흐림 없이 다 보이는지, 접힌 단추로 작업공간을 바꾸는지(마우스·키보드).
test("작업공간 이름 4·6·12 글자 × 내 계정 이름 짧음·긺 × 768·900·1100·1280: 메뉴 전부·사용 안내·내 계정이 다 보임(작업공간 칸은 필요할 때 단추 하나로 접힘, 긴 계정 이름은 말줄임) · 접힌 단추로 작업공간 바꾸기", async ({ page }) => {
  test.skip(REC, "그림을 찍을 때는 창 시험을 건너뜀");
  test.setTimeout(180_000);
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}'`); // 시험 DB 만. 끝에 resetDb
  const NAMES: [string, string][] = [["가람누리", "다솜누리"], ["가람누리센터", "다솜누리센터"], ["가람누리온라인학습센터1", "다솜누리온라인학습센터2"]];
  await open(page, `/#/${WS}/students`, 1440, 800, { email: OWNER.email, name: "원장" });
  // 내 계정 이름: 짧음('원장') · 긺(가상 14글자) — 1100~1399 는 단추 안 이름이 120px 에서 말줄임, 전체는 title
  const ACCTS = ["원장", "가상학원관리책임자선생님계정"];
  const rows: Record<string, unknown>[] = [];
  for (const acct of ACCTS) {
    sql(`update core.users set name = '${acct}' where email = '${OWNER.email}'`);
    for (const [a, b] of NAMES) {
      sql(`update core.workspaces set name = case id when '${WS}' then '${a}' else '${b}' end`);
      await page.reload();
      await expect(page.locator(".main .loading")).toHaveCount(0, { timeout: 15_000 });
      await expect(page.locator(".top .me>button")).toHaveAttribute("title", acct);
      for (const w of [1440, 1280, 1100, 900, 768]) {
        await page.setViewportSize({ width: w, height: 800 });
        await page.waitForTimeout(300);
        const m = await bar(page);
        const st = await page.evaluate(() => {
          const top = document.querySelector(".top")!, me = document.querySelector<HTMLElement>(".top .me")!, v = document.querySelector<HTMLElement>(".top .pickm-v"), n = document.querySelector<HTMLElement>(".top .me .me-n")!;
          return { fold: top.classList.contains("ws-fold"), me: me.getBoundingClientRect().right <= innerWidth && me.checkVisibility(), cut: v ? v.scrollWidth > v.clientWidth + 1 : false,
            nameW: Math.round(n.getBoundingClientRect().width), nameCut: n.scrollWidth > n.clientWidth + 1,
            // 메뉴 상자 이름(입시)이 몇 줄로 그려졌는지(글자 조각의 윗줄 위치 수) — 세로로 쌓이면 2
            mglLines: (() => { const g = document.querySelector(".top .menu .mgl"); if (!g) return 0; if (!(g as HTMLElement).checkVisibility()) return 1; /* 틀이 상자 이름을 숨기면(frame.css .top .menu .mgl — 상자 테두리로 묶음) 쌓일 일이 없음 */ const rg = document.createRange(); rg.selectNodeContents(g); return new Set([...rg.getClientRects()].map((r) => Math.round(r.top))).size; })() };
        });
        rows.push({ acct: acct.length, len: a.length, w, ...m, ...st });
        if (w === 1440) continue;
        expect.soft([m.hidden, m.scroll, m.visible, st.me], `작업공간 ${a.length}글자 · 계정 ${acct.length}글자 · ${w}: 메뉴 전부(관리 포함)·사용 안내·내 계정이 밀지 않고 보임(${JSON.stringify({ ...m, ...st })})`).toEqual([[], false, true, true]);
        expect.soft(st.mglLines, `작업공간 ${a.length}글자 · 계정 ${acct.length}글자 · ${w}: 메뉴 상자 이름 '입시'는 한 줄`).toBe(1);
        if (w >= 1100) expect.soft(st.nameW, `계정 ${acct.length}글자 · ${w}: 이름은 120px 까지`).toBeLessThanOrEqual(120);
        if (w >= 1100 && acct.length > 6) expect.soft(st.nameCut, `계정 ${acct.length}글자 · ${w}: 긴 이름은 말줄임`).toBe(true);
        if (OUT && (a.length === 12 || acct.length > 6) && w !== 900) await page.locator("header.top").screenshot({ path: `${OUT}/g10_작업공간${a.length}글자_계정${acct.length}글자_${w}.png` });
      }
    }
  }
  if (OUT) writeFileSync(`${OUT}/g10_작업공간접기_측정.json`, JSON.stringify(rows, null, 1));
  sql(`update core.users set name = '원장' where email = '${OWNER.email}'`);
  // 12글자: 900 에서 접힘 · 단추 안 말줄임 · 전체 이름은 title
  await page.setViewportSize({ width: 900, height: 800 });
  await page.waitForTimeout(300);
  await expect(page.locator("header.top")).toHaveClass(/ws-fold/);
  const btn = page.locator("#ws-pick-btn");
  await expect(btn).toBeVisible();
  await expect(btn).toHaveAttribute("title", NAMES[2][0]);
  // 마우스: 열고 목록 확인 → 밖을 누르면 닫힘
  await btn.click();
  const list = page.getByRole("menu", { name: "작업공간 바꾸기" });
  await expect(list.getByRole("menuitemradio")).toHaveText([NAMES[2][0], NAMES[2][1]]);
  await expect(list.getByRole("menuitemradio", { name: NAMES[2][0] })).toHaveAttribute("aria-checked", "true");
  if (OUT) await page.screenshot({ path: `${OUT}/g11_작업공간목록_900.png`, clip: { x: 0, y: 0, width: 900, height: 200 } });
  await page.locator(".main").click({ position: { x: 5, y: 5 } });
  await expect(list).toHaveCount(0);
  // 키보드: 단추에서 Enter → 지금 것에 초점 → ↓ → Esc 는 닫고 단추로
  await btn.focus();
  await page.keyboard.press("Enter");
  await expect(list.getByRole("menuitemradio", { name: NAMES[2][0] })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(list.getByRole("menuitemradio", { name: NAMES[2][1] })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(btn).toBeFocused();
  // 키보드로 다른 작업공간 고르기(↓ 로 열고 ↓ Enter)
  await page.keyboard.press("ArrowDown");
  await expect(list.getByRole("menuitemradio", { name: NAMES[2][0] })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/yonsei\/home/);
  // 마우스로 돌아오기(접혀 있으면 단추 목록, 펼쳐져 있으면 칸)
  //   바꾼 뒤 위 띠를 다시 재는 동안(다음 그림 틀) 접힘이 바뀔 수 있어, 그때 보이는 쪽으로 다시 누른다
  await expect(async () => {
    if (await page.locator("#ws-pick-btn").isVisible()) { await page.locator("#ws-pick-btn").click({ timeout: 1_000 }); await list.getByRole("menuitemradio", { name: NAMES[2][0] }).click({ timeout: 1_000 }); }
    else await page.locator(".top .ws-switch").getByRole("tab", { name: NAMES[2][0] }).click({ timeout: 1_000 });
    await expect(page).toHaveURL(new RegExp(`#/${WS}/home`), { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
  // 넓은 폭(1440)·이름 4글자는 그대로(펼친 두 칸)
  sql(`update core.workspaces set name = case id when '${WS}' then '${NAMES[0][0]}' else '${NAMES[0][1]}' end`);
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.reload();
  await expect(page.locator(".top .ws-switch")).toBeVisible();
  await expect(page.locator("#ws-pick-btn")).toBeHidden();
});
