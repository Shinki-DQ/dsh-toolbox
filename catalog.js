const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 8;
const MAX_QUERY = 512;
const MAX_QUERY_TERMS = 96;
const MAX_DESCRIPTION = 2400;
const MAX_SUMMARY = 115;

// These are capability words, not a list of plugins. Aliases only connect a
// query to words that are also present in the caller's supplied definitions.
const TOPICS = {
  taskList: 'task list|task checklist|任务清单|任務清單|任务列表|任務列表|待办事项|待辦事項',
  hierarchy: 'task tree|task hierarchy|project tree|task outline|任务树|任務樹|任务层级|任務層級|项目树|項目樹',
  planning: 'task tree|task list|task plan|work plan|selected plan|task management|project plan|task progress|goal progress|current goal|任务树|任務樹|任务清单|任務清單|任务管理|工作计划|工作計劃|任务计划|剩余任务|剩餘任務|任务进度|任務進度|待办事项|待辦事項',
  timeline: 'timeline|time line|时间线|時間線|时间轴|時間軸',
  progress: 'progress|unfinished|what remains|remaining work|what is left|进度|進度|未完成|剩余任务|剩餘任務',
  command: 'powershell|shell command|command line|command prompt|shell script|terminal command|命令行|命令提示符|执行命令|执行指令|运行命令|執行命令|终端命令|終端命令|运行脚本',
  file: 'file|filename|filesystem|directory|folder|glob pattern|文件|文件名|文件系统|档案|檔案|目录|目錄|文件夹',
  spreadsheet: 'spreadsheet|excel|xlsx|xls|ods|worksheet|workbook|电子表格|電子表格|工作表|工作簿|表格|读表|写表',
  document: 'document|word document|docx|文档|文檔|文书|文書',
  pdf: 'pdf|pdf document',
  slides: 'slides|presentation|slide deck|powerpoint|pptx|ppt|幻灯片|簡報|简报|演示文稿',
  web: 'web|webpage|web page|website|world wide web|internet|browser|url|online search|search online|web research|research online|网上|網上|网页|網頁|网站|網站|网址|網址|浏览器|瀏覽器|联网|互联网|查资料|搜资料|找资料|网络搜索|在线搜索',
  video: 'video|movie|film|clip footage|短片|影片|视频|視頻|录像|錄像',
  storyboard: 'storyboard|storyboarding|shot breakdown|shot list|shot sequence|scene breakdown|分镜|分鏡|镜头拆解|镜头表|镜头清单|鏡頭清單',
  captions: 'subtitle|subtitling|caption|closed caption|srt|webvtt|vtt|ass subtitle|字幕|硬字幕|軟字幕|上字幕',
  transcript: 'transcript|transcription|transcribe|speech to text|asr|转录|轉錄|文字稿|逐字稿|语音转文字|语音转写',
  narration: 'narration|narrate|voiceover|voice over|text to speech|tts|旁白|配音|语音合成|文字转语音',
  audio: 'audio|sound|voice|speech|wav|mp3|音频|音頻|声音|聲音|语音|語音',
  music: 'music|soundtrack|background music|musical score|note score|melody|song|singing|midi|bgm|配乐|配樂|音乐|音樂|背景樂|曲谱|曲譜|乐谱|谱曲|作曲|编曲|編曲|歌曲|写歌',
  image: 'image|picture|photo|photograph|png|jpeg|jpg|图像|圖像|图片|圖片|照片|配图',
  drawing: 'draw|drawing|illustrate|illustration|illustrated image|image generation|image generator|generate image|visualize|visualization|plot|plotting|chart|绘图|繪圖|画图|畫圖|生图|出图|插画|插畫|制图|圖表|图表|图像生成|生成图片|可视化',
  diagram: 'diagram|flowchart|mind map|mindmap|mermaid|流程图|流程圖|导图|導圖|架构图',
  ocr: 'ocr|optical character recognition|image text recognition|识字|识别文字|文字识别|文字辨識|图片转文字|截图转文字',
  calendar: 'calendar|schedule|appointment|日历|日曆|日程|行程|预约|預約',
  data: 'dataset|database|sql|sqlite|数据库|資料庫|数据集|資料集',
  archive: 'archive|zip|zipfile|tarball|压缩包|壓縮包|归档|歸檔',
};

