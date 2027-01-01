// 일일보고서 › 조회: 하루 보기 · 주 보기 · 달 보기 · 바뀐 내역 (열람 이상) · 입력 도움 (입력 이상).
// 숫자(학생수·합계)는 저장하지 않고 부를 때마다 lib/daily_calc.ts 로 센다(lib/daily_data.ts calcFor — 가장 가까운 기준값 뒤부터만 읽음).
// 시작 기준값이 없거나 그보다 앞 날이면 학생수는 null(변화·진단·가등록·비용은 셈) + needs_start/start 로 화면이 "시작 기준값을 넣어 주세요"를 띄운다.
// 바뀐 내역은 이 영역 화면에 보이는 것이라 학생 이름·금액이 들어 있다(daily.change_log). 사람은 계정 이름만(이메일 보내지 않음).
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { type AreaAccess, ROLE_RANK } from "../../lib/perm.ts";
import { withSame } from "../../lib/same_tag.ts";
import { fail, numIn, numOpt } from "../../lib/util.ts";
import { monthOf, type Report, weekday, weekOf } from "../../lib/daily_calc.ts";
import {
  AREA, calcFor, COURSE_KO, dayIn, ENTRY_COLS, entryOut, EXP_COLS, FIELD_KO, isClosed, laterClosed, monthIn, settingsOf, textIn, todayKst, TYPE_KO,
} from "../../lib/daily_data.ts";

const WD = ["일", "월", "화", "수", "목", "금", "토"];
const GROUPS = ["all", "in", "out", "diag", "pre"] as const;
type Group = typeof GROUPS[number];
const MAX_PENDING = 500;

/** 하루 보고 한 칸(주·달 표의 줄) */
const dayRow = (r: Report) => ({
  day: r.from, weekday: weekday(r.from), weekday_ko: WD[weekday(r.from)], prev: r.prev, inc: r.inc, dec: r.dec, change: r.change, cur: r.cur,
  adjust: r.adjust, baseline: r.baselineDays.length > 0, diag: r.diag, diag_fee: r.diagFee, pre: r.pre, expense: r.expense, has_records: r.hasRecords,
});
/** 시작 기준값: start = 가장 이른 기준값 날 · needs_start = 기준값이 하나도 없음(화면 "시작 기준값을 넣어 주세요") · before_start = 보는 기간이 시작 기준값 날보다 앞에서 시작(전일 학생수가 빔) */
const startInfo = (first: string | null, from: string) => ({ start: first, needs_start: first == null, before_start: first != null && from <= first });
const canOf = (a: AreaAccess | null) => ({ edit: !!a && ROLE_RANK[a.role] >= ROLE_RANK.editor, admin: !!a && ROLE_RANK[a.role] >= ROLE_RANK.admin });

