# Public Changelog & Release Notes Monitor (JSON + Diffs)

Monitor any public software `/changelog` page, RSS/Atom release feed, or GitHub `/releases` URL in one lightweight call. Extracts structured release entries (`version`, `date`, `title`, `url`, `summary`), automatically tags **breaking changes**, **security fixes**, **features**, and **bug fixes**, computes diffs against a previous snapshot, and optionally pushes webhook alerts to **n8n**, **Slack**, or **Discord**.

Designed for **AI Coding Agents (MCP)**, DevRel & competitor intelligence workflows, and automated dependency release tracking.

## Why Use This Actor?
- **Auto-Upgrades GitHub Releases**: Pass `https://github.com/owner/repo/releases` and the Actor automatically uses the clean official `.atom` feed — fast, reliable, zero HTML scraping fragility.
- **Works on SaaS `/changelog` Pages Too**: Parses semantic HTML changelogs (`linear.app/changelog`, `resend.com/changelog`, `cursor.com/changelog`, etc.) into the exact same JSON schema.
- **Instant Breaking & Security Classification**: Flags `breaking`, `security`, `feature`, `fix`, and `performance` tags on every release automatically.
- **Pay-Per-Event Fairness**: Failed fetches or `robots.txt`-disallowed URLs are **never charged**. Runs comfortably inside `256–512 MB` RAM.

## Pay-Per-Event Pricing
| Event | Price (USD) | When Charged |
| :--- | :--- | :--- |
| `actor-start` | `$0.005` | Once per run initialization |
| `changelog-parsed` | `$0.015` | Per changelog/feed successfully parsed into structured releases (errors = `$0`) |
| `release-diff-detected` | `$0.010` | Per source when baseline comparison (`previousSnapshots`) is enabled |

## Related Tools by PerryZ Studio
- **SaaS Pricing & Tier Change Monitor (Apify PPE)**: https://apify.com/huanxi12301/saas-pricing-change-monitor
- **Custom n8n, Python & AI Agent Automations**: https://www.fiverr.com/perryzhang6006
- **Open-Source Dev Tools (`SheetGuard Studio`, `SlopGuard`) & Games (`Prism Snap`)**: https://github.com/ZhangPerry

## License
MIT
