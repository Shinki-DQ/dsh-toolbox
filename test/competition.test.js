import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {searchCatalog} from '../catalog.js';
import {targets, competitors, noise} from './competition.mjs';

const names = (rows, q, opt) => searchCatalog(rows, q, opt).matches.map(m => m.name);
const cases = [
  [0, ['任务树', '任務樹', '时间线 任务树', '项目树', 'task tree', 'task hierarchy']],
  [1, ['查任务进度', '查询任务进度', '查詢任務進度', '任务的进度', '查一下任务进度', '查看任务进度', '剩余任务',
    '时间线 查任务进度', 'task progress', 'query task progress', 'goal progress', 'progress of tasks']],
];
const rivals = [...competitors, ...noise];
for (const [i, queries] of cases) {
  test(`specific intent, independent of name, scope and order: ${queries[0]}`, () => {
    for (const pair of [targets, targets.map(t => ({...t, name:`addon__k${randomUUID().slice(0,8)}`}))]) {
      for (const q of queries) {
        for (const rows of [[...rivals, ...pair], [...rivals, ...pair].reverse()]) {
          assert.equal(names(rows, q)[0], pair[i].name, q);
        }
        assert.deepEqual(names(rivals, q), [], q);
        assert.deepEqual(names([], q), []);
      }
    }
  });
}

test('renamed capability wins and a same-name change cannot carry its score', () => {
  const row = {name: 'private__zzz', description: '查看项目的任务进度。'};
  const live = [...rivals, row];
  assert.deepEqual(names(live, '查任务进度'), [row.name]);
  row.description = '查询视频上传进度。';
  assert.deepEqual(names(live, '查询任务进度'), []);
  row.description = 'Get the progress of current tasks.';
  assert.deepEqual(names(live, '查询任务进度'), [row.name]);
  row.description = 'Inspect a project hierarchy of tasks.';
  assert.deepEqual(names(live, '任务树'), [row.name]);
});

test('preserve action constraints, real subject, exact names, scoped paging and unrelated progress', () => {
  const rows = [...rivals, ...targets];
  for (const q of ['搜索任务树', '编辑任务树', '更新任务进度', 'create task progress', '查询文件', '查询网页']) {
    assert.deepEqual(names(rows, q), [], q);
  }
  assert.equal(names(rows, '视频进度')[0], 'video_progress');
  assert.deepEqual(names(rows, 'task list').sort(), ['addon__task_list', 'team_task_list']);
  assert.deepEqual(names(rows, 'progress', {limit:1}), ['progress']);
  assert.deepEqual(names(rows, 'update_goal timeline_pull'), ['update_goal', 'timeline_pull']);
  const extra = Array.from({length:11}, (_,i) => ({name:`team${i}`,description:'Read task progress.'}));
  const all = [0,6].flatMap(offset => names([...rows, ...extra], '任务进度', {offset, limit:6}));
  assert.deepEqual(all.sort(), [...extra, targets[1]].map(t => t.name).sort());
});

test('state inquiries do not favor same-subject mutations; explicit actions stay strict', () => {
  const update = {name:'team__update_task_progress', description:'Update task progress.'};
  const remove = {name:'task_tree_delete', description:'Delete a task tree.'};
  const written = {name:'m17', description:'修改任务进度。'};
  const rows = [...rivals, ...targets, update, remove, written];
  for (const q of ['查询任务进度', '查看任务进度', '读取任务进度', 'task progress', 'read task progress']) {
    assert.deepEqual(names(rows,q), [targets[1].name], q);
  }
  for (const q of ['查询任务树', '任务树', 'task tree']) assert.deepEqual(names(rows,q), [targets[0].name], q);
  assert.deepEqual(names(rows, 'delete task tree'), [remove.name]);
  assert.deepEqual(names(rows, '更新任务进度').sort(), [written.name, update.name]);
  assert.deepEqual(names(rows, '搜索任务进度'), []);
  assert.deepEqual(names(rows, '查询并更新任务进度').sort(), [written.name, update.name]);
  assert.deepEqual(names(rows, '查询任务进度并导出'), []);
  assert.deepEqual(names([{name:'status',description:'Check task progress.'}], '查询任务进度'), ['status']);
});

test('distinguish general task progress from a narrower media or transfer job', () => {
  const jobs = [
    {name:'network__download_task_progress',description:'Read download task progress.'},
    {name:'film__video_task_progress',description:'Query video task progress.'},
    {name:'remote__x1',description:'查看视频任务进度。'},
  ];
  const live = [...targets,...jobs];
  for (const q of ['查询任务进度', 'task progress', '查询当前任务完成进度', '查看待办进度']) {
    assert.equal(names(live,q)[0],targets[1].name,q);
  }
  assert.deepEqual(names(live,'查询视频任务进度').sort(), jobs.slice(1).map(t=>t.name).sort());
  assert.deepEqual(names(live,'查询下载任务进度'),[jobs[0].name]);
  assert.deepEqual(names(jobs,'任务进度').sort(), jobs.map(t=>t.name).sort());
  const future = [{name:'acme__new',description:'Create a task tree.'}];
  assert.deepEqual(names(future,'任务树'),[future[0].name]);
  assert.deepEqual(names(future,'创建任务树'),[future[0].name]);
});
