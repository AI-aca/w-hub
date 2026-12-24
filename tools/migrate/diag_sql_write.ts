// 온라인 진단 옮기기 SQL 어댑터 — 쓰기 쪽(diag_store_sql.ts 가 씀). diag_project.ts 꼴(Rec.data) → W-HUB 0031 표.
//   넣거나 고친 줄은 core.migration_rows 장부에 job 'diag_<종류>' · key · wid(W-HUB 줄 번호) · fp(넣은 값 지문 md5)로 적는다.
//   지운 줄은 장부에서도 지운다. 작업공간은 작업공간 B 고정(WS), 만든 사람 칸은 BY(옮긴 줄 표시).
//   학생 개인정보는 SQL 글자에 넣지 않고 매개변수로만 보낸다.
import { createHash } from "node:crypto";
import { canonical } from "./diag_compare.ts";
import { mediaTarget } from "./diag_media.ts";
import type { Kind, Rec } from "./diag_sheet.ts";
import { JOB, type Ledger, type Tx, WS } from "./diag_sql_read.ts";

export { WS };
export const BY = "옛 자료(진단)";
/** 옮기는 사이 화면에서 배너를 바꾸거나 지웠을 때 멈추는 글(검수 Rv288 L3) */
export const BANNER_MOVED = "성적표 배너를 옮기는 사이 화면에서 배너를 바꾸거나 지웠습니다. 그 배너를 덮거나 지우거나 되살리지 않고 멈춥니다(모두 되돌림). 다시 돌리면 바뀐 배너는 건너뜁니다.";
export const fpOf = (data: Record<string, unknown>) => createHash("md5").update(canonical(data)).digest("hex");

type D = Record<string, unknown>;
const s = (v: unknown) => (v == null ? "" : String(v));
const n = (v: unknown) => (v == null ? null : Number(v));
type J = Parameters<Tx["json"]>[0];

/** 쓰기에 필요한 것: 장부(쓰면서 함께 고침) */
export class Writer {
  constructor(private tx: Tx, private l: Ledger) {}
  private wid(k: Kind, key: string): number | null { return this.l.get(k)!.get(key)?.wid ?? null; }
  private paperId(key: unknown): number {
    const id = this.wid("papers", s(key)) ?? this.wid("deleted_papers", s(key));
    if (id == null) throw new Error(`옮긴 시험지가 없습니다(${s(key)}).`);
    return id;
  }
  private async assessId(paperKey: unknown): Promise<number> {
    const [r] = await this.tx`select assessment_id::float8 as a from bank.papers where id = ${this.paperId(paperKey)}`;
    if (r?.a == null) throw new Error(`시험지에 시험이 없습니다(${s(paperKey)}).`);
    return Number(r.a);
  }
  private media(paper: unknown, kind: "image" | "audio", ref: unknown): number | null {
    const t = s(ref);
    return t.startsWith("drive:") ? this.wid("media", `m:${s(paper)}:${kind}:${t.slice(6)}`) : null;
  }
  private async mark(k: Kind, key: string, wid: number, data: D) {
    const fp = fpOf(data);
    await this.tx`insert into core.migration_rows (job, key, fp, wid) values (${JOB(k)}, ${key}, ${fp}, ${wid})
      on conflict (job, key) do update set fp = excluded.fp, wid = excluded.wid, updated_at = now()`;
    this.l.get(k)!.set(key, { wid, fp });
  }

  /** 넣거나 고치기. 장부의 줄이 있으면 고치고, 없으면(처음이거나 사람이 지움 — 사람이 지운 줄은 diag_store 가 건너뜀) 넣는다 */
  async upsert(k: Kind, recs: Rec[]) {
    for (const r of recs) {
      const old = this.wid(k, r.key);
      const wid = await this.one(k, r.key, r.data, old);
      await this.mark(k, r.key, wid, r.data);
    }
  }

