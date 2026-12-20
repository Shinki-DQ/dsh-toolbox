import assert from 'node:assert/strict';
import test from 'node:test';
import {searchCatalog} from '../catalog.js';

const fixtures = Object.freeze([
  {name: 'glob', description: 'Find files, not directories, whose paths match a glob pattern, including hidden and ignored files.'},
  {name: 'grep', description: 'Search file contents with a ripgrep regular expression.'},
  {name: 'read', description: 'Read a UTF-8 text file and return line-numbered content.'},
  {name: 'lab__grid', description: 'Read and edit Excel spreadsheets and XLSX workbooks.'},
  {name: 'lab__spreadsheet_status', description: 'Read spreadsheet connector status and check authentication to the provider.'},
  {name: 'workspace_dependencies', description: 'Report bundled Python and its libraries. The distribution includes openpyxl and XlsxWriter.'},
  {name: 'conversation_export', description: 'Export a private chat as CSV or plain text.'},
  {name: 'web_search', description: 'Search the web for current information. Returns a list of source URLs.'},
  {name: 'web_fetch', description: 'Fetch the content of a specific HTTP(S) URL and return it decoded to text.'},
  {name: 'video_probe', description: 'Read container metadata: duration, frame rate, audio and subtitle tracks. Then call video_storyboard to see the shots.'},
  {name: 'video_storyboard', description: 'Turn a video into storyboard images you can cite. Captures one frame per shot.'},
  {name: 'video_storyboard_settings', description: 'Open the local settings page for language, endpoint, and API key configuration.'},
  {name: 'video_subtitles', description: 'Clip the burned-in subtitle band out of a video and stack all strips into one image.'},
  {name: 'music_control', description: 'Control the music player: find songs, play and pause.'},
  {name: 'score_render', description: 'Render a note score to a WAV file with instruments. Make a soundtrack for a video timeline.'},
  {name: 'museum__batch_edition', description: 'Batch generate images from text prompts, returning multiple illustrations.'},
  {name: 'plot_data', description: 'Draw one chart from a numeric dataset.'},
  {name: 'read_image', description: 'Read a PNG or JPEG image and show its contents.'},
  {name: 'batch_rename', description: 'Batch rename files in a working folder.'},
  {name: 'image_text', description: 'Perform OCR and return the recognized text from a photo.'},
  {name: 'paperwork__unpack', description: 'Extract files from a ZIP archive.'},
  {name: 'agenda__upcoming', description: 'List calendar appointments and scheduled events.'},
  {name: 'office__decks', description: 'Read and create PowerPoint presentations and slide decks.'},
  {name: 'lantern__flow', description: 'Make flowcharts, diagrams and mind maps.'},
]);

function names(definitions, query, options) {
  return searchCatalog(definitions, query, options).matches.map(({name}) => name);
}

test('task phrases match capabilities, not adjacent administration or media types', () => {
  const cases = [
    ['本地找文件', 'glob', ['read', 'web_search', 'batch_rename']],
    ['读写表格', 'lab__grid', ['workspace_dependencies', 'read', 'conversation_export', 'lab__spreadsheet_status']],
    ['查资料网页', 'web_search', ['grep', 'music_control']],
    ['查网页资料', 'web_search', ['web_fetch', 'grep']],
    ['短片分镜', 'video_storyboard', ['video_probe', 'video_storyboard_settings', 'video_subtitles']],
    ['生成分镜', 'video_storyboard', ['video_probe', 'video_storyboard_settings']],
    ['给短片配乐', 'score_render', ['music_control', 'video_probe']],
    ['字幕提取', 'video_subtitles', ['video_probe', 'image_text']],
    ['批量绘图', 'museum__batch_edition', ['read_image', 'batch_rename']],
  ];
  for (const [query, first, excluded] of cases) {
    const actual = names(fixtures, query, {limit: 8});
    assert.equal(actual[0], first, query);
    for (const name of excluded) assert.ok(!actual.includes(name), `${query} matched ${name}`);
  }
  assert.deepEqual(names(fixtures.filter(({name}) => name !== 'lab__grid'), '读写表格'), []);
});

