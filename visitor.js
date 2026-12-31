'use strict';

const englishUI = window.visitorI18n?.isEnglish() ?? false;
const ui = (zh, en) => englishUI ? en : zh;

function setupLanguage() {
  document.documentElement.lang = ui('zh-CN', 'en');
  if (englishUI) {
    for (const node of document.querySelectorAll('[data-en]')) node.textContent = node.dataset.en;
    for (const node of document.querySelectorAll('[data-en-label]')) node.setAttribute('aria-label', node.dataset.enLabel);
    for (const link of document.querySelectorAll('.rail a')) {
      const label = byId(link.hash.slice(1) + '-page').getAttribute('aria-label') || 'Home';
      link.setAttribute('aria-label', label);
      link.querySelector('span').textContent = label;
      link.title = label;
    }
  }
  const button = byId('language-switch');
  const label = button.querySelector('span');
  label.lang = ui('en', 'zh-CN');
  label.textContent = ui('English', '中文');
  button.title = ui('切换到英文', 'Switch to Chinese');
  button.hidden = false;
  button.onclick = () => {
    const next = ui('en', 'zh');
    const url = new URL(location.href);
    // Keep the current hash route, including search, filters and pagination.
    url.searchParams.set('lang', next);
    try {
      localStorage.setItem('aoi-visitor-lang', next);
    } catch { /* The URL also works when storage is disabled. */ }
    location.replace(url.href);
  };
}

function submissionTitle(number) {
  return ui('R' + number + ' 记录详情', 'Submission R' + number);
}

const verdicts = {
  AC: 'Accepted', PARTIAL: ui('所选通过', 'Subset passed'), skipped: ui('未选', 'Skipped'),
  WA: 'Wrong Answer', TLE: 'Time Limit Exceeded', MLE: 'Memory Limit Exceeded',
  RE: 'Runtime Error', OLE: 'Output Limit Exceeded', CE: 'Compile Error', JE: 'Judge Error', pending: ui('未运行', 'Not run')
};
function recordTone(r) {
  return r.status === 'AC' ? 'good' : r.status === 'PARTIAL' ? 'partial' : 'bad';
}
function scopeLabel(r) {
  const groups = r.selectedSubtasks;
  return ui('仅测 Sub ' + groups.join('、'), (groups.length === 1 ? 'Subtask ' : 'Subtasks ') + groups.join(', ') + ' only');
}
const displayDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
const pageSize = 25;
const byId = id => document.getElementById(id);
const element = el;
const model = {problems: []};
const workbench = byId('workbench');
const navigationDelay = 550;
let generation = 0;
let delayTimer;
let hasRouted = false;
let action;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const profile = document.getElementById('profile').content;
const notice = document.getElementById('notice');
const caseDialog = document.getElementById('case-detail');
let snapshot;
let problemsById;
let problemsByLabel;
let recordsByNumber;

function el(tag, className, value) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (value !== null && value !== undefined) result.textContent = value;
  return result;
}

function link(text, href, className) {
  const result = el('a', className, text);
  result.href = href;
  return result;
}

function size(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return bytes + 'B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(2) + 'KB';
  return (bytes / 1048576).toFixed(2) + 'MB';
}

function time(ms) {
  if (!Number.isFinite(ms)) return '—';
  return ms < 1000 ? ms + 'ms' : (ms / 1000).toFixed(2) + 's';
}

function date(value) {
  const day = new Date(value);
  return Number.isNaN(day.getTime()) ? '—' : displayDate.format(day);
}

function fields(pairs, className) {
  const dl = el('dl', className);
  for (const [label, value] of pairs) {
    const row = el('div');
    const dd = el('dd');
    dd.append(value ?? '—');
    row.append(el('dt', '', label), dd);
    dl.append(row);
  }
  return dl;
}

function markdown(text) {
  const content = el('div', 'prose');
  window.OJTypeset.render(content, text);
  for (const a of content.querySelectorAll('a[href^="http://127.0.0.1:17863/#P"]')) {
    const ref = /^#(P\d+)(?:\/solution)?$/.exec(a.hash);
    if (ref && problemsByLabel.has(ref[1])) a.href = a.hash;
    else a.removeAttribute('href');
  }
  return content;
}

