import assert from 'node:assert/strict';
import {endUserTurn, fixtureKey, mountToolHost, startUserTurn, success, withHost} from './host-test-support.mjs';

// Standalone, one-shot process only. No stored route, request history or credentials.
// No real fetch reference is held. Requests end at an in-memory SSE fixture.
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

await withHost('wire-shape', async host => {
  const {ctx, home, load} = host;
  let active;
  globalThis.fetch = async (input, init = {}) => {
    if (!active || active.body || String(input) !== active.url || init.method !== 'POST' || typeof init.body !== 'string') {
      result.rejected++; throw Error('Unexpected fixture fetch; no fallback');
    }
    active.body = JSON.parse(init.body); // the bytes the OpenAI client handed to fetch
    result.fixtureFetches++;
    return sse(active.api);
  };
  await mountToolHost(host, [['dsh-timeline',{reportsEnabled:false}],
    ['dsh-llm-pi-ai',{providers}]]);
  const {ToolStep} = load('dsh-tools/pipeline');
  const {projectToolSchema} = load('dsh-tools');
  const def = ctx.tools.getRegistration('timeline_read');
  const snap = structuredClone(def.parameters);
  assert.deepEqual(Object.keys(snap.properties).sort(),['annotation','limit','report','status','task','tree']);
  assert.deepEqual(snap.required ?? [],[]);
  // Capture actual work declarations from an isolated Agent, rather than
  // inferring model-visible schemas from a static test object or from discovery.
  const toolbox = await import('../index.js');
  const {agent} = await ctx.agents.create({sessionId:'offline-work-wire',meta:{cwd:home},
    async setup(scope) { await scope.plugin(toolbox, {acquisitionMode:'work'}); }});
  startUserTurn(agent, 1);
  const step = () => ToolStep.capture(ctx.tools, agent);
  const prior = step();
  assert.ok(!prior.declares(def));
  const {results} = await ctx.tools.execute({agent, toolStep:prior, signal:AbortSignal.timeout(3000),
    calls:[{type:'tool-call', id:'wire-borrow', name:'toolbox_use', arguments:JSON.stringify({names:[def.name]})}]});
  assert.equal(results.length, 1);
  assert.deepEqual(success(results[0].result).task.names, [def.name]);
  const retained = step();
  assert.ok(retained.declares(def));
  assert.equal(retained.declarations.find(item => item.name === def.name), def);
  const use = retained.declarations.find(item => item.name === 'toolbox_use');
  assert.deepEqual(use.parameters.required, ['names']);
  assert.deepEqual(Object.keys(use.parameters.properties).sort(), ['lifetime','names']);
  const tools = [def,use].map(item => projectToolSchema(item,true));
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
  endUserTurn(agent, 1);
  return `matched ${cases.length} mocked HTTP bodies with native and toolbox declarations; zero forwarding`;
});
