# Landing video — API spend ledger

Approved budget: **US$25.00**. No secrets in this file.

## Official pricing (checked 2026-12-08)

The model page (aistudio.google.com/docs/models/gemini-omni-flash) lists these prices for `gemini-omni-1.2-flash` on the paid tier:

- **Input:** $1.50 per 1M tokens (text, image or video).
- **Video output:** $12.00 per 1M tokens, thinking tokens included.
- **Video tokens per second:**
  - 360p: 1,931 tokens/s (~$0.023/s)
  - 720p: 5,792 tokens/s (~$0.07/s)
  - 1080p (upscaled): 8,688 tokens/s (~$0.104/s)
  - 4K (upscaled): 17,376 tokens/s (~$0.209/s)
- **Free tier:** "Not available". Rate limits are "Not supported" on the free tier, so billing is required.

The formula for 1080p is: estimate = seconds × 8,688 × $12 / 1M, plus prompt input (≈ $0.001), plus thinking tokens (unknown, so we allow a +10% margin).

## Ledger

Each row's estimate is written **before** its call is made. The actual cost comes from the response's `usage` tokens, if the response returns them.

| # | When (UTC) | Clip | Settings | Estimate | Running est. total | Actual (from usage) | Result |
|---|------------|------|----------|----------|--------------------|---------------------|--------|
| — | 2026-12-08 | (free model-metadata checks only) | — | $0.00 | $0.00 | $0.00 | key OK; Veo ids 404 |
| 1 | 2026-12-09 05:51 | 1 precision-cut | 6s 1080p 16:9 | $0.688 | $0.688 | $0.00 | not sent: SDK import failed on Windows before the request (script bug, fixed) |
| 2 | 2026-12-09 05:52 | 1 precision-cut | 6s 1080p 16:9 | $0.688 | $0.688 | $0.00 | rejected: 429, key's project is on the Free Tier (limit 0 requests/day); no video generated |
| 3 | 2026-12-09 05:58 | 1 precision-cut | 6s 1080p 16:9 | $0.688 | $0.688 | $0.640 (234 in / 52,128 video / 1,197 thinking tok) | ok, 61s, shot-1-precision-cut-1080p-16x9-r3.mp4 |
| 4 | 2026-12-09 06:03 | 2 blow-dry-style | 6s 1080p 16:9 | $0.688 | $1.376 | $0.637 (228 in / 52128 video / 928 thinking tok) | ok, 80s, shot-2-blow-dry-style-1080p-16x9-r4.mp4 |
| 5 | 2026-12-09 06:04 | 3 beauty-care | 6s 1080p 16:9 | $0.688 | $2.064 | $0.636 (219 in / 52128 video / 878 thinking tok) | ok, 55s, shot-3-beauty-care-1080p-16x9-r5.mp4 |
| 6 | 2026-12-09 06:05 | 4 the-reveal | 6s 1080p 16:9 | $0.688 | $2.752 | $0.636 (233 in / 52128 video / 883 thinking tok) | ok, 52s, shot-4-the-reveal-1080p-16x9-r6.mp4 |
