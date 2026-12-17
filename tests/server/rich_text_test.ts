// 서식 글 거름(lib/rich_text.ts) 시험 — DB 가 필요 없다. 화면(shared/ui/rich·rich_edit)과 서버 저장·응시 화면 보내기가 같은 파일을 쓴다.
//   ① 허용한 태그(b i u s sub sup ul ol li br)만, 속성 없이 남는다 ② 위험한 글(스크립트·이벤트·주소)은 글자로도 태그로도 실행될 자리가 없다
//   ③ 붙여넣기 모양(글자 모양 style·워드·구글 문서)의 굵게·기울임·밑줄은 태그로 살린다 ④ 거른 글을 다시 걸러도 같다(무작위 글 2만 건)
import { strictEqual, ok, deepStrictEqual } from "node:assert";
import { cleanRich, richPlain, richTree, unEntity } from "../../supabase/functions/api/lib/rich_text.ts";

/** 결과에 남아도 되는 꼴: 허용 태그(속성 없음)·<br>·글자·문자 참조. 맨 < 와 따옴표 속 태그는 없어야 한다 */
const SAFE = /^(?:<\/?(?:b|i|u|s|sub|sup|ul|ol|li)>|<br>|&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});|[^<>&])*$/;
const safe = (raw: string) => {
  const out = cleanRich(raw);
  ok(SAFE.test(out), `허용 밖 글이 남음: ${JSON.stringify(raw)} → ${JSON.stringify(out)}`);
  strictEqual(cleanRich(out), out, `다시 거르면 달라짐: ${JSON.stringify(raw)}`);
  return out;
};

Deno.test("① 허용 태그만 남고 속성은 모두 빠진다", () => {
  strictEqual(safe("<u>밑줄</u> 과 <b>굵게</b>"), "<u>밑줄</u> 과 <b>굵게</b>");
  strictEqual(safe("<strong>A</strong><em>B</em><ins>C</ins><del>D</del>"), "<b>A</b><i>B</i><u>C</u><s>D</s>");
  strictEqual(safe("<B CLASS=x>큰 글자</B>"), "<b>큰 글자</b>");
  strictEqual(safe("H<sub>2</sub>O · x<sup>2</sup>"), "H<sub>2</sub>O · x<sup>2</sup>");
  strictEqual(safe("<ul><li>하나</li><li>둘</li></ul>"), "<ul><li>하나</li><li>둘</li></ul>");
  strictEqual(safe("<p>첫 줄</p><p>둘째 줄</p>"), "첫 줄<br>둘째 줄");
  strictEqual(safe("가<br/>나<BR>다"), "가<br>나<br>다");
  strictEqual(safe("<div><br></div><div><br></div><div><br></div>끝"), "끝");
  strictEqual(safe("<b>열고 안 닫음"), "<b>열고 안 닫음</b>");
  strictEqual(safe("<b><i>엇갈림</b></i>"), "<b><i>엇갈림</i></b>");
  strictEqual(safe("<b></b>빈 태그<u> </u>"), "빈 태그<u> </u>");
  strictEqual(safe("<보기> a < b > c"), "&lt;보기&gt; a &lt; b &gt; c");
  strictEqual(safe("Tom & Jerry &amp; &lt;b&gt;"), "Tom &amp; Jerry &amp; &lt;b&gt;");
});

Deno.test("② 위험한 글은 실행될 자리가 없다(스크립트·이벤트·주소·숨긴 태그)", () => {
  const cases: [string, string][] = [
    ["<script>alert(1)</script>문항", "문항"],
    ["<SCRIPT SRC=//x.example/a.js></SCRIPT>", ""],
    ["<img src=x onerror=alert(1)>그림", "그림"],
    ["<svg onload=alert(1)><circle/></svg>뒤", "뒤"],
    ["<svg/onload=alert(1)>", ""],
    ["<a href=\"javascript:alert(1)\">눌러</a>", "눌러"],
    ["<b onclick=\"alert(1)\" style=\"x:expression(alert(1))\">굵게</b>", "<b>굵게</b>"],
    ["<u onmouseover='alert(1)'>밑줄</u>", "<u>밑줄</u>"],
    ["<iframe src=\"data:text/html,<script>alert(1)</script>\"></iframe>끝", "끝"],
    ["<style>*{display:none}</style>보임", "보임"],
    ["<!-- <script>alert(1)</script> -->주석 뒤", "주석 뒤"],
    ["<<script>alert(1)//<</script>", "&lt;"],
    ["<scr<script>ipt>alert(1)</script>", "ipt&gt;alert(1)"],
    ["<b title=\"a>b\" onclick=x>글</b>", "<b>글</b>"],
    ["<math><mi xlink:href=\"javascript:alert(1)\">x</mi></math>뒤", "뒤"],
    ["<object data=x></object><embed src=x>끝", "끝"],
    ["<textarea><img src=x onerror=alert(1)></textarea>끝", "끝"],
    ["<details open ontoggle=alert(1)>열림</details>", "열림"],
    ["<b>안</b><script>", "<b>안</b>"],
    ["<![CDATA[<script>alert(1)</script>]]>뒤", "뒤"],
  ];
  for (const [raw, want] of cases) strictEqual(safe(raw), want, raw);
  // 문자 참조로 숨긴 태그는 풀어도 글자다(화면은 나무의 글자를 글자로만 그린다)
  strictEqual(safe("&lt;script&gt;alert(1)&lt;/script&gt;"), "&lt;script&gt;alert(1)&lt;/script&gt;");
  deepStrictEqual(richTree("&lt;img src=x onerror=alert(1)&gt;"), ["<img src=x onerror=alert(1)>"]);
});