  private async one(k: Kind, key: string, d: D, old: number | null): Promise<number> {
    const tx = this.tx;
    const upd = async (q: Promise<readonly D[]>) => ((await q)[0] ? old! : null);
    switch (k) {
      case "classes": {
        if (old != null && await upd(tx`update assess.diag_classes set grade = ${s(d.grade)}, name = ${s(d.name)}, sort = ${Number(d.sort)}, is_below = ${!!d.is_below},
            deleted_at = null, ver = ver + 1, updated_by = ${BY}, updated_at = now() where id = ${old} returning id`) != null) return old;
        return Number((await tx`insert into assess.diag_classes (workspace_id, grade, name, sort, is_below, created_by, updated_by)
          values (${WS}, ${s(d.grade)}, ${s(d.name)}, ${Number(d.sort)}, ${!!d.is_below}, ${BY}, ${BY}) returning id::float8 as id`)[0].id);
      }
      case "class_avg": {
        const v = [n(d.listening), n(d.reading), n(d.writing), n(d.vocab), n(d.grammar), n(d.total)];
        if (old != null && await upd(tx`update assess.diag_class_avg set grade = ${s(d.grade)}, class_name = ${s(d.class_name)}, listening = ${v[0]}, reading = ${v[1]},
            writing = ${v[2]}, vocab = ${v[3]}, grammar = ${v[4]}, total = ${v[5]}, ver = ver + 1, updated_by = ${BY}, updated_at = now() where id = ${old} returning id`) != null) return old;
        return Number((await tx`insert into assess.diag_class_avg (workspace_id, grade, class_name, listening, reading, writing, vocab, grammar, total, updated_by)
          values (${WS}, ${s(d.grade)}, ${s(d.class_name)}, ${v[0]}, ${v[1]}, ${v[2]}, ${v[3]}, ${v[4]}, ${v[5]}, ${BY}) returning id::float8 as id`)[0].id);
      }
      case "papers":
      case "deleted_papers": {
        const del = k === "deleted_papers" ? s(d.deleted_at_legacy) : null;
        const status = del ? "deleted" : "active";
        const at = del ? tx`(to_timestamp(${del}, 'YYYYMMDD_HH24MISS')::timestamp at time zone 'Asia/Seoul')` : tx`null`;
        if (old != null) {
          const [p] = await tx`update bank.papers set name = ${s(d.name)}, classification = ${s(d.classification)}, target_grade = ${s(d.target_grade)},
              time_limit_min = ${Number(d.time_limit_min ?? 0)}, sort = ${Number(d.sort ?? 0)}, deleted_at = ${at}, deleted_by = ${del ? BY : ""},
              ver = ver + 1, updated_by = ${BY}, updated_at = now() where id = ${old} returning assessment_id::float8 as a`;
          if (p) {
            await tx`update assess.assessments set title = ${s(d.name)}, school_year = ${Number(d.school_year)}, status = ${status}, ver = ver + 1, updated_by = ${BY},
              updated_at = now() where id = ${p.a}`;
            return old;
          }
        }
        const [a] = await tx`insert into assess.assessments (workspace_id, kind, school_year, title, legacy_ref, status, created_by, updated_by)
          values (${WS}, 'diag', ${Number(d.school_year)}, ${s(d.name)}, ${key}, ${status}, ${BY}, ${BY}) returning id::float8 as id`;
        return Number((await tx`insert into bank.papers (workspace_id, assessment_id, name, classification, target_grade, time_limit_min, sort, legacy_id,
            deleted_at, deleted_by, created_by, updated_by)
          values (${WS}, ${a.id}, ${s(d.name)}, ${s(d.classification)}, ${s(d.target_grade)}, ${Number(d.time_limit_min ?? 0)}, ${Number(d.sort ?? 0)}, ${key},
            ${at}, ${del ? BY : ""}, ${BY}, ${BY}) returning id::float8 as id`)[0].id);
      }
      case "media":
      case "brand": {
        const kind = k === "brand" ? "brand" : s(d.kind), pid = k === "brand" ? null : this.paperId(d.paper);
        const { path, mime } = mediaTarget(k, d), drive = s(d.drive_id) || null;
        if (old != null && await upd(tx`update bank.media set paper_id = ${pid}, kind = ${kind}, storage_path = ${path}, mime = ${mime}, bytes = ${Number(d.bytes)},
            sha256 = ${s(d.sha256)}, file_name = ${s(d.name)}, legacy_drive_id = ${drive} where id = ${old} returning id`) != null) return old;
        return Number((await tx`insert into bank.media (workspace_id, paper_id, kind, storage_path, mime, bytes, sha256, file_name, legacy_drive_id, created_by)
          values (${WS}, ${pid}, ${kind}, ${path}, ${mime}, ${Number(d.bytes)}, ${s(d.sha256)}, ${s(d.name)}, ${drive}, ${BY}) returning id::float8 as id`)[0].id);
      }
      case "bundles": {
        const pid = this.paperId(d.paper), img = this.media(d.paper, "image", d.image), aud = this.media(d.paper, "audio", d.audio);
        const set = s(d.set_id) || null, mp = Number(d.max_play ?? 1), sort = Number(d.legacy_row ?? 0);
        if (old != null && await upd(tx`update bank.bundles set paper_id = ${pid}, legacy_id = ${set}, title = ${s(d.title)}, body_html = ${s(d.body)}, image_media_id = ${img},
            audio_media_id = ${aud}, audio_max_play = ${mp}, linked_nos = ${s(d.linked_nos)}, sort = ${sort}, ver = ver + 1, updated_by = ${BY}, updated_at = now()
            where id = ${old} returning id`) != null) return old;
        return Number((await tx`insert into bank.bundles (paper_id, legacy_id, title, body_html, image_media_id, audio_media_id, audio_max_play, linked_nos, sort, created_by, updated_by)
          values (${pid}, ${set}, ${s(d.title)}, ${s(d.body)}, ${img}, ${aud}, ${mp}, ${s(d.linked_nos)}, ${sort}, ${BY}, ${BY}) returning id::float8 as id`)[0].id);
      }
      case "questions": {
        const pid = this.paperId(d.paper), img = this.media(d.paper, "image", d.image);
        const bid = s(d.set_id) ? this.wid("bundles", `b:${s(d.paper)}:${s(d.set_id)}`) : null;
        const v = {
          no: d.no as number, section: s(d.section), sub: s(d.sub_type), qt: s(d.qtype), df: s(d.difficulty), sc: Number(d.score ?? 0), t: s(d.title), p: s(d.passage),
          ch: tx.json(d.choices as J), a: s(d.answer), ma: s(d.model_answer), lt: s(d.label_type), lr: n(d.legacy_row),
        };
        if (old != null && await upd(tx`update bank.questions set paper_id = ${pid}, no = ${v.no}, section = ${v.section}, sub_type = ${v.sub}, qtype = ${v.qt},
            difficulty = ${v.df}, score = ${v.sc}, title_html = ${v.t}, passage_html = ${v.p}, image_media_id = ${img}, choices = ${v.ch}::jsonb, answer = ${v.a},
            model_answer = ${v.ma}, bundle_id = ${bid}, label_type = ${v.lt}, legacy_row = ${v.lr}, ver = ver + 1, updated_by = ${BY}, updated_at = now()
            where id = ${old} returning id`) != null) return old;
        return Number((await tx`insert into bank.questions (paper_id, no, section, sub_type, qtype, difficulty, score, title_html, passage_html, image_media_id, choices,
            answer, model_answer, bundle_id, label_type, legacy_row, created_by, updated_by)
          values (${pid}, ${v.no}, ${v.section}, ${v.sub}, ${v.qt}, ${v.df}, ${v.sc}, ${v.t}, ${v.p}, ${img}, ${v.ch}::jsonb, ${v.a}, ${v.ma}, ${bid}, ${v.lt}, ${v.lr},
            ${BY}, ${BY}) returning id::float8 as id`)[0].id);
      }
      case "attempts": {
        const aid = await this.assessId(d.paper), ref = s(d.legacy_ref) || null;
        if (old != null && await upd(tx`update assess.attempts set assessment_id = ${aid}, taker_name = ${s(d.name)}, grade_at = ${s(d.grade)}, legacy_ref = ${ref},
            legacy_row = ${n(d.legacy_row)}, test_date = ${d.test_date == null ? null : s(d.test_date)}::date, class_name = ${s(d.class_name)},
            total_score = ${n(d.total)}, max_score = ${n(d.max)}, score_breakdown = ${tx.json((d.breakdown ?? null) as J)}::jsonb, status = 'submitted', grade_status = 'confirmed',
            ver = ver + 1, updated_by = ${BY}, updated_at = now()
            where id = ${old} returning id`) != null) return old;
        // 8-B 는 제출한(submitted) 응시만 성적표·채점·통계·학급 평균에 쓴다. 옛 점수는 확정된 결과(수동 입력과 같은 confirmed). 시각 칸(started_at·submitted_at)은 지어내지 않음(대조 Mx8B X1·X3·X4)
        return Number((await tx`insert into assess.attempts (assessment_id, taker_name, grade_at, legacy_ref, legacy_row, test_date, class_name, total_score, max_score,
            score_breakdown, status, grade_status, source, created_by, updated_by)
          values (${aid}, ${s(d.name)}, ${s(d.grade)}, ${ref}, ${n(d.legacy_row)}, ${d.test_date == null ? null : s(d.test_date)}::date, ${s(d.class_name)}, ${n(d.total)},
            ${n(d.max)}, ${tx.json((d.breakdown ?? null) as J)}::jsonb, 'submitted', 'confirmed', 'legacy', ${BY}, ${BY}) returning id::float8 as id`)[0].id);
      }
      case "item_details": return await this.details(key, d);
      case "comments": {
        const att = this.wid("attempts", key.replace(/^c:((?:paper|bak):[^:]+:[^:]+).*$/, "att:$1"));
        if (att == null) throw new Error(`코멘트의 응시 줄이 없습니다(${key}).`);
        if (old != null && await upd(tx`update assess.attempt_comments set attempt_id = ${att}, kind = ${s(d.kind)}, section = ${s(d.section)}, body = ${s(d.body)},
            source = 'legacy', ver = ver + 1, updated_by = ${BY}, updated_at = now() where id = ${old} returning id`) != null) return old;
        return Number((await tx`insert into assess.attempt_comments (attempt_id, kind, section, body, source, updated_by)
          values (${att}, ${s(d.kind)}, ${s(d.section)}, ${s(d.body)}, 'legacy', ${BY}) returning id::float8 as id`)[0].id);
      }
      case "prompts": {
        const pk = key.replace(/^prompt:/, "");
        if (old != null && await upd(tx`update ai.prompts set content = ${s(d.text)} where id = ${old} returning id`) != null) return old;
        return Number((await tx`insert into ai.prompts (workspace_id, area, key, version, content, note, created_by)
          values (${WS}, 'diag', ${pk}, 1, ${s(d.text)}, ${BY}, ${BY}) returning id::float8 as id`)[0].id);
      }
      case "banner": {
        // 성적표 배너(core.brand_assets 작업공간 공통 banner 자리, 0036). 줄 번호가 없어 장부 wid 는 0. 화면에서 올린 배너가 있으면 diag_store_sql 이 touched 로 건너뛰게 해
        //   여기까지 오지 않는다(그 사이 생겼으면 아래 넣기가 유일 규칙에 걸려 트랜잭션 전체가 되돌려짐 — 덮지 않음).
        //   고치기는 옮긴 그대로인 줄(updated_by = 옮기기)만: touched 를 본 뒤 화면 저장(brandSave — 이 잠금을 안 잡음)이 바꾼 줄은 0줄 → 멈추고 되돌림(검수 Rv288 L3)
        const bin = Uint8Array.from(atob(s(d.b64)), (c) => c.charCodeAt(0));
        if (old != null) {
          if (await upd(tx`update core.brand_assets set mime = ${s(d.mime)}, data = ${bin}, width = ${Number(d.width)}, height = ${Number(d.height)},
            updated_at = now(), updated_by = ${BY} where workspace_id = ${WS} and slot = 'banner' and center_id is null and updated_by = ${BY} returning 0 as id`) != null) return 0;
          throw new Error(BANNER_MOVED); // 바뀌었거나 지워졌음 — 다시 넣어 살리지도 않음
        }
        await this.bannerFree(); // 장부 밖 배너(화면에서 먼저 올림)가 그 사이 생겼으면 넣지 않고 멈춤
        await tx`insert into core.brand_assets (workspace_id, slot, center_id, mime, data, width, height, updated_by)
          values (${WS}, 'banner', null, ${s(d.mime)}, ${bin}, ${Number(d.width)}, ${Number(d.height)}, ${BY})`;
        return 0;
      }
      case "settings": throw new Error("설정 줄은 옮기지 않습니다(diag_project.ts EXCLUDED).");
    }
  }

