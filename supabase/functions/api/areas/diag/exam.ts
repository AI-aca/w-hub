// 온라인 진단 › 고정 PC 응시 동작 6개(로그인 없음, 문지기 lib/diag_exam.ts · 순수 규칙 lib/diag_exam_rules.ts). 설계 Dg8 3-3·4-3.
//   diagEnter(코드 + 이름 확인) → diagStart(응시 줄·세션 토큰) → diagLoad · diagSave · diagAudioPlay → diagSubmit(1단계 자동 채점 + AI 채점은 after).
//   오입력: 없는 코드·꼴 틀림 = 같은 곳(접속 주소 지문) 5회면 15분 막음 · 코드는 맞고 이름이 틀림 = 그 코드에 쌓여 5회면 코드 폐기.
//   시간·듣기 횟수는 서버 기록만 본다. 시간이 끝난 뒤(여유 GRACE_SEC 지나서)는 저장·듣기를 받지 않고, 제출은 받되 새 답은 쓰지 않는다(Q-05 — 초과 표시).
//   듣기 횟수는 응시 화면을 새로 열 때(diagLoad — 이어하기 코드 · 새로 고침)마다 비운다: 튕긴 학생은 다시 듣는다(원장님 결정 12-28, 원본과 같음).
//     화면을 연 채로 치르는 동안에는 그대로 센다.
//   문항 · 묶음 · 듣기 · 정답은 시작할 때의 것(lib/diag_paper.ts) — 푸는 중에 선생님이 고치거나 삭제해도 그대로 풀고 채점된다.
//   응답에 정답·모범답안·배점·점수·코멘트가 없다(문지기가 한 번 더 지움). 제출 응답은 제출 시각뿐(점수 0바이트).
import type { Tx } from "../../lib/db.ts";
import { BY, defineDiagExamAction, diagOpen, overGrace, placeHash, sameName, sessionOf } from "../../lib/diag_exam.ts";
import {
  addFail, audioPlay, codeFail, entryCodeHash, entryVerdict, examClock, examPayload, failBlocked, isOvertime, maxPlays,
  newSessionToken, sessionTokenHash, type SessionRow, sessionVerdict, startToken, submitReply,
} from "../../lib/diag_exam_rules.ts";
import { gradeStep1All, syncItems } from "../../lib/diag_grade.ts";
import { BUNDLE, QUESTION } from "../../lib/diag_paper.ts";
import { aiGradeLater } from "../../lib/diag_ai.ts";
import { MEDIA_BUCKET, VIEW_SECONDS } from "../../lib/bank_media.ts";
import { signView } from "../../lib/storage.ts";
import { fail, numIn } from "../../lib/util.ts";
import { cleanRich } from "../../lib/rich_text.ts";
import { lockPlace } from "../../lib/diag_locks.ts";

type Reason = "wrong" | "locked" | "used" | "expired";
/** 학생에게 줄 거절. 틀림(wrong)은 없는 코드든 이름이 틀린 코드든 같은 꼴(남은 횟수 없음) — 코드가 있는지 드러나지 않게(검수 Rv274 낮음 4) */
const no = (reason: Reason) => ({ ok: false, reason });
/** 듣기 미리 받기 주소의 수명(초). 화면은 받자마자 내려받아 두므로 짧게 — 주소를 꺼내 횟수 밖에서 다시 듣는 틈을 줄인다(검수 Rv279 중간 1) */
export const PRELOAD_SECONDS = 60;

/** 학생에게 보내는 문항 글은 한 번 더 거른다(옮겨 온 옛 자료는 저장 거름을 지나지 않았다 — lib/rich_text.ts) */
const cleanQ = (q: Record<string, unknown>) => ({
  ...q, title_html: cleanRich(q.title_html), passage_html: cleanRich(q.passage_html),
  choices: Array.isArray(q.choices) ? q.choices.map((c) => cleanRich(c)) : q.choices,
});