Deno.test("③ 붙여넣기 모양: 글자 모양의 굵게·기울임·밑줄은 태그로, 나머지는 뺀다", () => {
  strictEqual(safe("<span style=\"text-decoration: underline\">밑줄</span>"), "<u>밑줄</u>");
  strictEqual(safe("<span style=\"font-weight:700;font-style:italic;color:red\">둘</span>"), "<b><i>둘</i></b>");
  strictEqual(safe("<span style='text-decoration-line: underline; font-size: 20px'>워드</span>"), "<u>워드</u>");
  strictEqual(safe("<span style=\"font-weight:400\">보통</span>"), "보통");
  // 워드: 문단·o:p·lang
  strictEqual(safe("<p class=MsoNormal><b><span lang=EN-US>Hi</span></b><o:p></o:p></p><p class=MsoNormal>there</p>"), "<b>Hi</b><br>there");
  // 구글 문서: 전체를 굵기 보통 <b> 로 감쌈 — 굵게가 되면 안 된다
  strictEqual(safe("<b style=\"font-weight:normal;\" id=\"docs-internal-guid-1\"><span style=\"font-weight:700\">굵게</span><span style=\"font-weight:400\"> 보통</span></b>"), "<b>굵게</b> 보통");
  strictEqual(safe("<font color=red face=x>글꼴</font>"), "글꼴");
  strictEqual(safe("<table><tr><td>칸1</td><td>칸2</td></tr></table>"), "칸1칸2");
});

Deno.test("나무·글자: 줄바꿈 글자와 <br> 은 줄, 문자 참조는 풀림", () => {
  deepStrictEqual(richTree("가\n<u>나</u><br>다"), ["가\n", { t: "u", k: ["나"] }, "\n다"]);
  deepStrictEqual(richTree("<b>a<i>b</i></b>"), [{ t: "b", k: ["a", { t: "i", k: ["b"] }] }]);
  strictEqual(richPlain("<u>밑줄</u> 친 <b>낱말</b>&nbsp;&amp; 끝<br>둘째"), "밑줄 친 낱말 & 끝 둘째");
  strictEqual(richPlain(""), "");
  strictEqual(unEntity("&#65;&#x42;&middot;&unknown;&#0;"), "AB·&unknown;");
});

Deno.test("④ 무작위 글 2만 건: 결과는 늘 허용 꼴이고 다시 걸러도 같다", () => {
  const BITS = ["<", ">", "</", "/>", "\"", "'", "=", " ", "\n", "&", "#", ";", "x", "가", "b", "u", "i", "li", "ul", "p", "div", "br", "script", "style", "img", "svg",
    " onerror=", " style=\"font-weight:700\"", " style='text-decoration:underline'", "<!--", "-->", "<![CDATA[", "]]>", "<?", "&lt;", "&#60;", "&#x3c;", "javascript:", "<b>", "</b>", "<u>", "</u>"];
  let a = 20261218 >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let n = 0; n < 20000; n++) {
    let s = "";
    const len = 1 + Math.floor(rnd() * 30);
    for (let k = 0; k < len; k++) s += BITS[Math.floor(rnd() * BITS.length)];
    const out = safe(s);
    // 나무에는 허용 태그만
    const walk = (ns: ReturnType<typeof richTree>): void => { for (const x of ns) if (typeof x !== "string") { ok(["b", "i", "u", "s", "sub", "sup", "ul", "ol", "li"].includes(x.t)); walk(x.k); } };
    walk(richTree(out));
  }
});
