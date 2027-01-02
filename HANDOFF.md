# Hand-off: own-shelf

The note to read at the start of a session. Checked against `main` at v90 on 2027-01-02. It replaces a much longer one, now [docs/handoff-archive.md](docs/handoff-archive.md): **outdated**, but searchable for how a feature behaves or why it was made.

own-shelf is Nhat's reading app: books, pasted articles, web pages, Kindle notes, manga and an anime list, read mostly as an iPhone home-screen app. It runs on **GitHub Pages**, **Firebase** (Google sign-in, Firestore sync) and a **Cloudflare Worker** (link import).

- Live: https://ngnnah.github.io/own-shelf/. Every push to `main` deploys it. The repo is public.
- The running version is `VERSION` in `sw.js`; Settings and the foot of the shelf show it.
- It was once called Upwind, and internal names still say so: `upwind:*` localStorage keys, the `upwind` IndexedDB, `app: 'upwind'` in backups, the `upwind-reader` Firebase project. Don't rename them; they hold data.

## Open work

1. **The Notebook on the iPhone:** v84 stopped the crash (Nhat, 2027-01-02: "notebook opens now"); v95 makes it faster, timed only in Chrome. If it crashes again, suspect memory first: `nbBook` in `app.js`, and don't read more books at once to go faster. What is left of the wait is the first look at a chapter that isn't on the phone: about 1.3 MB for a picture shown at 88 px. Small copies kept in the account, as anime moments have, would end it, but add a record per mark.
2. **Try the features on a real iPhone** that have only run in headless Chrome: the list [below](#not-yet-tried-on-a-real-iphone).

Every other branch on GitHub at this date was merged into `main` and is done with. Some went in as rewritten commits, so Git may still call them unmerged, and a few were later replaced or reverted.

Known gaps, none urgent: Commonplace steps 2 and 3 of its [spec](docs/superpowers/specs/2026-10-26-commonplace-book-design.md) (one search box for all three Notebook tabs, `?entry=`); after 30 minutes away, a launch re-reads every shelf entry and opening Anime re-reads every show, which only a storage change would fix; a backup still reads all anime moment pictures at once; README's "Make your own shelf" hasn't been followed end to end on a fresh Firebase project.

## Files

| File | What it holds |
|---|---|
| `app.js` | The app, in sections marked `/* ===== name ===== */`: shelf, import, reader, Pages mode, highlighting, export, search, Notebook, Commonplace, vocabulary, settings, Trash, Study, accounts, links, boot |
| `store.js` | The two storage adapters (`makeLocal`, `makeCloud`), backup and restore |
| `parse.js` | Text from PDF, HTML, Markdown and Kindle exports into blocks. A classic script: its functions are globals |
| `downloads.js` | The device's own store of books, and its clean-up, queue and size rules |
| `vocab.js` | Words, flashcard schedule, dictionary lookups, furigana |
| `anime.js`, `anime-core.js`, `anime-lookup.js`, `anime-phrases.js` | The Anime view; its logic without a page; MyAnimeList and AniList lookups; its phrases and places |
| `sw.js`, `update.js` | Offline shell; when a new version reloads by itself |
| `config.js` | This deployment's Firebase values and Worker address: the only file a fork edits, so keep app settings out of it |
| `worker/` | The Cloudflare Worker. Deployed by hand, not by a push |
| `__/auth/` | Firebase's sign-in helper pages, copied unchanged |
| `design/`, `textures/`, `art/`, `icons/` | The Looks and logo. `npm run icons` and `node design/export-looks.mjs` generate parts of them |
| `tests/`, `*.test.mjs`, `tools/` | Browser tests, unit tests, measuring scripts |

## How it works

**Boot.** `start()` shows the shelf from the device's copy, then refreshes from the server. Nothing at launch may wait for the network (`faststart.mjs` guards this). `localStorage['upwind:mode'] = "local"` means "this device only", with no account.

**Storage.** Everything goes through one key-value API: `get`, `put`, `del`, `all`, `watchMeta`, `flush`. Keys are `meta:` (shelf entry), `doc:` (content), `state:` (marks and place), `settings:app`, `word:`, `entry:` (Commonplace), `plate:`, `pic:`, `anime:`, `moment:`, `momentthumb:`, `trash:`. In Firestore they sit under `users/{uid}/`; content is split into chunks under 700 KB, because a document holds 1 MiB at most. Place and progress writes are grouped every 2.5 s to stay inside 20,000 writes a day.

**How marks are stored.** Each highlight and bookmark is its own entry, added, changed or removed alone (`markBatch`, `markSet`, `markDel`), so no device's save can erase another's.
- They live in `marks/{id}`: maps `hlm` and `bmm` by mark id, beside the plain fields (`PLAIN` in `store.js`).
- The older `state/{id}` is only read, as a base layer, until `base: true` says it was folded in. A `null` in a map hides an older mark.
- An app opened without `MARKS_VERSION` refuses to write.
- Don't go back to merging whole states: that version lost marks made just before closing a book and was reverted.

**Pictures added to a book.** Each is its own record, `pic:<id>`, never changed once written. Its place (the block it follows, and its size) is an entry of the reading state, `ST.pc`, stored and synced one by one like a bookmark (the map `pcm` in `marks/{id}`).
- `withPics` puts the pictures into the open book's blocks and `bareDoc` takes them out: always save a book through `bareDoc`, so its text never holds them. A device with an older copy of the book would otherwise erase them.
- A downloaded book shows its added pictures offline only after they have been seen once online.

**Marked pages only** (v101, `slim` in `store.js`, `openSlim` in `app.js`). Finished manga can lose every page without a highlight or bookmark, to free up Firestore: one chapter (Book details), chosen chapters (the select bar) or a whole shelf (its dialog).
- One transaction per chapter writes the marked pages as new chunks, deletes the rest and puts `slim: {at, n, no}` in the header (`no`: page number by block id) and `slim: at` in each chunk and the shelf entry. It is whole or not at all, never queued offline, and never writes a mark. Block ids stay, so marks don't move.
- A header, chunk or downloaded copy whose `slim` differs from the shelf entry's is old: it is read again from the server (`current`, `ownCopy`, `slimSync`).
- Book details saves only the header of a book of pages (`{head: true}`), so a device that was offline can't send the pages back. Don't add a whole `put('doc:')` for one.
- Lesson chapters and any with text are refused. Reading a cut chapter changes no place, progress or finish (`pgPut`). A mark whose page is gone shows a blank page (`withGone`).
- Restoring a file over such a chapter does nothing while it is on the shelf; after it is deleted, the file brings all its pages back.

**Downloads.** Signed in, books are read through a second Firebase app with no disk cache and saved in the app's own IndexedDB, `own-shelf-downloads`, because Firestore's own cache can't drop one book. A paste, import or edit still takes the normal, persistent write: it may be the only copy of what Nhat typed. Pass `{keep: false}` to `get('doc:…')` for any read that only looks.

**Offline.** `SHELL` in `sw.js` is one all-or-nothing unit, served from the cache. The Firebase SDK, pdf.js, Readability and fonts are kept beside it in `own-shelf-ext`.

**Books of pages** (manga). `isPages`: every block is a picture, or `doc.layout` is `'pages'` (lesson chapters with text cards and furigana). They open in page view, right to left. Titles like "Name · 46.5. Title" make a series (`chapNum`, `seriesOf`, `shelfParts`).

**Page text** (v105). Blocks `{t: 'p', id: 't011-2'}` (scan page 11, line 2; no `les`) right after a picture are that page's lines: `pagesOf` puts them in the picture's page (`below`), and the page scrolls down to them. They count neither as a page nor as a lesson. Their ids never change, since highlights hang on them. `ST.pg` still counts such a run as a page (`at` in `pagesOf`, `pgOf`), so places saved before v105 stay right.

**Chapter ending and opening.** `#land .seq` leads with the next book, then the one before and Contents; the highlight buttons there are hidden until the book has one (`updateCount`). In a series the title is two lines (`h1.part`) and the inline contents start folded.

**Writing a lesson file.** A lesson chapter arrives as a backup file (below), never by pasting: only Restore converts furigana. `tests/browser/lessonpages.mjs` has a full example.
- The `doc` needs `layout: 'pages'`, `words: 0`, no `notes` and at least one picture; every block needs its own `id`. Each picture is a page; the text blocks between two pictures make one card, except page text (above).
- Furigana in a block's `text`: `{漢字|かんじ}`. The left side needs a kanji, the right side only kana. Restore stores the plain text plus `ruby` offsets (`rubyBlock`).
- Every kanji on a lesson card has furigana, in every kind of line (Nhat, 2027-01-02); write new chapters that way.
- Furigana for a chapter already on the shelf comes in a readings file, restored like a backup: `{app, version, books: [], furigana: [{id, title, blocks: {<block id>: '{水|みず} water'}}]}`. `importShelf` puts the lines whose base text matches the chapter's into the reading state (`furi`), and `rubyOf` draws them. The book's stored text is never touched.
- A paragraph (`t: 'p'`) says what it is with `les`. `jp` starts an item and `exjp` an example inside it; each is followed by its `ro` (romaji), `words` (word by word) and `mean` (meaning). `rule` and `q` each start an item of their own, and `a` answers the `q`. `jp` and `exjp` get a Listen button when they hold Japanese and no Latin letters, Quiz covers `mean`, and `a` is always covered until tapped. A block without `les` is drawn as plain text and ends the item.

**Notebook.** The marks, which are small, give the order and the counts: first those this device holds, then the server's, 30 books to a query (`states`), which change only the books that differ. Highlights shows 20 cards at a time (`NB_PAGE`) and reads a book only for a card on show or a search, two at once (`NB_PAR`). Of a manga chapter not on the device it reads only the chunks with the marked pages (`getMarked`), usually 2 of about 10: the first, to count pages from, and the marked one. What it read is kept on the device (`nbBook`), so a reload carries on from there. Words reads only books with a Coral highlight, three at a time (`BOOK_PAR`).

**Opening a book of pages that isn't on the device** shows its page before the chapter is in: a tapped bookmark's small copy first if there is one, then each page as it comes, in a strip turned by swipe, click or key (`peek*`, `see` in `get('doc:')`). A page not in yet says "Loading this page…" until it comes, and pages before the one asked for fill in too. The strip has its full length from the start: Safari moves a right-to-left strip when slides are added at its end (v97 to v106 turned pages by themselves), and Chrome, which runs the tests, doesn't. Opening a chapter that is already being read ahead joins that read (`watchFlight`). In Scroll view only a tapped bookmark's page shows early. The reader takes over at the page swiped to once all is in. `#peek` holds only pictures and words; no part-read book is ever opened, so nothing can save its place, marks or progress from one. Chunks are read **three at a time** (`PG_PAR` in `pagesFetch`): Firestore hands over reads made together only when the last is in, so a whole chapter at once shows nothing until the end, and one needing over 20 s looked like a dead connection, was restarted and began again (85 s instead of 32 on a real Firestore emulator). `tools/notebook-measure.mjs` times the Notebook and a bookmark.

**Shelf.** Covers and list rows are drawn as you reach them (`lazyHTML`, `lzFill`), so the page doesn't hold the whole shelf. The header is kept short so the first books show without scrolling (v87); `firstbooks.mjs` guards it in every Look at phone and laptop sizes. In the Shelves view a series' row opens at the chapter to read next (`rowAt`, `rowsToPlace`), and `ROWX` keeps a row's place between renders. `goOn` passes over a chapter at 100% that isn't finished, for every Continue. A shelf's own page hides `#contWrap` and has its own Continue at the top (`shelfOnlyHTML`).

**Anime.** One record per show, `anime:<id>`, with a small index of its moments. Each moment's picture is its own record, `moment:<id>`, with a 320 px copy in `momentthumb:<id>`; lists read only the small copies. A show's status comes from its dates (`statusOf`). Pages: `?view=anime`, `&show=<id>`.

**Link import.** The Worker fetches the page for a signed-in, listed email; `importArticle` in `parse.js` cleans it, runs Readability and puts back what Readability dropped. If a site refuses, the Internet Archive's copy is tried once. Check import changes with `tools/import-audit.mjs`.

**Settings.** One phone screen: the version, Restore and Back up, then a row per section (`details.st`), one open at a time; a section shows its state in its row, so a new one needs a row with a state, not another block. "Account space" is an estimate (`cloudEstimate`): the server sums each book's `nChunks` and counts the other records (`counts` in `store.js`, 6 reads), and up to ten headers of chapters on this device say how full a piece is. It reads no book, leaves out Firebase's own overhead, and is kept a day. "Space on this device" shows the browser's estimate for the whole site, split by `deviceParts`. Remove all chapters empties only the app's own store. Clear this device's copy (`clearDeviceCopy`) also drops Firestore's store, and refuses unless every change has synced **and** the server answers a read: with Firebase's daily limit used up, the shelf could not load again.

**Backup.** `{app: 'upwind', version: 1, books: [{meta, doc, state, pics}], …}` (`pics`: the book's added pictures, if any). `backupParts` reads one book at a time into files of at most 100 MB on a touch screen, 400 MB elsewhere (`upwind:backupMax` in localStorage overrides it); each file after the first is saved by a tap. Every file is a backup by itself; the first also holds words, entries, shows, the study log and bookplates. `readBackup` scans a file in slices and `importShelf` reads each book as it reaches it: never `JSON.parse` a whole backup. Restore adds what is missing by id and never removes. Old files must keep working. `settings:app` keeps `lastBackup`.

**Addresses.** `?book=`, `?shelf=`, `?view=notebook`, `?view=anime`, `?study=1`, and `?add=`, `?url=`, `?text=` to add something. `applyRoute` follows the address bar.

## Decisions to keep

- Firestore rather than Firebase Storage, and a Worker rather than Cloud Functions: the alternatives need Firebase's paid plan.
- Readability runs in the browser, so the Worker stays a small fetcher that answers only this site and listed emails.
- Removing a book that has highlights needs "yes" typed; everything deleted waits 30 days in the Trash, with Undo. Opening Book details or a show closes a waiting Undo message (`undoOff`), which would cover their buttons.
- Highlight colours are named by meaning. Mint is no longer offered, but old Mint highlights keep working.
- Scores run from 1 to 7: 5 is great, 6 and 7 are all-time favourites.

## Lessons from things that broke

**Shipping**
- Change a file in `SHELL` and you must change `VERSION`, or installed devices never get it. CI checks this. Every path in `SHELL` must exist, or the install fails.
- The Firebase version appears in `app.js`, `sw.js` and `index.html`. Change all three, refresh `__/auth/`, and test sign-in again.
- CSS between the `/* looks: … */` markers is generated; hand edits are overwritten. No SVG filters in page styles: Safari redraws them on every paint.

**Data**
- Firestore rejects `undefined` and arrays directly inside arrays.
- A late Firestore snapshot can carry an older copy of a record this device has just changed. That lost anime moments until `mergeSnap`.
- A read that gets no answer is not "missing". Keep the two apart, and never leave "Loading…" up: every read a book waits for has a time limit (`within` in `store.js`, `pagesFetch` in `app.js`), and the screen offers Cancel after 4 seconds. iOS can leave IndexedDB or a Firestore connection hanging, with no error, after the app was in the background.
- Highlights are character offsets into a block's `text`. Never silently re-parse a stored book.
- A picture highlight has `img: true` and an empty range. Check `h.img` before reading a highlight's text.
- Count bookmarks with `bmLive`, never `st.bm.length`.

**Memory and storage**
- A manga chapter is several MB of pictures. Code that walks the library must read a few books at a time and keep only what it needs. Reading them all at once is the likely cause of the Notebook crash (Open work).
- Library search once saved every book it read onto the phone. That is why `{keep: false}` exists.

**iPhone**
- Clipboard reads must start inside the tap: no `await` before `readClip()`.
- Links copied in other apps may arrive only as `text/uri-list`; `clipOf` handles it.
- iOS pauses a home-screen app within seconds of closing or locking, and Safari has no background download. Queues must resume when the app opens.
- The home-screen app signs in by redirect, which works only because the helper pages are on this site (`authDomain` in `config.js`). Its storage is separate from Safari's.
- A swipe from the screen edge is Back. In page view a chapter move replaces the history entry; don't push one per chapter.
- With the keyboard up, fixed boxes drift as the page scrolls. Dragging the page drops the keyboard (`padTouch`) instead of chasing it.
- Fields under 16 px make iOS zoom in. Fix sideways overflow where it starts; `overflow.mjs` checks 375 and 320 px.

**Shelf code**
- Covers are drawn lazily: a longer shelf starts with about 24 in the page. Code or a test that counts or acts on a whole shelf must work from `META`, or add the books `lzRest` returns.
- A new kind of drop target must join the selector in `placeGhost`.
- A new way to delete a word must call `deleteWord`.

## Not yet tried on a real iPhone

No one has recorded a check of these. When Nhat confirms one, delete its line.

- **Adding:** Paste on the shelf and Paste link, with links copied in other apps.
- **Marked pages only** (v101): one short chapter first, then a shelf; Save to files first with several files.
- **Backup:** Back up shelf on the full library (is every file saved, one tap each?), and restoring those files together.
- **Shelf:** dragging books and shelves, collapsing, Grid, the bin (on a phone it hides on the way down the page, v94) and Select books, library search; a series' row keeping its place after Back.
- **Reading:** adding a picture to a book, and the selection toolbar's two rows; picture highlights and the page box; the note and word sheets above the keyboard, and whether dragging the page drops it; the scrubber; Book details and the date picker; the buttons at the end of a chapter and the shorter opening (v92).
- **Notebook:** Highlights and Words on v95, with the full library: how soon do the cards come, and does a tapped manga bookmark, or a chapter from the shelf (v97), show its page within seconds and swipe while the rest loads? Also Commonplace and its swipe actions.
- **Page view:** whether a stray edge swipe now goes only to the shelf. Lesson cards: selecting text, a sideways swipe on a scrolling card, the Japanese font, furigana over the small word-by-word lines (v104). A page with its text below (v105): scrolling down, a sideways swipe from the text, pinching the picture.
- **Settings:** the rows opening in place; whether the total in Space on this device drops after Remove all chapters, and the shelf coming back after Clear this device's copy (v103).
- **Looks:** smooth scrolling, Scroll's curled edges, the leather band under the notch.
- **App:** opening offline while signed in, importing a PDF offline, the automatic reload after an update, real launch time.

Confirmed on his iPhone: the main paste-and-read flow (2026-10-20), home-screen sign-in (2026-10-22), double tap to zoom out (2026-12-23).

## Testing and shipping

- `npm test` runs the unit tests in seconds. `npm run test:changed` runs only the browser tests your change can affect; `npm run test:browser` runs all. Run `npm install` and `npm run chrome` once first.
- GitHub runs both on every push and pull request, the browser tests in six parts.
- A new browser test must be listed in `tests/browser/run.mjs`, or it never runs, and needs its own port.
- Close Chrome with `quit()` from `lib.mjs`. Wait for a known event, not a fixed time. If a run is flaky, try `TEST_JOBS=2`.
- `npm run serve` opens the app at http://localhost:8080.

## This deployment

[README → Make your own shelf](README.md#make-your-own-shelf) has the general setup. Particular to this one:

- Firebase project `upwind-reader`, with the email-locked rules. To add a family member, put their email in the Firestore rule (console only, never in this repo) and in the Worker's `ALLOWED_EMAILS`.
- The Worker is `own-shelf-fetch`. After changing `worker/worker.js`, paste it into Cloudflare by hand.
- The OAuth web client must list `https://ngnnah.github.io/own-shelf/__/auth/handler`.
- GitHub may flag the Firebase web key. It is public by design, so don't rotate it.

## Keeping this note useful

Keep it under about 15 KB. Change or delete lines rather than adding dated entries; how a feature was built belongs in its commit message, and how it behaves in its tests. When something ships, take it out of Open work.
