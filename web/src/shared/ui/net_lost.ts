// 못 받은 읽기 셈 — 실패 띠(net.ts)를 언제 거두는지 정한다(총괄 12-31).
//   한 화면이 같은 이름의 읽기를 반마다 · 학생마다 · 쪽마다 따로 부르기도 한다. 이름으로만 셈하면 하나를 못 받은 뒤 다른 것을 받았을 때 띠가 걷혀,
//   못 받은 것이 있다는 표시가 없어진다. 그래서 요청마다(api.ts 의 합치기 열쇠: 동작 · 작업공간 · 내용) 셈하고, 그 요청을 다시 받아야 뺀다.

/** 실패 띠의 종류: nav 주소를 바꾼 읽기 · read 누름으로 부른 읽기(창 안 [바뀐 내역] 등) · write 저장 */
export type Band = "nav" | "read" | "write";
/** band = 화면이 알리지 않아 띠로 알린 것(아직 풀리지 않음) · again = 못 받은 뒤 그 요청을 다시 시작함(그 결과는 새 요청이 알린다) */
interface Miss { hash: string; msg: string; kind: Band; at: number; band: boolean; again: boolean }
const missed = new Map<string, Miss>();

/** 읽기 하나를 못 받음 */
export function missRead(id: string, msg: string, kind: Band): Miss {
  const m: Miss = { hash: location.hash, msg, kind, at: performance.now(), band: false, again: false };
  missed.delete(id); missed.set(id, m); // 다시 못 받은 것은 맨 뒤로(띠의 글 = 가장 나중 것)
  return m;
}
/** 읽기 하나를 시작함 */
export const readAgain = (id: string): void => { const m = missed.get(id); if (m) m.again = true; };
/** 화면이 그 동작의 실패를 스스로 처리함(net.ts failHandled) */
export const readHandled = (action: string): void => { for (const [k, m] of missed) if (k === action || k.startsWith(`["${action}"`)) m.again = true; };
/** 읽기 하나를 받음(at = 그 요청을 시작한 때). 못 받았던 바로 그 요청을 그 뒤에 다시 부른 것이면 빼고, 띠로 알린 것이었으면 true */
export function gotRead(id: string, at: number): boolean {
  const m = missed.get(id);
  if (!m || at <= m.at) return false;
  missed.delete(id);
  return m.band;
}
/** 지금 주소에서 아직 못 받은 읽기(먼저 못 받은 것부터) */
export const lostReads = (): Miss[] => [...missed.values()].filter((x) => x.hash === location.hash);
/** 저장됐는지 모르게 끝난 저장(연결 끊김 · 시간 넘김). 바로 그 저장(같은 동작 · 같은 대상 · 같은 값)이 그 뒤에 다시 성공해야 '저장됨'을 안다 — 같은 동작이라도
 *  다른 학생 · 다른 칸 · 다른 값의 저장이 성공한 것으로는 앞 저장이 됐는지 여전히 모른다(총괄 12-31). band = 띠로 알림 · ok = 다시 성공함, 또는 그 저장을 또 잃어 뒤 기록이 대신 알림 */
interface Unsure { id: string; /** 보낸 때의 주소 */ hash: string; msg: string; at: number; band: boolean; ok: boolean }
const unsures = new Map<string, Unsure>();
/** 같은 저장을 또 잃었으면 앞 기록은 끝난 것으로 둔다: 앞 실패의 0.3초 뒤 띠 예약(net.ts fail)이 앞 기록을 들고 있어, 그사이 다시 되어도 모르고 다 된 뒤에 띠를 띄웠다.
 *  앞 기록이 이미 띠로 알린 것이면 이어받는다 — 뒤 예약까지 0.3초 사이에 다른 저장이 풀려도 띠가 사라졌다 다시 뜨지 않게 */
