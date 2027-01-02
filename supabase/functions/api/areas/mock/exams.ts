// 성적 › 모의고사: 시험 목록·열기·만들기·설정·삭제·함께 보는 중(영역 scores_mock).
// 권한(결정 등록부 Q-03): 보기 = 열람 이상, 점수 입력 = 입력(scores.ts), 시험 만들기·설정·삭제 = 관리. 서버가 막는다.
// 실전특강 회차 연결(Q-01)은 없앴다(문서 61): 실전특강 평가는 다른 시험이고, 수업 화면은 학생·시험 기준으로 모의고사를 읽기만 한다(report.ts mockScoresOf).
// DB 칸 assessments.class_session_id 는 읽지도 쓰지도 않는다. 값이 남아 있으면 설정 저장·삭제 때 clearOldLink 가 비운다(칸을 지운 뒤에도 그대로 동작, 문서 61 3절).
// 원본 wmock 서버 examList·examGet·examSave·configSave·examDelete·ping·examRev(51번 6절)에 해당한다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { guardItems } from "../../lib/mock_own.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { sameVer, ymdDate } from "../../lib/scope.ts";
import { fail, numIn, str, strIn } from "../../lib/util.ts";
import { ITEM_NO, R9 } from "../../lib/mock_calc.ts";
import { areasOf, clearOldLink, convOf, DEF_AREAS, DEF_CUTS, examOf, fillBlankGrades, type Item, loadSheet, sheetOut, stuSum, SUBJ, type Subj, SUBJ_KO, defaultTitle } from "../../lib/mock_data.ts";
import { areaListed, areasIn, convIn, dupRound, ensureSections, lockRound, MAX_CUTS, MAX_ITEMS, numOrNull, roundOf, setLog, yearOf } from "../../lib/mock_setup.ts";
import { examClassSum } from "../../lib/class_sci.ts";
import { tell, tellLines, tellOdd } from "../../lib/mock_tell.ts";
import { ownPart } from "../../lib/mock_own.ts";
import setupActions from "./setup.ts";
import cutActions from "./setup_cut.ts";

const AREA = "scores_mock";
// 검사·잠금 도구는 lib/mock_setup.ts 로 옮겼다(칸 단위 저장 setup.ts·setup_cut.ts 와 같이 씀). 가져오기·성적 추이가 이 파일에서 가져가던 이름은 그대로 내보낸다.
export { dupRound, ensureSections, lockRound, numOrNull, roundOf, yearOf };

export interface ItemIn { id: number | null; no: string; area: string; max: number }
export function itemsIn(raw: unknown, areas: string[], s: Subj): ItemIn[] {
  const list = Array.isArray(raw) ? raw : [];
  if (list.length > MAX_ITEMS) fail(`${SUBJ_KO[s]} 문항은 ${MAX_ITEMS}개까지입니다.`);
  areaListed(list, areas, s);
  return list.map((x: Record<string, unknown>, i) => {
    const no = strIn(x?.no, 20, "문항번호는");
    if (!ITEM_NO.test(no)) fail(`${SUBJ_KO[s]} ${i + 1}번째 문항번호 '${no}' 는 1 또는 1-1 형식으로 입력하세요.`);
    const area = str(x?.area, 30);
    const max = Number(x?.max ?? 0);
    if (!Number.isFinite(max) || max < 0 || max > 999) fail(`${SUBJ_KO[s]} 문항 ${no} 의 배점이 올바르지 않습니다.`);
    return { id: x?.id == null || x?.id === "" ? null : numIn(x.id, "문항 번호"), no, area, max: Math.round(max * 10) / 10 };
  });
}
export const sameItems = (a: Item[], b: ItemIn[]) => a.length === b.length && a.every((x, i) => x.id === b[i].id && x.no === b[i].no && x.area === b[i].area && R9(x.max) === R9(b[i].max));

