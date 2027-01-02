// 입시 › 모의면접 일정 — 입력 권한 이상 전용(학생 링크 없음). 7단계 PR 7-A-2(문서 58, 54번 E-16~E-18) · 항목 170 3단계(작업공간 A 열기).
//   작업공간 B(외고·국제고) = 지금까지 그대로(구분 '' 하나). 작업공간 A(영재학교·과학고) = 탭 구분 kind: 'gifted' 영재학교 · '' 과학고(0041, 항목 170 짜임 문서 3·4절).
//     A 의 탭 학생 = 그 학년도 입시 등록 학생 중 영재학교 탭은 영재학교 지원(profiles.gifted_school), 과학고 탭은 과학고 지원학교(targets)가 있는 학생,
//     둘 다 없는 학생은 두 탭 모두에 학교 미정(undecided, 총괄 결정). 실제 면접일 대조 학교 = 탭의 학교.
//     차수 자동·확인 필요는 같은 구분의 날짜 칸끼리만 센다(영재학교 1차 뒤 과학고 칸이 2차가 되지 않게).
//   원본(옛 외고 저장소 mock_iv.js): 날짜(구분·시작·끝·칸 길이·휴식 칸·면접관) → 칸(시각 × 면접관 = 학생 한 명, 1차/2차) · 학교별 실제 면접일 글자.
//   계산(칸 시각 slotTimes · 확인 필요 computeWarnings · 차수 autoRound)은 lib/admission_foreign.ts 한 곳(원본 대조 차이 0 — 7-A-1).
//   규칙:
//   - 칸 길이 20/30분, 끝 시각을 넘는 칸은 만들지 않음(원본 ec4ff04). 휴식 칸·면접관은 그 날짜의 칸 시각·면접관 이름 안에서만.
//   - 날짜 고치기: 학생이 든 칸이 사라지게 되면(시각이 칸 밖·휴식 칸이 됨·면접관 이름이 빠짐) 거절. 날짜 지우기는 칸도 함께 지움(원본과 같음 — 화면이 확인).
//   - 칸에 학생 넣기: 그 작업공간의 외고 입시 등록 학생만(PR #120 검수 N-3 ②: 다른 작업공간 학생 번호는 404 — 칸 표는 학생 작업공간을 모르므로 서버가 막는다).
//     차수는 다른 칸 기준 자동(1차만 있으면 2차). round(1 · 2)를 보내면 그 차수로 — 같은 학생이 든 칸에 보내면 차수만 바꾼다(원본 mock_iv.js 445 '바꿀 수 있음'). 같은 칸에 두 사람이 동시에 넣으면 한 사람만(칸 하나 = 학생 한 명, DB UNIQUE) — 나머지는 409.
//     칸을 바꿀 때는 화면이 본 그 칸의 번호·ver 를 같이 보낸다(다르면 409). 빈 칸에 넣을 때 이미 누가 있으면 409.
//   - 센터가 정해진 계정: 다른 센터 학생이 든 칸은 비우기·바꾸기·그 칸이 있는 날짜 지우기 모두 403(항목 116 검수). 날짜 고치기는 학생 든 칸을
//     없애지 못하고(위, 409) 칸의 학생을 바꾸지 않으므로 그대로 둔다. 차수는 넣는 그 학생 것만 센다(다른 학생 칸을 고치지 않음).
//   - 날짜·칸 동시 수정은 ver(다르면 409). 확인 필요 5가지·숨긴 학생 '이름 + 숨김'(E-18)은 보기에서 서버가 만들어 보낸다.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { defineAction } from "../../lib/registry.ts";
import { sameVer, yearOk } from "../../lib/scope.ts";
import { fail, str } from "../../lib/util.ts";
import { seenRows } from "../../lib/seen.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import { admStudent, AREA, centerIds, isForeign, trackOfWs } from "../../lib/admission_scope.ts";
import { liveStudents } from "../../lib/student_live.ts";
import { mustManage } from "../../lib/admission_work.ts";
import { autoRound, computeWarnings, type MockDay, type MockSlot, slotTimes, toMin } from "../../lib/admission_foreign.ts";
import { josa } from "../../lib/josa.ts";
import { tagsFor } from "../../lib/same_tag.ts";

