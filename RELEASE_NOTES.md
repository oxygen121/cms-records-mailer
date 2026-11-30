# CMS Records 1.1.0-rc.6

Includes RC4 UI and RC5 email redesign (RC5 publication was blocked by the Eta template path; fixed here).

- Explicit Whisper token_timestamps=true. Preserve validated timed text units from verbose_json, reconstruct subword tokens only when they match original text. Invalid timing falls back to original segment; no fabricated timestamps.
- CMS speaker matching uses union of observed intervals: minimum 60% overlap for units up to 8 seconds, 90% for longer segments; reject competing speakers, missing times and explicitly inexact chunk offsets. Short observations retained without old fixed one-second trimming. This remains approximate CMS activity, not voice identification.
- Separate text at speaker changes, distinguish different same-name connections, display unknown speaker in CMS recordings, show share of attributed text units (not accuracy or talk time).
- Admin action to reattribute saved raw segments without ASR, LLM or mail; uses retained roster observations when available. Previous summary marked stale if text changes; repeat AI without full ASR to regenerate. Existing records without token-level timing may require full re-recognition. Original raw segments retained.
- Imported recordings without CMS observations remain anonymous. No GPU or model changes.
- Fix email layout path for Eta. Unit and Docker smoke coverage includes reattribution, unauthorized access, mail guard and template rendering.
- Real CMS/Whisper timestamp alignment, VAD and speaker accuracy on target recordings require validation.
