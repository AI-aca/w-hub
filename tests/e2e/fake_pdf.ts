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
