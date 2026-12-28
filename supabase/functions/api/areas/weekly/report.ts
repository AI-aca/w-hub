// 커트라인·1지망·학생 리포트·모의고사 성적표·엑셀 백업 (성적·주말반 권한). 계산 규칙은 lib/weekly_admit.ts, lib/weekly_report.ts(참고사이트와 같음, 문서 50).
// 커트라인 = 학기 × 모의 회차 × 그룹, 1·2지망 = 수강 등록 줄, 리포트 총평 = 학기 × 학생 × 차수(고친 문안만 저장).
import type { Tx } from "../../lib/db.ts";
import { sameNames, tagged } from "../../lib/same_name.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf } from "../../lib/scope.ts";
import { fail, numIn, numMsg, numOpt, numVal, str, uuidIn } from "../../lib/util.ts";
import { type Adm, GROUPS, isSchool, recommend, SCHOOL_NAMES, SCHOOLS, schoolOf } from "../../lib/weekly_admit.ts";
import { latestWin, termPeriods } from "../../lib/report_periods.ts";
import { novData } from "../class/report_more.ts";
import { actionPlan, chartNote, f1, fuSummary, hwLetter, mockTable, oneOf, pctOf, strengths, summaryText, sumPct } from "../../lib/weekly_report.ts";
import { mean, pointsOf, testWord } from "../../lib/weekly_eval.ts";
import { round1 } from "../../lib/round1.ts";
import { skipNotes } from "../../lib/class_mock.ts";
import { cutOf, evalData, examWorld, termPre } from "./dashboard.ts";
import { followsOf } from "./focus.ts";
import { EV } from "../../lib/class_words.ts";
import { logChanges, mustOwn, same, teacherScope } from "../../lib/class_change.ts";


const hopeIn = (v: unknown, what: string): string => {
  const s = str(v, 40);
  if (s && !isSchool(s)) fail(`${what}: 목록에 있는 학교를 고르세요.`);
  return s;
};

/** 그 반 · 과목 담당 선생님 이름(시간표 칸, 처음 맡은 차례) */
async function tchOf(tx: Tx, termId: number, classId: number) {
  const names = await tx`select c.subject_id::int as subject_id, f.name from class.session_cells c join class.sessions s on s.id = c.session_id
                         join org.staff f on f.id = c.staff_id where s.term_id = ${termId} and s.kind = 'class' and c.class_id = ${classId} and c.subject_id is not null
                         group by c.subject_id, f.name order by c.subject_id, min(s.on_date::text || s.start_t)`;
  return (sub: number) => names.filter((x) => x.subject_id === sub).map((x) => x.name as string).join(" · ") || "담당";
}

/** 옛 실전특강 커트라인 표(class.cutlines — 회차 → 옛 4묶음 → 값). cutSave 응답에만 쓴다(셈은 읽지 않음) */
async function oldCut(tx: Tx, termId: number) {
  const cut: Record<number, Record<number, number | null>> = {};
  for (const x of await tx`select round::int as round, grp::int as grp, value::float as value from class.cutlines where term_id = ${termId} order by round, grp`)
    (cut[x.round as number] = cut[x.round as number] ?? {})[x.grp as number] = x.value as number | null;
  return cut;
}

