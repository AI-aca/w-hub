// 물어보기(챗봇)로 말로 여는 것: 화면 열기 · 학생 찾기 · 그 학생의 그 화면. 가상 자료만, AI 를 부르지 않는다(부르면 시험이 떨어진다).
// CI 는 ask_test.ts 가 이 파일을 불러 함께 돈다. 만든 줄 · 켠 영역은 끝에 되돌린다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { race, same, watch } from "./race.ts";
import { type See, seeScreen } from "../../supabase/functions/api/lib/ask_find.ts";
import { givenOf, hideNames, spots } from "../../supabase/functions/api/lib/ask_names.ts";
import { aim, plain, screenAsk } from "../../supabase/functions/api/lib/ask_open.ts";
import { ASK_MENUS, ASK_SCREENS } from "../../supabase/functions/api/lib/ask_screens.ts";
import { sha256 } from "../../supabase/functions/api/lib/util.ts";

const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
if (!Deno.env.get("WHUB_ALLOWED_ORIGINS")) Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
const all = (ws: string): See => ({ ws, owner: true, can: () => true });
const where = (q: string, v = all("weiz"), here = "") => { const r = screenAsk(q, v, here); return !r ? null : r.menu || r.only?.to || r.many.map((s) => s.to); };

Deno.test("화면 열기: 메뉴 · 화면 이름을 말하면 바로 그 화면, 갈리면 고르게", () => {
  for (const ws of ["weiz", "yonsei"]) for (const s of ASK_SCREENS.filter((x) => x.menu !== "home" && seeScreen(x, all(ws)))) {
    const at = where(`${ASK_MENUS[s.menu]} ${s.name} 열어 줘`, all(ws));
    ok(at === s.to || at === s.menu && s.to === s.menu, `${ws} ${s.to}: ${at}`);
  }
  eq([where("홈 화면으로 가자"), where("생기부 열어줘"), where("내신 우수자 명단 보여 주세요"), where("모고 결과지 띄워줘")], ["home", "record", "naesin/honor", "mock/0/report"]);
  eq([where("성적 입력 열어줘"), where("성적 입력 열어줘", all("weiz"), "mock")], [["naesin/input", "mock/0/input"], "mock/0/input"], "같은 이름이 둘이면 고르게, 보고 있는 메뉴에 있으면 그것");
  eq(["모의고사 성적표 어떻게 열어요", "성적표가 안 열려요", "우수자 명단 지우고 열어줘", "로또 열어줘", "학부모한테 보여줄 성적표", "모의고사 성적표"].map((q) => where(q)), [null, null, null, null, null, null], "하는 법 · 고장 · 다른 일이 섞임 · 모르는 말 · 여는 말이 없음");
  eq(where("모의고사 성적표 열어줘", { ws: "weiz", owner: false, can: (a) => a === "class" }), null, "볼 수 없는 화면은 열지 않음");
});

Deno.test("화면 열기: 물음 295줄에 여는 말을 붙여도 틀린 화면을 열지 않는다", () => {
  let n = 0;
  for (const list of Object.values(JSON.parse(read("tests/server/ask_says.json")) as Record<string, J[]>)) for (const t of list) for (const add of ["", " 보여줘", " 열어 줘"]) {
    const at = where(t.say + add, all(t.ws === "A" ? "weiz" : "yonsei"));
    if (typeof at !== "string") continue;
    n++;
    ok(t.at.some((a: string) => a.split("?")[0] === at || a.startsWith(`${at}/`)), `${t.say + add} → ${at}(맞는 곳 ${t.at})`);
  }
  ok(n >= 8, `바로 연 줄 ${n}`);
});

