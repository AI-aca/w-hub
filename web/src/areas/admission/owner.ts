// 입시 › 올린 생기부의 이름 · 학교 확인: 목록에 같이 보일 글(원래 파일 이름 · 생기부에서 읽은 이름과 학생 이름 · 글에 없는 학교 · 누가 맞다고 했는지)과 [이 학생 것이 맞음].
//   판정 · 막기는 서버(lib/admission_owner.ts)가 한다. 여기는 한 명 화면(recfiles.ts, 작업공간 A · B) · 일괄 화면(bulk.ts) · 결과 화면이 같이 쓰는 보이기뿐.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { ask, errMsg, toast, ymd } from "../../shared/ui/ui";
import type { OwnerInfo } from "./state";

export const OWNER_OK = "이 학생 것이 맞음";
/** 결과 화면 · 진단 기록 · 목록에 붙는 표시(진단은 그대로 둔다) */
export const ASK_TEXT = "이 진단에 쓴 생기부에 학생 이름이나 학교가 없습니다. 다른 학생의 생기부인지 확인해 주세요. 맞으면 [생기부 진단]의 올린 생기부에서 [이 학생 것이 맞음]을 누르면 이 표시가 없어집니다.";
export const askChip = (): TemplateResult => html`<span class="chip warn" data-act="owner-ask" title=${ASK_TEXT}>확인 필요</span>`;
export const askNote = (): TemplateResult => html`<div class="callout al-in noprint" role="note" aria-label="생기부 이름 확인">${ASK_TEXT}</div>`;

/** 글자 수가 같으면 다른 글자만 굵게(한 글자 오타를 바로 알아보게) */
const diff = (a: string, b: string): TemplateResult => (a.length === b.length ? html`${[...a].map((c, i) => (c === b[i] ? c : html`<b class="own-x">${c}</b>`))}` : html`${a}`);
const names = (f: OwnerInfo, name: string): TemplateResult => html`생기부에서 읽은 이름 ${f.read_name ? diff(f.read_name, name) : "못 읽음"} / 학생 이름 ${diff(name, f.read_name || name)}`;
const has = (f: OwnerInfo, k: string) => (f.check_why ?? "").split(",").includes(k);
/** 무엇이 없는지: 이름이면 두 이름 나란히 · 학교면 등록한 학교 이름 · 둘 다면 두 줄 */
const whyLines = (f: OwnerInfo, name: string, school: string): TemplateResult =>
  html`${has(f, "name") ? names(f, name) : nothing}${has(f, "name") && has(f, "school") ? html`<br>` : nothing}${has(f, "school") ? html`학생 학교 <b class="own-x">${school}</b> — 생기부 글에 없음` : nothing}`;
/** [맞음]을 누른 뒤의 글(한 명 화면 · 일괄 화면이 같이 씀): 누른 사람의 이름 */
export const okText = (by?: string): string => `${by || "선생님"} 확인(맞음)`;
/** 파일 이름 아래 줄: 원래 파일 이름 · 확인 필요(무엇이 없는지) · 맞다고 한 사람. school = 등록한 학교 이름 */
export function ownerNote(f: OwnerInfo, name: string, school: string): TemplateResult {
  return html`${f.src_name ? html`<div class="note">올린 파일: ${f.src_name}</div>` : nothing}
    ${f.check === "ask" ? html`<div class="own-ask"><span class="chip warn">확인 필요</span> ${whyLines(f, name, school)}</div>`
      : f.check === "yes" ? html`<div class="note">${whyLines(f, name, school)}${f.check_why ? " → " : nothing}${okText(f.check_by)}${f.check_at ? ` ${ymd(f.check_at)}` : ""}</div>` : nothing}`;
}
/** 까닭을 글로(일괄 올리기의 줄 · 묻는 창) */
export const whyText = (f: OwnerInfo, name: string, school: string): string =>
  [has(f, "name") ? `생기부에서 읽은 이름 ${f.read_name || "못 읽음"} / 학생 이름 ${name}` : "", has(f, "school") ? `학생 학교 ${school} — 생기부 글에 없음` : ""].filter(Boolean).join(" · ");
/** [이 학생 것이 맞음]: 한 번 묻고 서버에 남긴다(이름 · 학교 함께 풀림). why = 무엇이 없는지. 돌려줌 = 남겼는지 */
export async function ownerOk(id: number, why: string): Promise<boolean> {
  if (!await ask("이 학생의 생기부가 맞나요?", `${why}. 맞다고 하면 이 생기부로 진단하고 예상질문을 만들 수 있고, 누가 확인했는지 남습니다.`, OWNER_OK)) return false;
  try { await api("admRecordOwnerOk", { record_file_id: id }); toast("이 학생의 생기부로 확인했습니다.", "ok"); return true; } catch (e) { toast(errMsg(e), "bad"); return false; }
}
