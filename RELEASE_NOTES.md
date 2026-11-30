# CMS Records 1.1.0-rc.8

Retention and deletion, includes RC7.

- Admin retention settings persisted in MongoDB. Defaults: automatic cleanup disabled, new records protected, video 90 days, AI and archive 365 days, checkpoints/CMS raw events 30 days, audit 180 days. Existing locks preserved. TTL for raw events and checkpoints remains independent (positive days only).
- Independent video and AI deletion; archive metadata expires only once both are deleted. Manual single/bulk delete and bulk protection, confirmation, preview up to 100 eligible records, storage and Mongo collection stats, queue/recovery and retention audit.
- Main app retains read-only NFS. Physical deletion opt-in via compose.retention.yaml and a separately mounted writable export; one worker, path/fingerprint checks, no directory deletion, fail closed on changed or missing file. Same DB credentials as app; isolate service/network and provide least necessary NAS rights.
- Active HTTP transfers, remux and nonterminal mail/AI jobs prevent deletion; locks required to be explicitly removed. Legacy direct file URLs now require a live archive row and redirect to protected media.
- Tagged new AI checkpoints are deleted per recording; legacy untagged checkpoints expire by TTL. Shared CMS raw events and existing audit/backup/email copies are not erased with a recording. Minimal tombstone prevents duplicate CDR/import resurrection. Current-generation/legacy matching cache copies removed; older unrelated cache generations expire by LRU.
- Automatic cleanup applies to previously recorded unlocked records once enabled. Queued physical jobs continue even after disabling automatic cleanup; cancel pending jobs separately. No live NAS deletion during upgrade.
- Single app and one retention worker supported; in-flight external clients/backup copies cannot be revoked. Failed uncertain physical jobs need operator review. No tests against production NAS.