export function missSave(id: string, msg: string, hash = location.hash): Unsure {
  const was = unsures.get(id), m: Unsure = { id, hash, msg, at: performance.now(), band: !!was?.band, ok: false };
  if (was) was.ok = true;
  unsures.delete(id); unsures.set(id, m);
  return m;
}
/** 요청 하나(id)가 보낸 다시 보내기 열쇠: own = 이번 것(client_key) · was = 답을 못 받은 앞 것(was_keys — shared/core/resend.ts lostKeys). 글 칸에 쓴 같은 글자는 따옴표가 \" 로 적혀 걸리지 않는다 */
const keysOf = (id: string) => ({ own: [...id.matchAll(/"client_key":"([^"\\]+)"/g)].map((x) => x[1]!), was: [...id.matchAll(/"(?:was_keys|past_keys)":\[([^\]]*)\]/g)].flatMap((x) => [...x[1]!.matchAll(/"([^"\\]+)"/g)].map((y) => y[1]!)) });
type Row = Record<string, unknown>;
const plain = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
/** 앞에 보낸 값의 칸을 이번 것이 모두 다시 보냈는가. 여러 줄을 담은 칸(배열)은 일부만 보낸 것인지 알 수 없어 똑같을 때만 */
const covers = (old: Row, now: Row): boolean => Object.keys(old).every((k) => k === "ver" || k === "from" || k in now && (plain(old[k]) && plain(now[k]) ? covers(old[k], now[k]) : !Array.isArray(old[k]) || JSON.stringify(old[k]) === JSON.stringify(now[k])));
/** 줄이 하나뿐인 글을 통째로 바꾸는 저장(학생 링크의 학생 메모 — 쓰는 사람이 그 학생뿐): 뒤의 것이 되면 남는 글은 뒤의 것이다. 글이 든 칸 이름 */
const WHOLE: Record<string, string> = { stuMemoSave: "memo" };
/** 앞 저장이 보낸 글까지 저장하고 이어 가는 저장(자소서 최종 제출 = 고친 글 저장 + 제출) → 그 앞 저장. 거꾸로는 아니다 — 제출의 답을 잃었으면 저장이 되어도 제출됐는지는 모른다 */
const AFTER: Record<string, string> = { stuEssaySubmit: "stuEssaySave" };
/** 여러 칸의 글을 한 번에 저장하며 답을 못 받은 앞 글을 함께 보낸 저장(was — 학생 링크의 자소서 · 공통과제 · 예상질문)이, 앞 저장을 이어받은 것인가. 서버는 was 로 내 앞 글을 알아보고 이번 글로 바꾼다.
 *  앞에 보낸 칸마다 이번에도 그 칸을 보냈고 앞 글이 was 에 들어 있을 때만 — 이번에 빠진 칸이 있으면 그 칸에 앞 글이 들어갔는지 여전히 모른다 */
function tookOver(old: string, now: string): boolean {
  if (!old.startsWith("[")) return false;
  const [a, w, o] = JSON.parse(old) as [string, unknown, Row], [b, x, n] = JSON.parse(now) as [string, unknown, Row];
  if (a !== b && a !== AFTER[b] || w !== x || !plain(o) || !plain(n)) return false;
  const but = (r: Row, skip: string[]) => JSON.stringify(Object.entries(r).filter(([k]) => !skip.includes(k)).sort(([p], [q]) => (p < q ? -1 : 1)));
  if (WHOLE[a]) return but(o, [WHOLE[a]]) === but(n, [WHOLE[a]]);
  if (!Array.isArray(o.items) || !Array.isArray(n.items) || !o.items.length) return false;
  const top = ["items", "was", "base", "base_at", "force", ...(a === b ? [] : ["school"])], // school = 제출에만 있는 칸(고른 학교)
    cell = (r: Row) => but(r, ["content", "answer", "ver", "was"]), text = (r: Row) => r.content ?? r.answer; // base · base_at · ver = 화면이 본 판
  if (but(o, top) !== but(n, top)) return false;
  const all = (Array.isArray(n.was) ? n.was : []) as Row[], next = n.items as Row[];
  return (o.items as Row[]).every((i) => typeof text(i) === "string" && next.some((j) => cell(j) === cell(i) && (Array.isArray(j.was) && j.was.includes(text(i)) || all.some((y) => cell(y) === cell(i) && text(y) === text(i)))));
}
/** 이미 있는 것을 고치는 저장 둘이 같은 대상 · 같은 칸들인가(값만 다름). 서버는 화면이 본 판(ver)이나 앞 값(from)이 지금과 다르면 받지 않으므로, 뒤의 것이 되면 앞 것은 안 들어갔거나
 *  이미 보고 고친 것이고 늦게 와도 막힌다 — 그 칸들은 이번 값이다. 대상을 가를 수 없으면 거짓(모르면 붉은 줄을 남기는 쪽) */