  /** 문항별상세: 응시 줄의 문항 점수를 모두 지우고 다시 넣는다. 문항(assess.items)은 시험마다 'diag' 과목 아래 (차례·번호·영역·만점·난이도)가 같으면 함께 씀 */
  private async details(key: string, d: D): Promise<number> {
    const tx = this.tx, att = this.wid("attempts", key.replace(/^det:/, "att:"));
    if (att == null) throw new Error(`문항별상세의 응시 줄이 없습니다(${key}).`);
    const aid = await this.assessId(d.paper);
    await tx`insert into assess.sections (assessment_id, key, name) values (${aid}, 'diag', '진단') on conflict (assessment_id, key) do nothing`;
    const [{ id: sec }] = await tx`select id::float8 as id from assess.sections where assessment_id = ${aid} and key = 'diag'`;
    const items = ((d.items ?? []) as D[]).map((i, k) => ({ ...i, i: k }));
    await tx`delete from assess.item_scores where attempt_id = ${att}`;
    if (items.length) {
      const src = tx.json(items as unknown as J);
      await tx`insert into assess.items (assessment_id, section_id, no, area, max, sort, difficulty)
        select ${aid}, ${sec}, x.no, x.section, x.max, x.i, x.difficulty
        from jsonb_to_recordset(${src}::jsonb) as x(i int, no text, section text, max numeric, difficulty text)
        where not exists (select 1 from assess.items t where t.assessment_id = ${aid} and t.section_id = ${sec} and t.sort = x.i and t.no = x.no and t.area = x.section
          and t.max = x.max and t.difficulty = x.difficulty and t.bank_question_id is null)`;
      await tx`insert into assess.item_scores (attempt_id, item_id, score, answer, correct, ai_graded, feedback, updated_by)
        select ${att}, t.id, x.score, x.answer, x.correct, x.ai_graded, x.feedback, ${BY}
        from jsonb_to_recordset(${src}::jsonb) as x(i int, no text, section text, max numeric, difficulty text, score numeric, answer text, correct boolean, ai_graded boolean, feedback text)
        cross join lateral (select t.id from assess.items t where t.assessment_id = ${aid} and t.section_id = ${sec} and t.sort = x.i and t.no = x.no and t.area = x.section
          and t.max = x.max and t.difficulty = x.difficulty and t.bank_question_id is null order by t.id limit 1) t`;
    }
    await this.dropOrphanItems(aid);
    return att;
  }

