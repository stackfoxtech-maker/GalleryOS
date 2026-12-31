The page behind a printed code or tag (S-PUB-18) now shows pictures of the work being made.

- A picture of a work can be marked **Being made**, next to "A detail", "The back" and the others.
- The story page shows those pictures under **How it was made** (यह कैसे बनी), after the voice note and videos. They load only when the visitor scrolls to them, so the first view stays as fast as before.
- Pictures that only the team sees stay off the page, and the main picture is not repeated.

One migration: `media.role` accepts `process`.

**Checked:** 102 unit tests, 926 database tests, all 53 end-to-end suites. The link suite now checks order, descriptions, and that a private picture does not appear.

**Not checked:** how it looks with real photos; that needs the Cloudinary account.