function sameRow(old: string, now: string): boolean {
  if (!old.startsWith("[")) return false;
  const [a, w, o] = JSON.parse(old) as [string, unknown, Row], [b, x, n] = JSON.parse(now) as [string, unknown, Row];
  if (a !== b || w !== x || !plain(o) || !plain(n)) return false;
  // 칸 하나 저장 { …대상, field, value(글이면 body), from }: 값과 앞 값만 빼고 모두 같음
  const v = "value" in o ? "value" : "body", rest = (r: Row) => JSON.stringify(Object.entries(r).filter(([k]) => k !== v && k !== "from").sort(([p], [q]) => (p < q ? -1 : 1)));
  if ("from" in o && "from" in n && v in o && v in n) return rest(o) === rest(n);
  // 줄 저장 { id, ver, …칸들 }
  if (o.id == null || o.id !== n.id || o.ver == null || n.ver == null || o.client_key != null) return false; // client_key 가 있으면 그 줄에 딸린 것을 새로 만드는 저장(답글)
  // 대상을 가르는 칸이 하나라도 다르면 다른 줄로 본다: field · key(칸 이름) · 모든 번호 칸(…_id — 모의고사 응시 줄은 id 가 시험이고 attempt_id 가 줄). 센터 · 반 번호를 바꾼 것도 여기 걸려 붉은 줄이 남는다(모르면 남기는 쪽)
  return ["field", "key", ...Object.keys(n).filter((k) => k.endsWith("_id"))].every((k) => o[k] === n[k]) && covers(o, n);
}
/** 붙여넣기의 답이 알린 '안 넣은 칸'(mockPaste 의 skipped = 틀린 값이라 뺀 칸 · recordsPaste 의 blocked = 다른 분이 고쳐 막힌 칸) */
export interface Left { skipped?: unknown; blocked?: unknown }
const rowsIn = (v: unknown): Row[] => (Array.isArray(v) ? v.filter(plain) : []);
/** 표에 붙여넣은 칸 묶음 둘(cells · rows — 줄마다 대상 · value · from)인가. 다시 붙일 때는 답을 잃은 앞 값(was)을 함께 보내 내용이 첫 것과 늘 달라, 다시 붙여 저장된 뒤에도 띠가 남았다(할 일 165번).
 *  앞에 보낸 칸을 이번 것이 모두 다시 보냈고 서버가 받았으면 그 칸들은 이번 값이다 — 서버는 지금 값이 화면이 본 값(from)이나 내 앞 값(was)일 때만 받는다.
 *  빠진 칸이 하나라도 있거나, 이번에 안 들어간 칸이 있으면 앞 값이 들어갔는지 여전히 모르므로 남긴다. 틀린 값이라 뺀 칸은 앞에도 똑같은 값이었으면 앞에도 안 들어간 것이다 */
