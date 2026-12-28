// 창 안의 긴 글 칸([저장]을 눌러야 보내는 칸): 한도를 넘긴 글을 브라우저가 말없이 자르지 않게 maxlength 를 쓰지 않고, 쓴 글을 칸에 남긴 채
//   빨간 칸 · 칸 옆 '저장 안 됨 · 몇 자까지' · [저장] 때 알림으로 알린다(틀102). 까닭 보관과 모양은 kept_text.ts 것 그대로.
//   칸을 벗어나면 바로 저장하는 칸은 쓰지 않는다(서버가 거절한 글을 cellSave · kept_text 가 남긴다).
import { nothing, type TemplateResult } from "lit-html";
import { ApiError } from "../core/api";
import { keptTexts } from "./kept_text";
import { bandSaid, toast } from "./ui";

const KT = keptTexts("long");
/** 서버와 같은 셈(lib/util.ts strIn): 앞뒤 빈칸을 빼고 한글을 합친 글자 수 */
const len = (v: string): number => [...v.normalize("NFC").trim()].length;

/** spec = 칸 → [서버와 같은 말머리("내용은"), 한도]. 창을 닫을 때 clear 를 부른다(onClose) — 남으면 새로 고칠 때 괜히 묻는다 */
export function longCells<K extends string>(name: string, spec: Record<K, readonly [string, number]>) {
  const id = (k: K) => `${name}:${k}`;
  let told = ""; // [저장] 때 알린 글 — 줄여서 맞추면 접는다
  return {
    /** 칸을 고칠 때마다: 한도를 넘거나 다시 맞으면 redraw */
    input(k: K, v: string, redraw: () => void): void {
      const [what, max] = spec[k], n = len(v), was = KT.take(id(k))?.why;
      if (n > max) KT.keep({ key: id(k), raw: v, label: what }, new ApiError(`${what} ${max.toLocaleString()}자까지입니다(지금 ${n.toLocaleString()}자).`, "bad", 400));
      if (told && told !== `저장하지 않았습니다. ${KT.get(id(k))?.why}`) { bandSaid(told); told = ""; }
      if (was !== KT.get(id(k))?.why) redraw();
    },
    bad: (k: K): "true" | typeof nothing => (KT.get(id(k)) ? "true" : nothing),
    why: (k: K): TemplateResult | typeof nothing => KT.why(id(k)),
    /** 넘긴 칸이 있으면 알리고 그 칸으로 — true 면 보내지 않는다. k = 그 칸만(한 창에 저장이 여럿일 때) · quiet = 칸 아래 글이 이미 보여 알림은 띄우지 않고 그 칸으로만 */
    stop(k?: K, quiet = false): boolean {
      const x = k ? KT.get(id(k)) : KT.list(`${name}:`)[0];
      if (!x) return false;
      if (!quiet) { told = `저장하지 않았습니다. ${x.why}`; toast(told, "bad"); }
      const at = [...document.querySelectorAll("dialog[open]")].at(-1) ?? document;
      at.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return true;
    },
    clear: (): void => KT.forget(`${name}:`),
  };
}
