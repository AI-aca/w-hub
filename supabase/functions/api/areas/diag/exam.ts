// 온라인 진단 › 고정 PC 응시 동작 6개(로그인 없음, 문지기 lib/diag_exam.ts · 순수 규칙 lib/diag_exam_rules.ts). 설계 Dg8 3-3·4-3.
//   diagEnter(코드 + 이름 확인) → diagStart(응시 줄·세션 토큰) → diagLoad · diagSave · diagAudioPlay → diagSubmit(1단계 자동 채점 + AI 채점은 after).
//   오입력: 없는 코드·꼴 틀림 = 같은 곳(접속 주소 지문) 5회면 15분 막음 · 코드는 맞고 이름이 틀림 = 그 코드에 쌓여 5회면 코드 폐기.
//   시간·듣기 횟수는 서버 기록만 본다. 시간이 끝난 뒤(여유 GRACE_SEC 지나서)는 저장·듣기를 받지 않고, 제출은 받되 새 답은 쓰지 않는다(Q-05 — 초과 표시).
//   응답에 정답·모범답안·배점·점수·코멘트가 없다(문지기가 한 번 더 지움). 제출 응답은 제출 시각뿐(점수 0바이트).
import type { Tx } from "../../lib/db.ts";
import { BY, defineDiagExamAction, diagOpen, GRACE_SEC, placeHash, sameName, sessionOf } from "../../lib/diag_exam.ts";
import {
  addFail, audioPlay, codeFail, entryCodeHash, entryVerdict, examClock, examPayload, failBlocked, isOvertime, MAX_ENTRY_FAILS, maxPlays,
  newSessionToken, sessionTokenHash, type SessionRow, submitReply,
} from "../../lib/diag_exam_rules.ts";
import { gradeStep1All, syncItems } from "../../lib/diag_grade.ts";
import { aiGradeAttempt } from "../../lib/diag_ai.ts";
import { MEDIA_BUCKET, VIEW_SECONDS } from "../../lib/bank_media.ts";
import { signView } from "../../lib/storage.ts";
import { fail, numIn } from "../../lib/util.ts";

type Reason = "wrong" | "locked" | "used" | "expired";
const no = (reason: Reason, left = 0) => ({ ok: false, reason, left });

/** 같은 곳 오입력 한 번 더(돌려주는 값 = 남은 횟수) */
async function placeFail(tx: Tx, place: string, now: Date): Promise<number> {
  const [p] = await tx`select count, since from assess.diag_entry_fails where place_hash = ${place} for update`;
  const f = addFail(p ? { count: p.count as number, since: p.since as Date } : null, now);
  await tx`insert into assess.diag_entry_fails (place_hash, count, since) values (${place}, ${f.count}, ${f.since})
           on conflict (place_hash) do update set count = excluded.count, since = excluded.since`;
  return Math.max(0, MAX_ENTRY_FAILS - f.count);
}