function problemLabel(id) { return problemsById.get(id)?.label ?? id; }
function problemHref(id) { return '#' + problemLabel(id); }
function related(p) { return '#records?problemId=' + encodeURIComponent(p.label); }
function recordProblem(r) {
  return problemsById.get(r.problemId) ?? {
    label: 'P' + (1024 + Number(r.problemId)), title: ui('已撤题', 'Withdrawn problem'), retired: true
  };
}

function renderProblem(problem) {
  byId('problem-id').textContent = problemLabel(problem.id);
  byId('problem-title').textContent = problem.title;
  byId('sidebar-id').textContent = problemLabel(problem.id);
  byId('submit-count').textContent = problem.counts.total;
  byId('ac-count').textContent = problem.counts.accepted;
  const progress = byId('problem-progress');
  progress.textContent = problem.bestScore ?? '—';
  progress.className = problem.solved ? 'passed' : '';
  byId('time-limit').textContent = (problem.timeMs / 1000).toFixed(2) + 's';
  byId('memory-limit').textContent = problem.memoryMb.toFixed(2) + 'MB';
  byId('statement').replaceChildren();
  if (englishUI && problem.automatic) byId('statement').append(
    el('p', 'translation-note', 'Machine-translated statement. Switch to Chinese for the original wording.'));
  for (const item of problem.sections) {
    const section = element('section');
    section.append(element('h2', '', item.title), markdown(item.text));
    byId('statement').append(section);
  }
  byId('samples-section').hidden = !problem.samples.length;
  const samples = byId('samples');
  samples.replaceChildren();
  problem.samples.forEach((sample, i) => {
    const body = element('div', 'sample');
    const pair = element('div', 'sample-pair');
    for (const [label, value] of [[ui('输入', 'Input'), sample.input], [ui('输出', 'Output'), sample.output]]) {
      const part = element('div', 'sample-block');
      const head = element('div', 'sample-head');
      const title = label + ' #' + (i + 1);
      const copy = element('button', 'sample-copy', ui('复制', 'Copy'));
      copy.type = 'button';
      copy.setAttribute('aria-label', ui('复制', 'Copy ') + title);
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(value);
          copy.textContent = ui('已复制', 'Copied');
        } catch {
          copy.textContent = ui('请手动复制', 'Copy manually');
        }
        setTimeout(() => { copy.textContent = ui('复制', 'Copy'); }, 1600);
      };
      head.append(element('strong', '', title), copy);
      part.append(head, element('pre', '', value.replace(/\r?\n$/, '')));
      pair.append(part);
    }
    body.append(pair);
    if (sample.explanation) body.append(markdown(sample.explanation));
    samples.append(body);
  });
  const sourceSection = byId('source-section');
  const sourceLink = byId('source-link');
  sourceSection.hidden = true;
  sourceLink.replaceChildren();
  if (problem.solved && problem.source) {
    const src = problem.source;
    const title = [src.id, src.title].filter(Boolean).join(' · ');
    const link = element('a', '', title || ui('查看原题', 'Original problem'));
    try {
      const url = new URL(src.url);
      if (url.origin === 'http://127.0.0.1:17863') {
        const relatedProblem = problemsByLabel.get(url.hash.slice(1));
        if (relatedProblem) link.href = problemHref(relatedProblem.id);
      } else if (['https:', 'http:'].includes(url.protocol)) {
        link.href = url.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
    } catch { /* Text remains visible when the source has no URL. */ }
    sourceLink.append(link);
    sourceSection.hidden = false;
  }
}
function showCase(item, number) {
  caseDialog.querySelector('h2').textContent = ui('测试点 #', 'Test case #') + number;
  const details = fields([[ui('评测状态', 'Verdict'), verdicts[item.status] ?? item.status],
    [ui('运行时间', 'Time'), Number.isFinite(item.timeMs) ? Math.round(item.timeMs) + ' ms' : '—'], [ui('内存占用', 'Memory'), size(item.memoryBytes)]], 'case-detail-facts');
  caseDialog.querySelector('dl').replaceWith(details);
  const text = {
    skipped: ui('本次没有选择该子任务。', 'This subtask was not selected for this submission.'),
    AC: ui('程序输出与标准答案一致。', 'The output matches the expected answer.'),
    WA: ui('程序输出与标准答案不符。', 'The output differs from the expected answer.'),
    RE: ui('程序运行时异常退出。', 'The program exited unexpectedly.'),
    TLE: ui('程序超过本测试点的时间限制。', 'The program exceeded the time limit.'),
    MLE: ui('程序超过本测试点的空间限制。', 'The program exceeded the memory limit.'),
    OLE: ui('程序超过本测试点的输出限制。', 'The program exceeded the output limit.')
  }[item.status];
  const message = byId('case-detail-message');
  message.textContent = text ?? '';
  message.hidden = !text;
  caseDialog.showModal();
}

