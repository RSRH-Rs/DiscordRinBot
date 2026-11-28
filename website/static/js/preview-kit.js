/* Shared parts for the Discord previews beside the settings.
   Each page registers read() (form -> state) and model(state, t) (state -> plain blocks);
   the kit paints blocks with textContent only and never sends anything. */
window.PreviewKit = (() => {
    const el = id => document.getElementById(id);
    const tr = (key, vars) => window.Console?.tr ? window.Console.tr(key, vars) : key;
    const pages = {}, models = {};
    const loaded = new Set();  // pages whose settings the console has read
    const demo = name => '/static/images/demo/avatar-' + name + '.webp';
    const people = {
        reaper: {name: 'tiny_reaper', avatar: demo('reaper')},
        ame: {name: 'rainy_ame', avatar: demo('ame')},
        sk8: {name: 'sk8_kitty', avatar: demo('sk8')},
    };
    const BOT_AVATAR = '/static/images/rin/bot-avatar.png';
    const MARKS = {'**': 'bold', '`': 'code', '||': 'spoiler'};
    const ROW_FIELD = 16;  // characters a half-width field holds on one line

    const mention = text => ({mention: String(text)});
    const plain = parts => (parts || []).map(part => part.text).join('');

    // Bot text -> segments. Markup is read from the template only; a value fills its placeholder as written.
    function segments(template, vars = {}) {
        const out = [], on = {};
        const push = (text, extra) => {
            if (!text) return;
            const part = {text};
            for (const flag of Object.values(MARKS)) if (on[flag]) part[flag] = true;
            out.push(Object.assign(part, extra));
        };
        for (const chunk of String(template).split(/(\{\w+\})/)) {
            const name = /^\{(\w+)\}$/.exec(chunk)?.[1];
            if (name) {
                const value = vars[name];
                if (value === undefined || value === null) push(chunk);
                else if (typeof value === 'object') push(value.mention, {mention: true});
                else push(String(value));
                continue;
            }
            for (const piece of chunk.split(/(\*\*|`|\|\|)/)) {
                if (MARKS[piece]) on[MARKS[piece]] = !on[MARKS[piece]];
                else push(piece);
            }
        }
        return out;
    }

    // A length of time the way the bot writes it (rincore.durations.format_duration): 1天 1小时, seconds dropped once there are days.
    function duration(seconds, t) {
        const total = Math.max(0, Math.floor(Number(seconds)) || 0);
        const d = Math.floor(total / 86400), h = Math.floor(total % 86400 / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
        const part = (n, unit) => t('preview.bot.duration.' + unit, {n});
        const parts = [d && part(d, 'days'), h && part(h, 'hours'), m && part(m, 'minutes'), s && !d && part(s, 'seconds')].filter(Boolean);
        return parts.join(' ') || part(0, 'seconds');
    }

    /* ── Reading the form ── */
    function picked(id) {
        const select = el(id);
        if (!select || !select.value || select.value === '0') return null;
        return (select.selectedOptions?.[0]?.textContent || '').replace(/^[#@]\s*/, '').trim() || null;
    }
    function number(id) {
        const value = Number(el(id)?.value);
        return Number.isFinite(value) ? value : 0;
    }
    const checked = id => Boolean(el(id)?.checked);
    const tab = slug => el('pg-' + slug)?.querySelector('[role="tab"][aria-selected="true"]')?.dataset.tab ?? null;

    /* ── Painting ── */
    function node(tag, cls, text) {
        const made = document.createElement(tag);
        if (cls) made.className = cls;
        if (text !== undefined) made.textContent = text;
        return made;
    }
    function rich(parent, parts) {
        for (const part of parts || []) {
            if (part.spoiler) parent.append(node('span', 'sr-only', tr('preview.note.spoiler')));
            const cls = [part.mention && 'preview-mention', part.code && 'preview-code', part.spoiler && 'preview-spoiler'].filter(Boolean).join(' ');
            parent.append(node(part.bold ? 'strong' : 'span', cls, part.text));
        }
        return parent;
    }
    function embed(data) {
        const box = node('div', 'preview-embed' + (data.kind && data.kind !== 'info' ? ' preview-embed--' + data.kind : ''));
        if (data.author) box.append(node('div', 'preview-embed-author', data.author));
        if (data.title) box.append(node('strong', 'preview-title' + (data.titleMuted ? ' preview-muted' : ''), data.title));
        if (data.description?.length) box.append(rich(node('p', 'preview-body'), data.description));
        if (data.fields?.length) {
            const grid = node('div', 'preview-fields');
            for (const field of data.fields) {
                // The column is narrow: a side-by-side field with a long value would break mid-word, so it takes the row.
                const wide = !field.inline || plain(field.value).length > ROW_FIELD;
                const cell = node('div', 'preview-field' + (wide ? ' preview-field--wide' : ''));
                cell.append(node('div', 'preview-field-name', field.name), rich(node('div', 'preview-field-value'), field.value));
                grid.append(cell);
            }
            box.append(grid);
        }
        if (data.footer) box.append(node('div', 'preview-footer', data.footer));
        return box;
    }
    function message(data) {
        const bot = data.from === 'bot', who = people[data.who] || people.sk8;
        const row = node('div', 'preview-msg' + (data.deleted ? ' preview-msg--deleted' : ''));
        const head = node('div', 'preview-author');
        const img = node('img');
        img.src = bot ? BOT_AVATAR : who.avatar; img.alt = ''; img.width = 28; img.height = 28;
        head.append(img, node('strong', '', bot ? tr('preview.sample.bot') : who.name));
        if (bot) head.append(node('span', 'preview-bot', 'APP'));
        row.append(head);
        if (bot && data.text?.length) row.append(rich(node('div', 'preview-msg-text'), data.text));
        if (!bot) row.append(node('div', 'preview-msg-text', data.text));
        if (data.deleted) row.append(node('span', 'sr-only', tr('preview.note.deleted')));
        for (const item of data.embeds || []) row.append(embed(item));
        if (data.button) row.append(node('span', 'preview-button', data.button));
        return row;
    }
    function block(data) {
        if (data.type === 'note') return node('p', 'preview-note' + (data.tone === 'warn' ? ' preview-note--warn' : ''), data.text);
        if (data.type === 'channel') return node('p', 'preview-channel', (data.generic ? '' : '# ') + data.name);
        const card = node('div', 'discord-preview');
        card.append(...data.messages.map(message));
        return card;
    }
    function paint(target, blocks) { target.replaceChildren(...blocks.map(block)); }

    /* ── Pages ── */
    function register(slug, page) { pages[slug] = page; models[slug] = page.model; }
    // One page failing, or not being on this screen, never stops the others.
    function refresh(slug) {
        const page = pages[slug], pane = el(slug + '-preview'), target = el(slug + '-preview-content');
        if (!page || !pane || !target) return;
        // In the console the form holds template defaults until the page has loaded (and stays that way if loading fails);
        // drawing those would pass them off as the server's settings.
        if (window.Console && !loaded.has(slug)) { pane.hidden = true; return; }
        try {
            const blocks = page.model(page.read(), tr);
            pane.hidden = blocks === null;
            if (blocks) paint(target, blocks);
        } catch (error) { console.error(error); }
    }
    function refreshAll() { Object.keys(pages).forEach(refresh); }

    document.addEventListener('DOMContentLoaded', () => {
        for (const [slug, page] of Object.entries(pages)) {
            const root = el('pg-' + slug); if (!root) continue;
            const again = () => refresh(slug);
            root.addEventListener('input', again); root.addEventListener('change', again);
            for (const id of page.watch || []) {
                const watched = el(id);
                if (watched) new MutationObserver(again).observe(watched, {childList: true, subtree: true});
            }
        }
        refreshAll();
    });
    for (const type of ['console:tab', 'console:page']) document.addEventListener(type, event => refresh(event.detail.slug));
    document.addEventListener('console:loaded', event => { loaded.add(event.detail.slug); refresh(event.detail.slug); });
    // "Discard changes" puts values back without input events; the draft system announces every change, so follow it.
    document.addEventListener('dashboard:drafts-changed', () => {
        const slug = document.querySelector('.page.is-active')?.dataset.slug;
        if (slug) refresh(slug);
    });

    return {segments, mention, plain, duration, people, picked, number, checked, tab, register, models, paint, refresh, refreshAll};
})();