/** 같은 곳 오입력 한 번 더(돌려주는 값 = 이번으로 막혔는지) */
async function placeFail(tx: Tx, place: string, now: Date): Promise<boolean> {
  const [p] = await tx`select count, since from assess.diag_entry_fails where place_hash = ${place} for update`;
  const f = addFail(p ? { count: p.count as number, since: p.since as Date } : null, now);
  await tx`insert into assess.diag_entry_fails (place_hash, count, since) values (${place}, ${f.count}, ${f.since})
           on conflict (place_hash) do update set count = excluded.count, since = excluded.since`;
  return f.blocked;
}

/** 입장 코드 + 이름 확인(diagEnter·diagStart 공용). 맞으면 세션 줄(잠금), 아니면 화면에 줄 답.
 *  같은 곳(접속 주소) 막힘은 없는 코드에만 건다 — 학원 PC 여러 대가 한 주소로 나가도, DB 에 있는 코드와 맞는 이름은 늘 들어간다(검수 Rv274 중간 1).
 *  있는 코드의 이름 틀림은 그 코드에만 쌓여 5회면 폐기(선생님 응시 목록에 까닭이 보임) */
async function entry(tx: Tx, body: Record<string, unknown>, place: string, now: Date) {
  await lockPlace(tx, place); // 같은 곳의 잇단 오입력을 차례대로 센다(처음 줄을 동시에 넣어 수가 빠지지 않게)
  const [p] = await tx`select count, since from assess.diag_entry_fails where place_hash = ${place}`;
  const blocked = !!p && failBlocked({ count: p.count as number, since: p.since as Date }, now);
  const h = await entryCodeHash(body.code);
  const [r] = h ? await tx`select s.id::int as id, s.workspace_id, s.paper_id::int as paper_id, s.status, s.fails, s.code_expires_at, s.session_hash, s.taker_name, s.grade,
      s.class_name, s.time_limit_min, s.submitted_at, s.attempt_id::int as attempt_id, a.status as attempt_status, p.name as paper_title, p.assessment_id::int as assessment_id, p.deleted_at,
      exists(select 1 from bank.bundles b where b.paper_id = s.paper_id and b.audio_media_id is not null) as has_audio
    from assess.diag_sessions s join bank.papers p on p.id = s.paper_id left join assess.attempts a on a.id = s.attempt_id
    where s.code_hash = ${h} for update of s` : [];
  if (!r || !(await diagOpen(tx, r.workspace_id as string))) {
    if (blocked) return { deny: no("locked") };
    return { deny: no((await placeFail(tx, place, now)) ? "locked" : "wrong") };
  }
  // 시작의 답을 잃고 같은 브라우저가 다시 보냄(열쇠가 같음): 이미 시작한 그 세션으로 이어 준다. 다른 기기 · 다른 이름은 아래에서 지금처럼 막힌다
  const token = (await startToken(h!, body.start_key)) ?? newSessionToken();
  if (r.session_hash && sessionVerdict(r as unknown as SessionRow).ok && r.session_hash === (await sessionTokenHash(token)) && sameName(body.name, r.taker_name as string)) return { row: r, token, again: true };
  const v = entryVerdict(r as unknown as SessionRow, now);
  if (!v.ok) return { deny: no(v.why === "revoked" ? "locked" : v.why === "expired" ? "expired" : "used") };
  if (r.deleted_at || !r.assessment_id) return { deny: no("expired") };
  if (!sameName(body.name, r.taker_name as string)) {
    const c = codeFail(r as unknown as SessionRow);
    await tx`update assess.diag_sessions set fails = ${c.fails}, status = ${c.status}, revoked_at = case when ${c.status === "revoked"} then now() else revoked_at end,
             revoked_by = case when ${c.status === "revoked"} then ${BY} else revoked_by end, updated_at = now() where id = ${r.id}`;
    return { deny: no(c.status === "revoked" || blocked ? "locked" : "wrong") }; // 막힌 곳에서는 없는 코드와 같은 답
  }
  await tx`delete from assess.diag_entry_fails where place_hash = ${place}`;
  return { row: r, token };
}

