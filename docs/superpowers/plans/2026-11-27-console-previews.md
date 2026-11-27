# 控制台右侧预览 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给抽奖、等级、自动审核、管理、机器人运行日志、服务器事件日志六个页面加上跟着设置实时变化的 Discord 消息预览，文字和机器人实际发出的一致。

**Architecture:** 每页一个不碰 DOM 的纯函数，把表单状态算成“要显示哪些段落”（普通对象）；共用的 `PreviewKit` 负责读表单、把段落画成节点、在输入和切换标签页时刷新。机器人原话放在 `zh.json` 的 `preview.bot.*`，根目录的 pytest 逐条比对机器人源码。

**Tech Stack:** Quart + Jinja2 模板、原生 JS/CSS；测试用 pytest、unittest、Node test runner（`vm` + 手写桩）。

**Spec:** `docs/superpowers/specs/2026-11-27-console-previews-design.md`

## Global Constraints

- 不改机器人代码、后端接口、保存逻辑、表单元素 id。不改 680px 内容栏、保存条、五档字号。
- 消息块（`.discord-preview`）里只放机器人真的会发的内容和示例成员的消息；解释性的话一律放在消息块外面的说明小字里。
- 预览节点只用 `textContent` 构建，预览脚本里不出现 `innerHTML` 和 `fetch(`。
- 文字三组键：`preview.bot.*`（机器人原话，逐条有出处）、`preview.note.*`（说明小字）、`preview.sample.*`（示例成员的话和示例名字）。脚本里不写死中文。设计文档只说了前两组，第三组是为了把“示例”和“原话”分开。
- 新增 CSS 类名都以 `preview` 开头。`console.css` 其余规则沿用现有令牌：间距只用 `{0,1,4,8,12,16,24,32,40,48}`，不用 `!important`。
- 侧边色：info `#EB8BAC`、success `#3BA55D`、warning `#F0B232`、error `#ED4245`、log `#80848E`；按钮 `#5865F2`。
- 示例人物：被处理的成员 `tiny_reaper`（`avatar-reaper.webp`）、管理员 `rainy_ame`（`avatar-ame.webp`）、普通成员 `sk8_kitty`（`avatar-sk8.webp`），头像在 `static/images/demo/`。示例 ID `123456789012345678`，示例案件号 12 和 13，示例错误编号 `3F9A1C2E`。
- 缓存版本：前缀 `20261108` 不变。`console.css` 提一个字母（写在 `_console_base.html`、`error.html`、`login_gate.html` 三处）；`console-core.js` c→d；`message-preview.js` b→c；新文件从 `?v=20261108a` 开始。
- 提交到本地 master，分三批（Task 4、6、7 结束时各一次），外加开头一次文档提交。标题用 `feat:/docs:` 加小写祈使句。不推送、不部署。`.claude/`、`.serena/` 不提交。
- 测试命令：根目录 `python -m pytest -q`；`cd website && python -m pytest -q tests`；`cd website && node --test tests/*.cjs`。

## Review Focus

- 数字框正在输入时是空的或不是数字（如 `mod-mt` 被清空）：预览不能出现 `NaN`，也不能卡死；按 0 处理。测试在 Task 4（`empty thresholds count as zero`）和 Task 5（`empty numbers fall back`）。
- 下拉框停在占位项（值为 `0`）或选中的频道已被删除：频道行不能把“未设置”“请选择频道”当成频道名显示。测试在 Task 1（`picked ignores the placeholder option`）。
- 奖品、违禁词里带 `**`、反引号、`{member}`、`<img>`：必须原样显示，不能被当成格式或占位符。测试在 Task 1（`values are never parsed as markup`）。
- 某一页的预览容器不存在，或某一页的纯函数抛错：不能连累欢迎页和身份组页的预览。测试在 Task 1（`a failing page does not stop the others`）。
- 200 字的奖品、很长的违禁词：在 320px 的预览栏和 375px 的手机上不能撑出横向滚动。Task 1 的样式断言（字段格子 `min-width: 0`）加 Task 8 的实测。

---

## 文件划分

| 文件 | 职责 |
|---|---|
| `website/static/js/preview-kit.js`（新） | `window.PreviewKit`：富文本切段、画节点、注册页面、刷新 |
| `website/static/js/previews/giveaway.js`、`moderation.js`、`automod.js`、`leveling.js`、`logs.js`（新） | 每页的 `read()`（读表单）和 `model(state, t)`（纯函数）；`logs.js` 管两个日志页 |
| `website/static/js/message-preview.js` | `refresh()` 末尾加一句 `window.PreviewKit?.refreshAll()`，其余不动 |
| `website/static/js/console-core.js` | `selectTab` 结束前发 `console:tab` 事件 |
| `website/templates/_console_macros.html` | 新宏 `preview_pane(slug)` |
| `website/templates/server.html` | 六个页面改成编辑页结构；欢迎页和身份组页改用新宏（输出不变）；脚本标签 |
| `website/static/css/console.css` | 新预览零件；抽奖页和管理页的网格摆放 |
| `website/i18n/zh.json` | `preview.bot.*`、`preview.note.*`、`preview.sample.*` |
| `tests/test_preview_contract.py`（新）、`tests/preview_contract.json`（新） | 原话出处比对；共用用例表 |
| `website/tests/preview_kit.test.cjs`、`preview_pages.test.cjs`（新） | 共用零件和六个纯函数 |
| `website/tests/test_dashboard_templates.py`、`console_core.test.cjs` | 版面和事件的断言 |

