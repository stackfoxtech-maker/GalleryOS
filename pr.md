Adding a work is faster, and works without a connection (S-INV-03).

**On the form**
- Pictures come first: choose, drop or take them before the work is saved. They go up with it.
- The artist field finds a name as you type. Someone new is added on the spot.
- "Ready to publish: 5 of 7" says what is still missing, by the same rules the API uses. "Save and publish" does it all in one step.
- Sizes can be typed in centimetres or inches.
- A picture that another work already has is pointed out, with a link to compare.
- Resale, export, provenance and earlier shows are folded away until needed.

**Drafts**
- What you type, and the pictures, are kept on the device while you work. After a reload or a closed tab you can continue or throw it away. Drafts nobody opens for 30 days are removed.
- Without a connection a finished work waits on the device and is sent by itself, from any page, when the connection is back.
- The device chooses the work's id, so sending twice makes one work, and a break half-way does not send a picture twice. A draft only ever goes to the gallery and the person it was made for.
- If the gallery refuses it later (for example a number already in use), it comes back as a draft with the reason.

**Limits**
- The page has to be open already when the connection goes; opening it offline needs a service worker.
- Drafts stay in the browser of that device after signing out, without encryption. Another person signing in there does not see them in Gallery OS.
- The artist list holds the first 500 names, as before.

**Tests:** 99 unit tests, the end-to-end suites, and a new test in a real browser for all of the above, with the connection cut and with an upload that breaks half-way. Cloudinary is faked in these tests.
