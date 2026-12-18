import crypto from "node:crypto";
import * as cheerio from "cheerio";

function clean(s) {
  return String(s || "")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractVersion(text) {
  const m = String(text || "").match(/\b(v?\d+\.\d+(?:\.\d+)?(?:-[a-z0-9.-]+)?)\b/i);
  return m ? m[1] : null;
}

export function extractDate(text) {
  const s = String(text || "");
  const iso = s.match(/(?<!\d)(20\d{2}-\d{2}-\d{2})(?!\d)/);
  if (iso) return iso[1];
  const human = s.match(/\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+20\d{2}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+20\d{2})\b/i);
  if (human) {
    const d = new Date(human[1]);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    return human[1];
  }
  return null;
}

export function classifyRelease(text) {
  const tags = [];
  const s = String(text || "");
  if (/\b(breaking change|breaking:|removed support|dropped support|incompatible|migration required|deprecated)\b/i.test(s)) tags.push("breaking");
  if (/\b(cve-\d{4}|security|vulnerability|xss|csrf|ssrf|patch(?:ed)? auth|privilege escalation)\b/i.test(s)) tags.push("security");
  if (/\b(new feature|added|introducing|launch(?:ed|ing)?|support for|now supports|enhancement)\b/i.test(s)) tags.push("feature");
  if (/\b(bug ?fix|fixed|resolved|regression|crash|hotfix|patch)\b/i.test(s)) tags.push("fix");
  if (/\b(performance|faster|latency|memory usage|optimi[sz]ed)\b/i.test(s)) tags.push("performance");
  if (tags.length === 0) tags.push("update");
  return tags;
}

function parseAtomOrRss(body, baseUrl, maxItems) {
  const $ = cheerio.load(body, { xmlMode: true });
  const releases = [];

  // Atom <entry>
  $("entry").each((_, el) => {
    if (releases.length >= maxItems) return;
    const title = clean($(el).find("title").first().text());
    const link = $(el).find("link").first().attr("href") || clean($(el).find("link").first().text()) || baseUrl;
    const updated = clean($(el).find("updated, published").first().text());
    const rawContent = $(el).find("content, summary").first().text() || "";
    const plainContent = clean(cheerio.load(rawContent).text()).slice(0, 420);
    const fullLink = link.startsWith("http") ? link : new URL(link, baseUrl).href;
    const combined = `${title} ${plainContent}`;
    const version = extractVersion(title) || extractVersion(fullLink);
    const date = extractDate(updated) || extractDate(combined);

    if (title) {
      releases.push({
        version,
        date,
        title: title.slice(0, 160),
        url: fullLink,
        tags: classifyRelease(combined),
        summary: plainContent || title,
      });
    }
  });

  // RSS <item>
  if (releases.length === 0) {
    $("item").each((_, el) => {
      if (releases.length >= maxItems) return;
      const title = clean($(el).find("title").first().text());
      const link = clean($(el).find("link").first().text()) || baseUrl;
      const pubDate = clean($(el).find("pubDate, dc\\:date").first().text());
      const desc = clean(cheerio.load($(el).find("description, content\\:encoded").first().text() || "").text()).slice(0, 420);
      const combined = `${title} ${desc}`;
      if (title) {
        releases.push({
          version: extractVersion(title) || extractVersion(link),
          date: extractDate(pubDate) || extractDate(combined),
          title: title.slice(0, 160),
          url: link.startsWith("http") ? link : new URL(link, baseUrl).href,
          tags: classifyRelease(combined),
          summary: desc || title,
        });
      }
    });
  }

  return releases;
}

