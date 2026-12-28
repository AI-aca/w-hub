// 입시 — 올린 생기부가 그 학생의 것인지(이름 · 학교 확인). 판정과 막기는 이 파일 한 곳.
//   원본(생기부분석 7f88baf bulkOne)은 일괄 올리기 화면만 이름 · 학교를 견주고 화면에만 '확인 필요'를 들고 있었다 — 화면을 다시 열면 사라져 다른 학생의 점수가 경고 없이 이 학생 결과가 됐다.
//   W-HUB: 서버가 PDF 를 글자로 바꾼 바로 뒤에 견주어 파일 줄(record_files.owner_check)에 남긴다. 한 명 · 일괄 · 두 작업공간이 같은 길.
//   'ask'(확인 필요)인 파일은 선생님이 [맞음, 그대로 사용](admRecordOwnerOk)을 누르기 전에는 진단 · 자동 채점 · 예상질문 · 합격 사례 자동 등록에 쓰지 않는다.
//   막는 조건(원본 생기부분석 record_index.html 756~758줄과 같음): 학생 이름이 글 어디에도 없음, 또는 등록 학교가 있는데 그 학교가 글 어디에도 없음(빈칸 · 줄바꿈 무시, '중학교' → '중').
//     이름이 같은 다른 학생을 가려낼 수 있는 것은 학교뿐이다(총괄 msg_2d071fc9b6d4). 읽은 이름(owner_read)은 보여 주기만 한다
//     — 이름 칸 읽기는 멀쩡한 파일도 다른 글자로 읽는 일이 있어 막는 근거로 쓰지 않는다(총괄 msg_86b85e8e2355, 실제 자료로 셈).
//   이 기능 앞에 올린 파일(owner_check '')과 'ask'는 볼 때마다 지금 등록 이름 · 학교로 다시 견준다 — 등록한 이름이나 학교를 고치면 저절로 풀린다. 있는 줄은 고치지 않는다.
//   이미 있는 진단은 지우거나 숨기지 않고 표시만 붙인다(ownerAsk).
import type { Tx } from "./db.ts";
import { fail } from "./util.ts";

export type OwnerCheck = "" | "ok" | "ask" | "yes";
export interface OwnerRow { owner_check: OwnerCheck; owner_why: string; owner_read: string; own_name: boolean; own_school: boolean; head: string | null }

/** 이름 · 학교 비교용: 빈칸을 모두 뺀다(원본 nm) */
const nm = (s: unknown) => String(s ?? "").replace(/\s+/g, "");
/** 학교 표시: 끝의 '중학교' → '중'(원본 sch) */
const sch = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").replace(/중학교$/, "중");
/** 이름 칸을 찾아볼 글 앞부분 길이 */
const HEAD = 4000;
/** 이름 칸 바로 뒤에 붙어 읽힐 수 있는 다른 칸 이름 */
const NEXT = /(성별|주민|생년|주소|학년|학번|학교|반|번호|남|여)$/;

