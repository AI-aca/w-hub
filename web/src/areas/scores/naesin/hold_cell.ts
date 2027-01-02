// 치던 칸을 지킨다: 다른 분이 줄을 넣거나 빼거나 고친 것이 실려 와 표를 다시 그려도, 이어 친 글이 치던 그 줄 · 그 학생의 것이게 한다.
//   · 윗줄이 늘고 아랫줄이 빠지거나, 첫 중학생 · 첫 고등학생이 생겨 표가 둘로 나뉘면 치던 줄이 옮겨지며 브라우저가 커서를 놓는다 → 그때까지 친 글만 저장됐다(55 를 치는데 5).
//   · 줄의 이름을 다른 분이 다른 학생으로 바꾸면 줄 번호는 그대로라, 가두리에게 친 점수가 묻지 않고 가세나에게 들어갔다.
import { html } from "lit-html";
import { josa } from "../../../shared/core/josa";
import { cursorTo } from "../../../shared/ui/row_carry";
import { pressEnd } from "../../../shared/ui/leave_wait";
import { ask, toast } from "../../../shared/ui/ui";
import type { Row } from "./state";
import { rowSel } from "./stay";

/** 표를 그리기 앞에 부른다: 그린 뒤 커서가 사라졌으면 그 줄의 그 칸 · 그 글자 자리로 되돌린다. unsent = 그 칸에 치던(저장하지 않은) 글인가 */
export function holdCell(unsent: (id: number, f: string) => boolean, here: (id: number) => boolean): void {
  const a = document.activeElement, tr = a?.closest<HTMLElement>("tr[data-row]");
  if (!(a instanceof HTMLInputElement) || !tr || !a.dataset.f) return;
  const id = Number(tr.dataset.row), f = a.dataset.f, s = a.selectionStart, e = a.selectionEnd, mine = unsent(id, f), text = a.value;
  queueMicrotask(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    if (!here(id)) { if (mine) toast(`치던 줄이 지워져 이 글은 저장하지 않았습니다: ‘${text}’`, "bad", { keep: true }); return; }
    const el = cursorTo(rowSel(id), { f, s, e });
    if (el instanceof HTMLInputElement) el.addEventListener("blur", () => el.dispatchEvent(new Event("change", { bubbles: true })), { once: true }); // 커서를 다시 놓으면 그 앞에 친 글은 change 가 나지 않는다(같은 글이면 저장이 저절로 거른다)
  });
}

/** 칸에 치기 시작할 때 그 줄의 학생(칸 열쇠 → 학생 번호 · 이름) */
const KID = new Map<string, { id: string | null; name: string }>();
export function kidTyped(key: string, r: Row, name: string): void { if (!KID.has(key)) KID.set(key, { id: r.student_id, name }); }
/** 고르기 칸을 펼침(@mousedown · @keydown). 마우스로 펼치면 그때 보이는 학생으로 다시 적는다 */
export function kidOpened(e: Event, key: string, r: Row, name: string): void { if (!(e instanceof KeyboardEvent)) KID.delete(key); kidTyped(key, r, name); }
export const kidLeft = (key?: string): void => { if (key === undefined) { KID.clear(); OWN.clear(); } else KID.delete(key); };
/** 치는 사이 그 줄이 다른 학생의 것이 됐으면 처음 이름(아니면 ""). 그때만 지운다: 잠깐 멈춰 저장된 뒤에도 칸을 떠날 때까지는 이어 치는 글의 학생을 안다 */
export function kidWas(key: string, r: Row): string { const k = KID.get(key); if (!k || k.id === r.student_id) return ""; KID.delete(key); return k.name; }
/** 칸을 보낼 때 함께 보내는 '화면이 보던 학생': 받기 전(5초마다 확인)에 다른 분이 바꿨으면 서버가 넣지 않고 알려 준다. own = 내가 이 줄에서 바꿔 저장했거나 답을 기다리는 학생 — 내 고침에는 묻지 않는다 */
const OWN = new Map<string, { was: string | null; now: string }>();
export const kidSaved = (key: string, was: string | number | null, now: string | null): void => { OWN.set(key, { was: was === null ? null : String(was), now: now ?? "" }); };
export function kidsOf(key: string, seen: string | null, wait?: string): (string | null)[] { const o = OWN.get(key); return [seen, ...(o && o.was === seen ? [o.now] : []), ...(wait === undefined ? [] : [wait])]; }
/** 겹침 창에서 [내 값으로 바꾸기]를 고른 뒤 보낸다(r = 창에 보인 줄): 창이 떠 있는 사이 줄의 학생이 바뀌었으면 묻는다 */
export async function asSeen(key: string, r: Row, name: string, send: () => Promise<void>): Promise<void> { kidTyped(key, r, name); const p = send(); kidLeft(key); await p; }
/** 바뀐 학생에게 넣을지 묻는다. 닫으면 넣지 않는다. picked = 고르기 칸. pressEnd = 넣은 값을 두고 묻는 것이라 화면을 옮겼어도 묻는다 */
export const askKid = (was: string, now: string, what: string, v: string, picked = false): Promise<boolean> => (pressEnd(),
  ask(`${picked ? "고르는" : "치는"} 사이 학생이 바뀌었습니다`, html`<p style="margin-top:0">다른 분이 이 줄의 학생을 <b>${was}</b>에서 <b>${now}</b>${josa(now, "으로").slice(now.length)} 바꿨습니다.</p>
    <p>${what} 칸${picked ? "에서 고른 값" : "에 친 글"}(${v})을 ${now} 학생에게 넣을까요? [넣지 않기]를 누르면 ${picked ? "고른 값" : "친 글"}은 버립니다.</p>`, "넣기", "넣지 않기"));
