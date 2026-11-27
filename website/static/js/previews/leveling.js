/* Leveling preview: the level-up notice and where it goes. Reward roles are granted silently, so they get a note, never a message. */
(() => {
    const kit = window.PreviewKit;
    const el = id => document.getElementById(id);

    function model(state, t) {
        if (state.tab === 'board') return null;
        const note = (key, vars) => ({type: 'note', text: t('preview.note.leveling.' + key, vars)});
        const rewards = state.rewards.filter(reward => reward.role && Number.isFinite(reward.level) && reward.level >= 1).sort((a, b) => a.level - b.level);
        const level = rewards[0]?.level ?? 2;

        const blocks = [];
        if (!state.enabled) blocks.push(note('disabled'));
        if (state.mode === 'off') blocks.push(note('off'));
        else if (state.mode === 'channel' && !state.channel) blocks.push(note('no_channel'));
        else blocks.push(
            state.mode === 'channel' ? {type: 'channel', name: state.channel} : {type: 'channel', name: t('preview.note.leveling.here'), generic: true},
            {type: 'chat', messages: [{from: 'bot', text: kit.segments(t('preview.bot.leveling.notice'), {member: kit.mention('@' + kit.people.sk8.name), level})}]},
        );
        if (rewards.length) blocks.push(note('reward', {level, role: rewards[0].role}));
        return blocks;
    }

    const read = () => ({
        enabled: kit.checked('lv-enabled'), tab: kit.tab('leveling') || 'settings', mode: el('lv-mode').value, channel: kit.picked('lv-channel'),
        rewards: [...el('lv-rewards').querySelectorAll('.lv-reward')].map(row => {
            const role = row.querySelector('.lv-role');
            return {
                level: Math.floor(Number(row.querySelector('.lv-level').value)),
                role: role.value && role.value !== '0' ? (role.selectedOptions[0]?.textContent || '').replace(/^@\s*/, '').trim() || null : null,
            };
        }),
    });

    kit.register('leveling', {read, model, watch: ['lv-rewards']});
})();
