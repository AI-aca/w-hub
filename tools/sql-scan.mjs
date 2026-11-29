// 구조 검사(arch-check)용 SQL 읽기. 정확한 파서가 아니라 저장소 보안 규칙에 필요한 만큼만 읽는다.
// - 문장 나누기: 문자열·$$ 본문·주석 안의 ; 는 나누지 않는다. 문자열 안의 -- 는 주석이 아니다.
// - "따옴표 이름" 은 따옴표를 떼고 소문자로("storage"."objects" → storage.objects).
// - $$ 본문(DO 블록·함수, $a1$ 같은 태그 포함)과 '문자열'(execute '…', '…' || '…' 로 이어 붙인 것 포함) 안의 SQL 도 꺼내 nested: true 로 함께 돌려준다.
// - E'…\'…' 문자열의 \ 탈출, 점 앞뒤 공백(storage . objects)도 처리한다.

/** @returns {{ text: string, nested: boolean }[]} */
export function statements(src, nested = false) {
  const out = [], inner = [];
  let cur = "", i = 0, strs = [];
  const push = () => {
    let t = cur.replace(/\s+/g, " ").replace(/\s*\.\s*(?=[a-z_])/g, ".").trim();
    if (nested) t = t.replace(/^(?:declare\b.*?\bbegin|begin)\s+/, ""); // DO 블록 첫 문장 앞의 begin(declare … begin)
    if (t) out.push({ text: t, nested });
    if (/^execute\b/.test(t) && strs.length > 1) inner.push(strs.join("")); // execute '…' || '…': 이어 붙인 SQL
    cur = ""; strs = [];
  };
  while (i < src.length) {
    const c = src[i], two = src.slice(i, i + 2);
    if (two === "--") { while (i < src.length && src[i] !== "\n") i++; cur += " "; continue; }
    if (two === "/*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? src.length : e + 2; cur += " "; continue; }
    const esc = (c === "e" || c === "E") && src[i + 1] === "'" && !/[A-Za-z0-9_]/.test(src[i - 1] ?? "");
    if (c === "'" || esc) {
      let j = i + (esc ? 2 : 1), body = "";
      while (j < src.length) {
        if (esc && src[j] === "\\") { body += src[j + 1] ?? ""; j += 2; continue; }
        if (src[j] === "'" && src[j + 1] === "'") { body += "'"; j += 2; continue; }
        if (src[j] === "'") break;
        body += src[j++];
      }
      inner.push(body); strs.push(body); cur += `'${body.toLowerCase().replace(/'/g, "''")}'`; i = j + 1; continue;
    }
    if (c === '"') { const e = src.indexOf('"', i + 1); const id = src.slice(i + 1, e < 0 ? src.length : e); cur += id.toLowerCase(); i = e < 0 ? src.length : e + 1; continue; }
    const tag = c === "$" ? src.slice(i).match(/^\$(?:[A-Za-z_][A-Za-z_0-9]*)?\$/)?.[0] : undefined;
    if (tag) { const e = src.indexOf(tag, i + tag.length); inner.push(src.slice(i + tag.length, e < 0 ? src.length : e)); cur += " $body$ "; i = e < 0 ? src.length : e + tag.length; continue; }
    if (c === ";") { push(); i++; continue; }
    cur += c.toLowerCase(); i++;
  }
  push();
  for (const b of inner) if (/storage\s*"?\s*\.\s*"?(objects|buckets)|policy|row level security/i.test(b)) out.push(...statements(b, true));
  return out;
}

/** 깊이 0 의 쉼표로 나누기(괄호·문자열 안의 쉼표는 무시) */
export function splitTop(s) {
  const parts = []; let d = 0, q = false, cur = "";
  for (const c of s) {
    if (c === "'") q = !q;
    if (!q && c === "(") d++;
    if (!q && c === ")") d--;
    if (!q && d === 0 && c === ",") { parts.push(cur.trim()); cur = ""; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** 깊이 0 의 ( … ) 묶음들(values 의 줄들) */
function groups(s) {
  const g = []; let d = 0, q = false, start = -1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") q = !q;
    if (q) continue;
    if (c === "(") { if (d === 0) start = i + 1; d++; }
    if (c === ")") { d--; if (d === 0 && start >= 0) g.push(s.slice(start, i)); }
  }
  return g;
}

const unwrap = (v) => { let x = v.trim(); while (/^\(.*\)$/.test(x) && groups(x).length === 1 && groups(x)[0].length === x.length - 2) x = x.slice(1, -1).trim(); return x; };

/** 참으로 읽히는 값: true · 't' · 'true' · 'on' · 'yes' · '1' · true::boolean … */
export function truthy(v) {
  let x = unwrap(v).replace(/::\s*bool(ean)?$/, "").trim();
  const sel = x.match(/^select\s+([\s\S]+)$/);
  if (sel) return truthy(sel[1]);
  const not = x.match(/^not\s+([\s\S]+)$/);
  if (not) return falsy(not[1]);
  x = x.replace(/^'(.*)'$/, "$1");
  return ["true", "t", "yes", "y", "on", "1"].includes(x);
}
function falsy(v) {
  const x = unwrap(v).replace(/::\s*bool(ean)?$/, "").trim().replace(/^'(.*)'$/, "$1");
  return ["false", "f", "no", "n", "off", "0"].includes(x);
}
/** 값 식이 참이 될 수 있는지(… or true · excluded.public or true 포함) */
export function truthyExpr(v) {
  const x = unwrap(v);
  return truthy(x) || splitOr(x).some(truthy);
}
const splitOr = (x) => x.split(/\s+or\s+/);

/** 조건이 늘 참인 식: true · 1=1 · 'a'='a' · true or … · … or true */
export function alwaysTrue(expr) {
  const e = unwrap(expr);
  const one = (x) => { const y = unwrap(x); return truthy(y) || /^(\d+)\s*=\s*\1$/.test(y) || /^'([^']*)'\s*=\s*'\1'$/.test(y); };
  return one(e) || splitOr(e).some(one);
}

/** 칸 목록 없이 넣을 때의 칸 순서(Supabase storage.buckets) */
const DEFAULT_COLS = { "storage.buckets": ["id", "name", "owner", "created_at", "updated_at", "public"] };
/** insert … (칸들) values (…) / select … 에서 그 칸에 참을 넣는지. 칸 목록이 없으면 표의 칸 순서로 본다. */
export function insertSetsTrue(s, table, col) {
  const m = s.match(new RegExp(`(?:^|\\s)insert into ${table.replace(".", "\\.")}\\s*(?:\\(([^)]*)\\))?\\s*([\\s\\S]*)$`));
  if (!m) return false;
  const cols = m[1] ? splitTop(m[1]) : null;
  const i = cols ? cols.indexOf(col) : (DEFAULT_COLS[table] ?? []).indexOf(col);
  if (i < 0) return false;
  const rest = m[2].replace(/\s+on conflict\b[\s\S]*$/, "");
  const rows = /^values\b/.test(rest) ? groups(rest.slice(6)).map(splitTop)
    : /^select\b/.test(rest) ? [splitTop(rest.slice(6).split(/\sfrom\s/)[0])] : [];
  return rows.some((vals) => vals[i] !== undefined && truthyExpr(vals[i]));
}

/** using ( … ) · with check ( … ) 의 식들 */
export function policyExprs(s) {
  const out = [];
  for (const m of s.matchAll(/\b(using|with check)\s*\(/g)) {
    let d = 1, j = m.index + m[0].length, q = false;
    for (; j < s.length && d > 0; j++) { if (s[j] === "'") q = !q; if (!q && s[j] === "(") d++; if (!q && s[j] === ")") d--; }
    out.push(s.slice(m.index + m[0].length, j - 1));
  }
  return out;
}

/** 정책의 역할 목록(to … 에서 using / with check 앞까지). to 가 없으면 null(= public) */
export function policyRoles(s) {
  const m = s.match(/\bto\s+(.+?)(?=\s+using\b|\s+with check\b|$)/);
  return m ? splitTop(m[1]) : null;
}
