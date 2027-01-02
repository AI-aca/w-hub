#!/usr/bin/env node
// W-HUB 구조 검사. 규칙을 어기면 "왜 안 되는지 + 어떻게 고치는지"를 알려 준다.
// 같은 지적을 두 번 하게 되면 여기에 규칙을 추가하고, tools/arch-samples 에 위반 표본도 하나 넣는다.
//   node tools/arch-check.mjs            저장소 전체 검사
//   node tools/arch-check.mjs --self     위반 표본(tools/arch-samples)이 모두 걸리는지, 정상 표본(ok.*)은 안 걸리는지 확인
//   node tools/arch-check.mjs --public-names-counts   공개 금지 낱말의 지금 줄 수(파일·낱말 번호별, 기준선을 낮출 때 참고)
// 다른 도구에서 쓰기: import { pnMask } from "./arch-check.mjs" (공개 출력 가리기). 불러오기만 하면 검사를 돌리지 않는다.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import * as sql from "./sql-scan.mjs";
import { checkEncoding, TEXT_FILE } from "./encoding-check.mjs";
import { FAINT_LINE, tokenHits } from "./design-tokens.mjs";
import { sheetHits } from "./sheet-colors.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const rel = (p) => relative(ROOT, p).split(sep).join("/");

const MIG = /^supabase\/migrations\/.+\.sql$/;

