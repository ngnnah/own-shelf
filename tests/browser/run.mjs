// Browser tests: drive own-shelf end to end in headless Chrome, in local mode ("this device only").
//   smoke.mjs       sign-in screen, local mode, rich paste, nested lists, highlights (in a block, across list
//                   items, in a footnote), Markdown upload, export in md/html/txt, reload, settings,
//                   backup and restore, ?add= deep link, service worker and offline reload
//   notebook.mjs    the Notebook: every highlight across books, chips, search, book filter, export, open at a highlight; its own address (?view=notebook&tab=&filter=&inbook=&topic=), reload and Back
//   search.mjs      search inside a book: accent folding, counts, the 200 cap, marking the match, Enter, Escape
//   notefilter.mjs  the "With note" chip in the highlights drawer
//   join.mjs        overlapping or touching highlights join into one, as on a Kindle: at either end, bridging two,
//                   across paragraphs, a recolour inside one, notes joined, Note, keys 1–4, the pull quote,
//                   "Joined N highlights · Undo", a sorted Coral highlight keeping its id (To sort, its fact card)
//   deletes.mjs     deletes that lose highlights or notes ask for "yes"
//   series.mjs      Next and Previous between a shelf's books that read as a series (chapter numbers sort numerically, the
//                   unnumbered in front or behind), at the end of a book and in a line at the top; none in Unsorted
//   trash.mjs       the Trash: removed books, highlights and notes, restore, delete forever, the 30-day purge
//   undo.mjs        "Moved to Trash · Undo" after every delete: Undo per kind, the toast's lifetime, hover and focus,
//                   a second delete, Escape, none after Delete forever or Empty Trash
//   length.mjs      each book's length on the shelf: the cover's word count, the page block, the list's Length column
//   finish.mjs      finishing a book: real reading time needed, the cover's ✓ Finished, the manual override in Details
//   shelf.mjs       arranging the shelf by title (shelves and List view), picking a cover colour in Details
//   shelves.mjs     Arrange by Shelf: the starting shelves and Unsorted, chosen once; dragging covers between shelves
//                   with a mouse and a finger (hold, swipe, tap, the page scrolling at the edges), the Shelf picker in
//                   Details, new, rename, move and delete, search, the List view's Shelf column, a backup round trip;
//                   collapsing shelves (one, all, kept per device, dropping on a collapsed one); dragging a shelf by its name
//   grid.mjs        the Grid view (kept per device): Unsorted's tray over a tile per shelf, covers dragged onto tiles by
//                   mouse and finger (one write each to the shelf entry and the state), a tile opening its shelf's page
//                   and Back, a tap opening a book, search as in the Shelves view, an empty Unsorted, 320 to 1280 px
//   kindle.mjs      Kindle notebook exports: review step, highlights and notes, merging, several files at once, the notebook cover
//   words.mjs       vocabulary: Word in the toolbar, the word card and its looked-up meaning (dictionaries mocked), the
//                   underline in the text, the Notebook's Words tab (search, book filter, open at the word), the Trash
//   wordbox.mjs     the word card and the note box stay inside the visible area with their buttons in view (a long or
//                   pasted meaning, the field dragged taller, a short window, an iPhone keyboard); dragging the word card
//   notesheet.mjs   on a phone, the note box as a sheet above the keyboard whose field grows with the note (a short
//                   and a long note, from the toolbar, a highlight and the drawer, an iPhone keyboard); a tap outside the
//                   note box or the word card saves it (the text, the bar, the scrim), Cancel drops, Escape saves,
//                   scrolling or selecting doesn't count, opening another note or the word card saves the open one
//   wordsheet.mjs   on a phone, the word card as a sheet above the keyboard: every field whole, the one being edited
//                   (antonyms, a long meaning, an example, a synonym, a section opened with Add) kept in view at its
//                   caret as it grows and the keyboard opens or pans; Save, a tap outside, Escape, Cancel; still a
//                   floating, draggable card with a mouse. Delete in the word card (the underline goes, Undo) and on the
//                   back of a Study card, a word and a fact card (the next card shows, Undo puts it back in the deck)
//   looks.mjs       Settings → Look (Classic and three Looks, Leather & vellum by default), per device and never synced,
//                   day and night within a Look, only the chosen Look's font and textures loading, Classic pixel for
//                   pixel as without the Looks' CSS, no SVG filters, the band clipped by #shelf, Scroll's edge curls,
//                   ink on the highlight tints; screenshots beside the themes lab's mocks
//   looks-personal.mjs  the two personal Looks, Lotus & peach and Perfume River: their cards, picking, font and art files
//                   loading only when chosen, the ornaments (bookends, shelf line, checkpoints, "The end.", quill and
//                   inkpot, the night plate), the peach bookmark as the scrubber's handle (size, hit area, drag),
//                   contrast, no sideways scroll at 390, 375 and 320 px; screenshots in out/looks-personal/
//   commonplace.mjs the Notebook's Commonplace tab: your own entries by month, #tag topics and search, the entry sheet
//                   and its save rules, Paste, Markdown cards, Show more, delete, the Trash and Undo, a backup round trip
//   swipe.mjs       swipe actions on Commonplace cards: a touch swipe left shows Copy, Share and Delete, a long swipe deletes with
//                   Undo, a vertical scroll and a tap are unchanged, another card closes the open one, the ⋯ button for a
//                   mouse and Tab; no sideways scroll at 390, 375 and 320 px; screenshots
//   fastscroll.mjs  the scrubber under the reader's bar below 1180 px: the ribbon dragged by finger or mouse, a tap on
//                   the track jumping, the section and percentage under it, section marks, keys and its aria value,
//                   the inert edges, Focus mode folding it, every Look day and night; no right-edge handle anywhere
//   wordcard.mjs    the richer word card (lookups mocked): synonyms, antonyms and the dictionary's examples on saving,
//                   editing, meanings' line breaks, Study backs, older words filled once when shown, saving offline,
//                   fact cards never looked up; no pictures (Wikipedia never asked, a pasted one not taken), and a card
//                   saved with pictures before shows none and loses them when next saved (an edit, a Study rating)
//   migrate.mjs     a backup made in the old artifact (tests/fixtures/artifact-backup.json) → the app's "Restore from backup"
//   study.mjs       Study flashcards: the queue (due first, the daily new-word cap), front and back, ratings and
//                   their saved schedule, Again, keys, Sentence → word, done and empty states, ?study=1
//   progress.mjs    the Words tab's Progress panel: its figures for cards with known schedules (due today, new left,
//                   learning, learned, total), the two-week chart of reviews coming up (the bars, today's count, hover
//                   and tap, folded on a phone and remembered), Study from the panel, compact at 320 px, light and dark;
//                   the study log: the last 30 days' reviews and the streak, written once when Study closes or the page
//                   hides (never per card), another device's days on opening the Notebook, in the backup
//   linkimport.mjs  link import's article extraction: a summary in the article's <header> survives Readability, and
//                   so does a short intro chunk in a bare <div> beside the article's other chunks, and a closing chunk
//                   of links in one; the subtitle shown under the title (the page's own description) opens the
//                   article, once, and only when it is shown; callout boxes come in as quotes; an intro row and the first
//                   half of a split story that Readability drops are put back (fillGaps), and missingText names them
//   paste.mjs       Paste without touching a field (clipboard stubbed, Firebase and the link import helper faked): the
//                   shelf's Paste beside Add (a link added straight away, text or a picture into Add, empty, refused,
//                   readText only, local mode), Add's Paste link chip (fills the field, review step kept), Paste from
//                   clipboard; the read starting inside the tap (iOS); the button at 320, 390 and 1280 px
//   marksync.mjs    marks stored one entry each: two pages (a faked Firestore with real setDoc rules and an offline queue; two
//                   tabs on one IndexedDB): another device's marks drawn live, a save never erasing them, removals staying
//                   removed, offline then online, a remote mark mid-selection or beside an open note box, closing the tab or
//                   leaving right after a change, deleting a book during its leave-save, legacy-array records and their
//                   migration, no extra reads, a backup round trip
//   restoreprogress.mjs  restoring a backup shows its progress: a line in Settings (the same text in the toast while Settings is closed)
//                   "Restoring 12 of 48 · title" with a thin bar, advancing per book; the summary; a second file picked meanwhile queued as
//                   "next: <file>", with one summary for the run; a book that breaks the restore midway (where it stopped, what came in first);
//                   no sideways scroll at 390 px (screenshots in out/)
//   backupparts.mjs backing up a big library as several files (the first saved by itself, each later one by a tap), "Last backup", a book that can't
//                   be read named, all the files restored together, a file cut short refused, a small library still one file (screenshots in out/)
//   sort.mjs        To sort: Coral highlights (Kindle red and pink) become words (tap) or fact cards (a
//                   selected phrase as the blank), Skip and Show skipped, Make the rest facts, the sorting surviving
//                   a Kindle re-import, the Facts chip, the Trash, fact cards in Study
//   setup.mjs       a fork's Firebase setup errors name the setting to fix (Firebase SDK faked)
//   colours.mjs     colour meanings: the toolbar's four wider swatches (no Mint, no Copy) and keys 1–4, docked at
//                   390 and 320 px, an existing Mint highlight, renaming a meaning in Settings, grouping by colour
//                   in the Notebook, the drawer and the export, Kindle orange importing as amber (screenshots in out/colours/)
//   signin.mjs      Google sign-in with the Firebase SDK stubbed: popup or redirect, the iPhone home-screen app,
//                   the message for each failure, a redirect back without an account, local mode
//   dialogs.mjs     a tap outside a dialog starts and ends outside; outside or Escape saves Book details (quietly when
//                   nothing changed) and Settings, keeps the Add dialog's draft, cancels the rest; the date quick picks
//                   (Today, Yesterday, the native picker) and their sorting; the reader's heading opening Details on a phone
//   overflow.mjs    the page never scrolls sideways on a phone (375 and 320 px, touch): every screen (the Commonplace tab and its
//                   entry sheet too), drawer, dialog and card, with unbroken links and titles, long words, a wide table and picture; the overflow-x:clip
//                   backstop, the window's scroll and Study's sticky buttons under it; text fields at 16 px or more
//   links.mjs       direct links: ?book= and ?shelf= (one shelf alone, All shelves), the address bar following the book
//                   opened, Back and Forward (past an open dialog, the reader's back button), Copy link in Details and in
//                   a shelf's dialog, an unknown book or shelf, a link given before choosing local mode, ?book= offline
//   libsearch.mjs   the shelf's search box over the whole library: text, titles, authors and notes, accent-folded;
//                   title and author matches first, then by count; counts and snippets; a snippet opening the book at
//                   that place, marked; the list in every view, clearing it; a book added, removed or given a note after
//                   the index was built; 375 and 320 px; signed in (Firestore faked), the server reads it costs, and that the
//                   index kept on the device spares a restart them
//   libsearch-speed.mjs  the same search over a made-up library of 134 books, CPU throttled and server reads slowed: time to
//                   first and complete results on a new device, in the session and after a restart (printed), and
//                   the reads and ratios that must hold
//   bookmark-counts.mjs  every bookmark count reads the same set of bookmarks (the ones whose place is in the book): a Kindle merge
//                   moves each bookmark to its passage's new id or drops it with the passage; the shelf entry, the reader's drawer and
//                   the Notebook agree; a bookmark with no place is in no count
//   pictures.mjs    picture highlights: a tap on a picture gives the toolbar (no Word), a colour marks the whole picture,
//                   recolour, Note, keys 1–4, Remove and Undo, the viewer; a press that moves isn't a tap (mouse, finger);
//                   a selection across a picture; the drawer, the Notebook, To sort, Copy all, the export (md, html,
//                   txt), the Trash, a backup round trip, reload; screenshots (Leather & vellum, Classic, 390 and 1280
//                   px, day and night)
//   bookpictures.mjs  pictures in a book: Select text, Picture, pick an image; a figure lands after that paragraph with a Remove button, survives a reload,
//                   leaves later highlights on their text, goes with Remove and comes back with Undo; a page book has no Picture button;
//                   no sideways scroll at 390 px (screenshots in out/bookpictures-*.png)
//   pages.mjs       Pages mode: a book of pictures only (drawn on a canvas) reads as pages, edge to edge at 390 px with no gaps or captions,
//                   centred at a reading width on a wide screen; a tap picks a page for a highlight or a bookmark (toolbar with the ribbon, "Page N", Remove to the Trash; touch at 390 and 320 px, mouse at 1280), a swipe picks nothing, pinch zoom not blocked, bookmarks on a
//                   page, the reading place after a reload, the end-of-chapter links; a book with text unchanged. Settings → On this device:
//                   absent in local mode; signed in (Firebase faked) the cache has no size limit, the clear button refuses offline and
//                   with unsynced writes, tells to close other tabs, and clears the cache and search index, then reloads
//   lessonpages.mjs a book of pages with text (layout 'pages'): text pages inside page view (selection, highlights, words,
//                   bookmarks, place), furigana, and pictures-only and text books unchanged
//   pagepen.mjs     the pen and the chapter number in page view's mini bar ("Ch 162 · 12 / 40"): the pen opens the page's box, a second tap closes it, 320, 390 and 1280 px fit
//   pager.mjs       Pages mode of a page book, one page at a time in a scroll-snap strip: right to left by default (a swipe right, a tap on the
//                   left third, ArrowLeft turn forward), left to right by a switch kept on the device; the middle third shows or hides
//                   the bars; zoomed in (page scale), a swipe doesn't turn; the end page and one more swipe opening the next chapter, a
//                   swipe back from page 1 opening the one before at its last page; the place (a page number) after a reload and a
//                   switch to Scroll mode and back; progress and finishing on the last page; a bookmark on a page and its jump; a wide
//                   window with mouse and keys; a book with text unchanged
//   bookplates.mjs  Settings → Bookplates and the shelf's footer: add (shrunk to 700 px), the 6-plate and per-plate 700 KB limits, one record per plate, reorder,
//                   remove with Undo and the Trash, the footer's plate changing each day (date faked), none without plates,
//                   not in the reader, Settings Save and Study's daily save keeping the plates, a backup round trip
//                   (merged by id), every Look day and night with no sideways scroll at 375 and 320 px (screenshots in out/bookplates/)
//   trashbin.mjs    the bin on the shelf: covers dropped on it by mouse and finger (Shelves and Grid views, the toolbar
//                   scrolled away; "yes" with highlights; Undo), a tap opening the Trash, its menu by right-click and
//                   long press; Select books (covers, a shelf's name, search results, Grid, List, the shelf alone; one "yes", one
//                   Undo; Cancel, Escape); a shelf deleted with its books; a restored shelf of 15 books deleted and the
//                   same backup restored again; a Grid tile's shelf dialog by ⋯, right-click and long press (screenshots
//                   in out/trashbin/)
//   export-pick.mjs export of several books: the "Choose books" checklist (shelves in shelf order, books in Next order, a shelf tick,
//                   counts), "This series" in the reader, the Notebook's book filter opening it as a pick, the file's books,
//                   title and name ("Notes: Love Unseen", a shelf's name, else "My reading notes"), the list scrolling inside
//                   the dialog, no sideways scroll at 390, 375 and 320 px in two Looks, day and night (screenshots in out/export-pick/)
//   contents.mjs    a shelf's contents page (?shelf=<id>): the Contents | Covers switch (kept per device; Contents by default
//                   when the shelf holds a series), reading order (2 before 10, Illustrations in front, Afterword behind, two
//                   novels as two headings), each row's time and state, the book last read marked, Continue's choice, a tap
//                   and Back keeping the scroll, the reader's top-line link and the shelf dialog's Contents (also a Grid
//                   tile's), 120 books rendering fast, no sideways scroll in every Look, day and night (screenshots in out/contents/)
//   shelfgrid.mjs   a shelf's Grid (the switch's third choice): a numbered tile per book in reading order with its state, the
//                   book last read outlined, All / Unread / Last read and the key, a heading per series on a shelf of several
//                   parts, a tap and Back keeping the scroll, select mode, five tiles across at 390 px and four at 320, no
//                   sideways scroll in every Look, day and night (screenshots in out/shelfgrid/)
//   downloads.mjs  Downloads on this device: a book of pages is read around Firebase's persistent store (a second Firestore that keeps
//                   nothing) and kept in the app's own IndexedDB (downloads.js); opens again from there, also offline; Settings lists it
//                   with size and last read, Remove, the "Remove read chapters after" choice (Never, 7, 30 days; per device); the cleanup
//                   (start, back on screen, once an hour) removes a finished chapter not opened for the days, never an unfinished one;
//                   offline after removal says so; local mode never removes; Remove downloaded books empties the store; 44 px, 320 and 390
//   shelfdownloads.mjs A shelf on this device: every book (text too) is read through the second Firestore and kept in the app's own store; the shelf's
//                   sheet: "8 of 12 chapters on this device · size", Download all (progress, stops offline, keeps what came), Remove from this
//                   device, a manga estimate and the question over 200 MB; a novel shelf's first three chapters on their own (once, never manga,
//                   not offline, not with the data saver); a restore file leaves only those three; Settings groups a shelf; 44 px at 390 and 320
//   chapterpicks.mjs Choose chapters (v66): a download mark on every chapter this device holds (Grid, Contents, Covers; none in local mode), the
//                   shelf sheet's Choose chapters opening the page in select mode, a tap, a press-and-hold or Shift-click picking a range, a series
//                   heading picking its series, the bar's Download (only the missing, a question over 200 MB, Stop) and Remove from device, Delete
//                   still to the Trash; 320, 390 and 1280 px fit; screenshots chapter-picks-*.png
//   chapterload.mjs Chapter to chapter, signed in: the second Firestore is signed in at start; it failing, answering empty, or a header read
//                   failing once, still opens the chapter; no answer says so and never leaves "Loading…"; the next chapter is read ahead a few
//                   pages from the end (not offline, not with the data saver on, books of pages only) and then opens from this device;
//                   Settings, Downloads on this device: "Last chapter: 0.4 s, from this device"
//   loadstuck.mjs   A book that gets no answer at all, signed in: "Loading…" offers Cancel, which goes back to the page or the shelf (at launch too,
//                   and the next launch starts on the shelf); a dead connection is made anew by itself; Back gives the book up; a broken book says so
//   chapteropen.mjs a manga chapter opened on a slow connection, signed in: its page first, swiping while the rest loads, the reader taking
//                   over at the page swiped to, a lesson's words, Cancel, a chapter needing longer than the limit without a restart (screenshots)
//   notebookfast.mjs The Notebook and a tapped manga bookmark on a slow connection, signed in: a few chunks of each chapter, this device's marks before the
//                   server's, the page before its chapter; no mark written or changed on the way
//   slimmanga.mjs   finished manga cut down to its marked pages (v100 and later), signed in: what the dialog counts, lessons and unfinished chapters left alone, files
//                   first, a run cut short and taken up again, marks untouched, the chapter's note and page numbers, the Notebook, another device's copy
//   offline.mjs     Offline launch and downloads that carry on (v70): the worker stores the Firebase SDK, pdf.js with its worker, Readability, the fonts
//                   (a Look's latin subset only) and the Looks' textures and ornaments at install; a cold start offline (the CDN hosts are a local HTTPS
//                   server of the file, the connection cut on the page and the worker) shows the shelf, a downloaded chapter, the Notebook, the Anime list
//                   with posters and a show's moments' small copies in well under 4 s; a Download all cut by a reload resumes by itself with no question
//                   (a manga shelf asks once), the select bar's Download goes on after leaving the shelf, Settings shows the queue with Stop
//   faststart.mjs   Launch time and server reads (v72): signed in on a made-up library with the server answering 4 s late, the shelf is up from the device's
//                   copy in well under that (no wait for the settings or the sign-in helper page); a shelf-only launch fetches no anime.js and reads nothing of
//                   the Anime page; the Trash is read after the shelf and once a day; the Anime page's small-copy repair once a day; the index preloads the SDK
//   autoupdate.mjs  A new version reloads the app by itself: at once when found within 30 s of opening or returning, before any tap, key or typing; else the pill, and a reload on the next return; blocked by a focused field or an open dialog; once per version; a queued edit survives (local and signed in); the screen comes back (shelf, book, Anime page)
//   scores.mjs      scores and sizes (from Juice's design): a 1 to 5 star score set in Book details (Save, Clear, Escape saves, Cancel drops;
//                   in the reading state and the shelf entry, kept over a reload and in a backup), stars on the cover and the List's
//                   Score column, Arrange by Score (unscored last, in the groups and in the List both ways); a size from the word count
//                   (Short, Medium, Long, Book at 14/15, 44/45 and 180/181 minutes, none without a length) on the cover and in Details;
//                   the chips under the search box filtering alone, together and with a search, Clear filters, not kept over a reload;
//                   the star gold at 3:1 or better on every Look's paper and sheet; no sideways scroll at 390 and 320 px in every Look,
//                   day and night, and at 1280 px (screenshots in out/scores/)
//   firstbooks.mjs  the shelf opens with its first books on screen, in every Look, on a phone and a desktop; the short header
//   easyshelf.mjs   one Continue on a shelf's own page, over the view switch; Continue goes past a chapter read to 100%; a series'
//                   row opens at the chapter to read next; a search starts under the search box; the bin steps aside on a phone
//   scenes.mjs      Settings → Scene (None, then nine public-domain paintings; per device, None by default and then the Look
//                   unchanged): each scene set at once, kept across a reload, its picture served and credited; on a phone the
//                   picture fills the shelf screen behind paper cards and is the reader's top bar, on a wide screen a paper
//                   card holds the shelf and the reader's page sits between the picture's margins, the page itself plain;
//                   text contrast over the lightest and darkest picture in every Look, day and night (screenshots in out/scenes/)
// Every file also fails on any page error.
//
// Run: `npm install` and `npm run chrome` once, then `npm run test:browser`. One file: `node tests/browser/search.mjs`.
// Either takes an optional repo directory (default: this repo).
// Needs Chrome for Testing (tools/chrome.mjs; CHROME_PATH picks another Chrome), python3 (each file serves the repo
// with `python3 -m http.server` on its own port) and a network connection: fonts, the Firebase SDK and pdf.js
// load from CDNs.
// TEST_JOBS sets how many files run at once (default 4). Each of those workers keeps one Chrome for the files it
// runs, and each file gets a fresh browser context in it (lib.mjs). With TEST_JOBS=1 the files run in the order
// below and their output streams as it comes; with more, the longest files start first (by the last run's
// times, kept in times.json, committed so GitHub balances its shards too) and each file's output prints whole when it ends. The summary gives each
// file's time and the wall time.
// TEST_CPU_SLOWDOWN=4 runs every page four times slower (lib.mjs), like a loaded GitHub runner: a step that
// flakes there, such as a tap racing a redraw, usually fails on the Mac this way too. A failure names the lines it
// passed through, "(at commonplace.mjs:40:3 ← commonplace.mjs:259:118)".
// Fixtures are synthetic: tests/fixtures/rich-paste.html, tests/fixtures/artifact-backup.json, tests/fixtures/kindle-notebook.html,
// tests/fixtures/article-header-summary.html, tests/fixtures/chunked-article-intro.html,
// tests/fixtures/chunked-newsletter-links.html and Markdown written to a temp dir at run time.
// Screenshots go to tests/browser/out/ (gitignored).
// Options: --shard=i/n runs the i-th of n shares of the files (1-based; balanced by the last run's times, round-robin
// by order without them) and prints which; --changed[=<ref>] runs only the files that cover what differs from the
// ref (default origin/main, else HEAD; uncommitted and untracked files count) by the map `covers` below, and says
// why; --dry-run prints the plan and exits. A plain argument is still the repo directory. They combine with
// TEST_JOBS and TEST_PORT_OFFSET, and with each other (--changed first, then the shard).
import {spawn,execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {launch,quit} from './lib.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const files=['firstbooks.mjs','easyshelf.mjs','smoke.mjs','bookpictures.mjs','notebook.mjs','search.mjs','notefilter.mjs','join.mjs','deletes.mjs','trash.mjs','undo.mjs','length.mjs','finish.mjs','shelf.mjs','shelves.mjs','grid.mjs','kindle.mjs','words.mjs','wordbox.mjs','notesheet.mjs','wordsheet.mjs','fastscroll.mjs','wordcard.mjs','study.mjs','progress.mjs','sort.mjs','migrate.mjs','linkimport.mjs','paste.mjs','setup.mjs','colours.mjs','signin.mjs','dialogs.mjs','overflow.mjs','looks.mjs','looks-personal.mjs','commonplace.mjs','links.mjs','libsearch.mjs','libsearch-speed.mjs','libsearch-nosave.mjs','pictures.mjs','pages.mjs','pager.mjs','pagepen.mjs','lessonpages.mjs','bookplates.mjs','series.mjs','swipe.mjs','trashbin.mjs','export-pick.mjs','contents.mjs','shelfgrid.mjs','bookmarks.mjs','bookmark-counts.mjs','searchexit.mjs','marksync.mjs','restoreprogress.mjs','backupparts.mjs','scenes.mjs','scores.mjs','anime.mjs','anime-words.mjs','moments-many.mjs','moments-lost.mjs','moments-dups.mjs','downloads.mjs','shelfdownloads.mjs','chapterpicks.mjs','chapterload.mjs','loadstuck.mjs','autoupdate.mjs','offline.mjs','faststart.mjs','notebookload.mjs','notebookfast.mjs','chapteropen.mjs','slimmanga.mjs'];
const jobs=Math.max(1,Math.floor(Number(process.env.TEST_JOBS))||4),live=jobs===1;
// Every file serves on its own port: two on one port fail when they run at once, as bookmarks and contents did in one
// shard (2026-12-08). Checked before anything starts.
{const at=new Map();for(const f of files){const p=/start\('[^']+',(\d+)[,)]/.exec(readFileSync(join(here,f),'utf8'))?.[1];
  if(p&&at.has(p)){console.error(`${f} and ${at.get(p)} both use port ${p}; give one its own`);process.exit(1);}if(p) at.set(p,f);}}
const timesFile=join(here,'times.json'); // committed, so GitHub's shards balance too
let last={};try{last=JSON.parse(readFileSync(timesFile,'utf8'));}catch{}

// Options. Anything not starting with -- is the repo directory, which goes on to each file.
const opts=process.argv.slice(2).filter(a=>a.startsWith('--')),args=process.argv.slice(2).filter(a=>!a.startsWith('--'));
const known=/^--(shard=\d+\/\d+|changed(=.+)?|dry-run)$/;
for(const o of opts) if(!known.test(o)){console.error(`unknown option ${o} (use --shard=i/n, --changed[=ref], --dry-run)`);process.exit(2);}
const dry=opts.includes('--dry-run');
const shardOpt=opts.find(o=>o.startsWith('--shard=')),changedOpt=opts.find(o=>o.startsWith('--changed'));
const repo=resolve(args[0]||join(here,'..','..'));

// What each source path covers: test files (or '*' for all) per path or prefix. Built from the header comment
// and from what each file imports. app.js and index.html are the app itself, so they map to everything.
const sel=(...f)=>f.map(x=>x+'.mjs');
const covers=[
  ['app.js','*'],['anime.js',sel('faststart','offline','anime','anime-words','moments-many','moments-lost','moments-dups')],['index.html','*'],['tests/browser/lib.mjs','*'],['tests/browser/fakefirebase.mjs',sel('slimmanga','chapteropen','notebookfast','faststart','offline','libsearch','libsearch-speed','libsearch-nosave','marksync','paste','pages','downloads','shelfdownloads','chapterpicks','chapterload','loadstuck','moments-lost','moments-dups')],['downloads.js',sel('slimmanga','chapteropen','notebookfast','offline','downloads','shelfdownloads','chapterpicks','chapterload','loadstuck','pages')],['tests/browser/run.mjs','*'],
  ['parse.js',sel('bookmark-counts','linkimport','kindle','paste','smoke','commonplace','pages','pager','pagepen','lessonpages')],
  ['store.js',sel('slimmanga','chapteropen','notebookload','notebookfast','bookpictures','faststart','offline','restoreprogress','backupparts','pages','pager','lessonpages','smoke','trash','shelves','commonplace','migrate','libsearch','libsearch-speed','libsearch-nosave','bookplates','trashbin','marksync','scores','downloads','shelfdownloads','chapterpicks','chapterload','loadstuck')],
  ['vocab.js',sel('lessonpages','words','wordcard','wordsheet','study','progress','sort','notesheet','join','undo')],
  ['sw.js',sel('smoke','autoupdate','offline','faststart')],['update.js',sel('autoupdate')],['manifest.webmanifest',sel('smoke')],
  ['config.js',sel('setup','signin','paste')],
  ['textures/',sel('looks','offline')],
  ['art/',sel('looks-personal','scenes','offline')],
  ['styles.css',sel('slimmanga','chapteropen','notebookfast','firstbooks','easyshelf','bookpictures','restoreprogress','backupparts','pages','pager','pagepen','lessonpages','searchexit','contents','shelfgrid','overflow','looks','looks-personal','wordbox','notesheet','wordsheet','fastscroll','grid','shelves','colours','length','progress','libsearch','pictures','bookplates','trashbin','scores','scenes','downloads','shelfdownloads','chapterpicks','chapterload','loadstuck')],
  ['tests/fixtures/artifact-backup.json',sel('migrate')],
  ['tests/fixtures/rich-paste.html',sel('smoke','notebook','join','undo','words','wordcard','wordbox','notesheet','wordsheet','sort','paste','signin','setup','study')],
  ['tests/fixtures/kindle-notebook.html',sel('kindle','grid','colours','overflow','shelves','shelf')],
  ['tests/fixtures/article-header-summary.html',sel('linkimport')],
  ['tests/fixtures/chunked-article-intro.html',sel('linkimport')],
  ['tests/fixtures/chunked-newsletter-links.html',sel('linkimport')],
  ['tests/fixtures/intro-row-beside-list.html',sel('linkimport')],
  ['tests/fixtures/split-article.html',sel('linkimport')],
  ['tests/fixtures/streamed-comments-first.html',sel('linkimport')],
  ['tests/fixtures/callout-boxes.html',sel('linkimport')],
];
const isTest=p=>/^tests\/browser\/[^/]+\.mjs$/.test(p);
function changedPlan(){
  const git=(...a)=>execFileSync('git',a,{cwd:repo,encoding:'utf8',stdio:['ignore','pipe','ignore']}).split('\n').filter(Boolean);
  let ref=changedOpt.includes('=')?changedOpt.slice(changedOpt.indexOf('=')+1):null;
  if(!ref){ref='origin/main';try{git('rev-parse','--verify','-q',ref);}catch{ref='HEAD';}}
  const paths=[...new Set([...git('diff','--name-only',ref),...git('ls-files','--others','--exclude-standard')])];
  const why=new Map();
  for(const p of paths){
    const hit=new Set();
    for(const [src,t] of covers) if(p===src||(src.endsWith('/')&&p.startsWith(src))) for(const f of t==='*'?files:t) hit.add(f);
    if(isTest(p)){const f=p.slice('tests/browser/'.length);if(files.includes(f))hit.add(f);}
    for(const f of hit) why.set(f,[...(why.get(f)||[]),p]);
  }
  return {ref,paths,why};
}

let chosen=[...files];
if(changedOpt){
  const {ref,paths,why}=changedPlan();
  chosen=files.filter(f=>why.has(f));
  console.log(`--changed vs ${ref}: ${paths.length} changed path(s), ${chosen.length} of ${files.length} files`);
  for(const f of chosen){const w=why.get(f);console.log(`  ${f}  <- ${w.length>3?w.slice(0,3).join(', ')+`, +${w.length-3} more`:w.join(', ')}`);}
  if(!chosen.length) console.log('  no changed path maps to a test file; nothing to run');
}
// Greedy by the last run's times: longest first onto the lightest shard (ties: the lower shard). With no times at all,
// round-robin by the files' order. A file without a time counts as the longest known, as in the queue below.
function shardOf(list,i,n){
  const timed=list.some(f=>last[f]!=null),bins=Array.from({length:n},()=>({t:0,f:[]}));
  if(!timed) list.forEach((f,k)=>bins[k%n].f.push(f));
  else{
    const top=Math.max(...list.map(g=>last[g]??0)),w=f=>last[f]??top;
    for(const f of [...list].sort((a,b)=>w(b)-w(a)||list.indexOf(a)-list.indexOf(b))){
      const b=bins.reduce((m,x)=>x.t<m.t?x:m);b.f.push(f);b.t+=w(f);
    }
  }
  return {mine:bins[i-1].f,est:bins[i-1].t};
}
let shardLabel='';
if(shardOpt){
  const [i,n]=shardOpt.slice(8).split('/').map(Number);
  if(!(n>=1&&i>=1&&i<=n)){console.error(`bad ${shardOpt}: i is 1-based and at most n`);process.exit(2);}
  const {mine,est}=shardOf(chosen,i,n);
  shardLabel=`shard ${i}/${n}`;
  console.log(`${shardLabel}: ${mine.length} of ${chosen.length} files${est?` (about ${est.toFixed(0)} s by the last times)`:''}: ${mine.join(' ')}`);
  chosen=mine;
}
if(dry){console.log(`dry run: ${chosen.length} file(s): ${chosen.join(' ')}`);process.exit(0);}
if(!chosen.length){console.log(`${shardLabel||'--changed'}: no files to run`);process.exit(0);}
const queue=live?[...chosen]:[...chosen].sort((a,b)=>(last[b]??1e9)-(last[a]??1e9)); // a new file counts as long

// Run one file in the given Chrome (none: the file launches its own) and count its PASS/FAIL lines. Live, its
// output goes straight through; otherwise it is kept for printing in one piece.
const runOne=(f,chrome)=>new Promise(res=>{
  const env=chrome?{...process.env,TEST_CHROME:chrome}:process.env;
  const c=spawn(process.execPath,[join(here,f),...args],{stdio:['ignore','pipe',live?'inherit':'pipe'],env});
  const r={f,pass:0,fail:0,code:null,out:[]},t0=performance.now();let rest='';
  c.stdout.on('data',d=>{if(live)process.stdout.write(d);else r.out.push(d);
    const lines=(rest+d).split('\n');rest=lines.pop();
    for(const l of lines){if(l.startsWith('PASS '))r.pass++;else if(l.startsWith('FAIL '))r.fail++;}});
  if(!live) c.stderr.on('data',d=>r.out.push(d));
  c.on('close',code=>{r.code=code;r.s=(performance.now()-t0)/1000;res(r);});
});

// A worker takes files off the queue one at a time, all in one Chrome (a new one if it has died).
const results=new Map(),t0=performance.now();
async function worker(){
  let chrome=null;
  for(let f;(f=queue.shift());){
    if(!chrome?.connected){if(chrome) await quit(chrome).catch(()=>{});chrome=await launch().catch(()=>null);}
    if(live) console.log(`\n# ${f}`);
    const r=await runOne(f,chrome?.wsEndpoint());
    if(!live) process.stdout.write(`\n# ${f}\n${r.out.join('')}`);
    results.set(f,r);
  }
  if(chrome) await quit(chrome).catch(()=>{});
}
await Promise.all(Array.from({length:Math.min(jobs,chosen.length)},worker));

const all=chosen.map(f=>results.get(f)),wall=(performance.now()-t0)/1000,sum=all.reduce((a,r)=>a+r.s,0);
console.log(`\n# summary${shardLabel?` (${shardLabel})`:''}`);
for(const r of all) console.log(`${r.code||r.fail?'FAIL':'PASS'} ${r.f}: ${r.pass} passed, ${r.fail} failed (${r.s.toFixed(1)} s)`);
console.log(`${all.length} files in ${wall.toFixed(0)} s with TEST_JOBS=${jobs} (the files took ${sum.toFixed(0)} s together)`);
const pass=all.reduce((a,r)=>a+r.pass,0),fail=all.reduce((a,r)=>a+r.fail,0),bad=all.some(r=>r.code||r.fail);
console.log(`${pass+fail} checks: ${pass} passed, ${fail} failed`);
mkdirSync(dirname(timesFile),{recursive:true});writeFileSync(timesFile,JSON.stringify({...last,...Object.fromEntries(all.map(r=>[r.f,+r.s.toFixed(1)]))},null,1)+'\n');
process.exitCode=bad?1:0;