function pasted(old: string, now: string, left: Left): boolean {
  if (!old.startsWith("[")) return false;
  const [a, w, o] = JSON.parse(old) as [string, unknown, Row], [b, x, n] = JSON.parse(now) as [string, unknown, Row], k = plain(o) && Array.isArray(o.cells) ? "cells" : "rows";
  if (a !== b || w !== x || !plain(o) || !plain(n) || !Array.isArray(o[k]) || !Array.isArray(n[k]) || !o[k].length) return false;
  const but = (r: Row, skip: string[]) => JSON.stringify(Object.entries(r).filter(([f]) => !skip.includes(f)).sort(([p], [q]) => (p < q ? -1 : 1)));
  if (but(o, [k, "memo_ok"]) !== but(n, [k, "memo_ok"])) return false; // memo_ok = 물어 보고 확인했다는 표시(기출 문항)
  const cell = (r: Row) => but(r, ["value", "from", "was"]), put = new Map(rowsIn(n[k]).map((r) => [cell(r), r]));
  const same = (r: Row, y: Row) => { const fs = Object.keys(r).filter((f) => f in y && f !== "value"); return fs.length > 0 && fs.every((f) => r[f] === y[f]); };
  const blocked = rowsIn(left.blocked), skipped = rowsIn(left.skipped);
  return (o[k] as unknown[]).every((r) => {
    if (!plain(r) || !("value" in r) || !("from" in r)) return false; // 칸을 고치는 묶음이 아님(학생 등록 …)
    const again = put.get(cell(r));
    return !!again && !blocked.some((y) => same(r, y)) && (again.value === r.value || !skipped.some((y) => same(r, y)));
  });
}
/** 저장 하나가 성공함 · 또는 앞 것이 어떻게 됐는지 아는 답이 옴(at = 그 요청을 시작한 때). 풀린(뺀) 것들의 id 를 돌려준다. 내용을 가르지 못하는 요청(파일 올릴 자리 — 이름뿐인 id)은 빼지 않는다.
 *  푸는 것: ① 모르던 바로 그 저장 ② 값을 고쳐 다시 보내며 '답을 못 받은 앞 것'이라고 열쇠를 함께 보낸 앞 저장(총괄 2027-01-01) — 서버가 앞에 들어간 줄을 찾아 이번 값으로 고쳤거나
 *  안 들어간 것을 확인했으므로 이제 안다. 앞 저장이 여러 줄이었으면 그 줄 열쇠가 모두 들어 있을 때만. past_keys(여러 명 등록) = 고치지 않고 들어갔는지만 묻는 앞 열쇠 — 답(past)을 화면이 알린다
 *  ③ 같은 줄을 고치는 저장을 값만 바꿔 다시 보낸 것(sameRow) ④ 답을 못 받은 앞 글을 함께 보낸 저장 · 학생 메모를 고쳐 다시 저장한 것(tookOver) ⑤ 같은 칸들에 표를 다시 붙여넣은 것(pasted — left = 그 답이 알린 안 넣은 칸) */
export function gotSave(id: string, at: number, left: Left = {}): string[] {
  if (!id.startsWith("[")) return [];
  const out: string[] = [], was = wasOf(id);
  for (const m of [...unsures.values()]) {
    if (at <= m.at || !settles(m.id, id, was, left)) continue;
    m.ok = true; unsures.delete(m.id); out.push(m.id);
  }
  return out;
}
/** 답을 못 받은 앞 열쇠를 들고 온 저장이면 그 열쇠들 — 여러 줄 가운데 안 고친 줄은 앞 열쇠 그대로(own) */
const wasOf = (id: string): Set<string> => { const k = keysOf(id); return new Set(k.was.length ? [...k.was, ...k.own] : []); };
/** 저장 now 가 되면 앞 저장 old 가 어떻게 됐는지 아는가(위 ① ~ ⑤) */
function settles(old: string, now: string, was: Set<string>, left: Left): boolean {
  const own = was.size && old !== now ? keysOf(old).own : [];
  return old === now || own.length > 0 && own.every((k) => was.has(k)) || sameRow(old, now) || tookOver(old, now) || pasted(old, now, left);
}

