import test from 'node:test';
import assert from 'node:assert/strict';
import {refreshSnapshots,isRefreshPending} from './refreshSnapshots.js';
const selection={address:'0x'+'ab'.repeat(20)};
const network={currentEpoch:29,blockNumber:'123'};
const wallet={epochUsed:29,blockNumber:'124'};
const defaults={fetchNetwork:async()=>network,fetchWallet:async()=>wallet,getSelection:()=>selection,isCurrent:()=>true};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
test('refresh uses fresh network epoch and remains pending until wallet completes',async()=>{
  const gate=deferred();let done=false;let calls=[];
  const promise=refreshSnapshots({...defaults,fetchNetwork:async()=>{calls.push('network');return network},fetchWallet:async(address,epoch)=>{calls.push([address,epoch]);return gate.promise}}).then(value=>{done=true;return value});
  await Promise.resolve();assert.equal(done,false);assert.deepEqual(calls,['network',[selection.address,29]]);
  gate.resolve(wallet);assert.deepEqual(await promise,{network,selection,wallet,walletFailed:false});assert.equal(done,true);
});
test('no wallet selected: refresh network only',async()=>{
  const result=await refreshSnapshots({...defaults,getSelection:()=>null,fetchWallet:()=>assert.fail('Unexpected wallet read')});assert.equal(result.network,network);assert.equal(result.wallet,null);
});
test('network failure cannot trigger a wallet request at stale epoch',async()=>{
  await assert.rejects(refreshSnapshots({...defaults,fetchNetwork:async()=>{throw Error('RPC offline')},fetchWallet:()=>assert.fail('Unexpected wallet read')}),/RPC offline/);
});
test('wallet failure returns valid network snapshot without fabricating a zero wallet',async()=>{
  assert.deepEqual(await refreshSnapshots({...defaults,fetchWallet:async()=>{throw Error('RPC offline')}}),{network,selection,wallet:null,walletFailed:true});
});
test('superseded network cycle cannot start wallet read',async()=>{
  assert.equal(await refreshSnapshots({...defaults,isCurrent:()=>false,fetchWallet:()=>assert.fail('Unexpected wallet read')}),null);
});
test('superseded wallet response cannot publish',async()=>{
  let current=true;const gate=deferred();const promise=refreshSnapshots({...defaults,isCurrent:()=>current,fetchWallet:()=>gate.promise});await Promise.resolve();current=false;gate.resolve(wallet);assert.equal(await promise,null);
});
test('wallet cleared or switched while request runs discards old wallet success or failure',async()=>{
  for(const fail of [false,true]){let selected=selection;const gate=deferred();const promise=refreshSnapshots({...defaults,getSelection:()=>selected,fetchWallet:()=>gate.promise});await Promise.resolve();selected={address:'other'};if(fail)gate.reject(Error('old error'));else gate.resolve(wallet);assert.deepEqual(await promise,{network,selection:null,wallet:null,walletFailed:false})}
});
test('network and personal analytics wait for their own explicit refresh completion',()=>{
  const request={id:4,network:true,address:selection.address};const args={request,address:selection.address,networkCompleted:3,personalCompleted:3};
  assert.equal(isRefreshPending({...args,route:'network/history'}),true);
  assert.equal(isRefreshPending({...args,route:'network/compare',networkCompleted:4}),false);
  assert.equal(isRefreshPending({...args,route:'position/analytics'}),true);
  assert.equal(isRefreshPending({...args,route:'position/analytics',personalCompleted:4}),false);
  assert.equal(isRefreshPending({...args,route:'position/overview'}),false);
  assert.equal(isRefreshPending({...args,route:'dashboard'}),false);
  assert.equal(isRefreshPending({...args,route:'position/analytics',address:'other'}),false);
});
test('reward view waits for both claim and activity readings and releases on settlement',()=>{
  const args={route:'position/rewards',request:{id:2,address:selection.address},address:selection.address,claimCompleted:2,activityCompleted:1};
  assert.equal(isRefreshPending(args),true);assert.equal(isRefreshPending({...args,activityCompleted:2}),false);assert.equal(isRefreshPending({...args,request:null}),false);
});
