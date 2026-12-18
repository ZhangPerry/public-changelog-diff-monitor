const BLOCKED_HOSTS = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[::1\]|169\.254\.)/i;

export function validatePublicUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || "").trim());
  } catch {
    return { ok: false, reason: "Invalid URL format" };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return { ok: false, reason: `Unsupported protocol: ${u.protocol}` };
  }
  if (BLOCKED_HOSTS.test(u.hostname)) {
    return { ok: false, reason: "Private or local network hosts are forbidden" };
  }
  return { ok: true, url: u };
}

export function normalizeReleaseFeedUrl(urlObj) {
  // Automatically upgrade GitHub /owner/repo/releases to official Atom XML feed for clean, reliable parsing
  const ghMatch = urlObj.href.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/?$/i);
  if (ghMatch) {
    return {
      fetchUrl: `https://github.com/${ghMatch[1]}/${ghMatch[2]}/releases.atom`,
      sourceLabel: `github:${ghMatch[1]}/${ghMatch[2]}`,
      hint: "atom",
    };
  }
  return {
    fetchUrl: urlObj.href,
    sourceLabel: urlObj.hostname.replace(/^www\./, ""),
    hint: /\.(atom|xml|rss)(\?|$)/i.test(urlObj.pathname) ? "feed" : "html",
  };
}

export function parseRobotsTxt(robotsText, pathname) {
  const lines = String(robotsText || "").split(/\r?\n/);
  let applies = false;
  const disallows = [];
  const allows = [];
  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();
    if (key === "user-agent") applies = val === "*" || /changelogmonitor|apify/i.test(val);
    else if (applies && key === "disallow" && val) disallows.push(val);
    else if (applies && key === "allow" && val) allows.push(val);
  }
  const matchLen = (rules) =>
    rules.reduce((best, rule) => {
      const clean = rule.replace(/\*.*$/, "");
      return clean && pathname.startsWith(clean) ? Math.max(best, clean.length) : best;
    }, 0);
  const disLen = matchLen(disallows);
  const allowLen = matchLen(allows);
  return disLen === 0 || allowLen >= disLen;
}

export async function isAllowedByRobots(urlObj, userAgent) {
  try {
    const res = await fetch(`${urlObj.origin}/robots.txt`, {
      headers: { "user-agent": userAgent },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return { allowed: true, status: res.status };
    return { allowed: parseRobotsTxt(await res.text(), urlObj.pathname || "/"), status: res.status };
  } catch {
    return { allowed: true, status: "unreachable" };
  }
}
