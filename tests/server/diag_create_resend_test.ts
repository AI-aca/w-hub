// 온라인 진단의 새로 만들기 다섯(문항 · 묶음 · 시험지 · 시험지 복사 · 입장 코드)과 응시 기록 고치기: 답만 끊긴 뒤 값을 고쳐 다시 보내기(로컬 Postgres, db_reset 뒤 · 가짜 구글 · 가상 자료).
// 앞 것은 서버에 들어갔는데 화면이 답을 못 받은 경우. 하나만 남고 고친 값이어야 하며, 그사이 다른 분이 고친 것은 덮지 않는다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq } from "node:assert";
import { type J, no, ok200, opts, world } from "./diag_world.ts";

const { sql, call, W, key, accounts, paper, begin } = await world(8117, 8118);
const P: J = {};
/** 고쳐 다시 보낼 때 화면이 같이 보내는 앞 열쇠 */
const after = (...prev: string[]) => ({ client_key: key(), was_keys: prev });
const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, ...opts, fn });

const QV: J = { section: "Reading", qtype: "주관형", difficulty: "중", score: 2, title_html: "가상 새 질문", answer: "apple" };
const putQ = (v: J, more: J, pid = P.pid) => W("owner", "bankQuestionSave", { paper_id: pid, values: v, ...more });
const qs = async (title: string) => (await sql`select id::int as id, score::float8 as s, no from bank.questions where title_html like ${title + "%"} order by id`).map((r) => [r.id, r.s]);
const putB = (v: J, more: J) => W("owner", "bankBundleSave", { paper_id: P.pid, values: v, ...more });
const putP = (v: J, more: J) => W("owner", "bankPaperSave", { values: { classification: "A", target_grade: "중2", time_limit_min: 30, ...v }, ...more });
const papers = async (like: string) => (await sql`select p.id::int as id, p.name, p.classification as c, p.time_limit_min as t, a.title from bank.papers p join assess.assessments a on a.id = p.assessment_id where p.name like ${like + "%"} and p.deleted_at is null order by p.id`).map((r) => [r.id, r.name, r.c, r.t, r.title]);

test("준비: 계정 · 가상 시험지", async () => { await accounts("dc"); Object.assign(P, await paper("가상 만들기 시험지")); });

test("새 문항: 고쳐 다시 보내면 하나 · 고친 값, 늦게 온 앞 것은 덮지 않음, 그대로 다시 보내면 그대로", async () => {
  const k = key(), a = ok200(await putQ(QV, { client_key: k })), m = after(k), b = ok200(await putQ({ ...QV, score: 5 }, m));
  eq([b.id, await qs("가상 새 질문")], [a.id, [[a.id, 5]]]);
  eq(ok200(await putQ({ ...QV, score: 5 }, m)).again, true);
  eq(ok200(await putQ(QV, { client_key: k })).again, true, "늦게 온 앞 것");
  ok200(await putQ({ ...QV, score: 6 }, after(k, m.client_key)));
  eq(await qs("가상 새 질문"), [[a.id, 6]], "두 번 고침");
  const k2 = key(), c = ok200(await putQ({ ...QV, title_html: "가상 늦은 질문", score: 3 }, after(k2)));
  ok200(await putQ({ ...QV, title_html: "가상 늦은 질문" }, { client_key: k2 }));
  eq(await qs("가상 늦은 질문"), [[c.id, 3]], "앞 것이 더 늦게 닿음");
});

test("새 문항: 그사이 고친 문항은 덮지 않고 알림 · 그사이 삭제했으면 새로 만듦 · 다른 분의 열쇠로는 못 고침", async () => {
  const v = { ...QV, title_html: "가상 겹친 질문" }, k = key(), a = ok200(await putQ(v, { client_key: k }));
  ok200(await W("owner", "bankQuestionSave", { id: a.id, ver: 1, values: { ...v, score: 4 } }));
  eq(no(await putQ({ ...v, score: 5 }, after(k)), 409).sent_changed, true);
  eq(await qs("가상 겹친 질문"), [[a.id, 4]]);
  ok200(await W("owner", "bankQuestionDelete", { id: a.id, ver: 2 }));
  const b = ok200(await putQ({ ...v, score: 5 }, after(k)));
  eq(await qs("가상 겹친 질문"), [[b.id, 5]], "삭제 뒤");
  await sql`update core.resends set created_by = 'other@test.kr' where ref like ${b.id + "%"} and action = 'bankQuestionSave'`;
  ok200(await putQ({ ...v, score: 1 }, after(k)));
  eq((await qs("가상 겹친 질문")).length, 2, "남의 열쇠");
});

