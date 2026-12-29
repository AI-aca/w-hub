// 분석 › 문항 리포트 → [홈페이지로 보내기](항목 99, 받는 쪽 whub-ingest 의 exam_analysis).
//   권한: 따로 주는 홈페이지 보내기 권한(homepage_push, 0046 — 원장님 12-24. 분석 영역 관리만으로는 안 됨), 작업공간 A 만(작업공간 B 는 홈페이지 센터가 아님), 학교의 센터가 계정 범위 안(paperKey → paperSchool, 타 센터 403).
//   ① run(짧은 트랜잭션): 설정 확인(없으면 503) → 저장된 시험·문항·선택 목록 읽기 → 센터 코드 → 허용 칸만 조립·개인정보 검사(lib/homepage_push.ts).
//   ② after(트랜잭션 밖): 서명해 보내고 결과를 따로 짧게 기록(core.audit_log). 홈페이지 응답을 기다리는 동안 DB 연결을 잡지 않는다(spell.ts 와 같은 방식).
//   같은 내용을 다시 보내면 멱등 키가 같아 받는 쪽이 deduplicated 로 돌려준다(실패 뒤 다시 보내기도 같은 키).
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { paperKey, paperOf, questionsOf } from "../../lib/paper_scope.ts";
import { dropMoved, type NoteMove } from "../../lib/homepage_detail.ts";
import type { Tx } from "../../lib/db.ts";
import type { CodeKind } from "../../lib/paper_calc.ts";
import {
  type AnalysisPayload, buildAnalysisPayload, type HomepageConfig, loadHomepageConfig, pushAndAudit, resolveCenterCode,
} from "../../lib/homepage_push.ts";

const AREA = "analysis"; // 보낸 기록(core.audit_log)에 적는 영역
const PUSH_AREA = "homepage_push"; // 보내기만 따로 주는 권한 줄(0046)
const HOMEPAGE_WS = "weiz"; // 홈페이지 센터는 작업공간 A 에만 있다

/** 문항별 표에 실을 문항: 0053 으로 옮겨 붙은 옛 비고(내부 메모)를 뗀 것. questionsOf 는 비고를 늘 빈 글로 주므로 비고 칸과 옮긴 기록을 따로 읽는다 */
async function publicQuestions(tx: Tx, paperId: number) {
  const qs = await questionsOf(tx, paperId);
  const raw = await tx`select id::int as id, content, note from exam_analysis.paper_questions where paper_id = ${paperId} order by seq` as unknown as { id: number; content: string; note: string }[];
  const moves = await tx`select q_id::int as q_id, before, note from exam_analysis.question_note_moves where paper_id = ${paperId} order by id` as unknown as NoteMove[];
  return qs.map((q, i) => ({ ...q, content: dropMoved(raw[i], moves) }));
}

interface Prep { cfg: HomepageConfig; payload: AnalysisPayload; centerId: number }

export default [
  defineAction({
    name: "anaPushHomepage", who: { area: PUSH_AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }): Promise<Prep> => {
      if (ws !== HOMEPAGE_WS) fail("이 작업공간은 홈페이지로 보내지 않습니다.", 403, "forbidden");
      const cfg = loadHomepageConfig();
      const k = await paperKey(tx, ws, access!, b);
      const p = await paperOf(tx, ws, k);
      if (!p) fail("저장된 시험이 없습니다. 문항을 저장한 뒤 보내 주세요.", 404, "not_found");
      // AI 분석을 확정한 뒤 ④ 총평을 쓰는 동안은 보내지 않는다(총평 칸이 비었거나 앞 총평인 채로 나가지 않게 — lib/exam_ai_sum.ts)
      const [busy] = await tx`select 1 from exam_analysis.ai_runs r join core.jobs j on j.id = r.job_id
        where r.paper_id = ${p!.id} and r.status = 'confirmed' and j.status in ('queued', 'running') limit 1`;
      if (busy) fail("AI 가 확정한 문항으로 총평을 쓰고 있습니다. 끝난 뒤 보내 주세요.", 409, "job_running");
      const [c] = await tx`select id::int as id, name, aliases from org.centers where id = ${k.center_id}`;
      const centerCode = resolveCenterCode({ id: c.id as number, name: c.name as string, aliases: c.aliases as string[] | null }, cfg.centerMap);
      const codes = await tx`select kind, name from exam_analysis.codes where workspace_id = ${ws} and subject = ${k.subject} and level = ${k.level} order by sort, id`;
      // 문항별 표를 보내도록 켰을 때만: 세부 내용에 그 센터 학생 이름이 있으면 보내지 않는다(끝낸 학생 · 지난 학생도)
      const names = cfg.detail ? (await tx`select distinct name from people.students where workspace_id = ${ws} and center_id = ${k.center_id}`).map((x) => x.name as string) : [];
      const payload = await buildAnalysisPayload({
        ws, centerCode, layout: k.layout, school: { name: k.school, level: k.level }, questions: cfg.detail ? await publicQuestions(tx, p!.id) : await questionsOf(tx, p!.id),
        paper: { id: p!.id, ver: p!.ver, school_year: k.year, subject: k.subject, grade: k.grade, semester: k.semester, period: k.period, comment: p!.comment },
        codes: (kind: CodeKind) => codes.filter((x) => x.kind === kind).map((x) => x.name as string),
        ...(cfg.detail ? { detail: { names } } : {}),
      });
      return { cfg, payload, centerId: k.center_id };
    },
    after: async (prep, { me, ws }) => {
      const { cfg, payload, centerId } = prep as Prep;
      const r = await pushAndAudit(cfg, payload, { email: me.email, ws, area: AREA, centerId });
      return { ok: true, deduplicated: r.deduplicated, post_id: r.post_id, review_url: r.review_url };
    },
  }),
];
