// Shared preview parts: rich-text segments, painting with textContent, and per-page refresh.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../static/js/preview-kit.js'), 'utf8');
const plainObject = value => JSON.parse(JSON.stringify(value));

// A recording element: enough DOM for the kit, and it throws if anything writes innerHTML.
function fakeNode(tag = 'div') {
    return {
        tag, className: '', textContent: '', hidden: false, children: [], attrs: {}, listeners: {},
        append(...nodes) { this.children.push(...nodes); },
        replaceChildren(...nodes) { this.children = nodes; },
        setAttribute(name, value) { this.attrs[name] = value; },
        addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
        set innerHTML(_value) { throw new Error('innerHTML is not allowed in previews'); },
    };
}
const flat = node => [node, ...(node.children || []).flatMap(flat)];
const texts = node => flat(node).map(n => n.textContent).filter(Boolean);

function load(nodes = {}) {
    const handlers = {};
    const document = {
        addEventListener: (type, fn) => { (handlers[type] ||= []).push(fn); },
        getElementById: id => nodes[id] || null,
        createElement: fakeNode,
    };
    const ctx = vm.createContext({document, console: {error() {}}, MutationObserver: class { observe() {} }});
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    return {kit: ctx.PreviewKit, handlers, nodes};
}

test('segments split bold, code, spoiler and placeholders', () => {
    const {kit} = load();
    const parts = plainObject(kit.segments('🎉 恭喜 **{member}**！`{a}` ||{w}||', {member: kit.mention('@sk8_kitty'), a: 'x', w: 'y'}));
    assert.deepEqual(parts.filter(p => p.mention), [{text: '@sk8_kitty', bold: true, mention: true}]);
    assert.deepEqual(parts.find(p => p.code), {text: 'x', code: true});
    assert.deepEqual(parts.find(p => p.spoiler), {text: 'y', spoiler: true});
    assert.equal(kit.plain(parts), '🎉 恭喜 @sk8_kitty！x y');
});

test('values are never parsed as markup', () => {
    const {kit} = load();
    for (const raw of ['**粗**', '`码`', '{member}', '<img src=x>', '||藏||'])
        assert.deepEqual(plainObject(kit.segments('抽奖：{prize}', {prize: raw, member: 'nope'})), [{text: '抽奖：'}, {text: raw}]);
});

test('a missing value leaves the placeholder visible', () => {
    const {kit} = load();
    assert.equal(kit.plain(kit.segments('{a}{b}', {a: '1'})), '1{b}');
});

test('picked ignores the placeholder option', () => {
    const select = (value, text) => ({value, selectedOptions: [{textContent: text}]});
    const {kit} = load({none: select('0', '未设置'), channel: select('42', '# 公告'), role: select('7', '@ 管理'), blank: select('', '请选择频道')});
    assert.equal(kit.picked('none'), null);
    assert.equal(kit.picked('blank'), null);
    assert.equal(kit.picked('channel'), '公告');
    assert.equal(kit.picked('role'), '管理');
    assert.equal(kit.picked('gone'), null);
});

test('number treats empty and junk as zero', () => {
    const {kit} = load({empty: {value: ''}, junk: {value: 'abc'}, seven: {value: '7'}});
    assert.equal(kit.number('empty'), 0);
    assert.equal(kit.number('junk'), 0);
    assert.equal(kit.number('seven'), 7);
    assert.equal(kit.number('gone'), 0);
});

test('a failing page does not stop the others', () => {
    const nodes = {'a-preview': fakeNode(), 'a-preview-content': fakeNode(), 'b-preview': fakeNode(), 'b-preview-content': fakeNode()};
    const {kit} = load(nodes);
    kit.register('a', {read: () => ({}), model: () => { throw new Error('boom'); }});
    kit.register('b', {read: () => ({}), model: () => [{type: 'note', text: '好'}]});
    kit.register('c', {read: () => ({}), model: () => [{type: 'note', text: '没有容器'}]});
    assert.doesNotThrow(() => kit.refreshAll());
    assert.deepEqual(texts(nodes['b-preview-content']), ['好']);
    assert.deepEqual(nodes['a-preview-content'].children, []);
});

test('a null model hides the pane and a later model shows it again', () => {
    const nodes = {'a-preview': fakeNode(), 'a-preview-content': fakeNode()};
    const {kit} = load(nodes);
    let blocks = null;
    kit.register('a', {read: () => ({}), model: () => blocks});
    kit.refresh('a');
    assert.equal(nodes['a-preview'].hidden, true);
    blocks = [{type: 'channel', name: '公告'}];
    kit.refresh('a');
    assert.equal(nodes['a-preview'].hidden, false);
    assert.deepEqual(texts(nodes['a-preview-content']), ['# 公告']);
});