test("새 문항: 학생이 풀고 있으면 고치기 전에 묻고, 알고 보내면 고침(하나)", async () => {
  const p = await paper("가상 푸는 시험지"), v = { ...QV, title_html: "가상 푸는 질문" }, k = key(), a = ok200(await putQ(v, { client_key: k }, p.pid));
  await begin(p.pid, "가상푸는이");
  const m = after(k), ask = ok200(await putQ({ ...v, answer: "pear" }, { ...m, taking: 0 }, p.pid));
  eq([ask.taking, await qs("가상 푸는 질문")], [1, [[a.id, 2]]]);
  ok200(await putQ({ ...v, answer: "pear", score: 3 }, { ...after(k, m.client_key), taking: ask.taking }, p.pid));
  eq(await qs("가상 푸는 질문"), [[a.id, 3]]);
});

test("새 묶음: 고쳐 다시 보내면 하나 · 묶은 문항도 고친 대로 · 그사이 다른 분이 넣은 문항은 그대로 · 그사이 고친 묶음은 덮지 않음", async () => {
  const [q1, q2, q3] = [P.q[1], P.q[2], P.q[3]], v = { title: "가상 새 묶음", question_ids: [q1, q2], audio_max_play: 1 }, k = key();
  const a = ok200(await putB(v, { client_key: k }));
  await sql`update bank.questions set bundle_id = ${a.id}, updated_by = 'other@test.kr' where id = ${q3}`;
  const b = ok200(await putB({ ...v, title: "가상 새 묶음 둘", question_ids: [q2] }, after(k)));
  const now = (await sql`select id::int as id, title from bank.bundles where title like '가상 새 묶음%'`).map((r) => [r.id, r.title]);
  const inB = (await sql`select id::int as id from bank.questions where bundle_id = ${a.id} order by id`).map((r) => r.id);
  eq([b.id, now, inB], [a.id, [[a.id, "가상 새 묶음 둘"]], [q2, q3]]);
  const k2 = key(), c = ok200(await putB({ ...v, title: "가상 겹친 묶음", question_ids: [] }, { client_key: k2 }));
  ok200(await W("owner", "bankBundleSave", { id: c.id, ver: 1, values: { title: "가상 겹친 묶음 고침", audio_max_play: 1 } }));
  eq(no(await putB({ ...v, title: "가상 겹친 묶음 셋", question_ids: [q2] }, after(k2)), 409).sent_changed, true);
  eq((await sql`select title from bank.bundles where id = ${c.id}`)[0].title, "가상 겹친 묶음 고침");
});

test("새 시험지: 이름 · 구분 · 시간을 고쳐 다시 보내면 하나, 시험 이름도 같이 · 그사이 고쳤으면 덮지 않음 · 그사이 삭제했으면 새로", async () => {
  const k = key(), a = ok200(await putP({ name: "가상 새지 하나" }, { client_key: k }));
  const b = ok200(await putP({ name: "가상 새지 둘", classification: "B", time_limit_min: 45 }, after(k)));
  eq([b.id, await papers("가상 새지")], [a.id, [[a.id, "가상 새지 둘", "B", 45, "가상 새지 둘"]]]);
  const k2 = key(), c = ok200(await putP({ name: "가상 겹친지" }, { client_key: k2 }));
  no(await putP({ name: "가상 새지 둘" }, after(k2)), 409, "이미 있는 이름");
  ok200(await W("owner", "bankPaperSave", { id: c.id, ver: 1, values: { name: "가상 겹친지 고침", classification: "A", target_grade: "중2", time_limit_min: 30 } }));
  eq(no(await putP({ name: "가상 겹친지 셋" }, after(k2)), 409).sent_changed, true);
  ok200(await W("owner", "bankPaperDelete", { id: c.id, ver: 2 }));
  const d = ok200(await putP({ name: "가상 겹친지 셋" }, after(k2)));
  eq((await papers("가상 겹친지")).map((r) => r.slice(0, 2)), [[d.id, "가상 겹친지 셋"]]);
});