/** 문항 저장: 지운 문항(점수도 함께 지워짐) → 고친 문항 → 새 문항. 순서 = 화면 순서 */
export async function saveItems(tx: Tx, examId: number, secId: number, old: Item[], next: ItemIn[]): Promise<void> {
  const keep = new Set(next.filter((x) => x.id != null).map((x) => x.id));
  for (const x of next) if (x.id != null && !old.some((o) => o.id === x.id)) fail("이 시험의 문항이 아닌 것이 있습니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
  const gone = old.filter((o) => !keep.has(o.id)).map((o) => o.id);
  if (gone.length) await tx`delete from assess.items where id = any(${gone}) and assessment_id = ${examId}`;
  for (const [i, x] of next.entries()) {
    if (x.id != null) await tx`update assess.items set no = ${x.no}, area = ${x.area}, max = ${x.max}, sort = ${i} where id = ${x.id} and assessment_id = ${examId}`;
    else await tx`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${examId}, ${secId}, ${x.no}, ${x.area}, ${x.max}, ${i})`;
  }
}

/** 시험 목록(왼쪽 시험 목록의 응시 인원 takers 포함). 시험 목록 화면(mockList)과 첫 화면(areas/core/home.ts)이 같이 쓴다.
 *  응시 인원은 응시 줄을 한 번만 훑어 시험마다 센다 — 시험 줄마다 따로 세면 응시 줄 표 전체를 시험 수만큼 훑는다(시험 62개 · 응시 줄 6만에서 0.6초) */
export async function mockRows(tx: Tx, ws: string) {
  return await tx`select a.id::int as id, a.school_year, a.round, a.title, a.date::text as date, a.in_mock_total, a.updated_at, a.updated_by, a.ver,
                         coalesce(u.name, '') as updated_by_name,
                         coalesce(t.n, 0) as takers
                  from assess.assessments a left join core.users u on u.email = a.updated_by
                    left join (select assessment_id, count(*)::int as n from assess.attempts where kind = 'mock' group by assessment_id) t on t.assessment_id = a.id
                  where a.workspace_id = ${ws} and a.kind = 'mock' and a.status = 'active'
                  order by a.school_year desc, a.round`;
}

export default [
  defineAction({
    name: "mockList", who: { area: AREA, need: "viewer" },
    // classes = 성적 추이의 반 탭을 보는 중: 그 응시자들의 지금 반(examClassSum)
    // people_year = 성적 추이의 10초 확인이 보고 있는 학년도: 그 학년도 응시자의 명부 판 번호 합(stuSum — 이름만 고친 것은 시험이 바뀌지 않아 이것으로 안다)
    run: async ({ tx, ws, body }) => {
      const rows = await mockRows(tx, ws), y = body.people_year == null ? 0 : yearOf(body.people_year);
      const on = y ? rows.filter((e) => e.school_year === y).map((e) => e.id as number) : [];
      return { ok: true, rows, ...(y ? { people: await stuSum(tx, on), ...(body.classes === true ? { classes: await examClassSum(tx, ws, on) } : {}) } : {}) };
    },
  }),

  defineAction({
    name: "mockGet", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body, me, access }) => {
      const e = await examOf(tx, ws, body.id);
      return { ...(await sheetOut(tx, e, ROLE_RANK[access!.role] >= ROLE_RANK.editor)), ...(await ownPart(tx, ws, e.id, me, access!)) }; // own = 과목 선생님이 맡은 과목(lib/mock_own.ts)
    },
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
      return { ok: true, ver: e.ver, revs: { math: rev("math"), sci: rev("sci") }, people: await stuSum(tx, e.id), ...(body.classes === true ? { classes: await examClassSum(tx, ws, e.id) } : {}), viewers: viewers.map((v) => v.name || String(v.email).split("@")[0]) };
    },
  }),

  /** 새 시험(관리). 앞 차수 복사 = 문항·영역·배점·환산 비율·커트라인 줄 이름(값은 비움), 시행일은 비움(원본 L851~L864).
   *  다시 보내기(lib/resend.ts): 같은 열쇠로 앞서 만든 시험이 있으면 또 만들지 않고 그 시험을 알려 준다. 답을 못 받고 값을 고쳐 보냈으면(rs.fix) 그 시험의 학년도 · 차수 · 이름 · 앞 차수 복사를
   *  이번 값으로 다시 놓는다 — 만든 뒤 아무도 손대지 않은(판 그대로 · 응시 줄 없음) 시험일 때만. 그사이 지워졌으면 새로 만든다 */
  defineAction({
    name: "mockCreate", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const year = yearOf(body.school_year), round = roundOf(body.round);
      const title = strIn(body.title, 100, "시험 이름은") || await defaultTitle(tx, ws);
      const rs = await resendOf(tx, ws, "mockCreate", body.client_key, me.email, body.was_keys);
      await lockRound(tx, ws, year, round);
      const [had] = rs.had ? await tx`select id::int as id, ver, school_year, round, title from assess.assessments where id = ${Number(rs.had)} and workspace_id = ${ws} and kind = 'mock' and status = 'active' for update` : [];
      if (had && !rs.fix) return { ok: true, id: had.id, again: true, about: [], odd: false };
      if (had) sameAsSent((await tx`select 1 from assess.attempts where assessment_id = ${had.id} limit 1`).length ? -1 : had.ver, rs);
      await dupRound(tx, ws, year, round, had?.id);
      let config: Record<string, unknown> = { conv: { math: "1.2", sci: "2/3" }, memo: "", areas: DEF_AREAS };
      let cuts = DEF_CUTS.map((name) => ({ name }));
      let src: Awaited<ReturnType<typeof loadSheet>> | null = null;
      if (body.copy_from != null && body.copy_from !== "") {
        const p = await examOf(tx, ws, body.copy_from);
        src = await loadSheet(tx, p.id);
        config = { conv: p.config?.conv ?? config.conv, memo: "", areas: p.config?.areas ?? DEF_AREAS };
        cuts = src.cutoffs.map((c) => ({ name: c.name }));
      }
      if (had) { // 문항 · 커트라인 줄은 아래에서 다시 놓는다(점수가 없는 시험)
        await tx`delete from assess.items where assessment_id = ${had.id}`; await tx`delete from assess.cutoffs where assessment_id = ${had.id}`;
      }
      const [e] = had ? await tx`update assess.assessments set school_year = ${year}, round = ${round}, title = ${title}, config = ${tx.json(config as never)}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${had.id} returning id::int as id`
        : await tx`insert into assess.assessments (workspace_id, kind, school_year, round, title, config, created_by, updated_by)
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
      for (const [i, c] of cuts.entries()) await tx`insert into assess.cutoffs (assessment_id, name, sort) values (${e.id}, ${c.name}, ${i})`;
      await rs.keep(e.id, (await tx`select ver from assess.assessments where id = ${e.id}`)[0].ver);
      await setLog(tx, e.id, "exam_create", had ? { school_year: had.school_year, round: had.round, title: had.title } : null, { school_year: year, round, title, copy_from: src ? Number(body.copy_from) : null }, me.email);
      await log(tx, me.email, "모의 시험 만들기", { id: e.id, school_year: year, round, copy_from: body.copy_from ?? null }, ws, AREA);
      const at = { config: config as never }, conv = convOf(at);
      const t = tell(src ? src.items : { math: [], sci: [] }, { math: areasOf(at, "math"), sci: areasOf(at, "sci") }, conv);
      return { ok: true, id: e.id, about: tellLines(t, conv), odd: tellOdd(t) };
    },
  }),

  /** 시험 설정 저장(관리). 문항을 바꾼 과목에 그사이 다른 사람이 점수·문항을 바꿨으면 거절(원본 revs, 51번 4-3).
   *  배점을 줄여 이미 넣은 점수가 만점을 넘게 되면 깎지 않고 거절 + 목록(D-04, 원본은 깎음 — 일부러 다름). */
  defineAction({
    name: "mockConfigSave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      // 잠금 순서: 학년도·차수 잠금 → 시험 줄(가져오기·옛 자료 옮기기와 같은 순서 — 서로 기다리다 막히지 않게, 4-D 확인 검수 L-A)
      const year = yearOf(body.school_year), round = roundOf(body.round);
      const pre = await examOf(tx, ws, body.id);
      const moved = year !== pre.school_year || round !== pre.round;
      if (moved) await lockRound(tx, ws, year, round);
      const e = await examOf(tx, ws, body.id, true);
      sameVer(e.ver, body.ver);
      if (year !== e.school_year || round !== e.round) { if (!moved) await lockRound(tx, ws, year, round); await dupRound(tx, ws, year, round, e.id); }
      const date = body.date == null || body.date === "" ? null : ymdDate(body.date, e.date);
      const conv = { math: convIn((body.conv as Record<string, unknown>)?.math, "수학"), sci: convIn((body.conv as Record<string, unknown>)?.sci, "과학") };
      const areas = { math: areasIn((body.areas as Record<string, unknown>)?.math, "math"), sci: areasIn((body.areas as Record<string, unknown>)?.sci, "sci") };
      const inTotal = body.in_mock_total !== false;
      const cutsRaw = (Array.isArray(body.cutoffs) ? body.cutoffs : []) as Record<string, unknown>[];
      const cuts = cutsRaw.map((c) => {
        const math = numOrNull(c.math, "커트라인 수학"), sci = numOrNull(c.sci, "커트라인 과학");
        return { name: strIn(c.name, 60, "커트라인 이름은"), math, sci, total: math == null && sci == null ? null : (math ?? 0) + (sci ?? 0) };
      }).filter((c) => c.name); // 이름 없는 줄은 버림(원본 서버 L78)
      if (cuts.length > MAX_CUTS) fail(`커트라인 줄은 ${MAX_CUTS}개까지입니다.`);
      await ensureSections(tx, e.id);
      const sh = await loadSheet(tx, e.id);
      const revs = (body.revs ?? {}) as Record<string, unknown>;
      const items = { math: itemsIn((body.items as Record<string, unknown>)?.math, areas.math, "math"), sci: itemsIn((body.items as Record<string, unknown>)?.sci, areas.sci, "sci") };
      const changed: Subj[] = [];
      for (const s of SUBJ) {
        if (sameItems(sh.items[s], items[s])) continue;
        if (Number(revs[s]) !== sh.sec[s].rev) fail(`다른 분이 그사이 ${SUBJ_KO[s]} 문항이나 점수를 바꿨습니다. 다시 불러온 뒤 해 주세요.`, 409, "conflict");
        changed.push(s);
      }
      // 과목 선생님: 점수가 든 남의 과목 문항은 빼거나 영역을 바꾸지 못한다(칸 하나 · 삭제와 같은 규칙)
      for (const s of changed) {
        const to = new Map(items[s].map((x) => [x.id, x.area]));
        await guardItems(tx, ws, e.id, me, access!, sh.items[s].filter((o) => to.get(o.id) !== o.area).map((o) => ({ ...o, s })));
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
      // 바뀐 내역(서버 바탕 4): 통째 저장도 한 줄 — 지워지는 문항은 번호·영역·배점과 함께 지워지는 점수까지 남긴다(문항 줄이 없어지면 item_id 가 비워짐)
      const gone: Record<string, unknown>[] = [];
      for (const s of changed) {
        const keep = new Set(items[s].map((x) => x.id));
        for (const o of sh.items[s].filter((x) => !keep.has(x.id))) {
          const sc = await tx`select attempt_id::int as a, score::float as v from assess.item_scores where item_id = ${o.id} and score is not null order by attempt_id`;
          gone.push({ s, no: o.no, area: o.area, max: o.max, scores: sc.map((r) => ({ a: r.a, v: r.v })) });
        }
      }
      await setLog(tx, e.id, "config_save", null, { changed, items: { math: items.math.length, sci: items.sci.length }, cutoffs: cuts.length, deleted_items: gone }, me.email);
      for (const s of changed) { await saveItems(tx, e.id, sh.sec[s].id, sh.items[s], items[s]); await tx`update assess.sections set rev = rev + 1 where id = ${sh.sec[s].id}`; }
      await tx`delete from assess.cutoffs where assessment_id = ${e.id}`;
      for (const [i, c] of cuts.entries()) {
        await tx`insert into assess.cutoffs (assessment_id, name, math, sci, total, sort) values (${e.id}, ${c.name}, ${c.math}, ${c.sci}, ${c.total}, ${i})`;
      }
      const config = { ...e.config, conv, areas, memo: strIn(body.memo, 2000, "메모는", String(e.config?.memo ?? "")) };
      await clearOldLink(tx, e.id);
      await tx`update assess.assessments set school_year = ${year}, round = ${round}, title = ${strIn(body.title, 100, "시험 이름은", e.title)}, date = ${date},
               config = ${tx.json(config as never)}, in_mock_total = ${inTotal},
               ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${e.id}`;
      // 시행일을 넣거나 고쳤으면 학년이 빈칸인 줄만 그날의 학교 학년으로(칸 저장 setup.ts 와 같음)
      if (date && date !== e.date && await fillBlankGrades(tx, e.id, me.email)) await tx`update assess.sections set rev = rev + 1 where assessment_id = ${e.id} and key = 'math'`;
      await log(tx, me.email, "모의 시험 설정", { id: e.id, school_year: year, round, changed, items: { math: items.math.length, sci: items.sci.length } }, ws, AREA);
      return await sheetOut(tx, await examOf(tx, ws, e.id), true);
    },
  }),

  /** 시험 삭제(관리): { id, ver, takers?, scores? } — takers · scores = 확인 창이 보인 응시 수 · 넣은 점수 칸 수(보낸 때만 견줌: 응시 줄을 넣고 빼는 것과 점수를 넣는 것은 시험 판을 올리지 않으므로). 지우지 않고 '삭제' 표시만(D-07) — 응시 줄·점수는 그대로 남고 되살릴 수 있다. 옛 연결 칸도 비운다. */
  defineAction({
    name: "mockDelete", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const e = await examOf(tx, ws, body.id, true);
      const n = body.takers == null ? null : numIn(body.takers, "응시 수", 0);
      const moved = n != null && n !== (await tx`select count(*)::int as n from assess.attempts where assessment_id = ${e.id}`)[0].n;
      const cells = body.scores == null ? null : numIn(body.scores, "점수 칸 수", 0);
      const scored = cells != null && cells !== (await tx`select count(*)::int as n from assess.item_scores x join assess.attempts a on a.id = x.attempt_id where a.assessment_id = ${e.id} and x.score is not null`)[0].n;
      if (Number(body.ver) !== e.ver || moved || scored) fail("그사이 다른 분이 이 시험을 고쳐 삭제하지 않았습니다. 바뀐 내용을 확인한 뒤 다시 삭제해 주세요.", 409, "conflict");
      await clearOldLink(tx, e.id);
      await tx`update assess.assessments set status = 'deleted', ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${e.id}`;
      await setLog(tx, e.id, "exam_delete", { school_year: e.school_year, round: e.round, title: e.title }, null, me.email);
      await log(tx, me.email, "모의 시험 삭제", { id: e.id, school_year: e.school_year, round: e.round, title: e.title }, ws, AREA);
      return { ok: true };
    },
  }),

  // 시험 설정 칸 단위 저장(서버 바탕 4 — S1): 기본 정보·문항 setup.ts, 커트라인 setup_cut.ts. handler.ts 를 고치지 않으려고 이 파일에 붙여 내보낸다.
  ...setupActions,
  ...cutActions,
];
