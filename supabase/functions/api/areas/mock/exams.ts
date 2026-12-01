// 성적 › 모의고사: 시험 목록·열기·만들기·설정·삭제·함께 보는 중(영역 scores_mock).
// 권한(결정 등록부 Q-03): 보기 = 열람 이상, 점수 입력 = 입력(scores.ts), 시험 만들기·설정·삭제·실전특강 연결 = 관리. 서버가 막는다.
// 원본 wmock 서버 examList·examGet·examSave·configSave·examDelete·ping·examRev(51번 6절)에 해당한다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { sameVer, ymdDate } from "../../lib/scope.ts";
import { fail, str } from "../../lib/util.ts";
import { ITEM_NO, parseRatio, R9 } from "../../lib/mock_calc.ts";
import { DEF_AREAS, DEF_CUTS, examOf, type Item, loadSheet, sheetOut, SUBJ, type Subj, SUBJ_KO } from "../../lib/mock_data.ts";

const AREA = "scores_mock";
const MAX_ITEMS = 200, MAX_CUTS = 20, MAX_AREAS = 10;
export const yearOf = (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n < 2000 || n > 2100) fail("학년도는 2000~2100 입니다."); return n; };
export const roundOf = (v: unknown) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 99) fail("차수는 1~99 입니다."); return n; };
export const numOrNull = (v: unknown, what: string) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 10000) fail(`${what} 값이 올바르지 않습니다.`);
  return n;
};
/** 환산 비율(C-05): 숫자·'.'·'/' 만, 0 보다 커야 함. 저장은 글자 그대로 */
function convIn(v: unknown, what: string): string {
  const s = str(v, 20);
  if (!/^\d+(\.\d+)?(\s*\/\s*\d+(\.\d+)?)?$/.test(s) || !(parseRatio(s) > 0)) fail(`${what} 환산 비율은 1.2 나 2/3 처럼 0 보다 큰 수로 입력하세요.`);
  return s;
}

/** 같은 (작업공간·학년도·차수)를 만드는 쓰기(시험 만들기·설정에서 학년도·차수 바꾸기·엑셀 가져오기)를 차례로 처리한다.
 *  셋이 겹쳐도 뒤 요청은 앞 요청이 만든 시험을 보고 409 로 끝난다(유일 색인 오류 500 이 나지 않게, 4-C 검수 L-1·4-D). 트랜잭션이 끝나면 풀린다. */
