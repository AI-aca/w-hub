#!/usr/bin/env node
// [기존 운영 사이트] 변경 감지(읽기 전용). 기존 사이트 저장소의 GitHub 최신 커밋을 '마지막으로 반영한 커밋'과 비교해 바뀐 것만 알린다.
//   node tools/live-sites-watch.mjs                    글로 알림
//   node tools/live-sites-watch.mjs --json             JSON 으로 알림(자동 실행이 읽기 좋게)
//   node tools/live-sites-watch.mjs --base <파일>      다른 기준 파일로 비교(기본 docs/진행/기존사이트_기준커밋.json)
//   node tools/live-sites-watch.mjs --exit-code        바뀐 사이트가 있으면 끝 번호 2 (없으면 0, 확인 못 한 곳이 있으면 1)
// GitHub 은 `gh api -X GET` 으로 읽기만 한다. 저장소·기준 파일에 쓰지 않는다. 사람 이름·이메일은 내지 않는다.
// 바뀐 것을 기능 지도·대조표에 반영한 뒤 기준 파일의 base·base_date·applied_in 은 사람이(총괄) 고친다.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const baseFile = opt("--base") ?? join(ROOT, "docs/진행/기존사이트_기준커밋.json");
const { sites } = JSON.parse(readFileSync(baseFile, "utf8"));

const ghGet = (path) => JSON.parse(execFileSync("gh", ["api", "-X", "GET", path], { encoding: "utf8", maxBuffer: 64 << 20, stdio: ["ignore", "pipe", "pipe"] }));
const short = (s) => String(s ?? "").slice(0, 7);
const day = (iso) => String(iso ?? "").slice(0, 10);
const first = (msg) => { const l = String(msg ?? "").split("\n")[0].trim(); return l.length > 80 ? `${l.slice(0, 79)}…` : l; };

function checkSite(s) {
  try {
    const c = ghGet(`repos/${s.repo}/compare/${s.base}...${encodeURIComponent(s.branch)}`);
    const commits = (c.commits ?? []).map((x) => ({ sha: x.sha, date: x.commit?.committer?.date ?? x.commit?.author?.date, message: first(x.commit?.message) }));
    const latest = commits.at(-1) ?? null;
    return {
      site: s.site, repo: s.repo, branch: s.branch, base: s.base, base_date: s.base_date, applied_in: s.applied_in, stage: s.stage,
      state: c.status === "identical" ? "그대로" : c.status === "ahead" ? "바뀜" : "확인 필요",
      github_status: c.status, ahead: c.ahead_by ?? 0, behind: c.behind_by ?? 0,
      latest: latest ? { sha: latest.sha, date: latest.date } : null,
      commits, truncated: (c.total_commits ?? commits.length) > commits.length,
      files: (c.files ?? []).map((f) => ({ name: f.filename, status: f.status, add: f.additions, del: f.deletions })),
    };
  } catch (e) {
    const why = String(e.stderr ?? e.message ?? e).split("\n").find((l) => l.trim()) ?? "알 수 없음";
    return { site: s.site, repo: s.repo, branch: s.branch, base: s.base, state: "확인 못 함", error: why.slice(0, 200) };
  }
}

const results = sites.map(checkSite);
const changed = results.filter((r) => r.state === "바뀜" || r.state === "확인 필요");
const failed = results.filter((r) => r.state === "확인 못 함");
const same = results.filter((r) => r.state === "그대로");
const at = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16);

if (args.includes("--json")) {
  console.log(JSON.stringify({ checked_at_kst: at, base_file: baseFile, changed: changed.length, same: same.length, failed: failed.length, results }, null, 1));
} else {
  const out = [`[기존 운영 사이트 변경 감지] ${at} (한국 시각) · 기준 파일 ${baseFile.startsWith(ROOT) ? baseFile.slice(ROOT.length).replaceAll("\\", "/") : baseFile}`];
  out.push(`바뀐 사이트 ${changed.length}곳 · 그대로 ${same.length}곳 · 확인 못 함 ${failed.length}곳`, "");
  for (const r of changed) {
    if (r.state === "확인 필요") {
      out.push(`[기존 운영 사이트: ${r.site}] ${r.repo} (${r.branch}) — 기준 커밋 ${short(r.base)} 이(가) 지금 줄기에 없음(GitHub 상태 ${r.github_status}, 앞 ${r.ahead} · 뒤 ${r.behind}). 이력을 다시 쓴 것일 수 있음 → 사람이 직접 확인`, "");
      continue;
    }
    out.push(`[기존 운영 사이트: ${r.site}] ${r.repo} (${r.branch}) — 새 커밋 ${r.ahead}개 (기준 ${short(r.base)} ${r.base_date} → 최신 ${short(r.latest?.sha)} ${day(r.latest?.date)})`);
    for (const c of r.commits) out.push(`  - ${short(c.sha)} ${day(c.date)} ${c.message}`);
    if (r.truncated) out.push("  - (커밋이 많아 일부만 보임 — GitHub 에서 직접 확인)");
    out.push(`  바뀐 파일 ${r.files.length}개: ${r.files.map((f) => `${f.name} (${f.status === "added" ? "새 파일 " : f.status === "removed" ? "지움 " : ""}+${f.add} −${f.del})`).join(", ") || "없음"}`);
    out.push(`  할 일: [새 통합 W-HUB] ${r.stage} 문서(${r.applied_in})와 기능 지도에 반영(문서 48·49·58 방식) → 기준 파일의 base 를 ${short(r.latest?.sha)} 로 고침`, "");
  }
  for (const r of failed) out.push(`[기존 운영 사이트: ${r.site}] ${r.repo} — 확인 못 함: ${r.error}`);
  if (failed.length) out.push("");
  if (same.length) out.push(`그대로: ${same.map((r) => `${r.site} ${short(r.base)}`).join(" · ")}`);
  console.log(out.join("\n"));
}

if (failed.length) process.exit(1);
if (args.includes("--exit-code") && changed.length) process.exit(2);
