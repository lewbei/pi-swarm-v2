// Test-only preload: historical CLI playback must not execute network or tools.
import fs from 'node:fs';
import cp from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import {syncBuiltinESMExports} from 'node:module';
const block=name=>(...args)=>{
  fs.appendFileSync(process.env.REPLAY_GUARD_LOG,JSON.stringify({type:'forbidden_execution',name})+'\n');
  throw new Error('Historical replay attempted forbidden execution: '+name);
};
for(const name of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']) cp[name]=block('child_process.'+name);
for(const [name,module] of [['http',http],['https',https]]) for(const operation of ['request','get']) module[operation]=block(name+'.'+operation);
globalThis.fetch=block('fetch');
syncBuiltinESMExports();