---

### Task 0: 提交设计文档和计划

- [ ] `git add docs/superpowers/specs/2026-11-27-console-previews-design.md docs/superpowers/plans/2026-11-27-console-previews.md`，提交 `docs: add the console previews design and plan`。

### Task 1: 共用零件 PreviewKit

**Files:**
- Create: `website/static/js/preview-kit.js`、`website/tests/preview_kit.test.cjs`
- Modify: `website/static/js/message-preview.js`、`website/static/js/console-core.js`（`selectTab`）、`website/templates/_console_macros.html`、`website/templates/server.html`（欢迎页、身份组页的预览块，脚本标签）、`website/static/css/console.css`、`website/tests/console_core.test.cjs`、`website/tests/test_dashboard_templates.py`

**Interfaces（后面每个任务都用）：**

```
段（Segment）  {text: string, bold?: true, code?: true, mention?: true, spoiler?: true}
段落（Block）  {type:'note', text, tone?: 'warn'}
              {type:'channel', name, generic?: true}        // generic 时不画 #
              {type:'chat', messages: Message[]}             // 一个 .discord-preview
消息（Message）{from:'bot', text?: Segment[], embeds?: Embed[], button?: string}
              {from:'member', who:'reaper'|'ame'|'sk8', text: string, deleted?: true}
Embed         {kind:'info'|'success'|'warning'|'error'|'log', author?: string, title?: string,
               titleMuted?: true, description?: Segment[],
               fields?: {name: string, value: Segment[], inline: boolean}[], footer?: string}

PreviewKit.segments(template: string, vars?: object) -> Segment[]
    // 模板里认 **粗体**、`行内代码`、||遮挡||、{占位符}；vars 的值是字符串，或 PreviewKit.mention(text)
PreviewKit.mention(text: string) -> {mention: string}
PreviewKit.plain(segments: Segment[]) -> string
PreviewKit.people -> {reaper:{name:'tiny_reaper',avatar}, ame:{name:'rainy_ame',avatar}, sk8:{name:'sk8_kitty',avatar}}
PreviewKit.picked(id: string) -> string|null     // 下拉框当前选项的名字，去掉开头的 # 或 @；值为 '0' 或空时 null
PreviewKit.number(id: string) -> number          // 空或非数字时 0
PreviewKit.register(slug, {read: () => state, model: (state, t) => Block[]|null, watch?: string[]})
PreviewKit.models -> {[slug]: model}             // 给测试用
PreviewKit.paint(target: Element, blocks: Block[]) -> void
PreviewKit.refresh(slug) / PreviewKit.refreshAll()
```

- `model` 返回 `null` 时，把 `#{slug}-preview` 这个 `<details>` 设为 `hidden`；否则取消 `hidden` 并画进 `#{slug}-preview-content`。
- `t` 是 `(key, vars) => string`，浏览器里是 `Console.tr`。取原话模板时不传 `vars`，交给 `segments` 填。
- `refresh` 对每一页单独 `try/catch`；容器不存在时直接返回。
- 接线（`DOMContentLoaded`）：每个已注册页面的 `#pg-{slug}` 上监听 `input`、`change`；`watch` 里的元素用 `MutationObserver`（`childList`、`subtree`）；`document` 上监听 `console:tab` 和 `console:page`，按 `detail.slug` 刷新。
- `console-core.js` 的 `selectTab` 在 `return` 前发 `new CustomEvent('console:tab', {detail: {slug, tab: active.dataset.panel}})`。
- 宏 `preview_pane(slug)` 输出和现在欢迎页的预览块逐字相同的结构（`<details class="message-preview" id="{slug}-preview" open>`、`<summary>`、`#{slug}-preview-content`、`.preview-disclaimer`）。
- `segments` 的切法（这是签名和测试定不下来的部分）：先按 `{名字}` 把模板切成字面部分和占位符；只在字面部分里认 `**`、反引号、`||`，各自切换一个开关；占位符的值带着当前开关原样成为一段，值本身不再解析。

