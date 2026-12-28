import assert from 'node:assert/strict';
import {withHost} from './host-test-support.mjs';

// Standalone, one-shot process only. No stored route, request history or credentials.
// No real fetch reference is held. Requests end at an in-memory SSE fixture.
globalThis.fetch = async () => {throw Error('No network')};
const fixtureKey = 'DSH_OFFLINE_TOOL_WIRE_FAKE';
process.env[fixtureKey] = 'not-a-real-key';
const model = 'gpt-5.4'; // Public catalog identifier; the origin and transport are synthetic.
const responses = 'openai-responses', chat = 'openai-completions';
const cases = [
  // provider id, protocol, route capability, model capability, expected wire strict
  ['sample-default',responses,undefined,undefined,'omitted'],
  ['sample-off',responses,false,undefined,'omitted'],
  ['sample-on',responses,true,undefined,false],
  ['sample-model-only',responses,undefined,true,false],
  ['sample-override',responses,false,true,false],
  ['sample-inverse',responses,true,false,'omitted'],
  ['openai',responses,undefined,undefined,false], // installed catalog + fake origin
  ['sample-chat',chat,undefined,undefined,'omitted'],
];
const cap = enabled => enabled === undefined ? {} : {compat:{supportsStrictMode:enabled}};
const providers = Object.fromEntries(cases.map(([id, api, route, local]) => [id, {
  baseURL:`https://wire.invalid/${id}`, api, apiKeyEnv:fixtureKey, ...cap(route),
  models:[{id:model,contextWindow:32000,maxTokens:128,...cap(local)}],
  retryPolicy:{mode:'normal',maxRetries:0}, streamIdleTimeoutMs:5000,
}]));
const result = {offline:true,modelResponseSimulated:true,outboundRequests:0,fixtureFetches:0,rejected:0,rows:[]};
const event = obj => `data: ${JSON.stringify(obj)}\n\n`;
function sse(api) {
  const reply = api === chat
    ? event({id:'mock',object:'chat.completion.chunk',created:0,model,choices:[{index:0,delta:{content:'ok'},finish_reason:'stop'}]})+'data: [DONE]\n\n'
    : event({type:'response.output_item.added',output_index:0,item:{id:'msg_mock',type:'message',role:'assistant',content:[]}})
      + event({type:'response.output_text.delta',output_index:0,content_index:0,delta:'ok'})
      + event({type:'response.output_item.done',output_index:0,item:{type:'message',id:'msg_mock',role:'assistant',status:'completed',
          content:[{type:'output_text',text:'ok',annotations:[]}]}})
      + event({type:'response.completed',response:{id:'resp_mock',model,status:'completed',
        output:[{type:'message',id:'msg_mock',role:'assistant',status:'completed',content:[{type:'output_text',text:'ok',annotations:[]}]}]}});
  return new Response(reply,{headers:{'content-type':'text/event-stream'}});
}

await withHost('wire-shape', async ({ctx, load, mount}) => {
  let active;
  globalThis.fetch = async (input, init = {}) => {
    if (!active || active.body || String(input) !== active.url || init.method !== 'POST' || typeof init.body !== 'string') {
      result.rejected++; throw Error('Unexpected fixture fetch; no fallback');
    }
    active.body = JSON.parse(init.body); // the bytes the OpenAI client handed to fetch
    result.fixtureFetches++;
    return sse(active.api);
  };
  await mount(['dsh-session-data-persisted','dsh-session-store','dsh-session-projection','dsh-agent','dsh-llm',
    'dsh-system-prompt','dsh-tools','dsh-tool-registry-native','dsh-agent-loop',['dsh-timeline',{reportsEnabled:false}],
    ['dsh-llm-pi-ai',{providers}]]);
  const {projectToolSchema} = load('dsh-tools');
  const def = ctx.tools.getRegistration('timeline_read');
  const snap = structuredClone(def.parameters);
  assert.deepEqual(Object.keys(snap.properties).sort(),['annotation','limit','report','status','task','tree']);
  assert.deepEqual(snap.required ?? [],[]);
  const tools = [projectToolSchema(def,true),{name:'fixture_lookup',description:'Find a sample',parameters:{
    type:'object',properties:{id:{type:'string'},extra:{type:'string'}},required:['id'],additionalProperties:false}}];
  const before = JSON.parse(JSON.stringify(tools));
  result.declarations = before.map(t => ({name:t.name,keys:Object.keys(t.parameters.properties),required:t.parameters.required??[]}));
  let baseline;
  for (const [provider, api, route, local, expected] of cases) {
    const path = api === chat ? 'chat/completions' : 'responses';
    active = {api,url:`https://wire.invalid/${provider}/${path}`};
    let finish;
    for await (const part of ctx.llm.stream({provider,model,tools,signal:AbortSignal.timeout(6000),
      messages:[{role:'user',content:[{type:'text',text:'offline sample'}]}]})) {
      if (part.type === 'finish') finish = part.reason.kind;
    }
    assert.ok(active.body,provider);
    assert.equal(finish,'stop',provider);
    const {body} = active;
    active = undefined;
    assert.equal(body.model,model);
    // Catalog models can declare tools inside input rather than at the root.
    const batches = (body.input ?? []).filter(x => x.type === 'additional_tools');
    assert.ok(batches.length <= 1);
    const placement = batches.length ? 'input.additional_tools' : 'tools';
    assert.equal(Object.hasOwn(body,'tools'),batches.length === 0);
    const sent = batches.length ? batches[0].tools : body.tools;
    assert.equal(sent.length,2);
    const strict = sent.map((item,i) => {
      assert.equal(item.type,'function');
      const fn = api === chat ? item.function : item;
      assert.equal(fn.name,before[i].name);
      assert.deepEqual(fn.parameters,before[i].parameters);
      const value = Object.hasOwn(fn,'strict') ? fn.strict : 'omitted';
      assert.equal(value,expected,provider);
      return value;
    });
    if (provider === 'sample-default') baseline = body;
    if (api === responses && provider !== 'openai') {
      // Compare complete parsed bodies, not just required[]; no permission or argument mutation.
      const normalized = structuredClone(body);
      for (const fn of normalized.tools) delete fn.strict;
      assert.deepEqual(normalized,baseline,provider);
    }
    assert.equal(ctx.tools.getRegistration(def.name),def);
    assert.deepEqual(def.parameters,snap);
    assert.deepEqual(JSON.parse(JSON.stringify(tools)),before);
    result.rows.push({provider,api,placement,route:route??'unset',modelFlag:local??'unset',strict,parametersUnchanged:true});
    console.log(provider, placement, strict.join(', '));
  }
  assert.equal(result.fixtureFetches,cases.length);
  assert.equal(result.rejected,0);
  return `matched ${cases.length} mocked HTTP bodies; zero forwarding`;
});