test('bilingual vocabulary checks more than 100 ordinary query variants', () => {
  const groups = [
    ['glob', ['本地找文件', '在工作区找文件', '搜文件', '文件查找', '查找目录里的文件', '搜索文件夹', '檔案搜尋', 'glob pattern', 'find a local file', 'find folders', 'folder lookup', 'search for a file']],
    ['lab__grid', ['读写表格', '读取工作簿', '編輯電子表格', '修改工作表', '写入表格', '读 Excel', '寫工作簿', 'Excel', 'read and edit spreadsheets', 'edit an XLSX workbook', 'workbook reader', 'update a worksheet']],
    ['web_search', ['查资料网页', '在线查资料', '上网找资料', '网页搜索', '搜索网站', '網頁搜尋', '在线搜索', '网络搜索', 'search the web', 'internet research', 'search online', 'web research']],
    ['web_fetch', ['网页抓取', '获取网页', '爬取网站', '打开网页', '網址抓取', 'fetch a web page', 'download a URL', 'crawl a website', 'retrieve a webpage', 'scrape a URL']],
    ['video_storyboard', ['短片分镜', '想看看视频分镜', '影片分鏡', '镜头表', '镜头拆解', '鏡頭清單', 'storyboarding', 'shot list', 'movie shot breakdown', 'video shot sequence']],
    ['score_render', ['配乐', '短片配樂', '作曲', '编曲', '谱曲', '写歌', '生成音乐', 'compose music', 'generate a soundtrack', 'render a musical score']],
    ['video_subtitles', ['字幕', '字幕提取', '提取硬字幕', '軟字幕', 'extract captions', 'subtitling', 'closed captions', 'srt', 'webvtt', 'vtt']],
    ['museum__batch_edition', ['批量绘图', '批量画图', '批量出图', '大量生图', '多张插画', '批量生成图片', 'batch image generation', 'batch illustrations', 'bulk drawing', 'generate images in bulk']],
    ['image_text', ['文字识别', '图片转文字', '截图转文字', '照片识字', '文字辨識', 'OCR', 'optical character recognition', 'image text recognition']],
    ['office__decks', ['制作幻灯片', '读取演示文稿', '简报', '簡報', 'PowerPoint', 'pptx', 'read slide decks', 'create a presentation']],
    ['lantern__flow', ['导图', '流程图', '架构图', '導圖', 'flowchart', 'mind map', 'diagrams', 'mermaid']],
    ['paperwork__unpack', ['提取压缩包', '壓縮包', 'zip file archive', 'extract ZIP', 'tarball', 'extract archive']],
  ];
  const unique = new Set(groups.flatMap(([, queries]) => queries));
  assert.ok(unique.size > 100);
  for (const [expected, queries] of groups) {
    for (const query of queries) {
      assert.ok(names(fixtures, query, {limit: 8}).includes(expected), `${query} did not match ${expected}`);
    }
  }
});

test('lexical discovery finds unseen plugin definitions and reflects add, change, and remove immediately', () => {
  const live = new Set(fixtures);
  const chinese = {name: 'breeze__k42', description: '把外贸提单的箱号和铅封号整理成清单。'};
  const english = {name: 'pelagic__mu', description: 'Deduplicate glacier telemetry events by station and timestamp.'};
  assert.deepEqual(names(live, '外贸提单'), []);
  assert.deepEqual(names(live, 'glacier telemetry'), []);
  live.add(chinese).add(english);
  assert.deepEqual(names(live, '外贸提单'), ['breeze__k42']);
  assert.deepEqual(names(live, 'glacier telemetry'), ['pelagic__mu']);
  assert.deepEqual(names(live, 'read passport'), []);
  english.description = 'Reconcile cormorant census observations by island.';
  assert.deepEqual(names(live, 'glacier telemetry'), []);
  assert.deepEqual(names(live, 'cormorant census'), ['pelagic__mu']);
  live.delete(chinese);
  assert.deepEqual(names(live, '外贸提单'), []);
  assert.deepEqual(names(live, 'cormorant census'), ['pelagic__mu']);
});

test('description relations and meaningful unknown words recognize new implementations of known capabilities', () => {
  const tools = [
    {name: 'basil__k8', description: 'Generate new watercolor images in batches from a text prompt.'},
    {name: 'pelican__m4', description: 'Turn an imported film into illustrated storyboard images.'},
    {name: 'cells__insert', description: 'Read and edit a workbook.'},
    {name: 'cells__ledger', description: 'Read and edit a municipal ledger workbook.'},
  ];
  assert.equal(names(tools, '批量绘图')[0], 'basil__k8');
  assert.deepEqual(names(tools, '生成分镜'), ['pelican__m4']);
  assert.equal(names(tools, 'read municipal ledger workbook')[0], 'cells__ledger');
});

test('exact registered names take precedence, preserve namespacing, case, and literal punctuation', () => {
  const tools = [
    {name: 'mcp__unseen-space__video_storyboard', description: 'Create video storyboard images.'},
    {name: 'video_storyboard', description: 'Uninformative description.'},
    {name: 'SERVER__Tool', description: 'Read rigging geometry.'},
    {name: 'server__tool', description: 'Render rigging geometry.'},
  ];
  assert.equal(names(tools, 'video_storyboard', {limit: 1})[0], 'video_storyboard');
  assert.equal(names(tools, '`mcp__unseen-space__video_storyboard`', {limit: 1})[0], tools[0].name);
  assert.equal(names(tools, 'server__tool', {limit: 1})[0], 'server__tool');
  assert.equal(names(tools, 'ＳＥＲＶＥＲ＿＿ＴＯＯＬ', {limit: 1})[0], 'SERVER__Tool');
  assert.deepEqual(names(tools, 'mcp__inaccessible__unknown'), []);
});