**新增类名和样式（都写在 `.preview-role-button` 之后）：**
`.preview-note`（13px，`--muted`，上下 8px）、`.preview-note--warn`（`--warn`）、`.preview-channel`（13px，`--muted`，600）、`.preview-msg`（消息行，头像 28px 加名字和正文）、`.preview-msg + .preview-msg`（上边距 12px）、`.preview-msg--deleted`（正文划线、变淡）、`.preview-mention`（`#3C4270` 底、`#C9CDFB` 字、圆角 3px）、`.preview-code`（`#1E1F22` 底、等宽）、`.preview-spoiler`（`#1E1F22` 底，字色同底）、`.preview-muted`（变淡）、`.preview-embed--success|warning|error|log`（只改 `border-left-color`）、`.preview-embed + .preview-embed`（上边距 8px）、`.preview-embed-author`、`.preview-fields`（两列网格）、`.preview-field`（`min-width: 0`）、`.preview-field--wide`（跨两列）、`.preview-field-name`、`.preview-footer`、`.preview-button`（`#5865F2` 底、白字）。已删除的消息另加一个 `sr-only` 的“已被删除”（`preview.note.deleted`）。

抽奖页和管理页的摆放，写进新的 `@media (min-width: 1200px)`：

```css
.editor:has(> .message-preview + .editor-form) > .message-preview { grid-column: 2; grid-row: 1 / span 2; }
.editor > .message-preview + .editor-form { grid-column: 1; grid-row: 2; }
```

- [ ] **Step 1: 写失败的测试** `website/tests/preview_kit.test.cjs`（用 `vm` 载入 `preview-kit.js`，`document` 只给 `addEventListener` 和 `getElementById` 的桩；画节点的测试用一个记录 `className`、`textContent`、`append` 的假元素）：

```js
test('segments split bold, code, spoiler and placeholders', () => {
    const s = kit.segments('🎉 恭喜 **{member}**！`{a}` ||{w}||', {member: kit.mention('@sk8_kitty'), a: 'x', w: 'y'});
    assert.deepEqual(s.filter(p => p.mention), [{text: '@sk8_kitty', bold: true, mention: true}]);
    assert.deepEqual(s.find(p => p.code), {text: 'x', code: true});
    assert.deepEqual(s.find(p => p.spoiler), {text: 'y', spoiler: true});
    assert.equal(kit.plain(s), '🎉 恭喜 @sk8_kitty！x y');
});
test('values are never parsed as markup', () => {
    for (const raw of ['**粗**', '`码`', '{member}', '<img src=x>', '||藏||'])
        assert.deepEqual(kit.segments('抽奖：{prize}', {prize: raw}), [{text: '抽奖：'}, {text: raw}]);
});
test('a missing value leaves the placeholder visible', () => assert.equal(kit.plain(kit.segments('{a}{b}', {a: '1'})), '1{b}'));
test('picked ignores the placeholder option', () => { /* 值 '0' → null；'# 公告' → '公告'；'@ 管理' → '管理'；元素不存在 → null */ });
test('number treats empty and junk as zero', () => { /* '' → 0，'abc' → 0，'7' → 7 */ });
test('a failing page does not stop the others', () => { /* 注册 a（model 抛错）和 b；refreshAll 不抛，b 的容器被画 */ });
test('a null model hides the pane and a later model shows it again', () => {});
test('paint uses textContent only', () => { /* 画一条带 <img> 文字的消息，假元素里没有 innerHTML 被写过 */ });
test('kit source has no innerHTML and no fetch', () => {});
```

`console_core.test.cjs` 加一条：`selectTab('automod','words')` 之后 `document.dispatchEvent` 收到 `type === 'console:tab'` 且 `detail` 是 `{slug:'automod', tab:'words'}`。
`test_dashboard_templates.py`：`test_module_scripts_find_every_id_they_read` 把 `static/js/previews/*.js` 和 `preview-kit.js` 也算进去；新增 `test_preview_parts_are_named_preview`（`console.css` 里 `.preview-embed--{kind}` 五种颜色齐全且 info 用基础规则；`.preview-field` 含 `min-width: 0`；`@media (min-width: 1200px)` 块里有上面两条摆放规则）。

- [ ] **Step 2:** 跑 `cd website && node --test tests/preview_kit.test.cjs tests/console_core.test.cjs`，确认新测试失败。
- [ ] **Step 3:** 实现 `preview-kit.js`、`console:tab`、宏、样式；欢迎页和身份组页改用宏；加脚本标签（`preview-kit.js` 在各 `previews/*.js` 之前，都在 `message-preview.js` 之前）；提版本号。
- [ ] **Step 4:** 三套测试全部通过。

### Task 2: 校验测试的框架

**Files:**
- Create: `tests/test_preview_contract.py`、`tests/preview_contract.json`
- Modify: `website/i18n/zh.json`（先只加 `preview.bot.giveaway`、`preview.bot.moderation`）