function showRecordSource(panel, code) {
  const head = el('div', 'record-code-head');
  head.append(el('h2', '', ui('源代码', 'Source code')));
  panel.append(head);
  if (typeof code !== 'string') {
    panel.append(el('p', 'guest-empty', ui('当前快照未收录这条提交的源代码。', 'This snapshot does not include the source code for this submission.')));
    return;
  }
  const copy = el('button', 'outline-button', ui('复制代码', 'Copy code'));
  copy.type = 'button';
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      copy.textContent = ui('已复制', 'Copied');
    } catch {
      copy.textContent = ui('请手动复制', 'Copy manually');
    }
  };
  head.append(copy);
  const pre = el('pre', 'record-code-body');
  const source = el('code', 'cpp-source');
  function appendTokens(parent, tokens) {
    for (const token of [].concat(tokens)) {
      if (typeof token === 'string') {
        parent.append(token);
      } else {
        const span = el('span', 'token ' + token.type);
        if (token.alias) span.classList.add(...[].concat(token.alias));
        appendTokens(span, token.content);
        parent.append(span);
      }
    }
  }
  try {
    appendTokens(source, Prism.tokenize(code, Prism.languages.cpp));
  } catch {
    source.textContent = code;
  }
  pre.append(source);
  panel.append(pre);
}

function subtaskGrid(root, r, {score}, index) {
  const tests = r.cases.filter(test => test.subtask === index + 1);
  let elapsed = null, peak = null;
  for (const test of tests) {
    if (Number.isFinite(test.timeMs)) elapsed = (elapsed ?? 0) + test.timeMs;
    if (Number.isFinite(test.memoryBytes)) peak = Math.max(peak ?? 0, test.memoryBytes);
  }
  const duration = elapsed >= 60000 ? (elapsed / 60000).toFixed(2) + 'min' : time(elapsed);
  const section = el('section', 'case-subtask');
  const heading = el('header', 'subtask-heading');
  const title = el('h3', '', 'Subtask #' + (index + 1));
  title.id = 'subtask-' + (index + 1);
  section.setAttribute('aria-labelledby', title.id);
  const stats = el('div', 'metric-line subtask-stats');
  if (r.selectedSubtasks && !r.selectedSubtasks.includes(index + 1)) {
    section.classList.add('unselected');
    stats.append(verdicts.skipped);
  } else {
    stats.append(metric('time', ui('本组总用时', 'Total time for this subtask'), duration), el('span', 'metric-divider', '/'),
      metric('memory', ui('本组峰值内存', 'Peak memory for this subtask'), size(peak)), el('span', 'metric-divider', '/'));
    const passed = tests.filter(t => t.status === 'AC').length;
    if (r.bundleSubtasks === false) {
      stats.append(ui('通过 ', 'Passed ') + passed + ' / ' + tests.length);
    } else {
      const points = r.status === 'JE' ? '—' : passed === tests.length ? score : 0;
      stats.append(metric('points', ui('本组满分 ' + score + ' 分，本次得分', 'Score out of ' + score + ' points, earned'), points));
    }
  }
  heading.append(title, stats);
  const grid = el('div', 'case-grid');
  section.append(heading, grid);
  root.append(section);
  return grid;
}

