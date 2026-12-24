# Flash Stories

Personal, local-first German listening practice. The three Berlin scenes are development fixtures. No account, server database or paid API is required.

## Run

Use Node 24 and npm. Run `npm ci`, then `npm run dev`. For offline testing use `npm run build` and `npx vite preview`. Open the site once online and allow the service worker to install. Run `npm test` after building with Google Chrome installed. The Playwright suite serves dist under /Langder/ on loopback, uses a disposable browser profile, simulates speech callbacks and uses real HTML audio with a generated silent WAV. Test device voice quality and autoplay policies separately.

For GitHub Pages, push to main and select GitHub Actions under Settings → Pages. The workflow publishes only dist. Vite uses relative URLs and in-memory navigation. Keep production ZIPs, backups and CSVs outside public. A new hostname, port or browser profile has separate storage. Back up before migrating.

## Stories

Select a story and episode, then choose Smart Feed for flashcards or Continuous Viewing for hands-free playback. In Continuous Viewing the Shuffle toggle changes the order from the next sentence. Listening never changes FSRS ratings. In Smart Feed swipe left for “I don't know” (Again) or right for “Understood” (Good). Swipe up for next and down for previous. Tap Stories to return.

Three built-in tracks are available offline. A matching dataset track takes priority. Set Music volume to zero to disable background music. Playback settings support German then English, a final German repeat, German only and silent captions. Voice availability depends on the device. Some voices require network access. Select local voices for offline use. Browser autoplay restrictions may require another tap.

Progress shows a local-time calendar of sentence starts including replays, with a unique sentence count for the selected date. Earlier View events tracked screen visits and are excluded. The graph counts distinct sentences whose latest rating at that date was Understood. This is a self-assessment. Only scenes in the current dataset are shown.

Smart Feed rotates due, unreviewed and weak scenes, then falls back to others, excluding up to eight recent scenes when possible. FSRS updates only on explicit ratings. For reviews overdue by more than 24 hours, the delivery plan groups them by the larger of the last ten days' mean review count (rounded up), one or one seventh of the backlog (rounded up). Original due dates and memory state stay intact. There is no daily limit.

## Data

IndexedDB database FlashStories uses datasets, characters, scenes, vocabulary, assets, progress, review_events and settings. Content keys combine dataset_id and id. Progress uses a serialized pair of dataset and scene IDs. Keep both stable across updates. Importing the same dataset ID replaces content including local edits. Deleting a dataset retains history. Settings → Dataset Manager exports one dataset, history JSON or a full ZIP. Import a full ZIP on the destination device to replace local data after confirmation. Clearing site data or device storage pressure can remove all local data.

## Package format

See [package.schema.json](package.schema.json) for the combined JSON structure, [src/schema.ts](src/schema.ts) for the executable Zod schema and [src/sample.ts](src/sample.ts) for fixture generation. Export Berlin Diaries for a working example.

- At ZIP root include manifest.json with schema_version "1", dataset_id, dataset_version, dataset_name, source_language "de-DE" or "it-IT", translation_language "en-US", cefr_level, character_file "characters.json", vocabulary_file "vocabulary.json", scenes_file "scenes.json", music_tracks and voice_profiles.
- music_tracks is an array of objects with unique id, mood and path. voice_profiles maps profile IDs to device voice names or objects keyed by language tag. Empty defaults are [] and {}.
- characters.json is an array with id, name, optional description, voice_profile and illustration_reference. vocabulary.json contains id, lemma, part_of_speech, english_meaning, source_row_ids, optional article, plural and forms (surface strings for inflected words).
- scenes.json is a nonempty array. Each scene has id, episode_id (display title), sequence (nonnegative integer), cefr_level, character_ids, german_text, english_text, target_vocabulary_ids (prefer 3–4), source_row_ids, illustration, mood, music_id (nullable), animation and narration_segments. For each segment provide language (de-DE or en-US), speaker_id (character ID, narrator or null), optional voice_profile, text and audio_file (relative path or null). Empty language groups use the full sentence. See moods and motions in the schema for allowed values.
- Use root-relative archive paths with forward slashes, e.g. illustrations/0.jpg, audio/german/0.mp3, audio/english/0.wav and music/theme.m4a. Optional music_attributions.json and coverage_report.json are retained. Supported formats are JPEG, PNG, WebP, MP3, WAV, OGG, M4A and AAC subject to browser decoding.
- Import processes individual entries into temporary IndexedDB storage before transactional replacement. Allow space for both old and new copies. Limits are 30,000 files, 4 GiB expanded, 50 MiB per JSON and 150 MiB per media file. Exports assemble a ZIP Blob and large archives may exceed mobile memory. Use trusted learning packages.


## Music edition

[Open Flash Stories](https://tamago55.github.io/flash-stories/) · [Download Berlin Diaries](https://github.com/Tamago55/flash-stories/releases/download/sample-v1/Berlin-Diaries.zip). Use Settings → Dataset Manager → Import ZIP or restore. The music edition uses a separate dataset ID.

“Carefree”, “Local Forecast” and “Porch Swing Days - slower” by [Kevin MacLeod](https://incompetech.com/) are licensed under [Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/). The app and ZIP include 45-second excerpts with volume fades, re-encoded as MP3, and source URLs in music_attributions.json.

### Story organization

Each ZIP represents one story. Give each story its own stable `dataset_id`. The optional manifest field `"story": {"id":"work","title":"At work","kind":"listening"}` controls the title and category. Supported categories are listening, speaking, writing and other. Settings lets you change the category. It does not change playback.

Within a story, group scenes by `episode_id` and use a global sequence across episodes. The first scene determines episode order. Existing packages become individual stories on upgrade, retaining their review history. A course with multiple episodes only needs one import.

### Daily progress

Expand an episode to see each sentence or tap a sentence to start there. Smart Feed awards 100% for Understood and resets the sentence to zero for Again. Smart Feed advances to the next unfinished episode, wrapping around and returning to Stories when all are complete. Continuous Viewing only counts plays. Choose Repeat episode or Repeat all episodes alongside Shuffle. Switching scope keeps the current sentence playing.

Each sentence loses credit by local calendar day using the FSRS forgetting curve and its card stability (one day if unrated). The story and episode percentages are the floor of the mean of their sentence scores. Only full completion earns 100%. Reaching 100% earns the day once. Five consecutive earned days unlock the Hall of Fame, retained in the review history even if scores fall later. Back up your history to preserve it.

Run `node mastery-test.mjs` to check decay, streaks and recovery.

Italian packages use it-IT narration followed by en-US. The legacy german_text field holds the study sentence for both languages. The manifest determines the label and device speech language.