**Interfaces:**
- Produces：`SOURCES: dict[str, list[tuple[str, str]]]`，键是去掉 `preview.bot.` 前缀的键名，值是 `(源文件相对路径, 源码里的字符串字面量正文)`。后面的任务往里加条目。
- Produces：`tests/preview_contract.json`，结构 `{"warn_cases": [{"mute","kick","ban","n","expect"}], "kinds": {"<预览键>": "<kind>"}, "events": {"<预览键>": "<机器人事件名>"}}`。

归一规则（算法由这里定）：

```python
def norm(text: str) -> str:
    text = text.replace("\\n", "\n")
    return re.sub(r"<t:\{[^}]*\}:[A-Za-z]>|<[@#]&?\{[^}]*\}>|\{[^}]*\}", "{}", text)
```

- [ ] **Step 1: 写测试**

```python
def test_every_bot_string_has_a_source():        # zh.json 的 preview.bot.* 键集合 == SOURCES 的键集合
def test_bot_strings_match_the_source(key):      # 参数化：'"' + 片段 + '"' 在源文件里；norm(片段) == norm(zh 值)
def test_embed_colours_match():                  # console.css 的 .preview-embed 和 --kind 颜色 == rincore.embeds.COLORS
def test_giveaway_embed_shape():                 # 调 giveaway_running：标题、字段名和顺序、并排、页脚、color == COLORS['info']
def test_event_kinds():                          # events 里每个键：EVENT_KINDS[事件] == kinds[键]；botlog.* 用 LOG_LEVELS
def test_warn_cases_follow_the_bot(case):        # 参照实现按 封禁→踢出→禁言 判断，结果 == expect
def test_threshold_order_in_source():            # inspect.getsource(_check_warn_thresholds)：三个阈值名出现的先后；含 count % mute_threshold == 0
```

`warn_cases`（`mute/kick/ban`，`n` → `expect`）：`3/0/0`：1→null、3→mute、4→null、6→mute；`3/5/0`：3→mute、5→kick、6→kick；`3/5/7`：3→mute、5→kick、7→ban、9→ban；`3/3/0`：3→kick、6→kick；`3/2/0`：2→kick、3→kick；`0/0/0`：1→null、10→null；`2/0/3`：2→mute、3→ban、4→ban；`0/4/0`：3→null、4→kick。

`kinds`/`events`（本任务先填这些，Task 5、7 再加）：`moderation.warn`→`warn`/warning，`moderation.mute`→`mute`/warning，`moderation.kick`→`kick`/error，`moderation.ban`→`ban`/error。

`preview.bot.giveaway`：`title` `抽奖：{prize}`、`winners` `中奖人数`、`winners_value` `{n} 人`、`ends` `结束时间`、`ends_value` `{relative}（{full}）`、`host` `发起人`、`requirement` `参加条件`、`requirement_value` `需要 {role}`、`footer` `点下方按钮参加`、`button` `🎉 参加抽奖!`。出处 `rinbot/rincore/embeds.py`，按钮在 `rinbot/cogs/giveaway.py` 和 `website/routes.py`。

`preview.bot.moderation`：`warned` `⚠️ **{member}** 已被警告。(第 {n} 次 | 案件 #{case})\n📝 原因: {reason}`、`auto_mute` `🔇 {member} 的警告数已达 {n} 次，已自动禁言 {minutes} 分钟。`、`auto_kick` `👢 {member} 的警告数已达 {n} 次，已自动踢出。`、`auto_ban` `🔨 {member} 的警告数已达 {n} 次，已自动封禁。`、`case_title` `案件 #{case}：{action}`、`action_warn` `警告`、`action_mute` `禁言`、`action_kick` `踢出`、`action_ban` `封禁`、`field_member` `成员`、`field_member_value` `{member}（{id}）`、`field_moderator` `管理员`、`field_duration` `时长`、`field_duration_value` `{minutes} 分钟`、`field_reason` `原因`、`reason_mute` `警告数达到阈值自动禁言 ({n}次警告)`、`reason_kick`、`reason_ban` 同理。出处 `rinbot/cogs/moderation.py`，动作名在 `rinbot/rincore/cases.py`。

- [ ] **Step 2:** 跑 `python -m pytest -q tests/test_preview_contract.py`。颜色那条在 Task 1 之后应通过；故意把 zh 里一条改错一个字，确认对应用例失败，再改回。
- [ ] **Step 3:** 全部通过。

### Task 3: 抽奖页

**Files:**
- Create: `website/static/js/previews/giveaway.js`、`website/tests/preview_pages.test.cjs`
- Modify: `website/templates/server.html`（`#pg-giveaway`）、`website/i18n/zh.json`、`website/tests/test_dashboard_templates.py`