/** 입장 코드 + 이름 확인(diagEnter·diagStart 공용). 맞으면 세션 줄(잠금), 아니면 화면에 줄 답 */
async function entry(tx: Tx, body: Record<string, unknown>, place: string, now: Date) {
  await tx`select pg_advisory_xact_lock(hashtext(${"diag:place:" + place}))`; // 같은 곳의 잇단 오입력을 차례대로 센다(처음 줄을 동시에 넣어 수가 빠지지 않게)
  const [p] = await tx`select count, since from assess.diag_entry_fails where place_hash = ${place}`;
  if (p && failBlocked({ count: p.count as number, since: p.since as Date }, now)) return { deny: no("locked") };
  const h = await entryCodeHash(body.code);
  const [r] = h ? await tx`select s.id::int as id, s.workspace_id, s.paper_id::int as paper_id, s.status, s.fails, s.code_expires_at, s.taker_name, s.grade,
      s.class_name, s.time_limit_min, s.submitted_at, s.attempt_id::int as attempt_id, a.status as attempt_status, p.name as paper_title, p.assessment_id::int as assessment_id, p.deleted_at,
      exists(select 1 from bank.bundles b where b.paper_id = s.paper_id and b.audio_media_id is not null) as has_audio
    from assess.diag_sessions s join bank.papers p on p.id = s.paper_id left join assess.attempts a on a.id = s.attempt_id
    where s.code_hash = ${h} for update of s` : [];
  if (!r || !(await diagOpen(tx, r.workspace_id as string))) {
    const left = await placeFail(tx, place, now);
    return { deny: no(left ? "wrong" : "locked", left) };
  }
  const v = entryVerdict(r as unknown as SessionRow, now);
  if (!v.ok) return { deny: no(v.why === "revoked" ? "locked" : v.why === "expired" ? "expired" : "used") };
  if (r.deleted_at || !r.assessment_id) return { deny: no("expired") };
  if (!sameName(body.name, r.taker_name as string)) {
    const c = codeFail(r as unknown as SessionRow);
    await tx`update assess.diag_sessions set fails = ${c.fails}, status = ${c.status}, revoked_at = case when ${c.status === "revoked"} then now() else revoked_at end,
             revoked_by = case when ${c.status === "revoked"} then ${BY} else revoked_by end, updated_at = now() where id = ${r.id}`;
    return { deny: no(c.status === "revoked" ? "locked" : "wrong", Math.max(0, MAX_ENTRY_FAILS - c.fails)) };
  }
  await tx`delete from assess.diag_entry_fails where place_hash = ${place}`;
  return { row: r };
}

const examinee = (r: Record<string, unknown>) => ({ name: r.taker_name, grade: r.grade, paper_title: r.paper_title, time_limit_min: r.time_limit_min ?? 0, has_audio: r.has_audio === true });

/** 학생 답 묶음 { 문항 번호: 글자 } 검사 */
function answersIn(v: unknown): Map<number, string> {
  const out = new Map<number, string>();
  if (v == null) return out;
  if (typeof v !== "object" || Array.isArray(v)) fail("답 형식이 올바르지 않습니다.");
  const e = Object.entries(v as Record<string, unknown>);
  if (e.length > 999) fail("답이 너무 많습니다.");
  for (const [k, a] of e) {
    if (typeof a !== "string" || [...a].length > 10000) fail("답은 10,000자까지 넣을 수 있습니다.");
    out.set(numIn(k, "문항 번호"), (a as string).normalize("NFC"));
  }
  return out;
}
/** 시간 안이면 답을 쓴다(응시 줄에 든 문항만). 돌려주는 값 = 쓴 답 수 */
async function writeAnswers(tx: Tx, attemptId: number, ans: Map<number, string>): Promise<number> {
  if (!ans.size) return 0;
  const r = await tx`update assess.item_scores s set answer = x.a, updated_at = now(), updated_by = ${BY}
    from (select * from unnest(${[...ans.keys()]}::bigint[], ${[...ans.values()]}::text[]) as t(q, a)) x, assess.items i
    where s.attempt_id = ${attemptId} and i.id = s.item_id and i.bank_question_id = x.q and s.answer is distinct from x.a returning s.item_id`;
  return r.length;
}
const timeLeft = (s: { started_at: Date; time_limit_min: number | null }, now: Date) => examClock(s.started_at, s.time_limit_min, now);
const overGrace = (s: { started_at: Date; time_limit_min: number | null }, now: Date) => timeLeft(s, now).overtime_sec > GRACE_SEC;

