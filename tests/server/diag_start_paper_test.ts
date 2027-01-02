// 온라인 진단: 시작할 때의 시험지로 풀고 채점(0065 assess.snaps · lib/diag_paper.ts, 총괄 결정 2027-01-01).
//   ① 푸는 중에 정답 · 보기 · 배점 · 질문 · 듣기를 고치거나 문항을 삭제해도 처음 것으로 보이고 저장되고 채점됨(이어하기도) · 그 뒤 시작한 학생은 고친 것
//   ② 학생에게 가는 답에 정답이 없음 ③ 한 벌이 없는 옛 응시는 전처럼 지금 문항 ④ 0065 을 넣어도 이미 낸 응시의 점수 · 합계 · 보이는 값이 그대로
//   ⑤ 같은 내용이면 한 벌 · AI 채점 · 다시 채점 · 채점 관리 · 시험지 복사 · 되살리기 ⑥ 같은 순간 ⑦ 문항이 하나도 없는 시험지로는 시작하지 않음 ⑧ 그 전에 선생님께 알림(발급의 문항 수 · 비우기의 아직 시작하지 않은 학생 수)
// 로컬 Postgres(db_reset 뒤) + 가짜 구글 · 가짜 파일 저장소 · 가짜 AI. 자료는 모두 지어낸 가상 자료.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq, ok } from "node:assert";
import { AI, type J, no, ok200, opts, world } from "./diag_world.ts";
import { race } from "./race.ts";
import { aiIdle } from "../../supabase/functions/api/lib/diag_ai.ts";
import { secretPaths } from "../../supabase/functions/api/lib/diag_exam_rules.ts";

const Wd = await world(8131, 8132);
const { sql, call, W, key, accounts, paper, begin } = Wd;
const parts = async (pid: number) => ok200(await W("owner", "bankQuestions", { paper_id: pid })).questions as J[];
/** 풀고 있는 학생이 있어도 저장(묻는 창에서 [그래도 저장]을 누른 것과 같음) */
const edit = async (pid: number, id: number, v: J) => { const q = (await parts(pid)).find((x) => x.id === id)!; return ok200(await W("owner", "bankQuestionSave", { id, ver: q.ver, values: { ...q, ...v }, taking: 99 })); };
const drop = async (id: number) => ok200(await W("owner", "bankQuestionDelete", { id, ver: (await sql`select ver from bank.questions where id = ${id}`)[0].ver, taking: 99 }));
const load = async (session: string) => ok200(await call({ action: "diagLoad", session }));
const submit = async (session: string, answers: J = {}) => { ok200(await call({ action: "diagSubmit", session, answers })); await aiIdle(); };
const lines = async (attempt: number) => (await sql`select i.no, i.max::float8 as max, s.answer, s.score::float8 as score, s.correct from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = ${attempt} order by i.sort`)
  .map((r) => [r.no, r.max, r.answer, r.score, r.correct]);
const total = async (attempt: number) => { const [a] = await sql`select total_score::float8 as t, max_score::float8 as m from assess.attempts where id = ${attempt}`; return [a.t, a.m]; };
const snaps = async (pid: number) => (await sql`select s.kind, count(*)::int as n from assess.snaps s join bank.papers p on p.assessment_id = s.assessment_id where p.id = ${pid} group by 1 order by 1`).map((r) => [r.kind, r.n]);
/** 0065 앞에 시작한 응시처럼 한 벌을 뗌 */
const old = (attempt: number) => sql`update assess.items set snap_id = null, bundle_snap_id = null where id in (select item_id from assess.item_scores where attempt_id = ${attempt})`;
/** 남은 시간처럼 부를 때마다 달라지는 값과 짧은 주소는 빼고 */
const still = (r: J) => { const { remaining_sec: _r, images: _i, audio_urls: _a, now: _n, ...x } = r; return x; };
const grade = async (attempt: number) => ok200(await W("de", "diagGradeGet", { attempt_id: attempt })).items as J[];