function showRecord(page, r) {
  const p = recordProblem(r);
  const card = el('div', 'main-card');
  const evaluation = el('section', 'tab-content');
  const source = el('section', 'tab-content');
  source.id = 'record-code';
  card.append(evaluation, source);
  evaluation.id = 'judge';
  evaluation.append(el('h2', '', ui('测试点信息', 'Test results')));
  if (r.selectedSubtasks) {
    const scope = el('div', 'record-scope', scopeLabel(r));
    scope.id = 'judge-summary';
    evaluation.append(scope);
  }
  const cases = el('div', 'cases');
  cases.id = 'cases';
  const grids = (r.subtasks || []).map((group, i) => subtaskGrid(cases, r, group, i));
  if (grids.length) cases.classList.add('grouped');
  r.cases.forEach((item, index) => {
    const notRun = item.status === 'pending' || item.status === 'skipped';
    const tone = item.status === 'AC' ? 'good' : notRun ? '' : 'bad';
    const tile = el('button', 'case ' + tone);
    tile.type = 'button';
    tile.dataset.verdict = item.status === 'pending' ? 'skipped' : item.status;
    tile.setAttribute('aria-haspopup', 'dialog');
    tile.setAttribute('aria-label', ui('测试点 #', 'Test case #') + (index + 1) + ' · ' + (verdicts[item.status] ?? item.status));
    tile.append(el('span', 'case-top', '#' + (index + 1)), el('span', 'case-code', notRun ? verdicts[item.status] : item.status));
    tile.append(el('span', 'case-usage', Number.isFinite(item.timeMs) ? Math.round(item.timeMs) + 'ms/' + size(item.memoryBytes) : '—'));
    tile.onclick = () => {
      if (action === 'route') return;
      schedule('case', () => {
        if (!evaluation.hidden) showCase(item, index + 1);
      }, navigationDelay);
    };
    (grids[item.subtask - 1] || cases).append(tile);
  });
  evaluation.append(r.cases.length ? cases : el('p', 'guest-empty', ui('没有测试点记录。', 'No test results available.')));
  const side = el('aside', 'aside-card detail-side');
  const owner = link('', '#records', 'record-owner');
  owner.append(profile.querySelector('.oj-profile').cloneNode(true));
  const status = el('strong', 'record-status ' + recordTone(r), verdicts[r.status] ?? r.status);
  const title = p.label + ' ' + p.title;
  side.append(owner, fields([[ui('所属题目', 'Problem'), p.retired ? title : link(title, '#' + p.label)], [ui('评测状态', 'Verdict'), status],
    [ui('评测分数', 'Score'), el('strong', status.className, r.score ?? '—')], [ui('提交时间', 'Submitted'), date(r.createdAt) + ui('', ' (UTC+8)')]], 'fact-list'));
  if (!p.retired) side.append(link(ui('本题提交记录', 'All submissions for this problem'), related(p), 'text-link'));
  const columns = el('div', 'columns record-columns');
  columns.append(card, side);
  const mast = el('header', 'masthead record-mast');
  const meta = el('div');
  const tabs = el('div', 'record-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', ui('记录详情', 'Submission details'));
  const panels = [evaluation, source];
  function activate(panel) {
    if (panel === source && !source.hasChildNodes()) showRecordSource(source, r.code);
    panels.forEach((target, index) => {
      const selected = target === panel;
      target.hidden = !selected;
      tabs.children[index].setAttribute('aria-selected', String(selected));
      tabs.children[index].tabIndex = selected ? 0 : -1;
    });
  }
  for (const panel of panels) {
    const tab = el('button', '', panel === evaluation ? ui('评测信息', 'Results') : ui('源代码', 'Source code'));
    tab.type = 'button';
    tab.id = panel.id + '-tab';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    tab.onclick = () => activate(panel);
    tabs.append(tab);
  }
  tabs.onkeydown = event => {
    const other = event.target === tabs.firstElementChild ? 1 : 0;
    const index = {ArrowLeft:other, ArrowRight:other, Home:0, End:1}[event.key];
    if (index === undefined) return;
    event.preventDefault();
    activate(panels[index]);
    tabs.children[index].focus();
  };
  activate(evaluation);
  meta.append(fields([
    [ui('编程语言', 'Language'), r.language], [ui('代码长度', 'Code size'), size(r.bytes)], [ui('用时', 'Time'), Number.isFinite(r.totalTimeMs) ? Math.round(r.totalTimeMs) + 'ms' : '—'], [ui('内存', 'Memory'), size(r.memoryBytes)]
  ], 'record-facts'), tabs);
  mast.append(el('h1', '', submissionTitle(r.number)), meta);
  page.replaceChildren(mast, columns);
}

