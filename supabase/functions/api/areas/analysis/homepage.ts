// 분석 › 문항 리포트 → [홈페이지로 보내기](항목 99, 받는 쪽 whub-ingest 의 exam_analysis).
//   권한: 따로 주는 홈페이지 보내기 권한(homepage_push, 0046 — 원장님 12-24. 분석 영역 관리만으로는 안 됨), 작업공간 A 만(작업공간 B 는 홈페이지 센터가 아님), 학교의 센터가 계정 범위 안(paperKey → paperSchool, 타 센터 403).
//   ① run(짧은 트랜잭션): 설정 확인(없으면 503) → 저장된 시험·문항·선택 목록 읽기 → 센터 코드 → 허용 칸만 조립·개인정보 검사(lib/homepage_push.ts).
//   ② after(트랜잭션 밖): 서명해 보내고 결과를 따로 짧게 기록(core.audit_log). 홈페이지 응답을 기다리는 동안 DB 연결을 잡지 않는다(spell.ts 와 같은 방식).
//   문항별 표를 보내도록 켰으면 먼저 anaPushPreview 로 읽은 것(seen)과 같을 때만 보낸다.
//   같은 내용을 다시 보내면 멱등 키가 같아 받는 쪽이 deduplicated 로 돌려준다(실패 뒤 다시 보내기도 같은 키).
import { defineAction, type Run } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { type PaperKey, paperKey, paperOf, questionsOf } from "../../lib/paper_scope.ts";
import type { CodeKind } from "../../lib/paper_calc.ts";
import {
  type AnalysisPayload, buildAnalysisPayload, type HomepageConfig, homepageReady, loadHomepageConfig, pushAndAudit, resolveCenterCode,
} from "../../lib/homepage_push.ts";

const AREA = "analysis"; // 보낸 기록(core.audit_log)에 적는 영역
const PUSH_AREA = "homepage_push"; // 보내기만 따로 주는 권한 줄(0046)
const HOMEPAGE_WS = "weiz"; // 홈페이지 센터는 작업공간 A 에만 있다

interface Prep { cfg: HomepageConfig; payload: AnalysisPayload; centerId: number }

/** 작업공간 · 센터 범위를 본 시험 열쇠 */
function keyOf(r: Run) {
  if (r.ws !== HOMEPAGE_WS) fail("이 작업공간은 홈페이지로 보내지 않습니다.", 403, "forbidden");
  return paperKey(r.tx, r.ws, r.access!, r.body);
}
/** 저장본으로 보낼 글을 조립한다(미리 보기와 보내기가 같이 쓴다 — 본 것과 나가는 것이 같게) */
async function prepare({ tx, ws }: Run, k: PaperKey, cfg: HomepageConfig): Promise<Prep> {
  const p = await paperOf(tx, ws, k);
  if (!p) fail("저장된 시험이 없습니다. 문항을 저장한 뒤 보내 주세요.", 404, "not_found");
  // AI 분석을 확정한 뒤 ④ 총평을 쓰는 동안은 보내지 않는다(총평 칸이 비었거나 앞 총평인 채로 나가지 않게 — lib/exam_ai_sum.ts)
  const [busy] = await tx`select 1 from exam_analysis.ai_runs r join core.jobs j on j.id = r.job_id
    where r.paper_id = ${p!.id} and r.status = 'confirmed' and j.status in ('queued', 'running') limit 1`;
  if (busy) fail("AI 가 확정한 문항으로 총평을 쓰고 있습니다. 끝난 뒤 보내 주세요.", 409, "job_running");
  const [c] = await tx`select id::int as id, name, aliases from org.centers where id = ${k.center_id}`;
  const centerCode = resolveCenterCode({ id: c.id as number, name: c.name as string, aliases: c.aliases as string[] | null }, cfg.centerMap);
  const codes = await tx`select kind, name from exam_analysis.codes where workspace_id = ${ws} and subject = ${k.subject} and level = ${k.level} order by sort, id`;
  // 나가는 칸에 그 센터 학생 이름이 있으면 보내지 않는다(끝낸 학생 · 지난 학생도)
  const names = (await tx`select distinct name from people.students where workspace_id = ${ws} and center_id = ${k.center_id}`).map((x) => x.name as string);
  const payload = await buildAnalysisPayload({
    ws, centerCode, layout: k.layout, school: { name: k.school, level: k.level }, questions: await questionsOf(tx, p!.id),
    paper: { id: p!.id, ver: p!.ver, school_year: k.year, subject: k.subject, grade: k.grade, semester: k.semester, period: k.period, comment: p!.comment },
    codes: (kind: CodeKind) => codes.filter((x) => x.kind === kind).map((x) => x.name as string), names, detail: cfg.detail === true,
  });
  return { cfg, payload, centerId: k.center_id };
}

export default [
  // 보내기 전에 읽을 문항별 표(읽기만). 꺼져 있거나 설정이 없으면 { detail: false } — 창은 그대로 열리고 막힐 까닭은 지금처럼 [보내기] 때 나온다.
  //   켜져 있으면 { detail: true, questions: 나갈 표 그대로, seen: 본 표시 = 보내기 번호 }. 막힐 것(이름 · 번호 · 개인정보)은 여기서 먼저 알린다
  defineAction({
    name: "anaPushPreview", who: { area: PUSH_AREA, need: "admin" },
    run: async (r) => {
      const k = await keyOf(r);
      const cfg = homepageReady() ? loadHomepageConfig() : null;
      if (!cfg?.detail) return { ok: true, detail: false };
      const { payload } = await prepare(r, k, cfg);
      return { ok: true, detail: true, questions: payload.analysis.questions, seen: payload.idempotency_key };
    },
  }),
  defineAction({
    name: "anaPushHomepage", who: { area: PUSH_AREA, need: "admin" },
    run: async (r): Promise<Prep> => {
      if (r.ws !== HOMEPAGE_WS) fail("이 작업공간은 홈페이지로 보내지 않습니다.", 403, "forbidden");
      const cfg = loadHomepageConfig();
      const prep = await prepare(r, await keyOf(r), cfg);
      // 문항별 표는 사람이 읽은 그대로만 나간다: 미리 보지 않았거나(옛 화면) 본 뒤에 바뀌었으면 멈춘다
      if (cfg.detail && r.body.seen !== prep.payload.idempotency_key) fail("보낼 문항별 표를 아직 보지 않았거나, 본 뒤에 내용이 바뀌었습니다. 이 창을 닫고 [홈페이지로 보내기]를 다시 눌러 확인해 주세요. 표가 보이지 않으면 화면을 새로 고쳐 주세요.", 409, "preview_first");
      return prep;
    },
    after: async (prep, { me, ws }) => {
      const { cfg, payload, centerId } = prep as Prep;
      const r = await pushAndAudit(cfg, payload, { email: me.email, ws, area: AREA, centerId });
      return { ok: true, deduplicated: r.deduplicated, post_id: r.post_id, review_url: r.review_url };
    },
  }),
];
