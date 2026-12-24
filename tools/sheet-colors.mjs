// 결과지·분석지 색 검사(docs/화면_기준.md '결과지 · 분석지'): 종이로 나가는 화면의 CSS·그림(SVG) 코드에서 색을 직접 적으면 걸린다.
// 색은 web/src/shared/styles/print.css 한 벌에만 있다. arch-check.mjs 의 규칙 sheet-colors 가 부른다. 예외는 아래 SKIP 한곳에 까닭과 함께.
import { NAMED } from "./design-tokens.mjs";

/** 결과지 파일(이름으로): 종이 모양 CSS · 종이에 들어가는 그림과 조각 */
const FILES = /^web\/src\/(?:areas\/(?:diag\/report[\w-]*|scores\/report[\w-]*|class\/(?:report[\w-]*|charts|syllabus|letter[\w-]*)|admission\/(?:report|essay|basis|dgframe|essayview|iq|iqview|stu|stupaper)|daily\/(?:daily|cards)|analysis\/(?:analysis|paper_\w+|report|stats))|shared\/(?:ui\/(?:paper|chart)|styles\/paper))\.(?:ts|css)$/;
/** 새 결과지는 이름을 적어 두지 않아도 걸리게: 공용 종이 틀이나 결과지 쪽 class 를 쓰는 화면 코드 */
const PAPER = /\bpaperSheet\(|class="?(?:mrp|dg-page)\b/;
/** 예외(한곳에). part 가 있으면 그 파일에서 그 부분만 보지 않는다. 로고는 그림 파일이라 코드에 색이 없어 예외가 필요 없다 */
export const SKIP = [
  { files: /^web\/src\/areas\/analysis\/paper_export\.ts$/, why: "내신 저장 그림의 쪽 번호 글자(D-13 원본 그대로)" },
  { files: /^web\/src\/areas\/analysis\/analysis\.css$/, part: /^\.ana-paper(?:\.light)?\{[^}]*\}/gm, why: "내신 저장 그림(PNG·PDF)의 색 두 묶음만: 이미 홍보에 쓰는 그림 모양을 원본 그대로 둔다(D-13). 같은 파일의 종이(보기·인쇄)·화면 색은 본다" },
];
const RAW = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/i;
const PROP = /(?:^|[\s;"'`{(])(?:fill|stroke|color|background(?:-color)?|border(?:-[a-z]+)*|stop-color|outline|box-shadow)\s*[:=]\s*([^;}<>]*)/gi;

/** 걸린 것 ["줄 번호: 글 — 까닭"] */
export function sheetHits(src, file) {
  const skip = SKIP.filter((s) => s.files.test(file));
  if (skip.some((s) => !s.part) || !(FILES.test(file) || (/^web\/src\/.+\.ts$/.test(file) && PAPER.test(src)))) return [];
  const blank = (m) => m.replace(/[^\n]/g, " ");
  let s = src.replace(/\/\*[\s\S]*?\*\//g, blank);
  for (const k of skip) s = s.replace(k.part, blank);
  if (file.endsWith(".ts")) s = s.replace(/(^|[\s;,{}()])\/\/.*$/gm, blank);
  const hits = [];
  s.split("\n").forEach((l, i) => {
    const at = `${i + 1}줄: ${l.trim().slice(0, 80)}`;
    if (RAW.test(l)) hits.push(`${at} — 색을 직접 적음`);
    else if ([...l.matchAll(PROP)].some((m) => NAMED.test(m[1].replace(/var\([^)]*\)|\$\{[^}]*\}/g, "")))) hits.push(`${at} — 이름 색(red·white…)`);
    if (/repeating-(?:linear|radial|conic)-gradient\(/.test(l)) hits.push(`${at} — 빗금·점무늬`);
  });
  return hits;
}