export default [
  /** 리포트(차수 k): 한 반 학생 모두의 리포트 자료. k 없으면 점수가 들어온 가장 최근 기간(latestWin). 모의가 3회 미만이면 차수가 없다. */
  defineAction({
    name: "reportData", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const [term] = await tx`select ends_on::text as ends_on from class.terms where id = ${t.id}`;
      const classId = numMsg(body.class_id, "반을 골라 주세요."); // 반 번호 없이 부르면 DB 오류(500) 대신 쉬운 말(400) — evalClass 와 같음
      const kIn = numOpt(body.k, "차수", 0); // 없거나 0 이면 가장 최근 기간. 참·거짓·배열·글자는 400(차수 없어도 먼저 검사)
      const P = await termPre(tx, t), W = P.world;
      // 리포트 기간(0044): 저장본이 없으면 3회씩(windowsOf · 3k-2~3k — 바꾸기 전과 같은 값), 있으면 그 기간의 회차
      const TP = await termPeriods(tx, t.id, W.rounds, term?.ends_on ?? null), wins = TP.wins;
      const periods = TP.list.map((p) => ({ no: p.no, name: p.name, ids: p.ids, rounds: p.rounds, ver: p.ver }));
      const kwins = wins.filter((w) => w.k >= 1);
      const nov = TP.list.find((p) => p.no === 0);
      if (nov && (body.k === 0 || body.k === "0")) {
        // 11월 진단(기간 0): 학기 평가와 따로 — report_nov.ts
        const tch = await tchOf(tx, t.id, classId);
        const saved0 = new Map((await tx`select student_id, body from class.reports where term_id = ${t.id} and k = 0`).map((x) => [x.student_id as string, x.body as string]));
        const N = await novData(tx, ws, t, classId, nov.ids, tch, saved0);
        return { ok: true, nov: true, wins: kwins, k: 0, win: null, periods, saved: TP.saved, mockCount: W.rounds.length, ...N };
      }
      if (!kwins.length) return { ok: true, wins: [], k: 0, win: null, students: [], reports: [], mockCount: W.rounds.length, periods, saved: TP.saved };
      const w = kwins.find((x) => x.k === kIn) ?? latestWin(kwins, W.rounds);
      const k = w.k, R = TP.roundsOf(k), a = Math.min(...R), b = Math.max(...R);
      const RR = TP.saved ? R : undefined, pname = TP.saved ? TP.list.find((p) => p.no === k)?.name : undefined;
      const d = await evalData(tx, t.id, t.course_id, classId, { upto: w.upto, pre: P });
      const follows = await followsOf(tx, t.id) as unknown as { student_id: string; on_date: string; kind: string }[];
      const saved = new Map((await tx`select student_id, body from class.reports where term_id = ${t.id} and k = ${k}`).map((x) => [x.student_id as string, x.body as string]));
      const tch = await tchOf(tx, t.id, classId);
      const dateOf = (m: number) => W.rounds.find((y) => y.round === m)?.label ?? "";
      const anyWeek = d.rows.some((r) => !d.noWeek.has(r.student_id)); // 반에 주간 기록이 하나라도 있음(없으면 반 평균도 적지 않음)
      const st = d.st, tw = testWord(d.rules), byCount = d.rules.act_mode === "count", per = pointsOf(d.rules.points).act;
      // 빈 회(그래프 · 성적표 · 설명 글): 반이 본 회인데 이 학생 점수가 셈에 없는 회 = 결시, 그 회를 학생 상세에서 뺐으면 '뺌', 시험 날 휴회 중이었으면 '휴회'(평가 화면 학생 상세 회차 표와 같은 뜻)
      const roundOfMock = new Map(W.rounds.map((x) => [x.id, x.round]));
      const skipped = new Set((await skipNotes(tx, ws, t.id, d.rows.map((r) => r.student_id))).map((x) => `${x.student_id}|${roundOfMock.get(x.mock_id)}`));
      const reports: Record<string, unknown>[] = [];
      for (const r of d.rows) {
        const rs = r.trend.filter((x) => R.includes(x.round));
        // 기간 안에 본 회가 하나라도 있으면 리포트를 낸다(끝 회 결시도 — 총괄 결정 12-23 1). 숫자는 본 회만으로(평가 화면과 같은 셈)
        if (!rs.length) continue;
        const part = rs.filter((x) => x.part).map((x) => x.round), one = oneOf(rs); // 이 기간의 '일부 과목' 회차(검수 M-2)
        const pm = (f: "comp" | "math" | "sci") => mean(rs.map((x) => x[f]).filter((v): v is number => v != null));
        const pc = (f: "comp" | "math" | "sci") => mean(rs.map((x) => st.round[x.round] && st.round[x.round][f]).filter((v): v is number => v != null));
        const g1 = schoolOf(r.hope1), h1: Adm | null = g1 != null ? r.adm[g1] : null, rec = recommend(r.adm);
        const sw = strengths(r, st, d.subjects, undefined, tw, byCount, per);
        const auto = summaryText(r, st, r.adm, k, d.subjects, r.hope1, RR, pname, tw, byCount);
        const rounds: number[] = [];
        for (let m = 1; m <= b; m++) if (st.round[m] || r.trend.some((x) => x.round === m)) rounds.push(m);
        const gap = rounds.filter((m) => st.round[m] && !r.trend.some((x) => x.round === m))
          .map((m) => ({ round: m, date: dateOf(m), t: skipped.has(`${r.student_id}|${m}`) ? "뺌" : r.pause?.includes(m) ? "휴회" : "미응시" }));
        const gapR = gap.filter((g) => R.includes(g.round));
        const gapNote = gapR.length ? ` ${gapR.map((g) => `${g.round}회는 ${g.t}`).join(", ")}(점수 없음)이라 기간 평균은 본 회차만으로 냈습니다.` : "";
        reports.push({
          student_id: r.student_id, name: r.name, rank: r.rank, n: d.list.length, hope1: r.hope1, hope2: r.hope2,
          summary: { text: saved.get(r.student_id) ?? auto, auto, saved: saved.has(r.student_id) },
          kpi: [
            { l: `${EV} 환산 총점 (200)`, v: pm("comp"), c: pc("comp"), part, ...one }, { l: `${EV} 수학 (100)`, v: pm("math"), c: pc("math"), part, ...one },
            { l: `${EV} 과학 (100 환산)`, v: pm("sci"), c: pc("sci"), part, ...one }, { l: "최종 종합점수", v: r.nrec ? r.final : null, c: st.final }, // 기록 없음(nrec 0) = 빈 값(평가 화면 '기록 없음'과 같게)
          ],
          chart: {
            rounds, from: a, to: b, me: r.trend.filter((x) => rounds.includes(x.round)).map((x) => ({ round: x.round, comp: x.comp })),
            avg: rounds.filter((m) => st.round[m]).map((m) => ({ round: m, comp: st.round[m].comp })),
            cut: g1 != null ? rounds.filter((m) => d.cut[m] && d.cut[m][g1] != null).map((m) => ({ round: m, value: d.cut[m][g1] as number })) : [],
            // 빈 회가 있을 때만 싣는다(없는 학생의 응답은 고치기 전과 글자까지 같게 — class_golden)
            ...(gap.length ? { gap: gap.map((g) => ({ round: g.round, t: g.t })) } : {}),
          },
          chartNote: chartNote(r, st, k, h1, r.hope1, RR) + gapNote,
          good: sw.good.map((x) => x.t), bad: sw.bad.map((x) => x.t),
          mock: mockTable(r, a, b, W.partSubjects, W.statsOf, dateOf, RR), ...(gapR.length ? { mockGap: gapR } : {}),
          adm: r.adm, rec: rec ? { gname: rec.gname, pv: rec.pv } : null, hopeG: [schoolOf(r.hope1), schoolOf(r.hope2)],
          bars: d.subjects.filter((s) => r.sub[s.id] != null).map((s) => ({ name: s.name, v: r.sub[s.id], avg: st.sub[s.id] ?? null })),
          habit: ((no, avg) => ({ // 주간 기록이 하나도 없는 학생은 모든 칸이 빈 값('기록 없음') — 0.0 · 0회로 적지 않는다
            att: no ? null : r.agg.att, attAvg: avg(st.att), hw: no ? null : r.agg.hw, hwAvg: avg(st.hw), hwL: hwLetter(r.agg.hw), act: no ? null : r.agg.act, actAvg: avg(st.act),
            test: no ? null : r.agg.test, testAvg: avg(st.test), ntM: no ? null : r.ntM, ntMAvg: avg(st.ntM), ntS: no ? null : r.ntS, ntSAvg: avg(st.ntS),
          }))(d.noWeek.has(r.student_id), (v: number | null) => anyWeek ? v : null),
          // 옮겨 온 횟수가 있는 과목만(출결 · 교재 · 태도 점수에 이미 더해져 있음 — 따로 밝힌다)
          ...((xs) => (xs.length ? { carried: xs } : {}))(d.subjects.flatMap((s) => { const c = r.comp[s.id]?.car; return c ? [{ name: s.name, ...c }] : []; })),
          care: fuSummary(r.student_id, k, wins, follows),
          // 주간 기록이 없어 최종 종합이 비면 '최종 종합 - 이상 유지'가 되므로 이 기간 모의고사 평균으로(11월 진단과 같은 꼴)
          plan: actionPlan(r, st, r.adm, d.subjects, r.hope1, tch, { tw, byCount, per, keep: r.final == null ? `${EV} 종합 ${f1(pm("comp"))}점 이상 유지` : undefined }),
        });
      }
      return {
        ok: true, wins: kwins, k, win: w, students: d.rows.map((r) => ({ student_id: r.student_id, name: r.name, has: reports.some((x) => x.student_id === r.student_id) })),
        reports, cut: d.cut, groups: SCHOOL_NAMES, schools: SCHOOLS, mockCount: W.rounds.length, periods, saved: TP.saved, act_mode: d.rules.act_mode, test_mode: d.rules.test_mode,
      };
    },
  }),

  /** 리포트 총평 저장(고친 문안). 빈 문안이면 저장본을 지워 자동 문안으로 돌아간다. */
  defineAction({
    name: "reportTextSave", who: { area: "scores_weekly", need: "editor" },
    // from(새 화면, 칸 자동 저장 — 없어도 됨): 화면이 보던 저장된 총평(저장본이 없으면 ""). 그사이 바뀌었으면 쓰지 않고 200 { conflict, body, saved }.
    //   담당 강사(편집까지 + 강사 연결)는 맡은 반 학생만 고친다(403 not_mine — from 이 있든 없든, 총괄 결정 12-28).
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const sid = uuidIn(body.student_id, "학생"), k = numIn(body.k, "차수", 0);
      if (!Number.isInteger(k) || k < 0 || k > 9) fail("차수가 올바르지 않습니다."); // 0 = 11월 진단(0044)
      const [en] = await tx`select class_id::int as class_id from class.enrollments where course_id = ${t.course_id} and student_id = ${sid}`;
      if (!en) fail("이 과정의 학생이 아닙니다.");
      const cell = "from" in body;
      const sc = await teacherScope(tx, ws, me, access, { term_id: t.id });
      if (sc) mustOwn(en.class_id != null && sc.classes.has(en.class_id));
      await tx`select pg_advisory_xact_lock(hashtext(${`weekly-report|${t.id}|${sid}|${k}`}))`;
      const [had] = await tx`select body from class.reports where term_id = ${t.id} and student_id = ${sid} and k = ${k}`;
      const cur = had ? String(had.body) : "";
      // 3000자(DB 칸 한도)를 넘으면 몰래 자르지 않고 거절(검수 L-2, 원본은 제한 없음 — 문서 50 일부러 다름)
      const text = str(body.body, 100000);
      if (text.length > 3000) fail(`총평은 3000자까지 쓸 수 있습니다. 지금 ${text.length}자입니다.`);
      if (cell) {
        if (cur === text) return { ok: true, saved: !!text, body: cur };
        if (cur !== str(body.from, 100000)) return { ok: true, conflict: true, body: cur, saved: !!had };
      }
      if (!text) await tx`delete from class.reports where term_id = ${t.id} and student_id = ${sid} and k = ${k}`;
      else await tx`insert into class.reports (term_id, student_id, k, body, updated_by) values (${t.id}, ${sid}, ${k}, ${text}, ${me.email})
                    on conflict (term_id, student_id, k) do update set body = excluded.body, updated_by = excluded.updated_by, updated_at = now()`;
      await log(tx, me.email, "리포트 총평 저장", { term: t.id, k, reset: !text }, ws, "scores_weekly");
      if (cur !== text) await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "report", kind: "edit", field: "body", student_id: sid, ref_id: k, before: cur, after: text, label: `리포트 ${k}차` }]);
      return { ok: true, saved: !!text, ...(cell ? { body: text } : {}) };
    },
  }),

  /** (옛 입력 — 셈은 이 표를 읽지 않는다: 커트라인 = 모의고사 쪽 assess.cutoffs, 총괄 결정 12-19. 지우지 않고 두며 응답 cut 도 옛 표 그대로)
   *  커트라인 한 칸 저장(관리 권한). 빈 값이면 비운다(그 회차 줄은 남음 — 원본과 같음). 0~200 밖은 거절. 회차 = 이 학기 시험 회차 번호(학기에 이은 모의고사 class.term_mocks.no). */
  defineAction({
    name: "cutSave", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const round = numIn(body.round, "회차"), grp = numIn(body.grp, "커트라인 그룹", 0);
      // 회차 = 이 학기 시험 회차 번호. 시험 표에 번호가 고정이라(시간표를 바꿔도 밀리지 않음) 예전의 week_from 확인은 필요 없다(보내도 무시).
      //   회차 줄을 함께 잠가(for share) 저장 도중 회차가 지워지지 않게 한다
      if (!Number.isInteger(round) || !(await tx`select 1 from class.term_mocks where term_id = ${t.id} and no = ${round} for share`).length) fail(`이 학기의 ${EV} 회차가 아닙니다.`);
      if (!Number.isInteger(grp) || grp < 0 || grp >= GROUPS.length) fail("커트라인 그룹이 올바르지 않습니다.");
      const v = body.value == null || body.value === "" ? null : numVal(body.value, "커트라인은 0~200점 사이로 입력하세요.");
      if (v != null && (!Number.isFinite(v) || v < 0 || v > 200)) fail("커트라인은 0~200점 사이로 입력하세요.");
      const val = v == null ? null : Math.round(v * 10) / 10;
      // 같은 칸 저장은 차례로. from(새 화면 — 없어도 됨): 그사이 바뀌었으면 200 { conflict, value(지금 값), cut }. 커트라인 회차 번호 = 시험 회차 번호(고정)
      await tx`select pg_advisory_xact_lock(hashtext(${`weekly-cut|${t.id}|${round}|${grp}`}))`;
      const [had] = await tx`select value::float as v from class.cutlines where term_id = ${t.id} and round = ${round} and grp = ${grp}`;
      const cur = (had?.v as number | undefined) ?? null;
      if ("from" in body) {
        if (had && same(cur, val)) return { ok: true, cut: await oldCut(tx, t.id), value: cur };
        if (!same(cur, body.from)) return { ok: true, conflict: true, value: cur, cut: await oldCut(tx, t.id) };
      }
      await tx`insert into class.cutlines (term_id, round, grp, value, updated_by) values (${t.id}, ${round}, ${grp}, ${val}, ${me.email})
               on conflict (term_id, round, grp) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
      await log(tx, me.email, "커트라인 저장", { term: t.id, round, grp, value: val }, ws, "scores_weekly");
      if (!had || !same(cur, val)) await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "cut", kind: "edit", field: `g${grp}`, ref_id: round, before: cur, after: val, label: `${round}회` }]);
      return { ok: true, cut: await oldCut(tx, t.id), ...("from" in body ? { value: val } : {}) };
    },
  }),

  /** 1·2지망 저장(입력 권한). 목록에 있는 학교이거나 빈 값. */
  defineAction({
    name: "hopeSave", who: { area: "scores_weekly", need: "editor" },
    // from(새 화면 — 없어도 됨): 보던 값과 지금 값이 다르면 쓰지 않고 200 { conflict, value(지금 값) }. 담당 강사는 맡은 반 학생만(403 not_mine — from 이 있든 없든)
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const sid = uuidIn(body.student_id, "학생"), f = str(body.field, 6);
      if (f !== "hope1" && f !== "hope2") fail("1지망·2지망만 고칠 수 있습니다.");
      const v = hopeIn(body.value, f === "hope1" ? "1지망" : "2지망");
      // 줄을 잠그고 지금 값을 읽는다(동시 저장은 차례로 · 바뀐 내역의 이전 값)
      const [en] = await tx`select hope1, hope2, class_id::int as class_id from class.enrollments where course_id = ${t.course_id} and student_id = ${sid} for update`;
      if (!en) fail("이 과정의 학생이 아닙니다.");
      const cur = String(en[f] ?? "");
      const sc = await teacherScope(tx, ws, me, access, { term_id: t.id });
      if (sc) mustOwn(en.class_id != null && sc.classes.has(en.class_id));
      if ("from" in body) {
        if (cur === v) return { ok: true, value: cur };
        if (cur !== str(body.from, 40)) return { ok: true, conflict: true, value: cur };
      }
      const [e] = f === "hope1"
        ? await tx`update class.enrollments set hope1 = ${v}, updated_by = ${me.email}, updated_at = now() where course_id = ${t.course_id} and student_id = ${sid} returning student_id`
        : await tx`update class.enrollments set hope2 = ${v}, updated_by = ${me.email}, updated_at = now() where course_id = ${t.course_id} and student_id = ${sid} returning student_id`;
      if (!e) fail("이 과정의 학생이 아닙니다.");
      await log(tx, me.email, "지망 학교 저장", { term: t.id, field: f, value: v }, ws, "scores_weekly");
      if (cur !== v) await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "hope", kind: "edit", field: f, student_id: sid, before: cur, after: v }]);
      return { ok: true, value: v };
    },
  }),

  /** 실전특강 평가 성적표(원점수·평균·백분위·환산·석차): 시험 회차 × (반 거르기). 평균·백분위·석차는 그 회차 기준 인원 모두(rank_basis) — 반을 골라도 같음.
   *  열 = 그 회 시험 칸(수학·물리·화학 …). 반 = 시험 날의 반(점수 칸의 반). '입력 전' = 그 날 그 반 수강생(휴회 아님) 중 점수 줄이 없는 학생. */
  defineAction({
    name: "mockSheet", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const rIn = numOpt(body.round, "회차", 0), cls = numOpt(body.class_id, "반");
      const W = await examWorld(tx, t);
      const have = W.rounds.filter((x) => x.has);
      const R = W.rounds.find((x) => x.round === rIn) ?? have.at(-1) ?? W.rounds[0];
      if (!R) return { ok: true, rounds: [], round: 0, subjects: [], rows: [] };
      const round = R.round, S = W.statsOf(round);
      const P = W.partsOf(R.id), cols = P.map((p) => ({ id: p.key, name: p.label, category: p.category, sort: p.sort }));
      const cname = new Map(W.classes.map((k) => [k.id as number, k.name as string]));
      const clsOf = (sid: string) => S.cls[sid] ?? W.track.classOn(sid, R.date);
      const waiting = W.enr.filter((e) => !S.by[e.student_id as string] && !W.track.pausedOn(e.student_id as string, R.date))
        .map((e) => ({ e, c: W.track.classOn(e.student_id as string, R.date) })).filter(({ c }) => c != null && (cls == null || c === cls))
        .map(({ e, c }) => ({ student_id: e.student_id, name: e.name, class_name: cname.get(c!) ?? "", subjects: cols.map((x) => x.name), row: false }));
      const rows = Object.keys(S.by).filter((sid) => cls == null || clsOf(sid) === cls).map((sid) => {
        const o = S.by[sid], c = clsOf(sid), nm = W.names.get(sid);
        return {
          student_id: sid, name: nm?.name ?? "", class_id: c, class_name: c != null ? cname.get(c) ?? "" : "", out: !W.course.has(sid), skip: S.skip.has(sid),
          v: Object.fromEntries(cols.map((s) => [s.id, o[s.id] ?? null])),
          ms: o.ms ?? null, ss: o.ss ?? null, tot: o.tot ?? null, cm: o.cm ?? null, cs: o.cs ?? null, conv: o.conv ?? null,
          mx: o.mx ?? null, sx: o.sx ?? null, tx: o.tx ?? null, part: o.part ?? null, miss: o.miss ? o.miss.map(W.keyName) : null, miss_ids: o.miss ?? null,
          wait: o.wait ? o.wait.map(W.keyName) : null, wait_ids: o.wait ?? null,
          pms: sumPct(S, o, "ms"), pss: sumPct(S, o, "ss"), pconv: o.conv != null && S.ranked.has(sid) ? pctOf(S.conv.vals, o.conv) : null,
          rank: o.conv != null && S.ranked.has(sid) ? S.rank(o.conv) : null,
        };
      }).sort((a, b) => (b.conv ?? -1) - (a.conv ?? -1));
      return {
        ok: true, convMax: W.convMax(R.round), rounds: W.rounds, round, rank_basis: R.rank_basis,
        subjects: cols, max: S.max, mx: S.mx, sx: S.sx, cnt: S.cnt, rows, mixed: S.mixed, groups: [], waiting,
        avg: { sub: Object.fromEntries(cols.map((s) => [s.id, S.sub[s.id].avg])), ms: S.ms.avg, ss: S.ss.avg, tot: S.tot.avg, cm: S.cm.avg, cs: S.cs.avg, conv: S.conv.avg },
      };
    },
  }),

  /** 엑셀 백업 자료(관리 권한만 — 결정 4, 2026-11-29): 학생·주간 기록·복습 테스트·시험·사후관리·커트라인·시험 칸 만점. 파일 만들기는 화면에서. 연락처는 뺐다. */
  defineAction({
    name: "weeklyBackup", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const [term] = await tx`select name from class.terms where id = ${t.id}`;
      const W = await examWorld(tx, t);
      const cut = await cutOf(tx, t.id);
      const follows = await followsOf(tx, t.id);
      const subj = new Map(W.subjects.map((s) => [s.id, s.name]));
      const who = new Map(W.enr.map((e) => [e.student_id as string, e]));
      const cname = new Map(W.classes.map((k) => [k.id as number, k.name as string]));
      const stu = await tx`select e.student_id, s.name, s.name_no, k.name as class_name, c.name as center, s.school_name, s.entry_year, e.hope1, e.hope2, e.note, e.status
                           from class.enrollments e join people.students s on s.id = e.student_id left join class.classes k on k.id = e.class_id
                           left join org.centers c on c.id = s.center_id where e.course_id = ${t.course_id} and e.status in ('active', 'paused') order by s.name, s.name_no`;
      const records = await tx`select s.on_date::text as on_date, s.week_label, k.name as class_name, r.student_id::text as student_id, st.name as student, c.subject_id::int as subject_id,
                                      r.att, r.book, r.beh, r.nt, r.hw, r.act_g, r.act, r.test
                               from class.records r join class.sessions s on s.id = r.session_id
                               join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id
                               join class.classes k on k.id = r.class_id join people.students st on st.id = r.student_id
                               where s.term_id = ${t.id} order by s.on_date, s.start_t, k.sort, st.name, st.name_no, c.subject_id`;
      const reviews = await tx`select v.no::int as no, v.subject_id::int as subject_id, v.student_id::text as student_id, st.name as student, v.score::float as score, v.state, v.class_id::int as class_id
                               from class.review_scores v join people.students st on st.id = v.student_id
                               where v.term_id = ${t.id} order by v.subject_id, st.name, st.name_no, v.no`;
      const num = (v: unknown) => v == null ? "" : Number(v);
      const tags = await sameNames(tx, t.course_id); // 같은 이름의 구별 글은 화면 표와 같게
      const nameOf = (sid: string) => { const n = W.names.get(sid); return n ? tagged(tags, sid, n.name) : sid; };
      const mockRows: (string | number)[][] = [];
      for (const x of W.rounds.filter((y) => y.has)) {
        const S = W.statsOf(x.round);
        for (const [sid, o] of Object.entries(S.by)) {
          const c = S.cls[sid];
          mockRows.push([`${x.round}회`, x.date, c != null ? cname.get(c) ?? "" : "", nameOf(sid), ...W.partSubjects.map((s) => o[s.id] ?? ""), o.ms ?? "", o.ss ?? "", o.tot ?? "",
            o.cm != null ? round1(o.cm) : "", o.cs != null ? round1(o.cs) : "", o.conv != null ? round1(o.conv) : "", S.skip.has(sid) ? "빼기" : ""]);
        }
      }
      const sheets = [
        { name: "학생", rows: [["이름", "반", "센터", "학교", "입학 연도", "1지망", "2지망", "비고", "상태"],
          ...stu.map((s) => [tagged(tags, s.student_id, s.name), s.class_name ?? "", s.center ?? "", s.school_name, num(s.entry_year), s.hope1, s.hope2, s.note, s.status === "paused" ? "휴회" : "수강"])] },
        { name: "성적기록", rows: [["주차", "날짜", "반", "학생", "과목", "출결", "교재 미지참", "태도 지적", "노트 미흡", "과제", "수업 참여", "발표 횟수", "위클리테스트"],
          ...records.filter((r) => r.att != null || r.book === true || r.beh != null || r.nt != null || r.hw != null || r.act_g != null || r.act != null || r.test != null).map((r) => [r.week_label, r.on_date, r.class_name, tagged(tags, r.student_id, r.student), subj.get(r.subject_id as number) ?? "",
            r.att ?? "출석", r.book ? 1 : "", num(r.beh) || "", num(r.nt) || "", r.hw ?? "", r.act_g ?? "", num(r.act) || "", num(r.test)])] }, // 횟수 0 은 빈칸(다른 횟수 칸과 같음), 테스트 0점은 0 — 빈칸은 안 본 것
        { name: "복습 테스트", rows: [["과목", "회", "반", "학생", "점수", "응시"],
          ...reviews.map((v) => [subj.get(v.subject_id as number) ?? "", v.no, v.class_id != null ? cname.get(v.class_id as number) ?? "" : "", tagged(tags, v.student_id, v.student), num(v.score), v.state])] },
        { name: EV, rows: [["회차", "날짜", "반", "학생", ...W.partSubjects.map((s) => s.name), "수학", "과학", "총점", "환산 수학", "환산 과학", "환산 총점", "빼기"], ...mockRows] },
        { name: "조치 기록", rows: [["날짜", "반", "학생", "과목", "유형", "선생님", "내용"],
          ...follows.map((f) => [f.on_date, who.get(f.student_id as string)?.class_name ?? "", ((n) => (n ? tagged(tags, f.student_id, n) : f.student_id))(who.get(f.student_id as string)?.name), f.subject_id == null ? "담임" : subj.get(f.subject_id as number) ?? "", f.kind, f.staff_name, f.body])] },
        { name: "커트라인", rows: [["회차", ...SCHOOL_NAMES], ...W.rounds.map((x) => [`${x.round}회`, ...SCHOOL_NAMES.map((_, gi) => cut[x.round]?.[gi] ?? "")])] },
        { name: `${EV} 만점`, rows: [["회차", "날짜", ...W.partSubjects.map((s) => s.name)], ...W.rounds.map((x) => [`${x.round}회`, x.date, ...W.partSubjects.map((s) => W.max(x.round)[s.id] ?? "")])] },
      ];
      await log(tx, me.email, "엑셀 백업", { term: t.id, sheets: sheets.map((s) => `${s.name}:${s.rows.length - 1}`) }, ws, "scores_weekly");
      return { ok: true, term: term?.name ?? "", sheets: sheets.map((s) => ({ ...s, head: 1 })) }; // 시트마다 머리 줄 하나(화면 xlsx.ts 가 굵게 · 틀 고정)
    },
  }),
];
