# ADR 0003: Secure NFC tags (NTAG 424 DNA) move to R1

- Status: accepted
- Date: 2026-12-16
- Bible: §20 (artwork link hub), feature register (secure tags planned for R2)

## Decision

R1 ships both:

- **Plain NFC tags** (NDEF) that hold the artwork's short link, `https://<domain>/s/{code}?src=nfc`, the same link the QR code holds.
- **NTAG 424 DNA tags** using SUN/SDM. Each tap produces encrypted data and a CMAC. The API checks them with a per-tag key derived from a master key kept in a Railway secret, and refuses any tap counter that does not go up, so a copied tap fails.

Short links point only at records (artwork, artist, show, gallery), never at arbitrary URLs.

## Consequences

- New tables beyond the bible: `nfc_tags` (UID, last counter, short code, status) and `link_events` (scans, with each secure tap's verdict).
- Keys are derived with HMAC-SHA256 from `NFC_MASTER_KEY`: the read key from the short code, the MAC key and the tag's own key from the code and the UID. No key is stored, and one cloned tag forges no other. There is no key version yet: rotating the master key means setting up every tag again. Add a version column before the first rotation.
- A retired tag stays retired, so a tag peeled off one work cannot vouch for another.
- Tags are programmed by the supplier or with a USB reader and a script. Web NFC cannot set up SDM.
- The UI says a secure tap proves the tag is genuine, not the artwork.
