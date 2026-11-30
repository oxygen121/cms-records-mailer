# CMS Records 1.1.0-rc.5

Email design release based on RC4.

- Unified branded recording and AI-summary HTML emails, with a shared responsive 640px table layout, inline styles, Outlook conditional width and button spacing, dark-mode CSS for compatible clients, and no remote images or fonts.
- Clear primary watch action, secondary download link, metadata, fallback URL, and localized preheader.
- Follow-up notice shown only when AI and AI email are enabled; attachment notice only when a transcript is attached. Notification time is labeled explicitly, not represented as the conference start time.
- Safe, basic Markdown rendering with proper list containers; AI-review disclaimer.
- Russian, English and Spanish templates; render and escaping checks in CI.
- SMTP transport, credentials, CMS, NFS, AI processing, model configuration and database schema unchanged.
- Actual Outlook desktop and dark-mode rendering requires validation in the target mail client; CI checks rendered HTML, not client screenshots.
