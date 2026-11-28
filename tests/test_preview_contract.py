"""控制台右侧的消息预览把机器人的原话抄了一份放在 website/i18n/zh.json 的 preview.bot.* 里。

这里逐条核对那份抄写：每个键都要登记出处（机器人源文件里的字符串字面量），
两边把占位符抹平后必须一字不差。机器人改了措辞而预览没跟上，或者预览里多写了
一句机器人不会说的话，这个文件会失败。
"""
import json
import os
import re

import pytest

from rincore.durations import format_duration
from rincore.embeds import COLORS, EVENT_KINDS, LOG_LEVELS, giveaway_running, giveaway_won

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

EMBEDS = "rinbot/rincore/embeds.py"
CASES = "rinbot/rincore/cases.py"
DURATIONS = "rinbot/rincore/durations.py"
GIVEAWAY = "rinbot/cogs/giveaway.py"
MODERATION = "rinbot/cogs/moderation.py"
LEVELING = "rinbot/cogs/leveling.py"
AUTOMOD = "rinbot/cogs/automod.py"
BOTLOG = "rinbot/cogs/botlog.py"
SERVERLOG = "rinbot/cogs/serverlog.py"
ROUTES = "website/routes.py"

# 键（去掉 preview.bot. 前缀）-> [(源文件, 源码里那个字符串字面量引号之间的内容)]
SOURCES: dict[str, list[tuple[str, str]]] = {
    "giveaway.title": [(EMBEDS, "抽奖：{prize}")],
    "giveaway.winners": [(EMBEDS, "中奖人数")],
    "giveaway.winners_value": [(EMBEDS, "{winners} 人")],
    "giveaway.ends": [(EMBEDS, "结束时间")],
    "giveaway.ends_value": [(EMBEDS, "<t:{end_ts}:R>（<t:{end_ts}:f>）")],
    "giveaway.host": [(EMBEDS, "发起人")],
    "giveaway.requirement": [(EMBEDS, "参加条件")],
    "giveaway.requirement_value": [(EMBEDS, "需要 <@&{role_id}>")],
    "giveaway.footer": [(EMBEDS, "点下方按钮参加")],
    "giveaway.button": [(GIVEAWAY, "🎉 参加抽奖!"), (ROUTES, "🎉 参加抽奖!")],
    "moderation.warned": [(MODERATION, r"⚠️ **{member}** 已被警告。(第 {total} 次 | 案件 #{case_id})\n📝 原因: {reason}")],
    "moderation.auto_mute": [(MODERATION, "🔇 {member.mention} 的警告数已达 {count} 次，已自动禁言 {duration_text}。")],
    "moderation.auto_kick": [(MODERATION, "👢 {member.mention} 的警告数已达 {count} 次，已自动踢出。")],
    "moderation.auto_ban": [(MODERATION, "🔨 {member.mention} 的警告数已达 {count} 次，已自动封禁。")],
    "moderation.case_title": [(MODERATION, "案件 #{case['case_no']}：{ACTION_NAMES.get(case['action'], case['action'])}")],
    "moderation.action_warn": [(CASES, "警告")],
    "moderation.action_mute": [(CASES, "禁言")],
    "moderation.action_kick": [(CASES, "踢出")],
    "moderation.action_ban": [(CASES, "封禁")],
    "moderation.field_member": [(MODERATION, "成员")],
    "moderation.field_member_value": [(MODERATION, "<@{case['user_id']}>（{case['user_id']}）")],
    "moderation.field_moderator": [(MODERATION, "管理员")],
    "moderation.field_duration": [(MODERATION, "时长")],
    "moderation.field_reason": [(MODERATION, "原因")],
    "moderation.reason_mute": [(MODERATION, "警告数达到阈值自动禁言 ({count}次警告)")],
    "moderation.reason_kick": [(MODERATION, "警告数达到阈值自动踢出 ({count}次警告)")],
    "moderation.reason_ban": [(MODERATION, "警告数达到阈值自动封禁 ({count}次警告)")],
    "leveling.notice": [(LEVELING, "🎉 恭喜 **{message.author.mention}**！你升级到了 **Level {new_level}**！✨")],
    "automod.spam": [(AUTOMOD, "🔇 {message.author.mention} 因刷屏被小凛禁言 {format_duration(mute_dur)}。")],
    "automod.repeat": [(AUTOMOD, "⚠️ {message.author.mention} 请不要发送重复消息。")],
    "automod.badword": [(AUTOMOD, "⚠️ {message.author.mention} 你的消息包含违禁内容，已被小凛删除。")],
    "automod.link": [(AUTOMOD, "🔗 {message.author.mention} 不允许在此发送链接。")],
    "automod.caps": [(AUTOMOD, "📢 {message.author.mention} 请不要使用过多大写字母。")],
    "automod.log_spam": [(AUTOMOD, "自动审核：刷屏")],
    "automod.log_repeat": [(AUTOMOD, "自动审核：重复消息")],
    "automod.log_badword": [(AUTOMOD, "自动审核：违禁词")],
    "automod.log_link": [(AUTOMOD, "自动审核：链接")],
    "automod.log_caps": [(AUTOMOD, "自动审核：大写")],
    "automod.field_member": [(AUTOMOD, "成员")],
    "automod.field_channel": [(AUTOMOD, "频道")],
    "automod.field_action": [(AUTOMOD, "处理")],
    "automod.field_action_value": [(AUTOMOD, "禁言 {format_duration(mute_dur)}")],
    "duration.days": [(DURATIONS, "{d}天")],
    "duration.hours": [(DURATIONS, "{h}小时")],
    "duration.minutes": [(DURATIONS, "{m}分钟")],
    "duration.seconds": [(DURATIONS, "{s}秒")],
    "automod.field_content": [(AUTOMOD, "内容")],
    "automod.field_word": [(AUTOMOD, "触发词")],
    "automod.field_word_value": [(AUTOMOD, "||{word}||")],
    "automod.field_link": [(AUTOMOD, "链接")],
    "botlog.author": [(BOTLOG, "系统日志 · {label}"), (ROUTES, "系统日志 · {label}")],
    "botlog.level_error": [(EMBEDS, "错误")],
    "botlog.level_config": [(EMBEDS, "配置变更")],
    "botlog.level_warning": [(EMBEDS, "警告")],
    "botlog.warn_title": [(AUTOMOD, "自动审核没能禁言成员")],
    "botlog.warn_reason": [(AUTOMOD, "小凛缺少“超时成员”权限，或者身份组排在这位成员下面")],
    "botlog.field_member": [(AUTOMOD, "成员")],
    "botlog.field_reason": [(AUTOMOD, "原因")],
    "botlog.error_title": [(BOTLOG, "出错了（错误编号 {error_id}）")],
    "botlog.error_body": [(BOTLOG, "指令执行失败: /{cmd}")],
    "botlog.field_user": [(BOTLOG, "用户")],
    "botlog.field_channel": [(BOTLOG, "频道")],
    "botlog.footer": [(BOTLOG, "Guild ID: {guild_id}")],
    "botlog.config_title": [(ROUTES, "自动审核配置已更新")],
    "botlog.field_actor": [(ROUTES, "操作者")],
    "botlog.config_footer": [(ROUTES, "网页控制台 · Guild ID: {guild_id}")],
    "serverlog.message_title": [(SERVERLOG, "消息被删除")],
    "serverlog.field_author": [(SERVERLOG, "作者")],
    "serverlog.field_channel": [(SERVERLOG, "频道")],
    "serverlog.author_footer": [(SERVERLOG, "作者 ID: {message.author.id}")],
    "serverlog.member_title": [(SERVERLOG, "成员加入")],
    "serverlog.member_body": [(SERVERLOG, "{member.mention} 加入了服务器")],
    "serverlog.field_created": [(SERVERLOG, "账号创建于")],
    "serverlog.field_count": [(SERVERLOG, "当前成员数")],
    "serverlog.user_footer": [(SERVERLOG, "用户 ID: {member.id}")],
    "serverlog.nick_title": [(SERVERLOG, "昵称变更")],
    "serverlog.field_member": [(SERVERLOG, "成员")],
    "serverlog.field_before": [(SERVERLOG, "之前")],
    "serverlog.field_after": [(SERVERLOG, "之后")],
    "serverlog.ban_title": [(SERVERLOG, "成员被封禁")],
    "serverlog.ban_body": [(SERVERLOG, "**{user}** 被封禁")],
    "serverlog.channel_title": [(SERVERLOG, "频道已创建")],
    "serverlog.role_title": [(SERVERLOG, "身份组已创建")],
    "serverlog.created_body": [(SERVERLOG, "{channel.mention}（`{channel.name}`）"), (SERVERLOG, "{role.mention}（`{role.name}`）")],
    "serverlog.voice_title": [(SERVERLOG, "加入语音")],
    "serverlog.voice_body": [(SERVERLOG, "{member.mention} → {after.channel.mention}")],
    "serverlog.server_title": [(SERVERLOG, "服务器设置已更新")],
    "serverlog.server_body": [(SERVERLOG, "名称: `{before.name}` → `{after.name}`")],
}


