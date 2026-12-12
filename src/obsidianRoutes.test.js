import test from 'node:test'
import assert from 'node:assert/strict'
import {parseRoute,workspacePage,destinations,positionTabs,networkTabs,selectedWalletKey,clearLegacyWalletStorage} from './obsidianRoutes.js'
const address='0x'+'ab'.repeat(20)
function storage(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}}
test('empty and unsupported routes land on home',()=>{for(const x of ['', '#', '#bad','#position/airdrop','#position/unknown'])assert.equal(parseRoute(x),'home')})
test('every main route resolves',()=>{for(const [x] of destinations)assert.equal(parseRoute('#'+x),x);for(const x of ['about','sources','home'])assert.equal(parseRoute('#'+x),x)})
test('legacy links still resolve',()=>{assert.equal(parseRoute('#wallet'),'position/overview');assert.equal(parseRoute('#analytics'),'network');assert.equal(parseRoute('#position'),'position/overview')})
test('position has exactly three approved routes',()=>{assert.equal(positionTabs.length,3);for(const [x] of positionTabs){assert.equal(parseRoute('#position/'+x),'position/'+x);assert.equal(workspacePage('position/'+x),'position')}})
test('legacy wallet selection and searches are removed without writing personal data',()=>{const s=storage();s.setItem(selectedWalletKey,address);s.setItem('trust-apy-recent-wallets',JSON.stringify([address]));s.setItem('other-setting','keep');clearLegacyWalletStorage(s);assert.equal(s.getItem(selectedWalletKey),null);assert.equal(s.getItem('trust-apy-recent-wallets'),null);assert.equal(s.getItem('other-setting'),'keep')})
test('legacy cleanup tolerates unavailable and restricted storage',()=>{assert.doesNotThrow(()=>clearLegacyWalletStorage(null));assert.doesNotThrow(()=>clearLegacyWalletStorage({removeItem(){throw Error('restricted')}}))})

test('network tabs share the main workspace while legacy links remain valid',()=>{assert.equal(networkTabs.length,3);for(const [id] of networkTabs){const route=`network/${id}`;assert.equal(parseRoute('#'+route),route);assert.equal(workspacePage(route),'network')}assert.equal(parseRoute('#network'),'network');assert.equal(parseRoute('#network/unknown'),'home')})
