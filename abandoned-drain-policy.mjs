import {createHash} from 'node:crypto';import{isDeepStrictEqual}from'node:util';
export function abandonedDrainDecision(currentBytes,saved){
 if(!saved||saved.cancelled===true&&saved.cancelledRunId==='50666626809')return 'not_started';
 if(createHash('sha256').update(currentBytes).digest('hex')===saved.pausedHash)return 'resume';
 const current=JSON.parse(currentBytes),normalized={...current,revision:saved.before.revision,updatedAt:saved.before.updatedAt};
 if(current.projects?.['aov-8591']===false&&isDeepStrictEqual(normalized,saved.before))return 'already_restored';
 throw Error('abandoned_drain_control_changed');
}