**Interfaces:**
- Consumes：Task 1 的 `PreviewKit`。
- Produces：`PreviewKit.models.giveaway(state, t)`，`state = {prize: string, winners: number, channel: string|null, role: string|null, end: number|null, now: number, host: string}`（`end`、`now` 是毫秒）。
- `relative(ms) -> string`（挂在 `PreviewKit.models.giveaway.relative` 上供测试）：用 `Intl.RelativeTimeFormat('zh-CN', {numeric: 'always'})`，取最大的合适单位（秒、分钟、小时、天、月、年），四舍五入。完整时间用 `toLocaleString('zh-CN', {dateStyle: 'long', timeStyle: 'short'})`。

版面：`#pg-giveaway` 改成 `page page--editor`，里面 `<div class="editor">` 依次是 `.editor-form`（页头加“发起抽奖”）、`preview_pane('giveaway')`、第二个 `.editor-form`（抽奖记录）。

内容按设计文档 6.1。说明小字：`preview.note.no_channel`（“还没选频道”）、`preview.note.giveaway.no_end`（时间没填或已过）；占位：`preview.sample.giveaway.prize`（奖品没填时，标题变淡）。发起人读 `.user-name` 的文字。

- [ ] **Step 1: 写失败的测试**（`preview_pages.test.cjs` 载入 kit 加各页脚本，`t` 用真实的 `zh.json`）

```js
test('giveaway: default form shows the running embed', () => {
    // prize '夜跑耳机'，winners 2，channel '活动'，end = now + 86400000，host 'Jack'
    // blocks[0] == {type:'channel', name:'活动'}；embed.kind 'info'；title '抽奖：夜跑耳机'
    // 字段名依次 中奖人数、结束时间、发起人，全部 inline；值 '2 人'、以 '1天后（' 开头、'@Jack'（mention）
    // footer '点下方按钮参加'；button '🎉 参加抽奖!'
});
test('giveaway: a role adds the requirement field', () => {});      // 第四个字段 参加条件 = '需要 @VIP'
test('giveaway: empty prize shows a muted placeholder', () => {});   // titleMuted true
test('giveaway: no channel says so', () => {});                      // 第一段是 note
test('giveaway: missing or past end shows a dash and a note', () => {});
test('giveaway: relative picks the largest unit', () => {});         // 3600000 → '1小时后'，7*86400000 → '7天后'
```

`test_dashboard_templates.py`：`test_editor_pages` 的名单此时是 `['giveaway','roles','welcome']`；新增 `test_preview_sits_before_the_records`（`giveaway-preview` 在 `gw-create-btn` 之后、`gw-list` 之前）；`test_editor_head_sits_in_the_form_column` 的名单同步加上。

- [ ] **Step 2–4:** 确认失败 → 实现 → 三套测试通过。

### Task 4: 管理页（第一批收尾）

**Files:**
- Create: `website/static/js/previews/moderation.js`
- Modify: `website/templates/server.html`（`#pg-moderation`）、`website/i18n/zh.json`、`website/tests/preview_pages.test.cjs`、`website/tests/test_dashboard_templates.py`

**Interfaces:**
- Produces：`PreviewKit.models.moderation(state, t)`，`state = {log: string|null, mute: number, duration: number, kick: number, ban: number}`（`duration` 是秒）。
- Produces（挂在 `models.moderation` 上）：`outcome(n, {mute, kick, ban}) -> 'ban'|'kick'|'mute'|null`；`ladder({mute, kick, ban}) -> {steps: {n, outcome}[], repeatMute: boolean, unreachable: ('mute'|'kick')[]}`。
  - `steps`：N 从 1 到 100 扫一遍，每种结果第一次出现的那次，按 N 从小到大；一个都没有时是 `[{n: 1, outcome: null}]`。
  - `repeatMute`：`mute > 0` 且 `outcome(mute)` 和 `outcome(2 * mute)` 都是 `'mute'`。
  - `unreachable`：次数大于 0 但 1 到 100 里从不出现的那种。

版面同抽奖页：`.editor-form`（页头、日志频道、自动处理）、`preview_pane('moderation')`、第二个 `.editor-form`（最近的处罚记录）。

内容按设计文档 6.4。每个 `step` 是一段：说明小字 `preview.note.moderation.at`（“第 {n} 次警告”）加一个消息块（一条机器人文字，`warned` 加自动处理那一行，中间换行）。之后是 `repeat`、`unreachable_mute`、`unreachable_kick`（`tone: 'warn'`）、`no_auto`、`no_log` 这几条说明小字，以及日志频道的一到两条 embed。示例原因 `preview.sample.moderation.reason`（“刷屏”）。

- [ ] **Step 1: 写失败的测试**

