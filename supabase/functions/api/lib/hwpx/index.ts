// HWPX(한글 파일) 시험지 작성기 — 순수 TypeScript(Uint8Array), 브라우저와 Deno 에서 같이 쓴다.
// 쓰는 법: const bytes = buildExamHwpx({ title, columns: 2, questions: [...] })  → .hwpx 파일 바이트(만든 뒤 스스로 검사함)
export { buildExamHwpx, buildExamHwpxReport, buildHwpx, FRAME_VERSION, numberedQuestions } from "./writer.ts";
export { checkHwpx, xmlError } from "./verify.ts";
export { convert as latexToHwp, convertChecked as latexToHwpChecked } from "./latex_hwp.ts";
export type { HwpxIssue } from "./runs.ts";
export { type DocBlock, type QDoc, sourceQuestion } from "./source.ts";
export { measure as eqMeasure } from "./eq_measure.ts";
export { zipRead, zipStore } from "./zip.ts";
export type { HwpxBlock, HwpxCheck, HwpxDoc, HwpxQuestion } from "./types.ts";
