// 관리(원장 전용): 계정·영역 권한·센터·학교·강사·기록
import { ready0044, staffTitleCol } from "../../lib/class_homeroom.ts";
import type { Tx } from "../../lib/db.ts";
import { actionName, actionNames, AI_CALL, areaDetail, areaNamed, log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { schoolCenter, usableCenter } from "../../lib/centers.ts";
import { naesinReady } from "../../lib/naesin_rows.ts";
import { email as cleanEmail, eun, fail, sha256, str, strIn } from "../../lib/util.ts";
import { boolOpt, centerStamp, escLike, optPosInt, posInt, schoolStamp, sortInt, staffStamp, stampOpt, strOpt, termsOpt, uuidIn, ymdOpt } from "../../lib/admin_check.ts";
import { endSessions } from "../../lib/auth.ts";
import { phoneIn } from "../../lib/contact.ts";
import { idsNamed, namesIn } from "../../lib/log_names.ts";
import { renameKids } from "../../lib/school_rename.ts";
import { orgAdd } from "../../lib/org_add.ts";
import adminAreas from "./areas.ts"; // 영역 열기·닫기(handler.ts 는 이 묶음 하나로 받는다)

type B = Record<string, unknown>;
const STATUS = ["approved", "pending", "blocked"] as const, ROLES = ["admin", "editor", "viewer"] as const;
const STATUS_KO: Record<string, string> = { approved: "승인", pending: "승인 대기", blocked: "차단" }, ROLE_KO: Record<string, string> = { admin: "관리", editor: "입력", viewer: "열람" };

async function needWs(tx: Tx, raw: unknown): Promise<string> {
  if (typeof raw !== "string") fail("작업공간 형식이 올바르지 않습니다.");
  const ws = str(raw, 20);
  const [w] = await tx`select id from core.workspaces where id = ${ws}`;
  if (!w) fail("없는 작업공간입니다.");
  return ws;
}
/** 계정의 지금 상태 지문(판): 이름·상태·원장·영역 권한을 정해진 순서로 묶어 해시한 것.
 *  목록을 받을 때 같이 주고, 저장할 때 돌려받아 그사이 다른 창·다른 분이 같은 계정을 바꿨는지 알아본다(품질 97 재검수 6-1).
 *  DB 에 판 칸을 새로 만들지 않으려고 내용으로 만든다(같은 내용으로 되돌린 경우는 '안 바뀜'으로 본다 — 덮어써도 잃는 것이 없음). */
type MemRow = { workspace_id: string; area: string; role: string; center_ids: unknown };
async function userStamp(u: { name: string; status: string; is_owner: boolean }, mems: MemRow[]): Promise<string> {
  const m = mems.map((x) => [x.workspace_id, x.area, x.role, Array.isArray(x.center_ids) ? x.center_ids.map(Number).sort((a, b) => a - b) : null] as const)
    .sort((a, b) => (a[0] + "/" + a[1] < b[0] + "/" + b[1] ? -1 : 1));
  return (await sha256(JSON.stringify([u.name, u.status, u.is_owner === true, m]))).slice(0, 24);
}
const USER_CHANGED = "user_changed";
const ALREADY = "이미 등록된 계정입니다(다른 창에서 먼저 등록했을 수 있습니다). 목록을 다시 불러온 뒤 그 계정을 눌러 고쳐 주세요.";

const dup = (e: unknown, msg: string) => {
  if ((e as { code?: string }).code === "23505") fail(msg);
  throw e;
};

export default [
  ...adminAreas,
  defineAction({
    name: "userList", who: "owner",
    run: async ({ tx }) => {
      const users = await tx`
        select u.email, u.name, u.is_owner, u.status, u.created_at, u.last_login,
               (select max(s.last_seen) from core.sessions s where s.email = u.email) as last_seen,
               coalesce((select json_agg(json_build_object('workspace_id', m.workspace_id, 'area', m.area,
                          'role', m.role, 'center_ids', m.center_ids) order by m.workspace_id, m.area)
                         from core.memberships m where m.email = u.email), '[]'::json) as memberships
        from core.users u
        order by case u.status when 'pending' then 0 when 'approved' then 1 else 2 end, u.is_owner desc, u.name, u.email`;
      const areas = areaNamed(await tx`select workspace_id, area, name, sort, ready, uses_centers from core.workspace_areas order by workspace_id, sort`);
      const workspaces = await tx`select id, name, sort from core.workspaces order by sort`;
      const centers = await tx`select id::int as id, workspace_id, name, sort, active, kind from org.centers order by sort, name`;
      for (const u of users) u.stamp = await userStamp(u as never, u.memberships as MemRow[]);
      return { ok: true, users, areas, workspaces, centers };
    },
  }),

  /** 계정 저장(없으면 등록). 영역 권한은 통째로 바꾼다. 한 사람이 여러 영역을 가질 수 있다.
   *  stamp: 편집 창을 연 때의 계정 지문(userList). 그사이 다른 창·다른 분이 바꿨으면 덮지 않고 409 로 알린다. 새 계정이면 "" (이미 있으면 거절).
   *  stamp 를 보내지 않는 옛 화면은 예전처럼 저장한다(서버 함수를 먼저 배포하고 화면을 나중에 올리는 동안). */
  defineAction({
    name: "userSave", who: "owner",
    run: async ({ tx, body: b, me }) => {
      if (typeof b.email !== "string") fail("이메일 형식이 올바르지 않습니다.");
      const email = cleanEmail(b.email);
      if (typeof b.status !== "string" || !(STATUS as readonly string[]).includes(b.status)) {
        return fail("계정 상태가 올바르지 않습니다.");
      }
      const status: string = b.status;
      const isOwner = boolOpt(b.is_owner, false, "원장 권한");
      const rawName = strOpt(b.name, "이름");
      const stamp = stampOpt(b.stamp);
      if (email === me.email && (!isOwner || status !== "approved")) fail("자기 자신의 원장 권한·승인 상태는 바꿀 수 없습니다.");

      const areas = await tx`select workspace_id, area, uses_centers from core.workspace_areas`;
      const cens = await tx`select id::int as id, workspace_id, name, kind from org.centers`;
      if (b.memberships !== undefined && b.memberships !== null && !Array.isArray(b.memberships)) {
        fail("권한 목록 형식이 올바르지 않습니다.");
      }
      const list = Array.isArray(b.memberships) ? b.memberships.slice(0, 100) : [];
      const rows: { workspace_id: string; area: string; role: string; center_ids: number[] | null }[] = [];
      const seen = new Set<string>();
      for (const raw of list) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("권한 항목 형식이 올바르지 않습니다.");
        const item = raw as B;
        if (typeof item.workspace_id !== "string" || typeof item.area !== "string" || typeof item.role !== "string") {
          return fail("권한 항목 형식이 올바르지 않습니다.");
        }
        const ws = str(item.workspace_id, 20), ar = str(item.area, 30), role: string = item.role;
        const def = areas.find((a) => a.workspace_id === ws && a.area === ar);
        if (!def) fail(`없는 영역입니다: ${ws}/${ar}`);
        if (!(ROLES as readonly string[]).includes(role)) fail("권한 단계가 올바르지 않습니다.");
        if (seen.has(ws + "/" + ar)) continue;
        seen.add(ws + "/" + ar);
        let centerIds: number[] | null = null;
        if (item.center_ids !== undefined && item.center_ids !== null && !Array.isArray(item.center_ids)) {
          fail("센터 목록 형식이 올바르지 않습니다.");
        }
        if (def!.uses_centers && Array.isArray(item.center_ids)) {
          centerIds = [...new Set((item.center_ids as unknown[]).map((x) => posInt(x, "센터 번호")))];
          for (const id of centerIds) {
            if (!cens.some((c) => c.id === id && c.workspace_id === ws)) fail("작업공간에 없는 센터입니다.");
            if (cens.some((c) => c.id === id && c.kind !== "current")) fail("과거 자료용 센터는 권한 범위로 고를 수 없습니다.");
          }
          if (centerIds.length === 0) fail("센터를 하나 이상 고르거나 '전체'로 두세요.");
        }
        rows.push({ workspace_id: ws, area: ar, role, center_ids: centerIds });
      }

      // 승인 원장 감소 가능 경로는 행 잠금(for update) 이전에 직렬화해 Write Skew·교착을 함께 차단
      if (!isOwner || status !== "approved") {
        await tx`select pg_advisory_xact_lock(hashtext('whub_owner_guard'))`;
      }
      // 계정 줄을 잠그고 읽는다: 두 창이 동시에 저장해도 차례로 처리돼, 뒤 저장은 앞 저장으로 바뀐 지문을 보고 거절된다
      const [before] = await tx`select name, status, is_owner from core.users where email = ${email} for update`;
      const name = strIn(rawName, 60, "이름은", before?.name);
      if (stamp !== undefined) {
        if (!stamp && before) fail(ALREADY, 409, USER_CHANGED);
        if (stamp && !before) fail("그사이 이 계정이 삭제되었습니다. 목록을 다시 불러오세요.", 409, USER_CHANGED);
        if (stamp && before) {
          const mems = await tx`select workspace_id, area, role, center_ids from core.memberships where email = ${email}`;
          if ((await userStamp(before as never, mems as unknown as MemRow[])) !== stamp) {
            fail("다른 창(또는 다른 분)이 이 계정을 먼저 바꿨습니다. 내가 바꾼 것은 저장하지 않았습니다. [다시 불러오기]를 누른 뒤 다시 고쳐 주세요.", 409, USER_CHANGED);
          }
        }
      }
      if (before?.is_owner && before.status === "approved" && (!isOwner || status !== "approved")) {
        const [{ n }] = await tx`select count(*)::int as n from core.users where is_owner and status = 'approved' and email <> ${email}`;
        if (n === 0) fail("원장 계정이 최소 1개는 있어야 합니다.");
      }
      if (stamp === "") {
        // 새 계정: 두 창에서 같은 이메일을 동시에 등록하면 먼저 들어간 것만 남기고 뒤는 거절(잠글 줄이 아직 없으므로 넣기로 가림)
        const [ins] = await tx`insert into core.users (email, name, is_owner, status) values (${email}, ${name}, ${isOwner}, ${status})
                               on conflict (email) do nothing returning email`;
        if (!ins) fail(ALREADY, 409, USER_CHANGED);
      } else {
        await tx`insert into core.users (email, name, is_owner, status) values (${email}, ${name}, ${isOwner}, ${status})
                 on conflict (email) do update set name = excluded.name, is_owner = excluded.is_owner, status = excluded.status`;
      }
      await tx`delete from core.memberships where email = ${email}`;
      for (const r of rows) {
        await tx`insert into core.memberships (email, workspace_id, area, role, center_ids)
                 values (${email}, ${r.workspace_id}, ${r.area}, ${r.role}, ${r.center_ids})`;
      }
      if (status !== "approved") await endSessions(tx, email, status === "blocked");
      const cname = (id: number) => cens.find((c) => c.id === id)?.name ?? String(id);
      await log(tx, me.email, before ? "사용자 변경" : "사용자 등록", {
        email, name, status: STATUS_KO[status], owner: isOwner,
        memberships: rows.map((r) => `${r.workspace_id}/${r.area}:${ROLE_KO[r.role]}${r.center_ids ? "@" + r.center_ids.map(cname).join("+") : ""}`),
      });
      return { ok: true };
    },
  }),

  defineAction({
    name: "userDelete", who: "owner",
    run: async ({ tx, body, me }) => {
      if (typeof body.email !== "string") fail("이메일 형식이 올바르지 않습니다.");
      const email = cleanEmail(body.email);
      const stamp = stampOpt(body.stamp);
      if (email === me.email) fail("자기 자신은 삭제할 수 없습니다.");
      // 승인 원장 삭제 경로는 행 잠금(for update) 이전에 직렬화해 Write Skew·교착을 함께 차단
      await tx`select pg_advisory_xact_lock(hashtext('whub_owner_guard'))`;
      // 편집 창을 연 뒤 다른 창이 이 계정을 바꿨으면(승인·권한 주기 등) 모르고 지우지 않는다(검수 R-13). stamp 없는 옛 화면은 예전처럼
      const [cur] = await tx`select name, status, is_owner from core.users where email = ${email} for update`;
      if (stamp && cur) {
        const mems = await tx`select workspace_id, area, role, center_ids from core.memberships where email = ${email}`;
        if ((await userStamp(cur as never, mems as unknown as MemRow[])) !== stamp) {
          fail("다른 창(또는 다른 분)이 이 계정을 먼저 바꿨습니다. 삭제하지 않았습니다. [다시 불러오기]를 누른 뒤 다시 확인해 주세요.", 409, USER_CHANGED);
        }
      }
      if (cur?.is_owner && cur.status === "approved") {
        const [{ n }] = await tx`select count(*)::int as n from core.users where is_owner and status = 'approved' and email <> ${email}`;
        if (n === 0) fail("원장 계정이 최소 1개는 있어야 합니다.");
      }
      const [u] = await tx`delete from core.users where email = ${email} returning name`;
      if (!u) fail("없는 계정입니다.", 404, "not_found");
      await log(tx, me.email, "사용자 삭제", { email, name: u.name });
      return { ok: true };
    },
  }),

  // 명부: 센터·학교·강사 -------------------------------------------------
  defineAction({
    name: "orgList", who: "owner",
    run: async ({ tx, body: b }) => {
      const ws = await needWs(tx, b.ws);
      const centers = await tx`select id::int as id, name, sort, active, kind from org.centers where workspace_id = ${ws} order by kind, sort, name`;
      const schools = await tx`select id::int as id, center_id::int as center_id, name, level, sort, active
                               from org.schools where workspace_id = ${ws} order by level, sort, name`;
      const staff = await tx`select id, name, ${staffTitleCol(tx, await ready0044(tx))}, email, phone, subjects, memo, active, center_id::int as center_id from org.staff where workspace_id = ${ws} order by active desc, name`;
      for (const c of centers) c.stamp = await centerStamp(c as never);
      for (const s of schools) s.stamp = await schoolStamp(s as never);
      for (const st of staff) st.stamp = await staffStamp(st as never);
      return { ok: true, centers, schools, staff };
    },
  }),

  defineAction({
    name: "centerSave", who: "owner",
    run: async ({ tx, body: b, me }) => {
      const ws = await needWs(tx, b.ws);
      const add = await orgAdd(tx, ws, "center", b, me.email), id = add.id === undefined || add.id === null ? null : posInt(add.id, "센터 번호"); if (add.again) return { ok: true, again: true };
      const rawName = strOpt(b.name, "센터 이름");
      const sort = sortInt(b.sort);
      const active = boolOpt(b.active, true, "사용 여부");
      const stamp = stampOpt(b.stamp);
      const [oldC] = id != null
        ? await tx`select id::int as id, name, sort, active, kind from org.centers where id = ${id} and workspace_id = ${ws} for update`
        : [];
      const name = strIn(rawName, 40, "센터 이름은", oldC?.name);
      if (!name) fail("센터 이름을 입력하세요.");
      if (id != null && stamp !== undefined) {
        if (!oldC) fail("그사이 이 센터가 삭제되었습니다. 목록을 다시 불러오세요.", 409, "conflict");
        if ((await centerStamp(oldC as never)) !== stamp) {
          fail("다른 창(또는 다른 분)이 이 센터를 먼저 바꿨습니다. 내가 바꾼 것은 저장하지 않았습니다. 다시 불러온 뒤 고쳐 주세요.", 409, "conflict");
        }
      }
      try {
        if (id != null) {
          const [r] = await tx`update org.centers set name = ${name}, sort = ${sort}, active = ${active}
                               where id = ${id} and workspace_id = ${ws} returning id`;
          if (!r) fail("없는 센터입니다.", 404, "not_found"); await add.keep(id);
        } else {
          const [r] = await tx`insert into org.centers (workspace_id, name, sort, active) values (${ws}, ${name}, ${sort}, ${active}) returning id`; await add.keep(r.id);
        }
      } catch (e) {
        // 0021: 이름·옛 이름(aliases)이 다른 센터와 겹치면 centers_alias_clash, 옛 이름이 30개를 넘으면 centers_aliases_check
        const c = (e as { constraint_name?: string; detail?: string }).constraint_name;
        if (c === "centers_alias_clash") fail(`${eun(`'${name}'`)} 다른 센터(${(e as { detail?: string }).detail ?? ""})의 이름이나 옛 이름으로 쓰이고 있습니다. 한 글자는 한 센터만 가리켜야 합니다.`);
        if (c === "centers_aliases_check") fail("이 센터의 옛 이름이 너무 많습니다(30개까지). 관리자에게 옛 이름 정리를 요청하세요.");
        dup(e, "같은 이름의 센터가 이미 있습니다.");
      }
      await log(tx, me.email, "센터 변경", { name, active }, ws);
      return { ok: true };
    },
  }),

  defineAction({
    name: "schoolSave", who: "owner",
    run: async ({ tx, body: b, me }) => {
      const ws = await needWs(tx, b.ws);
      const add = await orgAdd(tx, ws, "school", b, me.email), id = add.id === undefined || add.id === null ? null : posInt(add.id, "학교 번호"); if (add.again) return { ok: true, again: true };
      if (typeof b.level !== "string" || !["초", "중", "고"].includes(b.level)) return fail("학교급은 초·중·고 중 하나입니다.");
      const level: string = b.level;
      const centerId = optPosInt(b.center_id, "센터 번호");
      const rawName = strOpt(b.name, "학교 이름");
      const sort = sortInt(b.sort);
      const active = boolOpt(b.active, true, "사용 여부");
      const stamp = stampOpt(b.stamp);
      // 학교 줄을 먼저 잠근다(for update): 내신 줄 넣기·학교 바꾸기(학교 줄 for share)와 겹치면 차례로 처리돼, 아래 '내신 줄 수' 검사가 그사이 들어온 줄을 놓치지 않는다(검수 L-2)
      const [old] = id != null
        ? await tx`select id::int as id, center_id::int as center_id, name, level, sort, active from org.schools where id = ${id} and workspace_id = ${ws} for update`
        : [];
      const name = strIn(rawName, 40, "학교 이름은", old?.name);
      if (!name) fail("학교 이름을 입력하세요.");
      if (id != null && stamp !== undefined) {
        if (!old) fail("그사이 이 학교가 삭제되었습니다. 목록을 다시 불러오세요.", 409, "conflict");
        if ((await schoolStamp(old as never)) !== stamp) {
          fail("다른 창(또는 다른 분)이 이 학교를 먼저 바꿨습니다. 내가 바꾼 것은 저장하지 않았습니다. 다시 불러온 뒤 고쳐 주세요.", 409, "conflict");
        }
      }
      await schoolCenter(tx, ws, name, centerId, old as never);
      // 내신 줄이 있는 학교는 센터·학교급을 바꾸지 못한다(내신 줄의 센터·학년과 어긋남, 작업 카드 5-B). 0014 전 DB 에서는 내신 줄이 없으므로 묻지 않는다.
      if (old && (old.center_id !== centerId || old.level !== level) && (await naesinReady(tx))) {
        const [n] = await tx`select count(*)::int as n from assess.attempts where school_id = ${id} and kind = 'naesin'`;
        if (n.n > 0) fail(`이 학교에 내신 성적 ${n.n}줄이 있어 센터·학교급을 바꿀 수 없습니다. 이름·순서·사용 여부만 바꿀 수 있습니다.`, 409, "conflict");
      }
      try {
        if (id != null) {
          const [r] = await tx`update org.schools set name = ${name}, level = ${level}, center_id = ${centerId}, sort = ${sort}, active = ${active}
                               where id = ${id} and workspace_id = ${ws} returning id`;
          if (!r) fail("없는 학교입니다.", 404, "not_found"); await add.keep(id);
        } else {
          const [r] = await tx`insert into org.schools (workspace_id, center_id, name, level, sort, active)
                   values (${ws}, ${centerId}, ${name}, ${level}, ${sort}, ${active}) returning id`; await add.keep(r.id);
        }
      } catch (e) { dup(e, "같은 센터에 같은 이름의 학교가 이미 있습니다."); }
      await log(tx, me.email, "학교 변경", { name, level, active, ...(await renameKids(tx, ws, me.email, b.id == null ? undefined : old as never, name, b)) }, ws); // 이름을 바꾸면 그 이름으로 적힌 학생도(한 번 묻고)
      return { ok: true };
    },
  }),

  defineAction({
    name: "staffSave", who: "owner",
    run: async ({ tx, body: b, me }) => {
      const ws = await needWs(tx, b.ws);
      const add = await orgAdd(tx, ws, "staff", b, me.email), id = add.id === undefined || add.id === null ? null : uuidIn(add.id, "선생님 번호"); if (add.again) return { ok: true, again: true };
      const rawName = strOpt(b.name, "선생님 이름");
      const rawEm = strOpt(b.email, "이메일");
      const rawPhone = strOpt(b.phone, "연락처");
      const rawMemo = strOpt(b.memo, "메모"), rawTitle = strOpt(b.title, "직함"); // 직함(0044, 항목 175)
      const t44 = await ready0044(tx); // 0044 없는 DB 면 직함은 읽지도 쓰지도 않음
      const active = boolOpt(b.active, true, "사용 여부");
      const centerId = optPosInt(b.center_id, "센터 번호");
      const stamp = stampOpt(b.stamp);
      if (b.subjects !== undefined && b.subjects !== null && !Array.isArray(b.subjects)) {
        fail("과목 목록 형식이 올바르지 않습니다.");
      }
      const rawSubs = Array.isArray(b.subjects) ? b.subjects : [];
      for (const s of rawSubs) if (typeof s !== "string") fail("과목 이름 형식이 올바르지 않습니다.");
      const em = rawEm && rawEm.trim() ? cleanEmail(rawEm) : null;
      // core.users → org.staff 순으로 잠가(userDelete 와 동일 순서) 동시 중복 연결 직렬화·교착 방지
      const [userRow] = em ? await tx`select email from core.users where email = ${em} for update` : [];
      const [old] = id != null
        ? await tx`select id, name, ${staffTitleCol(tx, await ready0044(tx))}, email, phone, subjects, memo, active, center_id::int as center_id from org.staff where id = ${id} and workspace_id = ${ws} for update`
        : [];
      const name = strIn(rawName, 40, "선생님 이름은", old?.name);
      if (!name) fail("이름을 입력하세요.");
      // 예전에 들어간 긴 과목·과목 수·메모는 그대로 두면 받아 준다(검수 R-4)
      const oldSubs: string[] = Array.isArray(old?.subjects) ? old.subjects : [];
      const subjects = (rawSubs as string[]).map((s) => strIn(s, 20, "과목 이름은", oldSubs.includes(s.trim()) ? s.trim() : null)).filter(Boolean);
      if (subjects.length > 10 && subjects.length > oldSubs.length) fail(`과목은 10개까지입니다(지금 ${subjects.length}개). 줄여서 다시 저장해 주세요.`);
      const memo = strIn(rawMemo, 500, "메모는", old?.memo), title = rawTitle === undefined ? String(old?.title ?? "") : strIn(rawTitle, 20, "직함은", old?.title); // 안 보내면 그대로(옛 화면)
      const phone = phoneIn(strIn(rawPhone, 30, "연락처는", old?.phone), old?.phone); // 원본 formatPhone(바뀐 때만, lib/contact.ts). 30자를 넘으면 자르지 않고 거절(검수 R-10)
      if (id != null && stamp !== undefined) {
        if (!old) fail("그사이 이 선생님이 삭제되었습니다. 목록을 다시 불러오세요.", 409, "conflict");
        if ((await staffStamp(old as never)) !== stamp) {
          fail("다른 창(또는 다른 분)이 이 선생님을 먼저 바꿨습니다. 내가 바꾼 것은 저장하지 않았습니다. 다시 불러온 뒤 고쳐 주세요.", 409, "conflict");
        }
      }
      if (em) {
        if (!userRow) fail("등록된 계정의 이메일만 연결할 수 있습니다. 먼저 사용자에 등록하세요.");
        const [taken] = id != null
          ? await tx`select name from org.staff where workspace_id = ${ws} and email = ${em} and id <> ${id} limit 1`
          : await tx`select name from org.staff where workspace_id = ${ws} and email = ${em} limit 1`;
        if (taken) fail(`이미 ${taken.name} 선생님에 연결된 계정입니다.`);
      }
      await usableCenter(tx, ws, centerId, old?.center_id ?? null);
      try {
        if (id != null) {
          const [r] = await tx`update org.staff set name = ${name}, email = ${em}, phone = ${phone}, subjects = ${subjects},
                                 memo = ${memo}, ${t44 ? tx`title = ${title},` : tx``} active = ${active}, center_id = ${centerId}, updated_at = now()
                               where id = ${id} and workspace_id = ${ws} returning id`;
          if (!r) fail("없는 선생님입니다.", 404, "not_found"); await add.keep(id);
        } else {
          const [r] = await tx`insert into org.staff (workspace_id, name, email, phone, subjects, memo, ${t44 ? tx`title,` : tx``} active, center_id)
                     values (${ws}, ${name}, ${em}, ${phone}, ${subjects}, ${memo}, ${t44 ? tx`${title},` : tx``} ${active}, ${centerId}) returning id`; await add.keep(r.id);
        }
      } catch (e) {
        // 0028: 한 계정은 한 강사에만(위에서 먼저 찾지만, 두 분이 같은 순간에 같은 계정을 연결하면 DB 가 막는다)
        if ((e as { constraint_name?: string }).constraint_name === "staff_email_uq") fail("그사이 다른 선생님에 이 계정이 연결되었습니다. 목록을 다시 불러와 확인해 주세요.", 409, "conflict");
        dup(e, "같은 이름의 선생님이 이미 있습니다.");
      }
      await log(tx, me.email, "강사 변경", { name, active, center_id: centerId }, ws);
      return { ok: true };
    },
  }),

  defineAction({
    name: "logList", who: "owner",
    run: async ({ tx, body: b }) => {
      const q = str(strOpt(b.q, "검색어"), 60);
      const act = str(strOpt(b.filter_action, "기록 종류"), 30);
      const beforeId = b.before_id === undefined || b.before_id === null ? null : posInt(b.before_id, "이전 기록 번호");
      const limit = b.limit === undefined || b.limit === null ? (beforeId != null ? 100 : 500) : posInt(b.limit, "조회 개수", 500);
      const wsFilter = b.workspace_id === undefined || b.workspace_id === null || b.workspace_id === ""
        ? ""
        : await needWs(tx, b.workspace_id);
      const fromDate = ymdOpt(b.from_date, "시작 날짜");
      const toDate = ymdOpt(b.to_date, "끝 날짜");
      const terms = termsOpt(b.terms);
      const withActions = boolOpt(b.with_actions, true, "종류 목록 여부");
      const rawTerms = [...new Set([...(q ? [q] : []), ...terms])];
      const ids = q ? await idsNamed(tx, q) : [];
      const likes = [...rawTerms, ...ids].map(escLike);
      const fetched = await tx`
        select l.id::int as id, l.at, l.email, coalesce(u.name, '') as name, l.workspace_id, l.area, l.action, l.detail
        from core.audit_log l
        left join core.users u on u.email = l.email
        ${beforeId != null ? tx`left join (select at, id from core.audit_log where id = ${beforeId}) cur on true` : tx``}
        where (l.action <> ${AI_CALL} or ${act} = ${AI_CALL}) and (${act} = '' or l.action = any(${act ? actionNames(act) : [""]}))
          and (${wsFilter} = '' or l.workspace_id = ${wsFilter})
          ${fromDate != null ? tx`and l.at >= (${fromDate}::date::timestamp at time zone 'Asia/Seoul')` : tx``}
          ${toDate != null ? tx`and l.at < ((${toDate}::date + 1)::timestamp at time zone 'Asia/Seoul')` : tx``}
          ${likes.length > 0 ? tx`and (l.email ilike any (${likes}) or u.name ilike any (${likes}) or l.detail::text ilike any (${likes}))` : tx``}
          ${beforeId != null ? tx`and ((cur.id is not null and (l.at, l.id) < (cur.at, cur.id)) or (cur.id is null and l.id < ${beforeId}))` : tx``}
        order by l.at desc, l.id desc
        limit ${limit + 1}`;
      const has_more = fetched.length > limit;
      // 옛 이름으로 쌓인 기록은 지금 이름으로 보인다(lib/action_names.ts)
      const rows = (has_more ? fetched.slice(0, limit) : fetched).map((r) => ({ ...r, action: actionName(r.action), detail: areaDetail(r.action, r.detail) }));
      const actions = withActions ? [...new Set((await tx`select distinct action from core.audit_log where action <> ${AI_CALL} order by 1`).map((a) => actionName(a.action)))] : [];
      return { ok: true, rows, actions, has_more, names: await namesIn(tx, rows) };
    },
  }),
];
