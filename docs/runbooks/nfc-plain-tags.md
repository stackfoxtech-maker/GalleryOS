# Writing plain NFC tags

A plain NFC tag holds one URL record, the artwork's short link with `?src=nfc`, for example
`https://<site>/s/8P1R3GG8?src=nfc`. Tapping it opens the story page, and the visit is counted as an NFC tap.
Plain tags can be copied: they show where the label points, not that the label is genuine. Secure tags
(NTAG 424 DNA) prove that; see [nfc-secure-tags.md](nfc-secure-tags.md) (ADR 0003).

## Tags to buy

- NTAG213 or larger (NTAG215, NTAG216). The URL needs about 50 bytes; NTAG213 holds 137.
- On-metal tags for metal frames or plinths. Ordinary tags do not read on metal.

## Writing from a phone (Chrome on Android)

1. Use the same short link as the label's QR code (for example channel `wall`, placement `label`). Taps and
   scans are told apart by `?src`, so they do not need separate links. The API returns `nfc_url` with every link.
2. Open `https://<site>/s/<code>/nfc` on the phone.
3. Leave **Lock the tag after writing** on, press **Write tag** and hold the tag to the back of the phone
   until it says it is locked.
4. Tap the tag with a second phone, an iPhone if you have one, and check the right work opens.

Locking is permanent. An unlocked tag on a wall can be rewritten by anyone with a phone to point at another
site, so lock every tag that goes on display.

## Other ways

- iPhone or any phone: NXP TagWriter or a similar app. Write a URL record with the `nfc_url`, then use the
  app's lock (read-only) option.
- Many tags at once: send the supplier a list of `nfc_url` values. Ask for each tag to be locked and labelled
  with its code, so each tag can be matched to its work.

## If a tag is wrong or lost

A locked tag cannot be fixed. Remove it and write a new one for the same link. The short link never changes, so
other labels and QR codes for the work keep working.
