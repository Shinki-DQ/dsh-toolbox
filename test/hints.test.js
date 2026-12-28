import {test} from 'node:test';
import assert from 'node:assert/strict';
import {acquisitionAdvice, argumentFeedback} from '../argument-hints.js';

const parameters = {type: 'object', properties: {id: {type: 'string'}, opt: {type: 'string'}}, required: ['id']};
const def = {name: 'unseen', parameters};
test('selection hints are bounded, do not invoke a parameters getter, ignore ambiguous roots', () => {
  let touched = 0;
  const lazy = {get parameters() { touched++; throw Error(); }};
  assert.equal(acquisitionAdvice([lazy, {parameters: {...parameters, oneOf: []}}]), undefined);
  for (const field of ['type', 'properties', 'required']) {
    const shape = Object.defineProperty({...parameters}, field, {get() { touched++; throw Error(); }});
    assert.equal(acquisitionAdvice([{...def,parameters:shape}]), undefined);
  }
  assert.equal(acquisitionAdvice([{...def,parameters:{...parameters,dependentRequired:{opt:['id']}}}]),undefined);
  assert.equal(touched, 0);
  const tools = Array.from({length: 6}, (_,i) => ({name: 'T'.repeat(125) + i, parameters}));
  const hints = acquisitionAdvice(tools);
  assert.ok(JSON.stringify(hints.schemaRequired).length < 380);
  assert.deepEqual(acquisitionAdvice([def]).schemaRequired, [['unseen',['id']]]);
  assert.equal(acquisitionAdvice([{parameters:{...parameters, required:['invalid name']}}]), undefined);
  assert.equal(acquisitionAdvice([{parameters:{...parameters, required:['id','opt']}}]), undefined);
});

const error = {isError:true, error:{info:{code:'PLUG_INVALID_ARGUMENT'}}, content:[{type:'text', text:'native'}]};
const exec = {agent:{}, definition:def, arguments:{id:'private',opt:''}, signal:new AbortController().signal};
const accept = {kind:'accept'};
const pass = async () => accept;
test('repetition is local to the turn, tool definition and agent, with reset on success', async () => {
  let turn = 1;
  const post = argumentFeedback({turnOf:()=>turn, eligible:()=>true});
  const text = async (changes={}) => (await post({...exec,...changes},error,pass)).content.at(-1).text;
  assert.match(await text(), /Empty optional/);
  assert.match(await text(), /Repeated rejected/);
  assert.match(await text({agent:{}}), /Empty optional/);
  assert.match(await text({definition:{...def}}), /Empty optional/);
  assert.match(await text({arguments:{id:'different'}}), /Check the action/);
  assert.match(await text(), /Empty optional/);
  ++turn;
  assert.match(await text(), /Empty optional/);
  assert.equal(await post(exec,{isError:false},pass),accept);
  assert.match(await text(), /Empty optional/);
  const large = {arguments:{id:'x'.repeat(33000)}};
  await text(large); assert.doesNotMatch(await text(large),/Repeated/);
  const wide = {arguments:{rows:Array.from({length:33000},()=>0)}};
  await text(wide); assert.doesNotMatch(await text(wide),/Repeated/);
  const nested = {arguments:{rows:[{a:1,b:2},false]}};
  await text(nested);
  assert.match(await text({arguments:{rows:[{b:2,a:1},false]}}),/Repeated/);
  assert.doesNotMatch(await text({arguments:{rows:[false,{a:1,b:2}]}}),/Repeated/);
});

test('no argument replay, policy change, child intervention or downstream content replacement', async () => {
  const post = argumentFeedback({turnOf:()=>3, eligible:()=>true});
  for (const code of ['APPROVAL_REJECTED','TOOL_ABORTED','UNKNOWN_TOOL','NETWORK_ERROR','GUARD_DENIED']) {
    assert.equal(await post(exec,{...error,error:{info:{code}}},pass),accept);
  }
  for (const choice of [{kind:'block', feedback:[]},{kind:'accept',content:[]}]) {
    assert.equal(await post(exec,error,async()=>choice),choice);
  }
  assert.equal(await post({...exec,parent:{}},error,pass),accept);
  assert.equal(await post({...exec,signal:AbortSignal.abort()},error,pass),accept);
  assert.equal(await argumentFeedback({turnOf:()=>1,eligible:()=>false})(exec,error,pass),accept);
  assert.deepEqual(exec.arguments,{id:'private',opt:''});
  assert.deepEqual(error.content,[{type:'text',text:'native'}]);
});
