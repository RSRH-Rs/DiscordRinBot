# cogs/_botlog_helper.py
# 给其他 cog 用的便捷函数,统一 config 等级日志写法

import time

from _messages import block_notice, send_notice

# 同一个服务器的同一件事，这么多秒内只报一次（刷屏的人不该顺带把日志频道也刷了）
WARN_EVERY = 600
_last_warned: dict[tuple[int, str], float] = {}


async def audit(bot, guild_id: int, title: str, **fields):
    """写一条 config 等级的系统日志(若未启用 BotLog 或未配置则静默)"""
    cog = bot.get_cog("BotLog")
    if cog:
        await cog.log(guild_id, "config", title, **fields)


async def warn(bot, guild_id: int, title: str, **fields):
    """写一条 warning 等级的系统日志"""
    cog = bot.get_cog("BotLog")
    if cog:
        await cog.log(guild_id, "warning", title, **fields)


async def warn_once(bot, guild_id: int, key: str, title: str, **fields):
    """小凛因为缺权限没做成的事：写一条 warning 等级的系统日志，同一件事 WARN_EVERY 秒内只写一次。

    key 用来区分“同一件事”，例如 automod_mute。
    """
    now = time.monotonic()
    last = _last_warned.get((guild_id, key))
    if last is not None and now - last < WARN_EVERY:
        return
    _last_warned[(guild_id, key)] = now
    # 调用处都在 except 里：日志也写不出去时，不能再抛异常打断原来的流程
    try:
        await warn(bot, guild_id, title, **fields)
    except Exception as e:
        print(f"[botlog] 警告没能写进系统日志：{title}（{e!r}）")


async def info(bot, guild_id: int, title: str, **fields):
    """写一条 info 等级的系统日志"""
    cog = bot.get_cog("BotLog")
    if cog:
        await cog.log(guild_id, "info", title, **fields)


async def error(bot, guild_id: int, title: str, **fields):
    """写一条 error 等级的系统日志"""
    cog = bot.get_cog("BotLog")
    if cog:
        await cog.log(guild_id, "error", title, **fields)


async def check_component(bot, interaction) -> bool:
    """按钮/下拉等组件交互的统一拦截：黑名单/维护模式/全局禁用时 ephemeral 拒绝并返回 False。
    GlobalSettings 未加载时放行（与指令侧一致）。"""
    cog = bot.get_cog("GlobalSettings")
    if cog is None:
        return True
    block = cog.blocked_reason(interaction.user.id)
    if block is None:
        return True
    try:
        await send_notice(interaction, block_notice(block, component=True))
    except Exception:
        pass
    return False