function metric(icon, title, value) {
  const span = el('span', 'record-metric');
  span.title = title + ' ' + value;
  const glyph = el('i', 'record-icon ri-' + icon);
  glyph.setAttribute('aria-hidden', 'true');
  span.append(glyph, value);
  return span;
}

function recordRow(r) {
  const p = recordProblem(r);
  const href = '#record/' + r.number;
  const row = el('article', 'record-row');
  const author = link('', href, 'record-row-author');
  author.setAttribute('aria-label', ui('查看 R' + r.number + ' 评测详情', 'View submission R' + r.number));
  const byline = el('span', 'record-byline');
  const when = el('time', 'record-row-date', date(r.createdAt).slice(5));
  when.dateTime = r.createdAt;
  when.title = date(r.createdAt) + ui(' 北京时间', ' (UTC+8)');
  byline.append(profile.querySelector('.oj-profile-nameplate').cloneNode(true), when);
  author.append(profile.querySelector('img').cloneNode(true), byline);
  const result = link('', href, 'record-row-result');
  const partial = r.status === 'PARTIAL';
  const unaccepted = partial || ['WA','RE','TLE','MLE','OLE'].includes(r.status);
  result.title = 'R' + r.number + ' · ' + (partial
    ? ui('所选测试点全部通过，未评测整题', 'All selected tests passed. The full problem was not judged.')
    : (verdicts[r.status] ?? r.status));
  if (partial) result.setAttribute('aria-label', result.title + ' · ' + r.score + ui(' 分', ' points'));
  const grade = el('span', 'record-grade', r.score ?? '—');
  if (r.subtasks) grade.title = r.bundleSubtasks === false ? ui('按测试点计分', 'Scored by test case') : ui('按子任务计分', 'Scored by subtask');
  const fraction = r.maxScore ? r.score / r.maxScore : 0;
  grade.dataset.tone = fraction >= .8 ? 'high' : fraction >= .6 ? 'mid' : 'low';
  result.append(el('span', 'record-verdict ' + (unaccepted ? 'bad' : recordTone(r)),
    unaccepted ? 'Unaccepted' : (verdicts[r.status] ?? r.status)), grade);
  const question = link('', p.retired ? href : '#' + p.label, 'record-row-problem');
  question.append(el('strong', '', p.label), el('span', '', p.title));
  if (r.selectedSubtasks) question.append(el('small','record-scope',scopeLabel(r)));
  const resources = link('', href, 'record-metrics');
  const line = el('span', 'metric-line');
  line.append(metric('time', ui('用时', 'Time'), time(r.totalTimeMs)), ' / ', metric('memory', ui('内存', 'Memory'), size(r.memoryBytes)), ' / ', metric('size', ui('代码长度', 'Code size'), size(r.bytes)));
  resources.append(line, metric('code', ui('编程语言', 'Language'), r.language));
  row.append(author, result, question, resources);
  row.onclick = event => {
    if (!event.target.closest('a') && !window.getSelection()?.toString()) location.hash = href;
  };
  return row;
}

