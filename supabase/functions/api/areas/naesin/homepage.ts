// 성적 › 내신 › 우수자 이미지 → [홈페이지로 보내기](항목 99, 받는 쪽 whub-ingest 의 exam_honors).
//   권한: 내신 성적 영역 관리(admin) 이상, 작업공간 A 만, 센터가 계정 범위 안(naesinCenter, 타 센터 403), 과목은 이 센터의 과목.
//   그림은 화면이 가명(이름 가림)으로만 만든다. 서버는 동의 체크·형식(WebP·PNG·JPEG)·5MB·머리 바이트·개인정보 꼴을 검사한다(lib/homepage_push.ts).
//   학교·학년 표기(받는 쪽 합의): 한 학교면 학교 이름, 여러 학교면 "센터 전체" / 한 학년이면 "중2" 등, 여러 학년이면 "전체"·"중등 전체" — 화면이 정해 보낸다.
//   ① run(짧은 트랜잭션): 권한·설정·센터 코드·검사·조립. ② after(트랜잭션 밖): 서명해 보내고 결과를 따로 짧게 기록(core.audit_log, 그림·설명·이름 없음).
//   우수자 명단(exam_honors_list, naesinPushHonorsList)도 같은 권한·순서. 명단은 서버가 DB 에서 다시 읽어 이름을 가려 만든다(화면 값은 쓰지 않음).
import { defineAction } from "../../lib/registry.ts";
import { fail, numMsg } from "../../lib/util.ts";
import { naesinCenter, subjectIn } from "../../lib/naesin_scope.ts";
import {
  buildHonorsListPayload, buildHonorsPayload, type HomepageConfig, type HonorsListPayload, type HonorsPayload, LIST_LABELS, loadHomepageConfig, pushAndAudit,
  resolveCenterCode,
} from "../../lib/homepage_push.ts";
import { type HonorGroup, honorGroups, maskName, PERIODS } from "../../lib/naesin_calc.ts";
import type { Tx } from "../../lib/db.ts";
import type { AreaAccess } from "../../lib/perm.ts";

const AREA = "scores_naesin";
const HOMEPAGE_WS = "weiz"; // 홈페이지 센터는 작업공간 A 에만 있다
const PUSH_SUBJECTS = ["수학", "과학"];

interface Prep { cfg: HomepageConfig; payload: HonorsPayload | HonorsListPayload; centerId: number }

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
    name: "naesinPushHonors", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }): Promise<Prep> => {
      const { cid, cfg, subj, centerCode } = await prepare(tx, ws, access!, b);
      const payload = await buildHonorsPayload({
        ws, centerCode, year: b.school_year, semester: b.semester, period: b.period, subject: subj.name,
        school_name: b.school_name, grade: b.grade, caption: b.caption ?? "", consent_checked: b.consent_checked, image: b.image,
      });
      return { cfg, payload, centerId: cid };
    },
    after: push,
  }),
  defineAction({
    // 우수자 명단(exam_honors_list). body: center_id · subject · school_year · semester · period · cut(90 | 100) · groups(["중1", …]) · caption · consent_checked.
    //   화면이 보낸 이름·점수는 받지 않는다. 서버가 DB 에서 그 시험의 유효 점수 ≥ 기준을 다시 읽어(우수자 이미지와 같은 계산 honorGroups)
    //   이름을 가려(maskName) 조립한다 — 실명·꾸민 점수가 들어갈 길이 없다. 조립 뒤 lib 가 90~100점·O 가림·묶음·줄 수를 한 번 더 검사.
    name: "naesinPushHonorsList", who: { area: AREA, need: "admin" },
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
      const groups = honorGroups(rows as unknown as HonorRowDb[], sem, b.period as string, cut, on)
        .map(([label, rs]) => ({ label, rows: rs.map((r) => ({ name: maskName(r.name), school: r.school_name, grade: `${r.level}${r.grade}`, score: Number(r.score) })) }));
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
