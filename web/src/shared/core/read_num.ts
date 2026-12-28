// 붙여넣은 글을 숫자로 읽기(화면 없이 쓰는 셈만). 숫자 칸 지킴이(ui/numguard.ts)와 표 붙여넣기가 같이 쓴다.
/** 붙여넣은 글 → 숫자 글(전각 · 앞뒤 빈칸 · 천 단위 쉼표 · 뒤에 붙은 단위를 떼고 읽음). 숫자로 읽을 수 없으면 null */
export function readNum(text: string): string | null {
  let s = text.normalize("NFKC").replace(/\u2212/g, "-").trim().replace(/\s*(점|회|번|차|분|시간|명|원|개|주|년|학년도)$/, "");
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  return /^-?(\d+(\.\d+)?|\.\d+)$/.test(s) ? s : null;
}
