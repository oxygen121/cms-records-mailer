# CMS Records 1.1.0-rc.3

CPU release candidate. Includes RC2. No NVIDIA/GPU changes.

- Recommended ASR: full Whisper large-v3 Q5_0; explicit model file/name, no silent replacement or automatic download.
- Admin AI settings: initial prompt, VAD and threshold, optional separate LLM punctuation/case editing. Edits are checked against original word tokens; no lexical substitutions and no automatic use in summary. Defaults VAD/edit off until configured.
- Queue pause/cancel at next safe processing boundary; resume with saved checkpoints; priority for pending tasks, no preemption. No service restart required. Cancel retains checkpoints (30 days). One app instance.
- Service URI exclusions for roster and CDR, group roster sessions by SIP/JID when available, count overlapping presence once. Raw samples remain for diagnostics; CDR stays a separate per-leg source. Old records with missing URI cannot be reliably merged; configured exact service name can be hidden on recording page.
- Better grouping of very short transcript rows and HH:MM:SS participant stats.
- Real CMS integration, VAD timestamps, actual inference quality and performance on target VM still require verification. No video playback changes.
