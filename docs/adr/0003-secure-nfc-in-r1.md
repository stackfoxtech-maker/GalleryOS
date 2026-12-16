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

- New tables beyond the bible: `nfc_tags` (UID, key version, last counter, short code, status) and `link_events` (scans).
- Tags are programmed by the supplier or with a USB reader and a script. Web NFC cannot set up SDM.
- The UI says a secure tap proves the tag is genuine, not the artwork.
