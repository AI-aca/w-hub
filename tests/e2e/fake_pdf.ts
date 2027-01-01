// 시험용 가상 PDF(쪽마다 굵은 테두리와 영문 한 줄 "FAKE RECORD PAGE i / n", 교차 참조표까지 맞춘 정상 파일) — pdf.js 가 실제로 읽어 그릴 수 있다.
export function fakePdf(pages: number): Buffer {
  const objs: string[] = [];
  const page = (i: number) => 4 + i * 2; // 쪽 i 의 번호(그 다음 번호가 그 쪽의 그림 내용)
  const kids = Array.from({ length: pages }, (_, i) => `${page(i)} 0 R`).join(" ");
  objs.push("<< /Type /Catalog /Pages 2 0 R >>");
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`);
  objs.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  for (let i = 0; i < pages; i++) {
    const draw = `4 w 40 40 515 762 re S BT /F1 28 Tf 72 740 Td (FAKE RECORD PAGE ${i + 1} / ${pages}) Tj ET`;
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${page(i) + 1} 0 R >>`);
    objs.push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  }
  let out = "%PDF-1.4\n";
  const at: number[] = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** 글꼴을 넣지 않은 옛 방식의 한글 PDF(KSCms-UHC-H 글자 번호만 있음 — 옛 한글 · 공문 프로그램이 만들던 꼴). 글자표 없이는 글자가 빈칸으로 나온다. 쪽마다 '가상 학교 입학 요강' */
export function fakeKoPdf(): Buffer {
  const hex = "b0a1bbf320c7d0b1b320c0d4c7d020bfe4b0ad"; // CP949 '가상 학교 입학 요강'
  const draw = `BT /F1 44 Tf 60 700 Td <${hex}> Tj ET`;
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
    "<< /Type /Font /Subtype /Type0 /BaseFont /Batang /Encoding /KSCms-UHC-H /DescendantFonts [6 0 R] >>",
    "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Batang /CIDSystemInfo << /Registry (Adobe) /Ordering (Korea1) /Supplement 1 >> /FontDescriptor 7 0 R /DW 1000 >>",
    "<< /Type /FontDescriptor /FontName /Batang /Flags 6 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>"];
  let out = "%PDF-1.4\n";
  const at: number[] = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