async function entriesOf(tx: Tx, ws: string, from: string, to: string, deleted: boolean, group: Group = "all") {
  const rows = await tx`select ${ENTRY_COLS(tx)} from daily.entries e left join core.users u on u.email = e.updated_by
                        where e.workspace_id = ${ws} and e.day >= ${from}::date and e.day <= ${to}::date
                          and ${deleted ? tx`e.deleted_at is not null` : tx`e.deleted_at is null`}
                          and ${group === "all" ? tx`true` : tx`e.kind = ${group}`}
                        order by e.day, e.sort, e.id`;
  return rows.map(entryOut);
}
async function expensesOf(tx: Tx, ws: string, from: string, to: string, deleted: boolean) {
  return await tx`select ${EXP_COLS(tx)} from daily.expenses x left join core.users u on u.email = x.updated_by
                  where x.workspace_id = ${ws} and x.day >= ${from}::date and x.day <= ${to}::date
                    and ${deleted ? tx`x.deleted_at is not null` : tx`x.deleted_at is null`}
                  order by x.day, x.sort, x.id`;
}
/** 등록 대기: 지우지 않았고 '오지 않음'이 아니고 아직 등록 줄과 이어지지 않은 가등록(날짜 상관없이) · closed = 오지 않음으로 둔 가등록(나중에 둔 것부터 — 새로 고친 뒤에도 되돌릴 곳) */
async function pendingOf(tx: Tx, ws: string) {
  const rows = await tx`select ${ENTRY_COLS(tx)} from daily.entries e left join core.users u on u.email = e.updated_by
                        where e.workspace_id = ${ws} and e.kind = 'pre' and e.deleted_at is null and not e.pre_closed
                          and not exists (select 1 from daily.entries l where l.pre_id = e.id and l.deleted_at is null)
                        order by e.day, e.sort, e.id limit ${MAX_PENDING + 1}`;
  const closed = await tx`select ${ENTRY_COLS(tx)} from daily.entries e left join core.users u on u.email = e.updated_by
                          where e.workspace_id = ${ws} and e.kind = 'pre' and e.deleted_at is null and e.pre_closed
                          order by e.updated_at desc, e.id desc limit ${MAX_PENDING}`;
  return { rows: rows.slice(0, MAX_PENDING).map(entryOut), more: rows.length > MAX_PENDING, closed: closed.map(entryOut) };
}
/** 마감을 풀어 둔 달인지: 지금 마감이 아니고 그 달의 마지막 마감 기록이 '풀기' — 화면이 '다시 마감' 한 줄을 보인다(12-15 확인 검수 낮음 3) */
async function reopenedOf(tx: Tx, ws: string, month: string, closed: boolean): Promise<boolean> {
  if (closed) return false;
  const [r] = await tx`select kind from daily.change_log where workspace_id = ${ws} and target = 'close' and day = ${month}::date order by at desc, id desc limit 1`;
  return r?.kind === "open";
}
/** 작업공간에서 마감을 풀어 둔 달 모두(오래된 달부터): 지금 마감이 아니고 그 달의 마지막 마감 기록이 '풀기'.
 *  일별·주별·월별 어느 달을 보든 머리에 한 줄로 보인다 — 앞 달을 고치려고 뒤 달을 풀고 다시 마감을 잊지 않게(#147 두 번째 확인 검수 낮음 1) */
async function reopenedMonths(tx: Tx, ws: string): Promise<string[]> {
  const rows = await tx`select l.day::text as month from (
                          select distinct on (day) day, kind from daily.change_log where workspace_id = ${ws} and target = 'close' order by day, at desc, id desc) l
                        where l.kind = 'open' and not exists (select 1 from daily.month_close c where c.workspace_id = ${ws} and c.month = l.day)
                        order by l.day`;
  return rows.map((r) => r.month as string);
}
const likeOf = (s: string) => s.replace(/[\\%_]/g, (c) => "\\" + c) + "%";