const examinee = (r: Record<string, unknown>) => ({ name: r.taker_name, grade: r.grade, paper_title: r.paper_title, time_limit_min: r.time_limit_min ?? 0, has_audio: r.has_audio === true,
  /** 이어하기 코드로 들어옴(응시 줄이 이미 있음) — 본인 확인 글이 달라진다 */ resumed: !!r.attempt_id });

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
    from (select * from unnest(${[...ans.keys()]}::bigint[], ${[...ans.values()]}::text[]) as t(q, a)) x, assess.items i left join assess.snaps n on n.id = i.snap_id
    where s.attempt_id = ${attemptId} and i.id = s.item_id and coalesce(n.src_id, i.bank_question_id) = x.q and s.answer is distinct from x.a returning s.item_id`;
  return r.length;
}
/** 시간이 끝난 뒤에 닿아 쓰지 않을 답 가운데 저장된 답과 다른 문항(응시 줄에 든 것만) — 학생에게 알리려고 */
async function lateAnswers(tx: Tx, attemptId: number, ans: Map<number, string>): Promise<number[]> {
  if (!ans.size) return [];
  const r = await tx`select x.q::int as q from (select * from unnest(${[...ans.keys()]}::bigint[], ${[...ans.values()]}::text[]) as t(q, a)) x
    join (assess.item_scores s join assess.items i on i.id = s.item_id left join assess.snaps n on n.id = i.snap_id) on s.attempt_id = ${attemptId} and coalesce(n.src_id, i.bank_question_id) = x.q
    where coalesce(s.answer, '') <> x.a order by i.sort, x.q`;
  return r.map((x) => x.q as number);
}
const timeLeft = (s: { started_at: Date; time_limit_min: number | null }, now: Date) => examClock(s.started_at, s.time_limit_min, now);

export default [
  /** 입장: { code, name, start_key? } → { ok, examinee } · 아니면 { ok: false, reason, left } (실패도 기록해야 하므로 200 으로 답함) */
  defineDiagExamAction({
    name: "diagEnter",
    run: async ({ tx, body, ctx, now }) => {
      const e = await entry(tx, body, await placeHash(ctx), now);
      return e.deny ?? { examinee: examinee(e.row!) };
    },
  }),

  /** 시작: { code, name, start_key? } → { session }. 응시 줄·문항 줄을 만들고 코드는 소진.
   *  시험지에 문항이 하나도 없으면 시작하지 않는다(409 no_questions — 코드는 그대로라 문항을 넣은 뒤 그 코드로 시작). 이미 시작한 응시의 이어하기는 시작할 때의 시험지로 그대로.
   *  세션 토큰은 이때만 나간다. start_key = 그 브라우저 탭의 열쇠 — 답을 잃고 같은 열쇠로 다시 보내면 앞서 시작한 세션을 그대로 준다(줄 · 시각을 건드리지 않음) */
  defineDiagExamAction({
    name: "diagStart",
    run: async ({ tx, body, ctx, now }) => {
      const e = await entry(tx, body, await placeHash(ctx), now);
      if (e.deny) return e.deny;
      const r = e.row!, token = e.token!;
      if (e.again) return { session: token, examinee: examinee(r) };
      if (r.attempt_id) { // 이어하기 코드: 같은 응시 줄(답·시작 시각 그대로 — 듣기 횟수는 이어서 부르는 diagLoad 가 비움)
        await tx`update assess.diag_sessions set status = 'active', session_hash = ${await sessionTokenHash(token)}, ver = ver + 1, updated_at = now() where id = ${r.id}`;
        return { session: token, examinee: examinee(r) };
      }
      const items = await syncItems(tx, r.assessment_id as number, r.paper_id as number);
      if (!items.length) fail("이 시험지에는 아직 문항이 없어 시작할 수 없습니다. 손을 들어 선생님께 알려 주세요.", 409, "no_questions");
      const [a] = await tx`insert into assess.attempts (assessment_id, taker_name, grade_at, class_name, status, started_at, time_limit_min, test_date, created_by, updated_by)
        values (${r.assessment_id}, ${r.taker_name}, ${r.grade || null}, ${r.class_name}, 'in_progress', ${now}, ${r.time_limit_min}, (${now}::timestamptz at time zone 'Asia/Seoul')::date, ${BY}, ${BY})
        returning id::int as id`;
      await tx`insert into assess.item_scores (attempt_id, item_id, updated_by) select ${a.id}, x, ${BY} from unnest(${items.map((i) => i.item_id)}::bigint[]) as t(x)`;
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
      const qs = await tx`select q.id::int as id, coalesce(q.no, i.sort) as no, coalesce(q.section, i.area) as section, q.qtype, q.title_html, q.passage_html, q.image_media_id::int as image_media_id, q.choices,
          q.label_type, q.bundle_id::int as bundle_id,
          case when q.qtype = '객관형' then greatest(1, (select count(*)::int from unnest(string_to_array(q.answer, ',')) x where btrim(x) <> '')) else 1 end as pick,
          s.answer as response
        from assess.item_scores s join assess.items i on i.id = s.item_id ${QUESTION(tx)}
        where s.attempt_id = ${s.attempt_id} and q.id is not null order by i.sort, i.id`;
      const bids = [...new Set(qs.map((q) => q.bundle_id).filter((b) => b != null))] as number[];
      const bs = bids.length ? await tx`select * from (select distinct on (b.id) b.id::int as id, b.title, b.body_html, b.image_media_id::int as image_media_id, b.audio_media_id is not null as has_audio,
          b.audio_max_play, b.sort, m.storage_path as sound from assess.item_scores s join assess.items i on i.id = s.item_id ${QUESTION(tx)} ${BUNDLE(tx)} left join bank.media m on m.id = b.audio_media_id
        where s.attempt_id = ${s.attempt_id} and b.id is not null order by b.id) x order by sort, id` : [];
      // 화면을 새로 열었다 = 들은 횟수를 처음부터(원본 startExamSequence 도 열 때마다 비움). 답·시작 시각은 건드리지 않는다
      await tx`update assess.attempts set audio_plays = '{}'::jsonb, updated_at = now() where id = ${s.attempt_id} and audio_plays <> '{}'::jsonb`;
      const mids = [...new Set([...qs, ...bs].map((x) => x.image_media_id).filter((m) => m != null))] as number[];
      const media = mids.length ? await tx`select id::int as id, storage_path from bank.media where id = any(${mids}::bigint[])` : [];
      const responses: Record<string, string> = {};
      for (const q of qs) if (typeof q.response === "string") responses[String(q.id)] = q.response;
      const pay = examPayload({
        paper: { title: paper?.title ?? "", time_limit_min: s.time_limit_min ?? 0 },
        bundles: bs.map((b) => ({ id: b.id, title: cleanRich(b.title), body_html: cleanRich(b.body_html), image_media_id: b.image_media_id, has_audio: b.has_audio, max_play: maxPlays(b.audio_max_play) })),
        // 복수정답 = 정답 조각이 둘 이상("2," 처럼 끝 쉼표만 있으면 하나 — 검수 Rv279 낮음 3)
        questions: qs.map(({ response: _r, ...q }) => cleanQ({ ...q, multi: q.pick > 1 })), responses, clock: timeLeft(s, now), plays: {},
        maxPlaysOf: Object.fromEntries(bs.filter((b) => b.has_audio).map((b) => [String(b.id), b.audio_max_play])),
      });
      // 듣기 미리 받기(대조서 B-04 — 원본 preloadBundleAudios): 남은 횟수가 있는 듣기만 주소(PRELOAD_SECONDS 초)를 함께 준다. 횟수는 [듣기] 때 diagAudioPlay 가 센다
      const left = pay.audio_left as Record<string, number>;
      const sounds = bs.filter((b) => b.sound && (left[String(b.id)] ?? 0) > 0);
      return { ...pay, name: s.taker_name, media: media.map((m) => ({ id: m.id, path: m.storage_path })), sounds: sounds.map((b) => ({ id: b.id, path: b.sound })) };
    },
    after: async (prep) => {
      const { media, sounds, ...rest } = prep as { media: { id: number; path: string }[]; sounds: { id: number; path: string }[] } & Record<string, unknown>;
      const images: Record<string, string> = {}, audio_urls: Record<string, string> = {};
      for (const m of media) images[m.id] = await signView(MEDIA_BUCKET.id, m.path, VIEW_SECONDS);
      for (const b of sounds) audio_urls[b.id] = await signView(MEDIA_BUCKET.id, b.path, PRELOAD_SECONDS);
      return { ...rest, images, audio_urls };
    },
  }),

  /** 답 저장(바꿀 때마다): { session, answers: { 문항 번호: 답 }, quit? } → { saved, remaining_sec }. 시간이 끝나면 받지 않음.
   *  quit: true = 응시 PC 의 [그만두기](12-22 총괄 결정): 답을 저장한 뒤 세션을 닫는다(이 세션 토큰은 더 못 씀). 응시 줄은 그대로(이어하기).
   *    표시: 상태 'open' + 코드 기한 = 시작 시각(이미 지난 값 — 쓴 코드는 다시 못 들어옴). 응시 관리 목록은 '그만둠(이어하기 가능)'으로 보인다
   *    (이어하기 코드를 받은 줄은 기한이 시작 뒤라 따로 보임). 새 칸을 더하지 않으려고 있는 칸으로 나타냄.
   *    세션 지문은 남겨 둔다 — 답을 잃은 화면이 [그만두기]를 다시 보내면 그만둔 것으로 끝낸다(상태가 'open' 이라 다른 일에는 못 쓰고, 이어하기 코드를 주면 비워진다) */
  defineDiagExamAction({
    name: "diagSave",
    run: async ({ tx, body, now }) => {
      const s = await sessionOf(tx, body, body.quit === true ? "quit" : undefined), ans = answersIn(body.answers);
      if (s.done && overGrace(s, now) && !(await lateAnswers(tx, s.attempt_id, ans)).length) return { saved: 0, quit: true }; // 이미 그만뒀고 더 쓴 답도 없음
      if (overGrace(s, now)) fail("시험 시간이 끝나 답을 더 저장할 수 없습니다. [제출]을 눌러 주세요.", 409, "time_over");
      const saved = await writeAnswers(tx, s.attempt_id, ans);
      if (s.done) return { saved, quit: true };
      if (body.quit === true) {
        await tx`update assess.diag_sessions set status = 'open', code_expires_at = coalesce(started_at, now()), fails = 0,
                 ver = ver + 1, updated_at = now() where id = ${s.id}`;
        return { saved, quit: true };
      }
      return { saved, remaining_sec: timeLeft(s, now).remaining_sec };
    },
  }),

  /** 듣기 한 번: { session, bundle_id, heard? } → { url, left }. 남은 횟수가 없거나 시간이 끝나면 거절(서버 기록으로 셈).
   *  heard = 화면이 소리를 받은 횟수 — 앞 누름의 답을 잃었으면 횟수를 더 쓰지 않고 다시 준다(audioPlay) */
  defineDiagExamAction({
    name: "diagAudioPlay",
    run: async ({ tx, body, now }) => {
      const s = await sessionOf(tx, body);
      if (overGrace(s, now)) fail("시험 시간이 끝나 더 들을 수 없습니다.", 409, "time_over");
      const bid = numIn(body.bundle_id, "듣기 번호");
      // 시작할 때의 듣기. 한 벌이 없는 옛 응시는 전처럼 시험지의 지금 듣기
      const [b] = await tx`select v.max as audio_max_play, m.storage_path from (
          (select (n.body ->> 'audio_max_play')::int as max, (n.body ->> 'audio_media_id')::bigint as media from assess.item_scores s join assess.items i on i.id = s.item_id
            join assess.snaps n on n.id = i.bundle_snap_id where s.attempt_id = ${s.attempt_id} and n.src_id = ${bid} limit 1)
          union all select b.audio_max_play, b.audio_media_id from bank.bundles b where b.id = ${bid} and b.paper_id = ${s.paper_id}
            and not exists (select 1 from assess.item_scores s join assess.items i on i.id = s.item_id where s.attempt_id = ${s.attempt_id} and i.snap_id is not null)) v
        join bank.media m on m.id = v.media`;
      if (!b) fail("없는 듣기입니다.", 404, "not_found");
      const [a] = await tx`select audio_plays from assess.attempts where id = ${s.attempt_id} for update`;
      const p = audioPlay(a.audio_plays, String(bid), b.audio_max_play, body.heard);
      if (!p.ok) fail("이 듣기는 정해진 횟수를 다 들었습니다.", 409, "audio_used");
      await tx`update assess.attempts set audio_plays = ${tx.json(p.plays as never)}, updated_at = now() where id = ${s.attempt_id}`;
      return { path: b.storage_path, left: p.left };
    },
    after: async (prep) => {
      const { path, left } = prep as { path: string; left: number };
      return { url: await signView(MEDIA_BUCKET.id, path, VIEW_SECONDS), left };
    },
  }),

  /** 제출: { session, answers? } → { submitted_at }만(점수 없음). 시간이 끝난 뒤에 닿은 답은 쓰지 않고 그 문항 번호를 not_saved 로 알린다. 1단계 자동 채점·저장은 같은 거래에서 끝내고 바로 답한다.
   *  AI 채점은 응답 뒤에서 잇는다(lib/diag_ai.ts aiGradeLater — 끊기면 채점 관리의 [AI 채점 다시 하기]).
   *  같은 세션이 제출을 다시 보내면(응답을 못 받은 화면의 재시도) 오류가 아니라 처음 제출 시각을 그대로 주고 again 으로 알린다(새 답은 쓰지 않음) */
  defineDiagExamAction({
    name: "diagSubmit",
    run: async ({ tx, body, now }) => {
      const s = await sessionOf(tx, body, "submit");
      if (s.done) return { again: true, at: (s.submitted_at as Date).toISOString() };
      const ans = answersIn(body.answers), late = overGrace(s, now) ? await lateAnswers(tx, s.attempt_id, ans) : [];
      if (!overGrace(s, now)) await writeAnswers(tx, s.attempt_id, ans);
      const over = isOvertime(s.started_at, s.time_limit_min, now);
      await tx`update assess.attempts set status = 'submitted', submitted_at = ${now}, is_overtime = ${over}, ver = ver + 1, updated_at = now(), updated_by = ${BY}
               where id = ${s.attempt_id}`;
      await tx`update assess.diag_sessions set status = 'locked', submitted_at = ${now}, ver = ver + 1, updated_at = now() where id = ${s.id}`;
      const needAi = await gradeStep1All(tx, s.workspace_id, s.attempt_id);
      return { ws: s.workspace_id, attempt_id: s.attempt_id, need_ai: needAi, at: now.toISOString(), late };
    },
    after: (prep) => {
      const p = prep as { ws?: string; attempt_id?: number; need_ai?: number; at: string; late?: number[]; again?: boolean };
      if (p.ws && p.attempt_id && (p.need_ai ?? 0) > 0) aiGradeLater(p.ws, p.attempt_id); // 기다리지 않음(실패는 문항에 ai_failed 표시)
      return Promise.resolve(submitReply(new Date(p.at), p.late, p.again));
    },
  }),
];
