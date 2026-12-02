# Plan 103 — Photos stored sideways are listed at the size they're seen

Found while checking the owner's first photos (two of Osaka and one of Japan) before their first upload.

- **Photos stored sideways.** A phone photo is often stored sideways with an EXIF tag that says how to turn it. The five copies already followed the tag (`.rotate()`), but the bundled list took the photo's size from before turning it, so a portrait photo was listed as landscape. Its size now comes from the photo as seen.
- **Repeated place names.** Place names that read the same once normalised (`Osaka;Ōsaka`) are now listed once.
- **Tests** in `scripts/media/destinations.test.mjs`: a sideways photo is listed at its seen size, and repeated names appear once.
