"""小凛因为缺权限没做成的事，要写一条“警告”到系统日志，而不是只打印在服务器后台。

同一件事十分钟内只报一次：刷屏的人不会顺带把日志频道也刷了。
"""
import re
from types import SimpleNamespace

import aiosqlite
import discord
import pytest

import _botlog_helper
from cogs import automod, moderation
from cogs.moderation import Moderation


class _Log:
    """BotLog 的替身：记下每次写日志的 (服务器, 级别, 标题, 字段)。"""

    def __init__(self):
        self.sent = []

    async def log(self, guild_id, level, title, description="", **fields):
        self.sent.append((guild_id, level, title, fields))


def _bot(log):
    return SimpleNamespace(get_cog=lambda name: log if name == "BotLog" else None)


def _forbidden():
    return discord.Forbidden(SimpleNamespace(status=403, reason="Forbidden"), "missing permissions")


@pytest.fixture(autouse=True)
def _fresh_throttle(monkeypatch):
    _botlog_helper._last_warned.clear()
    clock = SimpleNamespace(now=1000.0)
    monkeypatch.setattr(_botlog_helper.time, "monotonic", lambda: clock.now)
    return clock


async def test_warn_once_reports_the_same_thing_once_per_window(_fresh_throttle):
    log = _Log()
    bot = _bot(log)
    await _botlog_helper.warn_once(bot, 1, "automod_mute", "标题", **{"成员": "<@5>"})
    await _botlog_helper.warn_once(bot, 1, "automod_mute", "标题", **{"成员": "<@6>"})
    assert log.sent == [(1, "warning", "标题", {"成员": "<@5>"})]
    await _botlog_helper.warn_once(bot, 1, "automod_message", "另一件事")
    await _botlog_helper.warn_once(bot, 2, "automod_mute", "标题")
    assert [(g, t) for g, _, t, _ in log.sent] == [(1, "标题"), (1, "另一件事"), (2, "标题")]
    _fresh_throttle.now += _botlog_helper.WARN_EVERY - 1
    await _botlog_helper.warn_once(bot, 1, "automod_mute", "标题")
    assert len(log.sent) == 3
    _fresh_throttle.now += 2
    await _botlog_helper.warn_once(bot, 1, "automod_mute", "标题")
    assert len(log.sent) == 4


async def test_a_warning_that_cannot_be_written_never_breaks_the_caller():
    """写警告的地方都在 except 里：日志频道也发不出去时，不能让异常打断原来的流程。"""

    class _Broken:
        async def log(self, *args, **kwargs):
            raise _forbidden()

    await _botlog_helper.warn_once(_bot(_Broken()), 1, "automod_mute", "标题")


async def test_warn_once_is_quiet_without_the_botlog_cog():
    await _botlog_helper.warn_once(SimpleNamespace(get_cog=lambda name: None), 1, "x", "标题")


async def test_automod_reports_a_mute_it_could_not_do():
    log = _Log()
    cog = automod.AutoMod.__new__(automod.AutoMod)
    cog.bot = _bot(log)

    async def timeout(until, reason=None):
        raise _forbidden()

    member = SimpleNamespace(guild=SimpleNamespace(id=7), mention="<@5>", timeout=timeout)
    await cog._mute_user(member, "刷屏", 300)
    assert log.sent == [(7, "warning", "自动审核没能禁言成员", {"成员": "<@5>", "原因": "小凛缺少“超时成员”权限，或者身份组排在这位成员下面"})]


async def test_automod_reports_a_message_it_could_not_handle():
    log = _Log()
    cog = automod.AutoMod.__new__(automod.AutoMod)
    cog.bot = _bot(log)
    channel = SimpleNamespace(id=9, mention="<#9>", guild=SimpleNamespace(id=7))
    await cog._warn_blocked(channel)
    assert log.sent == [(7, "warning", "自动审核没能处理一条消息", {"频道": "<#9>", "原因": "小凛在这个频道缺少“管理消息”或“发送消息”权限"})]
    # 清理刷屏消息时拿到的频道可能不带 guild，这时由调用处给
    _botlog_helper._last_warned.clear()
    await cog._warn_blocked(SimpleNamespace(id=9), SimpleNamespace(id=8))
    assert log.sent[-1] == (8, "warning", "自动审核没能处理一条消息", {"频道": "<#9>", "原因": "小凛在这个频道缺少“管理消息”或“发送消息”权限"})


def test_automod_never_swallows_a_permission_failure_in_silence():
    """on_message 里每个 except discord.Forbidden 都要报出来，不能只 pass 或 print。"""
    with open(automod.__file__, encoding="utf-8") as f:
        source = f.read()
    body = source[source.index("async def on_message"):]
    handlers = re.findall(r"except discord\.Forbidden:\n((?:[ \t]+.*\n)+?)(?=[ \t]*\S)", body)
    assert handlers, "没有找到权限失败的处理"
    for handler in re.findall(r"except discord\.Forbidden:\n\s+(.*)", body):
        assert handler.startswith("await self._warn_blocked("), handler


@pytest.mark.parametrize("key, action, title", [
    ("warn_ban_threshold", "ban", "警告次数到了，但自动封禁没有成功"),
    ("warn_kick_threshold", "kick", "警告次数到了，但自动踢出没有成功"),
    ("warn_mute_threshold", "timeout", "警告次数到了，但自动禁言没有成功"),
])
async def test_moderation_reports_an_automatic_action_it_could_not_do(tmp_path, monkeypatch, key, action, title):
    path = str(tmp_path / "mod.db")
    monkeypatch.setattr(moderation, "DB_PATH", path)
    async with aiosqlite.connect(path) as db:
        await db.execute("CREATE TABLE warnings (guild_id INTEGER, user_id INTEGER)")
        await db.executemany("INSERT INTO warnings VALUES (?, ?)", [(1, 5)] * 3)
        await db.commit()
    log = _Log()
    cog = Moderation(_bot(log))

    async def config(_guild_id):
        return {"warn_ban_threshold": 0, "warn_kick_threshold": 0, "warn_mute_threshold": 0, "warn_mute_duration": 600, key: 3}

    cog._get_config = config

    async def refuse(*args, **kwargs):
        raise _forbidden()

    member = SimpleNamespace(id=5, mention="<@5>", **{action: refuse})
    assert await cog._check_warn_thresholds(SimpleNamespace(id=1, me=SimpleNamespace(id=99)), member) is None
    assert log.sent == [(1, "warning", title, {"成员": "<@5>", "原因": "小凛缺少相应的权限，或者身份组排在这位成员下面"})]