function listURL(params) { return '#records' + (params.size ? '?' + params : ''); }
function matchesProblem(p, text) {
  return [p.title, p.zhTitle, p.enTitle].some(title =>
    title && (p.label + ' ' + title).normalize('NFKC').toLowerCase().includes(text));
}
function filterForm(params, selected, problems, refresh) {
  const form = element('form','records-filter');
  form.setAttribute('role','search');
  form.setAttribute('aria-label',ui('查找评测记录', 'Search submissions'));
  const searchRow = element('div','record-filter-row');
  const problem = element('label','',ui('查找记录', 'Problem'));
  problem.htmlFor = 'record-search-input';
  const input = element('input');
  input.id = problem.htmlFor;
  input.type = 'search';
  input.placeholder = ui('题目编号或名称', 'Problem ID or title');
  input.setAttribute('aria-label',ui('题目编号或名称', 'Problem ID or title'));
  input.autocomplete = 'off';
  input.value = selected ? problemLabel(selected.id) : params.get('q') || params.get('problemId') || '';
  const choices = element('datalist');
  choices.id = 'record-problem-options';
  input.setAttribute('list',choices.id);
  input.oninput = () => {
    const text = input.value.normalize('NFKC').trim().toLowerCase();
    choices.replaceChildren();
    if (!text) return;
    for (const p of problems) {
      const id = problemLabel(p.id);
      if (matchesProblem(p, text)) {
        const option = element('option');
        option.value = id + ' ' + p.title;
        choices.append(option);
        if (choices.childElementCount === 12) break;
      }
    }
  };
  const user = element('input');
  user.type = 'text';
  user.readOnly = true;
  user.value = '275860';
  user.setAttribute('aria-label',ui('用户编号', 'User ID'));
  searchRow.append(problem,input,user,choices);
  const statusRow = element('div','record-filter-row');
  const verdict = element('label','',ui('筛选选项', 'Verdict'));
  verdict.htmlFor = 'record-status-filter';
  const select = element('select');
  select.id = verdict.htmlFor;
  select.setAttribute('aria-label',ui('评测状态', 'Verdict'));
  select.name = 'status';
  const states = [['',ui('全部状态', 'All verdicts')], ...Object.entries(verdicts).filter(([key]) => key !== 'pending' && key !== 'skipped')];
  for (const [value,text] of states) select.add(new Option(text,value));
  select.value = params.get('status') || '';
  statusRow.append(verdict,select);
  const footer = element('div','record-filter-footer');
  const count = element('span','record-result-count',ui('正在读取结果…', 'Loading results…'));
  count.setAttribute('role','status');
  const submit = element('button','primary record-search-button',ui('搜索', 'Search'));
  const searchIcon = element('i','record-search-icon');
  searchIcon.setAttribute('aria-hidden','true');
  submit.prepend(searchIcon);
  submit.type = 'submit';
  form.onsubmit = event => {
    event.preventDefault();
    const next = new URLSearchParams();
    const text = input.value.trim();
    const exact = problems.find(p => {
      const id = problemLabel(p.id).toLowerCase();
      return text.toLowerCase() === id || text === id.slice(1) || text.toLowerCase() === id + ' ' + p.title.toLocaleLowerCase();
    });
    if (exact) next.set('problemId',problemLabel(exact.id));
    else if (text) next.set('q',text);
    if (select.value) next.set('status',select.value);
    const target = listURL(next);
    if (target === location.hash) refresh();
    else location.hash = target;
  };
  select.onchange = () => form.requestSubmit();
  footer.append(count);
  if (params.has('q') || params.has('problemId') || params.has('status')) footer.append(link(ui('清除筛选', 'Clear filters'),'#records','clear-record-filter'));
  footer.append(submit);
  form.append(searchRow,statusRow,footer);
  return {form,count};
}
function showRecords(params) {
  const token = params.get('problemId');
  const selected = problemsById.get(token) || problemsByLabel.get(token?.toUpperCase());
  const keyword = (params.get('q') || '').normalize('NFKC').trim().toLowerCase();
  const data = snapshot.records.filter(r => {
    const p = recordProblem(r);
    return (!token || r.problemId === selected?.id) && (!params.get('status') || params.get('status') === r.status) &&
      matchesProblem(p, keyword);
  });
  const {form, count} = filterForm(params, selected, snapshot.problems, route);
  count.textContent = ui('共计 ' + data.length + ' 条结果', data.length + (data.length === 1 ? ' result' : ' results'));
  const sheet = el('div', 'records-table-wrap record-sheet');
  const stream = el('div', 'record-stream');
  const pages = Math.max(1, Math.ceil(data.length / pageSize));
  const current = Math.min(pages, Math.max(1, Math.trunc(Number(params.get('page'))) || 1));
  for (const record of data.slice((current-1)*pageSize, current*pageSize)) stream.append(recordRow(record));
  if (!data.length) stream.append(el('p','list-empty',params.size ? ui('没有符合条件的提交记录。', 'No submissions match these filters.') : ui('还没有提交记录。', 'No submissions yet.')));
  const pager = el('nav','records-pages');
  renderRecordPager(pager,current,data.length ? pages : 0,params);
  sheet.append(stream,pager);
  byId('records-page').replaceChildren(form,sheet);
}