test('no inferred tools, schema access, metadata matches, raw code blocks or duplicated names', () => {
  const unexpected = () => assert.fail('Only name and description may be read');
  const definitions = Object.freeze([
    Object.freeze({
      name: 'tool__quill',
      description: 'Normalize satellite ephemerides.\n```json\n{"internal": "SPUTNIK_HIDDEN"}\n```\nParameters: foo bar',
      get inputSchema() { return unexpected(); },
      get plugin() { return unexpected(); },
      get hash() { return unexpected(); },
      get handler() { return unexpected(); },
    }),
    Object.freeze({name: 'tool__quill', description: 'Conflicting definition mentions speleothem.'}),
    Object.freeze({name: 'invoice__status', description: 'Check connection health.'}),
    Object.freeze({name: 'tool__payload', description: '{"type":"object", "token":"PSIONIC_HIDDEN"}'}),
    Object.freeze({id: 'speleothem', description: 'Do not invent a tool name.'}),
    Object.freeze({name: 'punctuation is not a name'}),
    Object.freeze({name: false}),
    null,
    'not-a-definition',
  ]);
  assert.deepEqual(searchCatalog(definitions, 'tool__quill').matches, [
    {name: 'tool__quill', summary: 'Normalize satellite ephemerides.'},
  ]);
  for (const query of ['params', 'SPUTNIK_HIDDEN', 'PSIONIC_HIDDEN', 'speleo­them', 'speleothem', 'invoice']) {
    assert.deepEqual(names(definitions, query), [], query);
  }
  assert.deepEqual(searchCatalog(definitions, '').matches, [
    {name: 'invoice__status', summary: 'Check connection health.'},
    {name: 'tool__payload', summary: ''},
    {name: 'tool__quill', summary: 'Normalize satellite ephemerides.'},
  ]);
});

test('paging is stable on fresh iterables, bounded, and lists only the inventory', () => {
  const inventory = Array.from({length: 137}, (_, i) => ({
    name: `library__entry_${String(i).padStart(3, '0')}`,
    description: 'Index peat core samples from a survey.',
  }));
  function* iterateBackwards() { yield* inventory.slice().reverse(); }
  const size = 99;
  for (const query of ['', 'peat core']) {
    const first = searchCatalog(iterateBackwards(), query, {limit: size});
    assert.equal(first.matches.length, 8);
    assert.equal(first.nextOffset, 8);
    assert.deepEqual(first, searchCatalog(new Set(inventory), query, {limit: size}));
    const combined = first.matches.map(({name}) => name);
    let offset = first.nextOffset;
    while (offset !== null) {
      const page = searchCatalog(iterateBackwards(), query, {limit: size, offset});
      assert.ok(page.matches.length >= 1 && page.matches.length <= 8);
      combined.push(...page.matches.map(({name}) => name));
      offset = page.nextOffset;
    }
    assert.deepEqual(combined, inventory.map(({name}) => name));
  }
  assert.equal(searchCatalog(inventory, ' 　　　　 ').matches.length, 5);
  assert.deepEqual(searchCatalog(inventory, '', {offset: 1e100}), {matches: [], nextOffset: null});
  assert.deepEqual(searchCatalog([], ''), {matches: [], nextOffset: null});
  assert.deepEqual(searchCatalog(new Set(), 'anything', {offset: 8}), {matches: [], nextOffset: null});
});

test('query and summaries are bounded on Unicode boundaries; one-character queries do not fan out', () => {
  const unicode = {name: '漢__工具', description: `整理图例 ${'𠮷🪶'.repeat(180)} 絶対非公開`};
  const {summary} = searchCatalog([unicode], '漢__工具').matches[0];
  assert.ok(summary.endsWith('…'));
  assert.ok(summary.isWellFormed());
  assert.ok([...summary].length <= 115);
  assert.ok(!summary.includes('絶対非公開'));
  for (const query of ['查', '表', '图', 'a', '🪶', '///', 'qqqqqq', '未知叽叽', null]) {
    assert.deepEqual(names([unicode, ...fixtures], query), [], String(query));
  }
  assert.deepEqual(names([{name: 'a', description: 'Specifically named fixture.'}, ...fixtures], 'a'), ['a']);
  assert.deepEqual(names(fixtures, `${'🪶'.repeat(512)}video_storyboard`), []);
  const terms = Array.from({length: 108}, (_, i) => `r${i}`).join(' ');
  const custom = [{name: 'windrose', description: 'Windrose springtide orientation projection.'}];
  assert.deepEqual(names(custom, `${terms} springtide projection`), []);
});
