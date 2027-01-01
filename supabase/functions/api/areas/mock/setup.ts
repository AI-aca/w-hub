// 성적 › 모의고사 › 시험 설정 칸 단위 자동 저장(서버 바탕 4 — S1, 관리): 기본 정보 칸 하나 · 문항 칸 하나 · 문항 줄 더하기·삭제·옮기기. 커트라인·표 붙여넣기는 setup_cut.ts.
// 약속(내신 anaCell·anaRowAdd·anaRowDelete·anaRowMove 와 같음): 칸마다 from(고치기 전 값)으로 충돌을 본다. 그사이 다른 분이 바꿨으면 쓰지 않고 HTTP 200 { conflict: true, 지금 값 }.
//   과목 전체 변경 번호(revs)로는 거절하지 않는다(그사이 점수가 들어와도 설정 칸은 저장). 저장할 때마다 시험 ver 를 올린다(다른 화면 5초 확인 mockRev 가 알아챔).
// 지금처럼 거절하는 세 가지(총괄 결정 3): 배점을 줄여 넘치는 점수가 생김(400 over_max, 그 칸만) · 학년도·차수가 다른 시험과 겹침(409 conflict) ·
//   점수가 있는 문항 삭제(409 has_scores → 화면이 확인 창으로 물은 뒤 confirm: true 로 다시 보내면 삭제, 지워지는 점수는 바뀐 내역에 남김).
// 바뀐 내역은 assess.attempt_log 에 한 줄씩(lib/mock_log.ts 가 한국어 이름으로 보여 줌). 원장님 관리 › 변경 기록(core.audit_log)은 칸마다 남기지 않는다(밀리지 않게).
import { defineAction } from "../../lib/registry.ts";
import { inCenters, ROLE_RANK } from "../../lib/perm.ts";
import { guardItems, mockOwn, notMine, ownArea } from "../../lib/mock_own.ts";
import { ymdDate } from "../../lib/scope.ts";
import { fail, numIn, numOpt, str, strIn } from "../../lib/util.ts";
import { regrade, type Regrade, regradeAsk, regradeRows } from "../../lib/mock_regrade.ts";
import { badText, dupNos, fresh } from "../../lib/mock_dup.ts";
import { areasOf, clearOldLink, convOf, examOf, fillBlankGrades, type Subj, SUBJ_KO } from "../../lib/mock_data.ts";
import {
  areaListed, areasIn, bumpExam, convIn, dupRound, examPart, itemAreaIn, itemMaxIn, itemNoIn, itemRows, lockRound, MAX_ITEMS, roundOf, sectionId, setLog, subjIn, writeSort, yearOf,
} from "../../lib/mock_setup.ts";
import { addAt, capCells, fromOf, isItemField, itemOut, itemWant, moveOrder, overCells, overMax, putItem, sameVal } from "../../lib/mock_setcell.ts";
import { josa } from "../../lib/josa.ts";

const AREA = "scores_mock";
const EXAM_FIELDS = ["title", "date", "school_year", "round", "memo", "in_mock_total", "conv.math", "conv.sci", "areas.math", "areas.sci"] as const;
type ExamField = typeof EXAM_FIELDS[number];
type EV = string | number | boolean | string[];
const sameEV = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 이번 저장으로 같은 문항번호가 둘이 되면 받지 않는다(lib/mock_dup.ts) */
function noTwice(before: { no: string }[], after: { no: string }[], s: Subj): void {
  const bad = fresh(dupNos(before, SUBJ_KO[s]), dupNos(after, SUBJ_KO[s]));
  if (bad.length) fail(`${badText(bad)}. 저장하지 않았습니다.`, 400, "dup_no");
}

