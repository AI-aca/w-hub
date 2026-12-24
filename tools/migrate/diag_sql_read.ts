// 온라인 진단 옮기기 SQL 어댑터 — 읽기 쪽(diag_store_sql.ts 가 씀). W-HUB 0031 표 → diag_project.ts 꼴(Rec.data)로 되돌려 읽는다.
//   옮긴 줄은 core.migration_rows(0018)의 장부로만 찾는다: job 'diag_<종류>' · key(옛 key) · wid(W-HUB 줄 번호) · fp(넣은 값 지문 md5).
//   장부에 없는 줄(사람이 화면에서 만든 줄)은 읽지 않는다. 장부에 있는데 W-HUB 줄이 없으면(사람이 지움) 읽은 것에 없다.
import type postgres from "postgres";
import type { Kind } from "./diag_sheet.ts";

export type Tx = postgres.TransactionSql;
type Row = Record<string, unknown>;
export interface Entry { wid: number; fp: string }
/** 종류마다 key → 장부 줄 */
export type Ledger = Map<Kind, Map<string, Entry>>;
export const JOB = (k: Kind) => `diag_${k}`;
/** 옮겨 넣는 작업공간(온라인 진단은 작업공간 B 하나) */
export const WS = "yonsei";

export async function loadLedger(tx: Tx, kinds: readonly Kind[]): Promise<Ledger> {
  const m: Ledger = new Map(kinds.map((k) => [k, new Map()]));
  const rows = await tx`select job, key, wid::float8 as wid, fp from core.migration_rows where job = any(${kinds.map(JOB)}::text[])`;
  for (const r of rows) m.get(String(r.job).slice(5) as Kind)!.set(String(r.key), { wid: Number(r.wid), fp: String(r.fp) });
  return m;
}

/** 장부의 W-HUB 줄 번호 → key */
const byWid = (l: Ledger, ...ks: Kind[]) => {
  const m = new Map<number, string>();
  for (const k of ks) for (const [key, e] of l.get(k)!) m.set(e.wid, key);
  return m;
};
const ids = (l: Ledger, k: Kind) => [...l.get(k)!.values()].map((e) => e.wid);
const num = (v: unknown) => (v == null ? null : Number(v));

/** 읽은 줄: key → data. 장부 줄 번호로 W-HUB 줄을 찾아 key 를 붙인다 */
async function rows(l: Ledger, k: Kind, q: (ids: number[]) => Promise<Row[]>, f: (r: Row) => Record<string, unknown>): Promise<Map<string, Record<string, unknown>>> {
  const keyOf = byWid(l, k), out = new Map<string, Record<string, unknown>>();
  const list = ids(l, k);
  if (!list.length) return out;
  for (const r of await q(list)) out.set(keyOf.get(Number(r.id))!, f(r));
  return out;
}

/** 시험지 번호·시험 번호 → 시험지 key */
async function paperMaps(tx: Tx, l: Ledger) {
  const byId = byWid(l, "papers", "deleted_papers"), byAssess = new Map<number, string>();
  if (byId.size) {
    for (const r of await tx`select id::float8 as id, assessment_id::float8 as a from bank.papers where id = any(${[...byId.keys()]}::bigint[])`) {
      if (r.a != null) byAssess.set(Number(r.a), byId.get(Number(r.id))!);
    }
  }
  return { byId, byAssess };
}

