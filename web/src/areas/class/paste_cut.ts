// 글자 한도(maxlength)가 있는 칸에 더 긴 글을 붙여 넣으면 브라우저가 뒤를 말없이 자른다 → 몇 자가 빠졌는지 알린다(실전특강 화면만, 틀79~81).
import { toast } from "../../shared/ui/ui";

let on = false;
export function watchPasteCut(): void {
  if (on) return;
  on = true;
  document.addEventListener("paste", (e) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || el.maxLength < 0 || el.readOnly || !/^#\/[^/]+\/class(\/|$|\?)/.test(location.hash)) return;
    const text = (e.clipboardData?.getData("text") ?? "").replace(/\r\n?/g, "\n");
    const over = text.length - (el.maxLength - (el.value.length - ((el.selectionEnd ?? 0) - (el.selectionStart ?? 0))));
    if (over > 0) toast(`이 칸은 ${el.maxLength.toLocaleString()}자까지입니다. 붙여 넣은 글의 뒤 ${over.toLocaleString()}자가 들어가지 않았습니다.`, "bad");
  }, true);
}
