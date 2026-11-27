/* AutoMod preview: for each rule that is on in the open tab, a member's message being removed and Rin's notice. */
(() => {
    const kit = window.PreviewKit;
    const el = id => document.getElementById(id);
    const TABS = {rules: ['spam', 'caps', 'repeat'], words: ['badword'], links: ['link']};
    const LINK = 'https://example.com/free-nitro';
    const or = (value, fallback) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.floor(Number(value)) : fallback);

    function model(state, t) {
        const bot = key => t('preview.bot.automod.' + key);
        const note = (key, vars) => ({type: 'note', text: t('preview.note.automod.' + key, vars)});
        const sample = key => t('preview.sample.automod.' + key);
        const offender = kit.mention('@' + kit.people.reaper.name);
        const minutes = Math.floor(or(state.spam.mute, 300) / 60);
        const word = state.badwords.words[0];

        // rule -> [is it on, caption above the scene, what the member wrote, third field of the log entry]
        const rules = {
            spam: [state.spam.on, note('spam_caption', {seconds: or(state.spam.seconds, 5), count: or(state.spam.count, 5)}), sample('spam'),
                {name: bot('field_action'), value: kit.segments(bot('field_action_value'), {minutes}), inline: true}],
            caps: [state.caps.on, note('caps_caption'), sample('caps'), {name: bot('field_content'), value: [{text: sample('caps')}], inline: false}],
            repeat: [state.repeat.on, note('repeat_caption', {times: or(state.repeat.times, 3)}), sample('repeat'),
                {name: bot('field_content'), value: [{text: sample('repeat')}], inline: false}],
            badword: [state.badwords.on && Boolean(word), note('badword_caption'), word,
                {name: bot('field_word'), value: kit.segments(bot('field_word_value'), {word}), inline: true}],
            link: [state.links.on, note('link_caption'), kit.plain(kit.segments(sample('link'), {url: LINK})), {name: bot('field_link'), value: [{text: LINK}], inline: false}],
        };
        const shown = (TABS[state.tab] || TABS.rules).filter(rule => rules[rule][0]);

        const blocks = [];
        if (!state.enabled) blocks.push(note('disabled'));
        for (const rule of shown) {
            const [, caption, said] = rules[rule];
            blocks.push(caption, {type: 'chat', messages: [
                {from: 'member', who: 'reaper', text: said, deleted: true},
                {from: 'bot', text: kit.segments(bot(rule), {member: offender, minutes})},
            ]});
        }
        if (state.tab === 'words' && state.badwords.on && !word) blocks.push(note('no_words'));
        else if (!shown.length) blocks.push(note('none_on'));
        if (!shown.length) return blocks;

        if (state.tab === 'links' && state.links.whitelist.length)
            blocks.push(note('whitelist'), {type: 'chat', messages: [{from: 'member', who: 'sk8', text: 'https://' + state.links.whitelist[0] + '/'}]});
        if (state.log) {
            const first = shown[0];
            blocks.push({type: 'channel', name: state.log}, {type: 'chat', messages: [{from: 'bot', embeds: [{
                kind: 'warning', title: bot('log_' + first),
                fields: [
                    {name: bot('field_member'), value: kit.segments('{who}', {who: offender}), inline: true},
                    {name: bot('field_channel'), value: kit.segments('{where}', {where: kit.mention('#' + sample('channel'))}), inline: true},
                    rules[first][3],
                ],
            }]}]});
        }
        blocks.push(note('auto_delete'));
        return blocks;
    }

    const tags = id => [...el(id).querySelectorAll('.chip')].map(chip => chip.dataset.value);
    const read = () => ({
        enabled: kit.checked('am-enabled'), tab: kit.tab('automod') || 'rules', log: kit.picked('am-log'),
        spam: {on: kit.checked('am-spam'), seconds: kit.number('am-si'), count: kit.number('am-st'), mute: kit.number('am-mute')},
        caps: {on: kit.checked('am-caps')}, repeat: {on: kit.checked('am-repeat'), times: kit.number('am-rt')},
        badwords: {on: kit.checked('am-bw'), words: tags('am-bw-tags')}, links: {on: kit.checked('am-link'), whitelist: tags('am-wl-tags')},
    });

    kit.register('automod', {read, model, watch: ['am-bw-tags', 'am-wl-tags']});
})();
