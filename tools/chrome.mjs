// The Chrome that the browser tests and the design and tools scripts drive: CHROME_PATH when set (GitHub sets it),
// else the newest Chrome for Testing in puppeteer's cache (~/.cache/puppeteer). `npm run chrome` installs or
// updates it. Chrome for Testing is an app of its own, apart from Google Chrome: a headless Chrome that outlives a
// run which died would otherwise count, to macOS, as your running Chrome, and opening Chrome would bring up that
// windowless copy instead of a window (2026-12-08).
import {Browser,detectBrowserPlatform,getInstalledBrowsers} from '@puppeteer/browsers';
import {homedir} from 'node:os';
import {join} from 'node:path';

async function forTesting(){
  const cacheDir=join(homedir(),'.cache','puppeteer'),platform=detectBrowserPlatform();
  const builds=(await getInstalledBrowsers({cacheDir})).filter(b=>b.browser===Browser.CHROME&&b.platform===platform)
    .sort((a,b)=>a.buildId.localeCompare(b.buildId,'en',{numeric:true}));
  if(!builds.length) throw new Error(`No Chrome for Testing in ${cacheDir}: run \`npm run chrome\` once, or set CHROME_PATH`);
  return builds.at(-1).executablePath;
}

export const CHROME=process.env.CHROME_PATH||await forTesting();