type Kind = "" | "gifted";
/** 탭 구분: 빈 값·'sci' = 과학고(작업공간 B 는 이것 하나), 'gifted' = 영재학교(작업공간 A 만) */
function kindIn(ws: string, v: unknown): Kind {
  const k = v == null || v === "" || v === "sci" ? "" : String(v);
  if (k !== "" && k !== "gifted") fail("구분은 영재학교(gifted) 또는 과학고(sci)입니다.");
  if (k === "gifted" && isForeign(ws)) fail("외고·국제고 입시에는 영재학교 구분이 없습니다.");
  return k as Kind;
}
const TRACK_KO = { sci: "영재학교·과학고", foreign: "외고·국제고" } as const;
const TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const CONFLICT = "그사이 다른 분이 먼저 고쳤습니다. 다시 불러온 뒤 해 주세요.";
const yearIn = (v: unknown): number => {
  const y = Number(v);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) fail("입시 학년도를 확인하세요(예: 2027).");
  return y;
};
const idIn = (v: unknown, what: string): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) fail(`${josa(what, "을")} 고르세요.`);
  return n;
};
type DayIn = { school_year: number; day_date: string; category: string; start_time: string; end_time: string; slot_minutes: 20 | 30; breaks: string[]; interviewers: string[] };
/** 날짜 칸 확인: 날짜(YYYY-MM-DD), 시각 HH:MM(시작 < 끝, 칸 하나 이상), 칸 길이 20/30, 휴식 칸은 칸 시각 중에서, 면접관 1~20명(1~40자, 겹치지 않음) */
function dayIn(b: Record<string, unknown>): DayIn {
  const day_date = str(b.day_date, 10);
  const t = Date.parse(day_date + "T00:00:00Z");
  // 2028-02-30 같은 없는 날은 다음 달로 넘어가므로 달력 날짜가 그대로인지 다시 본다(검수 L-2)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day_date) || isNaN(t) || new Date(t).toISOString().slice(0, 10) !== day_date) fail("날짜를 고르세요.");
  yearOk(day_date);
  const start_time = str(b.start_time, 5), end_time = str(b.end_time, 5);
  if (!TIME_RE.test(start_time) || !TIME_RE.test(end_time)) fail("시작·끝 시각을 HH:MM 으로 넣으세요.");
  if (toMin(start_time) >= toMin(end_time)) fail("끝 시각은 시작 시각보다 뒤여야 합니다.");
  const slot_minutes = Number(b.slot_minutes) === 30 ? 30 : Number(b.slot_minutes) === 20 ? 20 : fail("한 명에 몇 분은 20분 또는 30분입니다.");
  const times = slotTimes({ start_time, end_time, slot_minutes });
  if (!times.length) fail("시작부터 끝까지 칸이 하나도 들어가지 않습니다. 시각이나 한 명에 몇 분인지를 바꾸세요.");
  const breaks = [...new Set((Array.isArray(b.breaks) ? b.breaks : []).map((x) => String(x)))];
  for (const x of breaks) if (!times.includes(x)) fail(`쉬는 시간(${x})이 이 날짜의 면접 시각이 아닙니다.`);
  const list = (Array.isArray(b.interviewers) ? b.interviewers : []).map((x) => String(x ?? "").replace(/\s+/g, " ").trim());
  if (!list.length || list.length > 20) fail("면접관을 1~20명 넣으세요.");
  if (list.some((x) => !x || x.length > 40)) fail("면접관 이름은 1~40자로 넣으세요.");
  if (new Set(list).size !== list.length) fail("면접관 이름이 겹칩니다.");
  const category = str(b.category, 100);
  if (category.length > 20) fail("구분은 20자까지입니다.");
  return { school_year: yearIn(b.school_year), day_date, category, start_time, end_time, slot_minutes, breaks: breaks.sort(), interviewers: list };
}
/** 날짜 한 줄. lock: update = 날짜 고치기·지우기, share = 칸 넣기(날짜 고치기와 차례로 — 칸 확인 뒤 날짜가 바뀌는 일을 막음, 검수 M-2) */
async function dayOf(tx: Tx, ws: string, id: unknown, lock: "" | "update" | "share" = "") {
  const [d] = await tx`select id::int as id, school_year, kind, to_char(day_date, 'YYYY-MM-DD') as day_date, category, start_time, end_time, slot_minutes, breaks, interviewers, ver
    from admission.mock_interview_days where id = ${idIn(id, "날짜")} and workspace_id = ${ws} ${lock === "update" ? tx`for update` : lock === "share" ? tx`for share` : tx``}`;
  if (!d) fail("없는 날짜입니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return d;
}
/** 센터가 정해진 계정은 다른 센터 학생이 든 칸을 비우거나 바꾸거나 날짜와 함께 지울 수 없다(항목 116 검수 — 넣는 학생만 보던 빈틈) */
const OTHER_CENTER = "다른 센터 학생이 든 칸은 그 센터 담당 선생님만 바꿀 수 있습니다.";
/** 날짜 하나(day) 또는 칸 하나(slot)에서 맡은 센터 밖 학생이 든 칸 수. 전체 센터 계정은 늘 0. 센터 없는 학생도 밖(admStudent 와 같은 기준) */
async function otherCenterSlots(tx: Tx, access: AreaAccess, at: { day: number } | { slot: number }): Promise<number> {
  const ids = centerIds(access);
  if (ids === null) return 0;
  const [r] = await tx`select count(*)::int as n from admission.mock_interview_slots x join people.students s on s.id = x.student_id
    where ${"day" in at ? tx`x.day_id = ${at.day}` : tx`x.id = ${at.slot}`} and (s.center_id is null or not (s.center_id = any(${ids}::int[])))`;
  return r.n as number;
}

export default [
  defineAction({
    // 한 학년도 일정 전체: 날짜·칸(학생 이름·숨김)·학교별 실제 면접일·고를 수 있는 학생·확인 필요 목록과 노란 칸
    name: "admMockGet", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, access }) => {
      const track = trackOfWs(ws), kind = kindIn(ws, b.kind);
      const year = yearIn(b.school_year), ids = centerIds(access!);
      const days = await tx`select id::int as id, school_year, kind, to_char(day_date, 'YYYY-MM-DD') as day_date, category, start_time, end_time, slot_minutes, breaks, interviewers, ver
        from admission.mock_interview_days where workspace_id = ${ws} and school_year = ${year} and kind = ${kind} order by day_date, start_time, id`;
      const slots = await tx`select x.id::int as id, x.day_id::int as day_id, x.slot_time, x.interviewer, x.student_id::text as student_id, x.round, x.ver
        from admission.mock_interview_slots x join admission.mock_interview_days d on d.id = x.day_id
        where x.workspace_id = ${ws} and d.school_year = ${year} and d.kind = ${kind} order by x.day_id, x.slot_time, x.interviewer`;
      // 학생: 그 학년도 입시 등록 학생(끝낸 등록·보관 학생 = 숨김, E-18) + 이 구분 칸에 든 학생. 맡은 센터 밖 학생은 이름을 보내지 않는다
      //   작업공간 A 는 탭의 학교를 지원한 학생 + 학교 미정 학생(영재학교·과학고 둘 다 없음)만
      //   칸에 든 학생은 등록 학년도를 바꿨어도 넣는다(숨김으로) — '(알 수 없는 학생)'으로 보이지 않게(검수 L-1)
      const stu = await tx`select s.id::text as id, s.name, s.name_no, s.center_id::int as center_id, s.school_name, coalesce((select c.name from org.centers c where c.id = s.center_id), '') as center,
          (s.status <> 'active' or not coalesce(bool_or(t.status = 'active'), false)) as hidden,
          coalesce((select x.school_name from admission.targets x join people.student_tracks tt on tt.id = x.track_id
            where tt.student_id = s.id and tt.track = ${track} order by (tt.school_year = ${year}) desc, tt.id desc, x.sort, x.id limit 1), '') as target_school,
          coalesce((select p.gifted_school from admission.profiles p join people.student_tracks tt on tt.id = p.track_id
            where tt.student_id = s.id and tt.track = ${track} and p.gifted_school <> '' order by (tt.school_year = ${year}) desc, tt.id desc limit 1), '') as gifted_school,
          bool_or(t.id is not null and coalesce(pw.work_manage, true)) as reg, coalesce(bool_or(pw.is_reference), false) as ref
        from people.students s left join people.student_tracks t on t.student_id = s.id and t.track = ${track} and t.school_year = ${year}
          left join admission.profiles pw on pw.track_id = t.id
        where s.workspace_id = ${ws} and (t.id is not null or s.id in (select x.student_id from admission.mock_interview_slots x
          join admission.mock_interview_days d on d.id = x.day_id where x.workspace_id = ${ws} and d.school_year = ${year} and d.kind = ${kind}))
        group by s.id order by s.name, s.name_no`;
      const inSlot = new Set(slots.map((x) => x.student_id as string));
      // 생기부 진단만 하는 학생(work_manage 끔, A 만)은 reg 가 거짓이라 이미 칸에 든 때만 나온다(다른 면접 화면과 같게, 총괄 12-25)
      // 작업공간 B 는 지금처럼 모두. A 는 탭 학교 지원 학생 + 학교 미정(두 탭 모두) + 이 구분 칸에 든 학생. 탭 학교 = 실제 면접일 대조 학교
      const pick = (s: Record<string, unknown>): Record<string, unknown> => isForeign(ws) ? { ...s, undecided: false }
        : { ...s, target_school: kind === "gifted" ? s.gifted_school : s.target_school, undecided: !s.gifted_school && !s.target_school };
      const stuIn = stu.map(pick).filter((s) => isForeign(ws) || inSlot.has(s.id as string) || (s.reg && (s.undecided || s.target_school)));
      const see = (c: number | null) => ids === null || (c !== null && ids.includes(c));
      // 이름 · 동명 번호가 같은 학생이 둘이면 고르는 칸과 '확인 필요' 글에서 가릴 수 없었다 — 그때만 현재 학교 · 센터를 붙인다
      const seenIn = stuIn.filter((s) => see(s.center_id as number | null)), key = (s: Record<string, unknown>) => `${s.name}|${s.name_no}`;
      const tags = await tagsFor(tx, seenIn, "id"); // 화면은 이 글을 쓴다. 아래 who 는 옛 화면이 쓰던 것(서버를 먼저 배포하는 동안)
      const twin = (s: Record<string, unknown>) => seenIn.filter((o) => key(o) === key(s)).length > 1;
      const whoOf = (s: Record<string, unknown>) => (twin(s) ? [s.school_name, s.center].filter(Boolean).join(" · ") : "");
      const students = stuIn.map((s) => see(s.center_id as number | null)
        ? { id: s.id, name: s.name, name_no: s.name_no, same_tag: tags[s.id as string] ?? "", hidden: s.hidden, target_school: s.target_school, ...(isForeign(ws) && s.ref ? { ref: true } : {}), ...(whoOf(s) ? { who: whoOf(s) } : {}), ...(isForeign(ws) ? {} : { undecided: s.undecided }) }
        : { id: s.id, name: "", name_no: 0, hidden: s.hidden, target_school: "", other_center: true });
      const by = new Map(students.map((s) => [s.id as string, s]));
      const all = await tx`select school_name, actual_date, ver from admission.mock_interview_schools where workspace_id = ${ws} and school_year = ${year} order by school_name`;
      const actual = new Map(all.map((r) => [r.school_name as string, r.actual_date as string]));
      // 작업공간 A 실제 면접일 표는 탭의 학교만(총괄 msg_dae8b0cd3cc4 (마)): 학교 구분은 이미 있는 자료로 — 영재학교 = 입시 정보의 영재학교(profiles.gifted_school),
      //   과학고 = 지원학교(targets). 다른 탭 학교로만 알려진 줄을 뺀다(어느 쪽에도 없는 이름은 두 탭 모두 — 저장한 날짜가 사라져 보이지 않게)
      const schools = isForeign(ws) ? all : await (async () => {
        const kn = await tx`select distinct p.gifted_school as n, true as g from admission.profiles p join people.student_tracks t on t.id = p.track_id join people.students s on s.id = t.student_id
            where s.workspace_id = ${ws} and t.track = ${track} and p.gifted_school <> ''
          union select distinct x.school_name, false from admission.targets x join people.student_tracks t on t.id = x.track_id join people.students s on s.id = t.student_id
            where s.workspace_id = ${ws} and t.track = ${track}`;
        const mine = new Set(kn.filter((r) => r.g === (kind === "gifted")).map((r) => r.n as string)), other = new Set(kn.filter((r) => r.g !== (kind === "gifted")).map((r) => r.n as string));
        return all.filter((r) => mine.has(r.school_name as string) || !other.has(r.school_name as string));
      })();
      const w = computeWarnings(days as unknown as MockDay[], slots as unknown as MockSlot[],
        (id) => { const s = by.get(id); return s && s.name ? { name: `${s.name}${"who" in s && s.who ? ` (${s.who})` : ""}${s.hidden ? " (숨김)" : ""}`, target_school: String(s.target_school) } : null; }, (sc) => actual.get(sc) ?? "");
      const targets = [...new Set(students.map((s) => s.target_school).filter(Boolean))].sort();
      return {
        ok: true, school_year: year, kind,
        days: days.map((d) => ({ ...d, times: slotTimes(d as never) })), slots, students, schools, school_names: targets,
        warnings: w.list, warn_cells: Object.keys(w.cells).map(Number),
      };
    },
  }),

  defineAction({
    // 날짜 만들기(id 없음)·고치기(id + ver). 고칠 때 학생이 든 칸이 사라지면 거절
    name: "admMockDaySave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b }) => {
      trackOfWs(ws);
      const v = dayIn(b);
      // 다시 보내기(항목 128): 같은 화면 열쇠로 앞서 만든 날짜가 있으면 또 만들지 않고 그 날짜를 알려 준다. 답을 못 받고 값을 고쳐 보냈으면(fix) 그 날짜를 아래 고치기 길로 고친다
      const rs = b.id == null || b.id === "" ? await resendOf(tx, ws, "admMockDaySave", b.client_key, me.email, b.was_keys) : null;
      const [sent] = rs?.had ? await tx`select id::int as id, ver from admission.mock_interview_days where id = ${Number(rs.had)} and workspace_id = ${ws} for update` : [];
      if (rs && sent && !rs.fix) return { ok: true, id: sent.id, ver: sent.ver, again: true };
      if (rs && sent) sameAsSent(sent.ver, rs);
      if (rs && !sent) { // 앞서 만든 날짜가 그사이 지워졌으면 404 로 막지 않고 새로 만든다 — keep 이 열쇠를 새 번호로 덮는다(#168 확인 검수 N5)
        const [r] = await tx`insert into admission.mock_interview_days (workspace_id, school_year, kind, day_date, category, start_time, end_time, slot_minutes, breaks, interviewers, created_by, updated_by)
          values (${ws}, ${v.school_year}, ${kindIn(ws, b.kind)}, ${v.day_date}, ${v.category}, ${v.start_time}, ${v.end_time}, ${v.slot_minutes}, ${v.breaks}, ${v.interviewers}, ${me.email}, ${me.email})
          returning id::int as id, ver`;
        await rs.keep(r.id as number, r.ver as number);
        await log(tx, me.email, "모의면접 날짜 만들기", { id: r.id, school_year: v.school_year, kind: kindIn(ws, b.kind), day_date: v.day_date }, ws, AREA);
        return { ok: true, id: r.id, ver: r.ver };
      }
      const d = await dayOf(tx, ws, sent ? sent.id : b.id, "update");
      if (!sent) sameVer(d.ver, b.ver);
      if (d.school_year !== v.school_year) fail("날짜의 입시 학년도는 바꿀 수 없습니다. 새 날짜를 만드세요.");
      if ("kind" in b && kindIn(ws, b.kind) !== d.kind) fail("날짜의 구분(영재학교·과학고)은 바꿀 수 없습니다. 새 날짜를 만드세요.");
      const times = new Set(slotTimes(v)), brk = new Set(v.breaks), who = new Set(v.interviewers);
      const used = await tx`select slot_time, interviewer from admission.mock_interview_slots where day_id = ${d.id} for update`;
      const lost = used.filter((x) => !times.has(x.slot_time) || brk.has(x.slot_time) || !who.has(x.interviewer));
      if (lost.length) fail(`학생이 든 칸 ${lost.length}개가 없어지게 됩니다(${lost.slice(0, 3).map((x) => `${x.slot_time} ${x.interviewer}`).join(", ")}${lost.length > 3 ? " 등" : ""}). 그 칸의 학생을 먼저 빼거나 옮기세요.`, 409, "slots_in_use");
      const [r] = await tx`update admission.mock_interview_days set day_date = ${v.day_date}, category = ${v.category}, start_time = ${v.start_time}, end_time = ${v.end_time},
          slot_minutes = ${v.slot_minutes}, breaks = ${v.breaks}, interviewers = ${v.interviewers}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
        where id = ${d.id} returning ver`;
      await rs?.keep(d.id as number, r.ver as number);
      await log(tx, me.email, "모의면접 날짜 고치기", { id: d.id, day_date: v.day_date }, ws, AREA);
      return { ok: true, id: d.id, ver: r.ver };
    },
  }),

  defineAction({
    // 날짜 지우기(ver 확인). 그 날짜의 칸도 함께 지워짐(원본과 같음) — 지운 칸 수를 돌려줌
    name: "admMockDayDelete", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      trackOfWs(ws);
      const d = await dayOf(tx, ws, b.id, "update");
      sameVer(d.ver, b.ver);
      const other = await otherCenterSlots(tx, access!, { day: d.id });
      if (other) fail(`이 날짜에 다른 센터 학생이 든 칸이 ${other}개 있어 삭제할 수 없습니다. ${OTHER_CENTER}`, 403, "other_center");
      // 화면이 본 칸들(slots: [{ id, ver }] — 있으면 견줌): 칸 배정은 날짜의 판을 올리지 않아, 묻는 사이 배정한 학생이 말없이 함께 지워졌다
      const cur = await tx`select id::int as id, ver from admission.mock_interview_slots where day_id = ${d.id}`;
      seenRows(cur as unknown as { id: number; ver: number }[], b.slots, "그사이 다른 분이 이 날짜의 학생 배정을 바꿔 삭제하지 않았습니다.");
      await tx`delete from admission.mock_interview_days where id = ${d.id}`;
      await log(tx, me.email, "모의면접 날짜 지우기", { id: d.id, day_date: d.day_date, slots: cur.length }, ws, AREA);
      return { ok: true, slots_removed: cur.length };
    },
  }),

  defineAction({
    // 칸에 학생 넣기·바꾸기·빼기(student_id 빈 값). round = 고른 차수(1 · 2, 없으면 자동). 칸이 이미 있으면 slot_id·ver 를 보내야 한다(화면이 본 칸과 다르면 409)
    name: "admMockSlotSave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const track = trackOfWs(ws);
      const d = await dayOf(tx, ws, b.day_id, "share");
      const time = str(b.slot_time, 5), who = str(b.interviewer, 40);
      if (!slotTimes(d as never).includes(time) || (d.breaks as string[]).includes(time)) fail("이 날짜에 없는 시각이거나 쉬는 시간입니다.");
      if (!(d.interviewers as string[]).includes(who)) fail("이 날짜의 면접관이 아닙니다.");
      const [cur] = await tx`select id::int as id, ver, student_id::text as student_id, round from admission.mock_interview_slots
        where day_id = ${d.id} and slot_time = ${time} and interviewer = ${who} for update`;
      const picked = b.round == null || b.round === "" ? null : Number(b.round);
      if (picked !== null && picked !== 1 && picked !== 2) fail("차수는 1차 또는 2차입니다.");
      const sentId = b.slot_id == null || b.slot_id === "" ? null : Number(b.slot_id);
      if ((cur?.id ?? null) !== sentId) fail(CONFLICT, 409, "conflict");
      if (cur) sameVer(cur.ver, b.ver);
      // 이미 든 학생이 맡은 센터 밖이면 비우기·바꾸기 모두 막는다(넣는 학생은 아래 admStudent 가 본다)
      if (cur && await otherCenterSlots(tx, access!, { slot: cur.id })) fail(OTHER_CENTER, 403, "other_center");
      const want = b.student_id == null || b.student_id === "" ? null : String(b.student_id);
      if (want === null) {
        if (!cur) return { ok: true, unchanged: true };
        await tx`delete from admission.mock_interview_slots where id = ${cur.id}`;
        await log(tx, me.email, "모의면접 칸 비우기", { day_id: d.id, slot_id: cur.id }, ws, AREA);
        return { ok: true, removed: true };
      }
      // 그 작업공간의 입시 등록 학생인지(맡은 센터 안) — 다른 작업공간 학생 번호는 여기서 404(N-3 ②)
      const s = await admStudent(tx, ws, access!, want);
      await liveStudents(tx, ws, [s.id]); // 보관한 학생은 칸에 넣지 않음(PR 305 — 같은 학생 확인에서 보관)
      const [reg] = await tx`select t.id,
          exists (select 1 from admission.targets x join people.student_tracks tt on tt.id = x.track_id where tt.student_id = t.student_id and tt.track = ${track}) as sci,
          exists (select 1 from admission.profiles p join people.student_tracks tt on tt.id = p.track_id where tt.student_id = t.student_id and tt.track = ${track} and p.gifted_school <> '') as gifted
        from people.student_tracks t where t.student_id = ${s.id} and t.track = ${track} and t.school_year = ${d.school_year}`;
      if (!reg) fail(`이 학생은 ${d.school_year}학년도 ${TRACK_KO[track]} 입시 학생이 아닙니다.`, 409, "not_registered");
      await mustManage(tx, Number(reg.id), true); // 생기부 진단만 하는 학생(A) · 참고용 학생(B)은 모의면접 대상이 아님
      // 작업공간 A: 탭의 학교를 지원했거나 학교 미정인 학생만(영재학교 날짜에 과학고만 지원한 학생을 넣지 않음)
      if (!isForeign(ws) && (reg.sci || reg.gifted) && !(d.kind === "gifted" ? reg.gifted : reg.sci)) {
        fail(`이 학생은 ${d.kind === "gifted" ? "영재학교" : "과학고"} 지원학교가 없습니다. ${d.kind === "gifted" ? "과학고" : "영재학교"} 탭의 날짜에 넣으세요.`, 409, "other_kind");
      }
      await tx`select pg_advisory_xact_lock(hashtext(${`adm-mock-stu|${ws}|${s.id}`}))`; // 같은 학생 차수 계산을 차례로
      const mine = await tx`select x.id::int as id, x.day_id::int as day_id, x.slot_time, x.student_id::text as student_id, x.round
        from admission.mock_interview_slots x join admission.mock_interview_days dd on dd.id = x.day_id
        where x.student_id = ${s.id} and x.workspace_id = ${ws} and dd.school_year = ${d.school_year} and dd.kind = ${d.kind}`; // 같은 구분 칸끼리만 차수를 센다
      const round = picked ?? autoRound(mine as unknown as MockSlot[], s.id, cur?.id ?? null);
      if (cur) {
        if (cur.student_id === s.id && (picked === null || picked === cur.round)) return { ok: true, unchanged: true, id: cur.id, ver: cur.ver };
        const [r] = await tx`update admission.mock_interview_slots set student_id = ${s.id}, round = ${round}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
          where id = ${cur.id} returning id::int as id, ver, round`;
        await log(tx, me.email, "모의면접 칸 바꾸기", { day_id: d.id, slot_id: r.id, round }, ws, AREA);
        return { ok: true, ...r };
      }
      const [r] = await tx`insert into admission.mock_interview_slots (workspace_id, day_id, slot_time, interviewer, student_id, round, created_by, updated_by)
        values (${ws}, ${d.id}, ${time}, ${who}, ${s.id}, ${round}, ${me.email}, ${me.email})
        on conflict (day_id, slot_time, interviewer) do nothing returning id::int as id, ver, round`;
      if (!r) fail("같은 칸에 다른 분이 먼저 학생을 넣었습니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
      await log(tx, me.email, "모의면접 칸 넣기", { day_id: d.id, slot_id: r.id, round }, ws, AREA);
      return { ok: true, ...r };
    },
  }),

  defineAction({
    // 학교별 실제 면접일 글자(E-16, 예: '10/18'). 빈 글자도 저장(지움). ver 로 동시 수정 막음(처음 = 0)
    name: "admMockSchoolSave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b }) => {
      trackOfWs(ws);
      const year = yearIn(b.school_year), school = str(b.school_name, 100).replace(/\s+/g, " ");
      if (!school || school.length > 60) fail("학교를 고르세요(60자까지).");
      const actual = str(b.actual_date, 100);
      if (actual.length > 40) fail("실제 면접일은 40자까지입니다.");
      const [cur] = await tx`select ver, actual_date from admission.mock_interview_schools where workspace_id = ${ws} and school_year = ${year} and school_name = ${school} for update`;
      sameVer(cur?.ver ?? 0, b.ver);
      if (cur && cur.actual_date === actual) return { ok: true, unchanged: true, ver: cur.ver };
      const [r] = cur
        ? await tx`update admission.mock_interview_schools set actual_date = ${actual}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
            where workspace_id = ${ws} and school_year = ${year} and school_name = ${school} returning ver`
        : await tx`insert into admission.mock_interview_schools (workspace_id, school_year, school_name, actual_date, updated_by) values (${ws}, ${year}, ${school}, ${actual}, ${me.email})
            on conflict (workspace_id, school_year, school_name) do nothing returning ver`;
      if (!r) fail(CONFLICT, 409, "conflict");
      await log(tx, me.email, "모의면접 실제 면접일 저장", { school_year: year, school }, ws, AREA);
      return { ok: true, ver: r.ver };
    },
  }),
];
