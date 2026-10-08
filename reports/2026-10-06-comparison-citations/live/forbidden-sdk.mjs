import fs from 'node:fs';
fs.appendFileSync(process.env.REPLAY_GUARD_LOG,JSON.stringify({type:'forbidden_execution',name:'Pi SDK import'})+'\n');
throw new Error('Historical replay must not import Pi SDK');