export async function lockRound(tx: Tx, ws: string, year: number, round: number): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtext(${`mock-round|${ws}|${year}|${round}`}))`;
}

export async function dupRound(tx: Tx, ws: string, year: number, round: number, except = 0): Promise<void> {
  const [d] = await tx`select id from assess.assessments where workspace_id = ${ws} and kind = 'mock' and status = 'active'
                       and school_year = ${year} and round = ${round} and id <> ${except}`;
  if (d) fail(`${year}학년도 ${round}차 시험이 이미 있습니다.`, 409, "conflict");
}

/** 실전특강 '모의' 회차 연결 검사(Q-01): 같은 작업공간의 모의 표시 회차, 다른 시험에 안 이어짐, 실전특강 쪽에 이미 넣은 모의 점수·만점이 없음 */
async function linkIn(tx: Tx, ws: string, examId: number, v: unknown, inTotal: boolean): Promise<number | null> {
  if (v == null || v === "") return null;
  const sid = Number(v);
  if (!inTotal) fail("'모의 종합 반영 안 함' 시험은 실전특강 회차에 이을 수 없습니다.");
  const [s] = await tx`select s.id from class.sessions s join class.terms t on t.id = s.term_id join class.courses c on c.id = t.course_id
                       where s.id = ${sid} and s.mock and s.kind = 'class' and c.workspace_id = ${ws}`;
  if (!s) fail("실전특강의 모의 회차가 아닙니다.");
  const [o] = await tx`select round, school_year from assess.assessments where class_session_id = ${sid} and id <> ${examId} and status = 'active'`;
  if (o) fail(`그 회차는 이미 ${o.school_year}학년도 ${o.round}차 시험에 이어져 있습니다.`, 409, "conflict");
  const [{ n }] = await tx`select (select count(*) from class.records where session_id = ${sid} and mock is not null)
                                + (select count(*) from class.mock_max where session_id = ${sid}) as n`;
  if (Number(n) > 0) fail(`그 회차에는 실전특강 쪽에서 넣은 모의 점수·만점이 ${n}칸 있습니다. 이중 입력을 막으려고 잇지 않았습니다. 원장님께 확인하세요.`);
  return sid;
}

export async function ensureSections(tx: Tx, examId: number): Promise<void> {
  for (const [i, s] of SUBJ.entries()) {
    await tx`insert into assess.sections (assessment_id, key, name, sort) values (${examId}, ${s}, ${SUBJ_KO[s]}, ${i})
             on conflict (assessment_id, key) do nothing`;
  }
}

export interface ItemIn { id: number | null; no: string; area: string; max: number }
export function itemsIn(raw: unknown, areas: string[], s: Subj): ItemIn[] {
  const list = Array.isArray(raw) ? raw : [];
  if (list.length > MAX_ITEMS) fail(`${SUBJ_KO[s]} 문항은 ${MAX_ITEMS}개까지입니다.`);
  return list.map((x: Record<string, unknown>, i) => {
    const no = str(x?.no, 20);
    if (!ITEM_NO.test(no)) fail(`${SUBJ_KO[s]} ${i + 1}번째 문항번호 '${no}' 는 1 또는 1-1 형식으로 입력하세요.`);
    const area = str(x?.area, 30);
    if (area && !areas.includes(area)) fail(`${SUBJ_KO[s]} 문항 ${no} 의 영역 '${area}' 이 영역 목록에 없습니다.`);
    const max = Number(x?.max ?? 0);
    if (!Number.isFinite(max) || max < 0 || max > 999) fail(`${SUBJ_KO[s]} 문항 ${no} 의 배점이 올바르지 않습니다.`);
    return { id: x?.id == null || x?.id === "" ? null : Number(x.id), no, area, max: Math.round(max * 10) / 10 };
  });
}
function areasIn(raw: unknown, s: Subj): string[] {
  const a = (Array.isArray(raw) ? raw : []).map((x) => str(x, 30)).filter(Boolean);
  if (!a.length) fail(`${SUBJ_KO[s]} 영역을 하나 이상 입력하세요.`);
  if (a.length > MAX_AREAS) fail(`${SUBJ_KO[s]} 영역은 ${MAX_AREAS}개까지입니다.`);
  if (new Set(a).size !== a.length) fail(`${SUBJ_KO[s]} 영역 이름이 겹칩니다.`);
  return a;
}
export const sameItems = (a: Item[], b: ItemIn[]) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.no === b[i].no && x.area === b[i].area && R9(x.max) === R9(b[i].max));

/** 문항 저장: 지운 문항(점수도 함께 지워짐) → 고친 문항 → 새 문항. 순서 = 화면 순서 */
export async function saveItems(tx: Tx, examId: number, secId: number, old: Item[], next: ItemIn[]): Promise<void> {
  const keep = new Set(next.filter((x) => x.id != null).map((x) => x.id));
  for (const x of next) if (x.id != null && !old.some((o) => o.id === x.id)) fail("이 시험의 문항이 아닌 것이 있습니다. 새로 불러온 뒤 다시 하세요.", 409, "conflict");
  const gone = old.filter((o) => !keep.has(o.id)).map((o) => o.id);
  if (gone.length) await tx`delete from assess.items where id = any(${gone}) and assessment_id = ${examId}`;
  for (const [i, x] of next.entries()) {
    if (x.id != null) await tx`update assess.items set no = ${x.no}, area = ${x.area}, max = ${x.max}, sort = ${i} where id = ${x.id} and assessment_id = ${examId}`;
    else await tx`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${examId}, ${secId}, ${x.no}, ${x.area}, ${x.max}, ${i})`;
  }
}

export default [
  defineAction({
    name: "mockList", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws }) => {
      const rows = await tx`select a.id::int as id, a.school_year, a.round, a.title, a.date::text as date, a.in_mock_total,
                                   a.class_session_id::int as class_session_id, a.updated_at, a.updated_by,
                                   (select count(*)::int from assess.attempts t where t.assessment_id = a.id) as takers
                            from assess.assessments a where a.workspace_id = ${ws} and a.kind = 'mock' and a.status = 'active'
                            order by a.school_year desc, a.round`;
      return { ok: true, rows };
    },
  }),

  defineAction({
    name: "mockGet", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body, access }) => await sheetOut(tx, await examOf(tx, ws, body.id), ROLE_RANK[access!.role] >= ROLE_RANK.editor),
  }),

  /** 변경 번호만 가볍게(5초마다) + 함께 보는 중 신호(ping). 다른 사람이 넣은 점수를 알아채는 데 쓴다(원본 examRev·ping). */
  defineAction({
    name: "mockRev", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body, me }) => {
      const e = await examOf(tx, ws, body.id);
      if (body.ping === true) {
        await tx`insert into assess.viewers (assessment_id, email, name) values (${e.id}, ${me.email}, ${me.name})
                 on conflict (assessment_id, email) do update set at = now(), name = excluded.name`;
        await tx`delete from assess.viewers where at < now() - interval '10 minutes'`;
      }
      const secs = await tx`select key, rev from assess.sections where assessment_id = ${e.id}`;
      const viewers = await tx`select name, email from assess.viewers where assessment_id = ${e.id} and email <> ${me.email}
                               and at > now() - interval '40 seconds' order by name`;
      const rev = (k: Subj) => Number(secs.find((s) => s.key === k)?.rev ?? 0);
      return { ok: true, ver: e.ver, revs: { math: rev("math"), sci: rev("sci") }, viewers: viewers.map((v) => v.name || String(v.email).split("@")[0]) };
    },
  }),

  /** 새 시험(관리). 앞 차수 복사 = 문항·영역·배점·환산 비율·커트라인 줄 이름(값은 비움), 시행일은 비움(원본 L851~L864) */
  defineAction({
    name: "mockCreate", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const year = yearOf(body.school_year), round = roundOf(body.round);
      const title = str(body.title, 100) || "와이즈만 전국 모의고사";
      await lockRound(tx, ws, year, round);
      await dupRound(tx, ws, year, round);
      let config: Record<string, unknown> = { conv: { math: "1.2", sci: "2/3" }, memo: "", areas: DEF_AREAS };
      let cuts = DEF_CUTS.map((name) => ({ name, grp: null as number | null }));
      let src: Awaited<ReturnType<typeof loadSheet>> | null = null;
      if (body.copy_from != null && body.copy_from !== "") {
        const p = await examOf(tx, ws, body.copy_from);
        src = await loadSheet(tx, p.id);
        config = { conv: p.config?.conv ?? config.conv, memo: "", areas: p.config?.areas ?? DEF_AREAS };
        cuts = src.cutoffs.map((c) => ({ name: c.name, grp: c.grp }));
      }
      const [e] = await tx`insert into assess.assessments (workspace_id, kind, school_year, round, title, config, created_by, updated_by)
                           values (${ws}, 'mock', ${year}, ${round}, ${title}, ${tx.json(config as never)}, ${me.email}, ${me.email})
                           on conflict do nothing returning id::int as id`;
      if (!e) fail(`${year}학년도 ${round}차 시험이 방금 다른 곳(가져오기 등)에서 만들어졌습니다. 목록을 새로 본 뒤 다시 하세요.`, 409, "conflict");
      await ensureSections(tx, e.id);
      if (src) {
        for (const s of SUBJ) {
          const [sec] = await tx`select id::int as id from assess.sections where assessment_id = ${e.id} and key = ${s}`;
          await saveItems(tx, e.id, sec.id, [], src.items[s].map((x) => ({ id: null, no: x.no, area: x.area, max: x.max })));
        }
      }
      for (const [i, c] of cuts.entries()) await tx`insert into assess.cutoffs (assessment_id, name, sort, grp) values (${e.id}, ${c.name}, ${i}, ${c.grp})`;
      await log(tx, me.email, "모의 시험 만들기", { id: e.id, school_year: year, round, copy_from: body.copy_from ?? null }, ws, AREA);
      return { ok: true, id: e.id };
    },
  }),

  /** 시험 설정 저장(관리). 문항을 바꾼 과목에 그사이 다른 사람이 점수·문항을 바꿨으면 거절(원본 revs, 51번 4-3).
   *  배점을 줄여 이미 넣은 점수가 만점을 넘게 되면 깎지 않고 거절 + 목록(D-04, 원본은 깎음 — 일부러 다름). */
  defineAction({
    name: "mockConfigSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      // 잠금 순서: 학년도·차수 잠금 → 시험 줄(가져오기·옛 자료 옮기기와 같은 순서 — 서로 기다리다 막히지 않게, 4-D 확인 검수 L-A)
      const year = yearOf(body.school_year), round = roundOf(body.round);
      const pre = await examOf(tx, ws, body.id);
      const moved = year !== pre.school_year || round !== pre.round;
      if (moved) await lockRound(tx, ws, year, round);
      const e = await examOf(tx, ws, body.id, true);
      sameVer(e.ver, body.ver);
      if (year !== e.school_year || round !== e.round) { if (!moved) await lockRound(tx, ws, year, round); await dupRound(tx, ws, year, round, e.id); }
      const date = body.date == null || body.date === "" ? null : ymdDate(body.date);
      const conv = { math: convIn((body.conv as Record<string, unknown>)?.math, "수학"), sci: convIn((body.conv as Record<string, unknown>)?.sci, "과학") };
      const areas = { math: areasIn((body.areas as Record<string, unknown>)?.math, "math"), sci: areasIn((body.areas as Record<string, unknown>)?.sci, "sci") };
      const inTotal = body.in_mock_total !== false;
      const link = await linkIn(tx, ws, e.id, body.class_session_id, inTotal);
      const cutsRaw = (Array.isArray(body.cutoffs) ? body.cutoffs : []) as Record<string, unknown>[];
      const cuts = cutsRaw.map((c) => {
        const math = numOrNull(c.math, "커트라인 수학"), sci = numOrNull(c.sci, "커트라인 과학");
        const grp = c.grp == null || c.grp === "" ? null : Number(c.grp);
        if (grp != null && (!Number.isInteger(grp) || grp < 0 || grp > 3)) fail("커트라인 그룹 번호가 올바르지 않습니다.");
        return { name: str(c.name, 60), math, sci, total: math == null && sci == null ? null : (math ?? 0) + (sci ?? 0), grp };
      }).filter((c) => c.name); // 이름 없는 줄은 버림(원본 서버 L78)
      if (cuts.length > MAX_CUTS) fail(`커트라인 줄은 ${MAX_CUTS}개까지입니다.`);
      await ensureSections(tx, e.id);
      const sh = await loadSheet(tx, e.id);
      const revs = (body.revs ?? {}) as Record<string, unknown>;
      const items = { math: itemsIn((body.items as Record<string, unknown>)?.math, areas.math, "math"), sci: itemsIn((body.items as Record<string, unknown>)?.sci, areas.sci, "sci") };
      const changed: Subj[] = [];
      for (const s of SUBJ) {
        if (sameItems(sh.items[s], items[s])) continue;
        if (Number(revs[s]) !== sh.sec[s].rev) fail(`다른 사람이 그사이 ${SUBJ_KO[s]} 문항이나 점수를 바꿨습니다. 새로 불러온 뒤 다시 하세요.`, 409, "conflict");
        changed.push(s);
      }
      // 배점을 줄인 문항에 만점을 넘는 점수가 있으면 거절(목록)
      const over: string[] = [];
      for (const s of changed) {
        for (const x of items[s]) {
          if (x.id == null) continue;
          const [r] = await tx`select count(*)::int as n from assess.item_scores where item_id = ${x.id} and score > ${x.max}`;
          if (r.n > 0) over.push(`${SUBJ_KO[s]} ${x.no}번(배점 ${x.max}) ${r.n}명`);
        }
      }
      if (over.length) fail(`줄인 배점보다 큰 점수가 이미 있어 저장하지 않았습니다: ${over.join(", ")}. 점수를 먼저 고치거나 배점을 다시 확인하세요.`, 400, "over_max");
      for (const s of changed) { await saveItems(tx, e.id, sh.sec[s].id, sh.items[s], items[s]); await tx`update assess.sections set rev = rev + 1 where id = ${sh.sec[s].id}`; }
      await tx`delete from assess.cutoffs where assessment_id = ${e.id}`;
      for (const [i, c] of cuts.entries()) {
        await tx`insert into assess.cutoffs (assessment_id, name, math, sci, total, sort, grp) values (${e.id}, ${c.name}, ${c.math}, ${c.sci}, ${c.total}, ${i}, ${c.grp})`;
      }
      const config = { ...e.config, conv, areas, memo: str(body.memo, 2000) };
      await tx`update assess.assessments set school_year = ${year}, round = ${round}, title = ${str(body.title, 100)}, date = ${date},
               config = ${tx.json(config as never)}, in_mock_total = ${inTotal}, class_session_id = ${link},
               ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${e.id}`;
      await log(tx, me.email, "모의 시험 설정", { id: e.id, school_year: year, round, changed, link, items: { math: items.math.length, sci: items.sci.length } }, ws, AREA);
      return await sheetOut(tx, await examOf(tx, ws, e.id), true);
    },
  }),

  /** 시험 삭제(관리). 지우지 않고 '삭제' 표시만(D-07) — 응시 줄·점수는 그대로 남고 되살릴 수 있다. 실전특강 연결은 푼다. */
  defineAction({
    name: "mockDelete", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const e = await examOf(tx, ws, body.id, true);
      sameVer(e.ver, body.ver);
      await tx`update assess.assessments set status = 'deleted', class_session_id = null, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${e.id}`;
      await log(tx, me.email, "모의 시험 삭제", { id: e.id, school_year: e.school_year, round: e.round, title: e.title, linked_session: e.class_session_id }, ws, AREA);
      return { ok: true };
    },
  }),

  /** 이을 수 있는 실전특강 '모의' 회차 목록(관리, 시험 설정의 연결 고르기) */
  defineAction({
    name: "mockLinkOptions", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws }) => {
      const rows = await tx`select s.id::int as id, s.on_date::text as on_date, s.start_t, s.week_label, c.name as course, t.name as term,
                                   (select a.id::int from assess.assessments a where a.class_session_id = s.id and a.status = 'active') as exam_id
                            from class.sessions s join class.terms t on t.id = s.term_id join class.courses c on c.id = t.course_id
                            where c.workspace_id = ${ws} and s.mock and s.kind = 'class' order by s.on_date desc, s.start_t limit 300`;
      return { ok: true, rows };
    },
  }),
];
