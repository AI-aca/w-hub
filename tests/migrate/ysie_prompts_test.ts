// 외고·국제고 AI 지시문 4개 옮기기(항목 101, tools/migrate/ysie_prompts.ts) 시험. 로컬 Postgres(db_reset 후, 기본 :5433 — SUPABASE_DB_URL 로 바꿈).
// 옛 원본은 모두 지어낸 것: 옛 코드 파일(표지만 원본과 같은 꼴, 지시문 글은 가상)과 옛 설정 표(시험 DB 서버에 잠깐 만든 다른 데이터베이스 — 끝에 지움).
//   뽑기(이스케이프·CRLF 를 JS 가 만드는 값과 같게) · 표지가 없거나 여럿·${…}·빈 글·옛 설정 없음이면 멈춤 · AI 에게 가는 지시문 부분이 원본과 같음(W-HUB 서버 꼴로) ·
//   넣기 · 다시 돌리기(그대로) · 옛 쪽이 바뀌면 새 판 · 사람이 고친 키는 덮지 않음 · 되돌리기(사람 판 있는 키는 남김) · 작업공간 A 지시문 그대로 ·
//   명령 줄(미리 보기에 글이 안 나옴 · 표지 없으면 멈춤 · 실서버로 보이면 확인 글자 없이 넣지 않음).
//   검수 #148: 조각 뒤 덧붙인 식·주석 속 표지에서 멈춤 · 검수한 판 지문(REVIEWED)과 다르면 멈춤(시험용 지문은 localhost 에만) ·
//   same_as_old_formula 이름 · 사람 판(kept)과 새로 넣을 키가 섞이면 넣지 않고 멈춤.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects, throws } from "node:assert";
import postgres from "postgres";
import { extract, load, preview, undo } from "../../tools/migrate/run.ts";
import job, { blankComments, BY, cookTemplate, KEYS, LIVE_OK, parseCode, type Pins, REVIEWED, sha256Hex, WS_B } from "../../tools/migrate/jobs/ysie_prompts.ts";
import { pinsFor, prepare } from "../../tools/migrate/ysie_prompts.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const SRC_DB = "whub_ysie_prompts_src_test";
const SRC_URL = (() => { const u = new globalThis.URL(URL); u.pathname = `/${SRC_DB}`; return u.toString(); })();
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const REPO = new globalThis.URL("../../", import.meta.url);

