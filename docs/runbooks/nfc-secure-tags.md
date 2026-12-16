# Setting up secure NFC tags (NTAG 424 DNA)

A secure tag holds the artwork's short link plus two values it works out again on every tap:
`https://<site>/s/<code>?src=nfc&e=<encrypted UID and tap counter>&c=<MAC>`. The API checks the MAC and that
the counter went up since the last tap, so a copied tag or a copied link fails (ADR 0003). The story page then
says one of:

| Result | Page says | Meaning |
|---|---|---|
| genuine | Genuine tag … confirms the tag, not the artwork itself | MAC right, counter went up |
| replayed | This tap was already checked | Same or older counter: a refresh, a shared link or a copy |
| retired | The gallery has retired this tag | Someone retired the tag (below) |
| unregistered | This tag is not registered with the gallery | Valid keys, but nobody registered this UID for this link |
| invalid | This tag failed the gallery's check | Wrong MAC or garbled data: a forgery or a tag set up wrongly |

A genuine tap proves the tag, not the work it is stuck to. Fix tags so they cannot be peeled off and moved,
and retire any tag that comes off.

## What you need

- NTAG 424 DNA tags (on-metal ones for metal frames). Plain NTAG213/215/216 tags cannot do this.
- A USB NFC reader that works with PC/SC, such as an ACR1252U, and NXP TagXplorer or another tool that can
  change NTAG 424 DNA keys and file settings. Phones with Web NFC cannot set tags up.
- A console user with `inventory.link.write` (owner, director, manager, registrar, curator, marketing).

## Setting up one tag

1. Read the tag's UID with any NFC app (NXP TagInfo shows it). It is 7 bytes, such as `04A1B2C3D4E5F6`.
2. Register it against the work's short link:
   `POST /v1/nfc-tags` with `{"code": "<short code>", "uid": "<UID>"}`. The response gives:
   - `sdm.url`: the URL to write, with zeros where the tag will put `e` and `c`
   - `sdm.picc_data_offset`, `sdm.sdm_mac_input_offset`, `sdm.sdm_mac_offset`: where those zeros are in the
     NDEF file
   - `keys`: the tag's three AES keys
3. In TagXplorer, with the tag on the reader:
   1. Select the NTAG 424 DNA application and authenticate with key 0 (factory default: all zeros).
   2. Write an NDEF URI record with `sdm.url` to file 2.
   3. Change file 2's settings: secure dynamic messaging on, UID mirroring on, read-counter mirroring on,
      ASCII encoding, meta read key = key 1, file read key = key 2, counter retrieval = no access. Set the
      PICC data offset, MAC input offset and MAC offset from step 2. Keep reading free and leave writes to
      key 0.
   4. Change key 1 to `keys.sdm_meta_read_key` and key 2 to `keys.sdm_file_read_key`.
   5. Change key 0 to `keys.app_key` last. After this, only someone with the API's keys can change the tag.
4. Tap the tag with a phone. The page should say **Genuine tag**. Tap again: genuine again. Reload the page:
   **already checked**. If it says **failed the check**, the offsets or keys are wrong. Repeat step 3 while
   key 0 is still the default.

Do not save or paste the keys anywhere. Registering the same UID and code again returns the same keys.

## A lost, damaged or moved tag

Retire it: `POST /v1/nfc-tags/<id>/retire` (`GET /v1/nfc-tags?code=<code>` lists a link's tags). Taps on a
retired tag fail from then on, and it cannot be brought back or registered again. Set up a new tag instead.

## The master key

Every tag key is derived from `NFC_MASTER_KEY`, a Railway secret of the API. Nothing else stores the keys.

- Keep a copy only where the owner keeps production secrets. Anyone with it can forge any tag.
- If it changes or is lost, every secure tag fails until it is set up again with new keys.
- Each environment has its own key. A tag set up against staging does not pass in production.
