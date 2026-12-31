// 물어보기(챗봇) 서버 시험: 안내 글에서 찾기 · 화면 표 · 권한마다 다른 답 · 모르는 물음 · AI 고르기(가짜 응답).
// 가상 자료만. 로컬 Postgres(db_reset 후). 실제 AI 를 부르지 않는다(fetch 를 가짜로 바꿔 보낸 글까지 본다).
// CI 는 area_multi_test.ts 가 이 파일을 불러 함께 돈다. 그래서 만든 줄 · 켠 영역을 끝에 되돌리고, 구글 로그인 대신 세션 줄을 직접 넣는다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import "./ask_talk_test.ts"; // 물어보기 창의 규칙(CI 는 이 파일이 불러 함께 돈다)
import "./ask_open_test.ts"; // 말로 여는 것(화면 · 학생)(CI 는 이 파일이 불러 함께 돈다)
import { race, same, watch } from "./race.ts";
import { ASK_TASKS } from "../../supabase/functions/api/lib/ask_data.ts";
import { find, type Hit, type See, seen, seeScreen } from "../../supabase/functions/api/lib/ask_find.ts";
import { ASK_MENUS, ASK_SCREENS } from "../../supabase/functions/api/lib/ask_screens.ts";
import { words } from "../../supabase/functions/api/lib/ask_words.ts";
import { sha256 } from "../../supabase/functions/api/lib/util.ts";

// DB · 로그인 설정을 읽는 서버 파일은 여기서 미리 부르지 않는다(맨 위에서 부르면 area_multi_test.ts 가 설정을 정하기 전에 읽힌다). 시험 안에서 늦게 부른다
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
if (!Deno.env.get("WHUB_ALLOWED_ORIGINS")) Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
const opts = { sanitizeOps: false, sanitizeResources: false };
const OWNER: See = { ws: "weiz", owner: true, can: () => true };
const only = (ws: string, has: Record<string, number>): See => ({ ws, owner: false, can: (a, n) => (has[a] ?? 0) >= { viewer: 1, editor: 2, admin: 3 }[n as "viewer"] });

