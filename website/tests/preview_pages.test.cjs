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
const t = (key, vars = {}) => Object.entries(vars).reduce((s, [a, b]) => s.replaceAll('{' + a + '}', b), strings[key] ?? key);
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

test('giveaway: an empty winner count reads as one', () => {
    for (const winners of [0, NaN, -3]) assert.equal(text(field(embeds(giveaway({winners}))[0], '中奖人数').value), '1 人');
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
const botTexts = blocks => chats(blocks).flatMap(c => c.messages).filter(m => m.text).map(m => text(m.text));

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
    assert.deepEqual(botTexts(blocks), ['⚠️ tiny_reaper 已被警告。(第 3 次 | 案件 #12)\n📝 原因: 刷屏\n🔇 @tiny_reaper 的警告数已达 3 次，已自动禁言 10 分钟。']);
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
    assert.deepEqual(lines, ['🔇 @tiny_reaper 的警告数已达 3 次，已自动禁言 10 分钟。', '👢 @tiny_reaper 的警告数已达 5 次，已自动踢出。', '🔨 @tiny_reaper 的警告数已达 7 次，已自动封禁。']);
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
    assert.deepEqual(auto.fields.map(f => [f.name, text(f.value), f.inline]), [['成员', '@tiny_reaper（123456789012345678）', true], ['管理员', '@小凛 Rin', true], ['时长', '10 分钟', true], ['原因', '警告数达到阈值自动禁言 (3次警告)', false]]);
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

test('moderation: a 90-second mute reads 1 分钟', () => {
    assert.match(botTexts(moderation({duration: 90}))[0], /已自动禁言 1 分钟。$/);
});
