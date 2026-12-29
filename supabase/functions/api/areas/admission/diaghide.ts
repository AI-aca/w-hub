// 입시 › 생기부 목록에서만 숨기기·다시 보이기(항목 116 전수 대조 71·25·92 — 옛 생기부분석 [이 학생 목록에서 숨기기] · 설정의 숨긴 학생 표 [복구], 문서 52 192·202줄).
//   저장 = 입시 칸(admission.profiles, 등록 줄마다)의 diag_hidden_at(0030). null = 보임.
//   숨긴 줄이 빠지는 곳: 생기부 목록(화면 view.ts inWork) · 일괄 올리기 학생 고르기(화면 bulk.ts) · 일괄 진단 대상(bulk.ts admPending) · 홈 '진단 전 입시 학생'(core/home.ts).
//   그대로인 곳: 자소서·면접·지원·합격 목록, 학생 링크, [학생] 화면 — 입시 관리 끝내기(sci.ts admHide)·학생 보관과 다른 일이다.
//   권한: 숨기기·다시 보이기·숨긴 학생 표 = 입력 이상(옛 사이트 강사·관리자) · 맡은 센터만(trackOf) · 입시 칸 번호(ver)가 다르면 409 · 감사 기록에 남김.
//   한 학생이 두 학년도에 관리 중이면 숨기기는 그 학생의 관리 중 등록 줄 모두에 한 번에(PR #195 검수 1): tracks = [{ track_id, ver }] 를 한 트랜잭션에서
//   줄마다 ver 대조 — 하나라도 맞지 않으면 모두 되돌림. 숨길 때 관리 중 줄이 빠져 있으면 409(그사이 등록이 바뀜). 한 줄짜리 { track_id, ver } 도 받음.
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { sameVer } from "../../lib/scope.ts";
import { fail } from "../../lib/util.ts";
import { admWs, AREA, centerIds, trackOfWs } from "../../lib/admission_scope.ts";
import { saveProfile, trackOf } from "./sci.ts";
import { withSame } from "../../lib/same_tag.ts";

export default [
  defineAction({
    name: "admRecordListHide", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, access, me, body: b }) => {
      admWs(ws);
      if (typeof b.hidden !== "boolean") fail("숨길지 다시 보일지 고르세요.");
      const hide = b.hidden as boolean;
      const list = Array.isArray(b.tracks) ? (b.tracks as unknown[]) : [{ track_id: b.track_id, ver: b.ver }];
      if (!list.length || list.length > 20) fail("숨길 등록 줄을 고르세요.");
      const one = (x: unknown) => (x && typeof x === "object" ? x as Record<string, unknown> : {});
      // 같은 차례로 잠금(두 창이 같은 줄들을 반대 차례로 보내도 물리지 않게)
      const want = list.map(one).sort((p, q) => Number(p.track_id) - Number(q.track_id));
      const out: { track_id: number; ver: number }[] = [];
      let sid = "", changed = 0;
      for (const w of want) {
        const t = await trackOf(tx, ws, access!, w.track_id);
        if (sid && t.student_id !== sid) fail("한 학생의 등록 줄만 함께 바꿀 수 있습니다.");
        sid = t.student_id;
        if (hide && (t.status !== "active" || t.student_status !== "active")) fail("입시 관리를 끝냈거나 명단에서 뺀 학생은 이미 생기부 목록에 없습니다.", 409, "done");
        const [cur] = await tx`select diag_hidden_at, ver from admission.profiles where track_id = ${t.id} for update`;
        if (!!cur?.diag_hidden_at === hide) { sameVer(cur?.ver ?? 0, w.ver); out.push({ track_id: t.id, ver: Number(cur?.ver ?? 0) }); continue; }
        const ver = await saveProfile(tx, t.id, w.ver, me.email, { diag_hidden_at: hide ? new Date() : null });
        await log(tx, me.email, hide ? "생기부 목록에서 숨기기" : "생기부 목록에 다시 보이기", { track_id: t.id, school_year: t.school_year }, ws, AREA);
        out.push({ track_id: t.id, ver }); changed++;
      }
      if (hide) {
        // 관리 중 등록 줄이 모두 왔는지(빠진 줄이 있으면 그 학년도 줄이 목록에 대신 나와 '숨겼는데 보임')
        const act = await tx`select t.id::int as id from people.student_tracks t where t.student_id = ${sid} and t.track = ${trackOfWs(ws)} and t.status = 'active'`;
        if (act.some((r) => !out.some((o) => o.track_id === r.id))) fail("그사이 이 학생의 입시 등록이 바뀌었습니다. 새로 고친 뒤 다시 누르세요.", 409, "conflict");
      }
      return { ok: true, hidden: hide, tracks: out, ...(out.length === 1 ? { ver: out[0].ver } : {}), ...(changed ? {} : { unchanged: true }) };
    },
  }),

  defineAction({
    // 숨긴 학생 표(옛 설정 listArchived 자리): 숨긴 때 최근 것부터. 끝낸 등록·보관 학생도 보이되 표시(다시 관리하면 숨김이 이어지므로)
    name: "admRecordListHidden", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, access }) => {
      admWs(ws);
      const ids = centerIds(access!);
      const rows = await tx`select t.id::int as track_id, s.id::text as student_id, s.name, s.name_no, s.center_id::int as center_id, s.school_name,
          t.school_year, t.status as track_status, s.status as student_status, p.ver, p.diag_hidden_at as hidden_at
        from admission.profiles p join people.student_tracks t on t.id = p.track_id join people.students s on s.id = t.student_id
        where p.diag_hidden_at is not null and s.workspace_id = ${ws} and t.track = ${trackOfWs(ws)} and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))
        order by p.diag_hidden_at desc, t.id desc`;
      return { ok: true, rows: await withSame(tx, rows) };
    },
  }),
];
