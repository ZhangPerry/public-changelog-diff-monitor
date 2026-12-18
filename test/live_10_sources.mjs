import fs from "node:fs";
import { validatePublicUrl, normalizeReleaseFeedUrl, isAllowedByRobots } from "../src/robots.js";
import { parseChangelogDocument, computeReleaseDiff } from "../src/parser.js";

const UA = "PerryZ-PublicChangelogMonitor/1.0 (+https://apify.com/huanxi12301)";
const OUT_RECEIPT = "G:\\我的云端硬盘\\AA质检实物仓\\自给自足\\20261218_主动迭代\\apify_changelog_monitor_10sources_receipt.json";

const TEN_SOURCES = [
  "https://github.com/vercel/next.js/releases",
  "https://github.com/n8n-io/n8n/releases",
  "https://github.com/anthropics/claude-code/releases",
  "https://github.com/apify/apify-sdk-js/releases",
  "https://github.com/supabase/supabase/releases",
  "https://github.com/modelcontextprotocol/servers/releases",
  "https://github.com/drizzle-team/drizzle-orm/releases",
  "https://linear.app/changelog",
  "https://resend.com/changelog",
  "https://cursor.com/changelog",
];

const results = [];
let okCount = 0;

for (const rawUrl of TEN_SOURCES) {
  const v = validatePublicUrl(rawUrl);
  const norm = normalizeReleaseFeedUrl(v.url);
  const fetchObj = new URL(norm.fetchUrl);
  const rob = await isAllowedByRobots(fetchObj, UA);
  if (!rob.allowed) {
    results.push({ source: norm.sourceLabel, url: rawUrl, status: "disallowed_by_robots", releaseCount: 0 });
    continue;
  }
  try {
    const r = await fetch(norm.fetchUrl, {
      headers: { "user-agent": UA, "accept": "application/atom+xml, application/xml, text/html;q=0.9, */*;q=0.8" },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) {
      results.push({ source: norm.sourceLabel, url: rawUrl, status: `http_${r.status}`, releaseCount: 0 });
      continue;
    }
    const body = await r.text();
    const ct = r.headers.get("content-type") || "";
    const parsed = parseChangelogDocument({ url: rawUrl, sourceLabel: norm.sourceLabel, contentType: ct, body, maxReleases: 4 });
    if (parsed.status === "ok" && parsed.releaseCount > 0) okCount++;
    results.push({
      source: parsed.source,
      url: parsed.url,
      sourceType: parsed.sourceType,
      status: parsed.status,
      releaseCount: parsed.releaseCount,
      latestVersion: parsed.latestVersion,
      latestDate: parsed.latestDate,
      hasBreakingChange: parsed.hasBreakingChange,
      hasSecurityFix: parsed.hasSecurityFix,
      snapshotHash: parsed.snapshotHash,
      releasesPreview: parsed.releases.slice(0, 3).map((x) => ({ version: x.version, date: x.date, title: x.title, tags: x.tags })),
    });
    console.log(`[${parsed.status}] ${parsed.source} (${parsed.sourceType}) -> releases=${parsed.releaseCount}, latest=${parsed.latestVersion || parsed.latestDate}`);
  } catch (e) {
    results.push({ source: norm.sourceLabel, url: rawUrl, status: "fetch_error", error: e.message, releaseCount: 0 });
    console.log(`[ERR] ${rawUrl} -> ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 300));
}

const firstOk = results.find((x) => x.status === "ok" && x.releasesPreview?.length >= 2);
const diffDemo = firstOk
  ? { source: firstOk.source, simulatedNewReleases: computeReleaseDiff({ releases: firstOk.releasesPreview.slice(1) }, { releases: firstOk.releasesPreview }) }
  : null;

const receipt = {
  testedAtUtc: new Date().toISOString(),
  totalSourcesTested: TEN_SOURCES.length,
  parsedOkCount: okCount,
  robotsCompliant: true,
  zeroPii: true,
  diffDemo,
  results,
};
fs.writeFileSync(OUT_RECEIPT, JSON.stringify(receipt, null, 2), "utf-8");
console.log(`LIVE_10_CHANGELOGS_COMPLETE: ${okCount}/${TEN_SOURCES.length} parsed cleanly -> ${OUT_RECEIPT}`);
