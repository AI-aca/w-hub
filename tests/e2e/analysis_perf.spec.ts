// 품질 5-D D3(남은 화면 일): 문항 분석 저장 속도 재기. 검수와 같은 모양의 큰 시험(200문항 × 문항 내용 1,500자, 총평 3,000자,
//   같은 센터·학년도·과목에 시험 40개)을 지어내 넣고, [저장]을 누른 때부터 '저장했습니다' 알림과 표가 다시 그려질 때까지를 잰다.
//   서버 부르기마다(저장 표시 확인 anaStamp · AI 키 묻기 anaSpell · 저장 anaSave · 목록 anaList · 다시 열기 anaGet) 시작·끝 시각도 남긴다.
//   결과는 console 과 test-results/analysis_perf.json(ANA_PERF_OUT 로 바꿈)에 남긴다. 숫자는 이 PC·로컬 서버 기준.
//   한도(저장 1초)를 넘거나 저장 뒤 화면이 맨 위로 튀면(전에는 표를 지우고 다시 만들어 튐) 실패. 자료는 모두 지어낸 것(학교 '속도00중' 등).
//   시험 도구의 글자 찾기(getByText) 기다리기를 큰 표에 쓰면 화면이 멈춰 숫자가 몇 배로 부풀므로(naesin_perf 와 같은 까닭) 화면 안에서 잰다.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { expect, test } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const OUT = process.env.ANA_PERF_OUT ?? `${import.meta.dirname}/../../test-results/analysis_perf.json`;
const N = 200, RUNS = Number(process.env.ANA_PERF_RUNS ?? 5), LIMIT_MS = 1000;