test("시험지 복사: 이름을 고쳐 다시 보내면 복사본 하나 · 문항도 한 벌 · 무엇을 복사할지를 바꿨으면 막고 앞 복사본을 알림", async () => {
  const vals = (name: string) => ({ name, classification: "A", target_grade: "중2", time_limit_min: 30 }), copy = (b: J) => W("owner", "bankPaperCopy", { id: P.pid, ...b });
  const k = key(), a = ok200(await copy({ client_key: k, values: vals("가상 복사 하나"), questions: true })), m = after(k);
  const b = ok200(await copy({ ...m, values: { ...vals("가상 복사 둘"), classification: "B" }, questions: true }));
  const n = async () => (await sql`select (select count(*)::int from bank.questions where paper_id = ${a.id}) as c, (select count(*)::int from bank.questions where paper_id = ${P.pid}) as s`)[0];
  const x = await n();
  eq([b.id, (await papers("가상 복사")).map((r) => r.slice(0, 3)), x.c], [a.id, [[a.id, "가상 복사 둘", "B"]], x.s]);
  const r = no(await copy({ ...after(k, m.client_key), values: vals("가상 복사 셋"), questions: false }), 409);
  eq([r.sent_changed, String(r.error).includes("가상 복사 둘"), (await papers("가상 복사")).length], [true, true, 1]);
  ok200(await W("owner", "bankPaperDelete", { id: a.id, ver: 2 }));
  const c = ok200(await copy({ ...after(k, m.client_key), values: vals("가상 복사 셋"), questions: false }));
  eq((await papers("가상 복사")).map((y) => y.slice(0, 2)), [[c.id, "가상 복사 셋"]], "앞 복사본을 삭제한 뒤");
});

test("학생 기록까지 복사: 이름을 고쳐 다시 보내면 복사본 하나 · 응시도 한 벌", async () => {
  const p = await paper("가상 기록 시험지");
  ok200(await W("de", "diagManualSave", { paper_id: p.pid, client_key: key(), values: { taker_name: "가상복사", grade: "중2", class_name: "", test_date: "2026-12-01", mode: "sections", sections: { Reading: 1 } } }));
  const go = (name: string, m: J) => W("owner", "bankPaperCopy", { id: p.pid, ...m, values: { name, classification: "A", target_grade: "중2", time_limit_min: 30 }, questions: true, records: true });
  const k = key(), a = ok200(await go("가상 기록 복사", { client_key: k })), b = ok200(await go("가상 기록 복사 둘", after(k)));
  eq([b.id, a.records, b.records, (await papers("가상 기록 복사")).length], [a.id, 1, 1, 1]);
});

test("입장 코드: 이름을 고쳐 다시 보내면 발급 줄 하나 · 새 코드로 들어가고 앞 코드는 안 됨 · 이미 들어간 응시는 덮지 않음", async () => {
  const put = (name: string, m: J) => W("de", "diagSessionIssue", { paper_id: P.pid, taker_name: name, grade: "중2", class_name: "", ...m });
  const rows = async (like: string) => (await sql`select id::int as id, taker_name, status from assess.diag_sessions where taker_name like ${like + "%"} order by id`).map((r) => [r.id, r.taker_name, r.status]);
  const k = key(), a = ok200(await put("가상코드", { client_key: k })), m = after(k), b = ok200(await put("가상코드둘", m));
  eq([b.id, await rows("가상코드")], [a.id, [[a.id, "가상코드둘", "open"]]]);
  eq((await call({ action: "diagStart", code: a.code, name: "가상코드" }, "10.9.1.1")).json.session, undefined, "앞 코드");
  ok200(await call({ action: "diagStart", code: b.code, name: "가상코드둘" }, "10.9.1.2"));
  eq(no(await put("가상코드셋", after(k, m.client_key)), 409).sent_changed, true);
  eq(await rows("가상코드"), [[a.id, "가상코드둘", "active"]]);
});

test("응시 기록 고치기: 그대로 다시 보내면 된 것으로(다른 분이 고쳤다고 하지 않음) · 다른 값이거나 다른 분이 고쳤으면 막음", async () => {
  const a = ok200(await W("de", "diagManualSave", { paper_id: P.pid, client_key: key(), values: { taker_name: "가상고침", grade: "중2", class_name: "", test_date: "2026-12-01", mode: "sections", sections: { Reading: 1 } } }));
  const ver = async () => (await sql`select ver from assess.attempts where id = ${a.id}`)[0].ver as number, v0 = await ver();
  const put = (who: string, ver: number, values: J) => W(who, "diagAttemptSave", { id: a.id, ver, link: "ask", values });
  const v = { taker_name: "가상고침둘", grade: "중3", class_name: "가상A반", test_date: "2026-12-02" };
  eq(ok200(await put("de", v0, v)).conflict, undefined);
  const r = ok200(await put("de", v0, v));
  eq([r.again, r.conflict, await ver()], [true, undefined, v0 + 1]);
  eq(ok200(await put("de", v0, { class_name: "가상A반" })).again, true, "성적표의 학급만 저장");
  eq(ok200(await put("de", v0, { ...v, test_date: "2026-12-03" })).conflict, true, "다른 값");
  eq(ok200(await put("owner", v0, v)).conflict, true, "다른 분이 고친 것");
});

test("치우기", async () => { await sql.end(); });
