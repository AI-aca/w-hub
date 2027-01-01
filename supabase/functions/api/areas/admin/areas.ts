// 관리(원장 전용) › 영역 열기·닫기(총괄 지시 12-23). 새 표를 만들지 않고 이미 있는 core.workspace_areas.ready 를 바꾼다.
//   ready = false 이면 그 영역 메뉴가 원장을 포함해 모두에게 안 보이고(web shell/layout.ts · lib/area_open.ts menuAreas),
//   원장이 아닌 계정은 서버 동작도 막힌다(lib/area_open.ts areaOpen). 권한 줄(core.memberships)은 지우지 않으므로 다시 열면 그대로 돌아온다.
//   닫으면 따라 닫히는 것: 입시(admission) = 학생 링크 화면(lib/admission_studentlink.ts), 진단(scores_diag) = 응시 화면(lib/diag_exam.ts diagOpen).
import { areaNamed, log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, str } from "../../lib/util.ts";
import aiModels from "./ai_models.ts"; // 관리 설정의 AI 기능별 모델(같은 묶음으로 나감)
import schools from "./schools.ts"; // 학교 삭제(같은 묶음으로 나감)

const AREA_CHANGED = "area_changed";

export default [
  ...aiModels,
  ...schools,
  /** 영역 목록: 작업공간 · 영역 · 이름 · 열림 + 그 영역 권한이 있는 원장 아닌 승인 계정 수(닫기 확인 창의 '가려지는 사람 수') */
  defineAction({
    name: "areaList", who: "owner",
    run: async ({ tx }) => {
      const workspaces = await tx`select id, name, sort from core.workspaces order by sort, id`;
      const areas = areaNamed(await tx`
        select a.workspace_id, a.area, a.name, a.sort, a.ready,
               (select count(*)::int from core.memberships m join core.users u on u.email = m.email
                 where m.workspace_id = a.workspace_id and m.area = a.area and u.status = 'approved' and not u.is_owner) as members
        from core.workspace_areas a order by a.workspace_id, a.sort, a.area`);
      return { ok: true, workspaces, areas };
    },
  }),

  /** 영역 열기·닫기. from = 화면이 본 지금 값(그사이 다른 창이 바꿨으면 409 — 두 번 눌러 뒤집히지 않게) */
  defineAction({
    name: "areaReadySet", who: "owner",
    run: async ({ tx, body: b, me }) => {
      if (typeof b.workspace_id !== "string" || typeof b.area !== "string") fail("영역을 고르세요.");
      if (typeof b.ready !== "boolean" || typeof b.from !== "boolean") fail("열기·닫기 값이 올바르지 않습니다.");
      const ws = str(b.workspace_id as string, 20), area = str(b.area as string, 30);
      const ready = b.ready as boolean, from = b.from as boolean;
      const [cur] = await tx`select name, ready from core.workspace_areas where workspace_id = ${ws} and area = ${area} for update`;
      if (!cur) fail("없는 영역입니다.");
      if (cur.ready !== from) fail("다른 창(또는 다른 분)이 이 영역을 먼저 바꿨습니다. 목록을 다시 불러오세요.", 409, AREA_CHANGED);
      if (cur.ready === ready) return { ok: true, ready, changed: false };
      await tx`update core.workspace_areas set ready = ${ready} where workspace_id = ${ws} and area = ${area}`;
      await log(tx, me.email, ready ? "영역 열기" : "영역 닫기", { name: cur.name, ready }, ws, area);
      return { ok: true, ready, changed: true };
    },
  }),
];
