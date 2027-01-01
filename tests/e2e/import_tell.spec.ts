// 엑셀 가져오기에서 말없이 빈칸이 되거나 빠지는 것이 없게(고칠 것 틀47 · 틀55, 12-28).
//   모의고사: 숫자로 읽지 못한 점수 칸 · 이름 없는 줄을 미리 보기에 하나씩, [가져오기 실행] 전에 한 번 더. 기출: 학년을 사람이 적는 꼴로 읽고, 빠지는 줄을 까닭과 함께 보이고, 있는 채 적용하면 한 번 더 묻는다.
//   앞의 표 시험 둘은 브라우저 없이. 자료는 모두 지어낸 가상 자료(시험 DB). 사진은 SHOTS_DIR 아래 import_tell/.
import { execFileSync } from "node:child_process";
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, solid, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { buildImport, extractExam, offList, parseGrade, toQuestions } from "../../web/src/shared/core/paper_calc";
import { readCell, toolSheets } from "../../web/src/areas/scores/tool";
import { readFileSync } from "node:fs";
import { DIFFS } from "../../web/src/shared/core/diag_calc";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";

const expect = base.configure({ timeout: 30_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const OWNER = "owner@test.kr", S: J = {}, YEAR = 2026, SCH = "가상알림중";
const shot = shooter("import_tell");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const load = async (page: Page, wsArea: string) => { await openAs(page, OWNER, wsArea, 90_000); await page.setViewportSize({ width: 1707, height: 897 }); };

test("점수 칸 읽기 표: 숫자 · 단위 붙은 숫자 · 안 본 것 · 읽지 못한 글", () => {
  const rows: [string | number | boolean | null, number | null, "" | "안 봄" | "못 읽음"][] = [
    [7.5, 7.5, ""], [0, 0, ""], ["7.5", 7.5, ""], [" 8 ", 8, ""], ["1,000", 1000, ""], ["７.５", 7.5, ""], ["7.5점", 7.5, ""], ["7.5 점", 7.5, ""], ["-1", -1, ""],
    ["", null, ""], [null, null, ""], ["  ", null, ""],
    ["결시", null, "안 봄"], ["미응시", null, "안 봄"], ["불참", null, "안 봄"], ["결석", null, "안 봄"], ["미제출", null, "안 봄"], ["-", null, "안 봄"], ["–", null, "안 봄"], ["ㅡ", null, "안 봄"], ["－", null, "안 봄"],
    ["8점?", null, "못 읽음"], ["7/8", null, "못 읽음"], ["O", null, "못 읽음"], ["점", null, "못 읽음"], ["8개", null, "못 읽음"], ["결시(병가)", null, "못 읽음"], [true, null, "못 읽음"], ["#REF!", null, "못 읽음"],
  ];
  for (const [x, v, how] of rows) { const r = readCell(x); expect([r.v, r.blank ? "안 봄" : r.bad ? "못 읽음" : ""], `‘${x}’`).toEqual([v, how]); }
});

const HEAD = ["학교", "학기", "중간/기말", "학년", "번호", "형태", "유형", "단원", "난이도", "문항 내용"];
const SEM = `${YEAR}학년도 1학기`;
const ctx = { layout: "basic", level: "중", schoolName: SCH, grade: 2, year: YEAR, sem: 1, period: "중간" };
const q = (no: number, grade: string, o: J = {}) => [o.school ?? SCH, o.sem ?? SEM, o.term ?? "중간", grade, String(no), o.form ?? "객관식", "계산", "[중2] 가상 단원", o.diff ?? "중", `가상 문항 ${no}`];

test("기출 엑셀 읽기 표: 학년 꼴 · 빠지는 줄과 까닭 · 목록에 없는 값", () => {
  const G: [string, unknown][] = [["2", [2, ""]], [" 2 ", [2, ""]], ["2학년", [2, ""]], ["2 학년", [2, ""]], ["２학년", [2, ""]], ["중2", [2, "중"]], ["중 2학년", [2, "중"]], ["중학교 2학년", [2, "중"]], ["고등 1", [1, "고"]], ["2.0", [2, ""]], ["이학년", null], ["", null], ["2~3", null]];
  for (const [t, w] of G) { const g = parseGrade(t); expect(g && [g.grade, g.level], `‘${t}’`).toEqual(w); }
  // 제보한 다섯 줄: 2 · 빈 줄 칸 · 2학년 → 빠지는 줄 0
  const ok = extractExam([{ name: "문항", grid: [HEAD, q(1, "2"), q(2, ""), q(3, "2학년"), q(4, "중2"), q(5, " 2 ")] }], ctx);
  expect([ok.total, ok.qs.length, ok.skips, ok.rows]).toEqual([5, 5, [], [2, 3, 4, 5, 6]]);
  const bad = extractExam([{ name: "문항", grid: [HEAD, q(1, "2"), q(2, "이학년"), q(3, "3학년"), q(4, "고2"), q(5, "2", { school: "다른가상중" }), q(6, "2", { term: "기말" }), q(7, "2", { term: "모의" }), q(8, "2", { sem: `${YEAR}학년도 2학기` }), q(9, "2", { sem: "봄" }), [], ["총평", "가상 총평"]] },
    { name: "둘째", grid: [HEAD, q(1, "2")] }], ctx);
  expect(bad.skips.map((x) => `${x.sheet} ${x.row} ${x.why}`)).toEqual(["문항 3 학년 ‘이학년’을 읽지 못함", "문항 4 다른 학년(3학년)", "문항 5 다른 학년(고2)", "문항 6 다른 학교(다른가상중)", "문항 7 다른 시험(기말)", "문항 8 중간/기말 ‘모의’를 읽지 못함",
    `문항 9 다른 학기(${YEAR}학년도 2학기)`, "문항 10 학기 ‘봄’을 읽지 못함", "둘째 2 앞 시트의 문항만 넣음"]);
  expect([bad.total, bad.qs.length, bad.comment]).toEqual([10, 1, "가상 총평"]);
  const codes = (k: string) => ({ form: ["객관식"], difficulty: ["상", "중", "하"], unit: ["[중2] 가상 단원 (22개정)"] } as Record<string, string[]>)[k] ?? [];
  const od = extractExam([{ name: "문항", grid: [HEAD, q(1, "2", { diff: "7.5점" }), q(2, "2", { form: "그림형" })] }], ctx);
  expect(offList("basic", "중", YEAR, 2, toQuestions("basic", od.qs), codes)).toEqual([{ i: 0, field: "difficulty", value: "7.5점" }, { i: 1, field: "form", value: "그림형" }]);
  // 난이도 목록이 비어 있어도 아는 값이 아니면 셈 · 형태 · 단원은 빈 목록이면 보지 않음
  const none = extractExam([{ name: "문항", grid: [HEAD, q(1, "2", { diff: "7.5점" }), q(2, "2", { diff: "중(기본)", form: "그림형" }), q(3, "2", { diff: "상" })] }], ctx);
  expect(offList("basic", "중", YEAR, 2, toQuestions("basic", none.qs), () => [])).toEqual([{ i: 0, field: "difficulty", value: "7.5점" }]);
  // 정상 값은 빈 목록이어도 세지 않음: AI 분석 허용 값 · 온라인 진단 난이도 · 옛 자료의 영어 꼴 · 다른 과목 목록에 있는 값
  const fine = (layout: string, level: string, k: "difficulty" | "variant", vs: readonly string[], known: string[] = []) => offList(layout, level, YEAR, 2, vs.map((v) => ({ no: "1", form: "", source: "", qtype: "", unit: "", difficulty: "", variant: "", content: "", note: "", [k]: v })), () => [], () => known).map((x) => x.value);
  const an = /AN_DIFFS = (\[[^\]]+\])/.exec(readFileSync(`${import.meta.dirname}/../../supabase/functions/api/lib/exam_ai.ts`, "utf8"))![1];
  expect(fine("basic", "중", "difficulty", [...JSON.parse(an), ...DIFFS, "특별", "중상", "중하", "상", "상(예외/변형)", "중(기본 응용)", "하(단순 암기)"])).toEqual([]);
  expect(fine("english", "고", "variant", ["유", "무", "기타", "유(변형)", "7.5점"])).toEqual(["7.5점"]);
  expect(fine("basic", "중", "difficulty", ["보통", "7.5점"], ["보통"])).toEqual(["7.5점"]);
  const im = buildImport([{ name: "가상.csv", subject: "수학", kind: "question", grid: [HEAD, q(1, "2학년"), q(2, "이학년"), q(3, "2", { sem: "봄" })] }], new Set([SCH]), () => "basic");
  expect([im.qn, im.whys]).toEqual([1, ["가상.csv 3행: 학년 ‘이학년’", "가상.csv 4행: 학기 ‘봄’"]]);
});

test.describe("화면", () => {
  test.describe.configure({ mode: "serial", timeout: 300_000 });
  test.beforeAll(async () => {
    test.setTimeout(300_000);
    resetDb();
    sql(`update core.workspace_areas set ready = true where area in ('scores_mock', 'analysis', 'scores_naesin')`);
    const rq = await rqNew.newContext();
    S.T = await token(rq, OWNER, "원장");
    const call = (a: string, b: J = {}, ws = "weiz") => apiCall(rq, a, b, S.T, ws);
    for (const ws of ["weiz", "yonsei"]) {
      const c = ((await call("me", {}, ws)).centers as J[]).find((x) => x.workspace_id === ws)!;
      S[ws] = { cid: c.id, name: c.name };
      await call("naesinSubjectSave", { center_id: c.id, name: "수학", layout: "basic", sort: 10 }, ws);
      sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${ws}', ${c.id}, '${SCH}', '중')`);
      for (const [kind, names] of [["difficulty", ["상", "중", "하"]], ["form", ["객관식", "서답형"]], ["unit", [`[중2] 가상 단원 (${YEAR - 2 >= 2024 ? "22개정" : "15개정"})`]]] as const) await call("anaCodesSave", { kind, subject: "수학", level: "중", names }, ws);
    }
    for (const n of ["가상알림하나", "가상알림두리", "가상알림세찬"]) await call("studentSave", { name: n, center_id: S.weiz.cid });
    await rq.dispose();
  });

  test("모의고사: 읽지 못한 점수 · 이름 없는 줄은 미리 보기와 확인 창에, 결시는 수만 → 취소면 안 들어가고, 고친 파일은 묻는 말이 없음", async ({ page }) => {
    const c = S.weiz.name as string;
    const file = (edit: boolean) => {
      const sh = toolSheets({ year: 2028, round: 1, title: "가상 모의고사", items: { math: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }], sci: [{ no: "1", area: "물리", max: 10 }] }, cutoffs: [],
        rows: [{ name: "가상알림하나", center: c, m: [7, 5], s: [5] }, { name: "가상알림두리", center: c, m: [6, 4], s: [4] }, { name: "가상알림세찬", center: c, m: [8, 3], s: [3] }], avg: { m: [7, 4], s: [4] } });
      const rows = sh[0].rows;
      if (edit) { rows[6][3] = "7.5점"; rows[6][4] = "8?"; rows[7][3] = "결시"; rows[7][4] = "결시"; rows[7][6] = "O"; rows.push(["", "", c, 9, 9, "", 9, ""]); }
      return Buffer.from(xlsxBytes(sh));
    };
    await load(page, "/#/weiz/mock/0/manage");
    const input = page.getByLabel("가져올 엑셀 파일"), box = page.locator(".mk-imp"), run = page.getByRole("button", { name: "가져오기 실행" }), d = page.getByRole("dialog", { name: "가져오기 실행" });
    await input.setInputFiles({ name: "가상 글자.xlsx", mimeType: XLSX, buffer: file(true) });
    await expect(box).toContainText("명부 학생 3명");
    await box.scrollIntoViewIfNeeded(); await shot(page, "모의_미리보기");
    const odd = page.getByTestId("mock-odd");
    await expect(odd).toContainText("읽지 못한 2칸은 빈칸으로 들어갑니다 · 이름이 없는 1줄은 넣지 않습니다");
    await expect(odd).toContainText(`7줄 가상알림하나(${c}) 수학 2번 ‘8?’`);
    await expect(odd).toContainText(`8줄 가상알림두리(${c}) 과학 1번 ‘O’`);
    await expect(odd).toContainText("10줄 이름 없음 · 점수 3칸(9 9 9)");
    await expect(page.getByTestId("mock-absent")).toContainText("안 본 것으로 적은 글(결시) 2칸은 빈칸으로 봅니다");
    // 과목을 나누면 그 과목 것만
    await box.getByLabel("넣을 과목", { exact: true }).selectOption("sci");
    await expect(odd).toContainText("읽지 못한 1칸은"); await expect(odd).not.toContainText("수학 2번");
    await box.getByLabel("넣을 과목", { exact: true }).selectOption("both");
    await expect(run).toBeEnabled(); await run.click();
    await expect(d).toContainText("읽지 못한 2칸은 빈칸으로 들어갑니다"); await expect(d).toContainText("수학 2번 ‘8?’");
    await solid(page, d); await shot(page, "모의_확인창");
    await d.getByRole("button", { name: "취소", exact: true }).click();
    await expect(box).not.toContainText("넣음:");
    await run.click(); await d.getByRole("button", { name: "그래도 가져오기" }).click();
    await expect(box).toContainText("넣음: 바뀐 칸 5개"); // 하나: 7.5 · 5 / 두리: 없음 / 세찬: 셋
    const g = await apiCall(page.request, "mockGet", { id: (await apiCall(page.request, "mockList", {}, S.T, "weiz")).rows[0].id }, S.T, "weiz");
    const of = (n: string) => { const t = (g.takers as J[]).find((x) => x.name === n || x.taker_name === n || JSON.stringify(x).includes(n))!; return [...t.m, ...t.s]; };
    expect([of("가상알림하나"), of("가상알림두리"), of("가상알림세찬")]).toEqual([[7.5, null, 5], [null, null, null], [8, 3, 3]]);
    // 원래 되던 길: 숫자만 든 파일은 알림도 다른 물음도 없음
    await page.getByRole("button", { name: "목록 비우기" }).click();
    await input.setInputFiles({ name: "가상 숫자.xlsx", mimeType: XLSX, buffer: file(false) });
    await expect(box).toContainText("덮어쓰기"); await expect(odd).toHaveCount(0); await expect(page.getByTestId("mock-absent")).toHaveCount(0);
    await run.click(); await expect(d).not.toContainText("읽지 못한"); await d.getByRole("button", { name: "가져오기", exact: true }).click();
    await expect(box).toContainText("넣음:");
  });

  test("모의고사(틀108): 소수 둘째 자리 아래를 반올림한 점수를 수로 알리고 어느 학생 · 과목 · 문항인지 펼쳐 봄 — 가져오기는 막지 않음", async ({ page }) => {
    const c = S.weiz.name as string;
    // 끝자리만 다른 컴퓨터 소수(0.30000000000000004 · 4.000000000000001)는 반올림한 점수로 세지 않는다
    const file = (one: number[], two: number[]) => Buffer.from(xlsxBytes(toolSheets({ year: 2029, round: 1, title: "가상 반올림", items: { math: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }], sci: [{ no: "1", area: "물리", max: 10 }] }, cutoffs: [],
      rows: [{ name: "가상알림하나", center: c, m: one.slice(0, 2), s: one.slice(2) }, { name: "가상알림두리", center: c, m: two.slice(0, 2), s: two.slice(2) }], avg: { m: [7, 4], s: [4] } })));
    await load(page, "/#/weiz/mock/0/manage");
    const box = page.locator(".mk-imp"), near = page.getByTestId("mock-rounded"), d = page.getByRole("dialog", { name: "가져오기 실행" });
    await page.getByLabel("가져올 엑셀 파일").setInputFiles({ name: "가상 소수.xlsx", mimeType: XLSX, buffer: file([7.25, 3.333333333333, 5.04], [6.5, 4.000000000000001, 0.1 + 0.2]) });
    await expect(box).toContainText("명부 학생 2명");
    await box.scrollIntoViewIfNeeded(); await shot(page, "모의_반올림");
    await expect(near).toContainText("소수 둘째 자리 아래를 반올림한 점수 3개", { timeout: 5_000 });
    await near.locator("summary").click(); await shot(page, "모의_반올림_펼침");
    await expect(near.locator("div")).toHaveText([/^가상알림하나\(.+\) 수학 1번 7\.25 → 7\.3$/, /^가상알림하나\(.+\) 수학 2번 3\.333333333 → 3\.3$/, /^가상알림하나\(.+\) 과학 1번 5\.04 → 5$/]);
    // 과목을 나누면 그 과목 것만
    await box.getByLabel("넣을 과목", { exact: true }).selectOption("sci"); await expect(near).toContainText("반올림한 점수 1개");
    await box.getByLabel("넣을 과목", { exact: true }).selectOption("both"); await expect(near).toContainText("반올림한 점수 3개");
    await page.getByRole("button", { name: "가져오기 실행" }).click();
    await expect(d).toContainText("소수 둘째 자리 아래를 반올림한 점수 3개"); await d.getByRole("button", { name: "가져오기", exact: true }).click();
    await expect(box).toContainText("넣음:"); await expect(near, "넣은 뒤에도 남음").toContainText("반올림한 점수 3개");
    const g = await apiCall(page.request, "mockGet", { id: ((await apiCall(page.request, "mockList", {}, S.T, "weiz")).rows as J[]).find((r) => r.school_year === 2029)!.id }, S.T, "weiz");
    const of = (n: string) => { const t = (g.takers as J[]).find((x) => JSON.stringify(x).includes(n))!; return [...t.m, ...t.s]; };
    expect([of("가상알림하나"), of("가상알림두리")], "보인 값 = 저장된 값").toEqual([[7.3, 3.3, 5], [6.5, 4, 0.3]]);
    // 끝자리만 다른 값과 첫째 자리까지 적힌 값뿐이면 알림 없음
    await page.getByRole("button", { name: "목록 비우기" }).click();
    await page.getByLabel("가져올 엑셀 파일").setInputFiles({ name: "가상 한자리.xlsx", mimeType: XLSX, buffer: file([7.5, 5, 0.1 + 0.2], [6.5, 4.000000000000001, 4]) });
    await expect(box).toContainText("덮어쓰기"); await expect(near).toHaveCount(0);
  });

  for (const ws of ["yonsei", "weiz"]) test(`기출 엑셀 올리기(${ws === "weiz" ? "작업공간 A" : "작업공간 B"}): "2학년" 줄이 들어가고 · 빠지는 줄은 까닭과 함께 묻고 · 목록에 없는 값을 셈`, async ({ page }) => {
    await load(page, `/#/${ws}/naesin/qinput`);
    const ct = page.getByLabel("센터", { exact: true }); // 센터가 하나뿐인 작업공간에는 센터 고르기가 없음(없는 칸을 기다리면 시험이 멈춘다)
    await expect(page.getByLabel("학년도", { exact: true })).toBeVisible();
    if (await ct.count()) await ct.selectOption({ label: S[ws].name });
    await page.getByLabel("학년도", { exact: true }).selectOption(String(YEAR));
    const sc = page.getByLabel("학교", { exact: true });
    await sc.selectOption((await sc.locator("option", { hasText: SCH }).getAttribute("value"))!);
    await page.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
    await page.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: "1학기 중간" }).click();
    await expect(page.getByRole("table", { name: "문항 입력 표" })).toBeVisible();
    const box = page.getByRole("dialog", { name: "엑셀로 올리기" }), chip = page.locator(".main .head .chip").filter({ hasText: "문항" }), ask = page.getByRole("dialog", { name: "빠지는 줄이 있습니다" });
    const up = async (rows: string[][]) => {
      const [fc] = await Promise.all([page.waitForEvent("filechooser"), page.locator(".head").getByRole("button", { name: "엑셀로 넣기" }).click()]);
      await fc.setFiles({ name: "가상문항.xlsx", mimeType: XLSX, buffer: Buffer.from(xlsxBytes([{ name: "문항", rows }])) });
      await expect(box).toContainText("총평");
      await page.waitForTimeout(400);
    };
    // 제보한 꼴: 다섯 줄 모두 들어감, 묻지 않음
    await up([HEAD, q(1, "2"), q(2, ""), q(3, "2학년"), q(4, "중2"), q(5, " 2 ")]);
    await shot(page, `기출_다섯줄_${ws === "weiz" ? "A" : "B"}`);
    await expect(page.getByTestId("up-count")).toHaveText("엑셀 5줄 가운데 넣는 문항 5개 · 빠지는 줄 0개");
    await expect(page.getByTestId("up-skip")).toHaveCount(0);
    await box.getByRole("button", { name: "적용" }).click();
    await expect(box).toHaveCount(0); await expect(chip).toContainText("5문항");
    // 읽지 못한 학년 · 목록에 없는 값
    await up([HEAD, q(1, "2", { diff: "7.5점" }), q(2, "이학년"), q(3, "2학년", { form: "그림형" })]);
    await shot(page, `기출_빠지는줄_${ws === "weiz" ? "A" : "B"}`);
    await expect(page.getByTestId("up-count")).toHaveText("엑셀 3줄 가운데 넣는 문항 2개 · 빠지는 줄 1개");
    await expect(page.getByTestId("up-skip")).toContainText("문항 3줄 — 학년 ‘이학년’을 읽지 못함");
    await expect(page.getByTestId("up-odd")).toContainText("목록에 없는 값 2칸");
    await expect(page.getByTestId("up-odd")).toContainText("2줄 난이도 ‘7.5점’"); await expect(page.getByTestId("up-odd")).toContainText("4줄 형태 ‘그림형’");
    await box.getByRole("button", { name: "적용" }).click();
    await expect(ask).toContainText("엑셀 3줄 가운데 1줄은 넣지 않습니다");
    await solid(page, ask); await shot(page, `기출_확인창_${ws === "weiz" ? "A" : "B"}`);
    await ask.getByRole("button", { name: "취소", exact: true }).click();
    await expect(box, "취소하면 미리 보기 그대로").toBeVisible(); await expect(chip).toContainText("5문항");
    await box.getByRole("button", { name: "적용" }).click(); await ask.getByRole("button", { name: "빼고 적용" }).click();
    await expect(box).toHaveCount(0); await expect(chip).toContainText("2문항");
    await page.reload(); await expect(chip).toContainText("2문항");
  });
});