export default [
  /** 입장: { code, name } → { ok, examinee } · 아니면 { ok: false, reason, left } (실패도 기록해야 하므로 200 으로 답함) */
  defineDiagExamAction({
    name: "diagEnter",
    run: async ({ tx, body, ctx, now }) => {
      const e = await entry(tx, body, await placeHash(ctx), now);
      return e.deny ?? { examinee: examinee(e.row!) };
    },
  }),

  /** 시작: { code, name } → { session }(세션 토큰은 이때 한 번만 나감). 응시 줄·문항 줄을 만들고 코드는 소진 */
  defineDiagExamAction({
    name: "diagStart",
    run: async ({ tx, body, ctx, now }) => {
      const e = await entry(tx, body, await placeHash(ctx), now);
      if (e.deny) return e.deny;
      const r = e.row!;
      const token = newSessionToken();
      if (r.attempt_id) { // 이어하기 코드: 같은 응시 줄(답·시작 시각·듣기 기록 그대로)
        await tx`update assess.diag_sessions set status = 'active', session_hash = ${await sessionTokenHash(token)}, ver = ver + 1, updated_at = now() where id = ${r.id}`;
        return { session: token, examinee: examinee(r) };
      }
      const items = await syncItems(tx, r.assessment_id as number, r.paper_id as number);
      const [a] = await tx`insert into assess.attempts (assessment_id, taker_name, grade_at, class_name, status, started_at, time_limit_min, test_date, created_by, updated_by)
        values (${r.assessment_id}, ${r.taker_name}, ${r.grade || null}, ${r.class_name}, 'in_progress', ${now}, ${r.time_limit_min}, (${now}::timestamptz at time zone 'Asia/Seoul')::date, ${BY}, ${BY})
        returning id::int as id`;
      if (items.length) {
        await tx`insert into assess.item_scores (attempt_id, item_id, updated_by) select ${a.id}, x, ${BY} from unnest(${items.map((i) => i.item_id)}::bigint[]) as t(x)`;
      }
      await tx`update assess.diag_sessions set status = 'active', session_hash = ${await sessionTokenHash(token)}, started_at = ${now}, attempt_id = ${a.id},
               ver = ver + 1, updated_at = now() where id = ${r.id}`;
      return { session: token, examinee: examinee(r) };
    },
  }),

  /** 시험지 불러오기(이어하기 포함): { session } → 문항·묶음(정답 없음) · 내 답 · 남은 시간 · 듣기 남은 횟수 · 그림 주소 */
  defineDiagExamAction({
    name: "diagLoad",
    run: async ({ tx, body, now }) => {
      const s = await sessionOf(tx, body);
      const [paper] = await tx`select name as title from bank.papers where id = ${s.paper_id}`;
      const qs = await tx`select q.id::int as id, q.no, q.section, q.qtype, q.title_html, q.passage_html, q.image_media_id::int as image_media_id, q.choices,
          q.label_type, q.bundle_id::int as bundle_id, (q.qtype = '객관형' and position(',' in q.answer) > 0) as multi, s.answer as response
        from assess.item_scores s join assess.items i on i.id = s.item_id join bank.questions q on q.id = i.bank_question_id
        where s.attempt_id = ${s.attempt_id} order by i.sort, q.no`;
      const bids = [...new Set(qs.map((q) => q.bundle_id).filter((b) => b != null))] as number[];
      const bs = bids.length ? await tx`select id::int as id, title, body_html, image_media_id::int as image_media_id, audio_media_id is not null as has_audio, audio_max_play
        from bank.bundles where id = any(${bids}::bigint[]) order by sort, id` : [];
      const [att] = await tx`select audio_plays from assess.attempts where id = ${s.attempt_id}`;
      const mids = [...new Set([...qs, ...bs].map((x) => x.image_media_id).filter((m) => m != null))] as number[];
      const media = mids.length ? await tx`select id::int as id, storage_path from bank.media where id = any(${mids}::bigint[])` : [];
      const responses: Record<string, string> = {};
      for (const q of qs) if (typeof q.response === "string") responses[String(q.id)] = q.response;
      const pay = examPayload({
        paper: { title: paper?.title ?? "", time_limit_min: s.time_limit_min ?? 0 },
        bundles: bs.map((b) => ({ id: b.id, title: b.title, body_html: b.body_html, image_media_id: b.image_media_id, has_audio: b.has_audio, max_play: maxPlays(b.audio_max_play) })),
        questions: qs.map(({ response: _r, ...q }) => q), responses, clock: timeLeft(s, now), plays: att?.audio_plays,
        maxPlaysOf: Object.fromEntries(bs.filter((b) => b.has_audio).map((b) => [String(b.id), b.audio_max_play])),
      });
      return { ...pay, name: s.taker_name, media: media.map((m) => ({ id: m.id, path: m.storage_path })) };
    },
    after: async (prep) => {
      const { media, ...rest } = prep as { media: { id: number; path: string }[] } & Record<string, unknown>;
      const images: Record<string, string> = {};
      for (const m of media) images[m.id] = await signView(MEDIA_BUCKET.id, m.path, VIEW_SECONDS);
      return { ...rest, images };
    },
  }),

  /** 답 저장(바꿀 때마다): { session, answers: { 문항 번호: 답 } } → { saved, remaining_sec }. 시간이 끝나면 받지 않음 */
  defineDiagExamAction({
    name: "diagSave",
    run: async ({ tx, body, now }) => {
      const s = await sessionOf(tx, body);
      if (overGrace(s, now)) fail("시험 시간이 끝나 답을 더 저장할 수 없습니다. [제출]을 눌러 주세요.", 409, "time_over");
      const saved = await writeAnswers(tx, s.attempt_id, answersIn(body.answers));
      return { saved, remaining_sec: timeLeft(s, now).remaining_sec };
    },
  }),

  /** 듣기 한 번: { session, bundle_id } → { url, left }. 남은 횟수가 없거나 시간이 끝나면 거절(서버 기록으로 셈) */
  defineDiagExamAction({
    name: "diagAudioPlay",
    run: async ({ tx, body, now }) => {
      const s = await sessionOf(tx, body);
      if (overGrace(s, now)) fail("시험 시간이 끝나 더 들을 수 없습니다.", 409, "time_over");
      const bid = numIn(body.bundle_id, "듣기 번호");
      const [b] = await tx`select b.audio_max_play, m.storage_path from bank.bundles b join bank.media m on m.id = b.audio_media_id
        where b.id = ${bid} and b.paper_id = ${s.paper_id}`;
      if (!b) fail("없는 듣기입니다.", 404, "not_found");
      const [a] = await tx`select audio_plays from assess.attempts where id = ${s.attempt_id} for update`;
      const p = audioPlay(a.audio_plays, String(bid), b.audio_max_play);
      if (!p.ok) fail("이 듣기는 정해진 횟수를 다 들었습니다.", 409, "audio_used");
      await tx`update assess.attempts set audio_plays = ${tx.json(p.plays as never)}, updated_at = now() where id = ${s.attempt_id}`;
      return { path: b.storage_path, left: p.left };
    },
    after: async (prep) => {
      const { path, left } = prep as { path: string; left: number };
      return { url: await signView(MEDIA_BUCKET.id, path, VIEW_SECONDS), left };
    },
  }),

  /** 제출: { session, answers? } → { submitted_at }만(점수 없음). 1단계 자동 채점은 같은 거래에서, AI 채점은 거래 뒤(after — 실패는 ai_failed 표시) */
  defineDiagExamAction({
    name: "diagSubmit",
    run: async ({ tx, body, now }) => {
      const s = await sessionOf(tx, body);
      if (!overGrace(s, now)) await writeAnswers(tx, s.attempt_id, answersIn(body.answers));
      const over = isOvertime(s.started_at, s.time_limit_min, now);
      await tx`update assess.attempts set status = 'submitted', submitted_at = ${now}, is_overtime = ${over}, ver = ver + 1, updated_at = now(), updated_by = ${BY}
               where id = ${s.attempt_id}`;
      await tx`update assess.diag_sessions set status = 'locked', submitted_at = ${now}, ver = ver + 1, updated_at = now() where id = ${s.id}`;
      const needAi = await gradeStep1All(tx, s.workspace_id, s.attempt_id);
      return { ws: s.workspace_id, attempt_id: s.attempt_id, need_ai: needAi, at: now.toISOString() };
    },
    after: async (prep) => {
      const p = prep as { ws: string; attempt_id: number; need_ai: number; at: string };
      if (p.need_ai > 0) await aiGradeAttempt(p.ws, p.attempt_id, Date.now() + 60_000).catch(() => {}); // 실패해도 제출은 끝남(문항에 ai_failed 표시)
      return submitReply(new Date(p.at));
    },
  }),
];