function showSolution(p) {
  byId('solution-title').textContent = p.label + ' ' + p.title + ui(' 题解', ' · Solution');
  byId('solution-back').href = problemHref(p.id);
  const review = p.solved && p.review?.markdown?.trim();
  const empty = p.solved ? ui('本题已通过，复盘后会在这里发布题解。', 'Solved. The solution will be published after review.') : ui('通过本题并完成复盘后，可在这里查看题解。', 'The solution will appear here once this problem is solved and reviewed.');
  const body = byId('solution-body');
  if (!englishUI || !review || p.review.edited) {
    body.replaceChildren(review ? markdown(review) : el('p','solution-empty',empty));
    return;
  }
  const notice = el('p','translation-note',
    'These notes were translated automatically. Some technical terms may be inaccurate. Switch to Chinese to check the original.');
  if (!p.review.guide) {
    body.replaceChildren(notice, markdown(review));
    return;
  }
  const notes = el('details', 'translation-details');
  notes.append(el('summary', '', 'Full walkthrough · machine translation'), notice);
  notes.addEventListener('toggle', () => {
    if (notes.open && !notes.querySelector('.prose')) notes.append(markdown(review));
  });
  body.replaceChildren(markdown(p.review.guide), notes);
}

function breadcrumbs(parts) {
  const nav = byId('breadcrumbs');
  nav.replaceChildren();
  for (const [text, href] of parts) {
    if (nav.childElementCount) nav.append(el('span', 'separator', '/'));
    const crumb = href ? link(text,href) : el('span','',text);
    if (!href) crumb.setAttribute('aria-current','page');
    nav.append(crumb);
  }
}

function schedule(kind, work, delay) {
  const stamp = ++generation;
  const requestedHash = location.hash;
  clearTimeout(delayTimer);
  action = kind;
  workbench.setAttribute('aria-busy','true');
  const commit = async () => {
    if (stamp !== generation || location.hash !== requestedHash) return;
    try { await work(stamp); }
    finally {
      if (stamp === generation) {
        workbench.removeAttribute('aria-busy');
        action = null;
      }
    }
  };
  if (delay && !reducedMotion.matches) delayTimer = setTimeout(commit,delay);
  else commit();
}