```js
test('moderation: outcome follows the shared case table', () => { /* 读 ../../tests/preview_contract.json 的 warn_cases，逐条比对 */ });
test('moderation: ladder shows the first time each outcome happens', () => {
    assert.deepEqual(ladder({mute: 3, kick: 5, ban: 0}), {steps: [{n: 3, outcome: 'mute'}, {n: 5, outcome: 'kick'}], repeatMute: false, unreachable: []});
    assert.deepEqual(ladder({mute: 3, kick: 0, ban: 0}), {steps: [{n: 3, outcome: 'mute'}], repeatMute: true, unreachable: []});
    assert.deepEqual(ladder({mute: 3, kick: 3, ban: 0}), {steps: [{n: 3, outcome: 'kick'}], repeatMute: false, unreachable: ['mute']});
    assert.deepEqual(ladder({mute: 0, kick: 5, ban: 5}), {steps: [{n: 5, outcome: 'ban'}], repeatMute: false, unreachable: ['kick']});
    assert.deepEqual(ladder({mute: 0, kick: 0, ban: 0}), {steps: [{n: 1, outcome: null}], repeatMute: false, unreachable: []});
});
test('moderation: default settings', () => {
    // mute 3、duration 600、无日志频道：消息文字是
    // '⚠️ tiny_reaper 已被警告。(第 3 次 | 案件 #12)\n📝 原因: 刷屏\n🔇 @tiny_reaper 的警告数已达 3 次，已自动禁言 10 分钟。'
    // tiny_reaper 那段 bold 且不是 mention；@tiny_reaper 是 mention；有 repeat 和 no_log 两条说明
});
test('moderation: a log channel adds the case embed and the auto case', () => {
    // embeds[0]: kind warning，title '案件 #12：警告'，字段 成员='@tiny_reaper（123456789012345678）'、管理员='@rainy_ame'、原因='刷屏'（不并排）
    // embeds[1]: kind warning，title '案件 #13：禁言'，管理员='@小凛'，时长='10 分钟'，原因='警告数达到阈值自动禁言 (3次警告)'
});
test('moderation: kinds follow the contract table', () => {});     // kick、ban 的第二条 embed 是 error
test('moderation: all zero only records', () => {});               // 一段、没有自动处理行、有 no_auto
test('moderation: empty thresholds count as zero', () => {});      // state 里的 NaN、负数 → 当 0，不抛、文字里没有 NaN
test('moderation: a 90-second mute reads 1 分钟', () => {});
```

模板断言：编辑页名单加 `moderation`；`moderation-preview` 在 `mod-bt` 之后、`mod-cases` 之前。

- [ ] **Step 2–4:** 确认失败 → 实现 → 三套测试通过。
- [ ] **Step 5:** 本地预览里看一眼抽奖页和管理页（1440 和 375），确认没有明显错位。
- [ ] **Step 6: 提交** `feat: preview giveaway and warning messages beside their settings`（本批改过的全部文件）。

### Task 5: 自动审核页

**Files:**
- Create: `website/static/js/previews/automod.js`
- Modify: `server.html`（`#pg-automod`）、`zh.json`、`tests/test_preview_contract.py`、`tests/preview_contract.json`、`preview_pages.test.cjs`、`test_dashboard_templates.py`

**Interfaces:**
- Produces：`PreviewKit.models.automod(state, t)`，`state = {enabled, tab: 'rules'|'words'|'links', log: string|null, spam: {on, seconds, count, mute}, caps: {on}, repeat: {on, times}, badwords: {on, words: string[]}, links: {on, whitelist: string[]}}`。
- 注册时 `watch: ['am-bw-tags', 'am-wl-tags']`。当前标签页读 `#pg-automod [role="tab"][aria-selected="true"]` 的 `data-tab`。

`preview.bot.automod`：`spam` `🔇 {member} 因刷屏被小凛禁言 {minutes} 分钟。`、`repeat` `⚠️ {member} 请不要发送重复消息。`、`badword` `⚠️ {member} 你的消息包含违禁内容，已被小凛删除。`、`link` `🔗 {member} 不允许在此发送链接。`、`caps` `📢 {member} 请不要使用过多大写字母。`、`log_spam` `自动审核：刷屏`、`log_repeat` `自动审核：重复消息`、`log_badword` `自动审核：违禁词`、`log_link` `自动审核：链接`、`log_caps` `自动审核：大写`、`field_member` `成员`、`field_channel` `频道`、`field_action` `处理`、`field_action_value` `禁言 {minutes} 分钟`、`field_content` `内容`、`field_word` `触发词`、`field_word_value` `||{word}||`、`field_link` `链接`。出处 `rinbot/cogs/automod.py`。契约表加 `automod`→`automod`/warning。

版面：`.editor-form` 包住页头、标签和三个面板，后面是 `preview_pane('automod')`。

