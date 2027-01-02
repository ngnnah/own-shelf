# Notes for Claude

Start by reading `HANDOFF.md`. It has the open work, architecture, decisions and the lessons from things that broke. Keep it short and true: change or delete lines instead of adding dated entries.

`docs/handoff-archive.md` is the old note and is **outdated**. Don't read it at the start or add to it; search it only for the detail or history of one feature, and check what it says against the code.

- No build step: plain ES modules + CDN scripts. Keep it that way unless asked.
- Pin every CDN version (pdf.js 3.11.174, Readability 0.5.0, Firebase 10.12.2).
- The port is done: `app.js` is the source of truth.
- What Nhat asks for ships once GitHub's tests pass, without asking him again; its screenshots go in the session's desk entry (Nhat, 2026-12-07: "always just ship it; dont need to ask me"). Ideas he hasn't asked for are put to him first; otherwise keep existing behaviour and copy.
- Data access goes through the `store.js` API only. Never `await` Firestore writes in UI paths; the adapter queues them.
- Run `npm test` after touching `worker/`, `store.js` or `parse.js`. Add tests for new parser or storage logic.
- Public repo: never commit articles, PDFs, backups or tokens. Use synthetic fixtures.
- Writing style: clean, coherent, concise, correct, comprehensive.