Deno.test("안내 자료(ask_data.ts)는 지금 안내 글과 같다", async () => {
  const r = await new Deno.Command("node", { args: [new URL("../../tools/ask-data.mjs", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"), "--check"] }).output();
  ok(r.success, new TextDecoder().decode(r.stderr) || "node tools/ask-data.mjs --check 실패");
});

Deno.test("화면 표(ask_screens.ts)는 화면 파일의 왼쪽 목록과 같다(이름 · 권한, 빠짐 · 남음 없음)", () => {
  const objs = (f: string, pre: (k: string) => string) =>
    [...read(f).matchAll(/\{ key: "(\w+)", label: "([^"]+)"([^{}]*)\}/g)].map((m) => ({ to: pre(m[1]), label: m[2], need: m[3].match(/need: "(\w+)"/)?.[1], area: m[3].match(/area: "(\w+)"/)?.[1], inner: /inner:/.test(m[3]) }));
  const cls = objs("web/src/areas/class/view.ts", (k) => `class/0/${k}`), inner = objs("web/src/areas/class/inner.ts", (k) => `class/0/${k}`);
  const web: Record<string, J[]> = {
    mock: objs("web/src/areas/scores/view.ts", (k) => `mock/0/${k}`),
    naesin: [...objs("web/src/areas/scores/naesin/view.ts", (k) => `naesin/${k}`), ...objs("web/src/areas/analysis/view.ts", (k) => `naesin/q${k}`)],
    class: [...cls.filter((x) => !x.inner), ...inner],
    daily: objs("web/src/areas/daily/view.ts", (k) => `daily/${k}`),
    diag: objs("web/src/areas/diag/view.ts", (k) => `diag/${k}`).filter((x) => x.label !== "학급 목록"),
    admin: [...read("web/src/areas/admin/view.ts").matchAll(/\["(\w+)", "([^"]+)", "\w+"\]/g)].map((m) => ({ to: `admin/${m[1]}`, label: m[2] })).concat({ to: "admin/settings", label: "관리 설정" }),
  };
  for (const [menu, list] of Object.entries(web)) {
    const mine = ASK_SCREENS.filter((s) => s.menu === menu);
    ok(list.length > 2, `${menu}: 화면 파일에서 목록을 읽지 못함(모양이 바뀌었으면 이 시험의 읽는 법을 고친다)`);
    eq(mine.map((s) => s.to).sort(), [...new Set(list.map((x) => x.to))].sort(), `${menu} 화면 주소`);
    for (const x of list) {
      const s = mine.find((y) => y.to === x.to)!, names = [x.label, ...cls.filter((c) => c.to === x.to).map((c) => c.label)];
      ok(names.includes(s.name), `${x.to}: 화면은 '${names.join("' 또는 '")}', 표는 '${s.name}'`);
      if (x.need) eq(s.any[0][1], x.need, `${x.to} 권한 단계`);
      if (x.area) eq(s.any[0][0], x.area, `${x.to} 영역`);
    }
  }
  const adm = read("web/src/areas/admission/tabs.ts") + read("web/src/areas/admission/settings.ts");
  for (const s of ASK_SCREENS.filter((x) => ["record", "essay", "interview", "apply"].includes(x.menu))) ok(adm.includes(`"${s.name}"`), `입시 화면 이름 '${s.name}' 이 화면 파일에 없음`);
  const menu = read("web/src/shared/core/menu.ts");
  for (const [k, n] of Object.entries(ASK_MENUS)) ok(menu.includes(`key: "${k}", name: "${n}"`), `메뉴 ${k} 이름`);
  // 안내의 [이 화면으로 가기]가 가는 곳은 모두 이 표에 있다(없으면 권한을 가릴 수 없다)
  for (const t of ASK_TASKS) for (const s of t.steps) if (s.to) ok(ASK_SCREENS.some((x) => s.to === x.to || s.to!.startsWith(`${x.to}/`) || s.to!.startsWith(`${x.to}?`) || s.to === x.menu), `${t.id}: ${s.to} 가 화면 표에 없음`);
});

/** 물음 묶음을 재기: 맞음 = 맞는 화면(또는 그리로 가는 안내)이 답에 있음, 비슷 = '비슷한 것'에 있음, 틀림 = 답은 했는데 맞는 화면이 없음 */
function measure(list: { id: string; ws: string; say: string; ok: RegExp[] }[]) {
  const r = { good: 0, near: 0, none: 0, wrong: [] as string[] };
  for (const t of list) {
    const v = { ...OWNER, ws: t.ws === "A" ? "weiz" : "yonsei", can: (a: string) => !(t.ws === "A" ? ["scores_diag", "bank", "daily"] : ["scores_mock", "class", "scores_weekly"]).includes(a) };
    const f = find(t.say, v), said = [...f.screens, ...f.tasks];
    const hit = (h: Hit) => (h.screen ? [h.screen.to] : h.task!.steps.some((s) => s.to) ? h.task!.steps.flatMap((s) => s.to ?? []) : [h.menu]).some((x) => t.ok.some((re) => re.test(x)));
    if (said.some(hit)) r.good++; else if (said.length) r.wrong.push(`${t.id} ${t.say}`); else if (f.near.some(hit)) r.near++; else r.none++;
  }
  return r;
}
const show = (name: string, r: ReturnType<typeof measure>) => console.log(`  ${name}: 맞음 ${r.good} · 비슷한 것 ${r.near} · 못 찾음 ${r.none} · 틀린 답 ${r.wrong.length}`);

Deno.test("찾기: 선생님이 부르는 말 98줄 — 틀린 답 0, 맞음과 비슷한 것이 줄지 않는다", () => {
  const re = (at: string) => new RegExp(`^${at.replace(/^\^/, "").replace(/\/:id.*$/, "").replace(/\/(now|fill|item)$/, "").replace(/\$$/, "").replace(/:n/g, "\\d+")}$`);
  const r = measure((JSON.parse(read("tools/find-audit/tasks.json")).tasks as J[]).map((t) => ({ id: t.id, ws: t.ws, say: t.say, ok: [t.at, ...(t.or ?? []).map((o: J) => o.at)].map(re) })));
  show("98줄", r);
  eq(r.wrong, [], "틀린 답은 못 찾음보다 나쁘다. 자신 없으면 '비슷한 것'으로 내린다");
  ok(r.good >= 66 && r.good + r.near >= 92, `맞음 ${r.good}(66 이상) · 비슷한 것까지 ${r.good + r.near}(92 이상)`);
});

// ask_says.json = 안내 글 · 비슷한 말 표를 보지 않고 메뉴 이름만 보고 먼저 지은 물음(줄임말 · 오타 · 옛 이름 · 없는 일 포함). at 이 빈 줄은 답이 없어야 맞는 물음.
//   처음 보는 말에 얼마나 답하는지를 재는 자료라 98줄보다 값이 낮은 것이 정상이다. 답을 맞추려고 물음을 고치지 않는다.
Deno.test("찾기: 처음 보는 물음 세 묶음 — 없는 일에 답하지 않고, 틀린 답이 늘지 않는다", () => {
  const says = JSON.parse(read("tests/server/ask_says.json")) as Record<string, J[]>;
  const least: Record<string, [number, number, string[]]> = { "첫 묶음": [38, 68, []], "둘째 묶음": [15, 60, []], "셋째 묶음": [14, 53, []] }; // [맞음, 비슷한 것까지, 알고 두는 틀린 답]
  eq(Object.keys(says), Object.keys(least));
  for (const [name, list] of Object.entries(says)) {
    for (const t of list) for (const at of t.at) ok(ASK_SCREENS.some((s) => s.to === at.split("?")[0]), `${t.id}: ${at} 가 화면 표에 없음`);
    const r = measure(list.map((t) => ({ id: t.id, ws: t.ws, say: t.say, ok: t.at.map((a: string) => new RegExp(`^${a.replaceAll("?", "\\?")}$`)) }))), [g, n, known] = least[name];
    show(name, r);
    eq(r.wrong.map((x) => x.split(" ")[0]).filter((x) => !known.includes(x)), [], r.wrong.join(" / "));
    ok(r.good >= g && r.good + r.near >= n, `${name}: 맞음 ${r.good}(${g} 이상) · 비슷한 것까지 ${r.good + r.near}(${n} 이상)`);
  }
});

Deno.test("말 다루기: 줄임말 · 붙여 쓴 말 · 오타 · 안 넣은 것, 고장 물음과 메뉴가 갈리는 물음은 답하지 않음", () => {
  eq(words("모고 성적표 뽑아서"), words("모의고사 결과지 인쇄"));
  eq(words("점수 안 넣은 학생"), ["점수", "미입력", "학생"]);
  eq([words("점수 넣는 학생"), words("미입력 학생")], [["점수", "입력", "학생"], ["미입력", "학생"]]);
  ok(seen("모의고사점수입력").every((x) => !x.startsWith("?")), `붙여 쓴 말: ${seen("모의고사점수입력")}`);
  ok(seen("학셍 명단").includes("학생"), `오타: ${seen("학셍 명단")}`);
  ok(!seen("퇴근 전에").includes("최근") && !seen("접수 현황").includes("점수"), "다른 낱말을 오타로 보지 않음");
  eq([words("시험 안 본 학생"), words("제출안한 사람"), words("예전 걸로 돌릴 수 있어요")], [["시험", "미응시", "학생"], ["제출", "미입력", "사람"], ["되돌리기"]]);
  eq([words("점수가 떨어진 학생"), words("떨어진 학생")], [["점수", "하락", "학생"], ["합격", "학생"]], "점수가 떨어진 것과 시험에 떨어진 것");
  eq([words("어제 쓴 보고 고치기"), words("오늘 보고 싶은데")], [["일일보고", "고치기"], ["오늘"]], "보고(글)와 보고(보다)");
  const near = find("생기부 관련해서 뭐가 있나요", OWNER).near.map((h) => h.screen?.to ?? h.task!.steps[h.step].to), to = near.filter((x) => x);
  ok(near.length > 0 && new Set(to).size === to.length, `메뉴를 부르면 그 메뉴는 보이고, 같은 곳을 두 번 보이지 않음: ${near}`);
  eq([find("이번 주 로또 번호", OWNER).near.length, find("모의면접 점수 넣는 곳", { ...OWNER, ws: "yonsei" }).screens.length], [0, 0], "흔한 낱말 하나 · 점수 칸이 없는 화면");
  const n = (q: string) => { const f = find(q, OWNER); return f.tasks.length + f.screens.length; };
  ok(n("모의고사 점수 입력") > 0);
  eq([n("모의고사 점수 입력이 안 눌려요"), n("담당 선생님 고치기"), n("내신 문항 사진 올리면 알아서 입력돼?")], [0, 0, 0]);
});

Deno.test("찾기: 상관없는 물음은 못 찾음, 볼 수 없는 화면은 어떤 말로도 나오지 않음", () => {
  for (const q of ["오늘 점심 뭐 먹지", "내일 날씨 알려줘", "주식 추천해줘", "asdf qwer", "안녕하세요", "차량 운행표 어디 있어요", "ㅋㅋㅋ", "?!", "어디서 어떻게 하나요"]) {
    const f = find(q, OWNER);
    eq([f.tasks.length, f.screens.length], [0, 0], q);
  }
  const vs = [only("weiz", {}), only("weiz", { scores_mock: 1 }), only("yonsei", { daily: 1 }), only("weiz", { class: 2, scores_weekly: 1 })];
  const asks = [...ASK_SCREENS.map((s) => `${ASK_MENUS[s.menu]} ${s.name}`), ...ASK_TASKS.map((t) => t.title)];
  for (const v of vs) for (const q of asks) {
    const f = find(q, v);
    for (const h of [...f.screens, ...f.near]) if (h.screen) ok(seeScreen(h.screen, v), `${q} → ${h.screen.to}`);
    for (const h of [...f.tasks, ...f.near]) if (h.task) ok(!h.task.owner && (!h.task.ws || h.task.ws === v.ws) && (!h.task.need || v.can(...h.task.need)), `${q} → ${h.task.id}`);
  }
});

Deno.test("AI 고르기: 이름 · 숫자 · 메일을 가리고, 목록 밖 번호는 버린다", async () => {
  const { askPrompt, hide, pickOf } = await import("../../supabase/functions/api/lib/ask_ai.ts");
  eq(hide("가상하나 학생 010-1234-5678 a@test.kr 점수 92점 3번", ["가상하나", "가상", "가"]), "[이름] 학생 [숫자] [메일] 점수 92점 3번");
  eq([pickOf({ n: 1 }, 3), pickOf({ n: 3 }, 3), pickOf({ n: 0 }, 3), pickOf({ n: 4 }, 3), pickOf({ n: "1" }, 3), pickOf({ n: 1.5 }, 3), pickOf(null, 3), pickOf([], 3)], [0, 2, null, null, null, null, null, null]);
  ok(askPrompt("물음 \"따옴표\"", ["가", "나"]).includes('1. 가\n2. 나\n물음: "물음 \\"따옴표\\""'));
});

Deno.test({ name: "서버: 권한 · 작업공간마다 다른 답, 틀린 물음, AI 켜고 끄기", ...opts, fn: async (t) => {
  const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
  const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
  const ask = async (who: string, q: unknown, ws: unknown = "weiz", more: J = {}): Promise<{ status: number; json: J }> => {
    const r = await handle(new Request("http://x/api", { method: "POST", headers: { origin: Deno.env.get("WHUB_ALLOWED_ORIGINS")!.split(",")[0], "content-type": "application/json" }, body: JSON.stringify({ action: "guideAsk", token: `ask-${who}`, ws, q, ...more }) }));
    return { status: r.status, json: await r.json() };
  };
  const good = async (who: string, q: string, ws = "weiz") => { const r = await ask(who, q, ws); eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
  const shown = (r: J) => JSON.stringify([r.guide, r.screens, r.more]);
  const was = await sql`select workspace_id, area, ready from core.workspace_areas`;
  const wasSet = await sql`select key, value from core.settings where key in ('ask_ai', 'gemini_key', 'gemini_model', 'gemini_models')`;
  const [{ last }] = await sql`select coalesce(max(id), 0)::int as last from core.ask_misses`; // 못 찾은 물음(이 시험이 만든 줄만 끝에 지운다)
  const real = globalThis.fetch;
  try {
    await sql`update core.workspace_areas set ready = area in ('students', 'scores_mock', 'scores_naesin', 'analysis', 'class', 'scores_weekly', 'admission') where workspace_id = 'weiz'`;
    await sql`update core.workspace_areas set ready = area in ('students', 'scores_naesin', 'analysis', 'daily', 'admission') where workspace_id = 'yonsei'`;
    const users: [string, boolean, [string, string, string][]][] = [["owner", true, []], ["none", false, []],
      ["mview", false, [["weiz", "scores_mock", "viewer"]]], ["mock", false, [["weiz", "scores_mock", "editor"]]],
      ["cls", false, [["weiz", "class", "editor"], ["weiz", "scores_weekly", "editor"], ["yonsei", "daily", "editor"]]]];
    for (const [u, own, ms] of users) {
      await sql`insert into core.users (email, name, is_owner, status) values (${`ask-${u}@test.kr`}, ${`가상계정${u}`}, ${own}, 'approved')`;
      await sql`insert into core.sessions (token_hash, email, expires_at) values (${await sha256(`ask-${u}`)}, ${`ask-${u}@test.kr`}, now() + interval '1 hour')`;
      for (const [ws, area, role] of ms) await sql`insert into core.memberships (email, workspace_id, area, role) values (${`ask-${u}@test.kr`}, ${ws}, ${area}, ${role})`;
    }

    await t.step("답 = 걸음 글 그대로 + 맞는 걸음 + 갈 주소", async () => {
      const r = await good("mock", "잘못 넣은 모의고사 점수 되돌리기");
      const src = ASK_TASKS.find((x) => x.id === r.guide.key)!;
      eq([r.kind, r.via, r.guide.key, r.guide.menu], ["guide", "find", "m-undo", "모의고사"]);
      eq(r.guide.steps.map((s: J) => s.text), src.steps.map((s) => s.text), "안내 글 그대로");
      ok(r.guide.best >= 1 && r.guide.best <= src.steps.length);
      ok(r.guide.steps.some((s: J) => s.href?.startsWith("#/weiz/mock")), "주소에 작업공간이 붙음");
      const s = await good("cls", "등급 매기는 잣대를 고치기");
      ok(!shown(s).includes("평가·경보 기준"), "관리 권한 화면은 입력 권한에 보이지 않음");
      ok(shown(await good("owner", "등급 매기는 잣대를 고치기")).includes("#/weiz/class/0/rules"), "원장은 보임");
    });

    await t.step("권한마다 다른 답: 못 보는 것은 '모름'과 똑같은 글", async () => {
      const q = "모의고사 만점 배점 고치기", none = await good("none", "차량 운행표 어디 있어요");
      ok(shown(await good("mock", q)).includes("mock/0/settings"), "입력 권한은 모의고사 설정이 보임");
      ok(!shown(await good("mview", q)).includes("mock/0/settings"), "보기 권한은 안 보임");
      eq([none.kind, none.more], ["none", []]);
      for (const [who, ask1] of [["none", q], ["none", "새로 온 선생님 권한 주기"], ["mview", "실전특강 출결 입력"], ["mock", "변경 기록 누가 고쳤는지 모두 보기"]]) {
        const r = await good(who, ask1);
        ok(!/admin|class|mock\/0\/settings/.test(shown(r)), `${who}: ${ask1} → ${shown(r)}`);
        if (who === "none") eq(r, none, "모르는 물음과 응답 전체가 같음(있다는 것도 알리지 않음)");
      }
    });

    await t.step("닫힌 영역은 원장에게도 나오지 않음(위 띠 메뉴와 같음)", async () => {
      ok(shown(await good("owner", "이번 주 출결 입력")).includes("class/0/week"));
      await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`;
      ok(!shown(await good("owner", "이번 주 출결 입력")).includes("class/"));
      await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly')`;
    });

    await t.step("두 작업공간: 같은 물음에 그 작업공간 것만", async () => {
      const q = "자소서 첨삭", a = await good("owner", q), b = await good("owner", q, "yonsei");
      ok(shown(a).includes("#/weiz/essay") && !shown(a).includes("yonsei"));
      ok(shown(b).includes("#/yonsei/essay") && !shown(b).includes("weiz") && !shown(b).includes("영재학교"));
      const d = "오늘 상담 등록한 것 적기";
      ok(shown(await good("cls", d, "yonsei")).includes("#/yonsei/daily"), "B 는 일일보고");
      ok(!shown(await good("cls", d)).includes("daily"), "A 에는 일일보고가 없음");
      eq((await good("mock", "모의고사 점수 입력", "yonsei")).kind, "none", "A 권한은 B 에서 쓰이지 않음");
    });

    await t.step("고른 안내(key): 볼 수 있는 것만, 볼 수 없는 것과 없는 것은 같은 답", async () => {
      eq(new Set(ASK_TASKS.map((x) => x.id)).size, ASK_TASKS.length, "안내 열쇠는 겹치지 않음");
      const r = await ask("mock", undefined, "weiz", { key: "m-undo" }), no = await ask("mock", undefined, "weiz", { key: "a-users" }), none = await ask("mock", undefined, "weiz", { key: "없는열쇠" });
      eq([r.status, r.json.kind, r.json.guide.key, r.json.guide.best], [200, "guide", "m-undo", 1]);
      eq([no.status, no.json], [200, none.json], "원장 전용 안내 = 없는 안내");
    });

    await t.step("틀린 물음: 빈 것 · 글자 아님 · 300자 넘음 · 없는 작업공간 · 로그인 없음", async () => {
      for (const q of ["", "   ", null, undefined, 3, ["가"], { a: 1 }]) eq((await ask("mock", q)).status, 400, JSON.stringify(q));
      eq((await ask("mock", "가".repeat(300))).status, 200);
      const long = await ask("mock", "모의고사 점수 ".repeat(5000));
      eq([long.status, long.json.error], [400, "물음은 300자까지입니다. 줄여서 다시 물어보세요."]);
      eq([(await ask("mock", "점수", "nope")).status, (await ask("mock", "점수", "")).status, (await ask("x", "점수")).status], [404, 404, 401]);
      for (const menu of ["mock", "없는메뉴", 7, null, "constructor"]) eq((await ask("mock", "모의고사 점수 입력", "weiz", { menu })).status, 200, `메뉴 ${menu}`);
      eq((await good("mock", "' or 1=1; drop table x -- 점심")).kind, "none");
    });

    await t.step("AI: 꺼져 있으면 부르지 않음 → 켜면 가린 글로 묻고, 답은 안내 글 → 실패 · 엉뚱한 번호면 찾기 결과", async () => {
      const sent: string[] = [];
      let n: unknown = 0, bad = false;
      globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
        if (!String(u).startsWith("https://generativelanguage.googleapis.com/")) return await real(u, init);
        sent.push(JSON.parse(String(init?.body)).contents[0].parts[0].text);
        return bad ? new Response("{}", { status: 400 }) : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ n }) }] } }] }));
      }) as typeof fetch;
      const q = "가상민준 010-1234-5678 차량 운행표";
      const put = (k: string, v: string) => sql`insert into core.settings (key, value) values (${k}, ${sql.json(v)}) on conflict (key) do update set value = excluded.value`;
      await sql`insert into people.students (workspace_id, name, created_by) values ('weiz', '가상민준', 'ask-test')`;
      await put("gemini_key", "test-key"); await put("gemini_model", "test-model");
      const off = await good("mock", q);
      eq([off.kind, sent.length], ["none", 0], "키가 있어도 ask_ai 를 켜지 않으면 부르지 않음");
      await put("ask_ai", "on");
      n = 1;
      const on = await good("mock", q);
      eq([on.kind, on.via, sent.length], ["guide", "ai", 1]);
      ok(sent[0].endsWith('물음: "[이름] [숫자] 차량 운행표"'), "이름 · 전화번호를 가림");
      ok(!sent[0].includes("실전특강") && !sent[0].includes("계정"), "볼 수 없는 안내 제목은 보내지 않음");
      eq(on.guide.steps[0].text, ASK_TASKS.find((x) => x.id === on.guide.key)!.steps[0].text, "답은 안내 글 그대로");
      await good("mock", "모의고사 점수 입력");
      await good("none", "새로 온 선생님 권한 주기");
      eq(sent.length, 1, "찾기로 답했거나 볼 수 없는 것을 물은 때는 부르지 않음");
      for (const x of [0, 999, "1", null]) { n = x; eq(await good("mock", q), off, `번호 ${x}`); }
      bad = true; eq(await good("mock", q), off, "AI 오류면 찾기 결과"); bad = false;
      const logs = await sql`select detail from core.audit_log where action = '물어보기 AI' and email = 'ask-mock@test.kr'`;
      eq([logs.length, logs[0].detail], [6, { chars: q.length }], "기록에는 글자 수만");
      // 같은 순간 12번: 1분 10번까지만 AI 로 가고, 넘친 물음도 오류 없이 찾기 결과로 답함
      n = 1; const before = sent.length;
      await race(["guideAsk"], { statuses: Array(12).fill(200), calls: same(12, () => ask("cls", q)) });
      eq([sent.length - before, (await sql`select count(*)::int as n from core.audit_log where action = '물어보기 AI' and email = 'ask-cls@test.kr'`)[0].n], [10, 10]);
    });
  } finally {
    globalThis.fetch = real;
    await sql`delete from core.ask_misses where id > ${last}`;
    await sql`delete from core.audit_log where email like 'ask-%@test.kr'`;
    await sql`delete from people.students where created_by = 'ask-test'`;
    await sql`delete from core.users where email like 'ask-%@test.kr'`;
    await sql`delete from core.settings where key in ('ask_ai', 'gemini_key', 'gemini_model', 'gemini_models')`;
    for (const s of wasSet) await sql`insert into core.settings (key, value) values (${s.key}, ${sql.json(s.value)})`;
    for (const a of was) await sql`update core.workspace_areas set ready = ${a.ready} where workspace_id = ${a.workspace_id} and area = ${a.area}`;
    await sql.end();
  }
}});