/** 생기부 글 앞부분에서 학생 이름 칸('성명' · '이름')의 값 — 화면에 나란히 보여 주는 데만 쓴다. 담임 · 부모 이름 칸은 건너뛴다. 못 읽으면 '' */
export function readName(head: string): string {
  const re = /(?:성[ \t]*명|이[ \t]*름)[ \t]*[*"'`]*[ \t]*[:：|)\]]?[ \t|*"'`:：]*([가-힣]+(?:[ \t][가-힣](?![가-힣]))*)/g;
  for (const m of String(head ?? "").slice(0, HEAD).matchAll(re)) {
    const before = head.slice(Math.max(0, m.index - 12), m.index);
    if (/(담임|교사|보호자|부모|아버지|어머니|교장|부|모)[ \t()]*$/.test(before)) continue;
    if (/^이/.test(m[0]) && /(학교|과목|활동|동아리|도서|책)[ \t()]*$/.test(before)) continue; // '학교 이름' · '동아리 이름'은 학생 이름이 아님('○○중학교 성명 ○○○'은 맞음)
    let v = m[1].replace(/[ \t]/g, "");
    while (v.length > 3 && NEXT.test(v)) v = v.replace(NEXT, "");
    if (v.length >= 2 && v.length <= 5 && !/^(성별|주민|생년|주소|학년|번호|학교)/.test(v)) return v;
  }
  return "";
}

/** 새로 바꾼 글자를 학생과 견준다(글 전체, 빈칸 무시) */
export function ownerOf(text: string, s: { name: string; school_name: string }): { name_ok: boolean; school_ok: boolean; read: string } {
  const all = nm(text), name = nm(s.name);
  return { name_ok: !!name && all.includes(name), school_ok: !s.school_name || all.includes(nm(sch(s.school_name))), read: readName(text) };
}

const N = (tx: Tx, x: unknown) => tx`regexp_replace(${x as never}, '[[:space:]]+', '', 'g')`;
/** 글에 이름이 있는지(생기부 파일 표 별명 f · 학생 표 별명 s). 그대로 있으면 빈칸을 빼 보지 않는다(글이 길어 느림) */
const nameIn = (tx: Tx) => tx`(case when f.parsed_text is null or position(s.name in f.parsed_text) > 0 then true
  else position(${N(tx, tx`s.name`)} in ${N(tx, tx`f.parsed_text`)}) > 0 end)`;
const hasName = (tx: Tx) => tx`(case when f.owner_check in ('ok', 'yes') then true else ${nameIn(tx)} end)`;
const school = (tx: Tx) => tx`regexp_replace(btrim(s.school_name), '중학교$', '중')`;
const schoolIn = (tx: Tx) => tx`(case when f.parsed_text is null or s.school_name = '' or position(${school(tx)} in f.parsed_text) > 0 then true
  else position(${N(tx, school(tx))} in ${N(tx, tx`f.parsed_text`)}) > 0 end)`;
const hasSchool = (tx: Tx) => tx`(case when f.owner_check = 'yes' or (f.owner_check = 'ok' and position('school' in f.owner_why) = 0) then true else ${schoolIn(tx)} end)`;
/** 선생님이 맞다고 한 줄(yes)은 그때 없던 것만 지금 이름 · 학교로 다시 견준다 — 등록 학교를 고친 뒤 고친 이름으로 '글에 없음'이라고 틀리게 적던 것(틀77). 막는 데는 쓰지 않는다 */
const again = (tx: Tx, k: "name" | "school") => tx`f.owner_check = 'yes' and position(${k} in f.owner_why) > 0`;
/** 판정에 쓰는 칸 — 부르는 조회문에 별명 f(생기부 파일) · s(학생)가 있어야 한다 */
export const ownerCols = (tx: Tx) => tx`f.owner_check, f.owner_why, f.owner_read, case when ${again(tx, "name")} then ${nameIn(tx)} else ${hasName(tx)} end as own_name, case when ${again(tx, "school")} then ${schoolIn(tx)} else ${hasSchool(tx)} end as own_school,
  case when f.owner_check = '' then left(f.parsed_text, ${HEAD}) end as head`;
/** 확인 필요인지만(목록 · 진단 이력 표시용, 별명 f · s) */
export const askCol = (tx: Tx) => tx`(not (${hasName(tx)} and ${hasSchool(tx)}))`;

/** 파일 줄의 지금 판정(yes 의 why = 맞다고 한 뒤에도 아직 글에 없는 것) */
export function ownerNow(f: OwnerRow): { check: OwnerCheck; why: string; read: string } {
  const yes = f.owner_check === "yes", why = [...(f.own_name ? [] : ["name"]), ...(f.own_school ? [] : ["school"])].join(",");
  return { check: yes ? "yes" : why ? "ask" : f.owner_check ? "ok" : "", why, read: f.owner_read || (f.head ? readName(f.head) : "") };
}
/** 진단이 읽은 생기부가 지금 확인 필요인지(결과 화면 표시용 — 진단은 그대로 둔다) */
export async function ownerAsk(tx: Tx, recordFileId: unknown): Promise<boolean> {
  if (recordFileId == null) return false;
  const [r] = await tx`select ${askCol(tx)} as ask from admission.record_files f join people.students s on s.id = f.student_id where f.id = ${Number(recordFileId)}`;
  return r?.ask === true;
}

/** 화면에 보낼 칸: 판정 · 까닭 · 읽은 이름(글은 보내지 않음) */
export function ownerOut<T extends OwnerRow>(f: T) {
  const { owner_check: _c, owner_why: _w, owner_read: _r, own_name: _n, own_school: _s, head: _h, ...rest } = f, o = ownerNow(f);
  return { ...rest, check: o.check, check_why: o.why, read_name: o.read };
}

/** 까닭 글: 이름이 없으면 생기부에서 읽은 이름과 학생 이름을 나란히(한 글자 차이를 알아보게) · 학교가 없으면 등록한 학교 이름. 둘 다면 이어서 */
const askWhy = (why: string, read: string, s: { name: unknown; school_name: unknown }): string =>
  [why.includes("name") ? `생기부에서 읽은 이름 ${read || "못 읽음"} / 학생 이름 ${s.name}` : "", why.includes("school") ? `학생 학교 ${s.school_name} — 생기부 글에 없음` : ""].filter(Boolean).join(" · ");
/** 작업 줄에 남는 까닭(이름 · 학교 값 없이) */
const noWhy = (why: string): string => `학생 ${why === "name,school" ? "이름과 학교가" : why === "school" ? "학교가" : "이름이"} 생기부 글에 없음`;

/** 이 파일을 써도 되는지 — 확인 필요면 409 name_check. 진단 · 자동 채점을 시작할 때와 단계를 돌리기 바로 앞에 부른다.
 *  inJob = 작업 줄에 남는 글이라 이름을 넣지 않음(작업 결과 · 오류 글에는 학생 이름을 넣지 않는다 — admission_job.ts) */
export async function mustOwn(tx: Tx, recordFileId: number, inJob = false): Promise<void> {
  const [f] = await tx`select ${ownerCols(tx)}, s.name, s.school_name from admission.record_files f join people.students s on s.id = f.student_id where f.id = ${recordFileId}`;
  if (!f) return;
  const o = ownerNow(f as unknown as OwnerRow);
  if (o.check === "ask") fail(`확인이 필요한 생기부입니다(${inJob ? noWhy(o.why) : askWhy(o.why, o.read, { name: f.name, school_name: f.school_name })}). 이 학생의 생기부가 맞으면 파일 줄의 [맞음, 그대로 사용]을 누른 뒤 다시 해 주세요.`, 409, "name_check");
}

/** 글자로 바꾸고 멈춘 작업의 끝 글(이름 없이). next = 진단까지 하려던 작업 */
export const holdMsg = (next: boolean, why: string): string =>
  `글자로 바꿨지만 확인이 필요합니다(${noWhy(why)}). ${next ? "진단은 시작하지 않았습니다. " : ""}이 학생의 생기부가 맞으면 파일 줄의 [맞음, 그대로 사용]을 눌러 주세요.`;
/** 글자로 바꾼 바로 뒤: 견준 결과를 파일 줄에 남긴다. 돌려줌 = 확인이 필요한 까닭(없으면 '') */
export async function markOwner(tx: Tx, recordFileId: number, text: string): Promise<string> {
  const [s] = await tx`select s.name, s.school_name from admission.record_files f join people.students s on s.id = f.student_id where f.id = ${recordFileId}`;
  if (!s) return "";
  const o = ownerOf(text, s as unknown as { name: string; school_name: string }), why = [...(o.name_ok ? [] : ["name"]), ...(o.school_ok ? [] : ["school"])].join(",");
  await tx`update admission.record_files set owner_check = ${why ? "ask" : "ok"}, owner_why = ${why}, owner_read = ${o.read}, owner_by = '', owner_at = null where id = ${recordFileId}`;
  return why;
}
