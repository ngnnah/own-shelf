// A backup made in the old Claude artifact (Upwind) → the app's "Restore from backup". Usage: node tests/browser/migrate.mjs [repo dir]
// tests/fixtures/artifact-backup.json is a backup the artifact made from the synthetic rich-paste fixture, with one coral highlight.
import {join} from 'node:path';
import {start,repo} from './lib.mjs';

const t=await start('migrate',8125);
const {ok}=t;

await t.run(async()=>{
  const b=t.page;
  await b.goto(t.base,{waitUntil:'networkidle0'});
  await b.waitForSelector('#signin:not(.hidden)');await b.click('#siLocal');await b.waitForSelector('#shelf:not(.hidden)');
  await b.click('#setBtn');await b.waitForSelector('#setM:not(.hidden)');
  await (await b.$('#restoreFile')).uploadFile(join(repo,'tests/fixtures/artifact-backup.json'));
  await b.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Restored'),{timeout:5000}).catch(()=>{});
  ok('new app restores the book',(await b.$$('.book')).length===1&&(await t.text('#toast',b)).includes('Restored 1 book'));
  await b.click('.book .cover');await t.reader(b);
  ok('restored highlight shows in the reader',(await b.$$('mark.hl.c-coral')).length>0&&(await t.text('#hlCount',b))==='1');
});