内容按设计文档 6.3。每个场景：一条说明小字（刷屏“{seconds} 秒内 {count} 条”、重复“连发 {times} 次”，其余规则用规则名），加一个消息块（`tiny_reaper` 的已删除消息加小凛的提示）。规则页的顺序：防刷屏、大写过多、重复消息。日志 embed 的“内容”“链接”字段不并排，其余并排。示例消息放 `preview.sample.automod.*`；链接示例 `https://example.com/free-nitro`，白名单示例 `https://{domain}/`（`sk8_kitty`，不带删除样式）。

- [ ] **Step 1: 写失败的测试**

```js
test('automod: rules tab shows one scene per rule that is on', () => {});   // 默认只开刷屏：1 个 chat；提示 '🔇 @tiny_reaper 因刷屏被小凛禁言 5 分钟。'；说明 '5 秒内 5 条'
test('automod: order on the rules tab is spam, caps, repeat', () => {});
test('automod: words tab uses the first word, and says so when the list is empty', () => {});
test('automod: links tab adds a kept message when the whitelist has a domain', () => {});
test('automod: every rule off on this tab says so', () => {});
test('automod: master switch off adds a line on top', () => {});
test('automod: a log channel adds the log embed of the first scene', () => {
    // 链接页：channel 行是日志频道；embed kind warning，title '自动审核：链接'，字段 成员、频道 并排，链接 不并排
    // 违禁词页：触发词 的值是一段 spoiler
});
test('automod: notices always end with the auto-delete line', () => {});
test('automod: empty numbers fall back', () => {});                         // seconds/count/mute 为 0 或 NaN 时文字里没有 NaN
```

- [ ] **Step 2–4:** 确认失败 → 实现 → 三套测试通过。

### Task 6: 等级页（第二批收尾）

**Files:**
- Create: `website/static/js/previews/leveling.js`
- Modify: `server.html`（`#pg-leveling`）、`zh.json`、`tests/test_preview_contract.py`、`preview_pages.test.cjs`、`test_dashboard_templates.py`

**Interfaces:**
- Produces：`PreviewKit.models.leveling(state, t)`，`state = {enabled, tab: 'settings'|'board', mode: 'here'|'channel'|'off', channel: string|null, rewards: {level: number, role: string|null}[]}`。`tab === 'board'` 时返回 `null`。
- 注册时 `watch: ['lv-rewards']`。奖励行读 `#lv-rewards .lv-reward` 里的 `.lv-level` 和 `.lv-role`。

`preview.bot.leveling.notice`：`🎉 恭喜 **{member}**！你升级到了 **Level {level}**！✨`，出处 `rinbot/cogs/leveling.py`。

内容按设计文档 6.2。等级数字：有效奖励（等级 ≥ 1 且选了身份组）里最低的等级，没有时是 2。说明小字：`leveling.here`（“成员发言的频道”，用 `generic` 频道行）、`leveling.off`、`leveling.no_channel`、`leveling.reward`（“升到 {level} 级会直接获得 @{role}，不另发消息”）、`leveling.disabled`。

- [ ] **Step 1: 写失败的测试**

```js
test('leveling: here mode shows the notice in the member channel', () => {});  // 文字 '🎉 恭喜 @sk8_kitty！你升级到了 Level 2！✨'；@sk8_kitty 既 bold 又 mention
test('leveling: channel mode uses the picked channel, or explains when none is picked', () => {});
test('leveling: off mode shows no message', () => {});
test('leveling: the lowest reward sets the level and adds a note, not a message', () => {});  // 奖励 10、5：Level 5；chat 仍只有一条消息
test('leveling: rows without a role or level are ignored', () => {});
test('leveling: board tab hides the preview', () => {});                        // null
test('leveling: master switch off adds a line on top', () => {});
```

- [ ] **Step 2–4:** 确认失败 → 实现 → 三套测试通过。
- [ ] **Step 5:** 本地预览里看一眼两页和各标签页。
- [ ] **Step 6: 提交** `feat: preview automod notices and level-up messages`。

### Task 7: 两个日志页（第三批）

**Files:**
- Create: `website/static/js/previews/logs.js`
- Modify: `server.html`（`#pg-botlog`、`#pg-serverlog`）、`zh.json`、`tests/test_preview_contract.py`、`tests/preview_contract.json`、`preview_pages.test.cjs`、`test_dashboard_templates.py`

**Interfaces:**
- Produces：`PreviewKit.models.botlog(state, t)` 和 `models.serverlog(state, t)`，`state = {enabled, channel: string|null, kinds: string[]}`（`kinds` 按页面上的勾选顺序）。

