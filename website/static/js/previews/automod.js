/* AutoMod preview: for each rule that is on in the open tab, a member's message being removed and Rin's notice. */
(() => {
    const kit = window.PreviewKit;
    const el = id => document.getElementById(id);
    const TABS = {rules: ['spam', 'caps', 'repeat'], words: ['badword'], links: ['link']};
    const LINK = 'https://example.com/free-nitro';
    // An emptied number is saved as 0, so it is shown as 0 here too rather than as the default it replaced.
    const whole = value => Math.max(0, Math.floor(Number(value)) || 0);
    // The bot keeps a link whose host is a whitelisted domain; entries are tidied the way rincore.textmatch does it.
    const domain = entry => String(entry).toLowerCase().trim().replace(/^[*.]+/, '').replace(/\.+$/, '');
    const isHost = text => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(text);

    function model(state, t) {
        const bot = key => t('preview.bot.automod.' + key);
        const note = (key, vars) => ({type: 'note', text: t('preview.note.automod.' + key, vars)});
        const sample = key => t('preview.sample.automod.' + key);
        const offender = kit.mention('@' + kit.people.reaper.name);
        const minutes = Math.floor(whole(state.spam.mute) / 60);
        const seconds = whole(state.spam.seconds), count = whole(state.spam.count), times = whole(state.repeat.times);
        const word = state.badwords.words[0];

        // rule -> [is it on, caption above the scene, what the member wrote, third field of the log entry, a number is missing]
        const rules = {
            spam: [state.spam.on, note('spam_caption', {seconds, count}), sample('spam'),
                {name: bot('field_action'), value: kit.segments(bot('field_action_value'), {minutes}), inline: true}, seconds < 1 || count < 1],
            caps: [state.caps.on, note('caps_caption'), sample('caps'), {name: bot('field_content'), value: [{text: sample('caps')}], inline: false}],
            repeat: [state.repeat.on, note('repeat_caption', {times}), sample('repeat'),
                {name: bot('field_content'), value: [{text: sample('repeat')}], inline: false}, times < 1],
            badword: [state.badwords.on && Boolean(word), note('badword_caption'), word,
                {name: bot('field_word'), value: kit.segments(bot('field_word_value'), {word}), inline: true}],
            link: [state.links.on, note('link_caption'), kit.plain(kit.segments(sample('link'), {url: LINK})), {name: bot('field_link'), value: [{text: LINK}], inline: false}],
        };
        const shown = (TABS[state.tab] || TABS.rules).filter(rule => rules[rule][0]);

        const blocks = [];
        if (!state.enabled) blocks.push(note('disabled'));
        for (const rule of shown) {
            const [, caption, said, , missing] = rules[rule];
            blocks.push(caption, {type: 'chat', messages: [
                {from: 'member', who: 'reaper', text: said, deleted: true},
                {from: 'bot', text: kit.segments(bot(rule), {member: offender, minutes})},
            ]});
            if (missing) blocks.push({...note('bad_number'), tone: 'warn'});
        }
        if (state.tab === 'words' && state.badwords.on && !word) blocks.push(note('no_words'));
        else if (!shown.length) blocks.push(note('none_on'));
        if (!shown.length) return blocks;

        const allowed = state.tab === 'links' && state.links.whitelist.map(domain).find(isHost);
        if (allowed) blocks.push(note('whitelist'), {type: 'chat', messages: [{from: 'member', who: 'sk8', text: 'https://' + allowed + '/'}]});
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