// ── 안 된 저장의 붉은 알림(오른쪽 아래)을 언제 거두는가(총괄 2027-01-01): 같은 저장이 다시 되어 서버가 받아 주면. 알림에는 글만 있으므로 까닭 글로 잇는다 ──
/** 안 된 저장 하나. at = 안 됨을 안 때(performance) · wall = 같은 때의 시각(알림의 data-at 과 견줌) · unsure = 들어갔는지 모름 · ok = 그 뒤에 됨 · of = 대상을 가르는 칸(saidAs) */
interface Refused { id: string; msg: string; at: number; wall: number; unsure: boolean; ok: boolean; of?: string[] }
let refused: Refused[] = [];
/** 떠 있는 붉은 알림 가운데 거둘 수 있는 것. 누를 단추가 있는 알림([다시 열기] 등 — 쓰던 값을 쥐고 있다) · 꼭 볼 알림 · 커서가 든 알림은 저장이 되어도 둔다 */
const redToasts = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>("#toasts > .toast.bad:not(.out):not([data-keep]):not(:focus-within)")].filter((el) => !el.querySelector(".toast-act"));
/** 저장 하나가 안 됨. 알림이 이미 없어진 앞 실패는 잊는다(닫은 알림 때문에 뒤의 같은 글 알림이 못 걷히지 않게). 1초 안의 것은 알림이 아직 안 떴을 수 있어 남긴다 */
export function refuseSave(id: string, msg: string, unsure: boolean): void {
  const at = performance.now(), shown = redToasts().map((el) => el.dataset.msg ?? "");
  refused = refused.filter((x) => at - x.at < 1000 || shown.some((t) => t.includes(x.msg)));
  if (msg) refused.push({ id, msg, at, wall: Date.now(), unsure, ok: false });
}
/** 서버가 200 으로 답하며 받지 않은 저장("그사이 다른 분이 고쳤습니다" 류 — api.ts notSaved). 답에 까닭 글이 없어 이 표로 적어 두고, 화면이 saidAs 로 제 글을 이어 준다 */
const DECLINED = "\u0000";
export const declineSave = (id: string): void => refuseSave(id, DECLINED, false);
/** 화면이 지은 글(text)로 저장이 안 됐다고 알릴 때: 방금 안 된 그 저장을 이 글로도 찾게 하고 글을 그대로 돌려준다 — toast(saidAs("…"), "bad").
 *  답을 받은 바로 뒤, 다시 부르기(await) 전에 부른다. 함께 안 된 저장이 있으면 어느 것의 글인지 모르므로 모두 되어야 거둔다.
 *  why = 서버가 오류로 막은 까닭 글(errMsg). 없으면 200 으로 답하며 받지 않은 것("그사이 다른 분이 고쳤습니다" 류).
 *  of = 대상을 가르는 칸 이름들(예: ["attempt_id"] · ["grade"]). 적으면 값은 보지 않고 대상만 같아도 같은 저장으로 본다.
 *    그 저장이 대상의 전부를 한 번에 보내는 자리에서만 적는다. 칸 하나씩 보내는 자리에서는 칸 이름까지 적는다(["attempt_id", "field"]) — 다른 칸이 저장됐다고 안 들어간 칸의 알림이 걷히면 안 된다.
 *    줄 번호(id)와 판(ver), 또는 칸 하나(value · from)를 보내는 저장은 적지 않아도 알아본다(sameRow) */
export function saidAs(text: string, { why = DECLINED, of }: { why?: string; of?: string[] } = {}): string {
  const at = performance.now(), mine = refused.filter((x) => !x.ok && x.msg === why && at - x.at < 1000);
  for (const x of mine) x.of ??= of; // 글에 까닭이 함께 들었으면 까닭으로 적은 것도 이 알림에 걸린다
  if (why === DECLINED) refused = refused.filter((x) => !mine.includes(x)); // 이 글이 가져간 것 — 바로 뒤에 난 다른 저장의 글이 또 가져가지 않게
  refused.push(...mine.map((x) => ({ ...x, msg: text, of })));
  return text;
}
/** 보낼 때마다 바뀌는 칸을 뺀 내용: 막힌 것을 그대로 다시 누른 저장은 이것이 같다. 무작위 열쇠 · 화면이 본 판이나 앞 값(from) · 옮길 때 화면이 본 옆 줄(over) · 물어 보고 확인했다는 표시 */
const SEND_KEYS = new Set(["client_key", "was_keys", "req", "ver", "draft_ver", "from_ver", "stamp", "base", "base_at", "from", "over", "dup_ok", "memo_ok", "force", "acks", "avg_seen", "took", "took_seen", "seen", "check", "ask_grade"]);
const bare = (id: string): string => JSON.stringify(JSON.parse(id), (k, v: unknown) => SEND_KEYS.has(k) ? undefined : v);
/** 대상이 같은 저장: 동작 · 작업공간과 자리가 적은 대상 칸(of)들이 모두 같음 — 값은 보지 않는다 */
function sameTarget(old: string, now: string, of: string[] = []): boolean {
  const [a, w, o] = JSON.parse(old) as [string, unknown, Row], [b, x, n] = JSON.parse(now) as [string, unknown, Row];
  return of.length > 0 && a === b && w === x && plain(o) && plain(n) && of.every((k) => o[k] != null && o[k] === n[k]);
}
/** 저장 하나(id, 시작한 때 at)를 서버가 받음 → 그것과 같은 앞 저장에 '됨'을 적는다. 하나라도 있으면 true.
 *  서버가 답하고 막은 저장: 들어가지 않은 것이 확실하므로 내용이 같으면 같은 저장이다. 들어갔는지 모르는 저장: 띠와 똑같이 그 값이 어떻게 됐는지 아는 저장(settles)만 */
