import assert from "node:assert/strict";
import { validatePublicUrl, normalizeReleaseFeedUrl, parseRobotsTxt } from "../src/robots.js";
import { parseChangelogDocument, computeReleaseDiff } from "../src/parser.js";

// Test 1: Public URL & SSRF protection + GitHub Releases Atom auto-upgrade
assert.equal(validatePublicUrl("http://127.0.0.1/changelog").ok, false);
const gh = normalizeReleaseFeedUrl(new URL("https://github.com/vercel/next.js/releases"));
assert.equal(gh.fetchUrl, "https://github.com/vercel/next.js/releases.atom");
assert.equal(gh.sourceLabel, "github:vercel/next.js");
console.log("TEST 1 PASS: Public URL guard & GitHub Atom upgrade");

// Test 2: robots.txt compliance
assert.equal(parseRobotsTxt("User-agent: *\nDisallow: /private\nAllow: /changelog", "/changelog"), true);
assert.equal(parseRobotsTxt("User-agent: *\nDisallow: /private", "/private/notes"), false);
console.log("TEST 2 PASS: robots.txt parser");

// Test 3: Atom XML feed parsing + breaking/security tag classification
const sampleAtom = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title>v2.0.0 — Major Engine Upgrade</title>
    <link href="https://github.com/acme/sdk/releases/tag/v2.0.0"/>
    <updated>2026-12-17T10:00:00Z</updated>
    <content type="html">&lt;p&gt;Breaking change: dropped Node 16 support. Patched CVE-2026-1234 XSS vulnerability.&lt;/p&gt;</content>
  </entry>
  <entry>
    <title>v1.9.4 — Bug Fix Release</title>
    <link href="https://github.com/acme/sdk/releases/tag/v1.9.4"/>
    <updated>2026-12-10T09:00:00Z</updated>
    <content type="html">&lt;p&gt;Fixed retry crash and added faster JSON caching.&lt;/p&gt;</content>
  </entry>
</feed>`;
const atomRes = parseChangelogDocument({ url: "https://github.com/acme/sdk/releases", sourceLabel: "github:acme/sdk", contentType: "application/atom+xml", body: sampleAtom, maxReleases: 5 });
assert.equal(atomRes.status, "ok");
assert.equal(atomRes.releaseCount, 2);
assert.equal(atomRes.latestVersion, "v2.0.0");
assert.equal(atomRes.latestDate, "2026-12-17", `Expected ISO date 2026-12-17 from <updated>, got ${atomRes.latestDate}`);
assert.equal(atomRes.hasBreakingChange, true);
assert.equal(atomRes.hasSecurityFix, true);
console.log("TEST 3 PASS: Atom feed parsed with ISO date + breaking + security classification");

// Test 4: HTML /changelog parsing + invisible Unicode stripping (\u2060)
const sampleHtml = `<!doctype html><html><body><main>
  <article><h2>December 2026 — Instant Diff Webhooks\u2060</h2><time datetime="2026-12-16T08:00:00Z">Dec 16, 2026</time><p>Introducing instant Slack and n8n webhook alerts for new features.</p></article>
  <article><h2>v1.4.0 — Faster Search Index</h2><time datetime="2026-12-02">Dec 2, 2026</time><p>Improved query performance and fixed filter regression.</p></article>
</main></body></html>`;
const htmlRes = parseChangelogDocument({ url: "https://acme.example.com/changelog", sourceLabel: "acme.example.com", contentType: "text/html", body: sampleHtml, maxReleases: 5 });
assert.equal(htmlRes.status, "ok");
assert.equal(htmlRes.releaseCount, 2);
assert.equal(htmlRes.latestDate, "2026-12-16");
assert.equal(htmlRes.releases[0].title.includes("\u2060"), false, "Invisible \\u2060 was not stripped!");
console.log("TEST 4 PASS: HTML changelog parsed cleanly with zero-width Unicode stripped");

// Test 5: Release diff detects newly published breaking release against baseline
const prev = { releases: [atomRes.releases[1]] };
const diff = computeReleaseDiff(prev, atomRes);
assert.equal(diff.length, 1);
assert.equal(diff[0].type, "breaking_release");
assert.equal(diff[0].version, "v2.0.0");
console.log("TEST 5 PASS: Diff engine detected new breaking_release v2.0.0");
console.log("ALL 5/5 PUBLIC CHANGELOG MONITOR UNIT TESTS PASS");