  /** 배너 자리에 화면에서 바꾼 배너(옮기기가 쓰지 않은 줄)가 있으면 멈춘다 — 트랜잭션째 되돌려 그 배너를 덮거나 지우지 않게(검수 Rv288 L3) */
  private async bannerFree() {
    const [o] = await this.tx`select updated_by from core.brand_assets where workspace_id = ${WS} and slot = 'banner' and center_id is null and updated_by <> ${BY}`;
    if (o) throw new Error(BANNER_MOVED);
  }

  /** 'diag' 과목 아래 문항 점수가 하나도 없는 옮긴 꼴 문항(문제은행 문항과 잇지 않은 것)을 지운다 */
  private async dropOrphanItems(aid: number) {
    await this.tx`delete from assess.items i using assess.sections c where c.id = i.section_id and c.assessment_id = ${aid} and c.key = 'diag'
      and i.bank_question_id is null and not exists (select 1 from assess.item_scores s where s.item_id = i.id)`;
  }

  /** 옮긴 줄 지우기(장부에서도) */
  async remove(k: Kind, keys: string[]) {
    const tx = this.tx, wids = keys.map((key) => this.wid(k, key)).filter((x): x is number => x != null);
    if (wids.length) {
      switch (k) {
        case "classes": await tx`delete from assess.diag_classes where id = any(${wids}::bigint[])`; break;
        case "class_avg": await tx`delete from assess.diag_class_avg where id = any(${wids}::bigint[])`; break;
        case "papers":
        case "deleted_papers": {
          const as = await tx`delete from bank.papers where id = any(${wids}::bigint[]) returning assessment_id::float8 as a`;
          await tx`delete from assess.assessments where id = any(${as.map((r) => r.a)}::bigint[])`;
          break;
        }
        case "media": case "brand": await tx`delete from bank.media where id = any(${wids}::bigint[])`; break;
        case "bundles": await tx`delete from bank.bundles where id = any(${wids}::bigint[])`; break;
        case "questions": await tx`delete from bank.questions where id = any(${wids}::bigint[])`; break;
        case "attempts": await tx`delete from assess.attempts where id = any(${wids}::bigint[])`; break;
        case "item_details": {
          const as = await tx`select distinct assessment_id::float8 as a from assess.attempts where id = any(${wids}::bigint[])`;
          await tx`delete from assess.item_scores where attempt_id = any(${wids}::bigint[])`;
          for (const r of as) await this.dropOrphanItems(Number(r.a));
          break;
        }
        case "comments": await tx`delete from assess.attempt_comments where id = any(${wids}::bigint[])`; break;
        case "prompts": await tx`delete from ai.prompts where id = any(${wids}::bigint[])`; break;
        case "banner": // 옮긴 그대로인 배너만 지운다(그 사이 화면에서 바꿨으면 멈추고 되돌림 — 검수 Rv288 L3)
          if (!(await tx`delete from core.brand_assets where workspace_id = ${WS} and slot = 'banner' and center_id is null and updated_by = ${BY} returning 1 as x`).length) await this.bannerFree();
          break;
        case "settings": break;
      }
    }
    await tx`delete from core.migration_rows where job = ${JOB(k)} and key = any(${keys}::text[])`;
    for (const key of keys) this.l.get(k)!.delete(key);
  }
}
