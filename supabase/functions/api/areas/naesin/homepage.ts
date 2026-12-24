// 내신 › 우수자 명단 → [명단으로 홈페이지 보내기](항목 99, 받는 쪽 whub-ingest 의 exam_honors_list).
//   권한: 따로 주는 홈페이지 보내기 권한(homepage_push, 0046 — 원장님 12-24. 내신 영역 관리만으로는 안 됨), 작업공간 A 만, 센터가 계정 범위 안(naesinCenter, 타 센터 403), 과목은 이 센터의 과목.
//   명단은 서버가 DB 에서 다시 읽어 이름을 가려 만든다(화면 값은 쓰지 않음). 점수는 lib 가 소수 둘째 자리로 반올림해 보낸다.
//   ① run(짧은 트랜잭션): 권한·설정·센터 코드·검사·조립. ② after(트랜잭션 밖): 서명해 보내고 결과를 따로 짧게 기록(core.audit_log, 설명·이름 없음).
//   우수자 그림(exam_honors, naesinPushHonors)은 그만둠(원장님 결정 2026-12-14): 권한·센터 범위를 본 뒤 410 kind_retired 로 명단 보내기를 안내한다.
//   이름은 남겨 둔다 — 새로 고치지 않은 옛 화면이 불러도 "없는 동작" 대신 쉬운 안내가 나가게. 지난 발신 기록은 그대로 둔다.
import { defineAction } from "../../lib/registry.ts";
import { fail, numMsg } from "../../lib/util.ts";
import { naesinCenter, subjectIn } from "../../lib/naesin_scope.ts";
import {
  buildHonorsListPayload, type HomepageConfig, type HonorsListPayload, LIST_LABELS, loadHomepageConfig, pushAndAudit, resolveCenterCode,
} from "../../lib/homepage_push.ts";
import { type HonorGroup, honorGroups, honorListRows, PERIODS } from "../../lib/naesin_calc.ts";
import type { Tx } from "../../lib/db.ts";
import type { AreaAccess } from "../../lib/perm.ts";

const AREA = "scores_naesin"; // 그만둔 유형의 권한 · 보낸 기록(core.audit_log)에 적는 영역
const PUSH_AREA = "homepage_push"; // 보내기만 따로 주는 권한 줄(0046)
const HOMEPAGE_WS = "weiz"; // 홈페이지 센터는 작업공간 A 에만 있다
const PUSH_SUBJECTS = ["수학", "과학"];

interface Prep { cfg: HomepageConfig; payload: HonorsListPayload; centerId: number }
const RETIRED = "우수자는 그림 없이 점수로 거른 가린 명단만 홈페이지로 보냅니다. [명단으로 홈페이지 보내기]를 쓰십시오.";

/** 보내기 공통 앞부분: 작업공간 A 만 · 센터 범위(타 센터 403) · 설정(없으면 503) · 이 센터의 과목 · 센터 코드 */
async function prepare(tx: Tx, ws: string, access: AreaAccess, b: Record<string, unknown>) {
  if (ws !== HOMEPAGE_WS) fail("이 작업공간은 홈페이지로 보내지 않습니다.", 403, "forbidden");
  const cid = await naesinCenter(tx, ws, access, b.center_id);
  const cfg = loadHomepageConfig();
  const subj = await subjectIn(tx, cid, b.subject);
  const [c] = await tx`select id::int as id, name, aliases from org.centers where id = ${cid}`;
  const centerCode = resolveCenterCode({ id: c.id as number, name: c.name as string, aliases: c.aliases as string[] | null }, cfg.centerMap);
  return { cid, cfg, subj, centerCode };
}
/** 트랜잭션 밖에서 서명해 보내고, 결과를 따로 짧게 기록 */
async function push(prep: unknown, { me, ws }: { me: { email: string }; ws: string }) {
  const { cfg, payload, centerId } = prep as Prep;
  const r = await pushAndAudit(cfg, payload, { email: me.email, ws, area: AREA, centerId });
  return { ok: true, deduplicated: r.deduplicated, post_id: r.post_id, review_url: r.review_url };
}
type HonorRowDb = { semester: number; period: string; school_name: string; level: string; grade: number; name: string; score: number; status: string };