test('the model receives what read returned', () => {
    const nodes = {'a-preview': fakeNode(), 'a-preview-content': fakeNode()};
    const {kit} = load(nodes);
    kit.register('a', {read: () => ({word: '茶'}), model: state => [{type: 'note', text: state.word}]});
    kit.refresh('a');
    assert.deepEqual(texts(nodes['a-preview-content']), ['茶']);
    assert.equal(typeof kit.models.a, 'function');
});

test('paint draws messages, embeds and notes with textContent only', () => {
    const {kit} = load();
    const target = fakeNode();
    kit.paint(target, [
        {type: 'note', text: '说明', tone: 'warn'},
        {type: 'channel', name: '成员发言的频道', generic: true},
        {type: 'chat', messages: [
            {from: 'member', who: 'reaper', text: '<img src=x onerror=alert(1)>', deleted: true},
            {from: 'bot', text: kit.segments('**{m}** 好', {m: kit.mention('@a')}), button: '🎉 参加抽奖!', embeds: [
                {kind: 'warning', author: '系统日志', title: '标题', description: kit.segments('正文'), footer: '页脚',
                    fields: [{name: '成员', value: kit.segments('{m}', {m: kit.mention('@b')}), inline: true}, {name: '原因', value: kit.segments('刷屏'), inline: false}]},
                {kind: 'info', title: '占位', titleMuted: true},
            ]},
        ]},
    ]);
    const all = flat(target), classes = all.map(n => n.className).join(' | ');
    assert.ok(texts(target).includes('<img src=x onerror=alert(1)>'));
    assert.ok(texts(target).includes('tiny_reaper'));
    assert.ok(texts(target).includes('成员发言的频道'));
    for (const cls of ['preview-note preview-note--warn', 'preview-channel', 'discord-preview', 'preview-msg preview-msg--deleted', 'preview-embed preview-embed--warning',
        'preview-embed-author', 'preview-field preview-field--wide', 'preview-footer', 'preview-button', 'preview-title preview-muted'])
        assert.ok(classes.includes(cls), cls);
    assert.equal(all.some(n => n.className === 'preview-embed preview-embed--info'), false);
    const mention = all.find(n => n.className === 'preview-mention' && n.textContent === '@a');
    assert.equal(mention.tag, 'strong');
    assert.ok(all.some(n => n.className === 'sr-only'));
    assert.equal(all.filter(n => n.tag === 'img').every(n => n.alt === ''), true);
});

// The column is 320px wide: a side-by-side field with a long value would break mid-word, so it takes the row.
test('a long value gives an inline field the whole row', () => {
    const {kit} = load();
    const target = fakeNode();
    const value = text => [{text}];
    kit.paint(target, [{type: 'chat', messages: [{from: 'bot', embeds: [{kind: 'info', fields: [
        {name: '成员', value: [{text: '@tiny_reaper', mention: true}, {text: '（123456789012345678）'}], inline: true},
        {name: '管理员', value: value('@rainy_ame'), inline: true},
        {name: '结束时间', value: value('1天后（2026年11月28日 15:52）'), inline: true},
        {name: '中奖人数', value: value('2 人'), inline: true},
        {name: '短', value: value('a'.repeat(16)), inline: true},
    ]}]}]}]);
    const fields = flat(target).filter(n => n.className.startsWith('preview-field') && n.children.length === 2 && n.children[0].className === 'preview-field-name');
    assert.deepEqual(fields.map(n => [n.children[0].textContent, n.className]), [
        ['成员', 'preview-field preview-field--wide'], ['管理员', 'preview-field'], ['结束时间', 'preview-field preview-field--wide'],
        ['中奖人数', 'preview-field'], ['短', 'preview-field'],
    ]);
});

test('typing, tag changes, tab switches and page shows refresh that page only', () => {
    const root = fakeNode(), tags = fakeNode(), observed = [];
    const nodes = {'pg-a': root, 'a-tags': tags, 'a-preview': fakeNode(), 'a-preview-content': fakeNode()};
    const handlers = {};
    const document = {addEventListener: (type, fn) => { (handlers[type] ||= []).push(fn); }, getElementById: id => nodes[id] || null, createElement: fakeNode};
    const ctx = vm.createContext({document, console: {error() {}}, MutationObserver: class { constructor(fn) { this.fn = fn; } observe(node) { observed.push([node, this.fn]); } }});
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    let runs = 0;
    ctx.PreviewKit.register('a', {read: () => ({}), model: () => { runs++; return []; }, watch: ['a-tags', 'missing']});
    handlers.DOMContentLoaded.forEach(fn => fn());
    assert.equal(runs, 1);
    runs = 0;
    root.listeners.input[0](); root.listeners.change[0]();
    assert.equal(runs, 2);
    assert.equal(observed.length, 1); observed[0][1]();
    assert.equal(runs, 3);
    handlers['console:tab'][0]({detail: {slug: 'a', tab: 'x'}});
    handlers['console:page'][0]({detail: {slug: 'a'}});
    handlers['console:tab'][0]({detail: {slug: 'other', tab: 'x'}});
    assert.equal(runs, 5);
});