`preview.bot.botlog`：`author` `系统日志 · {level}`、`level_error` `错误`、`level_config` `配置变更`、`error_title` `出错了（错误编号 {id}）`、`error_body` `指令执行失败: /{command}`、`field_user` `用户`、`field_channel` `频道`、`footer` `Guild ID: {id}`、`config_title` `自动审核配置已更新`、`field_actor` `操作者`、`config_footer` `网页控制台 · Guild ID: {id}`。出处 `rinbot/cogs/botlog.py`、`rinbot/rincore/embeds.py`、`website/routes.py`。

`preview.bot.serverlog`：`message_title` `消息被删除`、`field_author` `作者`、`field_channel` `频道`、`author_footer` `作者 ID: {id}`、`member_title` `成员加入`、`member_body` `{member} 加入了服务器`、`field_created` `账号创建于`、`field_count` `当前成员数`、`user_footer` `用户 ID: {id}`、`nick_title` `昵称变更`、`field_member` `成员`、`field_before` `之前`、`field_after` `之后`、`ban_title` `成员被封禁`、`ban_body` `**{user}** 被封禁`、`channel_title` `频道已创建`、`role_title` `身份组已创建`、`created_body` ``{mention}（`{name}`）``（两处出处）、`voice_title` `加入语音`、`voice_body` `{member} → {channel}`、`server_title` `服务器设置已更新`、`server_body` ``名称: `{before}` → `{after}` ``。出处 `rinbot/cogs/serverlog.py`。

契约表加：`serverlog.message`→`message_delete`/error、`serverlog.member`→`member_join`/success、`serverlog.member_update`→`nick_change`/warning、`serverlog.ban`→`member_ban`/error、`serverlog.channel`→`channel_create`/success、`serverlog.role`→`role_create`/success、`serverlog.voice`→`voice_join`/log、`serverlog.server`→`guild_update`/warning、`botlog.error`→error、`botlog.config`→success（这两条用 `LOG_LEVELS` 比对）。

版面：两页都是 `.editor-form`（页头、列表、事件日志页的提示）加 `preview_pane`。

内容按设计文档 6.5、6.6。昵称变更的 `成员` 字段不并排，`之前`、`之后` 并排。说明小字：`logs.no_channel`、`logs.disabled`、`logs.none_checked`、`botlog.no_such_logs`（“小凛目前没有这两类日志”，勾了警告或信息时出现一次）、`serverlog.one_each`（“每类只举一个例子”）。示例放 `preview.sample.logs.*`（被删的话、新频道、新身份组、语音频道、旧名、新名、昵称前后、账号创建于 “2 年前”、成员数 “128”、指令 `play`）。

- [ ] **Step 1: 写失败的测试**

```js
test('botlog: error and config show their sample entries', () => {
    // error：kind error，author '系统日志 · 错误'，title '出错了（错误编号 3F9A1C2E）'，description '指令执行失败: /play'，字段 用户、频道，footer 'Guild ID: 123456789012345678'
    // config：kind success，author '系统日志 · 配置变更'，title '自动审核配置已更新'，字段 操作者，footer '网页控制台 · Guild ID: 123456789012345678'
});
test('botlog: warning and info only add one note', () => {});
test('botlog: no channel, switch off, nothing checked each explain themselves', () => {});
test('serverlog: one embed per checked category, in page order', () => {});     // 标题顺序和 kinds 一致
test('serverlog: every category matches the contract kind', () => {});
test('serverlog: created channel shows the mention and the name as code', () => {});
test('serverlog: nickname entry has member, before, after', () => {});
test('serverlog: the one-example note closes the list', () => {});
test('serverlog: no channel, switch off, nothing checked each explain themselves', () => {});
```

模板断言：`test_editor_pages` 的名单是全部八页；六个 `{slug}-preview` 和 `{slug}-preview-content` 都在；八页的页头都在 `.editor-form` 里。

- [ ] **Step 2–4:** 确认失败 → 实现 → 三套测试通过。
- [ ] **Step 5: 提交** `feat: preview bot log and server log entries`。

### Task 8: 视觉检查（frontend-design 公开自查）

- [ ] 本地预览（`detail-preview`，5095 端口；改了模板要重启）里，六个页面和各标签页，在 1440、1200、1080、375 四个宽度、日间和夜间：`document.documentElement.scrollWidth <= innerWidth`；预览过高时在自己内部滚动；200 字的奖品不撑破。
- [ ] 每页截图，对照设计文档第 10 节逐条自查，把发现的问题和修正列给用户。修正并入一个 `style:` 或 `fix:` 提交。
- [ ] 三套测试最后再跑一遍，把结果如实报告。

## 自查记录

- 设计文档第 4 到 9 节都有对应任务；第 12 节的四个现有问题不在范围内，只在收尾时再提醒一次。
- 设计文档说文字分两组键，这里多了 `preview.sample.*`，原因见 Global Constraints。
- 设计文档第 8.4 条说“预览里的五种侧边色”，这里落在 `console.css` 的修饰类上，由根目录的 pytest 直接读样式表比对。
