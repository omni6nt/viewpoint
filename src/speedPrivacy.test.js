import test from 'node:test'
import assert from 'node:assert/strict'
import {sanitizeVital} from './speedPrivacy.js'
test('vitals event strips wallet names, paths, fragments, query and undocumented fields',()=>{assert.deepEqual(sanitizeVital({type:'vital',url:'https://viewpoint.example/wallet/example.eth?q=private#position/analytics',route:'/wallet/example.eth',wallet:'example.eth',attribution:{target:'private'}}),{type:'vital',url:'https://viewpoint.example/',route:'/'})})
test('unknown event and unsafe URLs are refused',()=>{for(const e of [null,{type:'custom',url:'https://example.com'},{type:'vital',url:'bad'},{type:'vital',url:'https://user:pass@example.com'},{type:'vital',url:'javascript:alert(1)'}])assert.equal(sanitizeVital(e),null)})