// "Discard changes" puts values back without input events; the draft system announces it instead.
test('a draft change redraws the page on screen', () => {
    const nodes = {'a-preview': fakeNode(), 'a-preview-content': fakeNode(), 'b-preview': fakeNode(), 'b-preview-content': fakeNode()};
    const handlers = {};
    let active = {dataset: {slug: 'a'}};
    const document = {addEventListener: (type, fn) => { (handlers[type] ||= []).push(fn); }, getElementById: id => nodes[id] || null, createElement: fakeNode,
        querySelector: selector => selector === '.page.is-active' ? active : null};
    const ctx = vm.createContext({document, console: {error() {}}, MutationObserver: class { observe() {} }});
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    const runs = {a: 0, b: 0};
    for (const slug of ['a', 'b']) ctx.PreviewKit.register(slug, {read: () => ({}), model: () => { runs[slug]++; return []; }});
    handlers['dashboard:drafts-changed'][0]();
    assert.deepEqual(runs, {a: 1, b: 0});
    active = null;
    assert.doesNotThrow(() => handlers['dashboard:drafts-changed'][0]());
    assert.deepEqual(runs, {a: 1, b: 0});
});

test('kit source has no innerHTML and no fetch', () => {
    assert.equal(source.includes('innerHTML'), false);
    assert.equal(source.includes('fetch('), false);
});

/* ── Review follow-ups ── */
test('a spoiler is announced to screen readers before its hidden text', () => {
    const {kit} = load();
    const target = fakeNode();
    kit.paint(target, [{type: 'chat', messages: [{from: 'bot', embeds: [{kind: 'warning', fields: [
        {name: '触发词', value: kit.segments('||{word}||', {word: '笨蛋'}), inline: true},
    ]}]}]}]);
    const value = flat(target).find(n => n.className === 'preview-field-value');
    assert.deepEqual(value.children.map(n => [n.className, n.textContent]), [['sr-only', 'preview.note.spoiler'], ['preview-spoiler', '笨蛋']]);
});

// With the console present, a page's preview waits until its settings have been read: defaults are not the server's settings.
test('a preview stays hidden until its page has loaded', () => {
    const nodes = {'a-preview': fakeNode(), 'a-preview-content': fakeNode(), 'b-preview': fakeNode(), 'b-preview-content': fakeNode()};
    const handlers = {};
    const document = {addEventListener: (type, fn) => { (handlers[type] ||= []).push(fn); }, getElementById: id => nodes[id] || null, createElement: fakeNode, querySelector: () => null};
    const ctx = vm.createContext({document, console: {error() {}}, MutationObserver: class { observe() {} }, Console: {tr: key => key}});
    ctx.window = ctx;
    vm.runInContext(source, ctx);
    for (const slug of ['a', 'b']) ctx.PreviewKit.register(slug, {read: () => ({}), model: () => [{type: 'note', text: slug}]});
    handlers.DOMContentLoaded.forEach(fn => fn());
    ctx.PreviewKit.refresh('a');
    assert.equal(nodes['a-preview'].hidden, true);
    assert.deepEqual(nodes['a-preview-content'].children, []);
    handlers['console:loaded'][0]({detail: {slug: 'a'}});
    assert.equal(nodes['a-preview'].hidden, false);
    assert.deepEqual(texts(nodes['a-preview-content']), ['a']);
    assert.equal(nodes['b-preview'].hidden, true);
    ctx.PreviewKit.refreshAll();
    assert.deepEqual(nodes['b-preview-content'].children, []);
});

test('typing on the welcome page leaves the other previews alone', () => {
    const made = {}, handlers = {};
    const node = id => (made[id] ||= Object.assign(fakeNode(), {id, value: '', checked: false, dataset: {}, querySelector: () => fakeNode(), querySelectorAll: () => [], after() {}, focus() {}}));
    let all = 0;
    const document = {addEventListener: (type, fn) => { (handlers[type] ||= []).push(fn); }, getElementById: node, createElement: fakeNode, querySelectorAll: () => [], body: {dataset: {currentGuild: '茶话会'}}};
    const ctx = vm.createContext({document, MutationObserver: class { observe() {} }, PreviewKit: {refreshAll() { all++; }}, Event: class {}, Console: {}, DashboardUI: {}});
    ctx.window = ctx;
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../static/js/message-preview.js'), 'utf8'), ctx);
    handlers.DOMContentLoaded.forEach(fn => fn());
    const before = all;
    made['pg-welcome'].listeners.input.forEach(fn => fn());
    made['pg-roles'].listeners.change.forEach(fn => fn());
    assert.equal(all, before);
    ctx.DashboardPreview.refresh();
    assert.equal(all, before + 1);
});