const ACTIONS = {
  remove: 'delete|deleting|remove|purge|erase|删除|刪除|移除|清除',
  search: 'search|searching|find|finding|finder|lookup|look up|locate|locating|grep|glob|query|research|researching|查找|查詢|查询|搜索|搜尋|搜寻|查资料|搜资料|找资料|查网页|搜网页|查網頁|查网站|上网查|搜文件|找文件|查文件|找本地文件|检索|檢索|定位',
  fetch: 'fetch|fetching|retrieve|download|downloaded|open url|crawl|scrape|抓取|爬取|获取网页|打开网页|開啟網頁|下载|下載',
  read: 'read|reader|reading|load workbook|inspect contents|读取|讀取|读写|讀寫|读表|讀表|读文件|查看内容|打开表格',
  write: 'write|writer|writing|edit|editing|editor|modify|update|save|populate|写入|寫入|读写|讀寫|写表|寫表|写文件|改表|保存|更新|修改|编辑|編輯|填表',
  create: 'create|creating|creation|generate|generator|generating|generation|synthesize|synthesise|synthesis|compose|composing|composition|render|rendering|draw|plot|visualize|绘图|繪圖|画图|畫圖|制图|出图|生图|配乐|配樂|编曲|編曲|作曲|写歌|谱曲|加背景音乐|配背景音乐|创建|創建|生成|合成|制作|製作|绘制',
  extract: 'extract|extraction|extracting|pull out|clip out|clip the|提取|抽取|擷取|拆出|抽出|截取',
  convert: 'convert|conversion|transcode|转换|轉換|转码|轉碼|改格式',
  export: 'export|exporting|导出|導出|匯出',
  translate: 'translate|translation|translating|翻译|翻譯|译文',
  summarize: 'summarize|summarise|summarization|summary|summaries|概括|概述|总结|總結|摘要',
};

const MODIFIERS = {
  local: 'local|locally|offline|workspace|本地|离线|離線|工作区',
  batch: 'batch|batching|bulk|many at once|批量|成批|大量|多张|多張|批次',
  admin: 'help|setting|configuration|config|doctor|diagnostics|status|schema|设置|設定|配置|帮助|狀態|状态|用法|体检',
};

const MODIFIER_WEIGHTS = {local: 4, batch: 10, admin: 2};

const BROADER_THAN = {
  planning: ['hierarchy', 'taskList'],
  file: ['spreadsheet', 'document', 'pdf', 'slides', 'archive'],
  document: ['spreadsheet', 'pdf', 'slides'],
  video: ['storyboard', 'captions', 'transcript', 'music'],
  audio: ['music', 'captions', 'transcript', 'narration'],
  image: ['drawing', 'diagram', 'ocr'],
};

// Some capabilities are expressed as a relation, e.g. "Turn a video into a
// storyboard" or "Generate new hand-drawn images", not a fixed phrase.
const topicPatterns = {
  hierarchy: /\b(?:tree|hierarchy) of (?:project )?task\b/u,
  taskList: /\blist (?:of |all |shared |current )?task\b(?! (?:tree|progress|hierarchy)\b)/u,
  planning: /(?:任务|任務|目标|目標|待办|待辦)\s*的?\s*(?:完成)?(?:进度|進度)|\b(?:progress (?:of|for|on) (?:the |current |all ){0,2}(?:task|goal|plan)|task.{0,26} in (?:one|a|the) tree|(?:read|update|track|manage) (?:[a-z]+ ){0,3}(?:plan|task|goal))\b/u,
  command: /\b(?:run|execute|invoke) (?:[a-z]+ ){0,3}(?:command|shell)\b/u,
  drawing: /\b(?:generate|synthesize|draw|illustrate|create) (?:[a-z]+ ){0,5}(?:image|picture|illustration)\b/u,
};
const actionPatterns = {
  read: /[读讀]\s*(?:文[件档檔]|[表錶]格|工作[表簿]|excel\b|xlsx?\b)/u,
  write: /[写寫]\s*(?:文[件档檔]|[表錶]格|工作[表簿]|excel\b|xlsx?\b)/u,
  create: /\b(?:turn (?:[a-z]+ ){1,7}into|make (?:a |the )?(?:storyboard|illustration|soundtrack|slide|presentation|diagram|chart|image))\b/u,
};

