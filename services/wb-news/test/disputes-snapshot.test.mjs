import test from 'node:test';
import assert from 'node:assert/strict';
import {snapshotKey,seal,unseal} from '../../../apps/disputes/snapshot.mjs';

function session(id,session_id,exp=2e9){
 const token='test.'+Buffer.from(JSON.stringify({sub:id,session_id,exp})).toString('base64url')+'.fixture';
 return {getItem:()=>JSON.stringify({user:{id},access_token:token})};
}
test('snapshots are session bound and reject missing, expired or changed identities',async()=>{
 const key=await snapshotKey('a',session('a','first'));
 const data=await seal(key,{rows:['sample']});
 assert.deepEqual(await unseal(await snapshotKey('a',session('a','first')),data),{rows:['sample']});
 assert.equal(await snapshotKey('a',session('b','first')),null);
 assert.equal(await snapshotKey('a',session('a','first',1)),null);
 assert.equal(await snapshotKey('a',{getItem:()=>null}),null);
 await assert.rejects(unseal(await snapshotKey('a',session('a','second')),data));
 await assert.rejects(unseal(await snapshotKey('b',session('b','first')),data));
 new Uint8Array(data.body)[0]^=1;
 await assert.rejects(unseal(key,data));
});