test(`문항 분석 ${N}문항 저장: [저장] → 알림·표 다시 그림까지 ${LIMIT_MS}ms 안`, async ({ page }) => {
  test.setTimeout(240_000);
  // 송도 센터: 과목 '수학', 학교 '속도중' + 다른 학교 39곳(시험 하나씩 20문항), 속도중 2학년 1학기 중간 = 200문항 시험
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'analysis';
    insert into exam_analysis.subjects (workspace_id, center_id, name, layout) select 'weiz', id, '수학', 'basic' from org.centers where workspace_id = 'weiz' and name = '송도';
    insert into org.schools (workspace_id, center_id, name, level) select 'weiz', c.id, '속도' || lpad(g::text, 2, '0') || '중', '중'
      from org.centers c, generate_series(0, 39) g where c.workspace_id = 'weiz' and c.name = '송도';
    insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period, author, comment, updated_by)
      select 'weiz', s.id, ${year}, '수학', 2, 1, '중간', '가상T', left(repeat('총평 문장입니다. ', 340), 3000), 'owner@test.kr' from org.schools s where s.name like '속도%중';
    insert into exam_analysis.paper_questions (paper_id, seq, no, form, qtype, difficulty, content, note)
      select p.id, q, q::text, '객관식', '계산', '중', left(repeat('가상 문항 내용 ' || q || ' 입니다. ', 120), 1500), '비고'
      from exam_analysis.papers p join org.schools s on s.id = p.school_id, generate_series(1, ${N}) q
      where s.name like '속도%중' and (s.name = '속도00중' or q <= 20);`);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/naesin/qinput");
  await page.getByLabel("센터", { exact: true }).selectOption({ label: "송도" });
  await page.getByLabel("학년도", { exact: true }).selectOption(String(year));
  const sc = page.getByLabel("학교", { exact: true });
  await sc.selectOption((await sc.locator("option", { hasText: "속도00중" }).getAttribute("value"))!);
  await page.getByRole("group", { name: "학년", exact: true }).getByRole("button", { name: "2학년" }).click();
  await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
  const rows = page.getByRole("table", { name: "문항 입력 표" }).locator("tbody tr");
  await expect(rows).toHaveCount(N, { timeout: 30_000 });

  // 서버 부르기마다 시작·끝(밀리초, [저장] 누른 때 기준)
  let t0 = 0;
  const calls: { action: string; start: number; end: number }[] = [];
  page.on("request", (r) => {
    const m = /"action":"(\w+)"/.exec(r.postData() ?? "");
    if (t0 && m) calls.push({ action: m[1], start: Date.now() - t0, end: -1 });
  });
  page.on("requestfinished", (r) => {
    const m = /"action":"(\w+)"/.exec(r.postData() ?? "");
    const c = m && calls.find((x) => x.action === m[1] && x.end < 0);
    if (c) c.end = Date.now() - t0;
  });
  // 화면 안에서 잰다(시험 도구의 기다리기 간격이 숫자에 섞이지 않게): [저장]을 누른 때 → 알림이 뜨고 '저장 안 됨' 띠가 없어지고
  // 표가 200줄이고 단추가 다시 '저장'인 첫 그림 틀. 그동안 50ms 넘게 화면이 멈춘 것(longtask)도 모은다.
  await page.evaluate(() => {
    const w = window as unknown as { __lt: { at: number; ms: number }[] };
    w.__lt = [];
    new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__lt.push({ at: Math.round(e.startTime), ms: Math.round(e.duration) }))).observe({ type: "longtask", buffered: false });
  });
  const results: Record<string, unknown>[] = [];
  for (let i = 1; i <= RUNS; i++) {
    await page.getByLabel("문항 분석 총평").fill(`가상 총평 ${i}회째 저장입니다.`);
    await expect(page.getByText("저장하지 않은 변경이 있습니다")).toBeVisible();
    calls.length = 0;
    const done = page.evaluate(({ n }) => new Promise<{ ms: number; top0: number; top1: number; y0: number; y1: number; long: { at: number; ms: number }[] }>((ok) => {
      const w = window as unknown as { __lt: { at: number; ms: number }[] };
      const btn = [...document.querySelectorAll(".main button.pri")].find((b) => b.textContent === "저장") as HTMLButtonElement;
      // 총평 칸을 품은 스크롤 상자(저장 뒤 화면이 맨 위로 튀지 않는지 보려고)
      const ta = document.querySelector('textarea[aria-label="문항 분석 총평"]') as HTMLElement;
      let sc: Element | null = ta.parentElement;
      while (sc && !(sc.scrollHeight > sc.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
      const box = sc ?? document.scrollingElement!, top0 = Math.round(box.scrollTop), y0 = Math.round(ta.getBoundingClientRect().top);
      const s = performance.now();
      w.__lt = [];
      const tick = () => {
        const ok1 = (document.querySelector("#toasts")?.textContent ?? "").includes(`저장했습니다. (${n}문항`);
        const clean = !document.body.innerText.includes("저장하지 않은 변경이 있습니다");
        const nrows = document.querySelectorAll('table[aria-label="문항 입력 표"] tbody tr').length;
        const b = [...document.querySelectorAll(".main button.pri")].find((x) => x.textContent === "저장") as HTMLButtonElement | undefined;
        if (ok1 && clean && nrows === n && b && !b.disabled) ok({ ms: Math.round(performance.now() - s), top0, top1: Math.round(box.scrollTop), y0, y1: Math.round((document.querySelector('textarea[aria-label="문항 분석 총평"]') as HTMLElement).getBoundingClientRect().top), long: w.__lt.map((x) => ({ at: Math.round(x.at - s), ms: x.ms })) });
        else requestAnimationFrame(tick);
      };
      btn.click();
      requestAnimationFrame(tick);
    }), { n: N });
    t0 = Date.now();
    const r = await done;
    t0 = 0;
    // 총평 칸이 화면에서 있던 자리 근처에 그대로(위의 '저장 안 됨' 띠가 없어지는 만큼만 움직임). 전에는 맨 위로 튀어 수백 px 벗어남
    expect.soft(Math.abs(r.y1 - r.y0), `${i}회: 저장 뒤 화면 위치 그대로(스크롤 ${r.top0} → ${r.top1}, 총평 칸 ${r.y0} → ${r.y1})`).toBeLessThanOrEqual(60);
    expect(r.top0, "총평 칸까지 내려가 있음(위치 시험이 뜻이 있게)").toBeGreaterThan(100);
    results.push({ run: i, total_ms: r.ms, scroll: [r.top0, r.top1], y: [r.y0, r.y1], longtasks: r.long, calls: calls.map((c) => ({ ...c })) });
    await page.locator("#toasts").getByText(`저장했습니다. (${N}문항`).waitFor({ state: "detached", timeout: 15_000 }).catch(() => {});
  }
  const totals = results.map((r) => r.total_ms as number);
  const out = { n: N, runs: RUNS, totals, max_ms: Math.max(...totals), min_ms: Math.min(...totals), results };
  console.log(JSON.stringify(out));
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(out, null, 1));
  // 서버 쪽 내용이 맞게 남았는지(마지막 총평)
  await expect(page.getByLabel("문항 분석 총평")).toHaveValue(`가상 총평 ${RUNS}회째 저장입니다.`);
  expect(Math.max(...totals), `저장 ${RUNS}번 모두 ${LIMIT_MS}ms 안(${totals.join(", ")})`).toBeLessThanOrEqual(LIMIT_MS);
});

test("끝: 시험 DB 분석 영역 다시 끄기", () => {
  sql(`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'analysis'`);
});

