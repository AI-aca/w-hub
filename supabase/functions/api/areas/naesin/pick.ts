// 새 [내신] 메뉴(성적·기출 두 묶음이 조건 줄 한 벌을 같이 씀)용 서버 바탕 3 — 조건 줄 한 번 조회 · 과목 순서 ↑↓.
// naesinPick: 조건 줄에 필요한 목록(naesinBoot 와 같은 것) + 고른 센터·학년도·과목의 '기록 있는 시험'을 성적 기록 기준·문항 기록 기준 따로 한 번에.
//   목록의 센터 범위는 화면이 보낸 영역(area) 하나의 권한으로(naesinBoot 와 같음). 기록 표시는 영역마다 따로 권한·열림·센터 범위를 본다:
//   성적 기록(scores)은 성적내신 열람이 이 센터를 맡고 열려 있을 때만, 문항 기록(papers)은 분석 열람이 그럴 때만 — 아니면 null(= 볼 수 없음, [] = 기록 없음과 다름).
//   그래서 성적 통계의 [이 시험의 문항 리포트 보기]·문항 리포트의 [이 시험의 성적 통계 보기]도 이 하나로 정하고, 한쪽 권한만 가진 분에게 다른 쪽 자료가 새지 않는다.
// naesinSubjectMove: 내신 설정의 과목 순서 ↑·↓(관리). 범위는 과목 저장(naesinSubjectSave)과 같은 계산(lib/naesin_scope.ts naesinAdminScope).
// 이 파일은 areas/naesin/exams.ts 가 같이 내보낸다(handler.ts 를 고치지 않으려고).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { inCenters, requireArea } from "../../lib/perm.ts";
import { areaOpen } from "../../lib/area_open.ts";
import { fail, numIn, numOpt } from "../../lib/util.ts";
import { naesinAdminScope, naesinCenter, naesinCenters, subjectIn, yearIn } from "../../lib/naesin_scope.ts";
import { homepageReady } from "../../lib/homepage_push.ts";
import { naesinReady } from "../../lib/naesin_rows.ts";
import { type NaesinCount, naesinCount } from "../../lib/naesin_blank.ts";
import { paperYears, scoreYears } from "../../lib/naesin_year.ts";
import { naesinYears } from "./exams.ts";

const BOTH = ["scores_naesin", "analysis"];