Deno.test("이름 찾기: 낱말 앞에서만 · 긴 이름 먼저 · 흔한 말과 같은 이름은 '학생'이 붙을 때만, 애매하면 틀림없음이 아님", () => {
  const names = ["가상민준", "가상민", "김하", "하나", "이 하나"];
  const got = (q: string) => spots(q, names, plain(q)).map((x) => x.name + x.tag + (x.firm ? "" : "?"));
  eq(["가상민준 생기부", "가상민준이 자소서", "가상민준2 찾아줘", "가상민준 (가상중 · 2) 내신", "가상민의 내신"].map(got), [["가상민준"], ["가상민준"], ["가상민준2"], ["가상민준(가상중·2)"], ["가상민"]]);
  eq(["가상민서 생기부", "새가상민준 생기부", "하나 더 넣기", "문제 이 하나 더"].map(got), [[], [], [], []], "다른 이름의 앞부분 · 낱말 가운데 · 흔한 말");
  eq(["가상민준생기부 열어줘", "김하은 내신", "가상민준3월 모의고사"].map(got), [["가상민준?"], ["김하?"], ["가상민준?"]], "붙여 쓴 말 · 두 글자 이름 + 조사 같은 글자는 바로 열지 않음");
  eq([got("하나 학생 찾아줘"), got("하나"), got("가상민준이랑 가상민 비교")], [["하나"], ["하나"], ["가상민준", "가상민"]]);
});

Deno.test("성을 뺀 이름: 조사를 떼고 찾음, 한 글자 이름은 온 이름으로만, 다른 낱말과 겹치면 '학생'이 붙을 때만(그때도 틀림없음이 아님)", () => {
  const names = ["가민준", "다서연", "라솔", "마하나", "바지원", "사우리", "남궁도현", "아가을"];
  const got = (q: string) => spots(q, names, plain(q)).map((x) => x.name + x.tag + (x.firm ? "" : "?"));
  eq(["가민준", "남궁도현", "라솔", "김", "Kim Lee"].map(givenOf), ["민준", "도현", "", "", ""]);
  for (const t of ["", "이", "이가", "이는", "가", "는", "야", "아", "이의", "이한테", "이랑", " 학생", "이 학생"]) eq(got(`민준${t} 생기부 보여줘`), ["민준"], `민준${t}`);
  eq([got("도현이 내신"), got("민준2 내신"), got("민준 (가상중) 내신"), got("민준이랑 서연이 비교")], [["도현"], ["민준2"], ["민준(가상중)"], ["민준", "서연"]]);
  eq(["솔이 생기부 보여줘", "솔 생기부", "라솔 생기부"].map(got), [[], [], ["라솔"]], "한 글자로는 찾지 않음");
  eq(["민준서 생기부", "이민준 생기부", "민준생기부"].map(got), [[], [], []], "다른 이름의 앞 · 뒤, 붙여 쓴 말");
  eq(["하나 더 넣기", "하나만 보여줘", "지원 학교 목록 보여줘", "지원 보여줘", "가을 학기 시간표 보여줘", "우리 학생 명단 보여줘", "지원 학생들 목록"].map(got), [[], [], [], [], [], [], []], "보통 말로 쓴 때");
  eq(["하나 학생 생기부 보여줘", "지원 학생 찾아줘", "가을 학생 내신"].map(got), [["하나?"], ["지원?"], ["가을?"]]);
  eq(hideNames("민준이 가 민준 솔이 하나 더 지원 학교 라솔 도현", names), "[이름]이 [이름] 솔이 하나 더 지원 학교 [이름] [이름]", "가릴 때도 같은 이름을 가림(보통 말은 그대로)");
  eq(hideNames("가-나 (다) [라 물음", ["가-나", "(다)", "[라", "마\\바", "사.*"]), "[이름] [이름] [이름] 물음", "이름에 기호가 있어도");
});

Deno.test("그 학생의 어느 화면인가: 생기부 결과표 · 근거 · 성적표, 갈리는 말은 여럿, 하는 법 · 바꾸는 말은 안내로", () => {
  const to = (q: string) => aim(q).to;
  eq(["생기부 보여줘", "생기부 결과표 보여줘", "생기부 리포트", "생기부 점수 근거", "모의고사 성적표", "점수 보여줘", "연락처"].map(to), [["record"], ["record:report"], ["record:report"], ["record:basis"], ["mock:report"], ["naesin", "mock", "diag"], ["students"]]);
  eq([aim("생기부 결과표 선생님용").teacher, aim("찾아줘").bare, aim("학생 어디 있어요").bare], [true, true, true]);
  eq(["반 옮기는 법", "점수 고쳐줘", "생기부 지워줘", "생기부가 안 열려요", "생기부 어떻게 봐요"].map((q) => aim(q).guide), [true, true, true, true, true]);
  eq([aim("생기부 보여줘").clean, aim("생기부 급식비 보여줘").clean], [true, false], "모르는 말이 섞이면 바로 열지 않음");
});

