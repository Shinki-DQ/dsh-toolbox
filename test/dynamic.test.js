import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {searchCatalog} from '../catalog.js';
const names = (items, q, opt) => searchCatalog(items, q, opt).matches.map(t => t.name);

test('multiname discovery resolves the present names in request order, not by topic', () => {
  const batch = ['pwsh', 'glob', 'grep', 'timeline_read', 'timeline_pull', 'timeline_tree', 'timeline_tasks'];
  const tools = batch.toReversed().map(name => ({name, description: 'Find a thing'}));
  assert.deepEqual(names(tools, 'pwsh glob grep'), batch.slice(0,3));
  assert.deepEqual(names(tools, 'timeline_read timeline_pull'), batch.slice(3,5));
  assert.deepEqual(names(tools, 'timeline_tree timeline_tasks timeline_pull'), [batch[5],batch[6],batch[4]]);
  assert.deepEqual(names(tools, '`GREP`， missing__future、"glob";grep pwsh'), ['grep','glob','pwsh']);
  assert.deepEqual(names(tools, 'pwsh missing grep'), ['pwsh','grep']);
});

test('unseen live plugin list, one-shot iterable, name collisions and page boundaries', () => {
  const fleet = Array.from({length: 15}, (_,i) => `n${i}__${randomUUID().slice(0,5)}`);
  const live = new Set(fleet.toReversed().map(name => ({name})));
  const q = fleet.join(' ');
  const all = () => [0,5,10].flatMap(offset => names(live.values(), q, {offset}));
  assert.deepEqual(all(), fleet);
  const removed = [...live][4];
  live.delete(removed);
  assert.deepEqual(all(), fleet.filter(t => t !== removed.name));
  live.add({name:removed.name, description: 'New identity.'});
  assert.deepEqual(all(), fleet);
  assert.equal(searchCatalog(live,removed.name).matches[0].summary, 'New identity.');
  const mixed = [{name:'alpha'},{name:'Alpha'},{name:'BETA'}];
  assert.deepEqual(names(mixed, 'Alpha BETA alpha'), ['Alpha','BETA','alpha']);
  assert.deepEqual(names(mixed, 'ＡＬＰＨＡ BETA'), ['Alpha','alpha','BETA']);
});

test('ordinary prose still uses capabilities and can find unfamiliar plugin descriptions', () => {
  const tools = [
    {name:'read',description:'Read files.'}, {name:'edit',description:'Edit files.'},
    {name:'waves__p3',description:'Read and edit a spreadsheet.'},
    {name:'wren__b1',description:'Run a terminal command.'},
    {name:'fish__b2',description:'Inspect a project task tree.'},
    {name:'elk__c3',description:'Check progress for the current goal.'},
    {name:'earth__d4',description:'观察时间窗和帧序列。'},
    {name:'camera__raw',description:'Manage playback on a timeline.'},
  ];
  const sessions = [{name:'session',description:'Open a terminal. The default backend is shell.'}];
  assert.deepEqual(names(sessions, 'shell'), ['session']);
  assert.deepEqual(names(sessions, '执行命令'), []);
  assert.deepEqual(names(tools, 'read passport'), []);
  assert.deepEqual(names(tools, 'read passport_id'), []);
  assert.deepEqual(names(tools, 'read,missing_name'), ['read']);
  assert.equal(names(tools, 'read, edit spreadsheets')[0], 'waves__p3');
  assert.equal(names(tools, 'read and edit spreadsheets')[0], 'waves__p3');
  for (const [q,name] of [['任务树','fish__b2'],['查任务进度','elk__c3'],['执行命令','wren__b1'],['时间线','camera__raw']]) {
    assert.equal(names(tools,q)[0], name, q);
    assert.ok(!names(tools,q).includes('earth__d4'));
    assert.ok(!names(tools.filter(t => t.name !== name),q).includes(name));
  }
});
