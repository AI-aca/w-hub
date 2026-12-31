// 학생 명부 한 줄의 이름 · 학교 정리와 같은 학생 찾기(areas/students/actions.ts 의 한 명 넣기 · 고치기 · 여러 명 등록이 같이 쓴다).
import { phoneIn, schoolName } from "./contact.ts";
import type { Tx } from "./db.ts";
import { fail, str, strIn } from "./util.ts";

const COLS = ["name", "name_no", "center_id", "school_name", "entry_year", "student_phone", "parent_phone", "memo"] as const;
export const KO: Record<string, string> = {
  name: "이름", name_no: "동명 번호", center_id: "센터", school_name: "학교", entry_year: "중1 입학 연도", // 정보 카드 · 고치기 창과 같은 이름(12-23 전 기록은 '입학년도' — 화면이 바꿔 읽음)
  student_phone: "학생 연락처", parent_phone: "학부모 연락처", memo: "메모",
};

export type Ident = { name: string; name_no: number; center_id: number | null; school_name: string };
export const DUP = "같은 이름·번호·센터·학교의 학생이 이미 있습니다. 동명이인이면 동명 번호를 바꾸세요.";

/** 같은 학생 찾기: 원본 생기부 진단의 '이름 | sch(학교) | 센터' + W-HUB 동명 번호. 보관하지 않은 학생만.
 *  이미 저장된 학교 이름이 정리 전 글자('가상 중학교')여도 정리해서 비교해 같은 학교가 둘로 갈라지지 않게 한다.
 *  같은 센터·이름은 차례로(내신 '명부에 새 학생'과 같은 잠금 이름) — 동시에 두 번 눌러도 하나만 들어간다. */
export const nameLock = (ws: string, center_id: number | null, name: string) => `student-name|${ws}|${center_id}|${name}`;
/** 이름 정리: 앞뒤 빈칸을 떼고 안쪽 빈칸·탭·줄바꿈은 한 칸으로 */
/** 빈칸으로 보는 글자 묶음 — JS 의 \s 와 같은 글자를 직접 적는다(DB 의 [[:space:]] 는 지역 설정에 따라 NBSP·전각 빈칸을 빼므로, 검수 Kw3R 낮음).
 *  탭·줄바꿈·세로탭·폼피드·CR·빈칸·NBSP(U+00A0)·U+1680·U+2000~200A·U+2028·U+2029·U+202F·U+205F·전각 빈칸(U+3000)·BOM(U+FEFF) */
export const NAME_SPACE = "\t\n\u000b\f\r    -     　﻿";
const SPACE_RUN = `[${NAME_SPACE}]+`;
const SPACE_RE = new RegExp(SPACE_RUN, "g");
export const normName = (v: unknown) => String(v ?? "").replace(SPACE_RE, " ").trim();
/** 같은 이름인지 — 저장된 이름(name 칸)과 넣는 이름을 **양쪽 모두** 정리해서 비교한다(저장된 이름은 바꾸지 않는다).
 *  한 명 만들기·고치기·여러 명 등록이 모두 이 하나를 쓴다(검수 Fp8X 중간: 옛 자료에 '가상  또'처럼 두 칸 이름이 있으면
 *  넣는 쪽만 정리되어 같은 학생을 못 찾고 둘이 생겼다). */
export const sameName = (tx: Tx, name: string) => tx`btrim(regexp_replace(name, ${SPACE_RUN}, ' ', 'g')) = ${normName(name)}`;
export async function sameStudent(tx: Tx, ws: string, v: Ident, except: string | null) {
  await tx`select pg_advisory_xact_lock(hashtext(${nameLock(ws, v.center_id, normName(v.name))}))`;
  const rows = await tx`select id::text as id, school_name from people.students
                        where workspace_id = ${ws} and status = 'active' and ${sameName(tx, v.name)} and name_no = ${v.name_no}
                          and coalesce(center_id, 0) = ${v.center_id ?? 0} and id::text <> ${except ?? ""}`;
  return rows.find((r) => schoolName(r.school_name) === schoolName(v.school_name)) ?? null;
}

/** 이름: 안쪽 빈칸·탭·줄바꿈은 한 칸으로. 40자를 넘으면 말없이 자르지 않고 거절(검수 Tz4K 2-8 낮음) */
export function nameOf(v: unknown): string {
  return strIn(normName(v), 40, "이름은");
}
export const centerOf = (v: unknown) => (v == null || v === "" ? null : Number(v));

/** before: 고치는 학생의 저장된 값(연락처는 바뀐 칸만 정리하려고) */
export function clean(b: Record<string, unknown>, before: Record<string, unknown> | null) {
  const nm = nameOf(b.name);
  if (!nm) fail("이름을 입력하세요.");
  // 이름 칸을 건드리지 않은 고치기(정리한 값이 같음)는 저장된 이름을 그대로 둔다 — 메모만 고쳐도 옛 두 칸 이름이 바뀌어 '이름 변경'이 남지 않게(학교와 같은 방식)
  const name = before != null && normName(before.name) === nm ? String(before.name) : nm;
  const no = Number(b.name_no ?? 0);
  if (!Number.isInteger(no) || no < 0 || no > 99) fail("동명 번호는 0~99 입니다.");
  const ey = b.entry_year == null || b.entry_year === "" ? null : Number(b.entry_year);
  if (ey != null && (!Number.isInteger(ey) || ey < 2000 || ey > 2100)) fail("입학년도가 올바르지 않습니다.");
  // 학교: 정리한 글자가 저장된 학교와 같으면(학교 칸을 바꾸지 않은 저장) 저장된 글자를 그대로 둔다.
  // 정리 전 글자로 저장된 학생('쌍중학교')이 연락처만 고쳐도 학교가 바뀐 것으로 보여, 이미 있는 '쌍중' 학생과 겹친다고 막히지 않게(검수 PR #38-2).
  const sch = strIn(schoolName(str(b.school_name, Infinity)), 40, "학교는", before == null ? null : schoolName(before.school_name));
  const school = before != null && schoolName(before.school_name) === sch ? String(before.school_name ?? "") : sch;
  return {
    name, name_no: no,
    center_id: centerOf(b.center_id),
    school_name: school, entry_year: ey,
    student_phone: phoneIn(strIn(b.student_phone, 30, "학생 연락처는", before?.student_phone as string | undefined), before?.student_phone as string | undefined),
    parent_phone: phoneIn(strIn(b.parent_phone, 30, "학부모 연락처는", before?.parent_phone as string | undefined), before?.parent_phone as string | undefined),
    memo: strIn(b.memo, 2000, "메모는", before?.memo as string | undefined), // 넘으면 자르지 않고 거절
  };
}

/** 바뀐 칸(변경 기록) */
export const changesOf = (before: Record<string, unknown>, v: Record<string, unknown>) => Object.fromEntries(COLS.filter((k) => String(before[k] ?? "") !== String(v[k] ?? "")).map((k): [string, [unknown, unknown]] => [KO[k], [before[k], v[k]]]));
