// 입시 › 자소서을(를) 셋째 길로 걸음(목록 94번): 화면을 열어 둔 사이 다른 선생님(또는 학생)이 줄을 넣거나 빼거나 같은 줄을 고친 뒤, 이어 치거나 누름.
//   값이 누른 그 줄에 들어가는지 · 다른 분 값을 말없이 덮지 않는지 · 까닭을 알리는지를 화면과 DB 로 본다. '다른 분'은 서버에 바로 보낸 저장이다. 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 15_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_third_essay");
const A = "가상자소갑", B = "가상자소을", Q = "가상 문항", T = "가상 표시할 문장입니다.", IQ = [1, 2].map((i) => `📝 Q${i}. [가상 대분류 - 가상 중분류] 가상 소제목 ${i}`);
const WS = { weiz: { name: "작업공간 A", s: "가상자소과학고", o: "가상둘과학고" }, yonsei: { name: "작업공간 B", s: "가상자소외고", o: "가상둘외고" } } as const;
type Ws = keyof typeof WS;
const BOTH = Object.keys(WS) as Ws[];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

let tk = "";
const call = (ws: Ws, a: string, b: J = {}) => apiCall(S.rq, a, b, tk, ws), tid = (ws: Ws, n: string) => S[`${ws} ${n}`] as number, sid = (ws: Ws, n: string) => S[`${ws} ${n} 학생`] as string;
const qs = [{ label: Q, content: "가상 내용", limit_chars: 20, details: [] }];
test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  await db`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  const rq = S.rq = await rqNew.newContext(); tk = await token(rq, OWNER, "원장");
  for (const ws of BOTH) {
    await db`insert into ai.prompts (workspace_id, area, key, version, content) values (${ws}, 'admission', 'essay_help', 1000, '가상 지시문')`;
    await call(ws, "admEssaySchoolSave", { school_name: WS[ws].s, school_year: null, include_spaces: true, questions: qs });
    for (const n of [A, B]) {
      const id = S[`${ws} ${n} 학생`] = (await call(ws, "studentSave", { name: n, school_name: "가상중학교" })).id;
      await call(ws, "studentTrackSave", { student_id: id, school_year: 2028 });
      const r = ((await call(ws, "admList")).rows as J[]).find((x) => x.student_id === id)!; S[`${ws} ${n}`] = r.track_id;
      await call(ws, "admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: WS[ws].s });
    }
  }
});
test.beforeEach(async () => {
  for (const t of ["annotations", "essays", "ai_results", "interview_answers", "interviews"]) await db`delete from admission.${db(t)}`;
  await db`update admission.profiles set essay_teacher_lock = false, essay_status = '작성중'`;
  for (const ws of BOTH) for (const n of [A, B]) {
    for (const k of [1, 2]) await db`insert into admission.essays (track_id, school_name, question_label, content, writer, saved_at) values (${tid(ws, n)}, ${WS[ws].s}, ${Q}, ${`${n} ${k}째 글. ${T}`}, '학생', now() - ${`${10 - k} minutes`}::interval)`;
    for (const k of ["ps", "record"]) await db`insert into admission.interviews (track_id, kind, questions_json, base_version, model, created_by) values (${tid(ws, n)}, ${k}, ${db.json(IQ.map((_, i) => ({ qNum: String(i + 1), mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: `가상 소제목 ${i + 1}`, mainQuestion: `${k} 가상 질문 ${i + 1}`, intention: "가상 의도", tailQuestions: [] })) as never)}, '가상', 'test-model', ${OWNER})`;
  }
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });

const at = (ws: Ws, n: string) => `#/${ws}/essay/${sid(ws, n)}/${tid(ws, n)}`, go = (p: Page, h: string) => p.evaluate((x) => { location.hash = x; }, h);
const head = (p: Page) => p.locator(".head"), toasts = (p: Page) => p.locator("#toasts"), late = (p: Page) => p.waitForTimeout(1200), body = (p: Page) => p.getByRole("textbox", { name: "자소서 글" });
const last = (n: string) => `${n} 2째 글. ${T}`;