interface Line { no: number; what: string; v: string; want: string }
/** 총괄이 실제 DB 에서 돌릴 확인 문장을, 있던 표를 읽기만 하고 우리 함수는 부를 수 없고 새 표는 읽을 권한이 없는 자리로 돌려 봄(끝나면 모두 되돌림) */
async function look(which: "before" | "after", lock = "bypassrls"): Promise<Line[]> {
  const file = await Deno.readTextFile(new URL(`../../tools/migrate/sql/diag_start_paper_${which}.sql`, import.meta.url));
  eq(file.replace(/^--.*$/gm, "").split(";").filter((x) => x.trim()).length, 1, "문장 하나");
  let out: Line[] = [];
  const undo = new Error("되돌림");
  await sql.begin(async (tx) => {
    await tx.unsafe(`create role wh_look nologin ${lock}; grant usage on schema assess, bank to wh_look; grant select on all tables in schema assess, bank to wh_look;
      revoke execute on all functions in schema assess, bank, core, class, people, org from public;`);
    if (which === "after") await tx.unsafe("revoke all on assess.snaps from wh_look");
    await tx.unsafe("set local role wh_look; set local transaction_read_only = on");
    out = (await tx.unsafe(file)).map((r) => ({ no: r["번호"], what: r["보는 것"], v: r["값"], want: r["이래야 함"] }));
    throw undo;
  }).catch((e: unknown) => { if (e !== undo) throw e; });
  return out;
}

