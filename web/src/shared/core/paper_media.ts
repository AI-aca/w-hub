// 종이를 그림으로 찍을 때 쓰는 @media 판정(순수 셈 — shared/ui/paper_pdf.ts). 지금 창이 아니라 인쇄할 때처럼 본다:
//   종류는 인쇄(print), 폭은 종이 폭. 휴대폰에서 저장해도 휴대폰 모양이 종이에 들어가지 않는다. 폭이 아닌 조건(움직임 줄이기 등)은 other 에 묻는다.
export function paperMedia(text: string, width: number, other: (q: string) => boolean): boolean {
  return text.toLowerCase().split(",").some((one) => {
    const s = one.trim(), not = /^not\s/.test(s);
    const ok = s.replace(/^(?:not|only)\s+/, "").split(/\s+and\s+/).every((x) => {
      const p = x.trim();
      if (!p || p === "all" || p === "print") return true;
      if (p === "screen") return false;
      const m = /^\(\s*(min|max)-width\s*:\s*([\d.]+)px\s*\)$/.exec(p);
      return m ? (m[1] === "min" ? width >= Number(m[2]) : width <= Number(m[2])) : other(p);
    });
    return ok !== not;
  });
}
