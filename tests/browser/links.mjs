// Direct links: ?book=<id> opens a book, ?shelf=<id> shows one shelf alone (with a way back to all shelves); opening a
// book puts its link in the address bar and the browser's Back and Forward move between the shelf and the book (also
// past an open dialog, and the reader's own back button steps Back); Copy link in Book details and in a shelf's dialog
// (clipboard stubbed); a removed book or shelf says so and shows the shelf; a link given before choosing "this device
// only" survives it; a ?book= load still gets the app shell offline (service worker). Local mode.
// Usage: node tests/browser/links.mjs [repo dir]. Screenshots: out/links-shelf-390.png, out/links-details-390.png.
import {start,sleep,enterLocalMode,addMarkdown} from './lib.mjs';

const t=await start('links',8170);
const {page,ok,must,vis,until}=t;
const md=title=>`# ${title}\n\n`+'Plain words for a plain test book on the shelf. '.repeat(10);
const search=()=>page.evaluate(()=>location.search);
const toastSays=m=>until(m=>{const e=document.querySelector('#toast');return e.classList.contains('on')&&e.textContent===m;},m);
const readerOf=title=>until(x=>!document.querySelector('#reader').classList.contains('hidden')&&[...document.querySelectorAll('.hero h1 .ln')].map(l=>l.textContent).join(' ')===x,title);
const onShelf=()=>until(()=>!document.querySelector('#shelf').classList.contains('hidden'));
const rowsOn=()=>page.$$eval('#shelfBody .shelf-row',rs=>rs.map(r=>r.dataset.shelf));
const copied=()=>page.evaluate(()=>window.__copied);
const settle=()=>sleep(400);
// the clipboard, stubbed in every page of this file: writeText keeps its text
await page.evaluateOnNewDocument(()=>{Object.defineProperty(Navigator.prototype,'clipboard',{configurable:true,get:()=>({writeText:async s=>{window.__copied=s;}})});});

await t.run(async()=>{
  await enterLocalMode(t,must);
  await addMarkdown(t,'a.md',md('Salt and Sails'),'Salt and Sails');
  const id1=await page.evaluate(()=>new URLSearchParams(location.search).get('book'));
  ok('adding a book opens it and puts ?book=<id> in the address bar',!!id1&&/^[a-z0-9]+$/.test(id1)&&(await vis('#reader')));
  await page.click('#bHome');await onShelf();
  ok('the reader\'s back button steps Back: the shelf, and the address without the book',(await search())==='');
  await addMarkdown(t,'b.md',md('Harbour Notes'),'Harbour Notes');
  const id2=await page.evaluate(()=>new URLSearchParams(location.search).get('book'));
  ok('a second book has its own link',!!id2&&id2!==id1);
  await page.goBack();await onShelf();
  ok('Back from a book shows the shelf',(await search())===''&&(await vis('#shelf')));
  await page.goForward();
  ok('Forward shows the book again, at its link',await readerOf('Harbour Notes')&&(await search())==='?book='+id2);
  await page.goBack();await onShelf();

  // a dialog open when Back is pressed closes first (Details saves), then the shelf shows
  await page.click(`.cover[data-open="${id1}"]`);await t.reader();
  await page.click('.hero h1');await page.waitForSelector('#detM:not(.hidden)');
  await page.goBack();await onShelf();
  ok('Back with Details open closes it and shows the shelf',!(await vis('#detM'))&&(await search())==='');

  /* ---------- Copy link in Book details ---------- */
  await page.click(`.cover[data-open="${id1}"]`);await t.reader();
  await page.click('.hero h1');await page.waitForSelector('#detM:not(.hidden)');
  await page.select('#dShelf','travel');
  await page.click('#dCopyLink');
  ok('Copy link in Details copies the book\'s link and says so',await toastSays('Link copied')&&(await copied())===t.base+'?book='+id1);
  await t.shot('details-390');
  await page.click('#dSave');await until(()=>document.querySelector('#detM').classList.contains('hidden'));
  await page.click('#bHome');await onShelf();

  /* ---------- a shelf link ---------- */
  await settle();
  await page.goto(t.base+'?shelf=travel',{waitUntil:'networkidle0'});await onShelf();
  ok('?shelf= shows that shelf alone, with its book',(await rowsOn()).join()==='travel'&&(await page.$$('#shelfBody .book')).length===1&&(await t.text('#shelfBody')).includes('Salt and Sails'));
  ok('the hero is that shelf, its count only',(await t.text('#shH1'))==='Travel'&&/^1 book ·/.test((await t.text('#stats')).trim()));
  ok('the arrange and view controls are hidden, and a way back to all shelves shows',!(await vis('#ctrl'))&&(await vis('#shelfBody .so-back')));
  await t.shot('shelf-390');
  await page.click('[data-shelf-edit="travel"]');await page.waitForSelector('#shelfM:not(.hidden)');
  await page.click('#shCopy');
  ok('Copy link in the shelf\'s dialog copies its link',await toastSays('Link copied')&&(await copied())===t.base+'?shelf=travel');
  await page.click('#shelfM [data-cancel]');
  await page.click('.so-back');
  ok('All shelves shows every shelf at the root address',(await rowsOn()).length>=6&&(await search())==='');
  await page.goBack();
  ok('Back returns to the shelf alone',await until(()=>document.querySelectorAll('#shelfBody .shelf-row').length===1)&&(await search())==='?shelf=travel');
  await page.click(`.cover[data-open="${id1}"]`);await t.reader();
  await page.click('#bHome');await onShelf();
  ok('opening a book from a shelf link and going back returns to that shelf',(await rowsOn()).join()==='travel'&&(await search())==='?shelf=travel');

  /* ---------- ids that aren't there ---------- */
  await page.goto(t.base+'?book=gone1',{waitUntil:'networkidle0'});
  ok('an unknown book: a toast, then the shelf at the root address',await toastSays('That book isn’t on your shelf')&&(await vis('#shelf'))&&(await search())==='');
  await page.goto(t.base+'?shelf=nope',{waitUntil:'networkidle0'});
  ok('an unknown shelf: a toast, then every shelf',await toastSays('That shelf isn’t on your shelf')&&(await rowsOn()).length>=6&&(await search())==='');

  /* ---------- a link before choosing local mode, and by a link to a book ---------- */
  await page.goto(t.base+'?book='+id2,{waitUntil:'networkidle0'});
  ok('a book link opens the book',await readerOf('Harbour Notes'));
  await page.evaluate(()=>localStorage.removeItem('upwind:mode'));
  await page.goto(t.base+'?book='+id1,{waitUntil:'networkidle0'});await page.waitForSelector('#signin:not(.hidden)');
  ok('signed out: the sign-in screen, the link kept in the address bar',(await search())==='?book='+id1);
  await page.click('#siLocal');
  ok('after choosing this device only the book opens',await readerOf('Salt and Sails')&&(await search())==='?book='+id1);

  /* ---------- offline ---------- */
  await page.reload({waitUntil:'networkidle0'});
  await until(()=>!!navigator.serviceWorker.controller);
  await page.setOfflineMode(true);
  await page.goto(t.base+'?book='+id2,{waitUntil:'domcontentloaded'});
  ok('offline: a ?book= link still loads the app and opens the book',await readerOf('Harbour Notes'));
  await page.setOfflineMode(false);
});
