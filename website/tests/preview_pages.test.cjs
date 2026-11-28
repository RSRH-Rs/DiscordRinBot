// Page previews: each page's pure model(state, t), run with the real Chinese strings and no DOM.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '../static/js/', name), 'utf8');
const flatten = (node, prefix = '') => Object.entries(node).reduce((out, [k, v]) =>
    Object.assign(out, typeof v === 'object' ? flatten(v, prefix + k + '.') : {[prefix + k]: v}), {});
const strings = flatten(JSON.parse(fs.readFileSync(path.join(__dirname, '../i18n/zh.json'), 'utf8')));
const contract = JSON.parse(fs.readFileSync(path.join(__dirname, '../../tests/preview_contract.json'), 'utf8'));
const t = (key, vars = {}) => (strings[key] ?? key).replace(/\{(\w+)\}/g, (whole, name) => (name in vars ? String(vars[name]) : whole));
const FILES = ['giveaway', 'moderation', 'automod', 'leveling', 'logs'].filter(name => fs.existsSync(path.join(__dirname, '../static/js/previews', name + '.js')));

const ctx = vm.createContext({document: {addEventListener() {}, getElementById: () => null, querySelector: () => null}, console, Intl, Date, MutationObserver: class { observe() {} }});
ctx.window = ctx;
vm.runInContext(read('preview-kit.js'), ctx);
for (const name of FILES) vm.runInContext(read('previews/' + name + '.js'), ctx);
const kit = ctx.PreviewKit;
const run = (slug, state) => JSON.parse(JSON.stringify(kit.models[slug](state, t)));

// Reading helpers over the plain block list.
const text = parts => parts.map(p => p.text).join('');
const notes = blocks => blocks.filter(b => b.type === 'note').map(b => b.text);
const chats = blocks => blocks.filter(b => b.type === 'chat');
const embeds = blocks => chats(blocks).flatMap(c => c.messages).flatMap(m => m.embeds || []);
const field = (embed, name) => embed.fields.find(f => f.name === name);
const everything = blocks => JSON.stringify(blocks);

