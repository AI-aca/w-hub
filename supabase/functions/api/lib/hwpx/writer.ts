// 문항 자료로 한글 파일(.hwpx) 바이트를 만든다 — 기출분석 도구 hwpx_writer.py 의 build_hwpx 를 옮긴 것.
// 한글 프로그램 없이 파일을 직접 짓는다. 바탕(base_xml.ts, 한글이 직접 저장한 빈 문서)을 뼈대로 쓰고 모양 몇 개를 더해 본문을 채운다.
import { CONTAINER_RDF, CONTAINER_XML, CONTENT_HPF, MANIFEST_XML, MIMETYPE, SECTION_OPEN, SETTINGS_XML, VERSION_XML } from "./base_xml.ts";
import { Builder } from "./builder.ts";
import { escape, type HwpxIssue, resetIds, stripXmlBad, withIssues, withMath } from "./runs.ts";
import { buildHeader } from "./style.ts";
import { checkHwpx } from "./verify.ts";
import { zipStore, type ZipEntry } from "./zip.ts";
import type { HwpxDoc } from "./types.ts";

/** 시험지 틀을 바꾸면 올린다(원본 작성기의 틀 판과 같은 값에서 시작) */
export const FRAME_VERSION = "2026-12-11e";

const enc = new TextEncoder();

/** 문서 자료 -> .hwpx 바이트(검사 없이) */
export function buildHwpx(doc: HwpxDoc): Uint8Array {
  return withMath(doc.math !== false, () => buildHwpxNow(doc));
}
function buildHwpxNow(doc: HwpxDoc): Uint8Array {
  resetIds();
  const b = new Builder(doc);
  const paras = b.build();
  const section = SECTION_OPEN + paras.join("") + "</hs:sec>";

  const title = escape(String(doc.title || "시험지"));
  let hpf = CONTENT_HPF.replace("<opf:title/>", `<opf:title>${title}</opf:title>`);
  hpf = hpf.replace(/(<opf:meta name="creator" content="text">)[^<]*/, "$1시험지 한글 변환");
  const items = b.bins.map((x) => `<opf:item id="${x.id}" href="${x.path}" media-type="image/${x.ext === "png" ? "png" : "jpeg"}" isEmbeded="1"/>`).join("");
  hpf = hpf.replace('<opf:item id="section0"', items + '<opf:item id="section0"');

  const preview: string[] = [];
  for (const q of doc.questions || []) {
    const blk = (q.blocks || []).find((x) => x.type === "text");
    // 번호가 없으면 글만(원본은 파이썬 표기 None 이 찍혔다 — 검수 Rv264 낮음). 미리보기 글에도 XML 금지 글자는 넣지 않는다
    const no = q.number == null ? "" : String(q.number).trim(), text = stripXmlBad(String(blk?.text ?? ""));
    if (blk) preview.push(no ? `${no}. ${text}` : text);
  }
  const prv = Array.from(preview.join("\r\n")).slice(0, 1000).join("");

  const files: ZipEntry[] = [
    { name: "mimetype", data: enc.encode(MIMETYPE) },
    { name: "version.xml", data: enc.encode(VERSION_XML) },
    { name: "Contents/header.xml", data: enc.encode(buildHeader()) },
    { name: "Contents/section0.xml", data: enc.encode(section) },
    { name: "settings.xml", data: enc.encode(SETTINGS_XML) },
    { name: "Preview/PrvText.txt", data: enc.encode(prv) },
    ...b.bins.map((x) => ({ name: x.path, data: x.data })),
    { name: "Contents/content.hpf", data: enc.encode(hpf) },
    { name: "META-INF/container.xml", data: enc.encode(CONTAINER_XML) },
    { name: "META-INF/container.rdf", data: enc.encode(CONTAINER_RDF) },
    { name: "META-INF/manifest.xml", data: enc.encode(MANIFEST_XML) },
  ];
  return zipStore(files);
}

/** 번호가 있는 문항 수(파일 안 파란 번호 글자 수와 맞아야 한다) */
export const numberedQuestions = (doc: HwpxDoc) => (doc.questions || []).filter((q) => String(q.number || "").trim()).length;

/** 문서 자료 -> .hwpx 바이트. 만든 파일을 다시 열어 검사하고, 틀리면 이유를 담아 Error */
export function buildExamHwpx(doc: HwpxDoc): Uint8Array {
  return buildExamHwpxReport(doc).bytes;
}
/** buildExamHwpx + 만들면서 걸린 것(바꾸지 못해 원래 글로 남긴 수식 — 문항 번호와 함께). 화면은 내려받기 전에 이것을 알린다 */
export function buildExamHwpxReport(doc: HwpxDoc): { bytes: Uint8Array; issues: HwpxIssue[] } {
  const { out: bytes, issues } = withIssues(() => buildHwpx(doc));
  const r = checkHwpx(bytes, numberedQuestions(doc));
  if (!r.ok) throw new Error("한글 파일 검사 실패: " + r.errors.join(" / "));
  return { bytes, issues };
}
