import test from 'node:test';import assert from 'node:assert/strict';
import {saveScope} from '../disputes-supabase.mjs';
async function fixture(t){const before={url:process.env.SUPABASE_URL,key:process.env.EDPVZ_INGEST_TOKEN,fetch:globalThis.fetch};process.env.SUPABASE_URL='https://synthetic.invalid';process.env.EDPVZ_INGEST_TOKEN='synthetic-only';const calls=[];globalThis.fetch=async(_url,options)=>{const body=JSON.parse(options.body);calls.push(body);return {ok:true,json:async()=>({ok:true,complete:body.complete})}};t.after(()=>{globalThis.fetch=before.fetch;for(const [key,value] of [['SUPABASE_URL',before.url],['EDPVZ_INGEST_TOKEN',before.key]])if(value===undefined)delete process.env[key];else process.env[key]=value});return calls}
const lease={worker:'synthetic-worker',run_id:1},ticket={ticket_number:'001',namespace:'legacy'};
test('a running ticket checkpoint does not send a redundant empty database request',async t=>{const calls=await fixture(t);const result=await saveScope({scope:'wb:test',tickets:[ticket],complete:false,status:'running'},lease);assert.equal(calls.length,1);assert.deepEqual(calls[0].tickets,[ticket]);assert.equal(result.complete,false)});
test('completed ticket lists still finalize scope completeness after their rows',async t=>{const calls=await fixture(t);await saveScope({scope:'wb:test',tickets:[ticket],complete:true,status:'ok'},lease);assert.equal(calls.length,2);assert.equal(calls[0].complete,false);assert.equal(calls[1].complete,true);assert.deepEqual(calls[1].tickets,[])});
test('empty and partial scopes retain their final status writes',async t=>{const calls=await fixture(t);await saveScope({scope:'wb:test',complete:false,status:'partial'},lease);assert.equal(calls.length,1);assert.equal(calls[0].status,'partial')});
test('goods retain their final count-validation request before archiving prior observations',async t=>{const calls=await fixture(t);await saveScope({scope:'wb:test',rows:[{barcode:'12345'}],complete:true,status:'ok',expected_count:1},lease);assert.equal(calls.length,2);assert.equal(calls[0].complete,false);assert.equal(calls[1].complete,true);assert.equal(calls[1].expected_count,1)});
test('a ticket list is checkpointed in bounded batches before completion',async t=>{
 const calls=await fixture(t);
 await saveScope({key:'tickets',tickets:Array(41).fill(ticket),complete:true,status:'ok'},lease);
 assert.deepEqual(calls.map(c=>[c.tickets.length,c.complete]),[[20,false],[20,false],[1,false],[0,true]]);
});
