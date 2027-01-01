import assert from 'node:assert/strict';
import {fixtureKey, withHost} from './host-test-support.mjs';

// Independent profiles, same two model ids and same route. Not a live settings edit.
const ids = ['test-target', 'test-neighbor'];
const provider = 'test-compat-route', baseURL = 'https://scope.invalid/v1';
const tool = {name:'sample_list', description:'List sample items with optional filters',
  parameters:{type:'object',properties:{group:{type:'string'},tag:{type:'string'}},required:[]}};
const item = {id:'msg_offline',type:'message',role:'assistant',status:'completed',
  content:[{type:'output_text',text:'ack',annotations:[]}]};
const mock = [{type:'response.output_item.added',output_index:0,item:{...item,content:[]}},
  {type:'response.output_text.delta',output_index:0,content_index:0,delta:'ack'},
  {type:'response.output_item.done',output_index:0,item},
  {type:'response.completed',response:{id:'resp_offline',status:'completed',output:[item]}}
].map(e=>`data: ${JSON.stringify(e)}\n\n`).join('');
const baseline = new Map(), rows = [];
let matched = 0, rejected = 0;
for (const phase of ['base','one-model-only','restored']) {
  await withHost('isolated-compat',async ({ctx,mount}) => {
    const models = ids.map(id => ({id,contextWindow:32000,maxTokens:128,compat:{
      supportsMaxOutputTokens:false,
      ...(phase === 'one-model-only' && id === ids[0] ? {supportsStrictMode:true} : {}),
    }}));
    let active;
    globalThis.fetch = async (input,init={}) => {
      if (!active || active.body || String(input)!==`${baseURL}/responses` || init.method!=='POST') {
        rejected++; throw Error('unexpected fake request');
      }
      active.body = JSON.parse(init.body);
      matched++;
      return new Response(mock,{headers:{'content-type':'text/event-stream'}});
    };
    const config = {api:'openai-responses',apiKeyEnv:fixtureKey,baseURL,models,retryPolicy:{mode:'normal',maxRetries:0}};
    await mount(['dsh-llm',['dsh-llm-pi-ai',{providers:{[provider]:config}}]]);
    // Reuse the very same caller-owned declaration in both models/phases;
    // compatibility must not write a strict flag or change optional fields in it.
    const original = structuredClone(tool);
    for (const model of ids) {
      active = {};
      let finish;
      for await (const part of ctx.llm.stream({provider,model,tools:[tool],signal:AbortSignal.timeout(6000),
        messages:[{role:'user',content:[{type:'text',text:'offline sample'}]}]})) {
        if (part.type === 'finish') finish = part.reason.kind;
      }
      const body = active.body;
      active = undefined;
      assert.equal(finish,'stop');
      assert.equal(body.model,model);
      assert.equal(Object.hasOwn(body,'max_output_tokens'),false);
      assert.equal(body.tools.length,1);
      assert.deepEqual(body.tools[0].parameters,tool.parameters);
      assert.deepEqual(tool,original);
      if (phase === 'base') {
        assert.equal(Object.hasOwn(body.tools[0],'strict'),false);
        baseline.set(model,body);
      }
      const expected = structuredClone(baseline.get(model));
      if (phase === 'one-model-only' && model === ids[0]) expected.tools[0].strict = false;
      assert.deepEqual(body,expected);
      const strict = Object.hasOwn(body.tools[0],'strict') ? body.tools[0].strict : 'omitted';
      rows.push({phase,model,strict,equalToBaseline:JSON.stringify(body)===JSON.stringify(baseline.get(model))});
    }
    return phase;
  });
}
assert.equal(matched,6);
assert.equal(rejected,0);
assert.deepEqual(rows.filter(row => !row.equalToBaseline), [
  {phase:'one-model-only',model:ids[0],strict:false,equalToBaseline:false},
]);
console.table(rows);
console.log('Six mocked requests, one targeted difference, no forwarding.');