const WORD = /\p{Script=Han}+|(?:(?!\p{Script=Han})[\p{L}\p{M}\p{N}])+/gu;
const HAS_HAN = /\p{Script=Han}/u;
const HAN_SEGMENTER = new Intl.Segmenter('zh', {granularity: 'word'});

function prefix(text, max) {
  let end = 0;
  for (const character of text) {
    if (max-- === 0) break;
    end += character.length;
  }
  return text.slice(0, end);
}

function singular(word) {
  if (!/^[a-z]{4,}$/u.test(word)) return word;
  if (/(?:ches|shes|sses|xes|zzes)$/u.test(word)) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word !== 'news' && /[^sui]s$/u.test(word)) return word.slice(0, -1);
  return word;
}

function words(text) {
  const normalized = text.normalize('NFKC')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .toLowerCase();
  return (normalized.match(WORD) ?? []).map(singular);
}

function makeAlias(value) {
  return {han: HAS_HAN.test(value), words: words(value).join(' ')};
}

function compile(entries, patterns = {}) {
  return Object.entries(entries).map(([id, values]) => ({
    id, aliases: values.split('|').map(makeAlias), pattern: patterns[id],
  }));
}

const topicVocabulary = compile(TOPICS, topicPatterns);
const facets = new Set(['taskList', 'progress', 'hierarchy']);
const isDomain = id => !facets.has(id) && id !== 'planning' && id !== 'timeline';
const transfers = compile({download: 'download|下载|下載', upload: 'upload|上传|上傳'});
const jobDomains = [...topicVocabulary.filter(c => isDomain(c.id)), ...transfers];
const actionVocabulary = compile(ACTIONS, actionPatterns);
const modifierVocabulary = compile(MODIFIERS);
const mutations = actionVocabulary.filter(({id}) => ['write', 'remove'].includes(id));
const progressVocabulary = topicVocabulary.find(({id}) => id === 'progress');
const adminVocabulary = modifierVocabulary.find(({id}) => id === 'admin');
const knownWords = new Set([...topicVocabulary, ...actionVocabulary, ...modifierVocabulary]
  .flatMap(({aliases}) => aliases.flatMap((alias) => alias.words.split(' '))));
const knownHanWords = [...knownWords].filter((word) => HAS_HAN.test(word));
const stopWords = new Set(words(`a an the to of in on by and or for from with about at as is are be can could will would
  please help me i want need use using tool app plugin some any what which where how this that it them get show make do
  best new just only also there available useful support work now something todays today
  帮我 请问 请帮 能否 可以 能不能 我要 想要 我想 需要 怎么 怎样 如何 有没有 有什么 哪些 一个 一下 一些 这个 那个 工具 插件 功能 支持 使用 用于`));

function index(tokens) {
  return ` ${tokens.join(' ')} `;
}

function hasAlias(text, alias) {
  return text.includes(alias.han ? alias.words : ` ${alias.words} `);
}

function hasConcept(text, concept) {
  return concept.aliases.some((alias) => hasAlias(text, alias)) || Boolean(concept.pattern?.test(text));
}

function lexicalTerms(tokens) {
  const result = new Map();
  const add = (value) => {
    const length = [...value].length;
    if (length < 2 || stopWords.has(value)) return;
    const alias = makeAlias(value);
    // A segment can itself be a synonym or a coarser part of a Chinese phrase.
    const known = knownWords.has(alias.words) || (alias.han && knownHanWords.some((word) => word.includes(alias.words)));
    result.set(alias.words, {...alias, known, length});
  };

  for (const word of tokens) {
    if (HAS_HAN.test(word)) {
      for (const {segment, isWordLike} of HAN_SEGMENTER.segment(word)) {
        if (isWordLike) add(segment);
        if (result.size >= MAX_QUERY_TERMS) break;
      }
    } else {
      add(word);
    }
    if (result.size >= MAX_QUERY_TERMS) break;
  }
  return [...result.values()];
}

