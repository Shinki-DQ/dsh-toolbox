// Summaries from the trial.7 restart check. Only tests have concrete names.
const rows = values => values.map(([name, description]) => ({name, description}));
export const targets = rows([
  ['timeline_tree', 'Start and select a new task tree, or select an existing tree for the goal.'],
  ['timeline_pull', 'Check what remains before closing the current goal.'],
]);
export const competitors = rows([
  ['update_goal', 'Update the current goal.'],
  ['team_task_list', 'List shared tasks, including readiness, owner, revision, blockers, and write-scope warnings.'],
  ['get_goal', 'Read the current session goal, including the id and revision that update_goal requires.'],
  ['team_task_update', 'Compare-and-set a shared task action using the latest revision from team_task_get or team_task_list.'],
  ['timeline_tasks', 'Patch tasks in one tree. Send parents and children in the same batch when adding a branch. Groups derive status and progress from their leaves.'],
  ['timeline_read', 'Read the selected plan, its discussions, and up to three recent reports.'],
]);
export const noise = rows([
  ['progress', 'Read the download progress of a video.'], ['video_progress', 'Query progress on a video timeline.'],
  ['addon__task_list', 'List tasks in a queue.'], ['tree', 'Read a directory tree.'],
  ['progress__query', 'Query upload progress. Not for task progress.'],
  ['edit_plan', 'Update the current goal. Use a task tree to track progress.'],
]);
