// 생기부 진단 끝에서 끝까지(총괄 msg_31176ba7d5f3 (1)): 손으로 셈한 가상 근거 하나를 반영 학기 4가지(1-2·2-1·2-2·3-1 = 단계 A·B·C·ALL)로
//   진단 작업(가짜 AI)까지 돌리고, 저장 값 · 결과 요약 · 진단 결과표 2종(학부모용·선생님용) · 점수 근거 탭(admSciBasis)이
//   손 계산과 같은지, 영역 합 = 총점인지 본다. 기대 값은 lib 계산을 부르지 않고 숫자로 적는다(계산이 바뀌면 여기서 걸림).
// 손 계산과 가상 근거는 wadmission/stage_hand.ts(화면 시험 admission_stagecalc.spec.ts 와 같이 씀).
// 자료는 모두 지어낸 가상 자료. AI 는 가짜 응답(밖으로 나가지 않음). 로컬 Postgres(db_reset 후).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { FAKE_KEY, serveStorage } from "./fake_storage.ts";
import { AREA, AREA_REM, BEST, BEST_BAND, HAND, ITEM, type Stage, STAGES, TERM, TOTAL } from "./wadmission/stage_hand.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8096), STORE_PORT = testPort("WHUB_TEST_STORE_PORT", 8097);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const store = serveStorage(STORE_PORT);
Deno.env.set("SUPABASE_URL", store.url);
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", FAKE_KEY);
const jwks = serveJwks(JWKS_PORT);