async function renderRoute(hash, stamp) {
  const [path, search] = hash.slice(1).split('?');
  const params = new URLSearchParams(search);
  const [name, subpage, ...extra] = (path || 'home').split('/');
  const p = problemsByLabel.get(name.toUpperCase()) || problemsById.get(name);
  const record = name === 'record' && /^\d+$/.test(subpage) ? recordsByNumber.get(Number(subpage)) : null;
  let dest, title, crumbs, active;
  if (p && (!subpage || subpage === 'solution') && !extra.length) {
    active = 'library';
    dest = subpage === 'solution' ? 'solution-page' : 'practice';
    crumbs = [[ui('题目列表', 'Problems'),'#library'],[p.label,subpage ? problemHref(p.id) : '']];
    if (subpage) {
      title = p.label + ' ' + p.title + ui(' 题解', ' · Solution');
      crumbs.push([ui('题解', 'Solution')]);
      showSolution(p);
    } else {
      renderProblem(p);
      title = p.title;
      byId('tab-statement').href = problemHref(p.id);
      byId('history-button').href = related(p);
      byId('show-review').href = problemHref(p.id) + '/solution';
    }
  } else if (name === 'articles' && !extra.length) {
    active = 'articles';
    try {
      const articles = await OJArticles.load(subpage);
      if (generation !== stamp || hash !== location.hash) return;
      title = OJArticles.render(byId('articles-page'), articles, subpage);
      dest = 'articles-page';
      crumbs = subpage ? [[ui('文章广场', 'Articles'),'#articles'],[title]] : [[title]];
    } catch (error) {
      if (generation !== stamp || hash !== location.hash) return;
      title = error.message || ui('暂时无法读取文章', 'Could not load this article.');
      crumbs = [[ui('文章广场', 'Articles'),'#articles'],[title]];
      notice.className = 'main-card guest-err';
      notice.replaceChildren(el('h1','',title),link(ui('返回文章广场', 'Back to articles'),'#articles'));
    }
  } else if (record && !extra.length) {
    active = 'records';
    dest = 'record-page';
    title = submissionTitle(record.number);
    crumbs = [[ui('评测记录', 'Submissions'),'#records'],['R' + record.number]];
    showRecord(byId(dest),record);
  } else if (!subpage && !extra.length && ['records','library','home'].includes(name)) {
    active = name;
    dest = name + '-page';
    title = {records:ui('评测记录', 'Submissions'),library:ui('题目列表', 'Problems'),home:ui('首页', 'Home')}[name];
    crumbs = [[title]];
    if (name === 'library') renderLibraryPage();
    if (name === 'records') showRecords(params);
  } else {
    title = ui('找不到页面', 'Page not found');
    crumbs = [[title]];
    notice.className = 'main-card guest-err';
    notice.replaceChildren(el('h1','',ui('找不到这个页面', 'Page not found')),link(ui('返回题库', 'Back to problems'),'#library'));
  }
  notice.hidden = Boolean(dest);
  for (const page of document.querySelectorAll('#workbench > section')) page.hidden = page.id !== dest;
  for (const item of document.querySelectorAll('.rail a')) {
    if (item.hash === '#' + active) item.setAttribute('aria-current','page');
    else item.removeAttribute('aria-current');
  }
  breadcrumbs(crumbs);
  document.title = title + ' · ___A__OI';
  window.scrollTo(0,0);
}

function route() {
  const hash = location.hash;
  const dwell = hasRouted || (hash && hash !== '#home') ? navigationDelay : 0;
  hasRouted = true;
  OJArticles.dispose();
  if (caseDialog.open) caseDialog.close();
  byId('personal-menu').open = false;
  schedule('route', stamp => renderRoute(hash, stamp), dwell);
}

caseDialog.addEventListener('click', event => {
  if (event.target !== caseDialog) return;
  const rect = caseDialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX >= rect.right || event.clientY < rect.top || event.clientY >= rect.bottom) caseDialog.close();
});
async function start() {
  setupLanguage();
  let localizing = false;
  try {
    const response = await fetch('./snapshot.json', {credentials: 'omit', cache: 'no-cache'});
    if (!response.ok) throw new Error('snapshot');
    const data = await response.json();
    localizing = englishUI;
    snapshot = await window.visitorI18n.localize(data);
    localizing = false;
    problemsById = new Map(snapshot.problems.map(p => [p.id, p]));
    problemsByLabel = new Map(snapshot.problems.map(p => [p.label.toUpperCase(), p]));
    recordsByNumber = new Map(snapshot.records.map(r => [r.number, r]));
    model.problems = snapshot.problems;
    byId('personal-menu').querySelector('.account-title').append(profile.querySelector('.oj-profile-nameplate').cloneNode(true));
    window.addEventListener('hashchange', route);
    route();
  } catch {
    notice.hidden = false;
    notice.className = 'main-card guest-err';
    const message = localizing
      ? 'Could not load the English version. Try again or switch to Chinese.'
      : ui('暂时无法读取题库', 'Could not load the problems.');
    notice.replaceChildren(el('h1', '', message), link(ui('重新加载', 'Reload'), location.href));
    notice.querySelector('a').onclick = event => { event.preventDefault(); location.reload(); };
  }
}

start();