/** 한 종류의 옮긴 줄(사람이 지운 줄은 없음) */
export async function readKind(tx: Tx, l: Ledger, k: Kind): Promise<Map<string, Record<string, unknown>>> {
  const pm = (k === "questions" || k === "bundles" || k === "media" || k === "attempts" || k === "item_details") ? await paperMaps(tx, l) : null;
  const paper = (id: unknown) => pm!.byId.get(Number(id)) ?? "";
  const drive = (d: unknown) => (d == null ? "" : `drive:${d}`);
  switch (k) {
    case "settings": return new Map();
    case "classes":
      return rows(l, k, (x) => tx`select id::float8 as id, grade, name, sort, is_below, deleted_at is not null as del from assess.diag_classes where id = any(${x}::bigint[])`,
        (r) => ({ grade: r.grade, name: r.name, sort: r.sort, is_below: r.is_below, ...(r.del ? { deleted: true } : {}) }));
    case "class_avg":
      return rows(l, k, (x) => tx`select id::float8 as id, grade, class_name, listening::float8 as listening, reading::float8 as reading, writing::float8 as writing,
          vocab::float8 as vocab, grammar::float8 as grammar, total::float8 as total from assess.diag_class_avg where id = any(${x}::bigint[])`,
        (r) => ({ grade: r.grade, class_name: r.class_name, listening: r.listening, reading: r.reading, writing: r.writing, vocab: r.vocab, grammar: r.grammar, total: num(r.total) }));
    case "papers":
    case "deleted_papers":
      return rows(l, k, (x) => tx`select p.id::float8 as id, p.name, p.classification, p.target_grade, p.time_limit_min, p.sort, p.deleted_at is not null as del,
          to_char(p.deleted_at at time zone 'Asia/Seoul', 'YYYYMMDD_HH24MISS') as dl, a.school_year
          from bank.papers p left join assess.assessments a on a.id = p.assessment_id where p.id = any(${x}::bigint[])`,
        (r) => k === "papers"
          ? { name: r.name, classification: r.classification, target_grade: r.target_grade, time_limit_min: r.time_limit_min, sort: r.sort, deleted: r.del, school_year: r.school_year }
          : { name: r.name, classification: r.classification, deleted_at_legacy: r.dl ?? "", deleted: r.del, school_year: r.school_year });
    case "questions":
      return rows(l, k, (x) => tx`select q.id::float8 as id, q.paper_id, q.no, q.legacy_row, q.section, q.sub_type, q.qtype, q.difficulty, q.score::float8 as score,
          q.title_html, q.passage_html, m.legacy_drive_id as img, q.choices, q.answer, q.model_answer, b.legacy_id as set_id, q.label_type
          from bank.questions q left join bank.media m on m.id = q.image_media_id left join bank.bundles b on b.id = q.bundle_id where q.id = any(${x}::bigint[])`,
        (r) => ({
          paper: paper(r.paper_id), no: r.no, legacy_row: r.legacy_row, section: r.section, sub_type: r.sub_type, qtype: r.qtype, difficulty: r.difficulty,
          score: num(r.score), title: r.title_html, passage: r.passage_html, image: drive(r.img), choices: r.choices, answer: r.answer, model_answer: r.model_answer,
          set_id: r.set_id ?? "", label_type: r.label_type,
        }));
    case "bundles":
      return rows(l, k, (x) => tx`select b.id::float8 as id, b.paper_id, b.legacy_id, b.sort, b.title, b.body_html, i.legacy_drive_id as img, a.legacy_drive_id as aud,
          b.linked_nos, b.audio_max_play from bank.bundles b left join bank.media i on i.id = b.image_media_id left join bank.media a on a.id = b.audio_media_id
          where b.id = any(${x}::bigint[])`,
        (r) => ({
          paper: paper(r.paper_id), set_id: r.legacy_id ?? "", legacy_row: r.sort, title: r.title, body: r.body_html, image: drive(r.img), audio: drive(r.aud),
          linked_nos: r.linked_nos, max_play: r.audio_max_play,
        }));
    case "media":
    case "brand":
      return rows(l, k, (x) => tx`select id::float8 as id, paper_id, kind, file_name, legacy_drive_id, bytes::float8 as bytes, sha256, mime from bank.media where id = any(${x}::bigint[])`,
        (r) => ({
          ...(k === "media" ? { paper: paper(r.paper_id), kind: r.kind } : {}),
          name: r.file_name, drive_id: r.legacy_drive_id ?? "", bytes: r.bytes, sha256: r.sha256, mime: r.mime,
        }));
    case "banner": {
      // 성적표 배너(core.brand_assets 작업공간 공통 banner 자리) — 장부에 있을 때만(화면에서 올린 배너는 읽지 않음)
      const out = new Map<string, Record<string, unknown>>();
      const key = [...l.get(k)!.keys()][0];
      if (key == null) return out;
      const [r] = await tx`select mime, width, height, octet_length(data)::float8 as bytes, encode(sha256(data), 'hex') as sha, translate(encode(data, 'base64'), E'\n', '') as b64
        from core.brand_assets where workspace_id = ${WS} and slot = 'banner' and center_id is null`;
      if (r) out.set(key, { mime: r.mime, width: r.width, height: r.height, bytes: r.bytes, sha256: r.sha, b64: r.b64 });
      return out;
    }
    case "attempts":
      return rows(l, k, (x) => tx`select id::float8 as id, assessment_id, legacy_ref, legacy_row, to_char(test_date, 'YYYY-MM-DD') as td, taker_name, grade_at, class_name,
          total_score::float8 as total, max_score::float8 as max, score_breakdown from assess.attempts where id = any(${x}::bigint[])`,
        (r) => ({
          paper: pm!.byAssess.get(Number(r.assessment_id)) ?? "", legacy_ref: r.legacy_ref ?? "", legacy_row: r.legacy_row, test_date: r.td, name: r.taker_name,
          grade: r.grade_at ?? "", class_name: r.class_name, total: num(r.total), max: num(r.max), breakdown: r.score_breakdown,
        }));
    case "item_details":
      return rows(l, k, (x) => tx`select a.id::float8 as id, a.assessment_id, a.legacy_row,
          coalesce(jsonb_agg(jsonb_build_object('no', i.no, 'section', i.area, 'difficulty', i.difficulty, 'max', i.max::float8, 'score', s.score::float8,
            'answer', s.answer, 'correct', s.correct, 'ai_graded', s.ai_graded, 'feedback', s.feedback) order by i.sort) filter (where i.id is not null), '[]'::jsonb) as items
          from assess.attempts a left join assess.item_scores s on s.attempt_id = a.id left join assess.items i on i.id = s.item_id
          where a.id = any(${x}::bigint[]) group by a.id`,
        (r) => ({ paper: pm!.byAssess.get(Number(r.assessment_id)) ?? "", legacy_row: r.legacy_row, items: r.items }));
    case "comments":
      return rows(l, k, (x) => tx`select id::float8 as id, kind, section, body from assess.attempt_comments where id = any(${x}::bigint[])`,
        (r) => ({ kind: r.kind, section: r.section, body: r.body }));
    case "prompts":
      return rows(l, k, (x) => tx`select id::float8 as id, content from ai.prompts where id = any(${x}::bigint[])`, (r) => ({ text: r.content }));
  }
}

