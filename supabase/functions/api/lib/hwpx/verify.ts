// 만든 HWPX 를 다시 열어 검사한다: ZIP 모양(mimetype 맨 앞·무압축) · 꼭 있어야 할 파일 · XML 잘 짜임 · 그림 참조 · 문항 수.
// (원본 파이썬 작성기에는 없던 검사 — W-HUB 에서 더함)
import { zipRead } from "./zip.ts";
import { CP_QNUM } from "./style.ts";
import { xmlBadCode } from "./runs.ts";
import type { HwpxCheck } from "./types.ts";

const NAME = /^[A-Za-z_:][\w.:-]*/;

/** XML 이 잘 짜였는지(XML 1.0 금지 글자 · 여닫는 짝 · 속성 따옴표 · 겹친 속성 · & 표시 · 뿌리 하나). 틀리면 이유, 맞으면 null */
export function xmlError(xml: string): string | null {
  let i = 0, roots = 0, at = 0;
  for (const ch of xml) {
    const c = ch.codePointAt(0) ?? 0;
    if (xmlBadCode(c)) return `XML 금지 글자 U+${c.toString(16).toUpperCase().padStart(4, "0")}(${at})`;
    at += ch.length;
  }
  const stack: string[] = [];
  const badAmp = (s: string) => /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(s);
  if (xml.charCodeAt(0) === 0xfeff) i = 1;
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    const text = lt < 0 ? xml.slice(i) : xml.slice(i, lt);
    if (badAmp(text)) return `잘못된 & 표시(${i})`;
    if (!stack.length && text.trim()) return `뿌리 밖 글자(${i})`;
    if (lt < 0) break;
    if (xml.startsWith("<?", lt)) { const e = xml.indexOf("?>", lt); if (e < 0) return "닫히지 않은 <?"; i = e + 2; continue; }
    if (xml.startsWith("<!--", lt)) { const e = xml.indexOf("-->", lt); if (e < 0) return "닫히지 않은 주석"; i = e + 3; continue; }
    if (xml.startsWith("<![CDATA[", lt)) { const e = xml.indexOf("]]>", lt); if (e < 0) return "닫히지 않은 CDATA"; i = e + 3; continue; }
    if (xml.startsWith("</", lt)) {
      const m = NAME.exec(xml.slice(lt + 2, lt + 200));
      const e = xml.indexOf(">", lt);
      if (!m || e < 0 || xml.slice(lt + 2 + m[0].length, e).trim()) return `닫는 표가 틀림(${lt})`;
      if (stack.pop() !== m[0]) return `짝이 안 맞는 </${m[0]}>(${lt})`;
      i = e + 1;
      continue;
    }
    const m = NAME.exec(xml.slice(lt + 1, lt + 200));
    if (!m) return `여는 표가 틀림(${lt})`;
    let j = lt + 1 + m[0].length;
    const seen = new Set<string>();
    for (;;) {
      const ws = /^\s*/.exec(xml.slice(j, j + 50));
      j += ws ? ws[0].length : 0;
      if (xml.startsWith("/>", j) || xml[j] === ">") break;
      const an = NAME.exec(xml.slice(j, j + 200));
      if (!an) return `속성이 틀림(${j})`;
      if (seen.has(an[0])) return `겹친 속성 ${an[0]}(${j})`;
      seen.add(an[0]);
      j += an[0].length;
      const eq = /^\s*=\s*/.exec(xml.slice(j, j + 20));
      if (!eq) return `속성 = 없음(${j})`;
      j += eq[0].length;
      const q = xml[j];
      if (q !== '"' && q !== "'") return `속성 따옴표 없음(${j})`;
      const e = xml.indexOf(q, j + 1);
      if (e < 0) return "닫히지 않은 속성";
      const val = xml.slice(j + 1, e);
      if (val.includes("<") || badAmp(val)) return `속성 값이 틀림(${j})`;
      j = e + 1;
    }
    if (!stack.length) roots++;
    if (roots > 1) return "뿌리가 둘 이상";
    if (xml.startsWith("/>", j)) i = j + 2;
    else { stack.push(m[0]); i = j + 1; }
  }
  if (stack.length) return `닫히지 않은 <${stack[stack.length - 1]}>`;
  if (!roots) return "뿌리 없음";
  return null;
}

const REQUIRED = ["mimetype", "version.xml", "settings.xml", "Contents/header.xml", "Contents/section0.xml", "Contents/content.hpf",
  "META-INF/container.xml", "META-INF/container.rdf", "META-INF/manifest.xml", "Preview/PrvText.txt"];

/** HWPX 바이트 검사. expectQuestions 를 주면 문항 번호 수가 같은지도 본다 */
export function checkHwpx(bytes: Uint8Array, expectQuestions?: number): HwpxCheck {
  const errors: string[] = [];
  let items;
  try { items = zipRead(bytes); } catch (e) { return { ok: false, errors: [String((e as Error).message)], questions: 0, bins: 0, names: [] }; }
  const names = items.map((x) => x.name);
  const dec = new TextDecoder("utf-8", { fatal: true });
  const get = (n: string) => items.find((x) => x.name === n);
  const first = items[0];
  if (!first || first.name !== "mimetype") errors.push("첫 항목이 mimetype 이 아님");
  else {
    if (first.method !== 0 || first.extraLen !== 0) errors.push("mimetype 이 압축되었거나 여분 칸이 있음");
    if (first.data && dec.decode(first.data) !== "application/hwp+zip") errors.push("mimetype 내용이 틀림");
  }
  for (const n of REQUIRED) if (!get(n)) errors.push(`없는 파일: ${n}`);
  if (new Set(names).size !== names.length) errors.push("같은 이름 항목이 둘 이상");
  for (const it of items) {
    if (!it.data) { errors.push(`읽을 수 없는 항목(압축 방식 ${it.method}): ${it.name}`); continue; }
    if (!it.crcOk) errors.push(`CRC 가 틀림: ${it.name}`);
    if (/\.(xml|hpf|rdf)$/.test(it.name)) {
      let s = "";
      try { s = dec.decode(it.data); } catch { errors.push(`UTF-8 아님: ${it.name}`); continue; }
      const er = xmlError(s);
      if (er) errors.push(`XML 이 틀림 ${it.name}: ${er}`);
    }
  }
  const text = (n: string) => { const d = get(n)?.data; return d ? new TextDecoder().decode(d) : ""; };
  const sec = text("Contents/section0.xml"), hpf = text("Contents/content.hpf");
  // 그림 참조: 본문 binaryItemIDRef → content.hpf 항목 → BinData 파일
  const refs = [...sec.matchAll(/binaryItemIDRef="([^"]+)"/g)].map((m) => m[1]);
  const bins = names.filter((n) => n.startsWith("BinData/"));
  for (const r of refs) {
    const m = new RegExp(`<opf:item id="${r}" href="([^"]+)"`).exec(hpf);
    if (!m) errors.push(`content.hpf 에 없는 그림: ${r}`);
    else if (!get(m[1])) errors.push(`없는 그림 파일: ${m[1]}`);
  }
  if (bins.length !== new Set(refs).size) errors.push(`그림 파일 수(${bins.length})와 본문 그림 수(${new Set(refs).size})가 다름`);
  const questions = (sec.match(new RegExp(`<hp:run charPrIDRef="${CP_QNUM}">`, "g")) || []).length;
  if (expectQuestions !== undefined && questions !== expectQuestions) errors.push(`문항 수가 다름: 파일 ${questions}, 자료 ${expectQuestions}`);
  return { ok: !errors.length, errors, questions, bins: bins.length, names };
}
