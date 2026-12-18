# Compliance & Ethical Scraping Statement

`public-changelog-diff-monitor` accesses only public software release notes, public `/changelog` pages, and official public RSS/Atom feeds:
1. Public HTTP/HTTPS URLs only (blocks localhost/private IP ranges).
2. Respects `robots.txt` (`respectRobotsTxt: true` by default); disallowed paths are skipped and never billed.
3. Zero PII collection (extracts only public product version numbers, dates, and release highlights).
4. Polite sequential fetching with configurable delay (`requestDelayMs`).