/** 규칙: files(경로 판별) · bad(줄 정규식) 또는 test(내용 → 위반 목록) · why · fix */
const RULES = [
  {
    id: "no-google-storage",
    files: (f) => /^(web\/src|supabase)\//.test(f) && /\.(ts|sql|mjs)$/.test(f),
    bad: /script\.google\.com|docs\.google\.com|drive\.google\.com|sheets\.googleapis\.com|googleapis\.com\/drive|DriveApp|SpreadsheetApp|DocumentApp/,
    why: "구글 드라이브·시트·문서·GAS 에 자료를 두거나 읽지 않는다(계획서 원칙 4). 구글은 로그인에만 쓴다.",
    fix: "파일은 Supabase Storage, 자료는 Supabase 표에 둔다. 옛 시트 자료는 옮겨 오기 스크립트로 한 번만 복사한다.",
  },
  {
    id: "no-old-site-links",
    text: true, // 이진 파일(안내 그림 webm)은 건너뜀 — 압축 바이트가 우연히 옛 이름 네 글자와 같았다(PR 921 c-pick-4)
    files: (f) => /^web\/src\//.test(f),
    bad: /<iframe|ai-aca\.github\.io\/(?!w-hub)|\u0077\u006d\u006f\u0063\u006b|\u0077\u006e\u0061\u0065\u0073\u0069\u006e|\u0053\u0063\u0068\u006f\u006f\u006c-Record|\u0032\u0030\u0032\u0038\u0077\u0069\u006e|\u0032\u0030\u0032\u0037\u0053\u0043\u0049|\u0059\u0053\u0049\u0045/i,
    why: "기존 사이트를 링크·iframe 으로 붙이는 것은 통합이 아니다(계획서 원칙 6).",
    fix: "그 기능을 W-HUB 영역 화면으로 다시 만든다. 아직 못 옮긴 영역은 메뉴에 내지 않고 홈에 '옮기는 중'으로만 표시한다.",
  },
  {
    id: "no-old-supabase",
    files: (f) => /^(web\/src|supabase\/functions)\//.test(f),
    bad: /[a-z0-9]{20}\.supabase\.co/,
    why: "W-HUB 는 새 Supabase 프로젝트 하나만 쓴다. 기존 프로젝트 주소를 코드에 두지 않는다(기존 DB 는 읽기 전용 복사 대상).",
    fix: "주소는 배포 변수(VITE_API_URL)로만 넣는다. 옛 DB 읽기는 옮겨 오기 스크립트에서만 한다.",
  },
  {
    id: "browser-dialogs",
    files: (f) => /^web\/src\//.test(f),
    bad: /(^|[^.\w])(alert|confirm|prompt)\(/,
    why: "브라우저 기본 창은 화면을 멈추고 모양이 제각각이다.",
    fix: "shared/ui/ui.ts 의 ask() · toast() 를 쓴다.",
  },
  {
    id: "area-isolation",
    files: (f) => /^web\/src\/areas\//.test(f),
    test: (src, f) => {
      const me = f.split("/")[3];
      return [...src.matchAll(/from\s+"([^"]+)"/g)]
        .filter((m) => /\/areas\//.test(m[1]) || (/^\.\.\/(?!\.\.)/.test(m[1]) && !m[1].startsWith("../" + me + "/")))
        .map((m) => m[0]);
    },
    why: "영역 화면끼리 서로 가져다 쓰면 하나 고칠 때 다른 영역이 깨진다.",
    fix: "같이 쓰는 것은 web/src/shared 로 옮긴다. 다른 영역 화면으로 가려면 shared/core/route 의 href()/go() 를 쓴다.",
  },
  {
    id: "shared-no-upward",
    files: (f) => /^web\/src\/shared\//.test(f),
    bad: /from\s+"[^"]*\/(areas|shell)\//,
    why: "shared 는 맨 아래층이다. 위층(shell·areas)을 가져오면 순환이 생긴다.",
    fix: "필요한 값은 함수 인자로 받는다.",
  },
  {
    id: "actions-via-registry",
    files: (f) => /^supabase\/functions\/api\/areas\/.+\.ts$/.test(f),
    test: (src, f) => {
      const out = [];
      if (!/export default \[/.test(src)) out.push("export default [ defineAction(...) ] 없음");
      if (!f.includes("/areas/core/") && /lib\/db\.ts"/.test(src) && /\bdb\(/.test(src)) out.push("db( 직접 호출");
      if (/\.unsafe\(/.test(src)) out.push(".unsafe(");
      return out;
    },
    why: "권한 검사는 defineAction 의 who 선언으로만 한다. 직접 트랜잭션을 열거나 문자열 SQL(unsafe)을 쓰면 권한·주입 검사를 건너뛴다.",
    fix: "defineAction({ name, who: { area, need }, run: ({ tx, ws, access }) => ... }) 로 쓰고, SQL 은 tx`...` 템플릿만 쓴다.",
  },
  {
    id: "no-innerhtml",
    files: (f) => /^web\/src\/.+\.ts$/.test(f),
    bad: /\.innerHTML\s*=|insertAdjacentHTML|unsafeHTML/,
    why: "HTML 문자열을 직접 넣으면 학생 이름 같은 입력값이 코드로 실행될 수 있다.",
    fix: "lit-html 의 html`...` 템플릿으로 그린다(값은 자동으로 안전하게 들어간다).",
  },
  {
    id: "fetch-only-in-api",
    files: (f) => /^web\/src\/.+\.ts$/.test(f) && !/shared\/core\/(api|google)\.ts$/.test(f),
    bad: /\bfetch\(/,
    why: "서버 호출을 여기저기서 하면 로그인 만료·오류 처리·작업공간 붙이기가 빠진다.",
    fix: "shared/core/api.ts 의 api(\"액션\", {...}) 를 쓴다.",
  },
  {
    id: "no-any",
    files: (f) => /^(web\/src|supabase\/functions)\/.+\.ts$/.test(f),
    bad: /:\s*any\b|as any\b|<any>/,
    why: "any 는 타입 검사를 끈다. 서버 응답 모양이 바뀌어도 화면이 조용히 깨진다.",
    fix: "shared/core/types.ts 에 모양을 적거나 unknown 으로 받고 검사한다.",
  },
  {
    id: "no-timer-patch",
    files: (f) => /^web\/src\/.+\.ts$/.test(f) && !/shared\/ui\/ui\.ts$/.test(f),
    bad: /setTimeout\(|setInterval\(/,
    why: "타이머로 순서를 맞추는 땜질은 느린 컴퓨터에서 깨진다.",
    fix: "await 로 순서를 잇거나, 주기 작업은 shared 의 공용 장치로 만든다(만들 때 이 규칙 예외를 그 파일 하나로 둔다).",
  },
  {
    id: "test-port-slot",
    files: (f) => /^tests\/.+\.(ts|mjs)$/.test(f) && f !== "tests/local/ports.mjs",
    bad: /(Deno\.env\.get\(\s*"WHUB_TEST_\w*PORT\w*"\s*\)|process\.env\.WHUB_TEST_\w*PORT\w*)\s*\?\?/,
    why: "시험 가짜 서버 포트를 고정 기본값으로 두면 포트 묶음(WHUB_TEST_SLOT)이 안 먹어, 같은 PC 에서 동시에 도는 다른 전체 시험과 부딪힌다.",
    fix: "import { testPort } from \"../local/ports.mjs\"; 뒤 testPort(\"WHUB_TEST_JWKS_PORT\", 8096) 처럼 쓴다(같은 환경 변수·같은 기본값, 슬롯이면 +200씩).",
  },
  {
    id: "no-excuse-comments",
    files: (f) => /^(web\/src|supabase)\/.+\.(ts|sql)$/.test(f),
    bad: /\b(TODO|FIXME|HACK|XXX)\b|지우지 ?마/,
    why: "할 일 주석은 잊힌다. 지우지 말라는 주석은 이유 없는 코드를 남긴다.",
    fix: "할 일은 docs/feature-map.json 의 status 로 관리하고, 남겨야 할 코드는 시험으로 지킨다.",
  },
  {
    id: "input-line",
    files: (f) => /^web\/src\/.+\.ts$/.test(f),
    test: (src) => src.split("\n").filter((l) => /<(?:input|select|textarea)\b[^>]*\bstyle="[^"]*border[^";]*var\(--/.test(l) && /style="[^"]*border[^";]*var\(--(?:line2?|tr-line|brand-line)\)/.test(l) && FAINT_LINE.test(l)).map((l) => l.trim().slice(0, 100)),
    why: "입력 칸 테두리가 옅은 구분선이면 흰·회색 바탕에서 칸이 안 보인다(#154 검수 M-1). 입력 칸 테두리는 사이트 어디서나 한 값.",
    fix: "style 의 테두리를 var(--input-line) 으로(또는 테두리를 빼서 공용 칸 규칙을 따름). ",
  },
  {
    id: "sheet-colors",
    files: (f) => /^web\/src\/.+\.(?:ts|css)$/.test(f),
    test: (src, f) => sheetHits(src, f),
    why: "결과지마다 색을 따로 적으면 같은 뜻이 다른 색으로 나온다(원장님 12-24 '모든 결과지 색감 통일'). 예외는 tools/sheet-colors.mjs 의 SKIP 한곳에 까닭과 함께.",
    fix: "web/src/shared/styles/print.css 의 뜻 이름을 쓴다: var(--p-me)·var(--p-avg-all)·var(--p-avg-grp)·var(--p-total-bg)·var(--p-hi-bg)… (화면_기준 '결과지 · 분석지' 표). 막대는 무늬 없이 꽉 찬 색.",
  },
  {
    id: "design-tokens",
    files: (f) => /^web\/src\/.+\.css$/.test(f),
    test: (src, f) => tokenHits(src, f),
    why: "간격·글자·둥글기·색을 자리마다 다른 값으로 쓰면 화면마다 어긋나 조악해 보인다(화면_기준 4-1 기본 규격). 기준선 없음 — 예외는 tools/design-tokens.mjs 의 ALLOW 한곳에 까닭과 함께.",
    fix: "app.css :root 의 토큰을 쓴다: 간격 var(--sp-1~7·hair·dense), 글자 var(--fs-…), 굵기 400·600·700, 줄 높이 1·1.25·1.45·1.7, 둥글기 var(--r-…), 그림자 var(--sh-…), 색 var(--…), 겹침 var(--z-…), 화면 폭 359·767·1099·1399.",
  },
  {
    id: "max-400-lines",
    files: (f) => /^(web\/src|supabase\/functions)\/.+\.ts$/.test(f),
    test: (src) => (src.split("\n").length > 400 ? [`${src.split("\n").length}줄`] : []),
    why: "400줄 넘는 파일은 한눈에 안 들어와 고칠 때 다른 곳을 깨뜨린다.",
    fix: "탭·기능 단위로 파일을 나눈다(예: areas/scores/mock/input.ts, report.ts).",
  },
  {
    id: "rls-on-every-table",
    files: (f) => /^supabase\/migrations\/.+\.sql$/.test(f),
    test: (src) => {
      const tables = [...src.matchAll(/create table if not exists (\w+)\.(\w+)/g)].map((m) => [m[1], m[2]]);
      return tables
        .filter(([s, t]) => !new RegExp(`array\\[[^\\]]*'${t}'`).test(src) && !src.includes(`alter table ${s}.${t} enable row level security`))
        .map(([s, t]) => `${s}.${t}`);
    },
    why: "보안 규칙(RLS)이 꺼진 표는 공개 키로 읽힐 수 있다.",
    fix: "파일 아래쪽 권한 블록의 foreach 배열에 표 이름을 넣는다.",
  },
  {
    id: "no-public-bucket",
    files: (f) => MIG.test(f),
    test: (src) => sql.statements(src).filter(({ text: s, nested }) => /\b(insert into|update) storage\.buckets\b/.test(s)
      && (nested || [...s.matchAll(/\bpublic\s*=\s*([^,]+?)(?=\s*,|\s+where\b|\s+returning\b|$)/g)].some((m) => sql.truthyExpr(m[1])) || sql.insertSetsTrue(s, "storage.buckets", "public")))
      .map(hit),
    why: "공개(public) 파일 저장소는 주소만 알면 누구나 받는다. 운영 중인 옛 사이트에서 학생 파일이 든 공개 저장소가 발견됐다(11-28). DO 블록·execute 안에서 저장소를 만들거나 바꾸면 검사할 수 없으므로 그것도 막는다.",
    fix: "저장소는 public = false 로, migration 에 평범한 insert 문으로 만든다. 파일은 서버 함수가 권한을 확인한 뒤 서명된 주소(createSignedUrl, 짧은 유효 시간)로만 내준다.",
  },
  {
    id: "no-open-storage-policy",
    files: (f) => MIG.test(f),
    test: (src) => sql.statements(src).filter(({ text: s, nested }) => /^(create|alter) policy\b.*\bon storage\.objects\b/.test(s) && (nested
      || sql.policyExprs(s).some(sql.alwaysTrue)
      || (sql.policyRoles(s) ?? (/^create/.test(s) ? ["public"] : [])).some((r) => r === "public" || r === "anon"))).map(hit),
    why: "storage.objects 에 늘 참인 정책(using (true) · with check (true) · 1=1)이나 public·anon(공개 키로 접속하는 누구나) 정책을 두면 공개 키만으로 파일을 읽고 올리고 지울 수 있다. 'to' 를 빼면 public 이다. DO 블록·execute 안의 정책은 검사할 수 없어 막는다.",
    fix: "파일 읽기·올리기는 서버 함수에서만 한다(권한 확인 → 서명된 주소). 정책이 꼭 필요하면 migration 에 평범한 create policy 로, to authenticated 와 저장소·소유자 조건(bucket_id = '…' and owner = …)을 함께 적는다.",
  },
  {
    id: "no-storage-rls-off",
    files: (f) => MIG.test(f),
    test: (src) => sql.statements(src).filter(({ text: s }) => /^alter table (if exists )?(only )?storage\.(objects|buckets)\b.*\b(disable|no force) row level security\b/.test(s)).map(hit),
    why: "storage 표의 보안 규칙(RLS)을 끄면 모든 파일이 공개 키로 읽히고 지워진다.",
    fix: "storage 표의 RLS 는 건드리지 않는다. 필요한 접근은 서버 함수로 한다.",
  },
];

/** 위반 문장 보여 주기(길면 자름). DO 블록·execute 안에서 꺼낸 문장은 표시 */
const hit = ({ text, nested }) => (nested ? "[DO·execute 안] " : "") + (text.length > 160 ? text.slice(0, 160) + "…" : text);

function check(files, getSrc) {
  const errs = [];
  for (const f of files) {
    for (const r of RULES) {
      if (!r.files(f)) continue;
      const src = getSrc(f);
      if (r.text && src.includes("\0")) continue; // 0 바이트가 든 파일 = 이진(pnRead 와 같은 판정)
      const hits = r.test ? r.test(src, f) : src.split("\n").filter((l) => r.bad.test(l) && !/arch-ok/.test(l)).map((l) => l.trim());
      for (const h of hits) errs.push({ rule: r, f, h });
    }
  }
  return errs;
}

function featureMap() {
  const errs = [];
  const fm = JSON.parse(readFileSync(join(ROOT, "docs/feature-map.json"), "utf8"));
  const names = new Set();
  for (const f of walk(join(ROOT, "supabase/functions/api/areas"))) {
    for (const m of readFileSync(f, "utf8").matchAll(/name: "(\w+)"/g)) names.add(m[1]);
  }
  const mapped = new Set(fm.actions.map((a) => a.action));
  for (const n of names) if (!mapped.has(n)) errs.push(`서버 액션 ${n} 이(가) docs/feature-map.json 에 없습니다 → 어떤 옛 기능을 대신하는지(from) 적어 주세요. 새 기능이면 from: ["새 기능"].`);
  for (const a of fm.actions) if (!names.has(a.action)) errs.push(`feature-map.json 의 ${a.action} 은(는) 서버에 없습니다 → 지웠으면 표에서도 지우세요.`);
  for (const o of fm.legacy) if (!o.to || !o.status) errs.push(`옛 기능 "${o.site} ${o.feature}" 에 to·status 가 없습니다 → 옮길 영역과 상태(예정/완료)를 적으세요.`);
  return errs;
}

/** JS·TS 글에서 주석(//, /* *\/)을 빈칸으로 바꾼다. 따옴표·템플릿 글자 안의 // 는 그대로 둔다(주소 등). 줄 수는 그대로. */
function stripComments(src) {
  let out = "", i = 0, q = null;
  while (i < src.length) {
    const c = src[i], d = src[i + 1];
    if (q) {
      out += c;
      if (c === "\\") { out += d ?? ""; i += 2; continue; }
      if (c === q) q = null;
      i++;
    } else if (c === "/" && d === "/") {
      while (i < src.length && src[i] !== "\n") i++;
    } else if (c === "/" && d === "*") {
      const end = src.indexOf("*/", i + 2), stop = end < 0 ? src.length : end + 2;
      out += src.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop;
    } else {
      if (c === "\"" || c === "'" || c === "`") q = c;
      out += c;
      i++;
    }
  }
  return out;
}

/** 서버 액션 이름 → { 정의한 파일, 정의 글(다음 정의까지), student: 학생 링크 동작인지 }.
 *  defineAction({ ... name: "..." }) · defineStudentAction({ ... }) · defineDiagExamAction({ ... })(진단 고정 PC 응시, 8-B) 의 name 을 뽑는다(따옴표 종류·띄어쓰기 상관없이).
 *  supabase/functions/api 전체(lib 포함)를 본다: 동작을 lib 에 정의하고 areas 에서 다시 내보내도 빠지지 않게. */
function actionBlocks(files) {
  const out = new Map();
  for (const [f, raw] of files) {
    const src = stripComments(raw);
    // 여는 괄호와 name 사이에 다른 { } 가 없어야 한다(name 이 글자가 아닌 정의가 다음 정의의 name 을 가져가지 않게)
    const at = [...src.matchAll(/\b(defineAction|defineStudentAction|defineDiagExamAction)\(\s*\{[^{}]*?\bname\s*:\s*(["'`])(\w+)\2/g)];
    at.forEach((m, k) => out.set(m[3], { f, src: src.slice(m.index, at[k + 1]?.index ?? src.length), student: m[1] === "defineStudentAction" }));
  }
  return out;
}

/** 시험 실행 목록(tools/verify.sh · CI 작업 파일)에 이름이 있는 서버 시험 파일 → 그 파일들만 동시 시험으로 인정한다 */
function registeredTests(lists) {
  const out = new Set();
  for (const src of lists) for (const m of src.matchAll(/\b(\w+_test\.ts)\b/g)) out.add(`tests/server/${m[1]}`);
  return out;
}

/** 시험 글에서 race([...]) 로 선언한 동작 이름 → 그 시험 파일들. 실행 목록에 든 tests/server/*_test.ts 만, 주석은 빼고 본다. */
function raceDecls(tests, registered) {
  const out = new Map();
  for (const [f, raw] of tests) {
    if (!/^tests\/server\/\w+_test\.ts$/.test(f) || !registered.has(f)) continue;
    for (const m of stripComments(raw).matchAll(/(?<![.\w])race(?:<[^>()]*>)?\(\s*\[([^\]]*)\]/g)) {
      for (const [, a] of m[1].matchAll(/["'`](\w+)["'`]/g)) out.set(a, [...(out.get(a) ?? []), f]);
    }
  }
  return out;
}

// 쓰기 SQL: insert into · delete from · update 스키마.표 [별칭] set
const WRITE_SQL = /\b(insert\s+into|delete\s+from|update\s+[a-z_]+\.[a-z_]+(?:\s+(?:as\s+)?[a-z_]+)?\s+set)\b/i;
const RACE_MAP = "tests/server/race_map.json";
// 사용자가 한 일은 읽기인데 서버가 기록 때문에 DB 에 쓰는 동작(race_map 의 "저장"에 그대로 두고, 화면만 읽기로 다룬다 — 8초 [그만두기]·실패 모양).
//   칸마다 허용하는 쓰기를 정의 글 속 SQL 의 표·칸으로 판정한다(글자 일치가 아님). 정의 밖 함수(lib)가 쓰는 것은 이 검사가 보지 못한다.
//   학생_읽기: 학생 링크 동작 — 링크 확인의 마지막 사용 시각(people.student_access.last_used)만.
//   응시_열기: 진단 응시 화면 열기 — 들은 횟수 비우기(assess.attempts.audio_plays)만. 다시 불러도 결과가 같다(원장님 결정 12-28: 튕긴 학생은 다시 들음).
//   기록만_남기는_읽기: 로그인한 사람의 열기·보기 — 정의 안 쓰기 SQL 없음, 변경 기록(log() → core.audit_log)만 남김(#161 두 번째 확인 검수 낮음 3).
const READ_LIKE = {
  "학생_읽기": { student: true, who: "학생 링크 동작(defineStudentAction)", allow: [{ table: "people.student_access", cols: ["last_used"] }], allowText: "people.student_access.last_used", needLog: false },
  "응시_열기": { student: false, who: "진단 응시 동작(defineDiagExamAction)", allow: [{ table: "assess.attempts", cols: ["audio_plays", "updated_at"] }], allowText: "assess.attempts.audio_plays", needLog: false },
  "기록만_남기는_읽기": { student: false, who: "로그인 사용자 동작(defineAction)", allow: [], allowText: "변경 기록(log())", needLog: true },
};
/** 정의 글 속 쓰기 SQL 을 표·칸으로 뽑는다: insert·delete 는 표, update 는 표와 set 의 칸들(값 속 '=' 도 칸으로 잡혀 허용 밖이 되므로 막는 쪽으로 틀린다) */
function writesOf(src) {
  const out = [];
  for (const m of src.matchAll(/\b(insert\s+into|delete\s+from|merge\s+into)\s+([\w."]+)/gi)) out.push({ kind: m[1].split(/\s+/)[0].toLowerCase(), table: m[2].replace(/"/g, "").toLowerCase(), cols: [] });
  for (const m of src.matchAll(/\bupdate\s+([\w."]+)(?:\s+(?:as\s+)?(?!set\b)\w+)?\s+set\b([\s\S]*?)(?=\bwhere\b|\breturning\b|\bfrom\b|`|$)/gi))
    out.push({ kind: "update", table: m[1].replace(/"/g, "").toLowerCase(), cols: [...m[2].matchAll(/([\w"]+)\s*=/g)].map((c) => c[1].replace(/"/g, "").toLowerCase()) });
  return out;
}
// "아직 없음" 기준선의 상한(이중 잠금). race_map.json 의 기준선만 올려 새 저장 동작을 '아직 없음'으로 넣는 길을 막는다.
// 줄이기만 한다: 기준선을 낮추면 이 숫자도 같이 낮춘다.
const RACE_BASELINE_MAX = 22;
const RACE_RULE = {
  id: "write-race",
  why: "두 사람이 같은 순간에 저장하면 자료가 어긋나는 실수가 검수에서 되풀이해 나왔다(PR #91·#92). 저장 동작마다 동시 시험을 붙여 기계가 매번 잡게 한다.",
  fix: `새 동작은 ${RACE_MAP} 의 "읽기" 또는 "저장"에 적는다. 저장 동작이면 tests/server/race.ts 의 race(["동작"], {...}) 로 동시 시험을 붙이고 "있음"으로 적는다(머리 주석에 쓰는 법). 시험 파일은 tools/verify.sh 와 CI 작업 목록에 들어 있어야 한다.`,
};

/** 규칙 write-race: (가) 모든 서버 동작이 목록에 있음 (나) "있음"은 실행되는 race() 시험이 실제로 있음 (다) "아직 없음" 수는 기준선과 같고 기준선은 상한 이하 */
function writeRace({ actions, tests, map, registered, cap = RACE_BASELINE_MAX }) {
  const errs = [];
  const read = new Set(map["읽기"] ?? []), write = map["저장"] ?? {}, decl = raceDecls(tests, registered);
  for (const [a, { f, src, student }] of actions) {
    if (read.has(a) && a in write) errs.push(`${a}: "읽기"와 "저장"에 둘 다 있습니다 → 하나만 남기세요.`);
    else if (!read.has(a) && !(a in write)) errs.push(`${a}(${f}): ${RACE_MAP} 에 없습니다 → DB 를 바꾸면 "저장"에, 읽기만 하면 "읽기"에 적으세요.`);
    else if (read.has(a) && student) errs.push(`${a}(${f}): "읽기"로 적혔는데 학생 링크 동작(defineStudentAction)입니다. 링크 확인(studentAccess)이 last_used 를 써서 DB 를 바꿉니다 → "저장"으로 옮기세요.`);
    else if (read.has(a) && WRITE_SQL.test(src)) errs.push(`${a}(${f}): "읽기"로 적혔는데 정의에 쓰기 SQL(${src.match(WRITE_SQL)[0]})이 있습니다 → "저장"으로 옮기세요.`);
  }
  for (const a of [...read, ...Object.keys(write)]) if (!actions.has(a)) errs.push(`${a}: 목록에 있지만 서버에 없습니다 → 지웠으면 목록에서도 지우세요.`);
  // 읽기 같은 저장(READ_LIKE): 화면이 읽기로 다루는 동작. 동시 시험 규칙은 "저장"으로 그대로 받는다
  const seenRL = new Map();
  for (const [key, rule] of Object.entries(READ_LIKE)) {
    const list = map[key] ?? [];
    if (!Array.isArray(list)) { errs.push(`"${key}"는 동작 이름 목록이어야 합니다.`); continue; }
    for (const a of list) {
      const d = actions.get(a);
      if (seenRL.has(a)) errs.push(`${a}: "${seenRL.get(a)}"와 "${key}"에 둘 다 있습니다 → 하나만 남기세요.`);
      seenRL.set(a, key);
      if (!d) { errs.push(`${a}: "${key}"에 있지만 서버에 없습니다 → 목록에서 지우세요.`); continue; }
      if (!(a in write) || d.student !== rule.student) { errs.push(`${a}(${d.f}): "${key}"는 "저장"에 있는 ${rule.who}만 적습니다.`); continue; }
      for (const w of writesOf(d.src)) {
        const ok = w.kind === "update" && w.cols.length > 0 && rule.allow.some((x) => x.table === w.table && w.cols.every((c) => x.cols.includes(c)));
        if (!ok) errs.push(`${a}(${d.f}): "${key}"인데 정의에 ${rule.allowText} 밖의 쓰기(${w.kind} ${w.table}${w.cols.length ? ` set ${w.cols.join(", ")}` : ""})가 있습니다 → "${key}"에서 빼세요.`);
      }
      if (rule.needLog && !/\blog\(\s*tx\b/.test(d.src)) errs.push(`${a}(${d.f}): "${key}"인데 정의에 기록(log(tx, …))이 없습니다 → 쓰는 것이 없으면 "읽기"로 옮기세요.`);
    }
  }
  for (const [a, v] of Object.entries(write)) {
    if (v !== "있음" && v !== "아직 없음") errs.push(`${a}: 값은 "있음" 또는 "아직 없음"이어야 합니다(지금 "${v}").`);
    else if (v === "있음" && !decl.has(a)) errs.push(`${a}: "있음"인데 실행되는 tests/server/*_test.ts 에 race(["${a}", ...], ...) 시험이 없습니다(주석 속·실행 목록 밖 파일은 셈하지 않음) → 시험을 붙이거나 "아직 없음"으로 적으세요.`);
    else if (v === "아직 없음" && decl.has(a)) errs.push(`${a}: ${decl.get(a)[0]} 에 동시 시험이 있는데 "아직 없음"입니다 → "있음"으로 고치고 기준선을 1 낮추세요.`);
  }
  for (const [a, fs] of decl) if (!(a in write)) errs.push(`${a}: ${fs[0]} 의 race() 에 있지만 "저장" 목록에 없습니다 → 저장 동작이면 "저장"에 "있음"으로, 아니면 race() 목록에서 빼세요.`);
  const missing = Object.values(write).filter((v) => v === "아직 없음").length, base = map["아직없음_기준선"];
  if (!Number.isInteger(base)) errs.push(`"아직없음_기준선"(정수)이 없습니다.`);
  else if (base > cap) errs.push(`"아직없음_기준선" ${base} 이 상한 ${cap}(tools/arch-check.mjs RACE_BASELINE_MAX)보다 큽니다 → 기준선은 올리지 않습니다. 새 저장 동작에는 동시 시험을 붙이세요.`);
  else if (missing > base) errs.push(`"아직 없음"이 ${missing}개로 기준선 ${base}개보다 늘었습니다 → 새 저장 동작에는 처음부터 동시 시험을 붙이세요(기준선은 줄이기만 한다).`);
  else if (missing < base) errs.push(`"아직 없음"이 ${missing}개로 줄었습니다 → "아직없음_기준선"을 ${missing} 으로 낮추세요(다시 늘지 않게 잠금).`);
  else if (base < cap) errs.push(`"아직없음_기준선"이 ${base} 으로 줄었습니다 → tools/arch-check.mjs 의 RACE_BASELINE_MAX 도 ${base} 으로 낮추세요(이중 잠금).`);
  return errs;
}

// ── 공개 금지 낱말(public-names) ──────────────────────────────────────────────
// 이 저장소는 공개다. 실제 기관·센터 이름, 옛 저장소 이름, 기관 메일, 실제 휴대폰 번호가 새로 들어가는 것을 막는다.
// 낱말을 이 파일에 날글자로 적으면 이 파일이 곧 누출이므로 모두 \u 이스케이프로 적는다.
// 뜻을 보려면: node -e 'console.log("\uXXXX")'. 낱말 번호(기관1·센터3 …)만 화면·기준선 파일에 나온다.
const PN_BASELINE = "tools/public-names-baseline.json";
const PN_PHONE = /(?:(?<![\d.+])0|\+82[-. ]?(?:\(0\)[-. ]?)?)1[016789][-. ]?(\d{3,4})[-. ]?(\d{4})(?![\d.])/g;
const pnRep = (d) => /^(\d)\1+$/.test(d);
const pnFakePhone = (mid, tail) => /^0+$/.test(mid) || (pnRep(mid) && pnRep(tail)) || mid + tail === "12345678";
const PN_TERMS = [
  { id: "기관1", cat: "org", re: /\uc640\uc774\uc988\ub9cc/ },
  { id: "기관2", cat: "org", re: /\uc5f0\uc138/ },
  { id: "기관3", cat: "org", re: /\u0057\u0045\u0049\u005a\u004d\u0041\u004e\u004e/i },
  // 센터: 괄호 꼴·붙인 꼴(예: 센터1(센터3), 센터3센터1)은 낱말 하나를 반드시 품으므로 짧은 낱말로 잡는다
  { id: "센터1", cat: "center", re: /\ud55c\uac15/ },
  { id: "센터2", cat: "center", re: /\ubc30\uace7/ },
  { id: "센터3", cat: "center", re: /\uae40\ud3ec/ },
  { id: "센터4", cat: "center", re: /\uc2dc\ud765/ },
  { id: "센터5", cat: "center", re: /\uc1a1\ub3c4/ },
  { id: "센터6", cat: "center", re: /\uccad\ub77c/ },
  { id: "센터7", cat: "center", re: /\uc0b0\ubcf8/ },
  { id: "센터8", cat: "center", re: /\uc138\uc885/ },
  // 옛 저장소: 조직/저장소 경로 7종(GitHub 조직 경로와 옛 Pages 주소 둘 다, PR #99 검수 낮음 2), 옛 DB 이름(띄어쓰기·- ·_ 어느 꼴이든)
  { id: "저장소1", cat: "repo", re: /(?:AI-aca|ai-aca\.github\.io)\/(?:\u0077\u006e\u0061\u0065\u0073\u0069\u006e|\u0032\u0030\u0032\u0037\u0053\u0043\u0049|\u0059\u0053\u0049\u0045|\u0053\u0063\u0068\u006f\u006f\u006c[\s_-]*Record|\u0077\u006d\u006f\u0063\u006b|\u0032\u0030\u0032\u0038\u0077\u0069\u006e|\u0059\u004f\u004e\u0053\u0045\u0049)(?![\w-])/i },
  { id: "저장소2", cat: "repo", re: /\u0053\u0063\u0068\u006f\u006f\u006c[\s_-]*Record/i },
  // 기관 메일: 기준선 없음(지금 0줄 — 한 줄도 못 들어감)
  { id: "메일1", cat: "mail", re: /@\u0077\u0065\u0069\u007a/i, fixed: true },
  { id: "메일2", cat: "mail", re: /\u0077\u0065\u0069\u007a\.\u006b\u0072/i, fixed: true },
  { id: "메일3", cat: "mail", re: /\u0079\u006f\u006e\u0073\u0065\u0069\.(?:ac|kr)\b/i, fixed: true },
  // 휴대폰(국내 01X·국제 +82 10 꼴): 가상 번호만 통과 — 가운데가 0000, 가운데·뒤가 모두 한 숫자 되풀이(1111-2222), 1234-5678. 기준선 없음
  //   가운데만 되풀이이고 뒤가 보통 숫자인 번호(골드번호)는 실제 번호일 수 있어 막는다(PR #99 검수 낮음 1)
  { id: "전화", cat: "phone", fixed: true, find: (l) => [...l.matchAll(PN_PHONE)].some((m) => !pnFakePhone(m[1], m[2])) },
];
const PN_BY_ID = new Map(PN_TERMS.map((t) => [t.id, t]));
// 기준선 상한(이중 잠금). 기준선 파일만 올려 새 줄을 넣는 길을 막는다. 줄이기만 한다: 기준선 합계가 줄면 이 숫자도 같이 낮춘다.
const PUBLIC_NAMES_CAP = { 기관1: 15, 기관2: 498, 기관3: 2, 센터1: 2, 센터2: 2, 센터3: 2, 센터4: 2, 센터5: 385, 센터6: 152, 센터7: 10, 센터8: 71, 저장소1: 38, 저장소2: 114 };
// 옛 저장소 주소는 기준 커밋 기록의 "repo" 칸에서만 쓴다(옛 사이트 변경 감시 도구가 읽는 곳)
const PN_REPO_FIELD = { f: "docs/진행/기존사이트_기준커밋.json", line: /^\s*"repo"\s*:\s*"AI-aca\/[\w.-]+"\s*,?\s*$/ };
const PN_WHY = {
  org: "이 저장소는 공개다. 실제 기관(학원·대학) 이름이 파일에 남으면 누구나 검색으로 찾아 기관·학생과 이어 볼 수 있다(AGENTS.md '공개 저장소').",
  center: "이 저장소는 공개다. 실제 센터(지점) 이름이 남으면 어느 기관의 어느 지점인지 드러난다(AGENTS.md '공개 저장소').",
  repo: "옛 운영 사이트·저장소·DB 이름은 공격할 곳의 주소가 된다. 공개 저장소에는 W-HUB 자신 말고는 저장소 이름을 두지 않는다.",
  mail: "기관 메일 주소는 계정 찾기·피싱의 출발점이다. 공개 저장소에 한 줄도 두지 않는다.",
  phone: "실제 휴대폰 번호는 개인정보다. 시험·문서에도 가상 번호만 쓴다.",
  lock: "기준선은 이미 들어가 있던 줄을 세어 둔 것이다. 기준선을 올리면 새 누출을 '기존 것'으로 숨길 수 있으므로 기준선 파일과 이 파일의 상한 두 곳을 함께 맞춰야 하고, 둘 다 줄이기만 한다.",
};
const PN_FIX = {
  org: "\"작업공간 A/B\"·\"기관 A\"·\"대학 A\" 처럼 중립 표기로 쓴다. 화면에 보여야 하는 이름은 코드에 적지 않고 DB(작업공간·센터 표)에서 받아 보여 준다.",
  center: "\"센터 1\"·가명(달빛·물빛 …)으로 쓴다. 시험은 me().centers 순서나 tests/local/test_centers.sql 가명 센터로 동적으로 고르고, 화면은 DB 의 센터 이름을 보여 준다.",
  repo: `"옛 내신 저장소"·"옛 생기부 DB" 처럼 중립 표기로 쓴다. 정확한 주소가 필요하면 ${PN_REPO_FIELD.f} 의 "repo" 칸에만 둔다.`,
  mail: "가상 주소(예: teacher@test.kr, someone@example.com)를 쓴다. 실제 연락처는 DB·비밀 저장소에만 둔다.",
  phone: "가상 번호를 쓴다: 가운데 0000(010-0000-0001), 가운데·뒤 모두 한 숫자 되풀이(010-1111-2222) 또는 010-1234-5678. 국제 꼴(+82 10 …)도 같은 규칙.",
  lock: `새로 넣은 줄을 위 고치기대로 바꾼다. 줄을 줄였으면 ${PN_BASELINE} 의 그 숫자와 tools/arch-check.mjs PUBLIC_NAMES_CAP 를 같은 값으로 함께 낮춘다(node tools/arch-check.mjs --public-names-counts 가 지금 줄 수를 보여 준다).`,
};

/** 한 줄 정리: 모양이 같은 글자 통일(NFC), 보이지 않는 글자(폭 0 빈칸·BOM·soft hyphen) 제거 — 끼워 넣어 피하는 길을 막는다 */
const pnNorm = (l) => l.normalize("NFC").replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, "");
/** 한 파일 → 낱말 번호별 걸린 줄 번호들 */
function pnScan(f, src) {
  const out = new Map();
  src.split("\n").forEach((raw, i) => {
    const l = pnNorm(raw), field = f === PN_REPO_FIELD.f && PN_REPO_FIELD.line.test(l);
    for (const t of PN_TERMS) {
      if (field && t.cat === "repo") continue;
      if (t.find ? t.find(l) : t.re.test(l)) out.set(t.id, [...(out.get(t.id) ?? []), i + 1]);
    }
  });
  return out;
}
const pnLines = (ls) => ls.slice(0, 20).join(", ") + (ls.length > 20 ? ` 외 ${ls.length - 20}줄` : "");

/** 규칙 public-names: (가) 기준선 없는 파일·낱말은 0줄 (나) 기준선이 있으면 줄 수가 기준선과 같음 (다) 낱말별 기준선 합계 = 상한 */
function publicNames({ files, baseline, cap = PUBLIC_NAMES_CAP }) {
  const errs = [], base = baseline.files ?? {}, sums = new Map(), present = new Set();
  const e = (cat, text) => errs.push({ cat, text });
  for (const [f, src] of files) {
    present.add(f);
    const got = pnScan(f, src), b = base[f] ?? {};
    for (const [id, ls] of got) {
      const t = PN_BY_ID.get(id), n = b[id] ?? 0;
      if (n === 0) e(t.cat, `${f} 줄 ${pnLines(ls)}: ${id} 이(가) 들어 있습니다(기준선 없음 — 새로 넣을 수 없음).`);
      else if (ls.length > n) e(t.cat, `${f}: ${id} 든 줄이 ${ls.length}개로 기준선 ${n}개보다 ${ls.length - n}개 늘었습니다(든 줄: ${pnLines(ls)}) → git diff 로 새로 넣은 줄을 찾아 고치세요.`);
      else if (ls.length < n) e("lock", `${f}: ${id} 든 줄이 ${ls.length}개로 줄었습니다 → ${PN_BASELINE} 의 이 값을 ${ls.length} 으로 낮추세요(다시 늘지 않게 잠금).`);
    }
    for (const [id, n] of Object.entries(b)) if (!got.has(id) && n !== 0) e("lock", `${f}: ${id} 든 줄이 없어졌습니다 → ${PN_BASELINE} 에서 이 값을 지우세요.`);
  }
  for (const [f, b] of Object.entries(base)) {
    if (!present.has(f)) e("lock", `${f}: 기준선에 있지만 파일이 없습니다 → ${PN_BASELINE} 에서 지우세요.`);
    for (const [id, n] of Object.entries(b)) {
      const t = PN_BY_ID.get(id);
      if (!t) e("lock", `${f}: 기준선의 ${id} 은(는) 없는 낱말 번호입니다.`);
      else if (t.fixed) e("lock", `${f}: ${id}(${t.cat}) 은(는) 기준선을 둘 수 없는 낱말입니다(늘 0줄).`);
      else if (!Number.isInteger(n) || n < 0) e("lock", `${f}: ${id} 기준선 값 ${n} 은(는) 0 이상 정수여야 합니다.`);
      else sums.set(id, (sums.get(id) ?? 0) + n);
    }
  }
  for (const t of PN_TERMS.filter((x) => !x.fixed)) {
    const s = sums.get(t.id) ?? 0, c = cap[t.id] ?? 0;
    if (s > c) e("lock", `${t.id}: 기준선 합계 ${s} 이 상한 ${c}(tools/arch-check.mjs PUBLIC_NAMES_CAP)보다 큽니다 → 기준선은 올리지 않습니다. 새 줄을 중립 표기로 고치세요.`);
    else if (s < c) e("lock", `${t.id}: 기준선 합계가 ${s} 으로 줄었습니다 → tools/arch-check.mjs 의 PUBLIC_NAMES_CAP.${t.id} 도 ${s} 으로 낮추세요(이중 잠금).`);
  }
  return errs;
}
const pnRead = (f) => { const b = readFileSync(join(ROOT, f)); return b.includes(0) ? null : [f, b.toString("utf8")]; };
/** 공개 출력 가리기: 금지 낱말(기관·센터·옛 저장소·기관 메일)과 실제 휴대폰 번호를 [가림:번호] 로 바꾼다(가상 번호는 그대로).
 *  가린 글은 pnScan 에 한 줄도 걸리지 않아야 한다 — --self 가 public-names 표본 전부로 확인한다. tools/quality-facts.mjs 가 쓴다 */
export const pnMask = (text) => PN_TERMS.reduce((s, t) => (t.re
  ? s.replace(new RegExp(t.re.source, t.re.flags.replace("g", "") + "g"), `[가림:${t.id}]`)
  : s.replace(PN_PHONE, (m, mid, tail) => (pnFakePhone(mid, tail) ? m : `[가림:${t.id}]`))), pnNorm(text));

// 명령줄로 돌릴 때만 검사한다. 다른 도구(tools/quality-facts.mjs)는 불러서 pnMask 만 쓴다
if (basename(process.argv[1] ?? "") === "arch-check.mjs") {
  if (process.argv.includes("--self")) {
    // 하위 폴더까지(walk) — 표본을 폴더로 묶어도 EISDIR 로 멈추지 않게(PR #99 검수 낮음 3). 판정은 파일 이름(f)으로 한다
    let bad = 0;
    const list = walk(join(ROOT, "tools/arch-samples"));
    for (const p of list) {
      const f = basename(p), src = readFileSync(p, "utf8");
      // 인코딩 표본: encoding.<규칙>.*(위반 — 그 규칙에 걸려야 함) · ok.encoding.*(정상 한글 — 아무 규칙에도 안 걸려야 함). 바이트 그대로 본다
      if (/^(ok\.)?encoding\./.test(f)) {
        const got = checkEncoding(readFileSync(p)).map((x) => x.rule);
        if (f.startsWith("ok.")) { if (got.length) { console.error(`표본 ${f}: 정상인데 ${got.join(", ")} 에 걸림`); bad++; } }
        else if (!got.includes(f.split(".")[1])) { console.error(`표본 ${f}: 인코딩 규칙 ${f.split(".")[1]} 이(가) 잡지 못함(${got.join(", ") || "걸린 것 없음"})`); bad++; }
        continue;
      }
      // public-names 표본(*.json, 이름에 public-names): { files: { 경로: 글 }, baseline: 기준선 파일 모양, cap: 상한(없으면 기준선 합계), expect: 걸려야 할 글 조각 }
      // 금지 낱말은 표본에도 날글자로 두지 않고 JSON 의 \u 이스케이프로 적는다(파일 글에는 안 보이고 읽을 때 풀림)
      if (f.endsWith(".json") && f.includes("public-names")) {
        const s = JSON.parse(src), sums = {};
        for (const b of Object.values(s.baseline.files ?? {})) for (const [id, n] of Object.entries(b)) sums[id] = (sums[id] ?? 0) + n;
        const got = publicNames({ files: Object.entries(s.files), baseline: s.baseline, cap: s.cap ?? sums }).map((x) => `[${x.cat}] ${x.text}`);
        if (f.startsWith("ok.")) { if (got.length) { console.error(`표본 ${f}: 정상인데 public-names 에 걸림: ${got[0]}`); bad++; } }
        else if (!got.some((x) => x.includes(s.expect))) { console.error(`표본 ${f}: public-names 가 "${s.expect}" 를 잡지 못함(${got.length ? got[0] : "걸린 것 없음"})`); bad++; }
        // 같은 표본 글을 pnMask 로 가리면 금지 낱말이 하나도 남지 않아야 한다(공개 출력 가리기 시험)
        for (const [g, t] of Object.entries(s.files)) {
          const left = [...pnScan("가림 시험", pnMask(t)).keys()];
          if (left.length) { console.error(`표본 ${f}: pnMask 뒤에도 ${left.join(", ")} 이(가) 남음(${g})`); bad++; }
        }
        continue;
      }
      // *.json 표본은 여러 파일을 함께 보는 write-race 규칙용:
      //   { actions: { 이름: 정의 글 } 또는 sources: { 경로: 서버 글 }(동작 이름을 글에서 뽑음), tests: { 경로: 글 },
      //     registered: 실행 목록에 든 시험 파일(없으면 tests 전부), cap: 기준선 상한(없으면 표본 기준선), map: race_map 모양, expect: 걸려야 할 글 조각 }
      if (f.endsWith(".json")) {
        const s = JSON.parse(src);
        const actions = s.sources ? actionBlocks(Object.entries(s.sources))
          : new Map(Object.entries(s.actions).map(([a, t]) => [a, { f: "표본", src: t, student: /\bdefineStudentAction\(/.test(t) }]));
        const got = writeRace({ actions, tests: Object.entries(s.tests), map: s.map, registered: new Set(s.registered ?? Object.keys(s.tests)), cap: s.cap ?? s.map["아직없음_기준선"] });
        if (f.startsWith("ok.")) { if (got.length) { console.error(`표본 ${f}: 정상인데 write-race 에 걸림: ${got[0]}`); bad++; } }
        else if (!got.some((e) => e.includes(s.expect))) { console.error(`표본 ${f}: write-race 가 "${s.expect}" 를 잡지 못함(${got.length ? got[0] : "걸린 것 없음"})`); bad++; }
        continue;
      }
      const target = src.match(/^(?:\/\/|--|\/\*) as: (\S+)/m)?.[1];
      const want = f.split(".")[0];
      const got = check([target], () => src).map((e) => e.rule.id);
      // ok.* 표본은 정상 코드: 어떤 규칙에도 걸리면 안 된다(규칙이 지나치게 막는지 확인)
      if (want === "ok") { if (got.length) { console.error(`표본 ${f}: 정상 코드인데 ${[...new Set(got)].join(", ")} 에 걸림`); bad++; } }
      else if (!got.includes(want)) { console.error(`표본 ${f}: 규칙 ${want} 이(가) 잡지 못함`); bad++; }
    }
    const okN = list.filter((p) => basename(p).startsWith("ok.")).length;
    console.log(bad ? `표본 검사 실패 ${bad}건` : `위반 표본 ${list.length - okN}개 모두 걸림, 정상 표본 ${okN}개 모두 통과`);
    process.exit(bad ? 1 : 0);
  }

  const files = walk(ROOT).map(rel).filter((f) => !/^(node_modules|dist|\.git|test-results|verify-archive|playwright-report|tools\/arch-samples)\//.test(f));
  const errs = check(files, (f) => readFileSync(join(ROOT, f), "utf8"));
  const fmErrs = featureMap();
  const read = (f) => [f, readFileSync(join(ROOT, f), "utf8")];
  const wrErrs = writeRace({
    actions: actionBlocks(files.filter((f) => /^supabase\/functions\/api\/.+\.ts$/.test(f)).map(read)),
    tests: files.filter((f) => /^tests\/server\/.+\.ts$/.test(f)).map(read),
    map: JSON.parse(readFileSync(join(ROOT, RACE_MAP), "utf8")),
    registered: registeredTests(["tools/verify.sh", ...files.filter((f) => /^\.github\/workflows\/.+\.ya?ml$/.test(f))].map((f) => readFileSync(join(ROOT, f), "utf8"))),
  });
  // 공개 금지 낱말: 글자 파일 전부(표본 폴더 포함 — 표본도 공개된다). 그림 등 0 바이트가 든 파일은 뺀다.
  const pnFiles = [...files, ...walk(join(ROOT, "tools/arch-samples")).map(rel)].map(pnRead).filter(Boolean);
  if (process.argv.includes("--public-names-counts")) {
    // 지금 줄 수(읽기만 함). 기준선을 낮출 때 참고한다. 올리는 데 쓰면 상한(PUBLIC_NAMES_CAP)에 걸린다.
    const now = {};
    for (const [f, src] of pnFiles) for (const [id, ls] of pnScan(f, src)) (now[f] ??= {})[id] = ls.length;
    console.log(JSON.stringify(now, null, 2));
    process.exit(0);
  }
  const pnErrs = publicNames({ files: pnFiles, baseline: JSON.parse(readFileSync(join(ROOT, PN_BASELINE), "utf8")) });
  // 인코딩: 글자 파일 전부(표본 폴더는 일부러 어긴 표본이 있어 뺀다 — --self 가 본다). 예외 없음
  const encErrs = files.filter((f) => TEXT_FILE.test(f)).flatMap((f) => checkEncoding(readFileSync(join(ROOT, f))).map((x) => `${f} 줄 ${x.line}: [${x.rule}] ${x.message}`));
  for (const e of errs) console.error(`✗ [${e.rule.id}] ${e.f}\n    ${e.h}\n    왜: ${e.rule.why}\n    고치기: ${e.rule.fix}\n`);
  for (const e of fmErrs) console.error(`✗ [feature-map] ${e}`);
  for (const e of wrErrs) console.error(`✗ [${RACE_RULE.id}] ${e}`);
  if (wrErrs.length) console.error(`    왜: ${RACE_RULE.why}\n    고치기: ${RACE_RULE.fix}\n`);
  for (const e of pnErrs) console.error(`✗ [public-names:${e.cat}] ${e.text}\n    왜: ${PN_WHY[e.cat]}\n    고치기: ${PN_FIX[e.cat]}\n`);
  for (const e of encErrs) console.error(`✗ [encoding] ${e}`);
  if (encErrs.length) console.error("    왜: 저장소 글자 파일은 UTF-8(BOM 없음)이다. 다른 인코딩·깨짐 문자는 한글을 영구히 잃게 하고 diff·검사를 흐린다.\n");
  const nErr = errs.length + fmErrs.length + wrErrs.length + pnErrs.length + encErrs.length;
  if (nErr) { console.error(`구조 검사 실패 ${nErr}건`); process.exit(1); }
  console.log("구조 검사 통과");
}