export function acceptSave(id: string, at: number, left: Left = {}): boolean {
  if (!id.startsWith("[") || !refused.length) return false;
  const was = wasOf(id), same = bare(id); let hit = false;
  for (const x of refused) if (!x.ok && at > x.at && x.id.startsWith("[") && (settles(x.id, id, was, left) || !x.unsure && (bare(x.id) === same || sameTarget(x.id, id, x.of)))) hit = x.ok = true;
  return hit;
}
/** 이제 거둬도 되는 붉은 알림: 그 글로 알렸을 앞 실패가 모두 그 뒤에 됐을 때만. 같은 글로 안 된 다른 저장이 하나라도 남았거나(합쳐진 알림),
 *  같은 글로 못 받은 읽기가 이 화면에 남았거나, 어느 저장의 것인지 모르면 둔다 */
export function doneToasts(): HTMLElement[] {
  const all = redToasts(), out = all.filter((el) => {
    const text = el.dataset.msg ?? "", mine = refused.filter((x) => x.wall <= Number(el.dataset.at) && text.includes(x.msg));
    return mine.length > 0 && mine.every((x) => x.ok) && !lostReads().some((x) => !x.band && text.includes(x.msg));
  }), left = all.filter((el) => !out.includes(el)).map((el) => el.dataset.msg ?? "");
  refused = refused.filter((x) => !x.ok || left.some((t) => t.includes(x.msg))); // 풀린 실패는 알림과 함께 잊는다 — 뒤에 난 같은 글의 다른 알림을 이것으로 거두지 않게
  return out;
}
/** 띠로 알린, 아직 모르는 저장 가운데 가장 나중 것 */
export const lostSave = (): Unsure | undefined => [...unsures.values()].filter((x) => x.band).at(-1);
/** 띠를 거둠(닫기 · 주소 바뀜): 띠로 알린 표시를 모두 내린다 */
export const unbandAll = (): void => { for (const x of [...missed.values(), ...unsures.values()]) x.band = false; };
/** 주소에서 화면만(조건 ? 뒤는 뺌) */
export const whereOf = (u: string): string | undefined => u.split("#")[1]?.split("?")[0];
/** 사람이 다른 화면으로 옮겼는가 — 이때만 띠를 모두 거둔다. 조건(? 뒤)만 바뀌었거나 화면이 주소를 스스로 바꿔 적은 것(route.ts replaceHash — isTrusted 가 거짓)이면 저장의 띠는 두고 불러오기의 띠만 거둔다 */
export const wentAway = (e: HashChangeEvent): boolean => e.isTrusted && whereOf(e.oldURL) !== whereOf(e.newURL);
/** 불러오기의 띠만 거둠(조건만 바뀜 · 화면이 주소를 바꿔 적음): 앞 조건으로 돌아왔을 때 옛 띠가 다시 살아나지 않게 */
export const unbandReads = (): void => { for (const x of missed.values()) x.band = false; };