// 가짜 AI: 영역 1·2·3·관문 지시문마다 근거를 넷으로 나눠 돌려준다(합치면 HAND). 조언은 지어낸 문장
const keys = Object.keys(HAND), part = (i: number) => Object.fromEntries(keys.filter((_, k) => k % 4 === i).map((k) => [k, (HAND as Record<string, unknown>)[k]]));
let HOOK: ((text: string, body: J) => Response | null) | null = null;
const real = globalThis.fetch;
globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
  const url = String(u);
  if (!url.startsWith("https://generativelanguage.googleapis.com/")) return real(u, init);
  const body = JSON.parse(String(init?.body)), text = (body.contents[0].parts as { text?: string }[]).map((p) => p.text ?? "").join("");
  if (HOOK) { const r = HOOK(text, body); if (r) return r; }
  const kind = text.match(/<<(A1|A2|A3|GATE)>>/)?.[1] ?? (text.startsWith("ADVICE") ? "advice" : "?");
  const out = kind === "advice"
    ? JSON.stringify({ summary: "가상 요약", itemAdvice: [], plan: [{ id: 1, what: "가상 할 일", how: "가상 방법" }], finalChecks: ["가상 점검"], penaltyWarnings: ["가상 주의"] })
    : JSON.stringify(part({ A1: 0, A2: 1, A3: 2, GATE: 3 }[kind as "A1"] ?? 0));
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: out }] } }] }));
}) as typeof fetch;
const { handle } = await import("../../supabase/functions/api/handler.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => {
  const r = await call({ action: "login", credential: await googleToken({ email, name: email }) });
  eq(r.status, 200, `로그인 ${email}: ${JSON.stringify(r.json)}`);
  return r.json.token as string;
};
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {}, S: J = {}, D: Record<string, number> = {};
const W = (who: string, action: string, b: J = {}) => call({ action, token: T[who], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }, m = "") => { eq(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
async function waitJob(id: string): Promise<J> {
  for (let i = 0; i < 200; i++) {
    const j = ok200(await W("vw", "admJobGet", { job_id: id })).job;
    if (j.status === "done" || j.status === "failed") return j;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("작업이 끝나지 않음");
}
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const rows: string[] = [];

Deno.test({ name: "준비: 입시 영역 켜기(시험 DB 만)·계정(열람·관리)·가상 학생 하나·반영 학기 넷의 생기부 글자·AI 키·지시문", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const cs = (await call({ action: "me", token: T.owner })).json.centers as J[];
  const ca = cs.filter((c) => c.workspace_id === "weiz")[0]?.id;
  ok(ca, "시험 DB 의 센터");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`;
  for (const [u, role] of [["vw", "viewer"], ["ad", "admin"]]) {
    await login(`calc-${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `calc-${u}@test.kr`, status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", role, center_ids: null }] }), u);
    T[u] = await login(`calc-${u}@test.kr`);
  }
  S.sid = ok200(await W("owner", "studentSave", { name: "가상셈가", center_id: ca, school_name: "가상셈중학교" })).id;
  ok200(await W("owner", "studentTrackSave", { student_id: S.sid, school_year: 2028 }));
  for (const st of STAGES) {
    const [f] = await sql`insert into admission.record_files (student_id, stage, storage_path, file_name, parsed_text)
      values (${S.sid}, ${st}, ${`${S.sid}/calc-${st}.pdf`}, ${`가상 ${TERM[st]}.pdf`}, ${`가상 생기부 글자(${TERM[st]}까지) 가상셈가 가상셈중`}) returning id::int as id`;
    S[st] = f.id;
  }
  await sql`insert into core.settings (key, value) values ('gemini_key', '"calc-test-key"'::jsonb), ('gemini_model', '"calc-test-model"'::jsonb)
    on conflict (key) do update set value = excluded.value`;
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission'`;
  // 지원 구간 손 계산은 처음 값(310 · 290 · 270 · 250) 기준 — 앞 시험(admission_bulk_test)이 바꿔 둔 목표 · 구간을 지운다(CI 는 DB 를 이어 씀)
  await sql`delete from core.settings where key = 'admission_scoring'`;
  const txt: J = { common: "공통 지시문", area1: "<<A1>>", area2: "<<A2>>", area3: "<<A3>>", gate: "<<GATE>>", advice: "ADVICE {{PLAN}} 값={{PAYLOAD}}" };
  for (const k of Object.keys(txt)) await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', ${k}, 1, ${txt[k]})`;
}});

for (const st of STAGES) {
  Deno.test({ name: `반영 학기 ${TERM[st]}(단계 ${st}): 진단 → 저장 총점·영역·30항목 = 손 계산 · 영역 합 = 총점`, ...opts, fn: async () => {
    const j = await waitJob(ok200(await W("ad", "admDiagStart", { record_file_id: S[st] })).job_id);
    eq(j.status, "done", JSON.stringify(j));
    const [d] = await sql`select id::int as id, total::float8 as total, stage, engine, scores_json from admission.diagnoses where record_file_id = ${S[st]} and status = 'active'`;
    D[st] = d.id;
    const got = Object.fromEntries((d.scores_json.items as J[]).map((i) => [i.no, i.current]));
    eq([d.engine, d.stage, (d.scores_json.items as J[]).length], ["record", st, 30]);
    eq(got, Object.fromEntries(Object.entries(ITEM[st]).map(([k, v]) => [Number(k), v])), "30항목 = 손 계산");
    eq([d.scores_json.areaCurrent, d.total, d.scores_json.currentTotal], [AREA[st], TOTAL[st], TOTAL[st]], "영역·총점 = 손 계산");
    eq(sum(d.scores_json.areaCurrent), d.total, "영역 합 = 총점");
    eq([d.scores_json.bestCaseTotal, d.scores_json.bestCaseBand], [BEST[st], BEST_BAND[st]], "남은 학기 최대 도달 · 지원 구간 = 손 계산");
    eq(sum(Object.values(got) as number[]), d.total, "30항목 합 = 총점");
  }});

  Deno.test({ name: `반영 학기 ${TERM[st]}(단계 ${st}): 결과 요약 · 학부모용 · 선생님용 · 점수 근거 탭이 모두 나오고 같은 점수`, ...opts, fn: async () => {
    const g = ok200(await W("vw", "admDiagGet", { diagnosis_id: D[st] })).diagnosis;
    eq([g.total, g.stage, g.scores.areaCurrent], [TOTAL[st], st, AREA[st]], "결과 요약");
    const par = ok200(await W("vw", "admReport", { diagnosis_id: D[st], mode: "parent" }));
    const tea = ok200(await W("vw", "admReport", { diagnosis_id: D[st], mode: "teacher" }));
    for (const u of ["vw", "ad", "owner"]) eq((await W(u, "admReport", { diagnosis_id: D[st], mode: "admin" })).status, 410, `없앤 관리자용: ${u}`);
    for (const [k, r] of [["학부모용", par], ["선생님용", tea]] as [string, J][]) {
      eq([r.diagnosis.stage, r.report.scores.currentTotal, r.report.scores.areaCurrent], [st, TOTAL[st], AREA[st]], `${k} 점수`);
      eq([r.report.scores.bestCaseTotal, r.report.scores.areaRemaining, r.report.scores.bestCaseBand], [BEST[st], AREA_REM[st], BEST_BAND[st]], `${k} 남은 학기 최대`);
    }
    eq([par.report.items, tea.report.items.length], [null, 30], "학부모용은 30항목 없음 · 선생님용 30항목");
    const vb = ok200(await W("vw", "admSciBasis", { student_id: S.sid, diagnosis_id: D[st] })).basis;
    eq([vb.cards.length, vb.cards.some((c: J) => "score" in c || "max" in c)], [30, false], "점수 근거(열람): 점수 · 배점 없는 30카드");
    const b = ok200(await W("ad", "admSciBasis", { student_id: S.sid, diagnosis_id: D[st] })).basis;
    const cardSum = (a: number, z: number) => sum((b.cards as J[]).slice(a, z).map((c) => c.score));
    eq([b.stage, b.total, b.recomputed, b.cards.length], [st, TOTAL[st], false, 30], "점수 근거: 저장 점수로 30카드");
    eq([cardSum(0, 12), cardSum(12, 18), cardSum(18, 30)], AREA[st], "점수 근거 카드 영역 합 = 손 계산");
    ok(b.report.includes(`**학업역량 (210점 만점)**: ${AREA[st][0]} 점`) && b.report.includes(`**진로적합성 (75점 만점)**: ${AREA[st][1]} 점`)
      && b.report.includes(`**인성 (115점 만점)**: ${AREA[st][2]} 점`) && b.report.includes(`${TOTAL[st]} 점 / 400점 만점`), `점수 근거 글: ${b.report.slice(0, 300)}`);
    rows.push(`| ${TERM[st]}(${st}) | ${AREA[st].join(" · ")} = ${TOTAL[st]} | ${g.scores.areaCurrent.join(" · ")} = ${g.total} | ${par.report.scores.currentTotal} | ${tea.report.scores.currentTotal} | ${cardSum(0, 12)} · ${cardSum(12, 18)} · ${cardSum(18, 30)} |`);
  }});
}

Deno.test({ name: "손 계산 · 서버 값 표 출력", ...opts, fn: () => {
  console.log(["[반영 학기별 점수]", "| 반영 학기 | 손 계산(영역 1·2·3 = 총점) | 결과 요약 | 학부모용 총점 | 선생님용 총점 | 점수 근거 카드 영역 합 |", "|---|---|---|---|---|---|", ...rows].join("\n"));
  eq(rows.length, 4);
}});

Deno.test({ name: "되살린 채점(옛 과학고 원본): 환각 금지 규칙 · 최대 출력 · 안전 필터 끔 · 안 된 영역만 다시 · 고른 학기 뒤 기록 빼기 · 영역별 총평 · 산정 근거", ...opts, fn: async () => {
  for (const [k, v] of [["guard", "<<GUARD>> 가상 규칙"], ["sci_report", "<<REPORT>> 가상 총평 지시"]]) await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('weiz', 'admission', ${k}, 1, ${v})`;
  const seen: { k: string; text: string; body: J }[] = [], say = (o: unknown) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof o === "string" ? o : JSON.stringify(o) }] } }] }));
  const got = { ...HAND, totalAwardsExtracted: ["가상상 하나", "가상상 둘", "가상상 뒤"], mathGrades: ["2-1학기 A", "2-2학기 A"], sciGrades: ["2-2학기 A"],
    allGrades: [{ term: "1-2", subject: "국어", grade: "A" }, { term: "2-1", subject: "수학", grade: "A" }, { term: "2-2", subject: "수학", grade: "A" }, { term: "2-2", subject: "과학", grade: "A" }] } as J;
  HOOK = (text, body) => {
    const k = text.match(/<<(A1|A2|A3|GATE|REPORT)>>/)?.[1] ?? "advice", nth = seen.filter((x) => x.k === k).length;
    seen.push({ k, text, body });
    if (k === "advice") return null;
    if (k === "REPORT") return nth ? say({ overallReport: "학업역량 영역에서는 가상 감점입니다. (+3점) [종합 총평] 가상 결론입니다." }) : new Response("{}", { status: 500 });
    if (k === "A2" && !nth) return say("{ 깨진 답");
    return say(k === "A1" ? { ...got, itemTerms: { totalAwardsExtracted: ["1-1", "2-1", "2-2"] } } : k === "GATE" ? { allGrades: got.allGrades } : k === "A3" ? { volunteerHoursExtracted: [30, 30], volunteerHoursByYear: { 1: 30, 2: 30 } } : {});
  };
  const run = async (st: Stage) => { const j = await waitJob(ok200(await W("ad", "admDiagStart", { record_file_id: S[st], redo: true })).job_id); eq([j.status, j.message], ["done", "진단을 마쳤습니다."], JSON.stringify(j)); return j.result.diagnosis_id as number; };
  const id = await run("B");
  eq(["A1", "A2", "A3", "GATE", "REPORT", "advice"].map((k) => seen.filter((x) => x.k === k).length), [1, 2, 1, 1, 2, 1], "안 된 영역(A2)과 총평만 한 번 더");
  for (const x of seen.filter((y) => y.k !== "advice")) {
    eq([x.body.generationConfig.maxOutputTokens, x.body.generationConfig.temperature, x.body.safetySettings.length, x.body.safetySettings[0].threshold], [65536, 0, 4, "BLOCK_NONE"], x.k);
    eq(x.text.includes("<<GUARD>>"), /^A/.test(x.k), `규칙은 영역 1·2·3 에만: ${x.k}`);
  }
  ok(seen.find((x) => x.k === "A1")!.text.indexOf("공통 지시문") < seen.find((x) => x.k === "A1")!.text.indexOf("<<GUARD>>"), "공통 지시문 뒤");
  const rep = seen.find((x) => x.k === "REPORT")!.text;
  ok(rep.startsWith("공통 지시문") && rep.includes("가상상 둘") && !rep.includes("가상상 뒤") && !rep.includes("itemTerms") && !rep.includes("allGrades") && !rep.includes("가상 생기부 글자"), "총평에는 고른 학기 안의 근거만 · 생기부 글은 보내지 않음");
  const [d] = await sql`select total::float8 as total, missing_terms, extracted_json->'totalAwardsExtracted' as a, scores_json->'items' as items from admission.diagnoses where id = ${id}`;
  eq([(d.items as J[]).find((i) => i.no === 5)!.current, d.a.length, d.missing_terms], [4, 3, true], "수상 둘만 셈 · 뽑은 것은 그대로 저장");
  for (const mode of ["parent", "teacher"]) {
    const r = ok200(await W("vw", "admReport", { diagnosis_id: id, mode }));
    eq([r.diagnosis.no_terms, "basis" in r.report], [["2-1 과학"], false], mode);
    ok(!JSON.stringify(r).includes("가상상 하나"), `${mode}: 생기부에서 뽑은 문장은 결과표 응답에 없음`);
    ok(r.report.overall.includes("[종합 총평]"), mode);
    ok(!r.report.overall.includes("(+3점)"), "학부모용 · 선생님용 총평에는 점수 표시 없음");
  }
  const vb = ok200(await W("vw", "admSciBasis", { student_id: S.sid, diagnosis_id: id })).basis;
  eq([vb.cards.length, vb.cards[4], vb.report.includes("(+3점)")], [30, { title: "5. 학기당 수상 실적", quote: ["가상상 하나", "가상상 둘"] }, false], "관리 권한이 없으면 제목과 찾은 내용만");
  const b = ok200(await W("ad", "admSciBasis", { student_id: S.sid, diagnosis_id: id })).basis;
  // 결과표에서 뺀 산정 근거는 여기서 본다: 30개 항목마다 탐색 범위 · 생기부 문장 · 점수 · 배점 · 채점 기준(관리 권한만)
  eq([b.cards.length, b.cards.every((c: J) => c.range && c.title), b.cards[4].quote, b.cards[4].range], [30, true, ["가상상 하나", "가상상 둘"], "수상경력 표 전체 (1, 2, 3학년 총 3개 학년)"]);
  ok(b.cards.every((c: J) => "score" in c && "max" in c && c.desc && c.range), "관리 = 점수 · 배점 · 채점 기준");
  ok(b.report.includes("영역별 총평") && b.missing.length === 1 && b.missing[0].startsWith("적힌 학기를 알 수 없는 기록"), JSON.stringify(b.missing));
  ok(!seen.find((x) => x.k === "A1")!.text.includes("쓰였습니다") && seen.find((x) => x.k === "A3")!.text.includes("attendanceByYear"), "학기 표시를 청함");
  const vol = async (n: number) => { const [v] = await sql`select extracted_json->'volunteerHoursByYear' as y, scores_json->'items' as items from admission.diagnoses where id = ${n}`; return [v.y, (v.items as J[]).find((i) => i.no === 26)!.current]; };
  ok(!rep.includes("volunteerHoursByYear") && seen.find((x) => x.k === "A3")!.text.includes("volunteerHoursByYear"), "봉사활동 시간을 학년별로 청함 · 총평에 보내는 것은 그대로");
  eq(await vol(id), [{ 1: 30, 2: 30 }, 5], "2-1까지: 봉사활동은 1학년 것만");
  seen.length = 0; eq(await vol(await run("ALL")), [{ 1: 30, 2: 30 }, 10], "3-1까지: 두 해가 같은 30시간이어도 해마다 더함"); ok(seen.find((x) => x.k === "A3")!.text.includes("volunteerHoursByYear"), "3-1까지에서도 청함");
  ok(!seen.find((x) => x.k === "A1")!.text.includes("itemTerms"), "3-1까지는 거를 것이 없어 표시를 청하지 않음");
  // 총평이 두 번 다 안 되어도 진단 · 조언은 남고 까닭을 알린다
  const before = HOOK; HOOK = (t, x) => (t.includes("<<REPORT>>") ? new Response("{}", { status: 500 }) : before!(t, x));
  const j = await waitJob(ok200(await W("ad", "admDiagStart", { record_file_id: S.C, redo: true })).job_id);
  ok(j.status === "done" && j.message.includes("영역별 총평은 만들지 못했습니다"), j.message);
  // 조언 다시 만들기로 총평을 채운다
  HOOK = before; seen.length = 0; seen.push({ k: "REPORT", text: "", body: {} });
  const k = await waitJob(ok200(await W("ad", "admAdviceRedo", { diagnosis_id: j.result.diagnosis_id })).job_id);
  const [z] = await sql`select report_md from admission.diagnoses where id = ${j.result.diagnosis_id}`;
  ok(k.status === "done" && String(z.report_md).includes("[종합 총평]"), k.message);
  HOOK = null;
}});

Deno.test({ name: "정리: 이 파일이 만든 진단·생기부 줄·지시문·키 지우기 · 영역 다시 끄기 · 연결 닫기", ...opts, fn: async () => {
  await sql`delete from admission.diagnoses where student_id = ${S.sid}`;
  await sql`delete from admission.record_files where student_id = ${S.sid}`;
  await sql`delete from ai.prompts where workspace_id = 'weiz' and area = 'admission'`;
  await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'admission'`;
  await sql.end(); jwks.shutdown(); await store.close();
}});