async function openEssay(p: Page, ws: Ws, n: string): Promise<void> { await openAs(p, OWNER, `/${at(ws, n)}`, 60_000); await expect(head(p)).toContainText(n); await expect(body(p)).toHaveValue(last(n)); }
/** 학생이 링크로 한 저장 */
async function stuWrote(ws: Ws, n: string, content: string): Promise<void> {
  const link = (await call(ws, "admLink", { track_id: tid(ws, n) })).token, post = async (action: string, b: J = {}) => { const j = await (await S.rq.post(API, { data: { action, link, ...b } })).json() as J; if (j.ok === false) throw new Error(`${action}: ${j.error}`); return j; };
  await post("stuEssaySave", { base: (await post("stuEssayGet")).base, items: [{ school: WS[ws].s, label: Q, content }] });
}
const text = async (ws: Ws, n: string) => (await db`select content from admission.essays where track_id = ${tid(ws, n)} order by id desc limit 1`)[0].content as string;
const save = async (p: Page) => { await head(p).getByRole("button", { name: "저장", exact: true }).click(); await p.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장", exact: true }).click(); };
const note = (ws: Ws, n: string, quote: string, memo: string) => call(ws, "admAnnotSave", { track_id: tid(ws, n), school: WS[ws].s, label: Q, quote, occurrence: 0, color: "red", memo, req: crypto.randomUUID() });
const memos = async (ws: Ws, n: string) => (await db`select memo from admission.annotations where track_id = ${tid(ws, n)} order by id`).map((x) => x.memo), li = (p: Page, t: string) => p.locator(".ps-alist li").filter({ hasText: t });
const edit = (p: Page) => p.getByRole("dialog").filter({ has: p.locator("textarea") });

for (const ws of BOTH) {
  const W = WS[ws];

  test(`${W.name} 학생이 링크로 먼저 저장한 뒤 내가 저장함: 덮지 않고 먼저 묻고, [취소]면 학생 글이 최신본`, async ({ page: p }) => {
    await openEssay(p, ws, A); await body(p).fill("선생님이 친 가상 글"); await stuWrote(ws, A, "학생이 먼저 쓴 가상 글"); await save(p); const q = p.getByRole("dialog", { name: "다른 분이 먼저 저장했습니다" }); await expect(q).toContainText("학생"); await shot(p, `${ws}_1_학생먼저`);
    expect(await text(ws, A), "묻는 동안").toBe("학생이 먼저 쓴 가상 글"); await q.getByRole("button", { name: "취소" }).click(); await late(p); expect(await text(ws, A)).toBe("학생이 먼저 쓴 가상 글"); await expect(body(p), "내가 친 글은 화면에 남음").toHaveValue("선생님이 친 가상 글"); expect(await text(ws, B)).toBe(last(B));
  });

  test(`${W.name} 다른 분이 메모를 달아 먼저 잠근 뒤 내가 메모를 달아 [못 고치게 하기]: 다른 분 메모가 남고, 내 메모는 들어가지 않았다고 알림`, async ({ page: p }) => {
    await openEssay(p, ws, A); await head(p).getByRole("button", { name: "학생이 못 고치게 하기" }).click(); const d = p.getByRole("dialog", { name: "학생이 못 고치게 하기" }); await call(ws, "admEssayLock", { track_id: tid(ws, A), lock: true, note: "다른 분 가상 메모" });
    await d.locator("textarea").fill("내가 쓴 가상 메모"); await d.getByRole("button", { name: "못 고치게 하기", exact: true }).click(); await late(p); await shot(p, `${ws}_2_잠금메모`);
    const g = await db`select * from admission.profiles where track_id = ${tid(ws, A)}`; expect(JSON.stringify(g[0])).toContain("다른 분 가상 메모"); expect(JSON.stringify(g[0])).not.toContain("내가 쓴 가상 메모"); await expect(d, "내 메모가 들어가지 않았다는 말").toContainText("여기 쓴 메모는 들어가지 않았습니다"); await expect(d.locator("textarea"), "쓴 메모는 창에 남음").toHaveValue("내가 쓴 가상 메모");
  });

  test(`${W.name} 같은 첨삭을 다른 분이 먼저 고침 → 내가 고쳐 저장: 덮지 않고 까닭 · 쓴 글은 창에 남음`, async ({ page: p }) => {
    const a = await note(ws, A, "가상 표시할", "처음 가상 메모"); await openEssay(p, ws, A); await p.getByRole("tab", { name: /^문장 표시/ }).click(); await li(p, "처음 가상 메모").getByRole("button", { name: "고치기", exact: true }).click(); await expect(edit(p)).toBeVisible();
    const g = (await db`select to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at from admission.annotations where id = ${a.id}`)[0].at; await call(ws, "admAnnotSave", { track_id: tid(ws, A), id: a.id, base_at: g, color: "blue", memo: "다른 분이 고친 가상 메모" });
    await edit(p).locator("textarea").fill("내가 고친 가상 메모"); await edit(p).getByRole("button", { name: "저장", exact: true }).click(); await late(p); await shot(p, `${ws}_3_첨삭_같은것`); expect(await memos(ws, A)).toEqual(["다른 분이 고친 가상 메모"]); await expect(edit(p)).toContainText(/다른|먼저|그사이/); await expect(edit(p).locator("textarea")).toHaveValue("내가 고친 가상 메모");
  });

  test(`${W.name} 앞 문장에 다른 분의 첨삭이 끼어든 뒤 뒤 첨삭을 고치고 지움: 누른 그 첨삭만`, async ({ page: p }) => {
    await note(ws, A, "표시할", "내 첫 가상 메모"); await note(ws, A, "문장입니다", "내 둘째 가상 메모"); await openEssay(p, ws, A); await p.getByRole("tab", { name: /^문장 표시/ }).click(); await expect(li(p, "내 둘째")).toHaveCount(1); await note(ws, A, `${A} 2째`, "끼어든 가상 메모");
    await li(p, "내 첫").getByRole("button", { name: "고치기", exact: true }).click(); await edit(p).locator("textarea").fill("내 첫 것을 고친 가상 메모"); await edit(p).getByRole("button", { name: "저장", exact: true }).click(); await expect(li(p, "끼어든")).toHaveCount(1);
    await li(p, "내 둘째").getByRole("button", { name: "삭제", exact: true }).click(); await p.getByRole("dialog", { name: "첨삭 삭제" }).getByRole("button", { name: "삭제", exact: true }).click(); await expect(li(p, "내 둘째")).toHaveCount(0); await shot(p, `${ws}_4_첨삭_끼어듦`); expect(await memos(ws, A)).toEqual(["내 첫 것을 고친 가상 메모", "끼어든 가상 메모"]);
  });

  test(`${W.name} 글을 치는 사이 다른 분이 지원학교를 바꿈 → 저장: 바뀐 학교의 칸에 들어가지 않고, 친 글이 화면에 남음`, async ({ page: p }) => {
    await call(ws, "admEssaySchoolSave", { school_name: W.o, school_year: null, include_spaces: true, questions: [{ label: "가상 다른 문항", content: "가상 내용", limit_chars: 100, details: [] }] }).catch(() => null); // 앞 시험이 넣었으면 그대로
    const set = async (s: string) => { const r = ((await call(ws, "admList")).rows as J[]).find((x) => x.track_id === tid(ws, A))!; await call(ws, "admProfileSave", { track_id: r.track_id, ver: r.ver, track_ver: r.track_ver, target_school: s }); };
    await openEssay(p, ws, A); await body(p).fill("앞 학교에 치던 가상 글"); await set(W.o);
    try { await save(p); await late(p); await shot(p, `${ws}_5_지원학교`); const r = await db`select school_name as s, content as c from admission.essays where track_id = ${tid(ws, A)} order by id`; expect(r.filter((x) => x.s === W.o), "바뀐 학교의 글").toHaveLength(0);
      const seen = await p.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll("textarea")].map((t) => t.value)].join("\n")); expect(seen.includes("앞 학교에 치던 가상 글") || r.at(-1)!.c === "앞 학교에 치던 가상 글", "친 글이 화면이나 DB 에 있음").toBe(true); await expect(toasts(p), "어디에 저장됐는지 알림").toContainText(`쓰던 글은 [${W.s}]`); } finally { await set(W.s); }
  });

  test(`${W.name} 문항 설정: 다른 학교 줄이 끼어든 뒤 그 아래 줄을 고침 · 같은 줄을 다른 분이 먼저 고침`, async ({ page: p }) => {
    const mk = (school_name: string, label: string, x: J = {}) => call(ws, "admEssaySchoolSave", { school_name, school_year: null, include_spaces: true, questions: [{ label, content: "가상 내용", limit_chars: 100, details: [] }], ...x }), now = async () => (await db`select s.school_name as n, q.label as l from admission.essay_schools s join admission.essay_questions q on q.school_id = s.id where s.workspace_id = ${ws} and s.school_name like '가상설정%' order by 1`).map((x) => `${x.n} ${x.l}`);
    await db`delete from admission.essay_schools where school_name like '가상설정%'`; await mk("가상설정나고", "나 문항"); await openAs(p, OWNER, `/#/${ws}/essay/settings`, 60_000); const fix = p.getByRole("button", { name: /^가상설정나고.*고치기$/ }), d = p.getByRole("dialog", { name: "자소서 문항 고치기" }), put = async (t: string) => { await d.getByLabel("1번 문항 이름", { exact: true }).fill(t); await d.getByRole("button", { name: "자소서 문항 저장" }).click(); const c = p.getByRole("dialog", { name: "문항 이름 확인" }); await c.waitFor({ timeout: 3000 }).catch(() => {}); if (await c.count()) await c.getByRole("button").last().click(); };
    await expect(fix).toBeVisible(); await mk("가상설정가고", "가 문항"); await fix.click(); await put("내가 고친 나 문항"); await expect(d).toHaveCount(0); expect(await now()).toEqual(["가상설정가고 가 문항", "가상설정나고 내가 고친 나 문항"]);
    await fix.click(); await expect(d.getByLabel("1번 문항 이름", { exact: true })).toHaveValue("내가 고친 나 문항"); await db`update admission.essay_questions set label = '다른 분 나 문항' where label = '내가 고친 나 문항'`; await db`update admission.essay_schools set ver = ver + 1 where school_name = '가상설정나고'`;
    await put("내가 또 고친 문항"); await late(p); await shot(p, `${ws}_6_문항설정`); expect(await now()).toEqual(["가상설정가고 가 문항", "가상설정나고 다른 분 나 문항"]); await expect(p.locator("body")).toContainText(/다른 분|먼저 고쳤|그사이/);
  });
}

