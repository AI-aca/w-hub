// 글자 파일 인코딩 검사(tools/arch-check.mjs 가 불러 쓴다 — npm run check 에서 자동으로 돈다).
//   utf8-no-bom         : 맨 앞 BOM(EF BB BF)이 없어야 한다.
//   utf8-valid          : UTF-8 로 읽을 수 없는 바이트(CP949 등으로 저장한 흔적)가 없어야 한다.
//   no-replacement-char : 깨짐 문자 U+FFFD(다른 인코딩으로 읽었다가 저장하면 생김)가 없어야 한다.
// 대상: 저장소의 글자 파일(아래 TEXT_FILE). 그림·글꼴 등 바이너리는 보지 않는다. 파일 바이트를 그대로 받아 검사하는 순수 함수다.
// 자가 시험: tools/arch-samples/encoding.*(위반) · ok.encoding.*(정상) — node tools/arch-check.mjs --self

export const TEXT_FILE = /\.(astro|html|ts|tsx|js|mjs|cjs|css|json|md|txt|xml|svg|webmanifest|yml|yaml|sql|toml|csv|gs|sh|lock)$|(^|\/)\.(gitignore|gitattributes|editorconfig|npmrc|nvmrc)$/i;

const REPLACEMENT = String.fromCharCode(0xfffd);
const decoder = new TextDecoder("utf-8", { fatal: true });

/** UTF-8 이 아닌 첫 바이트의 줄 번호(1부터) */
function firstBadLine(bytes) {
  let line = 1;
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    const len = b < 0x80 ? 1 : b >= 0xc2 && b <= 0xdf ? 2 : b >= 0xe0 && b <= 0xef ? 3 : b >= 0xf0 && b <= 0xf4 ? 4 : 0;
    if (len === 0 || i + len > bytes.length) return line;
    for (let k = 1; k < len; k++) if ((bytes[i + k] & 0xc0) !== 0x80) return line;
    if (b === 0x0a) line++;
    i += len;
  }
  return line;
}

/** 파일 바이트 → 위반 목록 [{ rule, line, message }] */
export function checkEncoding(bytes) {
  const out = [];
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    out.push({ rule: "utf8-no-bom", line: 1, message: "파일 맨 앞에 BOM(EF BB BF)이 있습니다. 편집기에서 'UTF-8(BOM 없음)'으로 다시 저장하세요." });
  }
  let text;
  try {
    text = decoder.decode(bytes);
  } catch {
    out.push({ rule: "utf8-valid", line: firstBadLine(bytes), message: "UTF-8 이 아닌 바이트가 있습니다(CP949 등으로 저장한 듯 — 한글이 깨집니다). UTF-8 로 다시 저장하세요(셸 리다이렉트 > 로 만들지 말 것)." });
    return out;
  }
  text.split("\n").forEach((l, i) => {
    if (l.includes(REPLACEMENT)) out.push({ rule: "no-replacement-char", line: i + 1, message: "깨짐 문자(U+FFFD)가 있습니다. 원래 글자로 되돌리세요(코드에서 꼭 필요하면 \\uFFFD 이스케이프로)." });
  });
  return out;
}
