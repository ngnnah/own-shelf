import assert from 'node:assert/strict';
import { reloadNow, FRESH_MS } from './update.js';

const base = { version: 'v2', doneFor: null, touched: true, sinceShown: 0, resumed: false, busy: false };
const t = (o, want, msg) => assert.equal(reloadNow({ ...base, ...o }), want, msg);

t({ touched: false, sinceShown: 1000 }, true, 'a fresh page reloads');
t({ touched: false, sinceShown: FRESH_MS }, true, 'at the limit');
t({ touched: false, sinceShown: FRESH_MS + 1 }, false, 'found later: the pill');
t({ resumed: true }, true, 'a resume reloads');
t({}, false, 'in use: the pill only');
t({ touched: false, busy: true }, false, 'busy blocks a fresh page');
t({ resumed: true, busy: true }, false, 'busy blocks a resume');
t({ touched: false, doneFor: 'v2' }, false, 'never twice for one version');
t({ resumed: true, doneFor: 'v2' }, false, 'never twice for one version, on resume');
t({ touched: false, doneFor: 'v1' }, true, 'a newer version than the one reloaded for');
t({ touched: false, version: '' }, false, 'unknown version: no reload');
console.log('update: all checks passed');
