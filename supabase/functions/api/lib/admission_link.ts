// 영재학교·과학고 입시 — 학생 링크(자소서·예상질문을 학생이 여는 주소, 52번 D-20 B안). 6-8 은 링크 값을 만들고 복사만 한다(학생용 화면은 6-11).
//   저장: people.student_access(purpose 'essay') 한 줄 = 링크 하나. DB 에는 링크 값의 지문(sha256)만 둔다(값 자체는 두지 않음).
//   링크 값 = HMAC-SHA256(서버 열쇠, 'essay:' + 줄 번호) 앞 18바이트를 base64url(24자) — 같은 줄이면 몇 번을 복사해도 같은 링크.
//     서버 열쇠 = core.settings 'admission_link_key'(처음 쓸 때 서버가 무작위로 만듦, 화면·기록에 보내지 않음).
//   쓸 수 있는 링크 = 만료 전(expires_at > 지금). 만료 = 그 학생의 관리 중 입시 학년도 가운데 가장 늦은 해의 3월 1일(한국 시간, 입학 뒤에는 필요 없음. 지났는데 아직 관리 중이면 복사한 때부터 30일).
//     복사할 때마다 만료를 그 날로 맞춘다(학년도를 고쳐도 따라감). 숨김(입시에서 빼기) = 링크 만료(카드 '중복 정리' 3). 새 링크 = 옛 줄 만료 + 새 줄.
//   학생용 화면(6-11)이 확인할 것: 지문이 같은 줄 · 만료 전 · 그 학생의 관리 중 등록이 있음 · 참고용 학생이 아님.
import type { Tx } from "./db.ts";
import { sha256 } from "./util.ts";
import { NEW_LINK_RE } from "./admission_sci.ts";

const KEY = "admission_link_key";

async function linkKey(tx: Tx): Promise<CryptoKey> {
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, "0")).join("");
  await tx`insert into core.settings (key, value) values (${KEY}, ${tx.json(fresh as never)}) on conflict (key) do nothing`;
  const [r] = await tx`select value from core.settings where key = ${KEY}`;
  return crypto.subtle.importKey("raw", new TextEncoder().encode(String(r.value)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

/** 줄 번호 → 링크 값(24자) */
export async function linkToken(tx: Tx, accessId: number): Promise<string> {
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await linkKey(tx), new TextEncoder().encode(`essay:${accessId}`)));
  const t = btoa(String.fromCharCode(...sig.slice(0, 18))).replace(/\+/g, "-").replace(/\//g, "_");
  if (!NEW_LINK_RE.test(t)) throw new Error("link token shape");
  return t;
}

/** 학생 링크 발급·만료·끝냄 직렬화 잠금(학생 단위). 잠금 순서는 항상 people.student_tracks(또는 students) 행 잠금 뒤 호출한다. */
export async function lockLink(tx: Tx, studentId: string): Promise<void> {
  await tx`select pg_advisory_xact_lock(hashtext(${`adm-link|${studentId}`}))`;
}

/** 링크 만료 시각(그 학생의 관리 중 입시 학년도 중 가장 늦은 해의 3월 1일 0시, 한국 시간 — 그날이 지났는데도 관리 중이면 복사한 때부터 30일). 관리 중 등록이 없거나 보관 학생이면 null.
 *  (PR #55 검수 낮음 1: 전에는 '3월 1일'과 '지금부터 30일' 중 늦은 날을 늘 골라 2월에 복사하면 3월 1일을 넘겼고, 등록이 없어도 30일 값이 나왔다) */
export async function untilOf(tx: Tx, studentId: string): Promise<Date | null> {
  const [r] = await tx`select case when y is null then null
        when make_timestamptz(y, 3, 1, 0, 0, 0, 'Asia/Seoul') > now() then make_timestamptz(y, 3, 1, 0, 0, 0, 'Asia/Seoul')
        else now() + interval '30 days' end as at
    from (select max(t.school_year) as y from people.student_tracks t join people.students s on s.id = t.student_id
          where t.student_id = ${studentId} and t.track in ('sci', 'foreign') and t.status = 'active' and s.status = 'active') m`;
  return r?.at ? new Date(r.at as string) : null;
}

/** 링크 복사: 쓸 수 있는 링크가 있으면 그 값, 없으면 새 줄. renew = 새 링크(옛 링크는 그 자리에서 막힘). 관리 중 등록이 없거나 보관 학생이면 null */
export async function essayToken(tx: Tx, studentId: string, by: string, renew: boolean): Promise<{ token: string; expires_at: string; created: boolean } | null> {
  await lockLink(tx, studentId);
  const until = await untilOf(tx, studentId);
  if (!until) return null;
  if (renew) await expireLinks(tx, studentId);
  const [cur] = await tx`select id::int as id from people.student_access where student_id = ${studentId} and purpose = 'essay' and expires_at > now()
    order by created_at desc, id desc limit 1`;
  let id = cur?.id as number | undefined, created = false;
  if (id) {
    await tx`update people.student_access set expires_at = ${until} where id = ${id}`;
  } else {
    // 지문 칸은 비울 수 없어 잠깐 임시 값으로 넣고, 줄 번호로 값을 만든 뒤 바꾼다(같은 트랜잭션)
    const [n] = await tx`insert into people.student_access (student_id, purpose, token_hash, expires_at, created_by)
      values (${studentId}, 'essay', ${"pending:" + crypto.randomUUID()}, ${until}, ${by}) returning id::int as id`;
    id = n.id as number;
    created = true;
  }
  const token = await linkToken(tx, id!);
  if (created) await tx`update people.student_access set token_hash = ${await sha256(token)} where id = ${id!}`;
  return { token, expires_at: until.toISOString(), created };
}

/** 그 학생의 학생 링크를 모두 막음(만료를 지금으로). essayToken 과 같은 학생 잠금으로 직렬화한다. 막은 개수 */
export async function expireLinks(tx: Tx, studentId: string): Promise<number> {
  await lockLink(tx, studentId);
  const r = await tx`update people.student_access set expires_at = now() where student_id = ${studentId} and purpose = 'essay' and expires_at > now() returning id`;
  return r.length;
}
