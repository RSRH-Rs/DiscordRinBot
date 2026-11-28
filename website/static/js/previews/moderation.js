/* Moderation preview: what Rin replies when warnings pile up, worked out from the three thresholds. */
(() => {
    const kit = window.PreviewKit;
    const KINDS = {warn: 'warning', mute: 'warning', kick: 'error', ban: 'error'};
    const whole = value => Math.max(0, Math.floor(Number(value)) || 0);

    // Same order as the bot's _check_warn_thresholds: ban, then kick, then mute; the first hit wins.
    function outcome(n, limits) {
        const mute = whole(limits.mute), kick = whole(limits.kick), ban = whole(limits.ban);
        if (ban > 0 && n >= ban) return 'ban';
        if (kick > 0 && n >= kick) return 'kick';
        if (mute > 0 && n >= mute && n % mute === 0) return 'mute';
        return null;
    }
    // The first warning count at which each outcome happens. An outcome that happens at all first happens at its own
    // threshold: a ban or kick set at or below it would already have taken that count, and every later one.
    function ladder(limits) {
        const at = {mute: whole(limits.mute), kick: whole(limits.kick), ban: whole(limits.ban)};
        const reached = kind => at[kind] > 0 && outcome(at[kind], limits) === kind;
        const steps = ['mute', 'kick', 'ban'].filter(reached).map(kind => ({n: at[kind], outcome: kind})).sort((a, b) => a.n - b.n);
        if (!steps.length) steps.push({n: 1, outcome: null});
        return {
            steps,
            repeatMute: reached('mute') && outcome(2 * at.mute, limits) === 'mute',
            unreachable: ['mute', 'kick'].filter(kind => at[kind] > 0 && !reached(kind)),
        };
    }

    function model(state, t) {
        const bot = key => t('preview.bot.moderation.' + key);
        const note = (key, vars, tone) => ({type: 'note', text: t('preview.note.moderation.' + key, vars), ...(tone ? {tone} : {})});
        const target = kit.people.reaper.name, pinged = kit.mention('@' + target);
        const minutes = Math.floor(whole(state.duration) / 60), reason = t('preview.sample.moderation.reason');
        const {steps, repeatMute, unreachable} = ladder(state);

        const blocks = [];
        for (const step of steps) {
            const reply = kit.segments(bot('warned'), {member: target, n: step.n, case: 12, reason});
            if (step.outcome) reply.push({text: '\n'}, ...kit.segments(bot('auto_' + step.outcome), {member: pinged, n: step.n, minutes}));
            blocks.push(note('at', {n: step.n}), {type: 'chat', messages: [{from: 'bot', text: reply}]});
            if (step.outcome === 'mute' && repeatMute) blocks.push(note('repeat', {n: step.n}));
        }
        for (const kind of unreachable) blocks.push(note('unreachable_' + kind, {}, 'warn'));
        if (!steps[0].outcome) blocks.push(note('no_auto'));
        if (!state.log) { blocks.push(note('no_log')); return blocks; }

        // The log channel gets one case per action: the warning itself, then the automatic action as Rin's own case.
        const first = steps[0];
        const caseCard = (number, action, moderator, why) => ({
            kind: KINDS[action],
            title: kit.plain(kit.segments(bot('case_title'), {case: number, action: bot('action_' + action)})),
            fields: [
                {name: bot('field_member'), value: kit.segments(bot('field_member_value'), {member: pinged, id: t('preview.sample.id')}), inline: true},
                {name: bot('field_moderator'), value: kit.segments('{who}', {who: kit.mention('@' + moderator)}), inline: true},
                ...(action === 'mute' ? [{name: bot('field_duration'), value: kit.segments(bot('field_duration_value'), {minutes}), inline: true}] : []),
                {name: bot('field_reason'), value: [{text: why}], inline: false},
            ],
        });
        const cards = [caseCard(12, 'warn', kit.people.ame.name, reason)];
        if (first.outcome) cards.push(caseCard(13, first.outcome, t('preview.sample.bot'), kit.plain(kit.segments(bot('reason_' + first.outcome), {n: first.n}))));
        blocks.push({type: 'channel', name: state.log}, {type: 'chat', messages: [{from: 'bot', embeds: cards}]});
        return blocks;
    }
    model.outcome = outcome;
    model.ladder = ladder;

    const read = () => ({log: kit.picked('mod-log'), mute: kit.number('mod-mt'), duration: kit.number('mod-md'), kick: kit.number('mod-kt'), ban: kit.number('mod-bt')});

    kit.register('moderation', {read, model});
})();