def _read(relative: str) -> str:
    with open(os.path.join(ROOT, *relative.split("/")), encoding="utf-8") as f:
        return f.read()


def _flatten(node: dict, prefix: str = "") -> dict:
    out = {}
    for key, value in node.items():
        if isinstance(value, dict):
            out.update(_flatten(value, f"{prefix}{key}."))
        else:
            out[prefix + key] = value
    return out


BOT_STRINGS = _flatten(json.loads(_read("website/i18n/zh.json"))["preview"].get("bot", {}))
CONTRACT = json.loads(_read("tests/preview_contract.json"))


def norm(text: str) -> str:
    """把两边的占位符抹成 {}：Discord 的时间、提及写法连同里面的变量算一个占位符。"""
    text = text.replace("\\n", "\n")
    return re.sub(r"<t:\{[^}]*\}:[A-Za-z]>|<[@#]&?\{[^}]*\}>|\{[^}]*\}", "{}", text)


def test_every_bot_string_has_a_source():
    assert sorted(BOT_STRINGS) == sorted(SOURCES)


@pytest.mark.parametrize("key", sorted(SOURCES))
def test_bot_strings_match_the_source(key):
    for path, literal in SOURCES[key]:
        assert f'"{literal}"' in _read(path), f"{path} 里找不到这句原话"
        assert norm(BOT_STRINGS[key]) == norm(literal)