export default [
  defineAction({
    // 기본 정보 칸 하나: body id · field(EXAM_FIELDS) · value · from. 영역(areas.math·areas.sci)은 목록 통째(value = 새 목록, from = 보던 목록):
    //   같은 자리의 이름이 바뀌면 이름 바꾸기로 보고 그 영역 문항도 같이 바꾼다. 목록에서 빠진 영역을 쓰는 문항이 있으면 400 area_in_use.
    //   시행일(date): regrade(화면이 물어 본 학생 수, 처음은 0)를 보내면 저절로 채워진 학년도 새 시행일의 학년으로 바꾼다(lib/mock_regrade.ts). 바뀔 학생 수가 regrade 와 다르면 쓰지 않고 { regrade: { n, list } } 를 돌려준다 →
    //     화면이 묻고 그 수를 다시 보낸다. regrade 를 안 보내면(옛 화면) 전처럼 빈칸만 채운다.
    //   돌려줌: { value, exam(mockGet 의 exam 모양), ver, filled?(시행일을 넣어 학년 빈칸을 채운 줄 수), regraded?(학년을 바꾼 줄 수) } · 그사이 바뀜 { conflict: true, value(지금 값), exam, ver }.
    name: "mockExamCell", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me, access }) => {
      if (!EXAM_FIELDS.includes(b.field as ExamField)) fail("고칠 수 없는 칸입니다.");
      const f = b.field as ExamField;
      const pre = await examOf(tx, ws, b.id);
      // 학년도·차수: 잠금 순서는 통째 저장과 같게(학년도·차수 잠금 → 시험 줄)
      const want0 = f === "school_year" ? yearOf(b.value) : f === "round" ? roundOf(b.value) : null;
      if (want0 !== null) await lockRound(tx, ws, f === "school_year" ? want0 : pre.school_year, f === "round" ? want0 : pre.round);
      const e = await examOf(tx, ws, b.id, true);
      const conv = convOf(e);
      const now: EV = f === "title" ? e.title : f === "date" ? e.date ?? "" : f === "school_year" ? e.school_year : f === "round" ? e.round
        : f === "memo" ? String(e.config?.memo ?? "") : f === "in_mock_total" ? e.in_mock_total
        : f === "conv.math" ? conv.math : f === "conv.sci" ? conv.sci : areasOf(e, f === "areas.math" ? "math" : "sci");
      let want: EV;
      if (f === "title") { want = strIn(b.value, 100, "시험 이름은", e.title); if (!want) fail("시험 이름을 입력하세요."); }
      else if (f === "date") want = b.value == null || b.value === "" ? "" : ymdDate(b.value);
      else if (f === "school_year" || f === "round") want = want0!;
      else if (f === "memo") want = strIn(b.value, 2000, "메모는", String(e.config?.memo ?? ""));
      else if (f === "in_mock_total") { if (typeof b.value !== "boolean") fail("모의 종합 반영은 켬·끔(true·false)입니다."); want = b.value as boolean; }
      else if (f === "conv.math" || f === "conv.sci") want = convIn(b.value, f === "conv.math" ? "수학" : "과학");
      else want = areasIn(b.value, f === "areas.math" ? "math" : "sci");
      const out = async (x: Record<string, unknown>) => ({ ok: true, ...x, exam: await examPart(tx, await examOf(tx, ws, e.id)) });
      if (sameEV(want, now)) return await out({ value: now }); // 올린 것이 없으면 번호를 주지 않는다(scores.ts revsOf 와 같은 까닭)
      const from = typeof now === "number" ? Number(b.from) : Array.isArray(now) ? (Array.isArray(b.from) ? b.from.map((x) => str(x, 30)) : null)
        : typeof now === "boolean" ? b.from : b.from == null ? "" : String(b.from);
      if (!sameEV(from, now)) return await out({ conflict: true, value: now, ver: e.ver });
      const subj: Subj[] = [];
      let filled = 0; // 시행일을 넣어 학년을 채운 줄 수
      let turn: Regrade[] = []; // 시행일이 바뀌어 학년도 바뀌는 줄(저절로 채워진 것만)
      if (f === "date" && b.regrade != null) { // need_ack = 아직 쓰지 않고 먼저 묻는 답(화면 공용 notSaved 가 '저장 안 됨'으로 셈). 아래 mockItemCell 의 over 도 같음
        turn = await regradeRows(tx, e.id, want as string);
        if (turn.length !== Number(b.regrade)) return await out({ need_ack: true, value: now, regrade: await regradeAsk(tx, e.id, turn), ver: e.ver });
      }
      if (f === "school_year" || f === "round") {
        const y = f === "school_year" ? want as number : e.school_year, r = f === "round" ? want as number : e.round;
        if (y !== pre.school_year || r !== pre.round) await lockRound(tx, ws, y, r); // 잠근 뒤 다른 분이 다른 칸을 바꿨으면 그 차수로 한 번 더(같은 잠금은 겹쳐도 됨)
        await dupRound(tx, ws, y, r, e.id);
        await tx`update assess.assessments set school_year = ${y}, round = ${r} where id = ${e.id}`;
      } else if (f === "title") await tx`update assess.assessments set title = ${want as string} where id = ${e.id}`;
      else if (f === "date") {
        await tx`update assess.assessments set date = ${(want as string) || null} where id = ${e.id}`;
        filled = await fillBlankGrades(tx, e.id, me.email);
        await regrade(tx, e.id, turn, me.email);
        if (filled + turn.length) subj.push("math"); // 응시 줄 학년도 바뀜 — 학년 칸 저장(mockTakerSave)처럼 수학 번호를 올려 다른 화면이 알아채게
      }
      else if (f === "in_mock_total") { await clearOldLink(tx, e.id); await tx`update assess.assessments set in_mock_total = ${want as boolean} where id = ${e.id}`; }
      else {
        const config: Record<string, unknown> = { ...e.config, conv: { ...conv }, areas: { math: areasOf(e, "math"), sci: areasOf(e, "sci") } };
        if (f === "memo") config.memo = want;
        else if (f === "conv.math" || f === "conv.sci") (config.conv as Record<string, string>)[f.slice(5)] = want as string;
        else {
          const s: Subj = f === "areas.math" ? "math" : "sci", old = now as string[], next = want as string[];
          // 같은 자리의 이름이 바뀌고(옛 이름은 새 목록에 없음, 새 이름은 옛 목록에 없음) → 그 영역 문항도 새 이름으로
          const ren = old.filter((o, i) => i < next.length && o !== next[i] && !next.includes(o) && !old.includes(next[i]));
          await guardItems(tx, ws, e.id, me, access!, (await itemRows(tx, e.id, s)).filter((x) => ren.includes(x.area)).map((x) => ({ ...x, s })));
          for (let i = 0; i < Math.min(old.length, next.length); i++) {
            if (old[i] !== next[i] && !next.includes(old[i]) && !old.includes(next[i])) {
              const r = await tx`update assess.items x set area = ${next[i]} from assess.sections sec
                                 where sec.id = x.section_id and x.assessment_id = ${e.id} and sec.key = ${s} and x.area = ${old[i]} returning x.id`;
              if (r.length) subj.push(s);
            }
          }
          const used = await tx`select x.area, count(*)::int as n from assess.items x join assess.sections sec on sec.id = x.section_id
                                where x.assessment_id = ${e.id} and sec.key = ${s} and x.area <> '' and not (x.area = any(${next})) group by x.area order by x.area`;
          if (used.length) fail(`${SUBJ_KO[s]} 영역 ${josa(used.map((u) => `'${u.area}'(문항 ${u.n}개)`).join(", "), "을")} 쓰는 문항이 있어 목록에서 뺄 수 없습니다. 그 문항의 영역을 먼저 바꿔 주세요.`, 400, "area_in_use");
          (config.areas as Record<string, string[]>)[s] = next;
        }
        await tx`update assess.assessments set config = ${tx.json(config as never)} where id = ${e.id}`;
      }
      await setLog(tx, e.id, `exam.${f}`, now, want, me.email);
      const ver = await bumpExam(tx, e.id, me.email, subj);
      return await out({ value: want, ver, ...(filled ? { filled } : {}), ...(turn.length ? { regraded: turn.length } : {}) });
    },
  }),

  defineAction({
    // 문항 칸 하나: body id · item_id · field(no·area·max) · value · from. 돌려줌: { value, item, ver } · { conflict: true, value, item, ver } ·
    //   문항이 없어짐 { conflict: true, deleted: true, item: null, ver }. 배점을 줄여 넘치는 점수가 생기면 400 over_max(그 칸만, 깎지 않음).
    //   cap 을 보내면(화면): 넘치는 점수 목록 { over: [{ a, who, score }] } 을 돌려주고 쓰지 않는다. 그 목록을 cap 으로 다시 보내면(사람이 확인함) 그 점수를 새 배점으로 맞추고 함께 저장.
    //   그사이 목록이 달라졌으면 쓰지 않고 새 목록을 다시 돌려준다. 고칠 수 없는 점수(다른 과목 · 담당 센터 밖 · 보존용 기록)가 있으면 맞추지 않는다.
    name: "mockItemCell", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const iid = numIn(b.item_id, "문항 번호");
      if (!isItemField(b.field)) fail("문항 칸은 no·area·max 입니다.");
      const f = b.field as "no" | "area" | "max";
      const e = await examOf(tx, ws, b.id, true);
      const [row] = await tx`select sec.key from assess.items x join assess.sections sec on sec.id = x.section_id where x.id = ${iid} and x.assessment_id = ${e.id}`;
      if (!row) return { ok: true, conflict: true, deleted: true, item: null, ver: e.ver };
      const s = row.key as Subj;
      const rows = await itemRows(tx, e.id, s), it = rows.find((x) => x.id === iid)!;
      const want = itemWant(f, b.value, s, areasOf(e, s), it);
      if (sameVal(f, want, it[f])) return { ok: true, value: it[f], item: itemOut(it) };
      if (!sameVal(f, fromOf(f, b.from), it[f])) return { ok: true, conflict: true, value: it[f], item: itemOut(it), ver: e.ver };
      if (f === "area") await guardItems(tx, ws, e.id, me, access!, [{ ...it, s }]);
      if (f === "no") noTwice(rows, rows.map((x) => (x.id === iid ? { no: want as string } : x)), s);
      if (f === "max" && Array.isArray(b.cap)) {
        const max = want as number, over = await overCells(tx, e.id, it, max);
        if (over.length) {
          const sig = (l: { a?: unknown; score?: unknown }[]) => l.map((c) => `${c?.a}:${c?.score}`).sort().join();
          if (sig(b.cap) !== sig(over)) return { ok: true, need_ack: true, over: over.map(({ a, who, score }) => ({ a, who, score })), value: it.max, item: itemOut(it), ver: e.ver };
          const own = await mockOwn(tx, ws, e.id, me, access!);
          if (own && !ownArea(own, s, it.area)) notMine(own, `${it.no}번(${it.area || "영역 없음"}) 점수는`);
          if (over.some((c) => !inCenters(access!, c.center_id))) fail("담당 센터가 아닌 학생의 점수가 있어 맞추지 않았습니다. 관리자에게 요청하세요.", 403, "forbidden");
          if (over.some((c) => c.keep) && ROLE_RANK[access!.role] < ROLE_RANK.admin) fail("보존용 기록(다른 센터의 과거 응시자)의 점수가 있어 맞추지 않았습니다. 관리 권한이 있는 분에게 요청하세요.", 403, "forbidden");
          await capCells(tx, e.id, it, over, max, me.email);
        }
      } else if (f === "max") await overMax(tx, it, s, want as number);
      const next = await putItem(tx, e.id, it, s, f, want, me.email);
      return { ok: true, value: want, item: itemOut(next), ver: await bumpExam(tx, e.id, me.email, [s]) };
    },
  }),

  defineAction({
    // 문항 줄 더하기(한 줄 · + 10문항 · 표 밖으로 넘친 붙여넣기 줄): body id · subject(math·sci) · items[{ no, area?, max? }] · after_id(바로 위 문항 번호, 0 = 맨 위, 빼면 맨 끝) ·
    //   client_key(화면이 정한 글자, 다시 보내도 한 번만). 위 문항이 그사이 지워졌으면 맨 끝에 넣고 moved = true. 돌려줌: { items(새 문항), order(그 과목 문항 번호 순서), moved, ver }.
    name: "mockItemAdd", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me }) => {
      const s = subjIn(b.subject);
      const raw = (Array.isArray(b.items) ? b.items : []) as Record<string, unknown>[];
      if (!raw.length) fail("더할 문항이 없습니다.");
      if (raw.length > MAX_ITEMS) fail(`${SUBJ_KO[s]} 문항은 ${MAX_ITEMS}개까지입니다.`, 400, "too_many");
      const aid = numOpt(b.after_id, "위 문항 번호", 0);
      const ck = str(b.client_key, 40);
      const e = await examOf(tx, ws, b.id, true);
      const secId = await sectionId(tx, e.id, s);
      const rows = await itemRows(tx, e.id, s), ids = rows.map((x) => x.id);
      if (ck) {
        const had = await tx`select item_id::int as id from assess.attempt_log where assessment_id = ${e.id} and field = 'item_add' and email = ${me.email}
                             and after ->> 'k' = ${ck} and at > now() - interval '1 day'`;
        const got = rows.filter((x) => had.some((h) => h.id === x.id));
        // 앞서 더한 문항이 그사이 모두 지워졌으면 '이미 있음'으로 끝내지 않고 새로 더한다(#168 확인 검수 N4 와 같은 흠)
        if (got.length) return { ok: true, exists: true, items: got.map(itemOut), order: ids, moved: false, ver: e.ver };
      }
      const areas = areasOf(e, s);
      areaListed(raw, areas, s);
      const list = raw.map((x) => {
        const no = itemNoIn(x?.no, s);
        return { no, area: itemAreaIn(x?.area, areas, s, no), max: itemMaxIn(x?.max ?? 0, s, no) };
      });
      if (rows.length + list.length > MAX_ITEMS) fail(`${SUBJ_KO[s]} 문항은 ${MAX_ITEMS}개까지입니다(지금 ${rows.length}개).`, 400, "too_many");
      const { at, moved } = addAt(ids, aid);
      noTwice(rows, [...rows.slice(0, at), ...list, ...rows.slice(at)], s);
      const made: { id: number; no: string; area: string; max: number }[] = [];
      for (const x of list) {
        const [r] = await tx`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${e.id}, ${secId}, ${x.no}, ${x.area}, ${x.max}, 0) returning id::int as id`;
        made.push({ id: r.id as number, ...x });
      }
      const order = [...ids.slice(0, at), ...made.map((x) => x.id), ...ids.slice(at)];
      await writeSort(tx, "items", order);
      const prevNo = at > 0 ? rows[at - 1].no : "";
      for (const [i, x] of made.entries()) {
        await setLog(tx, e.id, "item_add", null, { s, no: x.no, area: x.area, max: x.max, after_no: i ? made[i - 1].no : prevNo, ...(ck ? { k: ck } : {}) }, me.email, { item_id: x.id });
      }
      return { ok: true, items: made, order, moved, ver: await bumpExam(tx, e.id, me.email, [s]) };
    },
  }),

  defineAction({
    // 문항 줄 삭제: body id · item_id · confirm · scores?. 점수가 있는 문항은 confirm: true 가 아니면 409 has_scores(지워질 점수 수를 글에 — 화면이 확인 창으로 묻고 다시 보냄).
    //   scores = 확인 창이 말한 점수 수(보낸 때만 견줌). 묻는 사이 다른 분이 점수를 더 넣었으면 지우지 않고 409 has_scores 로 다시 묻게 한다.
    //   과목 선생님은 점수가 있는 남의 과목 문항을 삭제하지 못한다(403 not_mine — 묻기 전에).
    //   지우기 전에 바뀐 내역에 번호·영역·배점·자리와 지워지는 점수(응시 줄 번호·점수)를 남긴다. 이미 없으면 그대로 성공. 돌려줌: { order, deleted_scores, ver }.
    name: "mockItemDelete", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const iid = numIn(b.item_id, "문항 번호");
      const e = await examOf(tx, ws, b.id, true);
      const [row] = await tx`select sec.key from assess.items x join assess.sections sec on sec.id = x.section_id where x.id = ${iid} and x.assessment_id = ${e.id}`;
      if (!row) return { ok: true, order: null, deleted_scores: 0, ver: e.ver };
      const s = row.key as Subj;
      const rows = await itemRows(tx, e.id, s), i = rows.findIndex((x) => x.id === iid), it = rows[i];
      await guardItems(tx, ws, e.id, me, access!, [{ ...it, s }]);
      const sc = await tx`select attempt_id::int as a, score::float as v from assess.item_scores where item_id = ${iid} and score is not null order by attempt_id`;
      const told = b.scores == null ? null : numIn(b.scores, "점수 수", 0);
      if (sc.length && (b.confirm !== true || (told != null && sc.length > told))) {
        fail(`${SUBJ_KO[s]} ${it.no}번 문항에 이미 넣은 점수가 ${sc.length}개 있습니다. 삭제하면 이 점수도 함께 삭제됩니다(바뀐 내역에 남습니다).`, 409, "has_scores");
      }
      // logs = 이 문항의 기록 번호(지우면 기록의 문항 번호가 비므로 따로 적어 둠) — [점수 되돌리기]가 이 문항을 고른 시점의 점수로 되살리는 데 쓴다
      const logs = (await tx`select id::int as id from assess.attempt_log where assessment_id = ${e.id} and item_id = ${iid} order by id`).map((l) => l.id as number);
      await setLog(tx, e.id, "item_delete", { s, no: it.no, area: it.area, max: it.max, after_no: i > 0 ? rows[i - 1].no : "", scores: sc.map((r) => ({ a: r.a, v: r.v })), logs }, null, me.email, { item_id: iid });
      await tx`delete from assess.items where id = ${iid}`;
      const order = rows.filter((x) => x.id !== iid).map((x) => x.id);
      await writeSort(tx, "items", order);
      return { ok: true, order, deleted_scores: sc.length, ver: await bumpExam(tx, e.id, me.email, [s]) };
    },
  }),

  defineAction({
    // 문항 줄 옮기기(↑·↓): body id · item_id · dir(up·down) · over(화면에서 바로 위·아래에 보이던 문항 번호, 필수). 이미 옮겨진 상태면 그대로 성공.
    //   그사이 순서가 바뀌었으면 409 order_changed. 점수는 문항 번호에 붙어 있어 같이 옮겨진다. 돌려줌: { order, ver }.
    name: "mockItemMove", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me }) => {
      const iid = numIn(b.item_id, "문항 번호"), over = numIn(b.over, "옆 문항 번호");
      if (b.dir !== "up" && b.dir !== "down") fail("옮길 쪽은 up 또는 down 입니다.");
      const e = await examOf(tx, ws, b.id, true);
      const [row] = await tx`select sec.key from assess.items x join assess.sections sec on sec.id = x.section_id where x.id = ${iid} and x.assessment_id = ${e.id}`;
      if (!row) fail("그사이 문항이 삭제됐습니다. 다시 불러온 뒤 해 주세요.", 409, "order_changed");
      const s = row.key as Subj;
      const rows = await itemRows(tx, e.id, s), ids = rows.map((x) => x.id);
      const next = moveOrder(ids, iid, over, b.dir === "up");
      if (next === "done") return { ok: true, order: ids, ver: e.ver };
      await writeSort(tx, "items", next);
      const noOf = (list: number[]) => { const k = list.indexOf(iid); return k > 0 ? rows.find((x) => x.id === list[k - 1])!.no : ""; };
      const it = rows.find((x) => x.id === iid)!;
      await setLog(tx, e.id, "item_move", { s, no: it.no, after_no: noOf(ids) }, { s, no: it.no, after_no: noOf(next) }, me.email, { item_id: iid });
      return { ok: true, order: next, ver: await bumpExam(tx, e.id, me.email, [s]) };
    },
  }),
];