export default [
  /** 하루 보기: { day? (없으면 오늘) } → 하루 보고 + 그날 줄·비용(지운 것 따로) + 등록 대기 + 마감 여부(later_closed = 뒤에 마감한 달, 있으면 학생수를 바꾸는 쓰기만 막힘 · reopened = 마감을 풀어 둔 달 · reopened_months = 작업공간에서 풀어 둔 달 모두) + 내 권한(pre = 가등록 정리 '오지 않음'은 마감과 상관없음) + 설정(진단비·비용 구분·유형 안내) */
  defineAction({
    name: "dailyDay", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body, access }) => {
      const day = body.day == null || body.day === "" ? todayKst() : dayIn(body.day);
      const { calc, first } = await calcFor(tx, ws, day, day);
      const closed = await isClosed(tx, ws, day), later = await laterClosed(tx, ws, day);
      const can = canOf(access), today = todayKst();
      const st = await settingsOf(tx, ws);
      return {
        ok: true, day, today, weekday_ko: WD[weekday(day)], report: calc.day(day), ...startInfo(first, day), closed, later_closed: later,
        reopened: await reopenedOf(tx, ws, day.slice(0, 8) + "01", closed), reopened_months: await reopenedMonths(tx, ws),
        can: { ...can, edit: can.edit && !closed && day <= today, pre: can.edit, future: day > today },
        rows: await entriesOf(tx, ws, day, day, false), expenses: await expensesOf(tx, ws, day, day, false),
        deleted_rows: await entriesOf(tx, ws, day, day, true), deleted_expenses: await expensesOf(tx, ws, day, day, true),
        pending: await pendingOf(tx, ws),
        settings: { diag_fee: st.diag_fee, expense_methods: st.expense_methods, type_help: st.type_help },
      };
    },
  }),

  /** 주 보기: { day } → 그 날이 든 주(월~일) 보고 + 요일별 하루 보고 7개(일요일은 has_records 로 화면이 고름) + 마감을 풀어 둔 달 모두(reopened_months) */
  defineAction({
    name: "dailyWeek", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const day = body.day == null || body.day === "" ? todayKst() : dayIn(body.day);
      const w = weekOf(day);
      const { calc, first } = await calcFor(tx, ws, w.from, w.to);
      const { report, days } = calc.week(day);
      return { ok: true, day, from: w.from, to: w.to, today: todayKst(), report, days: days.map(dayRow), ...startInfo(first, w.from), reopened_months: await reopenedMonths(tx, ws) };
    },
  }),

  /** 달 보기: { day, group?: all|in|out|diag|pre } → 그 달 보고(수강료 가감액 feeIn·feeOut·feeNet 유형별) + 기록 있는 날(또는 보정한 날)
   *  + 그 달 줄(구분 거르기) + 구분별 줄 수 + 비용 줄 + 마감 여부 + 뒤에 마감한 달(later_closed) + 마감을 풀어 둔 달(reopened · 작업공간 전체 reopened_months) */
  defineAction({
    name: "dailyMonth", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body, access }) => {
      const day = body.day == null || body.day === "" ? todayKst() : dayIn(body.day);
      const group = (body.group == null || body.group === "" ? "all" : body.group) as Group;
      if (!GROUPS.includes(group)) fail("구분 거르기가 올바르지 않습니다.");
      const m = monthOf(day);
      const { calc, first } = await calcFor(tx, ws, m.from, m.to);
      const { report, days } = calc.month(day);
      const counts = await tx`select kind, count(*)::int as n from daily.entries
                              where workspace_id = ${ws} and deleted_at is null and day >= ${m.from}::date and day <= ${m.to}::date group by kind`;
      const n = (k: string) => counts.find((c) => c.kind === k)?.n ?? 0;
      const closed = await isClosed(tx, ws, m.from);
      return {
        ok: true, day, month: m.from, from: m.from, to: m.to, today: todayKst(), report, ...startInfo(first, m.from),
        days: days.filter((d) => d.hasRecords || d.baselineDays.length).map(dayRow),
        group, rows: await entriesOf(tx, ws, m.from, m.to, false, group), group_counts: { all: n("in") + n("out") + n("diag") + n("pre"), in: n("in"), out: n("out"), diag: n("diag"), pre: n("pre") },
        expenses: await expensesOf(tx, ws, m.from, m.to, false), closed, later_closed: await laterClosed(tx, ws, m.from), reopened: await reopenedOf(tx, ws, m.from, closed), reopened_months: await reopenedMonths(tx, ws), can: canOf(access),
      };
    },
  }),

  /** 입력 도움: { q?(학생 이름 앞글자), class_q?(학급 앞글자) } → 명부 학생 후보(이름·학교·입학년도) · 전에 적은 같은 이름(학교·학년·학급) · 학급 이름 후보 · 자주 쓴 수강료 금액 7개.
   *  명부 후보는 재원 중(active) 학생의 이름·동명 번호·학교·입학년도만(연락처·메모는 보내지 않음). */
  defineAction({
    name: "dailyHelp", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body }) => {
      const q = textIn(body.q ?? "", 20, "찾을 이름").trim(), cq = textIn(body.class_q ?? "", 20, "찾을 학급").trim();
      const students = q ? await withSame(tx, await tx`select id::text as id, name, name_no, school_name, entry_year from people.students
                                    where workspace_id = ${ws} and status = 'active' and name like ${likeOf(q)} order by name, name_no limit 10`, "id") : [];
      const past = q ? await tx`select student_name, school_name, grade, class_name, max(day)::text as last_day, count(*)::int as n from daily.entries
                                where workspace_id = ${ws} and deleted_at is null and student_name like ${likeOf(q)}
                                group by 1, 2, 3, 4 order by last_day desc, n desc limit 10` : [];
      const classes = await tx`select class_name, count(*)::int as n from daily.entries
                               where workspace_id = ${ws} and deleted_at is null and class_name <> '' and ${cq ? tx`class_name like ${likeOf(cq)}` : tx`true`}
                               group by 1 order by n desc, class_name limit 30`;
      const amounts = await tx`select amount, count(*)::int as n from daily.entries
                               where workspace_id = ${ws} and deleted_at is null and kind in ('in', 'out') and amount > 0
                               group by 1 order by n desc, amount limit 7`;
      return { ok: true, students, past, classes, amounts: amounts.map((a) => a.amount) };
    },
  }),

  /** 바뀐 내역: { day? | month? | setup?: true(기준값·달 마감·설정만), before?(이 번호보다 앞 기록), limit?(1~100, 기본 50) } → rows(새것부터), next(다음 쪽 before 값 또는 null).
   *  날짜·달을 주면 그 날·달의 줄·비용·기준값·마감 기록, 안 주면 설정 기록까지 전부. */
  defineAction({
    name: "dailyLog", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const limit = body.limit == null ? 50 : numIn(body.limit, "개수");
      if (limit > 100) fail("한 번에 100개까지입니다.");
      const before = numOpt(body.before, "넘김 기준");
      let from: string | null = null, to: string | null = null;
      const setup = body.setup === true; // 일일보고 설정 화면: 기준값·달 마감·설정만(날짜를 따지지 않음)
      if (body.day != null && body.day !== "") from = to = dayIn(body.day);
      else if (body.month != null && body.month !== "") { const m = monthOf(monthIn(body.month)); from = m.from; to = m.to; }
      const rows = await tx`select l.id::int as id, l.at, l.target, l.ref_id::int as ref_id, l.day::text as day, l.field, l.kind, l.before, l.after,
                                   coalesce(u.name, '') as by_name, e.student_name as entry_name, x.method as expense_method
                            from daily.change_log l left join core.users u on u.email = l.email
                              left join daily.entries e on l.target = 'entry' and e.id = l.ref_id and e.workspace_id = ${ws}
                              left join daily.expenses x on l.target = 'expense' and x.id = l.ref_id and x.workspace_id = ${ws}
                            where l.workspace_id = ${ws} and ${before == null ? tx`true` : tx`l.id < ${before}`}
                              and ${from == null ? tx`true` : tx`l.day >= ${from}::date and l.day <= ${to}::date`}
                              and ${setup ? tx`l.target in ('baseline', 'close', 'settings')` : tx`true`}
                            order by l.id desc limit ${limit}`;
      const KIND = { add: "넣음", edit: "고침", delete: "삭제", restore: "되살림", undo: "되돌림", close: "마감", open: "마감 풀기", import: "옛 자료 옮김" } as Record<string, string>;
      const TARGET = { entry: "줄", expense: "비용", baseline: "기준값", close: "달 마감", settings: "설정" } as Record<string, string>;
      return {
        ok: true,
        rows: rows.map((r) => ({
          ...r, kind_ko: KIND[r.kind] ?? r.kind, target_ko: TARGET[r.target] ?? r.target, field_ko: FIELD_KO[r.field] ?? r.field,
          label: r.target === "entry" ? r.entry_name ?? "" : r.target === "expense" ? r.expense_method ?? "" : r.target === "baseline" ? r.day ?? "" : r.target === "close" ? (r.day ?? "").slice(0, 7) : "",
          before_ko: r.field === "type" ? TYPE_KO[r.before as keyof typeof TYPE_KO] ?? "" : r.field === "course" ? COURSE_KO[r.before as keyof typeof COURSE_KO] ?? "" : null,
          after_ko: r.field === "type" ? TYPE_KO[r.after as keyof typeof TYPE_KO] ?? "" : r.field === "course" ? COURSE_KO[r.after as keyof typeof COURSE_KO] ?? "" : null,
        })),
        next: rows.length === limit ? rows[rows.length - 1].id : null,
      };
    },
  }),
];
