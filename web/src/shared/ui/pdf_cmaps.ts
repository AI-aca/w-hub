// 한글 글자표(pdf.js 꾸러미에 든 것 — 어도비 Korea1 묶음): 글꼴을 넣지 않은 한글 PDF 의 글자 번호를 글자로 바꾸는 표. 없으면 그 글자가 빈칸으로 나온다.
//   pdf_view.ts 가 그런 PDF 를 만났을 때만 이 파일과 필요한 표 한두 개를 받는다(표 하나가 조각 파일 하나). 중국어 · 일본어 표는 싣지 않는다.
const TABLES = import.meta.glob<string>("../../../../node_modules/pdfjs-dist/cmaps/{KSC,UniKS,Adobe-Korea1}*.bcmap", { query: "?url&inline", import: "default" });

/** filename = 'KSCms-UHC-H.bcmap' 꼴. 없는 표거나 받지 못하면 던진다(pdf.js 가 그 글자만 비우고 계속 그린다) */
export async function cmapBytes(filename: string): Promise<Uint8Array> {
  const get = Object.entries(TABLES).find(([p]) => p.endsWith(`/${filename}`))?.[1];
  if (!get) throw new Error(`싣지 않은 글자표: ${filename}`);
  const u = await get(); // data:…;base64,…
  return Uint8Array.from(atob(u.slice(u.indexOf(",") + 1)), (c) => c.charCodeAt(0));
}