test('preview scripts never write innerHTML or send requests', () => {
    for (const name of FILES) {
        const source = read('previews/' + name + '.js');
        assert.equal(source.includes('innerHTML'), false, name);
        assert.equal(source.includes('fetch('), false, name);
        assert.equal(/[一-鿿]/.test(source.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')), false, name + ' hard-codes Chinese');
    }
});

/* ── Giveaway ── */
const NOW = Date.UTC(2026, 10, 27, 4, 0, 0);
const giveaway = (over = {}) => run('giveaway', {prize: '夜跑耳机', winners: 2, channel: '活动', role: null, end: NOW + 86400000, now: NOW, host: 'Jack', ...over});

test('giveaway: default form shows the running embed', () => {
    const blocks = giveaway();
    assert.deepEqual(blocks[0], {type: 'channel', name: '活动'});
    assert.deepEqual(notes(blocks), []);
    const message = chats(blocks)[0].messages[0], embed = message.embeds[0];
    assert.equal(message.from, 'bot');
    assert.equal(embed.kind, 'info');
    assert.equal(embed.title, '抽奖：夜跑耳机');
    assert.equal(embed.titleMuted, undefined);
    assert.deepEqual(embed.fields.map(f => [f.name, f.inline]), [['中奖人数', true], ['结束时间', true], ['发起人', true]]);
    assert.equal(text(field(embed, '中奖人数').value), '2 人');
    assert.match(text(field(embed, '结束时间').value), /^1天后（2026年11月2[78]日 \d{1,2}:\d{2}）$/);
    assert.deepEqual(field(embed, '发起人').value, [{text: '@Jack', mention: true}]);
    assert.equal(embed.footer, '点下方按钮参加');
    assert.equal(message.button, '🎉 参加抽奖!');
});

test('giveaway: a role adds the requirement field', () => {
    const embed = embeds(giveaway({role: 'VIP'}))[0];
    assert.equal(embed.fields.length, 4);
    assert.deepEqual(field(embed, '参加条件').value, [{text: '需要 '}, {text: '@VIP', mention: true}]);
});

test('giveaway: empty prize shows a muted placeholder', () => {
    const embed = embeds(giveaway({prize: ''}))[0];
    assert.equal(embed.title, '抽奖：奖品名称');
    assert.equal(embed.titleMuted, true);
});

test('giveaway: the prize is shown as typed', () => {
    assert.equal(embeds(giveaway({prize: '**{prize}** <b>'}))[0].title, '抽奖：**{prize}** <b>');
});

test('giveaway: no channel says so', () => {
    const blocks = giveaway({channel: null});
    assert.deepEqual(blocks[0], {type: 'note', text: '还没选频道。'});
    assert.equal(chats(blocks).length, 1);
});

test('giveaway: missing or past end shows a dash and a note', () => {
    for (const end of [null, NOW - 1000, NaN]) {
        const blocks = giveaway({end});
        assert.equal(text(field(embeds(blocks)[0], '结束时间').value), '—');
        assert.deepEqual(notes(blocks), ['结束时间还没填，或者已经过了。']);
    }
});

// Creating a giveaway is refused outside 1 to 20 winners, so the preview shows the number as typed and says so.
test('giveaway: a winner count the site would refuse is shown with a warning', () => {
    const BAD = '中奖人数要在 1 到 20 之间，照这样建不了抽奖。';
    const warned = blocks => blocks.filter(b => b.type === 'note' && b.tone === 'warn').map(b => b.text);
    for (const [winners, shown] of [[0, '0 人'], [NaN, '0 人'], [-3, '0 人'], [25, '25 人']]) {
        const blocks = giveaway({winners});
        assert.equal(text(field(embeds(blocks)[0], '中奖人数').value), shown);
        assert.deepEqual(warned(blocks), [BAD]);
    }
    for (const winners of [1, 20]) assert.deepEqual(warned(giveaway({winners})), []);
});

test('giveaway: no known host leaves the field out, as the bot does', () => {
    assert.deepEqual(embeds(giveaway({host: ''}))[0].fields.map(f => f.name), ['中奖人数', '结束时间']);
});

test('giveaway: relative picks the largest unit', () => {
    const {relative} = kit.models.giveaway;
    assert.equal(relative(3600000), '1小时后');
    assert.equal(relative(7 * 86400000), '7天后');
    assert.equal(relative(90000), '2分钟后');
    assert.equal(relative(40 * 86400000), '1个月后');
});

// The end-time box only keeps minutes, so "in a day" arrives up to a minute short; Discord still says one day.
test('giveaway: a preset that lost its seconds keeps its round wording', () => {
    const {relative} = kit.models.giveaway;
    assert.equal(relative(86400000 - 59000), '1天后');
    assert.equal(relative(3600000 - 59000), '1小时后');
    assert.equal(relative(7 * 86400000 - 59000), '7天后');
    assert.equal(relative(21 * 3600000), '21小时后');
});

/* ── Moderation ── */
const moderation = (over = {}) => run('moderation', {log: null, mute: 3, duration: 600, kick: 0, ban: 0, ...over});
const botTexts = blocks => chats(blocks).flatMap(c => c.messages).filter(m => m.from === 'bot' && m.text).map(m => text(m.text));

test('moderation: outcome follows the shared case table', () => {
    const {outcome} = kit.models.moderation;
    for (const c of contract.warn_cases) assert.equal(outcome(c.n, c), c.expect, JSON.stringify(c));
});

test('moderation: ladder shows the first time each outcome happens', () => {
    const ladder = limits => JSON.parse(JSON.stringify(kit.models.moderation.ladder(limits)));
    assert.deepEqual(ladder({mute: 3, kick: 5, ban: 0}), {steps: [{n: 3, outcome: 'mute'}, {n: 5, outcome: 'kick'}], repeatMute: false, unreachable: []});
    assert.deepEqual(ladder({mute: 3, kick: 0, ban: 0}), {steps: [{n: 3, outcome: 'mute'}], repeatMute: true, unreachable: []});
    assert.deepEqual(ladder({mute: 3, kick: 3, ban: 0}), {steps: [{n: 3, outcome: 'kick'}], repeatMute: false, unreachable: ['mute']});
    assert.deepEqual(ladder({mute: 0, kick: 5, ban: 5}), {steps: [{n: 5, outcome: 'ban'}], repeatMute: false, unreachable: ['kick']});
    assert.deepEqual(ladder({mute: 0, kick: 0, ban: 0}), {steps: [{n: 1, outcome: null}], repeatMute: false, unreachable: []});
    assert.deepEqual(ladder({mute: 2, kick: 5, ban: 7}).steps, [{n: 2, outcome: 'mute'}, {n: 5, outcome: 'kick'}, {n: 7, outcome: 'ban'}]);
    assert.equal(ladder({mute: 4, kick: 0, ban: 6}).repeatMute, false);
    assert.equal(ladder({mute: 50, kick: 0, ban: 0}).repeatMute, true);
});

test('moderation: default settings', () => {
    const blocks = moderation();
    assert.deepEqual(botTexts(blocks), ['⚠️ tiny_reaper 已被警告。(第 3 次 | 案件 #12)\n📝 原因: 刷屏\n🔇 @tiny_reaper 的警告数已达 3 次，已自动禁言 10分钟。']);
    const parts = chats(blocks)[0].messages[0].text;
    assert.deepEqual(parts.find(p => p.text === 'tiny_reaper'), {text: 'tiny_reaper', bold: true});
    assert.deepEqual(parts.find(p => p.text === '@tiny_reaper'), {text: '@tiny_reaper', mention: true});
    assert.deepEqual(notes(blocks), ['第 3 次警告', '之后每满 3 次再禁言一次。', '没有设置日志频道，处罚不会发到频道里。']);
    assert.equal(embeds(blocks).length, 0);
});

test('moderation: one section per outcome, in the order they happen', () => {
    const blocks = moderation({kick: 5, ban: 7});
    assert.deepEqual(notes(blocks).slice(0, 3), ['第 3 次警告', '第 5 次警告', '第 7 次警告']);
    const lines = botTexts(blocks).map(s => s.split('\n')[2]);
    assert.deepEqual(lines, ['🔇 @tiny_reaper 的警告数已达 3 次，已自动禁言 10分钟。', '👢 @tiny_reaper 的警告数已达 5 次，已自动踢出。', '🔨 @tiny_reaper 的警告数已达 7 次，已自动封禁。']);
    assert.equal(notes(blocks).includes('之后每满 3 次再禁言一次。'), false);
});

test('moderation: a setting that can never happen is pointed out', () => {
    const warned = blocks => blocks.filter(b => b.type === 'note' && b.tone === 'warn').map(b => b.text);
    assert.deepEqual(warned(moderation({kick: 3})), ['按现在的次数，自动禁言不会发生：踢出或封禁会先轮到。']);
    assert.deepEqual(warned(moderation({mute: 0, kick: 5, ban: 5})), ['按现在的次数，自动踢出不会发生：封禁会先轮到。']);
    assert.deepEqual(warned(moderation()), []);
});

test('moderation: a log channel adds the case embed and the auto case', () => {
    const blocks = moderation({log: '管理日志'});
    assert.deepEqual(blocks.filter(b => b.type === 'channel'), [{type: 'channel', name: '管理日志'}]);
    assert.equal(notes(blocks).includes('没有设置日志频道，处罚不会发到频道里。'), false);
    const [warn, auto] = embeds(blocks);
    assert.equal(warn.kind, 'warning');
    assert.equal(warn.title, '案件 #12：警告');
    assert.deepEqual(warn.fields.map(f => [f.name, text(f.value), f.inline]), [['成员', '@tiny_reaper（123456789012345678）', true], ['管理员', '@rainy_ame', true], ['原因', '刷屏', false]]);
    assert.equal(auto.kind, 'warning');
    assert.equal(auto.title, '案件 #13：禁言');
    assert.deepEqual(auto.fields.map(f => [f.name, text(f.value), f.inline]), [['成员', '@tiny_reaper（123456789012345678）', true], ['管理员', '@小凛 Rin', true], ['时长', '10分钟', true], ['原因', '警告数达到阈值自动禁言 (3次警告)', false]]);
});

test('moderation: kinds follow the contract table', () => {
    for (const [limits, action, title, reason] of [[{mute: 0, kick: 2}, 'kick', '案件 #13：踢出', '警告数达到阈值自动踢出 (2次警告)'], [{mute: 0, ban: 4}, 'ban', '案件 #13：封禁', '警告数达到阈值自动封禁 (4次警告)']]) {
        const [warn, auto] = embeds(moderation({log: '日志', ...limits}));
        assert.equal(warn.kind, contract.kinds['moderation.warn']);
        assert.equal(auto.kind, contract.kinds['moderation.' + action]);
        assert.equal(auto.title, title);
        assert.deepEqual(auto.fields.map(f => f.name), ['成员', '管理员', '原因']);
        assert.equal(text(field(auto, '原因').value), reason);
    }
    assert.equal(embeds(moderation({log: '日志'}))[1].kind, contract.kinds['moderation.mute']);
});

test('moderation: all zero only records', () => {
    const blocks = moderation({mute: 0, log: '日志'});
    assert.deepEqual(botTexts(blocks), ['⚠️ tiny_reaper 已被警告。(第 1 次 | 案件 #12)\n📝 原因: 刷屏']);
    assert.deepEqual(notes(blocks), ['第 1 次警告', '没有设置自动处理，只记录警告。']);
    assert.equal(embeds(blocks).length, 1);
});

test('moderation: empty thresholds count as zero', () => {
    for (const junk of [NaN, -2, undefined, null]) {
        const blocks = moderation({mute: junk, kick: junk, ban: junk, duration: junk});
        assert.equal(everything(blocks).includes('NaN'), false);
        assert.deepEqual(notes(blocks).slice(0, 2), ['第 1 次警告', '没有设置自动处理，只记录警告。']);
    }
    assert.equal(everything(moderation({duration: NaN})).includes('NaN'), false);
    assert.deepEqual(notes(moderation({mute: 2.9})).slice(0, 1), ['第 2 次警告']);
});

test('moderation: the mute length reads the way the bot writes it', () => {
    assert.match(botTexts(moderation({duration: 90}))[0], /已自动禁言 1分钟 30秒。$/);
    assert.match(botTexts(moderation({duration: 86400}))[0], /已自动禁言 1天。$/);
    assert.equal(text(field(embeds(moderation({duration: 5400, log: '日志'}))[1], '时长').value), '1小时 30分钟');
});

test('durations follow the shared case table', () => {
    for (const c of contract.duration_cases) assert.equal(kit.duration(c.seconds, t), c.text, String(c.seconds));
    for (const junk of [NaN, -5, undefined, null, '']) assert.equal(kit.duration(junk, t), '0秒');
    assert.equal(kit.duration(90.9, t), '1分钟 30秒');
});

/* ── AutoMod ── */
const automod = (over = {}) => run('automod', {
    enabled: true, tab: 'rules', log: null,
    spam: {on: true, seconds: 5, count: 5, mute: 300}, caps: {on: false}, repeat: {on: false, times: 3},
    badwords: {on: false, words: []}, links: {on: false, whitelist: []}, ...over,
});
const members = blocks => chats(blocks).flatMap(c => c.messages).filter(m => m.from === 'member');
const AUTO_DELETE = '小凛的提示几秒后会自动删除。';

test('automod: rules tab shows one scene per rule that is on', () => {
    const blocks = automod();
    assert.equal(chats(blocks).length, 1);
    assert.deepEqual(notes(blocks), ['5 秒内 5 条', AUTO_DELETE]);
    assert.deepEqual(botTexts(blocks), ['🔇 @tiny_reaper 因刷屏被小凛禁言 5分钟。']);
    assert.deepEqual(members(blocks).map(m => [m.who, m.deleted]), [['reaper', true]]);
    assert.ok(chats(blocks)[0].messages[1].text.some(p => p.mention && p.text === '@tiny_reaper'));
});

test('automod: order on the rules tab is spam, caps, repeat', () => {
    const blocks = automod({caps: {on: true}, repeat: {on: true, times: 4}});
    assert.deepEqual(botTexts(blocks), ['🔇 @tiny_reaper 因刷屏被小凛禁言 5分钟。', '📢 @tiny_reaper 请不要使用过多大写字母。', '⚠️ @tiny_reaper 请不要发送重复消息。']);
    assert.ok(notes(blocks).includes('连发 4 次'));
    assert.equal(members(blocks).every(m => m.deleted), true);
});

test('automod: rules on other tabs stay out of this tab', () => {
    const blocks = automod({badwords: {on: true, words: ['x']}, links: {on: true, whitelist: []}});
    assert.equal(chats(blocks).length, 1);
});

test('automod: words tab uses the first word, and says so when the list is empty', () => {
    const blocks = automod({tab: 'words', badwords: {on: true, words: ['笨蛋', '坏蛋']}});
    assert.deepEqual(members(blocks).map(m => m.text), ['笨蛋']);
    assert.deepEqual(botTexts(blocks), ['⚠️ @tiny_reaper 你的消息包含违禁内容，已被小凛删除。']);
    const empty = automod({tab: 'words', badwords: {on: true, words: []}});
    assert.equal(chats(empty).length, 0);
    assert.deepEqual(notes(empty), ['还没有添加违禁词，这条规则不会触发。']);
});

test('automod: links tab adds a kept message when the whitelist has a domain', () => {
    const plainLinks = automod({tab: 'links', links: {on: true, whitelist: []}});
    assert.deepEqual(botTexts(plainLinks), ['🔗 @tiny_reaper 不允许在此发送链接。']);
    assert.equal(members(plainLinks).length, 1);
    const blocks = automod({tab: 'links', links: {on: true, whitelist: ['youtube.com', 'b.com']}});
    const kept = members(blocks).filter(m => !m.deleted);
    assert.deepEqual(kept.map(m => [m.who, m.text]), [['sk8', 'https://youtube.com/']]);
    assert.ok(notes(blocks).includes('白名单里的链接不会被删。'));
});

test('automod: every rule off on this tab says so', () => {
    for (const state of [{spam: {on: false, seconds: 5, count: 5, mute: 300}}, {tab: 'words'}, {tab: 'links'}]) {
        const blocks = automod(state);
        assert.equal(chats(blocks).length, 0);
        assert.deepEqual(notes(blocks), ['这一页的规则都没开。']);
    }
});

test('automod: master switch off adds a line on top', () => {
    const blocks = automod({enabled: false});
    assert.deepEqual(blocks[0], {type: 'note', text: '自动审核的总开关关着，下面的规则现在不会生效。'});
    assert.equal(chats(blocks).length, 1);
});

test('automod: a log channel adds the log embed of the first scene', () => {
    const cells = embed => embed.fields.map(f => [f.name, f.inline]);
    const links = automod({tab: 'links', log: '审核日志', links: {on: true, whitelist: []}});
    assert.deepEqual(links.filter(b => b.type === 'channel'), [{type: 'channel', name: '审核日志'}]);
    const link = embeds(links)[0];
    assert.equal(link.kind, contract.kinds.automod);
    assert.equal(link.title, '自动审核：链接');
    assert.deepEqual(cells(link), [['成员', true], ['频道', true], ['链接', false]]);
    assert.deepEqual(field(link, '成员').value, [{text: '@tiny_reaper', mention: true}]);
    assert.equal(field(link, '频道').value[0].mention, true);

    const word = embeds(automod({tab: 'words', log: '审核日志', badwords: {on: true, words: ['笨蛋']}}))[0];
    assert.equal(word.title, '自动审核：违禁词');
    assert.deepEqual(field(word, '触发词').value, [{text: '笨蛋', spoiler: true}]);

    const rules = embeds(automod({log: '审核日志', caps: {on: true}, repeat: {on: true, times: 3}}));
    assert.equal(rules.length, 1);
    assert.equal(rules[0].title, '自动审核：刷屏');
    assert.deepEqual(cells(rules[0]), [['成员', true], ['频道', true], ['处理', true]]);
    assert.equal(text(field(rules[0], '处理').value), '禁言 5分钟');

    const caps = embeds(automod({log: '审核日志', spam: {on: false}, caps: {on: true}, repeat: {on: true, times: 3}}))[0];
    assert.equal(caps.title, '自动审核：大写');
    assert.deepEqual(cells(caps), [['成员', true], ['频道', true], ['内容', false]]);
    const repeat = embeds(automod({log: '审核日志', spam: {on: false}, repeat: {on: true, times: 3}}))[0];
    assert.equal(repeat.title, '自动审核：重复消息');
    assert.deepEqual(cells(repeat), [['成员', true], ['频道', true], ['内容', false]]);
});

test('automod: no scene means no log entry and no auto-delete line', () => {
    const blocks = automod({tab: 'words', log: '审核日志'});
    assert.equal(embeds(blocks).length, 0);
    assert.equal(notes(blocks).includes(AUTO_DELETE), false);
});

test('automod: notices always end with the auto-delete line', () => {
    for (const state of [{}, {tab: 'links', links: {on: true, whitelist: ['a.com']}}, {log: '日志'}])
        assert.equal(notes(automod(state)).at(-1), AUTO_DELETE);
});

// Saving an emptied number stores 0, so the preview shows 0 and says so instead of quietly showing the default.
test('automod: an empty or zero number is shown as it is, with a warning', () => {
    const BAD = '有数字没填或是 0。照这样保存，这条规则会失常，请先填好。';
    const warned = blocks => blocks.filter(b => b.type === 'note' && b.tone === 'warn').map(b => b.text);
    const blocks = automod({spam: {on: true, seconds: NaN, count: 0, mute: NaN}, repeat: {on: true, times: NaN}});
    assert.equal(everything(blocks).includes('NaN'), false);
    assert.ok(notes(blocks).includes('0 秒内 0 条'));
    assert.ok(notes(blocks).includes('连发 0 次'));
    assert.deepEqual(warned(blocks), [BAD, BAD]);
    assert.equal(botTexts(blocks)[0], '🔇 @tiny_reaper 因刷屏被小凛禁言 0秒。');
    assert.deepEqual(warned(automod({spam: {on: true, seconds: 5, count: 0, mute: 300}})), [BAD]);
    assert.deepEqual(warned(automod({repeat: {on: true, times: 3}})), []);
    assert.deepEqual(warned(automod({spam: {on: false, seconds: 0, count: 0, mute: 0}})), []);
    assert.match(botTexts(automod({spam: {on: true, seconds: 5, count: 5, mute: 86400}}))[0], /禁言 1天。$/);
});

/* ── Leveling ── */
const leveling = (over = {}) => run('leveling', {enabled: true, tab: 'settings', mode: 'here', channel: null, rewards: [], ...over});

test('leveling: here mode shows the notice in the member channel', () => {
    const blocks = leveling();
    assert.deepEqual(blocks[0], {type: 'channel', name: '成员发言的频道', generic: true});
    assert.deepEqual(botTexts(blocks), ['🎉 恭喜 @sk8_kitty！你升级到了 Level 2！✨']);
    const parts = chats(blocks)[0].messages[0].text;
    assert.deepEqual(parts.find(p => p.mention), {text: '@sk8_kitty', bold: true, mention: true});
    assert.deepEqual(parts.filter(p => p.bold && !p.mention).map(p => p.text), ['Level ', '2']);
    assert.deepEqual(notes(blocks), []);
});

test('leveling: channel mode uses the picked channel, or explains when none is picked', () => {
    const picked = leveling({mode: 'channel', channel: '升级播报'});
    assert.deepEqual(picked[0], {type: 'channel', name: '升级播报'});
    assert.equal(chats(picked).length, 1);
    const missing = leveling({mode: 'channel', channel: null});
    assert.equal(chats(missing).length, 0);
    assert.deepEqual(notes(missing), ['还没选频道，升级提示发不出去。']);
});

test('leveling: off mode shows no message', () => {
    const blocks = leveling({mode: 'off', channel: '升级播报'});
    assert.equal(chats(blocks).length, 0);
    assert.deepEqual(notes(blocks), ['不会发送升级提示。']);
});

test('leveling: the lowest reward sets the level and adds a note, not a message', () => {
    const blocks = leveling({rewards: [{level: 10, role: '老朋友'}, {level: 5, role: '常客'}]});
    assert.deepEqual(botTexts(blocks), ['🎉 恭喜 @sk8_kitty！你升级到了 Level 5！✨']);
    assert.equal(chats(blocks).flatMap(c => c.messages).length, 1);
    assert.deepEqual(notes(blocks), ['升到 5 级会直接获得 @常客，不另发消息。']);
});

test('leveling: rewards are still explained when no notice is sent', () => {
    assert.deepEqual(notes(leveling({mode: 'off', rewards: [{level: 3, role: '常客'}]})), ['不会发送升级提示。', '升到 3 级会直接获得 @常客，不另发消息。']);
});

test('leveling: rows without a role or level are ignored', () => {
    const blocks = leveling({rewards: [{level: 3, role: null}, {level: NaN, role: '常客'}, {level: 0, role: '常客'}, {level: 8, role: '老朋友'}]});
    assert.deepEqual(botTexts(blocks), ['🎉 恭喜 @sk8_kitty！你升级到了 Level 8！✨']);
    assert.deepEqual(notes(blocks), ['升到 8 级会直接获得 @老朋友，不另发消息。']);
    assert.deepEqual(botTexts(leveling({rewards: [{level: 3, role: null}]})), ['🎉 恭喜 @sk8_kitty！你升级到了 Level 2！✨']);
});

test('leveling: board tab hides the preview', () => {
    assert.equal(run('leveling', {enabled: true, tab: 'board', mode: 'here', channel: null, rewards: []}), null);
});

test('leveling: master switch off adds a line on top', () => {
    const blocks = leveling({enabled: false});
    assert.deepEqual(blocks[0], {type: 'note', text: '等级系统的总开关关着，现在不会发送升级提示。'});
    assert.equal(chats(blocks).length, 1);
});

/* ── Bot log and server log ── */
const botlog = (over = {}) => run('botlog', {enabled: true, channel: '机器人日志', kinds: ['error', 'config'], ...over});
const SERVER_KINDS = ['message', 'member', 'member_update', 'ban', 'channel', 'role', 'voice', 'server'];
const serverlog = (over = {}) => run('serverlog', {enabled: true, channel: '事件日志', kinds: SERVER_KINDS, ...over});
const cells = embed => (embed.fields || []).map(f => [f.name, text(f.value), f.inline]);

test('botlog: error and config show their sample entries', () => {
    const blocks = botlog();
    assert.deepEqual(blocks[0], {type: 'channel', name: '机器人日志'});
    assert.deepEqual(notes(blocks), []);
    const [error, config] = embeds(blocks);
    assert.equal(error.kind, contract.kinds['botlog.error']);
    assert.equal(error.author, '系统日志 · 错误');
    assert.equal(error.title, '出错了（错误编号 3F9A1C2E）');
    assert.equal(text(error.description), '指令执行失败: /play');
    assert.deepEqual(cells(error), [['用户', '@sk8_kitty', true], ['频道', '#聊天', true]]);
    assert.equal(error.footer, 'Guild ID: 123456789012345678');
    assert.equal(config.kind, contract.kinds['botlog.config']);
    assert.equal(config.author, '系统日志 · 配置变更');
    assert.equal(config.title, '自动审核配置已更新');
    assert.deepEqual(cells(config).map(c => c[0]), ['操作者']);
    assert.equal(config.footer, '网页控制台 · Guild ID: 123456789012345678');
});

test('botlog: entries follow the order of the checkboxes', () => {
    assert.deepEqual(embeds(botlog({kinds: ['config']})).map(e => e.author), ['系统日志 · 配置变更']);
    assert.deepEqual(embeds(botlog({kinds: ['error', 'warning', 'config']})).map(e => e.author), ['系统日志 · 错误', '系统日志 · 警告', '系统日志 · 配置变更']);
});

// A warning is what Rin writes when a missing permission stopped her; the sample is the automod mute that could not happen.
test('botlog: warning shows something Rin could not do', () => {
    const blocks = botlog({kinds: ['warning']});
    assert.deepEqual(notes(blocks), []);
    const [warning] = embeds(blocks);
    assert.equal(warning.kind, contract.kinds['botlog.warning']);
    assert.equal(warning.author, '系统日志 · 警告');
    assert.equal(warning.title, '自动审核没能禁言成员');
    assert.deepEqual(cells(warning), [['成员', '@tiny_reaper', true], ['原因', '小凛缺少“超时成员”权限，或者身份组排在这位成员下面', true]]);
    assert.equal(warning.footer, 'Guild ID: 123456789012345678');
});

// "信息" has no checkbox any more; a server that saved it earlier just gets no entry for it.
test('botlog: a level without entries is left out quietly', () => {
    const blocks = botlog({kinds: ['info']});
    assert.equal(embeds(blocks).length, 0);
    assert.deepEqual(notes(blocks), []);
});

test('botlog: no channel, switch off, nothing checked each explain themselves', () => {
    assert.deepEqual(notes(botlog({channel: null})), ['还没选频道，日志发不出去。']);
    assert.equal(botlog({channel: null}).some(b => b.type === 'channel'), false);
    assert.deepEqual(botlog({enabled: false})[0], {type: 'note', text: '总开关关着，现在不会发送日志。'});
    assert.deepEqual(notes(botlog({kinds: []})), ['一项都没勾，不会发送日志。']);
    assert.equal(embeds(botlog({kinds: []})).length, 0);
    assert.deepEqual(notes(botlog({enabled: false, channel: null, kinds: []})), ['总开关关着，现在不会发送日志。', '还没选频道，日志发不出去。', '一项都没勾，不会发送日志。']);
});

test('serverlog: one embed per checked category, in page order', () => {
    const all = serverlog();
    assert.deepEqual(embeds(all).map(e => e.title), ['消息被删除', '成员加入', '昵称变更', '成员被封禁', '频道已创建', '身份组已创建', '加入语音', '服务器设置已更新']);
    assert.deepEqual(embeds(serverlog({kinds: ['voice', 'ban']})).map(e => e.title), ['加入语音', '成员被封禁']);
    assert.deepEqual(embeds(serverlog({kinds: ['nope', 'role']})).map(e => e.title), ['身份组已创建']);
});

test('serverlog: every category matches the contract kind', () => {
    const shown = embeds(serverlog());
    SERVER_KINDS.forEach((kind, index) => assert.equal(shown[index].kind, contract.kinds['serverlog.' + kind], kind));
});

test('serverlog: each entry is drawn with all its fixed parts', () => {
    const [message, member, nick, ban, channel, role, voice, server] = embeds(serverlog());
    assert.equal(text(message.description), '今晚谁上分');
    assert.deepEqual(cells(message), [['作者', '@tiny_reaper', true], ['频道', '#聊天', true]]);
    assert.equal(message.footer, '作者 ID: 123456789012345678');
    assert.equal(text(member.description), '@sk8_kitty 加入了服务器');
    assert.deepEqual(cells(member), [['账号创建于', '2年前', true], ['当前成员数', '128', true]]);
    assert.equal(member.footer, '用户 ID: 123456789012345678');
    assert.equal(nick.description, undefined);
    assert.deepEqual(cells(nick), [['成员', '@sk8_kitty', false], ['之前', 'sk8', true], ['之后', '滑板猫', true]]);
    assert.equal(nick.footer, '用户 ID: 123456789012345678');
    assert.deepEqual(ban.description, [{text: 'tiny_reaper', bold: true}, {text: ' 被封禁'}]);
    assert.equal(ban.fields, undefined);
    assert.equal(voice.footer, '用户 ID: 123456789012345678');
    assert.deepEqual(voice.description.map(p => [p.text, Boolean(p.mention)]), [['@sk8_kitty', true], [' → ', false], ['#一起听歌', true]]);
    assert.deepEqual(server.description.map(p => [p.text, Boolean(p.code)]), [['名称: ', false], ['凛的茶话会', true], [' → ', false], ['凛的茶话室', true]]);
    assert.equal(channel.footer, undefined);
    assert.equal(role.footer, undefined);
    assert.equal(server.footer, undefined);
});

test('serverlog: created channel shows the mention and the name as code', () => {
    const [channel, role] = embeds(serverlog({kinds: ['channel', 'role']}));
    assert.deepEqual(channel.description, [{text: '#活动公告', mention: true}, {text: '（'}, {text: '活动公告', code: true}, {text: '）'}]);
    assert.deepEqual(role.description, [{text: '@常客', mention: true}, {text: '（'}, {text: '常客', code: true}, {text: '）'}]);
});

test('serverlog: the one-example note closes the list', () => {
    assert.deepEqual(notes(serverlog()), ['每类只举一个例子，实际还会记录同一类里的其他事件。']);
    assert.equal(serverlog().at(-1).type, 'note');
});

test('serverlog: no channel, switch off, nothing checked each explain themselves', () => {
    assert.deepEqual(notes(serverlog({channel: null, kinds: ['ban']})), ['还没选频道，日志发不出去。', '每类只举一个例子，实际还会记录同一类里的其他事件。']);
    assert.deepEqual(serverlog({enabled: false})[0], {type: 'note', text: '总开关关着，现在不会发送日志。'});
    assert.deepEqual(notes(serverlog({kinds: []})), ['一项都没勾，不会发送日志。']);
    assert.equal(chats(serverlog({kinds: []})).length, 0);
});

/* ── Review findings ── */
// The kept-link example must be a link the bot would really keep: same normalising as rincore.textmatch.is_whitelisted.
test('automod: the kept link is one the bot would keep', () => {
    const kept = whitelist => members(automod({tab: 'links', links: {on: true, whitelist}})).filter(m => !m.deleted).map(m => m.text);
    assert.deepEqual(kept(['https://youtube.com']), []);
    assert.deepEqual(kept(['*.example.com']), ['https://example.com/']);
    assert.deepEqual(kept(['not a domain', 'B.com.', 'c.com']), ['https://b.com/']);
    const none = automod({tab: 'links', links: {on: true, whitelist: ['https://youtube.com']}});
    assert.equal(notes(none).includes('白名单里的链接不会被删。'), false);
});

test('moderation: thresholds beyond the usual range still add up', () => {
    const ladder = limits => JSON.parse(JSON.stringify(kit.models.moderation.ladder(limits)));
    assert.deepEqual(ladder({mute: 150, kick: 0, ban: 0}), {steps: [{n: 150, outcome: 'mute'}], repeatMute: true, unreachable: []});
    assert.deepEqual(ladder({mute: 60, kick: 120, ban: 0}), {steps: [{n: 60, outcome: 'mute'}, {n: 120, outcome: 'kick'}], repeatMute: false, unreachable: []});
    assert.deepEqual(ladder({mute: 300, kick: 200, ban: 1000}), {steps: [{n: 200, outcome: 'kick'}, {n: 1000, outcome: 'ban'}], repeatMute: false, unreachable: ['mute']});
    const said = notes(moderation({mute: 150}));
    assert.deepEqual(said, ['第 150 次警告', '之后每满 150 次再禁言一次。', '没有设置日志频道，处罚不会发到频道里。']);
});

test('moderation: the repeat note sits under the mute it talks about', () => {
    const blocks = moderation({mute: 2, ban: 7});
    assert.deepEqual(blocks.slice(0, 5).map(b => b.type === 'note' ? b.text : b.type), ['第 2 次警告', 'chat', '之后每满 2 次再禁言一次。', '第 7 次警告', 'chat']);
});
