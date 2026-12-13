#!/usr/bin/env node
// W-HUB 구조 검사. 규칙을 어기면 "왜 안 되는지 + 어떻게 고치는지"를 알려 준다.
// 같은 지적을 두 번 하게 되면 여기에 규칙을 추가하고, tools/arch-samples 에 위반 표본도 하나 넣는다.
//   node tools/arch-check.mjs            저장소 전체 검사
//   node tools/arch-check.mjs --self     위반 표본(tools/arch-samples)이 모두 걸리는지, 정상 표본(ok.*)은 안 걸리는지 확인
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import * as sql from "./sql-scan.mjs";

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
    files: (f) => /^web\/src\//.test(f),
    bad: /<iframe|ai-aca\.github\.io\/(?!w-hub)|wmock|wnaesin|School-Record|2028win|2027SCI|YSIE/i,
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
    id: "no-excuse-comments",
    files: (f) => /^(web\/src|supabase)\/.+\.(ts|sql)$/.test(f),
    bad: /\b(TODO|FIXME|HACK|XXX)\b|지우지 ?마/,
    why: "할 일 주석은 잊힌다. 지우지 말라는 주석은 이유 없는 코드를 남긴다.",
    fix: "할 일은 docs/feature-map.json 의 status 로 관리하고, 남겨야 할 코드는 시험으로 지킨다.",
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
 *  defineAction({ ... name: "..." }) 과 defineStudentAction({ ... }) 의 name 을 뽑는다(따옴표 종류·띄어쓰기 상관없이).
 *  supabase/functions/api 전체(lib 포함)를 본다: 동작을 lib 에 정의하고 areas 에서 다시 내보내도 빠지지 않게. */
function actionBlocks(files) {
  const out = new Map();
  for (const [f, raw] of files) {
    const src = stripComments(raw);
    // 여는 괄호와 name 사이에 다른 { } 가 없어야 한다(name 이 글자가 아닌 정의가 다음 정의의 name 을 가져가지 않게)
    const at = [...src.matchAll(/\b(defineAction|defineStudentAction)\(\s*\{[^{}]*?\bname\s*:\s*(["'`])(\w+)\2/g)];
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
// "아직 없음" 기준선의 상한(이중 잠금). race_map.json 의 기준선만 올려 새 저장 동작을 '아직 없음'으로 넣는 길을 막는다.
// 줄이기만 한다: 기준선을 낮추면 이 숫자도 같이 낮춘다.
const RACE_BASELINE_MAX = 24;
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

if (process.argv.includes("--self")) {
  const dir = join(ROOT, "tools/arch-samples");
  let bad = 0;
  const list = readdirSync(dir);
  for (const f of list) {
    const src = readFileSync(join(dir, f), "utf8");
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
    const target = src.match(/^(?:\/\/|--) as: (\S+)/m)?.[1];
    const want = f.split(".")[0];
    const got = check([target], () => src).map((e) => e.rule.id);
    // ok.* 표본은 정상 코드: 어떤 규칙에도 걸리면 안 된다(규칙이 지나치게 막는지 확인)
    if (want === "ok") { if (got.length) { console.error(`표본 ${f}: 정상 코드인데 ${[...new Set(got)].join(", ")} 에 걸림`); bad++; } }
    else if (!got.includes(want)) { console.error(`표본 ${f}: 규칙 ${want} 이(가) 잡지 못함`); bad++; }
  }
  const okN = list.filter((f) => f.startsWith("ok.")).length;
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
for (const e of errs) console.error(`✗ [${e.rule.id}] ${e.f}\n    ${e.h}\n    왜: ${e.rule.why}\n    고치기: ${e.rule.fix}\n`);
for (const e of fmErrs) console.error(`✗ [feature-map] ${e}`);
for (const e of wrErrs) console.error(`✗ [${RACE_RULE.id}] ${e}`);
if (wrErrs.length) console.error(`    왜: ${RACE_RULE.why}\n    고치기: ${RACE_RULE.fix}\n`);
if (errs.length + fmErrs.length + wrErrs.length) { console.error(`구조 검사 실패 ${errs.length + fmErrs.length + wrErrs.length}건`); process.exit(1); }
console.log("구조 검사 통과");