export default [
  defineAction({
    // 그만둔 유형(우수자 그림): 권한(관리 이상)·작업공간 A·센터 범위는 그대로 막고(타 센터 403), 그 뒤 410 kind_retired. 설정·그림은 보지 않고 아무것도 보내거나 기록하지 않는다.
    name: "naesinPushHonors", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }) => {
      if (ws !== HOMEPAGE_WS) fail("이 작업공간은 홈페이지로 보내지 않습니다.", 403, "forbidden");
      await naesinCenter(tx, ws, access!, b.center_id);
      return fail(RETIRED, 410, "kind_retired");
    },
  }),
  defineAction({
    // 우수자 명단(exam_honors_list). body: center_id · subject · school_year · semester · period · cut(90 | 100) · groups(["중1", …]) · caption · consent_checked.
    //   화면이 보낸 이름·점수는 받지 않는다. 서버가 DB 에서 그 시험의 유효 점수 ≥ 기준을 다시 읽어(화면 우수자 명단과 같은 계산 honorGroups)
    //   이름을 가려(maskName) 조립한다 — 실명·꾸민 점수가 들어갈 길이 없다. 조립 뒤 lib 가 90~100점·O 가림·묶음·줄 수를 한 번 더 검사.
    name: "naesinPushHonorsList", who: { area: PUSH_AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }): Promise<Prep> => {
      const { cid, cfg, subj, centerCode } = await prepare(tx, ws, access!, b);
      // 명단을 읽기 전에 막을 것부터(과목·동의) — 같은 검사를 lib 가 조립 때 한 번 더 한다
      if (!PUSH_SUBJECTS.includes(subj.name)) fail("홈페이지에는 수학·과학만 보낼 수 있습니다.", 400, "subject_unsupported");
      if (b.consent_checked !== true) fail("본인·학부모 동의 확인이 필요합니다.", 400, "consent_required");
      const cut = b.cut == null || b.cut === 90 ? 90 : b.cut === 100 ? 100 : fail("대상 기준은 90점 이상 또는 만점만 됩니다.", 400, "bad_list");
      const want: unknown[] = Array.isArray(b.groups) ? b.groups : [...LIST_LABELS];
      const on = Object.fromEntries(LIST_LABELS.map((k) => [k, want.includes(k)])) as Record<HonorGroup, boolean>;
      if (typeof b.period !== "string" || !(PERIODS as string[]).includes(b.period)) fail("시험(중간·기말)이 올바르지 않습니다.");
      const year = numMsg(b.school_year, "학년도가 올바르지 않습니다.", 2000), sem = numMsg(b.semester, "학기가 올바르지 않습니다.");
      if (sem !== 1 && sem !== 2) fail("학기가 올바르지 않습니다.");
      const rows = await tx`
        select x.semester, x.period, coalesce(sc.name, a.school_name_at, '') as school_name, coalesce(sc.level, left(a.grade_at, 1)) as level,
               right(a.grade_at, 1)::int as grade, coalesce(s.name, a.taker_name, '') as name, a.score::float8 as score, a.status
        from assess.assessments x join assess.attempts a on a.assessment_id = x.id and a.kind = 'naesin' and a.deleted_at is null
             left join org.schools sc on sc.id = a.school_id left join people.students s on s.id = a.student_id
        where x.workspace_id = ${ws} and x.kind = 'naesin' and x.status = 'active' and x.center_id = ${cid} and x.subject = ${subj.name}
          and x.school_year = ${year} and x.semester = ${sem} and x.period = ${b.period as string} and a.score >= ${cut}`;
      const groups = honorListRows(honorGroups(rows as unknown as HonorRowDb[], sem, b.period as string, cut, on)); // 화면 미리 보기(honorListPreview)와 같은 재료
      if (!groups.length) fail(`${cut >= 100 ? "만점" : "90점 이상"} 학생이 없어 보낼 명단이 없습니다.`, 400, "no_honors");
      const payload = await buildHonorsListPayload({
        ws, centerCode, year, semester: sem, period: b.period, subject: subj.name,
        criteria: cut >= 100 ? "만점" : "90점 이상", groups, caption: b.caption ?? "", consent_checked: b.consent_checked,
      });
      return { cfg, payload, centerId: cid };
    },
    after: push,
  }),
];