Deno.test({ name: "준비: 계정 · AI 지시문", ...opts, fn: async () => {
  await accounts("dp");
  await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`;
  await sql`delete from ai.prompts where workspace_id = 'yonsei' and area = 'diag'`;
  await sql`insert into ai.prompts (workspace_id, area, key, version, content) values ('yonsei', 'diag', 'common', 1, '가상 공통'), ('yonsei', 'diag', 'grade', 1, '<<GRADE>>')`;
}});

Deno.test({ name: "① 푸는 중에 다 고쳐도 처음 시험지 그대로: 다시 열기 · 이어하기 · 채점 · AI · 그 뒤 시작한 학생은 고친 시험지", ...opts, fn: async () => {
  const p = await paper("가상 처음 시험지"), [q1, q2, q3, q4] = p.q, a = await begin(p.pid, "가상먼저"), was = still(await load(a.session));
  eq([was.questions.length, was.audio_left], [4, { [p.bundle]: 2 }]);
  await edit(p.pid, q1, { answer: "1", choices: ["나", "가", "라"], score: 9, title_html: "가상 고친 듣기 질문" });
  await edit(p.pid, q2, { answer: "pear", passage_html: "가상 고친 지문" });
  await edit(p.pid, q3, { title_html: "가상 고친 작문", model_answer: "가상 고친 모범" });
  await edit(p.pid, q4, { qtype: "주관형", choices: [], answer: "가" });
  const b1 = (await sql`select ver, audio_media_id::int as m from bank.bundles where id = ${p.bundle}`)[0];
  ok200(await W("owner", "bankBundleSave", { id: p.bundle, ver: b1.ver, values: { title: "가상 고친 묶음", question_ids: [q1], audio_max_play: 1, audio_media_id: b1.m } }));
  eq(still(await load(a.session)), was, "다시 열어도 글 · 보기 · 유형 · 듣는 횟수가 처음 것");
  for (const left of [1, 0]) eq(ok200(await call({ action: "diagAudioPlay", session: a.session, bundle_id: p.bundle, heard: 1 - left })).left, left, "처음 정한 두 번을 들음");
  // 그만두고 이어하기 코드로 다시 들어와도
  ok200(await call({ action: "diagSave", session: a.session, quit: true, answers: { [q1]: "2" } }));
  const code = ok200(await W("de", "diagSessionResume", { id: a.id })).code as string, again = ok200(await call({ action: "diagStart", code, name: "가상먼저" })).session as string;
  const back = still(await load(again)); eq([back.questions, back.bundles, back.responses], [was.questions, was.bundles, { [q1]: "2" }], "이어하기도 처음 시험지");
  // 뒤에 시작한 학생은 고친 것
  const b = await begin(p.pid, "가상나중"), now = await load(b.session);
  eq(now.questions.map((q: J) => [q.title_html, q.qtype, q.choices.length]), [["가상 고친 듣기 질문", "객관형", 3], ["가상 독해 질문", "주관형", 0], ["가상 고친 작문", "주관형", 0], ["가상 문법 질문", "주관형", 0]]);
  eq([now.bundles[0].title, now.audio_left], ["가상 고친 묶음", { [p.bundle]: 1 }]);
  AI.calls.length = 0; AI.score = 3;
  await submit(again, { [q2]: "apple", [q3]: "가상 답", [q4]: "1,3" });
  eq(await lines(a.attempt), [["1", 2, "2", 2, true], ["2", 3, "apple", 3, true], ["3", 4, "가상 답", 3, false], ["4", 1, "1,3", 1, true]], "처음 정답 · 처음 배점");
  eq(await total(a.attempt), [9, 10]);
  const sent = AI.calls.join(""); eq([sent.includes("가상 작문 질문"), sent.includes("가상 작문 모범"), sent.includes("가상 고친")], [true, true, false], "AI 에도 처음 질문과 모범답안");
  await submit(b.session, { [q1]: "2", [q2]: "pear" });
  eq((await lines(b.attempt)).slice(0, 2), [["1", 9, "2", 0, false], ["2", 3, "pear", 3, true]], "뒤에 시작한 학생은 고친 정답 · 고친 배점");
}});

Deno.test({ name: "① 푸는 중에 문항을 삭제하거나 시험지를 비워도: 문항이 그대로 보이고 답이 저장되고 그때 정답으로 채점됨 · 채점 관리에도 질문과 정답이 남음 · 되살려도 그대로", ...opts, fn: async () => {
  const p = await paper("가상 삭제 시험지"), [q1, q2, , q4] = p.q, a = await begin(p.pid, "가상삭제"), c = await begin(p.pid, "가상비움"), was = still(await load(a.session));
  await drop(q4);
  eq(still(await load(a.session)), was);
  eq(ok200(await call({ action: "diagSave", session: a.session, answers: { [q4]: "1,3", [q1]: "2" } })).saved, 2, "삭제한 문항의 답도 받음");
  await submit(a.session);
  eq((await lines(a.attempt)).map((x) => x[3]), [2, 0, 0, 1]);
  eq((await grade(a.attempt)).map((x) => [x.title, x.key]), [["가상 듣기 질문", "2"], ["가상 독해 질문", "apple, (red) car"], ["가상 작문 질문", ""], ["가상 문법 질문", "1,3"]]);
  const st = ok200(await W("de", "diagStats", { paper_id: p.pid })).questions as J[]; eq(st.map((x) => [x.no, x.gone]), [["1", false], ["2", false], ["3", false], ["4", true]], "통계는 전과 같이 삭제한 문항을 따로");
  const [n] = await sql`select ver, (select count(*)::int from bank.questions where paper_id = ${p.pid}) as q, (select count(*)::int from bank.bundles where paper_id = ${p.pid}) as b from bank.papers where id = ${p.pid}`;
  ok200(await W("owner", "bankPaperClear", { id: p.pid, ver: n.ver, q_count: n.q, bundle_count: n.b, taking: 99 }));
  eq(still(await load(c.session)).questions, was.questions, "시험지를 비워도");
  eq(ok200(await call({ action: "diagAudioPlay", session: c.session, bundle_id: p.bundle })).left, 1, "묶음이 지워져도 듣기");
  await submit(c.session, { [q1]: "2", [q2]: "red car", [q4]: "3,1" });
  eq((await lines(c.attempt)).map((x) => x[3]), [2, 3, 0, 1]);
  const [t] = await sql`select id::int as id from bank.trash where paper_id = ${p.pid} and restored_at is null order by id desc limit 1`;
  ok200(await W("owner", "bankTrashRestore", { id: t.id }));
  eq((await lines(c.attempt)).map((x) => x[3]), [2, 3, 0, 1], "되살려도 점수 그대로");
  const d = await begin(p.pid, "가상되살림"); eq((await load(d.session)).questions.length, 3, "되살린 뒤 새로 시작");
}});

Deno.test({ name: "② 학생에게 가는 답에 정답 · 모범답안 · 배점이 없음(고치기 전 · 고친 뒤 · 삭제한 뒤)", ...opts, fn: async () => {
  const p = await paper("가상 정답 숨김"), a = await begin(p.pid, "가상숨김"), all: J[] = [await load(a.session)];
  await edit(p.pid, p.q[1], { answer: "secretnew", model_answer: "가상 새 모범답안" }); await drop(p.q[3]);
  all.push(await load(a.session), ok200(await call({ action: "diagSave", session: a.session, answers: { [p.q[0]]: "2" } })), ok200(await call({ action: "diagAudioPlay", session: a.session, bundle_id: p.bundle })), ok200(await call({ action: "diagSubmit", session: a.session })));
  for (const r of all) {
    eq(secretPaths(r), []); const s = JSON.stringify(r);
    for (const bad of ["apple", "secretnew", "모범", "snap", "\"answer", "\"score", "\"max\"", "\"key"]) ok(!s.includes(bad), `${bad}: ${s.slice(0, 300)}`);
  }
  await aiIdle();
}});

Deno.test({ name: "③ 한 벌이 없는 옛 응시(0065 앞에 시작): 전처럼 지금 문항으로 보이고 채점 · 지금 듣기 · 삭제한 문항은 빠지고 0점", ...opts, fn: async () => {
  const p = await paper("가상 옛 응시"), [q1, q2, , q4] = p.q, a = await begin(p.pid, "가상옛날"), was = still(await load(a.session));
  await old(a.attempt); eq(still(await load(a.session)), was, "고치기 전에는 같은 답");
  await edit(p.pid, q1, { answer: "1", title_html: "가상 고친 듣기 질문" }); await drop(q4);
  const l = await load(a.session); eq(l.questions.map((q: J) => [q.no, q.title_html]), [[1, "가상 고친 듣기 질문"], [2, "가상 독해 질문"], [3, "가상 작문 질문"]]);
  eq(ok200(await call({ action: "diagAudioPlay", session: a.session, bundle_id: p.bundle })).left, 1);
  await submit(a.session, { [q1]: "1", [q2]: "apple", [q4]: "1,3" });
  eq((await lines(a.attempt)).map((x) => [x[2], x[3]]), [["1", 2], ["apple", 3], [null, 0], [null, 0]]);
  eq((await grade(a.attempt)).map((x) => [x.title, x.key, x.key_now]), [["가상 고친 듣기 질문", "1", null], ["가상 독해 질문", "apple, (red) car", null], ["가상 작문 질문", "", null], ["", null, null]]);
}});

Deno.test({ name: "④ 0065 을 넣어도 이미 낸 응시는 그대로: 표가 없던 때로 되돌렸다가 다시 넣어 점수 · 합계 · 채점 관리 · 성적표 · 통계를 견줌 · 두 번 넣어도 같음", ...opts, fn: async () => {
  const file = await Deno.readTextFile(new URL("../../supabase/migrations/0065_diag_start_paper.sql", import.meta.url));
  const p = await paper("가상 넣기 앞"), a = await begin(p.pid, "가상앞하나"), b = await begin(p.pid, "가상앞둘");
  await submit(a.session, { [p.q[0]]: "2", [p.q[1]]: "apple", [p.q[2]]: "가상 답", [p.q[3]]: "1" }); await submit(b.session, { [p.q[0]]: "3" });
  await begin(p.pid, "가상아직푸는이"); // 확인 문장의 12번(지금 풀고 있는 응시)
  // 파일에 적은 되돌리는 문장 그대로
  const undo = file.split("\n").filter((l) => /^--   (alter table assess\.items drop|drop table)/.test(l)).map((l) => l.slice(5)).join("\n"); eq(undo.split(";").length, 3, undo);
  await sql.unsafe(undo);
  const sums = async () => (await sql`select (select md5(string_agg(a::text, ',' order by a.id)) from assess.attempts a) as a, (select md5(string_agg(s::text, ',' order by s.attempt_id, s.item_id)) from assess.item_scores s) as s,
    (select md5(string_agg((to_jsonb(i) - 'snap_id' - 'bundle_snap_id')::text, ',' order by i.id)) from assess.items i) as i`)[0];
  const was = { ...(await sums()) }, before = await look("before");
  eq(before.filter((r) => /^\d/.test(r.want)).map((r) => [r.no, r.v === r.want]).slice(0, 3), [[1, true], [2, true], [3, true]], "넣기 전 확인: 새 표 · 새 칸 없음, 값이 달라지는 줄 0");
  eq([before[0].v, (await look("before", "nobypassrls"))[0].v], ["읽음", "못 읽음"], "줄 잠금에 막힌 자리면 그렇게 말함");
  ok(before.some((r) => r.no === 12 && r.what.includes("가상 넣기 앞") && r.v === "1"), `지금 풀고 있는 시험지 ${JSON.stringify(before.filter((r) => r.no === 12))}`);
  for (let i = 0; i < 2; i++) { await sql.unsafe(file); eq({ ...(await sums()) }, was, `${i + 1}번째 넣은 뒤 한 글자도 안 바뀜`); }
  const [n] = await sql`select count(*)::int as n, count(snap_id)::int as f, count(bundle_snap_id)::int as g from assess.items`; eq([n.f, n.g, n.n > 0], [0, 0, true], "두 칸은 비어 있음");
  eq([await total(a.attempt), await total(b.attempt)], [[8, 10], [0, 10]]);
  eq((await grade(a.attempt)).map((x) => [x.title, x.key, x.score]), [["가상 듣기 질문", "2", 2], ["가상 독해 질문", "apple, (red) car", 3], ["가상 작문 질문", "", 3], ["가상 문법 질문", "1,3", 0]]);
  const after = await look("after"), of = (l: Line[], k: number) => l.find((r) => r.no === k)!.v;
  eq(after.filter((r) => /^\d+$/.test(r.want)).map((r) => [r.no, r.v]), after.filter((r) => /^\d+$/.test(r.want)).map((r) => [r.no, r.want]), "넣은 뒤 확인: 이래야 함과 같음");
  eq([of(after, 0), Number(of(after, 4)) > 0, Number(of(after, 7)) > 0], ["읽음", true, true]);
  eq([4, 5, 6, 7, 8, 9, 10, 11].map((k) => of(after, k)), [4, 5, 6, 7, 8, 9, 10, 11].map((k) => of(before, k)), "앞뒤로 같은 여덟 값");
  ok(!/가상앞하나|가상앞둘|가상아직|@/.test(JSON.stringify([before, after])), "이름 · 메일이 나오지 않음");
  // 화면으로 읽기만 해서는 아무것도 바뀌지 않음
  ok200(await W("de", "diagStats", { paper_id: p.pid })); ok200(await W("de", "diagReport", { attempt_id: a.attempt }));
  eq({ ...(await sums()) }, was);
}});

Deno.test({ name: "⑤ 같은 내용이면 한 벌을 같이 씀 · 고친 문항만 새 한 벌 · 채점 관리는 그때 정답과 지금 정답 · 다시 채점은 지금 정답", ...opts, fn: async () => {
  const p = await paper("가상 한 벌"), [q1] = p.q, a = await begin(p.pid, "가상한벌하나"); await begin(p.pid, "가상한벌둘");
  eq(await snaps(p.pid), [["bundle", 1], ["question", 4]]);
  eq((await sql`select count(*)::int as n from assess.items i join bank.papers p on p.assessment_id = i.assessment_id where p.id = ${p.pid}`)[0].n, 4, "시험 문항 줄도 같이 씀");
  await submit(a.session, { [q1]: "3" }); eq((await total(a.attempt))[0], 0);
  await edit(p.pid, q1, { answer: "3" }); // 틀린 정답을 바로잡음
  await begin(p.pid, "가상한벌셋"); eq(await snaps(p.pid), [["bundle", 1], ["question", 5]]);
  const g = (await grade(a.attempt))[0]; eq([g.key, g.key_now, g.score], ["2", "3", 0]);
  const plan = ok200(await W("de", "diagRegrade", { paper_id: p.pid })); eq(plan.rows.map((r: J) => [r.id, r.from, r.to]), [[a.attempt, 0, 2]]);
  eq(ok200(await W("de", "diagRegrade", { paper_id: p.pid, sig: plan.sig })).done, 1); eq((await total(a.attempt))[0], 2);
  // 되돌려 고치면 앞의 한 벌을 다시 씀
  await edit(p.pid, q1, { answer: "2" }); await begin(p.pid, "가상한벌넷"); eq(await snaps(p.pid), [["bundle", 1], ["question", 5]]);
  // 학생 쪽에서 읽을 길이 없음: 서버 역할은 읽고 더하기만
  const g2 = (await sql`select has_table_privilege('whub_app', 'assess.snaps', 'update') as u, has_table_privilege('whub_app', 'assess.snaps', 'delete') as d, relrowsecurity as r from pg_class where oid = 'assess.snaps'::regclass`)[0];
  eq([g2.u, g2.d, g2.r], [false, false, true]);
}});

Deno.test({ name: "⑤ 시험지를 학생 기록까지 복사: 그때의 시험지도 새 시험으로 복사되어, 옛 시험지를 고쳐도 복사본의 채점 관리는 그대로", ...opts, fn: async () => {
  const p = await paper("가상 복사 원본"), a = await begin(p.pid, "가상복사"); await submit(a.session, { [p.q[0]]: "2" });
  await edit(p.pid, p.q[0], { title_html: "가상 고친 뒤 복사" });
  const r = ok200(await W("owner", "bankPaperCopy", { id: p.pid, client_key: key(), records: true })), n = r.id as number;
  const [c] = await sql`select a.id::int as id from assess.attempts a join bank.papers p on p.assessment_id = a.assessment_id where p.id = ${n}`; ok(c, "응시가 복사됨");
  eq((await grade(c.id)).map((x) => [x.title, x.key, x.score]), (await grade(a.attempt)).map((x) => [x.title, x.key, x.score])); eq((await grade(c.id))[0].title, "가상 듣기 질문");
  eq(await snaps(n), [["bundle", 1], ["question", 4]]);
  const [x] = await sql`select count(*)::int as n from assess.items i join assess.snaps s on s.id = i.snap_id where s.assessment_id <> i.assessment_id`; eq(x.n, 0, "다른 시험의 한 벌을 가리키지 않음");
}});

Deno.test({ name: "⑥ 같은 순간: 둘이 함께 시작 · 시작과 문항 고치기 → 한 벌이 겹치지 않고, 시작한 학생은 고치기 앞이나 뒤 하나로만 채점됨", ...opts, fn: async () => {
  await race(["diagStart", "bankQuestionSave"], { rounds: 6, ok: 3,
    setup: async (i) => {
      const p = await paper(`가상 겹침 ${i}`), c = await Promise.all([1, 2].map((n) => Wd.issue(p.pid, `가상겹침${n}`))), q = (await parts(p.pid))[0];
      return { p, c, q };
    },
    calls: [(s) => call({ action: "diagStart", code: s.c[0].code, name: "가상겹침1" }), (s) => call({ action: "diagStart", code: s.c[1].code, name: "가상겹침2" }),
      (s) => W("owner", "bankQuestionSave", { id: s.q.id, ver: s.q.ver, values: { ...s.q, answer: "3", score: 7 }, taking: 99 })],
    check: async (rs, s) => {
      const n = await snaps(s.p.pid); ok(n[1][1] === 4 || n[1][1] === 5, JSON.stringify(n));
      for (const k of [0, 1]) {
        await submit(rs[k].json.session, { [s.q.id]: "3" });
        const [x] = await sql`select i.max::float8 as max, s.score::float8 as score from assess.diag_sessions d join assess.item_scores s on s.attempt_id = d.attempt_id join assess.items i on i.id = s.item_id where d.id = ${s.c[k].id} and i.no = '1'`;
        ok((x.max === 2 && x.score === 0) || (x.max === 7 && x.score === 7), `앞 정답과 새 배점이 섞임: ${JSON.stringify(x)}`);
      }
    } });
}});

Deno.test({ name: "⑦ 비운 시험지: 시작은 까닭을 알리고 받지 않음(시작한 응시 · 쓴 코드 없음) · 되살리면 그 코드로 시작 · 이미 시작한 학생은 비운 뒤에도 그대로", ...opts, fn: async () => {
  const p = await paper("가상 빈 시험지"), SAME = crypto.randomUUID(), before = await Wd.issue(p.pid, "가상먼저시작"), late = await Wd.issue(p.pid, "가상비운뒤");
  const first = () => call({ action: "diagStart", code: before.code, name: "가상먼저시작", start_key: SAME }), go = () => call({ action: "diagStart", code: late.code, name: "가상비운뒤" });
  const s1 = ok200(await first()).session as string, was = still(await load(s1)); eq(was.questions.length, 4);
  ok200(await W("owner", "bankPaperClear", { id: p.pid, ver: (await sql`select ver from bank.papers where id = ${p.pid}`)[0].ver, taking: 1 }));
  // 비운 뒤: 아직 시작하지 않은 학생
  const row = async () => (await sql`select status, attempt_id, started_at, session_hash, fails, ver, (select count(*)::int from assess.attempts a join bank.papers b on b.assessment_id = a.assessment_id where b.id = ${p.pid}) as n from assess.diag_sessions where id = ${late.id}`)[0];
  const r0 = await row();
  for (let i = 0; i < 2; i++) {
    const r = await go(); eq([r.status, r.json.code], [409, "no_questions"]);
    eq(r.json.error, "이 시험지에는 아직 문항이 없어 시작할 수 없습니다. 손을 들어 선생님께 알려 주세요.");
  }
  eq(await row(), r0, "코드 · 응시 줄이 그대로"); eq([r0.status, r0.attempt_id, r0.fails, r0.n], ["open", null, 0, 1]);
  // 이미 시작한 학생: 다시 열기 · 시작의 답을 잃고 다시 보냄 · 이어하기 코드 · 제출
  eq(still(await load(s1)), was); eq(ok200(await first()).session, s1, "같은 브라우저가 다시 보낸 시작은 그 응시로");
  ok200(await call({ action: "diagSave", session: s1, quit: true, answers: { [p.q[0]]: "2" } }));
  const code = ok200(await W("de", "diagSessionResume", { id: before.id })).code as string, s2 = ok200(await call({ action: "diagStart", code, name: "가상먼저시작" })).session as string;
  eq((await load(s2)).questions, was.questions); await submit(s2);
  eq((await lines((await sql`select attempt_id::int as a from assess.diag_sessions where id = ${before.id}`)[0].a)).length, 4);
  // 되살린 뒤: 같은 코드로 시작
  const t = (ok200(await W("owner", "bankTrash", { paper_id: p.pid })).rows as J[]).find((x) => x.kind === "clear")!;
  ok200(await W("owner", "bankTrashRestore", { id: t.id }));
  eq((await load(ok200(await go()).session)).questions.length, 4);
}});

Deno.test({ name: "⑧ 선생님께 알림: 발급 답의 문항 수 · 시험지 목록의 아직 시작하지 않은 학생 수(시작 · 못 쓰게 함 · 기한 지남 · 이어하기는 빼고) · 비우는 사이 늘었으면 지우지 않음", ...opts, fn: async () => {
  const p = await paper("가상 알림 시험지"), issue = async (name: string) => ok200(await W("de", "diagSessionIssue", { client_key: key(), paper_id: p.pid, taker_name: name, grade: "중2", class_name: "" }));
  const row = async () => (ok200(await W("owner", "bankPapers", {})).rows as J[]).find((x) => x.id === p.pid)!;
  eq([(await row()).code_wait, (await issue("가상알림하나")).q_count, (await row()).code_wait], [0, 4, 1]);
  const began = await begin(p.pid, "가상알림시작"), off = await issue("가상알림막음"), past = await issue("가상알림지남");
  ok200(await W("de", "diagSessionRevoke", { id: off.id })); await sql`update assess.diag_sessions set code_expires_at = now() - interval '1 minute' where id = ${past.id}`;
  eq((await row()).code_wait, 1, "시작함 · 못 쓰게 함 · 기한 지남은 세지 않음");
  ok200(await call({ action: "diagSave", session: began.session, quit: true, answers: {} })); ok200(await W("de", "diagSessionResume", { id: began.id }));
  eq((await row()).code_wait, 1, "이어하기 코드는 시작할 때의 시험지로 풀므로 세지 않음");
  const clear = async (code_wait?: number) => ok200(await W("owner", "bankPaperClear", { id: p.pid, ver: (await row()).ver, q_count: 4, bundle_count: 1, taking: 1, code_wait }));
  const r = await clear(0); eq([r.conflict, r.why, r.rows.find((x: J) => x.id === p.pid).code_wait, (await row()).q_count], [true, "codes", 1, 4], "본 수보다 늘었으면 지우지 않고 새 수를 줌");
  const done = await clear(2); eq([done.conflict, (await row()).q_count, (await row()).code_wait], [undefined, 0, 1], "줄어든 것은 막지 않음 · 코드는 남음");
  eq((await issue("가상알림빈")).q_count, 0, "빈 시험지도 발급은 됨");
  // 그 수를 보내지 않는 화면(옛 화면)은 전처럼 비워짐
  const o = await paper("가상 알림 옛 화면"); await Wd.issue(o.pid, "가상옛"); const ov = (await sql`select ver from bank.papers where id = ${o.pid}`)[0].ver;
  eq(ok200(await W("owner", "bankPaperClear", { id: o.pid, ver: ov })).conflict, undefined);
}});

Deno.test({ name: "닫기", ...opts, fn: async () => { await aiIdle(); await sql.end(); } });