// ── 학생 링크를 두 기기에서 연 학생 ──
for (const ws of BOTH) test(`${WS[ws].name} 학생 메모: 다른 기기에서 먼저 저장한 메모를 모르고 여기서 저장함: 묻지 않고 덮지 않음`, async ({ page: p }) => {
  const link = (await call(ws, "admLink", { track_id: tid(ws, A) })).token, memo = async () => (await db`select student_memo as m from admission.profiles where track_id = ${tid(ws, A)}`)[0].m as string; await db`update admission.profiles set student_memo = '처음 가상 메모' where track_id = ${tid(ws, A)}`;
  await prepare(p); await p.goto(`/?student=${link}`); await p.getByRole("button", { name: "본인 자소서 쓰기" }).click(); const m = p.getByLabel("학생 메모 글"); await expect(m).toHaveValue("처음 가상 메모");
  const j = await (await S.rq.post(API, { data: { action: "stuMemoSave", link, memo: "휴대폰에서 길게 쓴 가상 메모" } })).json() as J; expect(j.ok).toBe(true); await m.fill("컴퓨터에서 쓴 가상 메모"); await p.getByRole("button", { name: "메모 저장" }).click(); await late(p); await shot(p, `${ws}_7_학생메모`);
  expect(await memo(), "먼저 저장한 메모가 남음").toContain("휴대폰에서 길게 쓴"); await expect(m, "여기서 쓴 글은 칸에 남음").toHaveValue("컴퓨터에서 쓴 가상 메모");
});