function parseHtmlChangelog(body, baseUrl, maxItems) {
  const $ = cheerio.load(body);
  $("script, style, noscript, svg, nav, footer").remove();
  const releases = [];
  const seen = new Set();

  // Strategy 1: Semantic <article> or changelog entry blocks
  $("article, [class*='changelog'] section, [class*='release'], [data-testid*='changelog']").each((_, el) => {
    if (releases.length >= maxItems) return;
    const headEl = $(el).find("h1, h2, h3").first();
    const title = clean(headEl.text());
    if (!title || title.length < 4 || title.length > 160) return;
    const key = title.toLowerCase();
    if (seen.has(key)) return;

    const timeEl = $(el).find("time").first();
    const dateStr = timeEl.attr("datetime") || clean(timeEl.text()) || clean($(el).text()).slice(0, 200);
    const href = headEl.find("a").attr("href") || $(el).find("a[href*='changelog'], a[href*='release']").first().attr("href") || "";
    const entryUrl = href ? (href.startsWith("http") ? href : new URL(href, baseUrl).href) : baseUrl;
    const summary = clean($(el).text()).replace(title, "").trim().slice(0, 380);
    const combined = `${title} ${summary}`;

    seen.add(key);
    releases.push({
      version: extractVersion(title) || extractVersion(summary),
      date: extractDate(dateStr),
      title,
      url: entryUrl,
      tags: classifyRelease(combined),
      summary: summary || title,
    });
  });

  // Strategy 2: Headings (h2/h3) inside <main> when page doesn't wrap entries in <article>
  if (releases.length < 2) {
    $("main h2, main h3, h2, h3").each((_, el) => {
      if (releases.length >= maxItems) return;
      const title = clean($(el).text());
      if (!title || title.length < 5 || title.length > 140) return;
      if (/^(table of contents|subscribe|newsletter|follow us|footer|navigation|menu|sign up|get started)$/i.test(title)) return;
      const key = title.toLowerCase();
      if (seen.has(key)) return;

      const parentText = clean($(el).parent().text()).slice(0, 500);
      const nextText = clean($(el).next().text()).slice(0, 320);
      const combined = `${title} ${nextText} ${parentText}`;
      const version = extractVersion(title);
      const date = extractDate(combined);

      // Keep headings that have version/date or meaningful adjacent summary copy
      if (!version && !date && nextText.length < 20) return;
      const href = $(el).find("a").attr("href") || "";
      const entryUrl = href ? (href.startsWith("http") ? href : new URL(href, baseUrl).href) : baseUrl;

      seen.add(key);
      releases.push({
        version,
        date,
        title,
        url: entryUrl,
        tags: classifyRelease(combined),
        summary: (nextText || parentText).slice(0, 360),
      });
    });
  }

  return releases;
}

export function parseChangelogDocument({ url, sourceLabel, contentType = "", body = "", maxReleases = 5 }) {
  const trimmed = String(body || "").trim();
  const isFeed = /xml|atom|rss/i.test(contentType) || /^<\?xml|<feed\b|<rss\b/i.test(trimmed.slice(0, 300));
  const releases = isFeed
    ? parseAtomOrRss(trimmed, url, maxReleases)
    : parseHtmlChangelog(trimmed, url, maxReleases);

  const canonical = releases.map((r) => `${r.version || ""}|${r.title.toLowerCase()}|${r.date || ""}`).join("\n");
  const snapshotHash = crypto.createHash("sha256").update(canonical).digest("hex").slice(0, 16);

  return {
    source: sourceLabel,
    url,
    sourceType: isFeed ? "atom_rss" : "html_changelog",
    status: releases.length > 0 ? "ok" : "no_releases_detected",
    capturedAtUtc: new Date().toISOString(),
    releaseCount: releases.length,
    latestVersion: releases[0]?.version || null,
    latestDate: releases[0]?.date || null,
    hasBreakingChange: releases.some((r) => r.tags.includes("breaking")),
    hasSecurityFix: releases.some((r) => r.tags.includes("security")),
    snapshotHash,
    releases,
  };
}

export function computeReleaseDiff(prevItem, currItem) {
  if (!prevItem || !Array.isArray(prevItem.releases)) return [];
  const prevKeys = new Set(prevItem.releases.map((r) => `${(r.version || "").toLowerCase()}|${r.title.toLowerCase()}`));
  const newReleases = [];
  for (const r of currItem.releases || []) {
    const key = `${(r.version || "").toLowerCase()}|${r.title.toLowerCase()}`;
    if (!prevKeys.has(key)) {
      newReleases.push({
        type: r.tags.includes("breaking") ? "breaking_release" : r.tags.includes("security") ? "security_release" : "new_release",
        version: r.version,
        date: r.date,
        title: r.title,
        url: r.url,
        tags: r.tags,
      });
    }
  }
  return newReleases;
}