// ---- 가상 옛 코드 파일(줄바꿈 CRLF — 원본 파일과 같은 꼴) ----
const LOCK_RAW = String.raw`
[가상 규칙: 지어낸 글]
1. 가상 문장 \`따옴표\` 와 \\n 글자, \u0041 \u{1F600} \x42 \$ 표시.
`;
const REPORT_RAW = String.raw`
[가상 총평 안내]
가상 줄 \\n 금지, 줄 잇기 \
끝.
{
  "overallReport": ""
}
`;
const codeOf = (o: { lock?: string; report?: string; area1Expr?: string; extra?: string } = {}) => [
  "// 가상 옛 서버 코드(시험용)",
  "async function fakeEvaluate(db, student) {",
  "  const [{ data: dCommon }, { data: dArea1 }] = await Promise.all([",
  "    db.from('settings').select('setting_value').eq('setting_key', 'prompt_evaluate_common').single(),",
  "    db.from('settings').select('setting_value').eq('setting_key', 'prompt_evaluate_area1').single(),",
  "  ]);",
  "  const commonSystemInstruction = dCommon ? dCommon.setting_value : '';",
  "  const hallucinationLockRule = `" + (o.lock ?? LOCK_RAW) + "`;",
  o.area1Expr ?? "  const PROMPT_AREA_1 = commonSystemInstruction + \"\\n\" + hallucinationLockRule + (dArea1 ? dArea1.setting_value : '');",
  "  const PROMPT_OVERALL_REPORT = commonSystemInstruction + `" + (o.report ?? REPORT_RAW) + "`;",
  "  const areas = [{ id: 1, prompt: PROMPT_AREA_1 }];",
  "  const a = areas.map((area) => ({ contents: [{ parts: [{ text: area.prompt }, { text: studentUserPrompt }] }] }));",
  "  const r = { contents: [{ parts: [{ text: PROMPT_OVERALL_REPORT }, { text: stage2UserPrompt }] }] };",
  "}",
  "async function fakePdf(db) {",
  "  const { data: pdfPromptData } = await db.from('settings').select('setting_value').eq('setting_key', 'prompt_pdf').single();",
  "  const prompt = pdfPromptData ? pdfPromptData.setting_value : \"가상 기본 글\";",
  "}",
  o.extra ?? "",
].join("\r\n");
const CODE = codeOf();
/** JS 가 템플릿 글자로 만드는 값(시험이 직접 모듈로 불러 견줌) */
async function jsValue(raw: string): Promise<string> {
  const f = await Deno.makeTempFile({ prefix: "whub-ysie-prompts-", suffix: ".mjs" });
  try {
    await Deno.writeTextFile(f, "export default `" + raw.replace(/\n/g, "\r\n") + "`;\n");
    return (await import(new globalThis.URL(`file:///${f.replace(/\\/g, "/").replace(/^\//, "")}`).href)).default;
  } finally {
    await Deno.remove(f).catch(() => {});
  }
}
/** 가상 조각의 지문(시험에서 검수한 판 REVIEWED 대신 넘김) */
const pinOf = async (v: string) => ({ chars: v.length, sha256: await sha256Hex(v) });
const PINS: Pins = { lock: await pinOf(await jsValue(LOCK_RAW)), report: await pinOf(await jsValue(REPORT_RAW)) };
// ---- 가상 옛 설정 ----
const DB = { pdf: "가상 PDF 지시문: 표를 글로 옮겨라.", common: "가상 공통 지시문 첫 줄\n둘째 줄", area1: "\n가상 영역1 지시문 — 성적 칸을 JSON 으로." };
async function setSource(v: Partial<Record<"prompt_pdf" | "prompt_evaluate_common" | "prompt_evaluate_area1" | "prompt_checklist", string>>) {
  const s = postgres(SRC_URL, { prepare: false, max: 1, onnotice: () => {} });
  try {
    await s.unsafe("drop table if exists public.settings; create table public.settings (id uuid primary key default gen_random_uuid(), setting_key text unique, setting_value text, updated_at timestamptz default now())");
    for (const [k, val] of Object.entries(v)) await s`insert into public.settings (setting_key, setting_value) values (${k}, ${val})`;
  } finally {
    await s.end();
  }
}
const FULL = { prompt_pdf: DB.pdf, prompt_evaluate_common: DB.common, prompt_evaluate_area1: DB.area1, prompt_checklist: "가상 체크리스트(이 도구가 옮기지 않음)" };
const prompts = () => sql`select key, version, content, created_by from ai.prompts where workspace_id = ${WS_B} and area = 'admission' order by key, version`;
const ready = async () => { const src = await extract(job, SRC_URL); const p = await prepare(CODE, src.rows, PINS); ok(p.ok, p.missing.join(" / ")); return p; };