Deno.test({ name: "서버: 학생 이름 + 화면 — 볼 수 있는 학생만, 같은 이름은 고르게, 못 보는 학생은 없는 학생과 같은 답", sanitizeOps: false, sanitizeResources: false, fn: async (t) => {
  const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
  const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
  const ask = async (who: string, q: string, ws = "weiz", more: J = {}): Promise<J> => {
    const r = await handle(new Request("http://x/api", { method: "POST", headers: { origin: Deno.env.get("WHUB_ALLOWED_ORIGINS")!.split(",")[0], "content-type": "application/json" }, body: JSON.stringify({ action: "guideAsk", token: `asko-${who}`, ws, q, ...more }) }));
    const j = await r.json();
    eq(r.status, 200, JSON.stringify(j));
    return j;
  };
  const links = (r: J) => r.students.map((s: J) => `${s.name} ${s.at}`);
  const was = await sql`select workspace_id, area, ready from core.workspace_areas`, wasSet = await sql`select key, value from core.settings where key in ('ask_ai', 'gemini_key', 'gemini_model')`;
  const [{ last }] = await sql`select coalesce(max(id), 0)::int as last from core.ask_misses`;
  const real = globalThis.fetch;
  let ai = 0;
  globalThis.fetch = ((u: string | URL | Request, init?: RequestInit) => { if (String(u).includes("generativelanguage")) { ai++; return Promise.resolve(new Response("{}", { status: 400 })); } return real(u, init); }) as typeof fetch;
  try {
    await sql`update core.workspace_areas set ready = area in ('students', 'scores_mock', 'scores_naesin', 'class', 'scores_weekly', 'admission') where workspace_id = 'weiz'`;
    await sql`update core.workspace_areas set ready = area in ('students', 'admission') where workspace_id = 'yonsei'`;
    const [c1, c2] = (await sql`insert into org.centers (workspace_id, name) values ('weiz', '가상물음1'), ('weiz', '가상물음2') returning id::int as id`).map((r) => r.id as number);
    const S: Record<string, string> = {};
    const kid = async (key: string, name: string, center: number | null, school: string, more: J = {}, ws = "weiz") =>
      S[key] = (await sql`insert into people.students ${sql({ workspace_id: ws, name, center_id: center, school_name: school, entry_year: 2025, created_by: "asko-test", ...more })} returning id::text as id`)[0].id;
    await kid("one", "가상도윤하", c1, "가상일중"); await kid("far", "가상도윤먼", c2, "가상이중"); await kid("hid", "가상도윤멀", c2, "가상이중"); await kid("t1", "가상서윤", c1, "가상일중"); await kid("t2", "가상서윤", c1, "가상이중"); await kid("b", "가상도윤비", null, "가상삼중", {}, "yonsei");
    await kid("m1", "가민준", c1, "가상일중"); await kid("m2", "나민준", c2, "가상이중"); await kid("sy", "다서연", c1, "가상일중"); await kid("sol", "라솔", c1, "가상일중"); await kid("jw", "바지원", c1, "가상일중");
    await kid("old", "가상도윤하", c1, "가상일중", { status: "archived", name_no: 1 });
    await sql`insert into people.merge_queue (workspace_id, source, source_key, status, payload) values ('weiz', 'asko-test', 'x', 'done', ${sql.json({ decision: { archived: S.old } })})`;
    for (const k of ["one", "far", "t1"]) await sql`insert into people.student_tracks (student_id, track, school_year) values (${S[k]}, 'sci', 2028)`;
    const dg = async (sid: string, status = "active") => (await sql`insert into admission.diagnoses (student_id, engine, stage, total, scores_json, status) values (${sid}, 'record', 'ALL', 100, '{}', ${status}) returning id::int as id`)[0].id as number;
    await dg(S.one); const d2 = await dg(S.one); await dg(S.one, "archived");
    const users: [string, boolean, [string, string, string, number[] | null][]][] = [["owner", true, []], ["none", false, []],
      ["c1", false, [["weiz", "students", "viewer", [c1]], ["weiz", "scores_mock", "viewer", null], ["weiz", "admission", "viewer", [c2]]]],
      ["adm", false, [["weiz", "admission", "viewer", [c1]]]]];
    for (const [u, own, ms] of users) {
      const e = `asko-${u}@test.kr`;
      await sql`insert into core.users (email, name, is_owner, status) values (${e}, ${`가상계정${u}`}, ${own}, 'approved')`;
      await sql`insert into core.sessions (token_hash, email, expires_at) values (${await sha256(`asko-${u}`)}, ${e}, now() + interval '1 hour')`;
      for (const [ws, area, role, cs] of ms) await sql`insert into core.memberships (email, workspace_id, area, role, center_ids) values (${e}, ${ws}, ${area}, ${role}, ${cs})`;
    }
    for (const [k, v] of [["gemini_key", "test-key"], ["gemini_model", "test-model"], ["ask_ai", "on"]]) await sql`insert into core.settings (key, value) values (${k}, ${sql.json(v)}) on conflict (key) do update set value = excluded.value`;

    await t.step("한 명이고 화면이 분명하면 바로 엶(합쳐져 보관된 줄은 세지 않음)", async () => {
      const at = async (q: string) => (await ask("owner", q)).open, base = (m: string) => `#/weiz/${m}/${S.one}`;
      eq([await at("가상도윤하 학생 찾아줘"), await at("가상도윤하 생기부 보여줘"), await at("가상 도윤하 학생 자소서")], [base("students"), base("record"), base("essay")]);
      eq([await at("가상도윤하 생기부 결과표 보여줘"), await at("가상도윤하 생기부 리포트 선생님용")], [`${base("record")}/report/${d2}/parent`, `${base("record")}/report/${d2}/teacher`], "숨기지 않은 가장 최근 진단");
      eq([await at("가상도윤하 생기부 점수 근거"), await at("가상도윤하 모의고사 성적표 보여줘")], [`${base("record")}/basis`, `#/weiz/mock/0/report?s=${S.one}&o=1`]);
      const r = await ask("owner", "가상도윤하 생기부 보여줘"), no = await ask("owner", "가상도윤먼 생기부 결과표 보여줘");
      eq([r.kind, r.students], ["student", [{ name: "가상도윤하", school: "가상일중", center: "가상물음1", entry_year: 2025, archived: false, at: "생기부", href: base("record") }]]);
      eq([no.open, links(no)], [`#/weiz/record/${S.far}`, ["가상도윤먼 생기부"]], "진단이 없으면 생기부 화면");
    });

    await t.step("갈리면 열지 않고 고르게: 같은 이름 · 화면 여럿 · 애매한 이름 · 모르는 말", async () => {
      const two = await ask("owner", "가상서윤 생기부 보여줘");
      eq([two.kind, two.open, links(two)], ["student", "", ["가상서윤 (가상이중) 생기부", "가상서윤 (가상일중) 생기부"]]);
      for (const q of ["가상서윤 (가상일중) 생기부 보여줘", "가상일중 가상서윤 생기부 보여줘"]) eq((await ask("owner", q)).open, `#/weiz/record/${S.t1}`, q);
      eq([(await ask("owner", "가상서윤 (9) 생기부 보여줘")).open, links(await ask("owner", "가상서윤 (9) 생기부 보여줘")).length], ["", 2], "없는 번호면 짐작하지 않고 모두 보임");
      const score = await ask("owner", "가상도윤하 점수 보여줘");
      eq([score.open, links(score)], ["", ["가상도윤하 내신", "가상도윤하 모의고사"]], "닫힌 온라인 진단은 나오지 않음");
      for (const q of ["가상도윤하생기부 열어줘", "가상도윤하 생기부 급식비 보여줘", "가상도윤하 가상도윤먼 생기부 보여줘"]) { const r = await ask("owner", q); eq(r.open, "", q); ok(r.students.length > 0, q); }
    });

    await t.step("성을 뺀 이름: 볼 수 있는 학생 가운데 하나면 열고, 여럿이면 고르게", async () => {
      eq([(await ask("owner", "서연이 생기부 보여줘")).open, (await ask("owner", "서연이 찾아줘")).open], [`#/weiz/record/${S.sy}`, `#/weiz/students/${S.sy}`]);
      const two = await ask("owner", "민준이 내신 보여줘");
      eq([two.kind, two.open, links(two)], ["student", "", ["가민준 내신", "나민준 내신"]]);
      eq((await ask("owner", "가상이중 민준이 내신 보여줘")).open, `#/weiz/naesin/${S.m2}`, "학교로 가름");
      const one = await ask("c1", "민준이 모의고사 보여줘");
      eq([one.open, links(one)], [`#/weiz/mock/${S.m1}`, ["가민준 모의고사"]], "다른 센터의 같은 이름은 있다고 알리지 않음");
      eq(await ask("none", "서연이 생기부 보여줘"), await ask("none", "서윤이 생기부 보여줘"), "볼 수 없는 학생 = 없는 학생");
      const jw = await ask("owner", "지원 학생 찾아줘");
      eq([jw.open, links(jw)], ["", ["바지원 학생 정보"]], "보통 말과 겹치면 열지 않고 보이기만");
      eq([(await ask("owner", "지원 학교 목록 보여줘")).students, (await ask("owner", "솔이 생기부 보여줘")).students], [[], []]);
    });

    await t.step("하는 법 · 바꾸는 말은 안내로 답하고, 그 학생으로 가는 줄을 곁들임(바꾸는 명령은 없음)", async () => {
      const r = await ask("owner", "가상도윤하 모의고사 점수 잘못 넣은 것 되돌리기");
      eq([r.kind, r.guide.key, r.open, links(r)], ["guide", "m-undo", "", ["가상도윤하 모의고사"]]);
      const no = await ask("owner", "가상도윤하 급식비");
      eq([no.kind, no.open, links(no)], ["student", "", ["가상도윤하 학생 정보"]]);
    });

    await t.step("볼 수 없는 학생 = 없는 학생(응답 전체가 같음), 볼 수 없는 화면 = 모르는 화면", async () => {
      const alike = async (who: string, name: string, tail: string, ws = "weiz") => eq(await ask(who, `${name}${tail}`, ws), await ask(who, `가상도윤걀${tail}`, ws), `${who} ${name}${tail}`);
      for (const tail of [" 생기부 보여줘", " 찾아줘", " 점수"]) {
        await alike("c1", "가상도윤멀", tail); await alike("none", "가상도윤하", tail); await alike("adm", "가상도윤멀", tail); await alike("adm", "가상도윤먼", tail); await alike("owner", "가상도윤비", tail);
      }
      eq((await ask("c1", "가상도윤하 모의고사 보여줘")).open, `#/weiz/mock/${S.one}`);
      const hid = await ask("c1", "가상도윤하 내신 보여줘"), odd = await ask("c1", "가상도윤하 급식비 보여줘"), far = await ask("c1", "가상도윤하 생기부 보여줘");
      eq(hid, odd, "권한 없는 영역 = 모르는 화면을 말한 때와 응답 전체가 같음");
      eq([far.open, links(far)], ["", ["가상도윤하 학생 정보"]], "입시 센터 밖의 학생: 생기부로 가는 줄이 없음");
      const a = await ask("adm", "가상도윤하 생기부 보여줘"), find = await ask("adm", "가상서윤 찾아줘");
      eq([a.open, find.open, find.students.length], [`#/weiz/record/${S.one}`, `#/weiz/record/${S.t1}`, 1], "입시만 맡은 분: 등록한 학생만(등록하지 않은 같은 이름은 보이지 않음), 입시 화면으로");
      eq((await ask("owner", "가상도윤비 찾아줘", "yonsei")).open, `#/yonsei/students/${S.b}`);
    });

    await t.step("화면 열기도 권한대로 · 학생이 든 물음은 AI 로 가지 않고 기록도 남기지 않음", async () => {
      eq([(await ask("owner", "내신 우수자 명단 열어줘")).open, (await ask("owner", "성적 입력 열어줘")).open, (await ask("owner", "성적 입력 열어줘")).screens.length, (await ask("c1", "성적 입력 열어줘")).open], ["#/weiz/naesin/honor", "", 2, "#/weiz/mock/0/input"]);
      eq((await ask("none", "내신 우수자 명단 열어줘")).kind, "none");
      const n = ai, [{ c }] = await sql`select count(*)::int as c from core.audit_log where email like 'asko-%'`;
      await ask("owner", "가상도윤하 급식비"); await ask("owner", "가상서윤 차량 운행표");
      eq([ai, (await sql`select count(*)::int as c from core.audit_log where email like 'asko-%'`)[0].c], [n, c]);
    });
    await t.step("못 찾은 물음: 이름 · 숫자 · 메일을 가려 날짜만 남김, 같은 날 같은 물음은 한 줄, 90일 지난 줄은 지움, 답한 물음과 볼 수 없는 것을 물은 때는 남기지 않음", async () => {
      await sql`delete from core.ask_misses where id > ${last}`;
      const rows = async () => (await sql`select workspace_id as ws, menu, kind, q from core.ask_misses where id > ${last} order by id`).map((r) => ({ ...r }));
      await sql`insert into core.ask_misses (workspace_id, day, kind, q) values ('weiz', (now() at time zone 'Asia/Seoul')::date - 91, 'none', '가상 옛 물음'), ('weiz', (now() at time zone 'Asia/Seoul')::date - 90, 'none', '가상 남을 물음')`;
      await ask("none", "가상도윤하 가상 도윤멀 010-1234-5678 a@test.kr 12번 차량 운행표", "weiz", { menu: "mock" });
      await ask("none", "가상도윤하 가상 도윤멀 010-1234-5678 a@test.kr 12번 차량 운행표", "weiz", { menu: "class" });
      await ask("owner", "가상도윤비 급식비", "weiz", { menu: "없는메뉴" }); // 다른 작업공간 학생의 이름도 가린다
      await ask("owner", "가상도윤하 급식비"); await ask("none", "서연이 급식비");
      eq(await rows(), [{ ws: "weiz", menu: "", kind: "none", q: "가상 남을 물음" }, { ws: "weiz", menu: "mock", kind: "none", q: "[이름] [이름] [숫자] [메일] [숫자]번 차량 운행표" }, { ws: "weiz", menu: "", kind: "none", q: "[이름] 급식비" }, { ws: "weiz", menu: "", kind: "none", q: "[이름]이 급식비" }]);
      const n = (await rows()).length;
      for (const [who, q] of [["owner", "가상도윤하 생기부 보여줘"], ["owner", "내신 우수자 명단 열어줘"], ["owner", "잘못 넣은 모의고사 점수 되돌리기"], ["none", "모의고사 만점 배점 고치기"]]) await ask(who, q);
      eq((await rows()).length, n, "답했거나 볼 수 없는 것을 물은 때");
      const cols = (await sql`select column_name as c from information_schema.columns where table_schema = 'core' and table_name = 'ask_misses' order by 1`).map((r) => r.c);
      eq(cols, ["day", "id", "kind", "menu", "q", "workspace_id"], "누가 · 몇 시에를 적는 칸이 없음");
      await race(["guideAsk"], { statuses: Array(6).fill(200), calls: same(6, async () => ({ status: 200, json: await ask("none", "가상 동시 차량 운행표") })) });
      eq((await rows()).filter((r) => r.q === "가상 동시 차량 운행표").length, 1, "같은 순간 여섯 번도 한 줄");
      await sql`insert into core.ask_misses (workspace_id, kind, q) select 'weiz', 'none', '가상 한도 ' || i from generate_series(1, 500) i`;
      await ask("none", "가상 넘침 차량 운행표");
      eq((await rows()).some((r) => r.q.includes("넘침")), false, "하루 500줄까지");
      await sql.unsafe(read("supabase/migrations/0062_ask_misses.sql")); // 두 번 실행해도 같다
    });
  } finally {
    globalThis.fetch = real;
    await sql`delete from core.ask_misses where id > ${last}`;
    await sql`delete from core.audit_log where email like 'asko-%@test.kr'`;
    await sql`delete from people.merge_queue where source = 'asko-test'`;
    await sql`delete from admission.diagnoses where student_id in (select id from people.students where created_by = 'asko-test')`;
    await sql`delete from people.student_tracks where student_id in (select id from people.students where created_by = 'asko-test')`;
    await sql`delete from people.students where created_by = 'asko-test'`;
    await sql`delete from core.users where email like 'asko-%@test.kr'`;
    await sql`delete from org.centers where name in ('가상물음1', '가상물음2')`;
    await sql`delete from core.settings where key in ('ask_ai', 'gemini_key', 'gemini_model')`;
    for (const s of wasSet) await sql`insert into core.settings (key, value) values (${s.key}, ${sql.json(s.value)})`;
    for (const a of was) await sql`update core.workspace_areas set ready = ${a.ready} where workspace_id = ${a.workspace_id} and area = ${a.area}`;
    await sql.end();
  }
} });
