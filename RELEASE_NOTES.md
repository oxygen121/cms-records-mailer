# CMS Records 1.1.0-rc.7

Media delivery and local cache release, includes RC6.

- Shared Range-capable media sender for authenticated and guest routes: expected disconnects are counted without Express stack traces; real filesystem/transfer errors remain visible.
- Detect fragmented MP4 and late-moov MP4; skip ordinary fast-start MP4. Single asynchronous FFmpeg stream-copy remux, no transcoding or original modifications. New CDR recordings enqueue after archive persistence; old recordings enqueue on opening their page.
- Bounded managed cache (30 GiB default), disk reserve (20 GiB default), LRU eviction and periodic maintenance, temporary output validation, source-change checks, atomic publication, active leases and five-minute recent-use protection.
- Explicit playback variant URL prevents mixing original and optimized byte ranges. Existing player keeps original until page reload; evicted/changed variant returns 410 and requires page reload. Downloads and guest direct links remain original.
- Admin diagnostics: Range/206, completed/aborted/errors, server header timing, cache capacity and activity, safe clear of unused managed files. Counters reset on restart.
- FASTSTART_ENABLED remains opt-in for existing installations; set true to enable. MEDIA_DEBUG optional; no URL/token logged by media sender. One worker, in-memory queue; unfinished jobs can be requested again on viewing after restart. Managed cache only; unrelated files not removed. Free-space monitoring is best-effort, not a filesystem quota.
- Automated tests: MP4 detection, error classification, real FFmpeg fixture and Range responses, original download, variant stability and admin cache clear.
- No change to NFS permissions, Mongo schema, AI models, SMTP or CMS settings. Browser playback improvement still requires real A/B validation.