def test_embed_colours_match():
    css = _read("website/static/css/console.css")
    shown = dict(re.findall(r"\.preview-embed--([a-z]+)\s*\{\s*border-left-color:\s*(#[0-9A-F]{6})", css))
    shown["info"] = re.search(r"\n\.preview-embed\s*\{[^}]*border-left:\s*4px solid (#[0-9A-F]{6})", css).group(1)
    assert shown == {kind: f"#{value:06X}" for kind, value in COLORS.items()}


def test_giveaway_embed_shape():
    strings = {key.split(".", 1)[1]: value for key, value in BOT_STRINGS.items() if key.startswith("giveaway.")}
    card = giveaway_running("耳机", 2, 1800000000, host_id=11, role_id=22)
    assert card["color"] == COLORS["info"]
    assert card["title"] == strings["title"].format(prize="耳机")
    assert [f["name"] for f in card["fields"]] == [strings[k] for k in ("winners", "ends", "host", "requirement")]
    assert all(f["inline"] for f in card["fields"])
    assert card["fields"][0]["value"] == strings["winners_value"].format(n=2)
    assert card["footer"]["text"] == strings["footer"]
    assert "description" not in card
    plain = giveaway_running("耳机", 2, 1800000000)
    assert [f["name"] for f in plain["fields"]] == [strings["winners"], strings["ends"]]


@pytest.mark.parametrize("key", sorted(CONTRACT["kinds"]))
def test_event_kinds(key):
    expected = CONTRACT["kinds"][key]
    if key.startswith("botlog."):
        assert LOG_LEVELS[key.split(".")[1]][0] == expected
    else:
        assert EVENT_KINDS[CONTRACT["events"][key]] == expected


def _outcome(count: int, mute: int, kick: int, ban: int):
    """和 Moderation._check_warn_thresholds 同样的先后：封禁、踢出、禁言，命中第一个就停。"""
    if ban > 0 and count >= ban:
        return "ban"
    if kick > 0 and count >= kick:
        return "kick"
    if mute > 0 and count >= mute and count % mute == 0:
        return "mute"
    return None


@pytest.mark.parametrize("case", CONTRACT["warn_cases"], ids=lambda c: f"{c['mute']}/{c['kick']}/{c['ban']}@{c['n']}")
def test_warn_cases_follow_the_bot(case):
    assert _outcome(case["n"], case["mute"], case["kick"], case["ban"]) == case["expect"]