function descriptionProse(description) {
  if (typeof description !== 'string') return '';
  // Keep declared prose; omit markup blocks and obvious parameter/schema
  // sections. No other definition property or plugin state is read here.
  const lines = prefix(description, MAX_DESCRIPTION).toWellFormed()
    .replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/gu, ' ')
    .split(/\r?\n/u);
  const prose = [];
  for (const line of lines) {
    const plain = line.trim().replace(/^(?:#{1,6}|[-*])\s+/u, '');
    if (/^(?:\*\*)?(?:input\s*schema|json\s*schema|schema|parameters?|arguments?|args|参数|入参)(?:\*\*)?\s*(?:[:：]|$)/iu.test(plain)
      || plain.startsWith('{') || /^\[\s*(?:["{\[]|$)/u.test(plain)) break;
    prose.push(plain);
  }
  return prose.join(' ')
    .replace(/\{\s*[\w"'$-]+\s*:[\s\S]*$/u, ' ')
    .replace(/\b(?:[0-9a-f]{32}|[0-9a-f]{40,})\b/giu, ' ')
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim();
}

function leadSentence(text) {
  const end = text.match(/[。！？!?](?=\s|\p{Script=Han}|$)|\.(?=\s|$)/u);
  return end ? text.slice(0, end.index + 1) : text;
}

function summarize(description) {
  const lead = leadSentence(description);
  const first = prefix(lead, MAX_SUMMARY);
  if (first.length === lead.length) return first;
  const cut = prefix(first, MAX_SUMMARY - 1).trimEnd();
  const lastSpace = cut.lastIndexOf(' ');
  // Prefer a word break for prose, but don't discard half of a mixed CJK line.
  return `${lastSpace > cut.length * 0.8 && /[\p{L}\p{N}]$/u.test(cut) && !HAS_HAN.test(cut.slice(lastSpace))
    ? cut.slice(0, lastSpace) : cut}…`;
}

function evidence(text, vocabulary) {
  const name = vocabulary(text.name);
  const lead = vocabulary(text.lead);
  if (name || lead) return (name ? 5 : 0) + (lead ? 4 : 0);
  return vocabulary(text.body) ? 1 : 0;
}

function scoreDefinition(name, description, wanted) {
  // A transport namespace can be part of an exact name, but it is not an
  // operation: e.g. a server called "excel" might also expose a status tool.
  const leaf = name.split('__').filter(Boolean).at(-1) ?? name;
  const text = {
    name: index(words(leaf)),
    // References to another snake_case entry are not claims about this entry.
    // The unaltered body still participates in weaker literal matching.
    lead: index(words(prefix(leadSentence(description), 360).replace(/\b[a-z0-9]+(?:_+[a-z0-9]+)+\b/giu, ' '))),
    body: index(words(description)),
  };
  const concepts = (items) => items.map((concept) => evidence(text, (field) => hasConcept(field, concept)));
  const topics = concepts(wanted.topics);
  const actions = concepts(wanted.actions);
  const modifiers = concepts(wanted.modifiers);
  const literals = wanted.terms.map((term) => evidence(text, (field) => hasAlias(field, term)));

  const primaryTopic = Math.max(0, ...topics);
  const primaryAction = Math.max(0, ...actions);
  // A broad match (or a shared timeline) cannot substitute for the requested
  // operation. A progress indicator also needs its subject in the name or lead.
  if (wanted.focus.some(i => topics[i] < 4)) return 0;
  if (wanted.subject.length && !wanted.subject.some(i => topics[i] >= 4)) return 0;
  if (topics.length > 0 && primaryTopic < 4) return 0;
  if (actions.length > 0 && primaryAction < (topics.length > 0 ? 1 : 4)) return 0;

  // An update/delete tool may have a perfect noun match. Do not rank it as
  // an answer to a state inquiry solely because of its name.
  if (wanted.inquiry) {
    const verb = index(text.lead.trim().split(' ', 3));
    if (mutations.some(c => hasConcept(text.name, c) || hasConcept(verb, c))) return 0;
  }
  if (topics.length > 0 && !wanted.admin && hasConcept(text.name, adminVocabulary)
    && !(wanted.progress && hasConcept(text.lead, progressVocabulary)
      && !hasConcept(text.name.replace(/\bstatus\b|狀態|状态/gu, ' '), adminVocabulary))) return 0;

  // Don't let a vague verb such as "read" drown out an unseen subject. A
  // description can supply a literal match for an unknown third-party tool.
  const literalHits = wanted.unknown.filter((i) => literals[i] > 0);
  if (!topics.length && wanted.unknown.length > 0) {
    const need = wanted.unknown.length >= 2 ? 2 : 1;
    if (literalHits.length < need) return 0;
    if (literalHits.length === 1 && literals[literalHits[0]] === 1 && wanted.terms[literalHits[0]].length < 4) return 0;
  }
  if (!topics.length && !actions.length && !literals.some((value) => value > 0)
    && !modifiers.some((value) => value >= 4)) return 0;

  const sum = (values) => values.reduce((total, value) => total + value, 0);
  // An explicitly requested batch capability outweighs a name-only bonus on
  // the topic and operation; it cannot turn unrelated batch tools into hits.
  const modifierScore = modifiers.reduce((total, value, i) => total + value * MODIFIER_WEIGHTS[wanted.modifiers[i].id], 0);
  const score = primaryTopic * 8 + sum(topics) * 2 + sum(actions) * 5 + modifierScore + sum(literals)
    + sum(literalHits.map((i) => literals[i])) * 3;
  // A narrower job stays discoverable, but its repeated words cannot oust
  // a general progress reader when no such specialization was requested.
  const narrower = wanted.generalProgress && jobDomains.some(c => hasConcept(text.name, c) || hasConcept(text.lead, c));
  return {score, narrower};
}

function boundedInteger(value, fallback, min, max) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.trunc(value))) : fallback;
}

// Names come from a single fresh snapshot, never a permanent plugin list.
// One ordinary verb next to a noun (e.g. "read passport") is not a list.
function resolveList(input, inventory) {
  const parts = input.split(/[\s,，、;；]+/u).filter(Boolean)
    .map(token => token.replace(/^([`'"])(.+)\1$/u, '$2'));
  if (parts.length < 2) return;
  const folded = new Map();
  for (const name of inventory.keys()) {
    const key = name.normalize('NFKC').toLowerCase();
    const group = folded.get(key) ?? [];
    group.push(name);
    folded.set(key, group);
  }
  const found = new Set();
  const missing = [];
  for (const token of parts) {
    const group = inventory.has(token) ? [token] : folded.get(token.normalize('NFKC').toLowerCase());
    if (!group) { missing.push(token); continue; }
    for (const name of group.slice().sort()) found.add(name);
  }
  if (!found.size) return;
  if (missing.length) {
    // Punctuation inside an unknown noun does not make a verb a tool list.
    const groups = input.split(/[,，、;；]/u);
    const list = groups.length > 1 && groups.every(group => !/\s/u.test(group.trim()));
    const marked = /`/u.test(input) || [...found].some(name => /[_:]/u.test(name));
    if (!list && !marked) {
      if (found.size < 2 || missing.length * 3 > parts.length) return;
      const subject = index(words(missing.join(' ')));
      if (topicVocabulary.some(concept => hasConcept(subject, concept))) return;
    }
  }
  return [...found].map(name => inventory.get(name));
}

function page(ranked, start, size) {
  const end = start + size;
  return {
    matches: ranked.slice(start, end).map(({name, description}) => ({name, summary: summarize(description)})),
    nextOffset: end < ranked.length ? end : null,
  };
}

/** Search a fresh, already-visible iterable of real ToolDefinitions. Pure; never invokes a tool. */
export function searchCatalog(definitions, query = '', {limit = DEFAULT_LIMIT, offset = 0} = {}) {
  const pageSize = boundedInteger(limit, DEFAULT_LIMIT, 1, MAX_LIMIT);
  const start = boundedInteger(offset, 0, 0, Number.MAX_SAFE_INTEGER);
  if (typeof query !== 'string' || typeof definitions?.[Symbol.iterator] !== 'function') {
    return {matches: [], nextOffset: null};
  }

  const input = prefix(query, MAX_QUERY).trim();
  const browse = !input && query.length <= MAX_QUERY;
  const exact = input.replace(/^(?:`([^`]*)`|"([^"]*)"|'([^']*)')$/u, '$1$2$3').trim();
  const inventory = new Map();
  for (const definition of definitions) {
    if (definition === null || typeof definition !== 'object') continue;
    const name = definition.name;
    if (typeof name !== 'string' || name.length > 128 || !/[\p{L}\p{N}]/u.test(name) || /[\s\p{C}]/u.test(name)
      || inventory.has(name)) continue;
    inventory.set(name, {name, description: descriptionProse(definition.description)});
  }
  if (browse) {
    const byName = [...inventory.keys()].sort().map(name => inventory.get(name));
    return page(byName, start, pageSize);
  }
  const list = inventory.has(exact) ? undefined : resolveList(input, inventory);
  if (list) return page(list, start, pageSize);

  const normalized = prefix(exact.normalize('NFKC'), MAX_QUERY);
  const folded = normalized.toLowerCase();
  const tokens = words(normalized);
  const queryText = index(tokens);
  const detectedTopics = topicVocabulary.filter((concept) => hasConcept(queryText, concept));
  const topicIds = new Set(detectedTopics.map(({id}) => id));
  const modifiers = modifierVocabulary.filter((concept) => hasConcept(queryText, concept));
  const terms = lexicalTerms(tokens);
  const topics = detectedTopics.filter(({id}) => !BROADER_THAN[id]?.some(child => topicIds.has(child)));
  const progress = topicIds.has('progress');
  if (progress) topics.push(...transfers.filter(c => hasConcept(queryText, c)));
  const focus = topics.flatMap(({id}, i) => facets.has(id) ? [i] : []);
  // A named domain is more specific than the word “task” in a job title.
  const domains = topics.flatMap(({id}, i) => isDomain(id) ? [i] : []);
  const subject = !progress ? [] : domains.length ? domains
    : topics.flatMap(({id}, i) => id === 'planning' ? [i] : []);
  // Inquiries about a plan/state do not imply a search engine. Strip only
  // the ambiguous verb: explicit search, update, export etc. remain actions.
  const inquiry = progress || (focus.length > 0 && domains.length === 0);
  const actionText = inquiry ? queryText.replace(/查[询詢]|[读讀]取|\b(?:query|read)\b/gu, ' ') : queryText;
  const actions = actionVocabulary.filter(concept => hasConcept(actionText, concept));
  const wanted = {
    topics, focus, subject, actions, progress,
    generalProgress: progress && !domains.length,
    inquiry: inquiry && !actions.length,
    modifiers,
    admin: modifiers.some(({id}) => id === 'admin'),
    terms,
    unknown: terms.flatMap((term, i) => term.known ? [] : [i]),
  };
  const semantic = [wanted.topics, wanted.actions, modifiers, terms].some((items) => items.length > 0);

  const ranked = [];
  for (const {name, description} of inventory.values()) {
    const exactness = exact === name ? 2 : folded === name.normalize('NFKC').toLowerCase() ? 1 : 0;
    const match = exactness ? {score:0, narrower:false} : semantic && scoreDefinition(name, description, wanted);
    if (match) ranked.push({name, description, exactness, ...match});
  }

  ranked.sort((a, b) => b.exactness - a.exactness || Number(a.narrower) - Number(b.narrower) || b.score - a.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return page(ranked, start, pageSize);
}
