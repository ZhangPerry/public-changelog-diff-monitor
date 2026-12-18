import { Actor } from "apify";
import { validatePublicUrl, normalizeReleaseFeedUrl, isAllowedByRobots } from "./robots.js";
import { parseChangelogDocument, computeReleaseDiff } from "./parser.js";

const USER_AGENT = "PerryZ-PublicChangelogMonitor/1.0 (+https://apify.com/huanxi12301; respectful release notes monitor)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function safeCharge(eventName, count = 1) {
  try {
    if (typeof Actor.charge === "function") {
      await Actor.charge({ eventName, count });
    }
  } catch (err) {
    console.log(`[PPE] Charge notice (${eventName}): ${err.message}`);
  }
}

await Actor.init();

try {
  const input = (await Actor.getInput()) || {};
  const urls = Array.isArray(input.urls) && input.urls.length > 0
    ? input.urls
    : [
        "https://github.com/vercel/next.js/releases",
        "https://linear.app/changelog",
        "https://github.com/n8n-io/n8n/releases",
      ];
  const maxReleases = Math.max(1, Math.min(25, Number(input.maxReleasesPerSource || 5)));
  const previousSnapshots = Array.isArray(input.previousSnapshots) ? input.previousSnapshots : [];
  const webhookUrl = typeof input.webhookUrl === "string" ? input.webhookUrl.trim() : "";
  const respectRobotsTxt = input.respectRobotsTxt !== false;
  const requestDelayMs = Math.max(100, Math.min(5000, Number(input.requestDelayMs || 350)));

  await safeCharge("actor-start", 1);

  const prevBySource = new Map();
  for (const snap of previousSnapshots) {
    if (snap?.source) prevBySource.set(String(snap.source).toLowerCase(), snap);
    if (snap?.url) prevBySource.set(String(snap.url).toLowerCase(), snap);
  }

  const results = [];
  let parsedOkCount = 0;
  let totalNewReleases = 0;

  for (let i = 0; i < urls.length; i++) {
    const rawUrl = urls[i];
    const check = validatePublicUrl(rawUrl);
    if (!check.ok) {
      const bad = { source: null, url: rawUrl, sourceType: "invalid", status: "invalid_url", error: check.reason, capturedAtUtc: new Date().toISOString(), releaseCount: 0, newReleasesCount: 0, releases: [], newReleases: [] };
      await Actor.pushData(bad);
      results.push(bad);
      continue;
    }

    const norm = normalizeReleaseFeedUrl(check.url);
    const fetchUrlObj = new URL(norm.fetchUrl);

    if (respectRobotsTxt) {
      const rob = await isAllowedByRobots(fetchUrlObj, USER_AGENT);
      if (!rob.allowed) {
        const skipped = { source: norm.sourceLabel, url: rawUrl, sourceType: norm.hint, status: "disallowed_by_robots", capturedAtUtc: new Date().toISOString(), releaseCount: 0, newReleasesCount: 0, releases: [], newReleases: [] };
        await Actor.pushData(skipped);
        results.push(skipped);
        continue;
      }
    }

    try {
      const res = await fetch(norm.fetchUrl, {
        headers: {
          "user-agent": USER_AGENT,
          "accept": "application/atom+xml, application/rss+xml, application/xml, text/html;q=0.9, */*;q=0.8",
          "accept-language": "en-US,en;q=0.9",
        },
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        const errItem = { source: norm.sourceLabel, url: rawUrl, sourceType: norm.hint, status: `http_${res.status}`, capturedAtUtc: new Date().toISOString(), releaseCount: 0, newReleasesCount: 0, releases: [], newReleases: [] };
        await Actor.pushData(errItem);
        results.push(errItem);
        continue;
      }

      const body = await res.text();
      const ct = res.headers.get("content-type") || "";
      const parsed = parseChangelogDocument({ url: rawUrl, sourceLabel: norm.sourceLabel, contentType: ct, body, maxReleases });

      // Only charge changelog-parsed when structured releases were actually extracted
      if (parsed.status === "ok" && parsed.releaseCount > 0) {
        parsedOkCount++;
        await safeCharge("changelog-parsed", 1);
      }

      const prev = prevBySource.get(parsed.source.toLowerCase()) || prevBySource.get(rawUrl.toLowerCase());
      const newReleases = prev ? computeReleaseDiff(prev, parsed) : [];
      parsed.newReleases = newReleases;
      parsed.newReleasesCount = newReleases.length;

      if (prev) {
        await safeCharge("release-diff-detected", 1);
        totalNewReleases += newReleases.length;
      }

      await Actor.pushData(parsed);
      results.push(parsed);
    } catch (err) {
      const errItem = { source: norm.sourceLabel, url: rawUrl, sourceType: norm.hint, status: "fetch_error", error: err.message, capturedAtUtc: new Date().toISOString(), releaseCount: 0, newReleasesCount: 0, releases: [], newReleases: [] };
      await Actor.pushData(errItem);
      results.push(errItem);
    }

    if (i < urls.length - 1) await sleep(requestDelayMs);
  }

  const changedSources = results.filter((r) => (r.newReleasesCount || 0) > 0);
  let webhookSent = false;
  if (webhookUrl && changedSources.length > 0 && validatePublicUrl(webhookUrl).ok) {
    try {
      const wr = await fetch(webhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          source: "public-changelog-diff-monitor",
          capturedAtUtc: new Date().toISOString(),
          updates: changedSources.map((s) => ({ source: s.source, url: s.url, newReleases: s.newReleases })),
        }),
        signal: AbortSignal.timeout(8000),
      });
      webhookSent = wr.ok;
    } catch {}
  }

  await Actor.setValue("SUMMARY", {
    capturedAtUtc: new Date().toISOString(),
    requestedUrls: urls.length,
    parsedOkCount,
    totalNewReleases,
    webhookSent,
  });
} finally {
  await Actor.exit();
}