def test_threshold_order_in_source():
    """上面那份参照实现抄的是这个函数的判断顺序；顺序或条件一变，这里先失败。"""
    source = _read(MODERATION)
    body = source[source.index("async def _check_warn_thresholds"):]
    body = body[: body.index("\n    @", 10)]
    checks = [
        "if ban_threshold > 0 and count >= ban_threshold:",
        "if kick_threshold > 0 and count >= kick_threshold:",
        "mute_threshold > 0",
        "and count >= mute_threshold",
        "and count % mute_threshold == 0",
    ]
    positions = [body.index(check) for check in checks]
    assert positions == sorted(positions)
    assert body.count("return f\"") == 3


# 上面只核对措辞。下面核对每条消息的“形状”：用的是哪种事件颜色、字段的先后、哪个字段不并排、页脚。
# 每项是 (源文件, 文件里只出现一次的定位句, 定位句前后必须按这个顺序出现的片段)。
# 预览那边的形状由 website/tests/preview_pages.test.cjs 逐条断言；两边照的是同一份机器人源码。
SHAPES = [
    ("moderation case", MODERATION, "def _case_embed", [
        """("成员", f"<@{case['user_id']}>（{case['user_id']}）"),""",
        """("管理员", f"<@{case['mod_id']}>"),""",
        """("时长", case["duration"]),""",
        """("原因", case["reason"], False),""",
        """EVENT_KINDS.get(case["action"], "log"),""",
    ]),
    ("automod spam", AUTOMOD, '"自动审核：刷屏"', [
        'event_kind("automod"),', '"自动审核：刷屏"', '("成员", message.author.mention),', '("频道", message.channel.mention),',
        '("处理", f"禁言 {format_duration(mute_dur)}"),',
    ]),
    ("automod repeat", AUTOMOD, '"自动审核：重复消息"', [
        'event_kind("automod"),', '"自动审核：重复消息"', '("成员", message.author.mention),', '("频道", message.channel.mention),',
        '("内容", content[:100], False),',
    ]),
    ("automod badword", AUTOMOD, '"自动审核：违禁词"', [
        'event_kind("automod"),', '"自动审核：违禁词"', '("成员", message.author.mention),', '("频道", message.channel.mention),',
        '("触发词", f"||{word}||"),',
    ]),
    ("automod link", AUTOMOD, '"自动审核：链接"', [
        'event_kind("automod"),', '"自动审核：链接"', '("成员", message.author.mention),', '("频道", message.channel.mention),',
        '("链接", url[:100], False),',
    ]),
    ("automod caps", AUTOMOD, '"自动审核：大写"', [
        'event_kind("automod"),', '"自动审核：大写"', '("成员", message.author.mention),', '("频道", message.channel.mention),',
        '("内容", text[:100], False),',
    ]),
    ("botlog entry", BOTLOG, 'author=f"系统日志 · {label}"', [
        "fields=[(k, v) for k, v in fields.items()],", 'author=f"系统日志 · {label}"', 'footer=f"Guild ID: {guild_id}",',
    ]),
    ("botlog warning", AUTOMOD, '"自动审核没能禁言成员"', [
        'warn_once(', '"automod_mute",', '"自动审核没能禁言成员"', '"成员": member.mention,',
        '"原因": "小凛缺少“超时成员”权限，或者身份组排在这位成员下面",',
    ]),
    ("botlog error", BOTLOG, 'f"指令执行失败: /{cmd}"', [
        'f"指令执行失败: /{cmd}"', '"用户": ctx.author.mention,', '"频道": getattr(ctx.channel, "mention", "私信"),',
    ]),
    ("site config entry", ROUTES, 'footer=f"网页控制台 · Guild ID: {guild_id}"', [
        'fields=[("操作者", actor)] + list(fields.items()),', 'author=f"系统日志 · {label}"', 'footer=f"网页控制台 · Guild ID: {guild_id}"',
    ]),
    ("site giveaway button", ROUTES, '"label": "🎉 参加抽奖!"', ['"style": 3,', '"label": "🎉 参加抽奖!"']),
    ("bot giveaway button", GIVEAWAY, 'label="🎉 参加抽奖!"', ['label="🎉 参加抽奖!"', "style=discord.ButtonStyle.success,"]),
    ("moderation auto mute", MODERATION, 'f"警告数达到阈值自动禁言 ({count}次警告)"', [
        "duration_text = durations.format_duration(mute_duration)", 'f"警告数达到阈值自动禁言 ({count}次警告)"', "duration_text,",
    ]),
    ("serverlog message", SERVERLOG, '"消息被删除"', [
        'fields = [("作者", message.author.mention), ("频道", message.channel.mention)]', 'event_kind("message_delete"),', '"消息被删除"',
        'footer=f"作者 ID: {message.author.id}",',
    ]),
    ("serverlog member", SERVERLOG, '"成员加入"', [
        'event_kind("member_join"),', '"成员加入"', 'f"{member.mention} 加入了服务器",',
        '("账号创建于", discord.utils.format_dt(member.created_at, "R")),', '("当前成员数", str(member.guild.member_count)),',
        'footer=f"用户 ID: {member.id}",',
    ]),
    ("serverlog nickname", SERVERLOG, '"昵称变更"', [
        'event_kind("nick_change"),', '"昵称变更"', '("成员", after.mention, False),', '("之前", before.nick or "*（无）*"),',
        '("之后", after.nick or "*（无）*"),', 'footer=f"用户 ID: {after.id}",',
    ]),
    ("serverlog ban", SERVERLOG, '"成员被封禁"', [
        'event_kind("member_ban"), "成员被封禁", f"**{user}** 被封禁", fields=fields, footer=f"用户 ID: {user.id}"',
    ]),
    ("serverlog channel", SERVERLOG, '"频道已创建"', [
        'event_kind("channel_create"),', '"频道已创建"', 'f"{channel.mention}（`{channel.name}`）",',
    ]),
    ("serverlog role", SERVERLOG, '"身份组已创建"', [
        'event_kind("role_create"),', '"身份组已创建"', 'f"{role.mention}（`{role.name}`）",',
    ]),
    ("serverlog voice", SERVERLOG, '"加入语音"', [
        'kind, title = event_kind("voice_join"), "加入语音"', 'text = f"{member.mention} → {after.channel.mention}"',
        'card = embed(kind, title, text, footer=f"用户 ID: {member.id}")',
    ]),
    ("serverlog server", SERVERLOG, '"服务器设置已更新"', [
        'changes.append(f"名称: `{before.name}` → `{after.name}`")', r'card = embed(event_kind("guild_update"), "服务器设置已更新", "\n".join(changes))',
    ]),
]
SHAPE_WINDOW = 900  # 一条消息的代码不会比这更长；定位句前后各看这么多字符