for (const ws of BOTH) {
  const W = WS[ws], stu = async (p: Page) => { const link = (await call(ws, "admLink", { track_id: tid(ws, A) })).token; await prepare(p); await p.goto(`/?student=${link}`); await p.getByRole("button", { name: "본인 자소서 쓰기" }).click(); await expect(body(p)).toHaveValue(last(A)); };

  test(`${W.name} 160 다른 분이 먼저 다시 고치게 한 학생을 나도 [다시 고치게 하기]: 오류로 막히지 않고 이미 그렇다고 알림 · 다른 학생의 잠금은 그대로`, async ({ page: p }) => {
    for (const n of [A, B]) await call(ws, "admEssayLock", { track_id: tid(ws, n), lock: true, note: "가상 메모" });
    try {
      await openEssay(p, ws, A); const un = head(p).getByRole("button", { name: "다시 고치게 하기" }); await expect(un).toBeVisible(); await call(ws, "admEssayLock", { track_id: tid(ws, A), lock: false }); await un.click(); await p.getByRole("dialog", { name: "다시 고치게 하기" }).getByRole("button", { name: "다시 고치게 하기" }).click();
      await expect(toasts(p)).toContainText("이미 학생이 고칠 수 있는"); await late(p); await shot(p, `${ws}_8_먼저풂`); await expect(head(p).getByRole("button", { name: "학생이 못 고치게 하기" })).toBeVisible();
      expect((await db`select track_id::int as t from admission.profiles where essay_teacher_lock and track_id in ${db([tid(ws, A), tid(ws, B)])}`).map((x) => x.t)).toEqual([tid(ws, B)]);
    } finally { for (const n of [A, B]) await call(ws, "admEssayLock", { track_id: tid(ws, n), lock: false }); }
  });

  test(`${W.name} 199 학생이 화면을 연 사이 선생님이 글을 고쳐 저장함 → 학생이 고치지 않고 최종 제출: 제출하지 않고 고친 글을 보여 줌 · 읽고 다시 누르면 제출`, async ({ page: p }) => {
    await stu(p); await call(ws, "admEssaySave", { track_id: tid(ws, A), base: (await db`select max(id)::int as m from admission.essays where track_id = ${tid(ws, A)}`)[0].m, items: [{ school: W.s, label: Q, content: "선생님이 그사이 고친 가상 글" }] });
    const put = async () => { await p.getByRole("button", { name: "모든 문항을 최종본으로 제출하기" }).click(); await p.getByRole("dialog", { name: "최종 제출 — 1차 경고" }).getByRole("button", { name: "진행", exact: true }).click(); await p.getByRole("dialog", { name: "최종 제출 — 최종 경고" }).getByRole("button", { name: "최종 제출", exact: true }).click(); };
    const st = async () => (await db`select essay_status as s from admission.profiles where track_id = ${tid(ws, A)}`)[0].s as string;
    await put(); await late(p); await shot(p, `${ws}_9_못본글제출`); expect(await st(), "못 본 글이 최종본이 되지 않음").not.toBe("최종제출"); await expect(toasts(p)).toContainText("제출하지 않았습니다. 이 화면을 연 뒤에 선생님이"); await expect(body(p), "고친 글을 보여 줌").toHaveValue("선생님이 그사이 고친 가상 글");
    await put(); await expect.poll(st).toBe("최종제출"); await late(p); expect(await text(ws, A)).toBe("선생님이 그사이 고친 가상 글"); await expect(toasts(p), "앞의 붉은 알림은 걷힘").not.toContainText("제출하지 않았습니다"); await shot(p, `${ws}_9_다시제출`);
  });
}

