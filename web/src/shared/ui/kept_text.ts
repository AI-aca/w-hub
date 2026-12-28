// 글 칸: 서버가 받지 않은 글(글자 수 넘음 등 — 400)을 버리지 않고 칸에 그대로 남긴다(틀82 · 83 · 84). 내신 성적 입력 · 모의고사 설정 · 기출 문항 입력이 같이 쓴다.
//   전에는 알림이 잠깐 뜨고 칸이 앞 글로 돌아가 쓴 글이 사라졌는데 머리에는 '저장됨'이 남았다. 숫자 · 고르기 · 날짜 칸은 쓰지 않는다.
//   그릴 때: saved 자리에 KT.raw(k, 저장된 글) — 쓰던 글 보관(drafts)이 이 글을 '칸에 보이던 글'로 삼는다. 칸 아래(줄 아래)에 KT.why(k).
//   저장할 때: 먼저 KT.take(k) — 남긴 글을 빼고 돌려준다. 돌려준 before 를 '고치기 전 값(from)'으로 보내야 그사이 다른 분이 바꾼 값을 말없이 덮지 않는다.
//   거절되면: dropped 에서 KT.keep(q, e) 가 true 면 남긴 것.
import { html, nothing, type TemplateResult } from "lit-html";
import { ApiError, token } from "../core/api";

/** raw = 쓴 글 · why = 서버가 말한 까닭 · before = 이 글을 고치기 전에 본 저장된 값 */
export interface KeptText { raw: string; why: string; label: string; before: unknown }
const ALL = new Map<string, KeptText>(); // 칸 이름에 시험 번호 · 종류가 들어 있어 화면끼리 겹치지 않게 앞말(kind)을 붙인다
token.onChange(() => ALL.clear()); // 앞 사람 글이 뒷사람에게 보이지 않게
/** 저장하지 않은 글이 남아 있으니 창을 닫거나 새로 고칠 때 묻는다 */
export const keptAny = (): boolean => ALL.size > 0;

/** 칸 아래 '저장 안 됨 · 까닭' 글의 모양(까닭을 따로 들고 있는 화면도 같은 모양으로 — 일일보고 설정) */
export const whyNote = (why: string): TemplateResult => html`<span class="note" role="alert" data-testid="kept-why" style="color:var(--bad)"><b>저장 안 됨</b> · ${why} 쓴 글은 칸에 그대로 있습니다.</span>`;

export function keptTexts(kind: string) {
  const id = (k: string) => `${kind}|${k}`;
  return {
    /** 거절된 글이면(400 · 같은 줄이 이미 있음 dup_row) 남기고 true. 충돌(409) · 권한 · 없어진 줄은 남기지 않는다(따로 묻거나 새로 받는다) */
    keep(q: { key: string; raw: string; label: string; before?: unknown }, e: unknown): boolean {
      if (!(e instanceof ApiError) || (e.status !== 400 && e.code !== "dup_row")) return false;
      ALL.set(id(q.key), { raw: q.raw, why: noRow(e.message), label: q.label, before: q.before });
      return true;
    },
    take(k: string): KeptText | undefined { const x = ALL.get(id(k)); ALL.delete(id(k)); return x; },
    get: (k: string): KeptText | undefined => ALL.get(id(k)),
    raw: (k: string, saved: string): string => ALL.get(id(k))?.raw ?? saved,
    /** 이 앞말로 시작하는 칸(시험 하나 · 줄 하나)에 남은 글 */
    list: (prefix: string): KeptText[] => [...ALL].filter(([k]) => k.startsWith(id(prefix))).map(([, v]) => v),
    /** 줄 · 시험을 지웠을 때 */
    forget(prefix: string): void { for (const k of [...ALL.keys()]) if (k.startsWith(id(prefix))) ALL.delete(k); },
    /** 칸 곁에 붙이는 까닭(글이 길어 높아지는 칸은 칸 위에 — 아래에 두면 화면 밖으로 밀린다) */
    why(k: string): TemplateResult | typeof nothing {
      const x = ALL.get(id(k));
      return x ? whyNote(x.why) : nothing;
    },
  };
}
/** 까닭 글 앞의 "1번째 줄(번호 1) "을 뺀다: 줄은 화면이 지금 자리로 적는다(줄 번호가 두 번 나오고, 줄을 옮기면 옛 번호로 남던 것) */
export const noRow = (m: string): string => m.replace(/^\d+번째 줄(\([^)]*\))? /, "");
/** 머리의 '저장 안 됨'을 누르면 첫 빨간 칸으로 */
export function toBadCell(): void {
  const el = document.querySelector<HTMLElement>('main [aria-invalid="true"]');
  el?.scrollIntoView({ block: "center" }); el?.focus();
}
export const keptDetail = (l: KeptText[]): string => `저장하지 않은 글 ${l.length}칸 · 누르면 그 칸으로 갑니다\n${l.map((x) => `${x.label}: ${x.why}`).join("\n")}`;
