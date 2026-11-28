/* Log previews: one sample entry for each kind that is ticked, drawn the way Rin writes it to the log channel. */
(() => {
    const kit = window.PreviewKit;
    const el = id => document.getElementById(id);
    const {segments, mention, plain} = kit;
    const one = part => segments('{value}', {value: part});

    // What both pages say about the switch, the channel and an empty selection, then the entries.
    function frame(state, t, cards, closing) {
        const note = key => ({type: 'note', text: t('preview.note.logs.' + key)});
        const blocks = [];
        if (!state.enabled) blocks.push(note('disabled'));
        blocks.push(state.channel ? {type: 'channel', name: state.channel} : note('no_channel'));
        if (!state.kinds.length) blocks.push(note('none_checked'));
        if (cards.length) blocks.push({type: 'chat', messages: [{from: 'bot', embeds: cards}]});
        for (const key of closing) blocks.push(note(key));
        return blocks;
    }

    function botlog(state, t) {
        const bot = key => t('preview.bot.botlog.' + key), sample = key => t('preview.sample.logs.' + key);
        const id = t('preview.sample.id');
        const author = level => plain(segments(bot('author'), {level: bot('level_' + level)}));
        const entries = {
            error: () => ({
                kind: 'error', author: author('error'),
                title: plain(segments(bot('error_title'), {id: sample('error_id')})),
                description: segments(bot('error_body'), {command: sample('command')}),
                fields: [
                    {name: bot('field_user'), value: one(mention('@' + kit.people.sk8.name)), inline: true},
                    {name: bot('field_channel'), value: one(mention('#' + sample('channel'))), inline: true},
                ],
                footer: plain(segments(bot('footer'), {id})),
            }),
            // What Rin writes when a missing permission stopped her; the sample is an automod mute that could not happen.
            warning: () => ({
                kind: 'warning', author: author('warning'), title: bot('warn_title'),
                fields: [
                    {name: bot('field_member'), value: one(mention('@' + kit.people.reaper.name)), inline: true},
                    {name: bot('field_reason'), value: one(bot('warn_reason')), inline: true},
                ],
                footer: plain(segments(bot('footer'), {id})),
            }),
            config: () => ({
                kind: 'success', author: author('config'), title: bot('config_title'),
                fields: [{name: bot('field_actor'), value: one(state.actor || kit.people.ame.name), inline: true}],
                footer: plain(segments(bot('config_footer'), {id})),
            }),
        };
        const cards = state.kinds.filter(kind => entries[kind]).map(kind => entries[kind]());
        return frame(state, t, cards, []);
    }

    function serverlog(state, t) {
        const bot = key => t('preview.bot.serverlog.' + key), sample = key => t('preview.sample.logs.' + key);
        const id = t('preview.sample.id');
        const kitty = mention('@' + kit.people.sk8.name), reaper = kit.people.reaper.name;
        const userFooter = plain(segments(bot('user_footer'), {id}));
        const created = (titleKey, sigil, nameKey) => ({
            kind: 'success', title: bot(titleKey),
            description: segments(bot('created_body'), {mention: mention(sigil + sample(nameKey)), name: sample(nameKey)}),
        });
        const entries = {
            message: () => ({
                kind: 'error', title: bot('message_title'), description: one(sample('deleted_message')),
                fields: [
                    {name: bot('field_author'), value: one(mention('@' + reaper)), inline: true},
                    {name: bot('field_channel'), value: one(mention('#' + sample('channel'))), inline: true},
                ],
                footer: plain(segments(bot('author_footer'), {id})),
            }),
            member: () => ({
                kind: 'success', title: bot('member_title'), description: segments(bot('member_body'), {member: kitty}),
                fields: [
                    {name: bot('field_created'), value: one(sample('created')), inline: true},
                    {name: bot('field_count'), value: one(sample('count')), inline: true},
                ],
                footer: userFooter,
            }),
            member_update: () => ({
                kind: 'warning', title: bot('nick_title'),
                fields: [
                    {name: bot('field_member'), value: one(kitty), inline: false},
                    {name: bot('field_before'), value: one(sample('nick_before')), inline: true},
                    {name: bot('field_after'), value: one(sample('nick_after')), inline: true},
                ],
                footer: userFooter,
            }),
            ban: () => ({kind: 'error', title: bot('ban_title'), description: segments(bot('ban_body'), {user: reaper}), footer: userFooter}),
            channel: () => created('channel_title', '#', 'new_channel'),
            role: () => created('role_title', '@', 'new_role'),
            voice: () => ({
                kind: 'log', title: bot('voice_title'),
                description: segments(bot('voice_body'), {member: kitty, channel: mention('#' + sample('voice'))}), footer: userFooter,
            }),
            server: () => ({
                kind: 'warning', title: bot('server_title'),
                description: segments(bot('server_body'), {before: sample('old_name'), after: sample('new_name')}),
            }),
        };
        const cards = state.kinds.filter(kind => entries[kind]).map(kind => entries[kind]());
        return frame(state, t, cards, cards.length ? ['one_each'] : []);
    }

    const read = (prefix, slug) => () => ({
        enabled: kit.checked(prefix + '-enabled'), channel: kit.picked(prefix + '-ch'),
        kinds: [...el('pg-' + slug).querySelectorAll('[data-log-kind]')].filter(box => box.checked).map(box => box.value),
        actor: document.querySelector('.user-name')?.textContent.trim() || '',
    });

    kit.register('botlog', {read: read('bl', 'botlog'), model: botlog});
    kit.register('serverlog', {read: read('sl', 'serverlog'), model: serverlog});
})();
