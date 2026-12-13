// 성적 › 내신 › 우수자 이미지 → [홈페이지로 보내기](항목 99, 받는 쪽 whub-ingest 의 exam_honors).
//   권한: 내신 성적 영역 관리(admin) 이상, 작업공간 A 만, 센터가 계정 범위 안(naesinCenter, 타 센터 403), 과목은 이 센터의 과목.
//   그림은 화면이 가명(이름 가림)으로만 만든다. 서버는 동의 체크·형식(WebP·PNG·JPEG)·5MB·머리 바이트·개인정보 꼴을 검사한다(lib/homepage_push.ts).
//   학교·학년 표기(받는 쪽 합의): 한 학교면 학교 이름, 여러 학교면 "센터 전체" / 한 학년이면 "중2" 등, 여러 학년이면 "전체"·"중등 전체" — 화면이 정해 보낸다.
//   ① run(짧은 트랜잭션): 권한·설정·센터 코드·검사·조립. ② after(트랜잭션 밖): 서명해 보내고 결과를 따로 짧게 기록(core.audit_log, 그림·설명·이름 없음).
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { naesinCenter, subjectIn } from "../../lib/naesin_scope.ts";
import { buildHonorsPayload, type HomepageConfig, type HonorsPayload, loadHomepageConfig, pushAndAudit, resolveCenterCode } from "../../lib/homepage_push.ts";

const AREA = "scores_naesin";
const HOMEPAGE_WS = "weiz"; // 홈페이지 센터는 작업공간 A 에만 있다

interface Prep { cfg: HomepageConfig; payload: HonorsPayload; centerId: number }

export default [
  defineAction({
    name: "naesinPushHonors", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body: b, access }): Promise<Prep> => {
      if (ws !== HOMEPAGE_WS) fail("이 작업공간은 홈페이지로 보내지 않습니다.", 403, "forbidden");
      const cid = await naesinCenter(tx, ws, access!, b.center_id);
      const cfg = loadHomepageConfig();
      const subj = await subjectIn(tx, cid, b.subject);
      const [c] = await tx`select id::int as id, name, aliases from org.centers where id = ${cid}`;
      const centerCode = resolveCenterCode({ id: c.id as number, name: c.name as string, aliases: c.aliases as string[] | null }, cfg.centerMap);
      const payload = await buildHonorsPayload({
        ws, centerCode, year: b.school_year, semester: b.semester, period: b.period, subject: subj.name,
        school_name: b.school_name, grade: b.grade, caption: b.caption ?? "", consent_checked: b.consent_checked, image: b.image,
      });
      return { cfg, payload, centerId: cid };
    },
    after: async (prep, { me, ws }) => {
      const { cfg, payload, centerId } = prep as Prep;
      const r = await pushAndAudit(cfg, payload, { email: me.email, ws, area: AREA, centerId });
      return { ok: true, deduplicated: r.deduplicated, post_id: r.post_id, review_url: r.review_url };
    },
  }),
];