// ── 162 AI 도움받기: 내가 편집창을 연 사이 다른 분이 먼저 받기 시작했거나 같은 글로 이미 받음. AI 는 부르지 않는다(가짜 키로 단추만 켜고, 시작하려 하면 작업 수가 늘어 짐) ──
for (const ws of BOTH) for (const first of ["받는 중", "같은 글로 이미 받음"] as const) test(`${WS[ws].name} 162 편집창을 연 사이 다른 분이 먼저 AI 의견을 ${first} → 나도 [AI 의견 받기]: 두 번 받지 않음`, async ({ page: p }) => {
  const s = WS[ws].s, t = String(tid(ws, A)), txt = last(A), model = "가상 모델", say = "다른 분이 먼저 받은 가상 의견";
  await db`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`;
  await db`insert into ai.prompts (workspace_id, area, key, version, content) values (${ws}, 'admission', 'essay_help', 1000, '가상 지시문') on conflict do nothing`;
  const result = async () => (await db`insert into admission.ai_results (track_id, kind, school_name, question_label, body, model, created_by) values (${tid(ws, A)}, 'help', ${s}, ${Q}, ${say}, ${model}, ${OWNER}) returning id::text as id`)[0].id as string;
  const n = async () => (await db`select count(*)::int as n from core.jobs where kind = 'essay_help'`)[0].n as number;
  try {
    await openEssay(p, ws, A); await p.getByRole("tab", { name: /^AI/ }).first().click(); const b = p.getByRole("button", { name: "AI 의견 받기", exact: true }); await expect(b).toBeEnabled();
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`help|${s}|${Q}|${txt}`)))].map((x) => x.toString(16).padStart(2, "0")).join(""), run = first === "받는 중";
    await db`insert into core.jobs (workspace_id, area, kind, target, status, steps, message, result, created_by, started_at, heartbeat_at) values (${ws}, 'admission', 'essay_help', ${db.json({ track_id: t, school: s, label: Q, req: crypto.randomUUID() })}, ${run ? "running" : "done"}, 1, '가상으로 만드는 중', ${db.json({ hash, ...(run ? {} : { ai_result_id: await result() }) })}, ${OWNER}, now(), now())`;
    if (run) await db`delete from core.settings where key = 'gemini_key'`; await b.click(); // 이미 받은 글인지는 서버가 키를 본 다음에 가리므로 그때는 키를 둔다(막히면 AI 까지 가지 않음)
    if (run) {
      await expect(p.locator(".callout").filter({ hasText: "이 창을 닫아도" }), "다른 분이 시작한 것을 이어 봄").toBeVisible(); await shot(p, `${ws}_162_받는중`); expect(await n()).toBe(1);
      const r = await result(); await db`update core.jobs set status = 'done', finished_at = now(), result = ${db.json({ hash, ai_result_id: r })} where kind = 'essay_help'`; await expect(p.getByLabel("AI 의견 받기 결과")).toContainText(say);
    } else {
      const q = p.getByRole("dialog", { name: "같은 글로 이미 받은 결과가 있습니다" }); await expect(q).toBeVisible(); await shot(p, `${ws}_162_이미받음`); await q.getByRole("button", { name: "취소" }).click(); await late(p); expect(await n(), "작업이 늘지 않음").toBe(1);
      await expect(p.getByLabel("AI 의견 받기 결과"), "[취소]면 먼저 받은 결과가 보임").toContainText(say);
    }
  } finally { await db`delete from core.jobs where kind = 'essay_help'`; await db`delete from core.settings where key in ('gemini_key', 'gemini_model')`; await db`delete from ai.prompts where key = 'essay_help' and version = 1000`; }
});