/** 장부 밖(사람이 화면에서 만든) 자식이 붙은 부모 W-HUB 줄 번호: 시험지(문항·묶음·미디어·응시·응시 코드) · 응시(코멘트·문항 점수) · linked = 학생과 이은 응시 · 미디어·묶음(가리키는 문항·묶음)
 *  · 문항(운영 응시의 시험 시점 문항 assess.items.bank_question_id 가 가리킴 — 옮긴 문항 점수 줄은 bank_question_id 를 비워 두므로 가리키면 운영 것) */
export async function foreignParents(tx: Tx, l: Ledger): Promise<{ papers: Set<number>; attempts: Set<number>; linked: Set<number>; media: Set<number>; bundles: Set<number>; questions: Set<number> }> {
  const pid = [...ids(l, "papers"), ...ids(l, "deleted_papers")], q = ids(l, "questions"), b = ids(l, "bundles"), m = [...ids(l, "media"), ...ids(l, "brand")];
  const a = ids(l, "attempts"), c = ids(l, "comments"), det = ids(l, "item_details");
  const set = (rs: Row[]) => new Set(rs.map((r) => Number(r.id)));
  // 응시 코드(0032 assess.diag_sessions — paper_id 가 지우기 옵션 없이 시험지를 가리킴): 응시 줄 없이 코드만 발급돼도 그 시험지는 남긴다(Rv274 낮음 5).
  //   0032 가 아직 없는 DB 에서는 이 조건을 건너뛴다
  const [{ sess }] = await tx`select to_regclass('assess.diag_sessions') is not null as sess`;
  const codes = sess ? tx`or exists (select 1 from assess.diag_sessions x where x.paper_id = p.id)` : tx``;
  return {
    papers: pid.length ? set(await tx`select p.id::float8 as id from bank.papers p where p.id = any(${pid}::bigint[]) and (
        exists (select 1 from bank.questions x where x.paper_id = p.id and not (x.id = any(${q}::bigint[])))
        or exists (select 1 from bank.bundles x where x.paper_id = p.id and not (x.id = any(${b}::bigint[])))
        or exists (select 1 from bank.media x where x.paper_id = p.id and not (x.id = any(${m}::bigint[])))
        or exists (select 1 from assess.attempts x where x.assessment_id = p.assessment_id and not (x.id = any(${a}::bigint[])))
        ${codes})`) : new Set(),
    attempts: a.length ? set(await tx`select t.id::float8 as id from assess.attempts t where t.id = any(${a}::bigint[]) and (
        exists (select 1 from assess.attempt_comments x where x.attempt_id = t.id and not (x.id = any(${c}::bigint[])))
        or (exists (select 1 from assess.item_scores x where x.attempt_id = t.id) and not (t.id = any(${det}::bigint[]))))`) : new Set(),
    linked: a.length ? set(await tx`select id::float8 as id from assess.attempts where id = any(${a}::bigint[]) and student_id is not null`) : new Set(),
    media: m.length ? set(await tx`select t.id::float8 as id from bank.media t where t.id = any(${m}::bigint[]) and (
        exists (select 1 from bank.questions x where x.image_media_id = t.id and not (x.id = any(${q}::bigint[])))
        or exists (select 1 from bank.bundles x where (x.image_media_id = t.id or x.audio_media_id = t.id) and not (x.id = any(${b}::bigint[]))))`) : new Set(),
    bundles: b.length ? set(await tx`select t.id::float8 as id from bank.bundles t where t.id = any(${b}::bigint[]) and
        exists (select 1 from bank.questions x where x.bundle_id = t.id and not (x.id = any(${q}::bigint[])))`) : new Set(),
    questions: q.length ? set(await tx`select distinct bank_question_id::float8 as id from assess.items where bank_question_id = any(${q}::bigint[])`) : new Set(),
  };
}
