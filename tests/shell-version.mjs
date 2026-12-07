// Guard for the service worker's version rule (sw.js): a change to any file of SHELL needs a new VERSION, or installed
// devices never get it. Compares HEAD with a base and fails when a SHELL file differs while VERSION is the same.
// Usage: node tests/shell-version.mjs <base> [--merge-base]
//   <base>          a commit or ref; with --merge-base, the point where HEAD left that ref (a branch is judged on its own changes)
// CI: origin/main with --merge-base for branches and pull requests; the push's `before` sha for pushes to main.
import {execFileSync} from 'node:child_process';

const git=(...a)=>execFileSync('git',a,{encoding:'utf8',stdio:['ignore','pipe','pipe']});
// VERSION and SHELL as sw.js declares them
export function readSw(src){
  const v=/const VERSION\s*=\s*'([^']*)'/.exec(src),s=/const SHELL\s*=\s*\[([^\]]*)\]/.exec(src);
  if(!v||!s) throw new Error('sw.js: no VERSION or SHELL found');
  return {version:v[1],shell:[...s[1].matchAll(/'([^']*)'/g)].map(m=>m[1])};
}
// The SHELL files (either side's list; './' is index.html) whose content differs between two commits
export function changedShell(shell,differs){return [...new Set(shell.map(f=>f==='./'?'index.html':f))].filter(differs);}

if(import.meta.url===`file://${process.argv[1]}`){
  const args=process.argv.slice(2),ref=args.find(a=>!a.startsWith('--'));
  if(!ref){console.error('usage: node tests/shell-version.mjs <base> [--merge-base]');process.exit(2);}
  if(/^0+$/.test(ref)){console.log('no base (a new branch): nothing to compare');process.exit(0);}
  const base=args.includes('--merge-base')?git('merge-base',ref,'HEAD').trim():ref;
  const a=readSw(git('show',`${base}:sw.js`)),b=readSw(git('show','HEAD:sw.js'));
  const differs=f=>{try{git('diff','--quiet',base,'HEAD','--',f);return false;}catch(e){return true;}};
  const changed=changedShell([...a.shell,...b.shell],differs);
  console.log(`base ${base.slice(0,7)}: VERSION ${a.version} → ${b.version}; shell files changed: ${changed.join(', ')||'none'}`);
  if(changed.length&&a.version===b.version){
    console.error(`FAIL ${changed.join(', ')} changed but sw.js VERSION is still '${b.version}'. Bump VERSION, or installed devices keep the old app.`);
    process.exit(1);
  }
  console.log('PASS');
}