export default [
  defineAction({
    // body: area('scores_naesin' 기본 | 'analysis') · center_id · school_year · subject(셋 다 있을 때만 기록 표시를 준다).
    //   돌려줌: centers · subjects · schools · years · filled(naesinBoot 와 같은 모양, filled = 처음 여는 해를 고를 때 쓰는 해 — lib/naesin_year.ts) + marks(셋이 없으면 null):
    //     marks.scores = [{ semester, period, school_id, grade_at, rows, scored }] — 내신 시험(센터·학년도·학기·시험·과목)의 삭제 안 된 줄을 학교·학년별로 센 것(scored = 점수가 있고 상태가 정상인 줄, naesin_calc isValid 와 같음).
    //     marks.papers = [{ id, semester, period, school_id, grade, n, has_comment }] — 문항 분석 시험(학교·학년별 하나). n = 문항 수.
    //     어느 쪽이든 그 영역을 볼 수 없으면 null.
    //   blank_year(성적 영역만, 빼도 됨) · blank_center(빼면 볼 수 있는 센터 모두): 점수 빈 줄이 있는 시험 목록 blank(홈 내신 판과 같은 셈 — lib/naesin_blank.ts).
    name: "naesinPick", who: { area: BOTH, need: "viewer" },
    run: async ({ tx, ws, me, body: b }) => {
      const area = b.area == null || b.area === "" ? "scores_naesin" : String(b.area);
      if (!BOTH.includes(area)) fail("영역이 올바르지 않습니다.");
      const acc = await areaOpen(tx, me, ws, area, "viewer");
      if (!acc) {
        await requireArea(tx, me, ws, area, "viewer"); // 권한이 없으면 '권한 없음'(naesinBoot 와 같은 오류)
        fail("아직 열지 않은 영역입니다. 원장님이 영역을 켠 뒤에 쓸 수 있습니다.", 403, "area_closed");
      }
      const ids = await naesinCenters(tx, ws, acc!);
      const centers = await tx`select id::int as id, name, display_name, sort from org.centers where id = any(${ids}) order by sort, name`;
      const subjects = await tx`select id::int as id, center_id::int as center_id, name, layout, sort, active
                                from exam_analysis.subjects where center_id = any(${ids}) order by center_id, sort, name`;
      const schools = await tx`select id::int as id, center_id::int as center_id, name, level, sort, active
                               from org.schools where workspace_id = ${ws} and center_id = any(${ids}) and level in ('중', '고') order by center_id, level, sort, name`;
      const out = { ok: true, centers, subjects, schools, years: await naesinYears(tx, ws, ids), filled: await (area === "analysis" ? paperYears : scoreYears)(tx, ws, ids), push_ready: homepageReady(), marks: null as null | { scores: unknown; papers: unknown }, blank: undefined as NaesinCount | undefined };
      const none = (v: unknown) => v == null || v === "";
      if (!none(b.blank_year) && area === "scores_naesin" && (await naesinReady(tx))) {
        const at = numOpt(b.blank_center, "센터 번호");
        out.blank = await naesinCount(tx, ws, at ? [await naesinCenter(tx, ws, acc!, at)] : ids, yearIn(b.blank_year));
      }
      if (none(b.center_id) || none(b.school_year) || none(b.subject)) return out;
      numIn(b.center_id, "센터 번호"); numIn(b.school_year, "학년도"); // 번호 칸(검수 낮음-3) — 범위 검사는 아래 naesinCenter·yearIn
      const cid = await naesinCenter(tx, ws, acc!, b.center_id), year = yearIn(b.school_year), subj = await subjectIn(tx, cid, b.subject);
      // 다른 영역은 그 영역 화면의 조회와 같은 두 검사(권한 + 열림, lib/area_open.ts) + 센터 범위
      const see = async (a: string) => { const x = a === area ? acc : await areaOpen(tx, me, ws, a, "viewer"); return !!x && inCenters(x, cid); };
      const scores = (await see("scores_naesin")) && (await naesinReady(tx))
        ? await tx`select x.semester, x.period, a.school_id::int as school_id, a.grade_at, count(*)::int as rows,
                          count(a.score) filter (where coalesce(nullif(a.status, ''), '정상') = '정상')::int as scored
                   from assess.assessments x join assess.attempts a on a.assessment_id = x.id and a.kind = 'naesin' and a.deleted_at is null
                   where x.workspace_id = ${ws} and x.kind = 'naesin' and x.status = 'active' and x.center_id = ${cid} and x.school_year = ${year} and x.subject = ${subj.name}
                   group by x.semester, x.period, a.school_id, a.grade_at order by x.semester, (x.period = '기말'), a.school_id, a.grade_at`
        : null;
      const papers = (await see("analysis"))
        ? await tx`select p.id::int as id, p.semester, p.period, p.school_id::int as school_id, p.grade,
                          (select count(*)::int from exam_analysis.paper_questions q where q.paper_id = p.id) as n, length(p.comment) > 0 as has_comment
                   from exam_analysis.papers p join org.schools s on s.id = p.school_id
                   where p.workspace_id = ${ws} and s.center_id = ${cid} and p.school_year = ${year} and p.subject = ${subj.name}
                   order by p.semester, (p.period = '기말'), p.school_id, p.grade`
        : null;
      out.marks = { scores, papers };
      return out;
    },
  }),

  defineAction({
    // 과목 순서 ↑·↓(관리): body center_id · id(과목) · dir('up' | 'down') · over(화면에서 바로 위·아래에 보이던 과목, 빼도 됨).
    //   지금 순서(순서 값 → 이름, 처음 화면과 같은 순서)에서 옆 과목과 맞바꾸고 순서 값을 10·20·30…으로 다시 매긴다(같은 값이 겹쳐 있어도 정해진 순서가 되게).
    //   맨 위·맨 아래면 그대로. over 를 보냈는데 이미 옮겨진 상태면(다시 보내기) 그대로 성공, 그사이 순서가 바뀌었으면 409 order_changed.
    name: "naesinSubjectMove", who: { area: BOTH, need: "admin" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const sid = numIn(b.id, "과목 번호"), over = numOpt(b.over, "옆 과목 번호"); // 번호 칸(검수 낮음-3)
      numIn(b.center_id, "센터 번호");
      const scope = await naesinAdminScope(tx, me, ws, access!);
      const cid = await naesinCenter(tx, ws, scope, b.center_id);
      if (b.dir !== "up" && b.dir !== "down") fail("옮길 쪽은 up 또는 down 입니다.");
      await tx`select pg_advisory_xact_lock(hashtext(${`naesin-subjects|${cid}`}))`; // 과목 저장과 같은 잠금
      const list = (await tx`select id::int as id from exam_analysis.subjects where center_id = ${cid} order by sort, name`).map((r) => r.id as number);
      const i = list.indexOf(sid);
      if (i < 0) fail("없는 과목입니다.", 404, "not_found");
      const up = b.dir === "up", j = up ? i - 1 : i + 1;
      let changed = false;
      if (over !== null) {
        const k = list.indexOf(over);
        if (k < 0) fail("그사이 과목이 삭제됐습니다. 다시 불러온 뒤 해 주세요.", 409, "order_changed");
        if (!(up ? k === i + 1 : k === i - 1)) { // 이미 옮겨진 상태가 아니면
          if (k !== j) fail("그사이 과목 순서가 바뀌었습니다. 다시 불러온 뒤 해 주세요.", 409, "order_changed");
          [list[i], list[j]] = [list[j], list[i]]; changed = true;
        }
      } else if (j >= 0 && j < list.length) { [list[i], list[j]] = [list[j], list[i]]; changed = true; }
      if (changed) {
        await tx`update exam_analysis.subjects s set sort = u.sort from unnest(${list}::bigint[], ${list.map((_, n) => (n + 1) * 10)}::int[]) as u(id, sort)
                 where s.id = u.id and s.center_id = ${cid}`;
        await log(tx, me.email, "내신 과목 순서", { center_id: cid, id: sid, dir: b.dir }, ws, "scores_naesin");
      }
      const subjects = await tx`select id::int as id, center_id::int as center_id, name, layout, sort, active
                                from exam_analysis.subjects where center_id = ${cid} order by sort, name`;
      return { ok: true, subjects, changed };
    },
  }),
];
