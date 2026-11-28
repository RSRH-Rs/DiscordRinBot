/* Giveaway preview: the running-giveaway message Rin posts, built from the form as it is typed. */
(() => {
    const kit = window.PreviewKit;
    const el = id => document.getElementById(id);
    // [unit, seconds in it, used below this many seconds]: Discord's <t:…:R> switches units early (22 hours already reads as a day).
    const UNITS = [['second', 1, 45], ['minute', 60, 45 * 60], ['hour', 3600, 22 * 3600], ['day', 86400, 26 * 86400], ['month', 2592000, 320 * 86400], ['year', 31536000, Infinity]];

    function relative(ms) {
        const seconds = Math.round(ms / 1000);
        const [unit, size] = UNITS.find(([, , below]) => Math.abs(seconds) < below);
        return new Intl.RelativeTimeFormat('zh-CN', {numeric: 'always'}).format(Math.round(seconds / size), unit);
    }
    const full = ms => new Date(ms).toLocaleString('zh-CN', {dateStyle: 'long', timeStyle: 'short'});

    function model(state, t) {
        const bot = key => t('preview.bot.giveaway.' + key);
        const running = Number.isFinite(state.end) && state.end > state.now;
        const winners = Math.max(0, Math.floor(state.winners) || 0);
        const fields = [
            {name: bot('winners'), value: kit.segments(bot('winners_value'), {n: winners}), inline: true},
            {name: bot('ends'), value: running ? kit.segments(bot('ends_value'), {relative: relative(state.end - state.now), full: full(state.end)}) : [{text: '—'}], inline: true},
        ];
        if (state.host) fields.push({name: bot('host'), value: kit.segments('{host}', {host: kit.mention('@' + state.host)}), inline: true});
        if (state.role) fields.push({name: bot('requirement'), value: kit.segments(bot('requirement_value'), {role: kit.mention('@' + state.role)}), inline: true});
        const embed = {
            kind: 'info',
            title: kit.plain(kit.segments(bot('title'), {prize: state.prize || t('preview.sample.giveaway.prize')})),
            fields, footer: bot('footer'),
        };
        if (!state.prize) embed.titleMuted = true;
        const blocks = [
            state.channel ? {type: 'channel', name: state.channel} : {type: 'note', text: t('preview.note.no_channel')},
            {type: 'chat', messages: [{from: 'bot', embeds: [embed], button: bot('button')}]},
        ];
        if (!running) blocks.push({type: 'note', text: t('preview.note.giveaway.no_end')});
        // The site refuses anything outside 1 to 20, so say so rather than tidy the number up.
        if (winners < 1 || winners > 20) blocks.push({type: 'note', text: t('preview.note.giveaway.bad_winners'), tone: 'warn'});
        return blocks;
    }
    model.relative = relative;

    function read() {
        const end = new Date(el('gw-end').value).getTime();
        return {
            prize: el('gw-prize').value.trim(), winners: kit.number('gw-winners'),
            channel: kit.picked('gw-ch'), role: kit.picked('gw-role'),
            end: Number.isFinite(end) ? end : null, now: Date.now(),
            // Discord shows a mention by display name; the body carries it, the sidebar only has the username.
            host: document.body?.dataset.userDisplay || document.querySelector('.user-name')?.textContent.trim() || '',
        };
    }

    kit.register('giveaway', {read, model});
})();