Deno.test({ name: "외고 지시문 옮기기(항목 101)", sanitizeResources: false, sanitizeOps: false }, async (t) => {
  await sql.unsafe(`drop database if exists ${SRC_DB}`);
  await sql.unsafe(`create database ${SRC_DB}`);
  try {
    await t.step("뽑기: 두 조각이 JS 가 만드는 값과 같다(CRLF·이스케이프·줄 잇기)", async () => {
      const c = await parseCode(CODE, PINS);
      ok(c.ok, c.missing.join(" / "));
      eq(c.parts!.lock, await jsValue(LOCK_RAW));
      eq(c.parts!.report, await jsValue(REPORT_RAW));
      ok(c.parts!.lock.includes("`따옴표`") && c.parts!.lock.includes("\\n 글자") && c.parts!.lock.includes("A \u{1F600} B $"));
      ok(!c.parts!.lock.includes("\r") && !c.parts!.report.includes("\r"));
      eq(cookTemplate("a${b}"), null);
      eq(cookTemplate("\\1"), null);
    });

    await t.step("표지가 없거나 여럿·${…}·빈 글·줄바꿈으로 시작하지 않으면 무엇을 못 찾았는지 말하고 멈춘다", async () => {
      const miss = async (code: string) => (await parseCode(code, PINS)).missing.join(" / ");
      ok((await miss(CODE.replace("hallucinationLockRule = `", "otherRule = `"))).includes("환각 금지 문구"));
      ok((await miss(CODE.replace("PROMPT_OVERALL_REPORT = commonSystemInstruction + `", "PROMPT_OVERALL_REPORT = `"))).includes("총평 지시문"));
      ok((await miss(codeOf({ area1Expr: "  const PROMPT_AREA_1 = commonSystemInstruction + hallucinationLockRule + (dArea1 ? dArea1.setting_value : '');" }))).includes("영역1 이어 붙이기 식 — 없음"));
      ok((await miss(codeOf({ extra: "const areas = [{ id: 1, prompt: PROMPT_AREA_1 }];" }))).includes("영역 호출은 영역1 하나뿐 — 여러 번(2) 나옴"));
      ok((await miss(codeOf({ extra: "const hallucinationLockRule = `x`;" }))).includes("환각 금지 문구(const hallucinationLockRule = `…`) — 여러 번(2) 나옴"));
      ok((await miss(codeOf({ report: "\n${student.name} 가상" }))).includes("${…}"));
      ok((await miss(codeOf({ report: "\n  \n" }))).includes("빈 글"));
      ok((await miss(codeOf({ lock: "가상 규칙(줄바꿈 없이 시작)\n" }))).includes("줄바꿈으로 시작하지 않음"));
      ok((await miss(CODE.replace("'prompt_pdf'", "'prompt_pdf_v2'"))).includes("PDF 지시문 설정 키 읽기 — 없음"));
      ok((await miss("const x = 1;")).split(" / ").length >= 11, "빈 파일은 모든 표지를 못 찾음으로");
    });

    await t.step("조각 뒤에 덧붙인 식·주석 속 표지에서 멈춘다(검수 #148 중간 1)", async () => {
      const miss = async (code: string) => (await parseCode(code, PINS)).missing.join(" / ");
      const m1 = await miss(CODE.replace(LOCK_RAW + "`;", LOCK_RAW + "` + \"[가상 추가]\\n\";"));
      ok(m1.includes("환각 금지 문구") && m1.includes("다른 식이 이어짐"), m1);
      const m2 = await miss(CODE.replace(REPORT_RAW + "`;", REPORT_RAW + "` + \"\\n[가상 추가 규칙]\";"));
      ok(m2.includes("총평 지시문") && m2.includes("다른 식이 이어짐"), m2);
      const OLD = "const PROMPT_AREA_1 = commonSystemInstruction + \"\\n\" + hallucinationLockRule + (dArea1 ? dArea1.setting_value : '');";
      const NEW = "  const PROMPT_AREA_1 = commonSystemInstruction + \"\\n\\n\" + hallucinationLockRule + (dArea1 ? dArea1.setting_value : '');";
      ok((await miss(codeOf({ area1Expr: "  // " + OLD + "\r\n" + NEW }))).includes("영역1 이어 붙이기 식 — 없음"), "줄 주석 속 옛 식은 세지 않음");
      ok((await miss(codeOf({ area1Expr: "  /* " + OLD + "\r\n */" + NEW }))).includes("영역1 이어 붙이기 식 — 없음"), "덩어리 주석 속 옛 식은 세지 않음");
      // 주석 속 겹친 표지는 '여러 번'으로 세지 않는다(멈추지 않음)
      eq((await parseCode(codeOf({ extra: "// const areas = [{ id: 1, prompt: PROMPT_AREA_1 }];\r\n/* const hallucinationLockRule = `x`; */" }), PINS)).ok, true);
      // 주석 빼기는 글자열·템플릿·정규식 안의 // 를 건드리지 않고, 길이·줄은 그대로
      const js = "const u = \"https://a//b\"; const r = /\\/\\/x/g; const d = b / 2; // 주석 하나\r\nconst t = `x//y ${ \"//\" + 1 } z`; /* 주석\r\n둘 */ const e = 1;";
      const bl = blankComments(js)!;
      eq(bl.length, js.length);
      eq(bl.split("\n").length, js.split("\n").length);
      ok(bl.includes("\"https://a//b\"") && bl.includes("/\\/\\/x/g") && bl.includes("b / 2") && bl.includes("`x//y ${ \"//\" + 1 } z`") && bl.includes("const e = 1;"), bl);
      ok(!bl.includes("주석"), bl);
      eq(blankComments("const a = `열림"), null);
      eq(blankComments("/* 닫히지 않음"), null);
      eq(blankComments("const a = 'x;\n"), null);
      ok((await miss("const a = `열림")).includes("끝까지 읽지 못함"));
    });

    await t.step("검수한 판의 조각 지문과 다르면 멈춘다(검수 #148 중간 1) · 시험용 지문은 localhost 에만", async () => {
      eq([REVIEWED.lock.chars, REVIEWED.lock.sha256.slice(0, 12), REVIEWED.report.chars, REVIEWED.report.sha256.slice(0, 12)], [317, "84688eac9de8", 805, "3818de72d33e"]);
      const def = (await parseCode(CODE)).missing.join(" / ");
      ok(def.includes("환각 금지 문구") && def.includes("총평 지시문") && def.split("검수한 판과 다름").length === 3, def);
      const one = (await parseCode(CODE, { ...PINS, lock: { chars: PINS.lock.chars, sha256: "0".repeat(64) } })).missing;
      eq(one.length, 1);
      ok(one[0].includes("환각 금지 문구") && one[0].includes("검수한 판과 다름"), one[0]);
      eq((await prepare(CODE, null)).ok, false, "prepare 기본은 검수한 판");
      Deno.env.set("WHUB_TEST_CODE_PINS", JSON.stringify(PINS));
      try {
        eq(pinsFor("postgres://postgres@localhost:5433/postgres"), PINS);
        eq(pinsFor("postgres://x@db.invalid:5432/postgres"), REVIEWED, "실서버로 보이면 시험 지문이 먹지 않음");
        eq(pinsFor("cli:abcdefghijklmnopqrst"), REVIEWED);
        eq(pinsFor(null), REVIEWED);
        Deno.env.set("WHUB_TEST_CODE_PINS", JSON.stringify({ lock: { chars: 1, sha256: "x" } }));
        throws(() => pinsFor("postgres://postgres@localhost:5433/postgres"), /모양이 틀립니다/);
      } finally {
        Deno.env.delete("WHUB_TEST_CODE_PINS");
      }
    });

    await t.step("옛 설정이 없거나 빈 글이면 멈춘다(넣을 자료를 만들지 않음)", async () => {
      await setSource({ prompt_pdf: DB.pdf, prompt_evaluate_common: "  " });
      const p = await prepare(CODE, (await extract(job, SRC_URL)).rows, PINS);
      eq(p.ok, false);
      eq(p.data, undefined);
      const m = p.missing.join(" / ");
      ok(m.includes("prompt_evaluate_common — 빈 글") && m.includes("prompt_evaluate_area1 — 줄 없음") && !m.includes("prompt_pdf"), m);
      eq((p.summary.prompts as Record<string, string>).pdf, "찾음");
      eq((p.summary.prompts as Record<string, string>).area1, "못 찾음");
    });

    await t.step("AI 에게 가는 지시문 부분: W-HUB 서버 꼴로 이어 붙이면 원본과 같다(총평은 빈 줄 하나 차이)", async () => {
      await setSource(FULL);
      const p = await ready();
      const rows = p.data!.rows as { key: string; content: string }[];
      const v = Object.fromEntries(rows.map((r) => [r.key, r.content])) as Record<string, string>;
      const c = (await parseCode(CODE, PINS)).parts!;
      // 원본(옛 코드 식) — 영역 호출: common + "\n" + 환각 금지 + area1, 총평: common + 총평 글, PDF: prompt_pdf
      eq(`${v.common}\n\n${v.area1}`, DB.common + "\n" + c.lock + DB.area1);
      eq(`${v.common}\n\n${v.fo_report}`, DB.common + "\n" + c.report);
      eq(v.pdf, DB.pdf);
      eq(p.summary.same_as_old_formula, { pdf: true, area: true, report: false });
      eq(p.summary.same_as_old, undefined, "옛 이름(실제 원본 실행처럼 읽힘)은 없음 — 검수 #148 낮음 2");
      eq(p.summary.code_pins_ok, true);
      eq(p.summary.report_extra_newlines, 1);
      // 위 꼴이 지금 W-HUB 서버가 실제로 쓰는 꼴인지(서버가 바뀌면 이 시험이 먼저 깨진다)
      const foai = await Deno.readTextFile(new globalThis.URL("supabase/functions/api/lib/admission_foai.ts", REPO));
      ok(foai.includes("`${prep.p!.common}\\n\\n${prep.p!.area1}\\n\\n[생기부 파싱 텍스트]:\\n${prep.text}`"));
      ok(foai.includes("`${prep.p!.common}\\n\\n${prep.p!.fo_report}\\n\\n[학생 채점 근거 JSON 데이터]:\\n"));
      const pjob = await Deno.readTextFile(new globalThis.URL("supabase/functions/api/lib/admission_job.ts", REPO));
      ok(pjob.includes("prompt: p.pdf! }") && pjob.includes("geminiPdf(prep.key, buf, prep.prompt, until)"));
      // 요약에는 글이 없다(글자 수·해시만)
      const s = JSON.stringify(p.summary);
      ok(!s.includes("가상"), s);
    });

    await t.step("미리 보기 → 넣기 → 다시 돌리기(그대로) · 작업공간 A 지시문 그대로", async () => {
      await sql`delete from ai.prompts where workspace_id = ${WS_B} and area = 'admission'`;
      await sql`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values ('weiz', 'admission', 'pdf', 1, '가상 작업공간 A PDF 지시문', 'admin')`;
      const p = await ready();
      eq(await preview(job, URL, p.data!), { acts: { pdf: "new", common: "new", area1: "new", fo_report: "new" }, versions_now: { pdf: 0, common: 0, area1: 0, fo_report: 0 }, mixed_kept: false });
      eq((await prompts()).length, 0, "미리 보기는 쓰지 않음");
      const r1 = await load(job, URL, p.data!, { apply: false, runBy: "test" });
      eq((r1.report as { inserted: number }).inserted, 4);
      eq((await prompts()).length, 0, "시험 실행은 되돌림");
      const r2 = await load(job, URL, p.data!, { apply: true, runBy: "test" });
      eq((r2.report as { inserted: number }).inserted, 4);
      const got = await prompts();
      eq(got.map((r) => [r.key, r.version, r.created_by]), [["area1", 1, BY], ["common", 1, BY], ["fo_report", 1, BY], ["pdf", 1, BY]]);
      const want = Object.fromEntries((p.data!.rows as { key: string; content: string }[]).map((r) => [r.key, r.content]));
      for (const r of got) eq(r.content, want[r.key]);
      const r3 = await load(job, URL, p.data!, { apply: true, runBy: "test" });
      eq(r3.report, { acts: { pdf: "same", common: "same", area1: "same", fo_report: "same" }, inserted: 0 });
      eq((await prompts()).length, 4);
      const [run] = await sql`select detail::text as d from core.migration_runs where detail->>'job' = 'ysie_prompts' order by id desc limit 1`;
      ok(!run.d.includes("가상"), "실행 기록에 지시문 글이 없음");
    });

    await t.step("옛 쪽이 바뀌면 새 판", async () => {
      await setSource({ ...FULL, prompt_evaluate_area1: DB.area1 + " (가상 고침)" });
      const r = await load(job, URL, (await ready()).data!, { apply: true, runBy: "test" });
      eq(r.report, { acts: { pdf: "same", common: "same", area1: "update", fo_report: "same" }, inserted: 1 });
      ok((await prompts()).find((x) => x.key === "area1" && x.version === 2)!.content.endsWith(" (가상 고침)"));
    });

    await t.step("사람이 고친 키는 덮지 않음 · 나머지가 그대로면 아무것도 넣지 않고 끝", async () => {
      await sql`insert into ai.prompts (workspace_id, area, key, version, content, created_by) values (${WS_B}, 'admission', 'common', 2, '가상 원장님 고친 공통', 'admin')`;
      const p = await ready();
      eq((await preview(job, URL, p.data!) as { mixed_kept: boolean }).mixed_kept, false);
      const r = await load(job, URL, p.data!, { apply: true, runBy: "test" });
      eq(r.report, { acts: { pdf: "same", common: "kept", area1: "same", fo_report: "same" }, inserted: 0 });
      eq((await prompts()).find((x) => x.key === "common" && x.version === 2)!.content, "가상 원장님 고친 공통");
    });

    await t.step("사람 판(kept)과 새로 넣을 키가 섞이면 넣지 않고 멈춤(검수 #148 낮음 3)", async () => {
      await setSource({ ...FULL, prompt_evaluate_area1: DB.area1 + " (가상 고침)", prompt_pdf: DB.pdf + " (가상 고침)" });
      const p = await ready();
      const pv = await preview(job, URL, p.data!) as { acts: Record<string, string>; mixed_kept: boolean };
      eq(pv.mixed_kept, true);
      eq(pv.acts, { pdf: "update", common: "kept", area1: "same", fo_report: "same" });
      const before = await prompts();
      await rejects(load(job, URL, p.data!, { apply: true, runBy: "test" }), (e: Error) => /섞여 멈춥니다/.test(e.message) && /키\(common\)/.test(e.message) && /키\(pdf\)/.test(e.message));
      eq(await prompts(), before, "아무것도 넣지 않음");
      eq(before.map((x) => [x.key, x.version, x.created_by]), [["area1", 1, BY], ["area1", 2, BY], ["common", 1, BY], ["common", 2, "admin"], ["fo_report", 1, BY], ["pdf", 1, BY]]);
    });

    await t.step("되돌리기: 사람 판이 있는 키(공통)는 남기고 나머지는 지움 · 작업공간 A 그대로", async () => {
      eq(await undo(job, URL, false), { prompts_removed: 4, prompts_kept_by_people: 1 });
      eq((await prompts()).length, 6, "시험 실행은 되돌림");
      eq(await undo(job, URL, true), { prompts_removed: 4, prompts_kept_by_people: 1 });
      eq((await prompts()).map((x) => [x.key, x.version, x.created_by]), [["common", 1, BY], ["common", 2, "admin"]]);
      eq((await sql`select count(*)::int as n from ai.prompts where workspace_id = 'weiz' and key = 'pdf'`)[0].n, 1);
    });

    await t.step("명령 줄: 미리 보기에 글이 안 나옴 · 표지 없으면 DB 전에 멈춤 · 실서버로 보이면 확인 글자 없이 넣지 않음", async () => {
      await sql`delete from ai.prompts where workspace_id = ${WS_B} and area = 'admission'`;
      await setSource(FULL);
      const dir = await Deno.makeTempDir({ prefix: "whub-ysie-prompts-" });
      try {
        const good = `${dir}/old.js`, bad = `${dir}/bad.js`;
        await Deno.writeTextFile(good, CODE);
        await Deno.writeTextFile(bad, CODE.replace("hallucinationLockRule = `", "renamedRule = `"));
        const cli = async (args: string[], env: Record<string, string> = {}) => {
          const r = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", new globalThis.URL("tools/migrate/ysie_prompts.ts", REPO).pathname.replace(/^\/([A-Za-z]:)/, "$1"), ...args],
            env: { SOURCE_DB_URL: SRC_URL, TARGET_DB_URL: URL, WHUB_TEST_CODE_PINS: JSON.stringify(PINS), ...env }, stdout: "piped", stderr: "piped", stdin: "null" }).output();
          return { code: r.code, out: new TextDecoder().decode(r.stdout) + new TextDecoder().decode(r.stderr) };
        };
        const plan = await cli(["plan", `--code=${good}`]);
        eq(plan.code, 0, plan.out);
        ok(plan.out.includes("\"new\"") && plan.out.includes("\"sha12\"") && plan.out.includes("\"area\": true"), plan.out);
        ok(!plan.out.includes("가상"), "출력에 지시문 글이 없음");
        const codeOnly = await cli(["code", `--code=${good}`], { SOURCE_DB_URL: "", TARGET_DB_URL: "" });
        // code 명령은 넣는 곳이 없으므로 시험 지문을 받지 않는다 — 가상 조각은 늘 '검수한 판과 다름'(못 찾은 줄에 조각 글자 수·해시만, 글은 안 보임)
        eq(codeOnly.code, 1, codeOnly.out);
        ok(codeOnly.out.includes("검수한 판과 다름") && !codeOnly.out.includes("가상"), codeOnly.out);
        const b = await cli(["run", `--code=${bad}`, "--apply"]);
        eq(b.code, 1);
        ok(b.out.includes("못 찾아 멈춥니다") && b.out.includes("환각 금지 문구"), b.out);
        const live = await cli(["run", `--code=${good}`, "--apply"], { TARGET_DB_URL: "postgres://x@db.invalid:5432/postgres" });
        eq(live.code, 1);
        ok(live.out.includes("--live-ok"), live.out);
        const liveUndo = await cli(["undo", "--apply"], { TARGET_DB_URL: "postgres://x@db.invalid:5432/postgres" });
        eq(liveUndo.code, 1);
        ok(liveUndo.out.includes("--live-ok") && LIVE_OK.length > 0, liveUndo.out);
        const noPins = await cli(["plan", `--code=${good}`], { WHUB_TEST_CODE_PINS: "" });
        eq(noPins.code, 1);
        ok(noPins.out.includes("검수한 판과 다름") && !noPins.out.includes("가상"), noPins.out);
        const livePins = await cli(["run", `--code=${good}`, "--apply", `--live-ok=${LIVE_OK}`], { TARGET_DB_URL: "postgres://x@db.invalid:5432/postgres" });
        eq(livePins.code, 1);
        ok(livePins.out.includes("검수한 판과 다름"), "실서버로 보이면 시험 지문이 먹지 않아 DB 전에 멈춤: " + livePins.out);
        eq((await prompts()).length, 0, "명령 줄 시험은 아무것도 넣지 않음");
        const run = await cli(["run", `--code=${good}`, "--apply"]);
        eq(run.code, 0, run.out);
        eq((await prompts()).map((x) => x.key), [...KEYS].sort());
        const un = await cli(["undo", "--apply"]);
        eq(un.code, 0, un.out);
        eq((await prompts()).length, 0);
      } finally {
        await Deno.remove(dir, { recursive: true });
      }
    });
  } finally {
    await sql`delete from ai.prompts where workspace_id in (${WS_B}, 'weiz') and created_by in (${BY}, 'admin') and (created_by = ${BY} or content like '가상%')`;
    await sql`delete from core.migration_runs where detail->>'job' = 'ysie_prompts'`;
    await sql.unsafe(`drop database if exists ${SRC_DB} with (force)`);
    await sql.end();
  }
});
