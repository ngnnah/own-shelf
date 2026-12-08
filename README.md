# own-shelf

*Knowledge is power. Wisdom in the margins.*

A digital brain for what you read and note, on phone and desktop. Put PDFs, articles, web links and Kindle notes on one bookshelf, read them in sections, highlight and annotate, and export your notes.

<p align="center"><a href="https://ngnnah.github.io/own-shelf/"><b>Open own-shelf</b></a> · no account, nothing to install</p>

<p align="center">
  <img src="docs/img/screen-shelf.png" width="31%" alt="The shelf: Meditations and Letters from a Stoic as covers on a wooden shelf">
  <img src="docs/img/screen-reader.png" width="31%" alt="The reader: Meditations, Book 2, with two passages highlighted">
  <img src="docs/img/screen-notebook.png" width="31%" alt="The Notebook: highlights from every book, one with a note, and Export">
</p>

## Try it in a minute

1. Open https://ngnnah.github.io/own-shelf/ and tap **Use on this device only**. Your books stay in that browser; nothing is sent anywhere.
2. Copy an article's text from any web page, then tap **Paste** on the shelf. Or tap **Add to shelf** and choose a PDF, a text or Markdown file, or a Kindle notebook export.
3. Read it. Select text to highlight it in one of four colours; tap a highlight to add a note.
4. Open the **Notebook** to see every highlight and note, and **Export** them as Markdown, HTML or plain text.
5. On iPhone, Safari's **Share → Add to Home Screen** makes it open like an app.

Sign-in on that site is for its owner's family. To keep your own shelf in sync across your devices, [make your own copy](#make-your-own-shelf); it's free.

## What it does

- **Add anything.** Paste an article's text, or add a file: PDF, text, Markdown or a Kindle "Notebook Export". Signed in on your own copy, paste a link too, or send a Safari page from the iPhone share sheet. [How import works](docs/import.md)
- **Read.** Sections and checkpoints, highlights in four colours with notes, bookmarks, saved words with their meaning, and search inside a book.
- **Anime.** A page for the shows you watch: posters, where and when you watched, a score, your take in picked phrases, and Moments, the screenshots you keep of a show.
- **After reading.** The Notebook gathers every highlight and note across books; saved words come back as flashcards; Commonplace keeps your own notes by month and #tag.
- **Stay safe.** Undo, a 30-day Trash, and backup files you keep.

The [user guide](docs/guide.md) shows how to get the most out of it on an iPhone.

<p align="center">
  <img src="docs/img/screen-import.png" width="31%" alt="Add to your shelf: choose a file, import a link, or paste text from the clipboard">
  <img src="docs/img/screen-desktop.png" width="62%" alt="The reader on a desktop screen, with Contents, Search, Focus, Size, Theme and Highlights in the top bar">
</p>

## Make your own shelf

Your copy runs on your own GitHub Pages site and your own Firebase project, so your books and notes live in your account and sync across your devices. It all fits the free plans: seven steps, the last two optional.

<details>
<summary><b>The seven steps</b></summary>

1. **Fork this repo.** In your fork: Settings → Pages → Deploy from a branch → `main`, `/ (root)`. Your site is at `https://<you>.github.io/<repo>/`.
2. **Create a Firebase project** at https://console.firebase.google.com (the free Spark plan is enough; Analytics isn't needed).
   - Project settings → General → Your apps → add a **Web** app. Skip Firebase Hosting. Copy the `firebaseConfig` object it shows.
   - Authentication → Get started → Sign-in method → **Google** → Enable.
   - Authentication → Settings → Authorized domains → add `<you>.github.io`.
   - Firestore Database → Create database, in production mode, in a region near you (it can't be changed later).
   - Firestore → Rules → paste [`firestore.rules`](firestore.rules) → Publish. Use the email-locked line from its comment, with your own email (and your family's), so strangers can't use your quota.
3. **Edit [`config.js`](config.js)** in your fork: paste your `firebaseConfig`, and set `WORKER_URL` to `""` until you have a link-import helper (step 6). It's the only file you change. Commit it; Pages redeploys on every push to `main`.
4. **Lock the API key** (recommended). Google Cloud console → APIs & Services → Credentials → "Browser key (auto created by Firebase)":
   - API restrictions: Identity Toolkit API, Token Service API, Cloud Firestore API.
   - Website restrictions: `https://<you>.github.io/*`, `http://localhost:8080/*` and `https://<project-id>.firebaseapp.com/*`. Sign-in breaks without the last one.

   GitHub may flag the key as a leaked secret. It's a Firebase web key, public by design (the Firestore rules protect your data), so close the alert as "Won't fix".
5. **Open your site and sign in with Google.** If a setup step is missing, the sign-in screen names the setting to fix.
6. **Link import** (optional; without it you can still paste articles and add files). Cloudflare, free plan: Workers & Pages → Create application → start from Hello World → deploy, then edit the code: paste [`worker/worker.js`](worker/worker.js) and deploy again. Settings → Variables and Secrets:
   - `FIREBASE_PROJECT_ID`: your `projectId`
   - `ALLOWED_ORIGINS`: `https://<you>.github.io,http://localhost:8080`
   - `ALLOWED_EMAILS`: the Google accounts that may import links, comma-separated

   Put the Worker's `*.workers.dev` URL in `WORKER_URL` in `config.js`.
7. **iPhone share sheet** (optional): a Shortcut "Send to own-shelf" (Show in Share Sheet; accepts URLs and Safari web pages): **URL Encode** the Shortcut Input → **Open URLs** `https://<you>.github.io/<repo>/?add=` followed by the encoded URL.

**Updates:** your fork's GitHub page has a **Sync fork** button that brings in new features. `config.js` is yours; new versions keep their settings elsewhere, so it rarely needs merging.

**Free-plan limits:** Firestore stores 1 GiB and allows 20,000 writes a day (own-shelf batches reading progress, so a long session costs a handful); Cloudflare Workers allow 100,000 requests a day.

</details>

## Run locally

```sh
npm test               # Worker, storage and parser tests
npm run chrome         # install or update Chrome for Testing, which the browser tests and scripts drive
npm run test:browser   # headless-Chrome tests (run npm install and npm run chrome once first)
npm run serve          # http://localhost:8080 (Firebase allows localhost by default)
npm run icons          # regenerate icons/ from design/icon.json
node tests/browser/screenshots.mjs   # remake the screenshots above from a demo shelf
```

There's no build step: plain ES modules, served as they are. [HANDOFF.md](HANDOFF.md) has the architecture, the decisions and the gotchas.

This repo is public. Never commit reading material, PDFs or backups.

## License

[MIT](LICENSE)