@pytest.mark.parametrize("name, path, anchor, pieces", SHAPES, ids=[shape[0] for shape in SHAPES])
def test_message_shapes_match_the_source(name, path, anchor, pieces):
    source = _read(path)
    assert source.count(anchor) == 1, f"{path} 里的定位句应当只出现一次：{anchor}"
    at = source.index(anchor)
    window = source[max(0, at - SHAPE_WINDOW): at + SHAPE_WINDOW]
    position = 0
    for piece in pieces:
        found = window.find(piece, position)
        assert found != -1, f"{name}: 没有按顺序找到 {piece}"
        position = found + len(piece)


@pytest.mark.parametrize("case", CONTRACT["duration_cases"], ids=lambda c: str(c["seconds"]))
def test_duration_cases_follow_the_bot(case):
    """预览用同一张表核对自己拼出来的时长（website/tests/preview_pages.test.cjs）。"""
    assert format_duration(case["seconds"]) == case["text"]


def test_giveaway_winner_notice_leaves_out_an_unknown_host():
    """网页发起的抽奖可能拿不到发起人（存成 0）；这时不能让人去联系 <@0>。"""
    known = giveaway_won("耳机", [11, 22], 33)
    assert known == "🎉 恭喜 <@11>, <@22> 赢得了 **耳机**！\n请联系 <@33> 领取奖品。"
    for host in (0, None):
        text = giveaway_won("耳机", [11], host)
        assert text == "🎉 恭喜 <@11> 赢得了 **耳机**！"
        assert "<@0>" not in text and "None" not in text


def test_giveaway_cog_uses_the_shared_winner_notice():
    source = _read(GIVEAWAY)
    assert "giveaway_won(" in source
    assert "请联系 <@{host_id}>" not in source
