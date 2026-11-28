"""Template wiring checks with fake context; no app startup or server writes."""
from html.parser import HTMLParser
from pathlib import Path
import json
import unittest
from urllib.parse import parse_qs, urlsplit
from jinja2 import Environment, FileSystemLoader
import re
import sys

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import i18n  # noqa: E402
import site_data  # noqa: E402

class Parser(HTMLParser):
    def __init__(self):
        super().__init__(); self.ids=[]; self.links=[]; self.panels={}; self.current=None
    def handle_starttag(self, tag, attrs):
        a=dict(attrs)
        if 'id' in a:self.ids.append(a['id'])
        if tag=='a':self.links.append(a.get('href',''))
        if 'data-settings-panel' in a:self.current=a['data-settings-panel'];self.panels[self.current]=[]
        if 'data-draft' in a and self.current:self.panels[self.current].append(a['id'])
    def handle_endtag(self, tag):
        if tag=='section':self.current=None

# Pages with a Discord preview beside the form, the scripts that draw them, and the pages whose
# records list follows the preview: (slug, last setting id, records list id).
EDITOR_PAGES=['welcome','roles','giveaway','moderation','automod','leveling','botlog','serverlog']
PREVIEW_SCRIPTS=['giveaway','moderation','automod','leveling','logs']
RECORD_PAGES=[('giveaway','gw-create-btn','gw-list'),('moderation','mod-bt','mod-cases')]


class DashboardTemplateTests(unittest.TestCase):
    def render(self, name, user=None):
        env=Environment(loader=FileSystemLoader(ROOT/'templates'),autoescape=True)
        env.globals.update(url_for=lambda endpoint,filename:'/static/'+filename,tr=i18n.tr,console_strings=i18n.console_strings,console_invite_url=site_data.console_invite_url)
        guild=dict(id='123',name='小凛 <img src=x>',icon_url=None,bot_joined=True)
        html=env.get_template(name).render(guild=guild,guilds=[dict(guild,id='456',bot_joined=False),guild],user=user or dict(name='测试',avatar_url='/avatar.png'),is_owner=True)
        parser=Parser();parser.feed(html)
        return html,parser
    def test_settings_groups_preserve_all_independent_drafts(self):
        _,p=self.render('settings.html')
        self.assertEqual(p.panels,{'runtime':[],'profile':['draft-profile','draft-username','draft-avatar'],'admin':['draft-announce','draft-maint','draft-blacklist']})
    def test_no_duplicate_ids_and_versioned_helpers(self):
        for name in ['dashboard.html','settings.html','server.html']:
            html,p=self.render(name)
            self.assertEqual(len(p.ids),len(set(p.ids)),name)
            self.assertNotIn('储存设定',html)
        for name in ['dashboard.html','settings.html','server.html']:
            html,p=self.render(name)
            self.assertIn('console.css?v=20261108',html)
            self.assertIn('dashboard-ui.js?v=20261108',html)
            self.assertIn('console-core.js?v=20261108',html)
    def test_invite_macro_escapes_guild_id(self):
        env=Environment(loader=FileSystemLoader(ROOT/'templates'),autoescape=True)
        env.globals.update(console_invite_url=site_data.console_invite_url)
        out=env.from_string("{% from '_console_macros.html' import invite_url %}{{ invite_url(gid) }}").render(gid='5"><script>')
        self.assertNotIn('<script>',out)
        self.assertIn('&lt;script&gt;',out)

    def test_invites_do_not_request_administrator_and_match_homepage(self):
        html,p=self.render('dashboard.html')
        invites=[link for link in p.links if link.startswith('https://discord.com/oauth2/authorize')]
        self.assertTrue(invites)
        for link in invites:
            permissions=int(parse_qs(urlsplit(link).query)['permissions'][0])
            self.assertEqual(permissions,1374694796438)
            self.assertEqual(permissions & 8,0)
        self.assertNotIn('即将上线',html)
        self.assertIn('小凛 &lt;img src=x&gt;',html)

    def test_dashboard_lists_joined_first_and_escapes_names(self):
        html,p=self.render('dashboard.html')
        self.assertLess(html.index('data-guild-id="123"'),html.index('data-guild-id="456"'))
        self.assertLess(html.index('id="joined"'),html.index('id="not-joined"'))
        self.assertIn('小凛 &lt;img src=x&gt;',html)
        self.assertNotIn('<img src=x>',html)
        self.assertIn('href="/dashboard"',html[html.index('id="switcher-pop"'):])

    def test_role_editor_follows_message_then_roles_then_destination(self):
        html,p=self.render('server.html')
        self.assertLess(p.ids.index('rr-title'),p.ids.index('rr-content'))
        self.assertLess(p.ids.index('rr-content'),p.ids.index('rr-roles-list'))
        self.assertLess(p.ids.index('rr-roles-list'),p.ids.index('rr-ch'))
        self.assertLess(p.ids.index('rr-ch'),p.ids.index('rr-send'))
        self.assertIn('已发送的面板',html)

    def test_optional_welcome_sections_keep_all_fields_in_the_page(self):
        html,p=self.render('server.html')
        for field in ['w-enabled','w-ch','w-msg','w-title','w-thumb','w-image','w-card','w-fch','w-fmsg','w-roles','w-welcome-file','w-farewell-file','w-welcome-image-preview','w-farewell-image-preview']:
            self.assertEqual(p.ids.count(field),1)
        self.assertLess(p.ids.index('w-msg'),p.ids.index('panel-welcome-appearance'))
        self.assertIn('最大 5 MB、4096×4096',html)
        self.assertIn('message-preview.js?v=20261108',html)

    def test_leveling_page_has_settings_and_board(self):
        html,p=self.render('server.html')
        page=html[html.index('id="pg-leveling"'):html.index('id="pg-utility"')]
        self.assertIn('data-draft',page[:page.index('>')])
        for needle in ['id="lv-enabled"','id="tab-leveling-settings"','id="tab-leveling-board"','id="panel-leveling-settings"','id="panel-leveling-board"',
                       'id="lv-mode"','id="lv-channel-row"','id="lv-channel"','id="lv-no-permission"','id="lv-empty"','id="lv-rewards"','id="lv-add"','id="lv-limit"']:
            self.assertIn(needle,page)
        self.assertLess(page.index('id="panel-leveling-board"'),page.index('id="lb-list"'))
        # 没有奖励时是带小凛的空状态，不是一行灰字
        self.assertRegex(page,r'<div class="empty" id="lv-empty" hidden><img src="/static/images/rin/confused-480\.webp" alt="" width="96" height="96" loading="lazy"><p>还没有等级奖励。</p></div>')
        self.assertLess(page.index('id="lv-enabled"'),page.index('id="tab-leveling-settings"'))
        mode=page[page.index('id="lv-mode"'):page.index('</select>')]
        self.assertEqual(re.findall(r'value="([a-z]+)"',mode),['here','channel','off'])
        self.assertIn('data-depends-on="lv-enabled"',page)
        add=page[:page.index('id="lv-add"')]
        self.assertGreater(add.rindex('</div>'),add.index('id="lv-rewards"'))
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        for selector in ['.lv-reward','.lv-rewards','.lv-dot','.lv-note','.lv-note--bad']:
            self.assertIn(selector+' {',css)

    def test_leveling_rows_read_as_one_list_and_one_ladder(self):
        html,p=self.render('server.html')
        self.assertIn('class="lv-channel-row" id="lv-channel-row"',html)
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        # The wrapper makes its row a first child, which would otherwise lose the divider every row has.
        divider=re.search(r'\.lv-channel-row > \.row \{([^}]*)\}',css).group(1)
        self.assertIn('border-top: 1px solid var(--line)',divider)
        # The joining line has to be as visible as the fields it joins, in both themes.
        ladder=re.search(r'\.lv-reward:not\(:last-child\)::before \{([^}]*)\}',css).group(1)
        self.assertIn('var(--field-line)',ladder)

    def test_the_general_page_is_gone(self):
        html,p=self.render('server.html')
        self.assertNotIn('pg-general',html)
        self.assertNotIn('"slug": "general"',(ROOT/'routes.py').read_text(encoding='utf-8'))
        strings=json.loads((ROOT/'i18n/zh.json').read_text(encoding='utf-8'))
        self.assertNotIn('general',strings)
        self.assertNotIn('general',strings['nav']['module'])
        self.assertNotIn('general',strings['module'])
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        for gone in ['.cmd-card','.cmd-grid','.input--full','.note--bad','.skeleton']:
            self.assertNotIn(gone,css)
        self.assertNotIn('i-wrench',(ROOT/'static/icons.svg').read_text(encoding='utf-8'))

    def test_overview_lists_every_module_once_with_toggles_for_five(self):
        html,p=self.render('server.html')
        rows=re.findall(r'data-row="([a-z]+)"',html)
        self.assertEqual(sorted(rows),sorted(['welcome','roles','leveling','giveaway','automod','moderation','botlog','serverlog','music','utility']))
        self.assertEqual(re.findall(r'data-toggle="([a-z]+)"',html),['welcome','leveling','automod','botlog','serverlog'])
        self.assertLess(html.index('id="ov-headline"'),html.index('data-row='))
        self.assertIn('机器人运行日志',html)
        self.assertIn('服务器事件日志',html)
        self.assertNotIn('pg-personalizer',html)

    def test_homepage_tab_title_stays_short_in_both_languages(self):
        # 标签页标题写在外壳的 <title> 和首页的 #attr-i18n 里，切换语言时由 site.js 改写
        base=(ROOT/'templates/_site_base.html').read_text(encoding='utf-8')
        html=(ROOT/'templates/index.html').read_text(encoding='utf-8')
        script=(ROOT/'static/js/site.js').read_text(encoding='utf-8')
        self.assertIn('<title>{% block title %}小凛Rinbot{% endblock %}</title>',base)
        self.assertNotIn('{% block title %}',html)
        self.assertEqual(html.count('"title": "小凛Rinbot"'),2)
        self.assertIn('document.title = t.title;',script)

    def render_all(self):
        for name in ['dashboard.html','server.html','settings.html','login_gate.html','error.html']:
            yield name,self.render(name)[0]

    def test_only_server_rows_carry_data_guild_name(self):
        # serverSearch() filters every [data-guild-name] element; anything else carrying it gets hidden.
        for name in ['dashboard.html','server.html','settings.html']:
            html,_=self.render(name)
            tags=re.findall(r'<([a-z]+)\b[^>]*\sdata-guild-name=',html)
            self.assertEqual(set(tags)-{'a','div'},set(),name)
            for tag in re.findall(r'<[a-z]+\b[^>]*\sdata-guild-name=[^>]*>',html):self.assertIn('class="server-row',tag,name)
            self.assertNotIn('<body data-guild-name',html,name)

    def test_server_list_and_settings_have_visible_page_heads(self):
        html,_=self.render('dashboard.html')
        self.assertRegex(html,r'<div class="page-head">\s*<div class="page-head-text">\s*<h1>')
        self.assertEqual(len(re.findall(r'class="server-row[ "]',html)),2)
        self.assertNotIn('server-card',html); self.assertNotIn('server-grid',html)
        head=re.search(r'<div class="page-head">(.*?)</div>\s*</div>',html,re.S).group(1)
        self.assertIn('邀请小凛',head)
        html,_=self.render('settings.html')
        self.assertIn('<h1 class="sr-only">全局设置</h1>',html)
        heads=re.findall(r'<div class="page-head"><div class="page-head-text"><h2 id="settings-[a-z]+-title" tabindex="-1">[^<]+</h2><p>[^<]+</p></div></div>',html)
        self.assertEqual(len(heads),3)
        for name in ['dashboard.html','settings.html']:
            html,_=self.render(name)
            self.assertIn('<div class="content content--column">',html,name)
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertIn('max-width: 680px',re.search(r'\.content--column > \*\s*\{([^}]*)\}',css).group(1))

    def test_server_rows_truncate_long_names(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        body=re.search(r'(?:^|\n)\.server-name\s*\{([^}]*)\}',css).group(1)
        for part in ['text-overflow: ellipsis','white-space: nowrap','min-width: 0']:self.assertIn(part,body)
        self.assertNotIn('.server-card',css); self.assertNotIn('.server-grid',css)

    def test_page_heads_wrap_title_and_intro(self):
        for name in ['server.html','settings.html']:
            html,_=self.render(name)
            for head in re.findall(r'<div class="page-head">\s*<[^>]+>',html):
                self.assertIn('class="page-head-text"',head,name)

    def test_topbar_has_a_plain_background_before_color_mix(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        body=re.search(r'\.topbar\s*\{([^}]*)\}',css).group(1)
        self.assertIn('background: var(--bg);',body)
        self.assertLess(body.index('background: var(--bg);'),body.index('color-mix('))

    def test_overview_module_rows(self):
        html,_=self.render('server.html')
        start=html.index('id="pg-overview"');ov=html[start:html.index('</section>',start)]
        self.assertEqual(ov.count('class="mod-row"'),10)
        self.assertEqual(len(re.findall(r'<div class="list">\s*<div class="mod-row"',ov)),3)
        self.assertNotIn('mod-card',ov); self.assertNotIn('mod-grid',ov)
        self.assertEqual(ov.count('class="mod-go"'),10)
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertNotIn('.mod-card',css); self.assertNotIn('.mod-grid',css)
        hero=re.search(r'(?:^|\n)\.hero\s*\{([^}]*)\}',css).group(1)
        for gone in ['border:','background','box-shadow']:self.assertNotIn(gone,hero)
        self.assertEqual(len(re.findall(r'<input type="checkbox" role="switch" data-toggle="[a-z]+" data-draft-ignore disabled',ov)),5)
        for id_ in ['ov-attention','ov-modules','ov-error','ov-retry']:self.assertIn(f'id="{id_}"',ov)
        self.assertIn('aria-busy="true"',ov)

    def test_palette_only_on_server_page(self):
        _,p=self.render('server.html')
        for id_ in ['palette','palette-btn','palette-input','palette-list']:self.assertIn(id_,p.ids)
        for name in ['dashboard.html','settings.html']:
            _,q=self.render(name)
            self.assertNotIn('palette',q.ids,name);self.assertNotIn('palette-btn',q.ids,name)

    def test_tabs_carry_their_label(self):
        html,_=self.render('server.html')
        self.assertIn('data-tab="words" aria-controls="panel-automod-words" data-label="违禁词"',html)

    def test_dashboard_and_settings_menus(self):
        html,_=self.render('dashboard.html')
        menu=html[html.index('id="side-modules"'):html.index('</nav>',html.index('id="side-modules"'))]
        self.assertIn('<a class="nav-item" href="/dashboard" aria-current="page">',menu)
        self.assertIn('所有服务器',menu)
        html,_=self.render('settings.html')
        menu=html[html.index('id="side-modules"'):html.index('</nav>',html.index('id="side-modules"'))]
        self.assertIn('href="/dashboard"',menu)
        for tab in ['profile','runtime','admin']:self.assertIn(f'data-settings-tab="{tab}"',menu)

    def test_module_scripts_find_every_id_they_read(self):
        _,p=self.render('server.html')
        used=set()
        for path in list((ROOT/'static/js/modules').glob('*.js'))+list((ROOT/'static/js/previews').glob('*.js'))+[ROOT/'static/js/message-preview.js',ROOT/'static/js/preview-kit.js']:
            used|=set(re.findall(r"(?:el|getElementById)\('([a-z][a-z0-9-]*)'\)",path.read_text(encoding='utf-8')))
        self.assertEqual(sorted(used-set(p.ids)),[])

    def test_master_switches_live_in_page_heads(self):
        html,_=self.render('server.html')
        for master in ['w-enabled','am-enabled','bl-enabled','sl-enabled']:
            head=re.search(r'<div class="page-head">(?:(?!</section>).)*?id="%s"(?:(?!</section>).)*?</div>\s*<p class="master-hint" data-master-hint="%s" hidden>'%(master,master),html,re.S)
            self.assertIsNotNone(head,master)

    def test_welcome_and_automod_use_tabs(self):
        _,p=self.render('server.html')
        for slug,tabs in [('welcome',['message','appearance','farewell','autoroles']),('automod',['rules','words','links'])]:
            for tab in tabs:
                self.assertIn(f'panel-{slug}-{tab}',p.ids)
                self.assertIn(f'tab-{slug}-{tab}',p.ids)
        html,_=self.render('server.html')
        self.assertEqual(re.findall(r'<details class="fold[^"]*"',html),['<details class="fold sent-panels"'])

    def test_shell_has_switcher_and_no_rail(self):
        for name in ['dashboard.html','server.html','settings.html']:
            html,p=self.render(name)
            for id_ in ['switcher-btn','switcher-pop','switcher-search','switcher-empty']:self.assertIn(id_,p.ids,f'{name} {id_}')
            for gone in ['rail-item','nav-head']:self.assertNotIn(gone,html,f'{name} {gone}')

    def test_switcher_lists_joined_before_invites(self):
        html,p=self.render('server.html')
        pop=html[html.index('id="switcher-pop"'):]
        self.assertLess(pop.index('data-name="小凛 &lt;img src=x&gt;"'),pop.index('guild_id=456'))
        invite=[l for l in p.links if 'guild_id=456' in l]
        self.assertEqual(len(invite),1)
        query=parse_qs(urlsplit(invite[0]).query)
        self.assertEqual(query['permissions'],['1374694796438'])
        self.assertEqual(query['disable_guild_select'],['true'])

    def test_switcher_popover_scrolls_inside_viewport(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        pop=re.search(r'\.switcher-pop\s*\{([^}]*)\}',css).group(1)
        self.assertIn('max-height',pop);self.assertIn('overflow-y: auto',pop)
        self.assertIn('text-overflow: ellipsis',re.search(r'\.switcher-name\s*\{([^}]*)\}',css).group(1))

    def test_pages_carry_group_and_guild_name(self):
        html,_=self.render('server.html')
        sections=re.findall(r'<section class="page[^>]*>',html)
        self.assertEqual(len(sections),11)
        for tag in sections:self.assertIn('data-group=',tag)
        self.assertIn('<body data-current-guild="小凛 &lt;img src=x&gt;"',html)

    def test_every_page_boots_theme_before_styles(self):
        for name,html in self.render_all():
            boot=html.find("localStorage.getItem('rin-theme')")
            self.assertGreater(boot,-1,name)
            self.assertLess(boot,html.index('css/console.css'),name)

    def test_console_pages_have_three_theme_buttons(self):
        for name in ['dashboard.html','server.html','settings.html']:
            html,_=self.render(name)
            for value in ['light','','dark']:
                self.assertEqual(html.count(f'data-theme-set="{value}"'),1,f'{name} {value!r}')
            self.assertIn('js/theme.js?v=20261108b',html)

    def test_role_panel_preview_matches_the_bot(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        js=(ROOT/'static/js/message-preview.js').read_text(encoding='utf-8')
        self.assertNotIn('preview-embed--roles',css)
        self.assertNotIn('preview-embed--roles',js)
        self.assertNotIn('🏷 身份组选择',js)
        self.assertIn("'身份组选择'",js)

    def test_login_gate_sits_on_a_blurred_console_backdrop(self):
        html,_=self.render('login_gate.html')
        backdrop=re.search(r'<div class="gate-backdrop" aria-hidden="true">(.*?)</div>\s*<main class="gate',html,re.S)
        self.assertIsNotNone(backdrop)
        for part in ['fake-side','fake-main','fake-hero','fake-card']:self.assertIn(part,backdrop.group(1))
        self.assertEqual(backdrop.group(1).count('class="fake-card"'),6)
        for gone in ['fake-rail','fake-nav']:self.assertNotIn(gone,backdrop.group(1))
        self.assertNotIn('<a ',backdrop.group(1))
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertRegex(css,r'\.gate-backdrop\s*\{[^}]*filter:\s*blur\(')

    def test_no_inline_styles_or_cdn(self):
        for name,html in self.render_all():
            for banned in ['style="','unpkg.com','@latest','Noto+Sans+SC','Nunito','lucide']:
                self.assertNotIn(banned,html,f'{name} contains {banned}')

    def test_every_tr_key_exists(self):
        keys=set(i18n.console_strings())
        used=set()
        for path in (ROOT/'templates').glob('*.html'):
            used|=set(re.findall(r"\btr\('([a-z_][A-Za-z0-9_.]*)'",path.read_text(encoding='utf-8')))
        for path in (ROOT/'static/js').rglob('*.js'):
            used|=set(re.findall(r"\btr\('([a-z_][A-Za-z0-9_.]*)'",path.read_text(encoding='utf-8')))
        used={k for k in used if not k.endswith(('.','_'))}  # prefixes of keys built at runtime
        self.assertEqual(sorted(used-keys),[])

    def test_static_assets_exist_and_versioned(self):
        for name,html in self.render_all():
            for ref in re.findall(r'(?:src|href)="/static/([^"?#]+)(\?[^"]*)?"',html):
                path,query=ref
                self.assertTrue((ROOT/'static'/path).is_file(),f'{name}: missing {path}')
                if path.endswith(('.css','.js')):self.assertIn('v=20261108',query,f'{name}: {path} not versioned')

    def test_legacy_assets_are_gone(self):
        for old in ['css/dashboard.css','css/dashboard-ui.css','css/server.css','css/dashboard-extras.css','js/server.js','js/dashboard.js']:
            self.assertFalse((ROOT/'static'/old).exists(),old)

    def test_icon_sprite_has_every_used_icon(self):
        import re
        sprite=(ROOT/'static/icons.svg').read_text(encoding='utf-8')
        symbols=set(re.findall(r'<symbol id="i-([a-z-]+)"',sprite))
        self.assertGreaterEqual(len(symbols),25)
        used=set()
        for path in list((ROOT/'templates').glob('*.html'))+list((ROOT/'static/js').rglob('*.js')):
            text=path.read_text(encoding='utf-8')
            used|=set(re.findall(r"icon\('([a-z-]+)'",text))|set(re.findall(r'#i-([a-z-]+)',text))
        self.assertEqual(used-symbols,set())

    def test_every_console_page_links_home_from_the_sidebar(self):
        for name in ['dashboard.html','server.html','settings.html']:
            html,_=self.render(name)
            side=html[html.index('id="sideNav"'):html.index('id="switcher"')]
            self.assertRegex(side,r'<a class="brand-row" href="/">',name)

    def test_no_crumbs_and_titles_live_in_content(self):
        for name in ['dashboard.html','server.html','settings.html']:
            html,_=self.render(name)
            self.assertNotIn('id="crumbs"',html,name)
            topbar=html[html.index('<header class="topbar">'):html.index('</header>')]
            self.assertIn('id="topbar-title"',topbar,name)
            self.assertNotIn('<h1',topbar,name)
        html,_=self.render('server.html')
        content=html[html.index('<div class="content'):]
        self.assertIn('<h1 class="sr-only" id="page-title">',content)
        ov=html[html.index('id="pg-overview"'):html.index('</section>',html.index('id="pg-overview"'))]
        self.assertIn('data-bot-status',ov)

    def test_topbar_only_shows_while_the_sidebar_is_a_drawer(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertRegex(re.search(r'(?:^|\n)\.topbar\s*\{([^}]*)\}',css).group(1),r'display:\s*none')
        narrow=css[css.index('@media (max-width: 859px)'):]
        self.assertRegex(narrow,r'\.topbar\s*\{[^}]*display:\s*flex')

    def test_only_warning_dots_show_in_the_sidebar(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertRegex(css,r'\.nav-dot:not\(\.nav-dot--warn\)\s*\{\s*display:\s*none;?\s*\}')

    def test_pages_share_one_left_edge(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        page=re.search(r'\n\.page\s*\{([^}]*)\}',css).group(1)
        self.assertIn('max-width: 680px',page); self.assertNotIn('auto',page)
        self.assertNotIn('.page--wide',css); self.assertNotIn('.content--page',css)
        self.assertIn('max-width: 1032px',re.search(r'\.page--editor\s*\{([^}]*)\}',css).group(1))
        self.assertIn('padding: 40px 48px',re.search(r'\n\.content\s*\{([^}]*)\}',css).group(1))
        for name in ['dashboard.html','settings.html','server.html']:
            html,_=self.render(name)
            self.assertNotIn('content--page',html,name); self.assertNotIn('page--wide',html,name)

    def test_editor_pages(self):
        html,_=self.render('server.html')
        self.assertEqual(sorted(re.findall(r'<section class="page page--editor" id="pg-([a-z]+)"',html)),sorted(EDITOR_PAGES))
        self.assertEqual(len(re.findall(r'<section class="page[" ]',html)),11)
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertIn('minmax(0, 680px) 320px',re.search(r'\n\.editor\s*\{([^}]*)\}',css).group(1))
        self.assertRegex(css[css.index('@media (max-width: 1199px)'):],r'\.editor\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)')

    def test_preview_parts_are_named_preview(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        kinds=dict(re.findall(r'\.preview-embed--([a-z]+)\s*\{\s*border-left-color:\s*(#[0-9A-F]{6});?\s*\}',css))
        self.assertEqual(kinds,{'success':'#3BA55D','warning':'#F0B232','error':'#ED4245','log':'#80848E'})
        self.assertIn('border-left: 4px solid #EB8BAC',re.search(r'\n\.preview-embed\s*\{([^}]*)\}',css).group(1))
        self.assertIn('min-width: 0',re.search(r'\n\.preview-field\s*\{([^}]*)\}',css).group(1))
        for name in ['note','channel','msg','mention','code','spoiler','muted','embed-author','fields','field-name','footer','button']:
            self.assertRegex(css,r'\n\.preview-'+name+r'[ ,{:.]',name)
        wide=css[css.index('@media (min-width: 1200px)'):]
        wide=wide[:wide.index('\n}')]
        self.assertIn('.editor:has(> .message-preview + .editor-form) > .message-preview { grid-column: 2; grid-row: 1 / span 2; }',wide)
        self.assertIn('.editor > .message-preview + .editor-form { grid-column: 1; grid-row: 2; }',wide)

    def test_preview_text_outside_the_block_wraps(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        for name in ['note','channel']:
            self.assertIn('overflow-wrap: anywhere',re.search(r'\n\.preview-'+name+r'\s*\{([^}]*)\}',css).group(1),name)

    def test_records_keep_one_gap_from_the_settings(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertIn('.editor-form:has(+ .message-preview + .editor-form) > .section:last-child { margin-bottom: 0; }',css)

    def test_body_carries_the_name_discord_shows_for_a_mention(self):
        from types import SimpleNamespace
        html,_=self.render('server.html')
        self.assertIn('data-user-display="测试"',html)
        named=SimpleNamespace(name='jack',avatar_url='/a.png',_payload={'username':'jack','global_name':'杰克 <b>'})
        html,_=self.render('server.html',user=named)
        self.assertIn('data-user-display="杰克 &lt;b&gt;"',html)
        plain=SimpleNamespace(name='jack',avatar_url='/a.png',_payload={'username':'jack','global_name':None})
        html,_=self.render('server.html',user=plain)
        self.assertIn('data-user-display="jack"',html)

    def test_bot_log_offers_only_levels_that_have_entries(self):
        html,_=self.render('server.html')
        start=html.index('id="pg-botlog"');page=html[start:html.index('</section>',start)]
        self.assertEqual(re.findall(r'value="([a-z_]+)" data-log-kind',page),['error','warning','config'])

    def test_preview_button_is_discords_success_green(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertIn('background: #248046',re.search(r'\n\.preview-button\s*\{([^}]*)\}',css).group(1))

    def test_spoiler_shows_on_hover(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertRegex(css,r'\.preview-spoiler:hover\s*\{[^}]*color:\s*inherit')

    def test_preview_pane_macro_keeps_the_old_markup(self):
        html,_=self.render('server.html')
        for slug in ['welcome','roles']:
            self.assertRegex(html,r'<details class="message-preview" id="'+slug+r'-preview" open>\s*<summary>看看消息预览</summary>\s*<div class="preview-content" id="'+slug+r'-preview-content"></div>\s*<p class="preview-disclaimer">')
        self.assertLess(html.index('js/preview-kit.js'),html.index('js/message-preview.js'))
        self.assertIn('preview-kit.js?v=20261108',html)

    def test_every_editor_page_has_its_preview_pane(self):
        html,p=self.render('server.html')
        for slug in EDITOR_PAGES:
            self.assertIn(f'{slug}-preview',p.ids,slug); self.assertIn(f'{slug}-preview-content',p.ids,slug)
            start=html.index(f'id="pg-{slug}"');page=html[start:html.index('</section>',start)]
            self.assertIn(f'id="{slug}-preview"',page,slug)
        for name in PREVIEW_SCRIPTS:self.assertIn(f'js/previews/{name}.js?v=20261108',html)

    def test_preview_sits_before_the_records(self):
        html,_=self.render('server.html')
        for slug,last_setting,records in RECORD_PAGES:
            start=html.index(f'id="pg-{slug}"');page=html[start:html.index('</section>',start)]
            self.assertLess(page.index(f'id="{last_setting}"'),page.index(f'id="{slug}-preview"'),slug)
            self.assertLess(page.index(f'id="{slug}-preview"'),page.index(f'id="{records}"'),slug)
            self.assertRegex(page,r'</details>\s*<div class="editor-form">',slug)

    def test_sticky_preview_scrolls_inside_itself(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        body=re.search(r'\n\.message-preview\s*\{([^}]*)\}',css).group(1)
        for part in ['position: sticky','top: 24px','max-height: calc(100dvh - 48px)','overflow-y: auto']:self.assertIn(part,body)
        for gone in ['background','border:']:self.assertNotIn(gone,body)

    def test_lists_are_flat(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        lst=re.search(r'\n\.list\s*\{([^}]*)\}',css).group(1)
        for gone in ['background','border-radius','box-shadow']:self.assertNotIn(gone,lst)
        self.assertIn('border-block: 1px solid var(--line)',lst)
        self.assertIn('padding: 12px 0',re.search(r'\n\.row\s*\{([^}]*)\}',css).group(1))
        hint=re.search(r'\n\.master-hint\s*\{([^}]*)\}',css).group(1)
        self.assertNotIn('background',hint); self.assertIn('color: var(--warn)',hint)
        for block in ['.case','.lb-list','.item','.fold > summary']:
            body=re.search(r'\n'+re.escape(block)+r'\s*\{([^}]*)\}',css).group(1)
            self.assertNotIn('background: var(--panel)',body,block)
            self.assertNotIn('border-radius',body,block)

    def test_fields_use_the_field_colour(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        body=re.search(r'\n\.input, \.select, \.textarea, \.num, \.select-trigger\s*\{([^}]*)\}',css).group(1)
        self.assertIn('background: var(--field)',body)

    def test_phone_hero_puts_the_status_under_the_title(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        narrow=css[css.index('@media (max-width: 859px)'):]
        self.assertRegex(narrow,r'\.hero\s*\{[^}]*grid-template-columns:\s*64px minmax\(0, 1fr\)')
        self.assertRegex(narrow,r'\.hero \.bot-status\s*\{[^}]*grid-column:\s*2')


    def test_tabs_line_up_with_the_title(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertIn('gap: 24px',re.search(r'(?:^|\n)\.tabs\s*\{([^}]*)\}',css).group(1))
        self.assertIn('padding: 8px 0;',re.search(r'(?:^|\n)\.tab\s*\{([^}]*)\}',css).group(1))

    def test_whole_module_row_is_clickable(self):
        # The chevron sits outside the link; a stretched link makes the whole row open the module, and the switch stays on top.
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertIn('position: relative',re.search(r'(?:^|\n)\.mod-row\s*\{([^}]*)\}',css).group(1))
        after=re.search(r'(?:^|\n)\.mod-row-link::after\s*\{([^}]*)\}',css).group(1)
        for part in ['content: ""','position: absolute','inset: 0']:self.assertIn(part,after)
        self.assertRegex(css,r'\.mod-row \.tog\s*\{[^}]*position: relative;[^}]*z-index: 1')

    def test_controls_share_one_height(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertRegex(re.search(r'\n:root\s*\{([^}]*)\}',css).group(1),r'--control-h:\s*40px')
        narrow=css[css.index('@media (max-width: 859px)'):]
        self.assertRegex(narrow,r':root\s*\{[^}]*--control-h:\s*44px')
        fixed=re.search(r'\n\.input, \.select, \.num, \.select-trigger\s*\{([^}]*)\}',css).group(1)
        for part in ['height: var(--control-h)','padding-block: 0']:self.assertIn(part,fixed)
        self.assertIn('min-height: var(--control-h)',re.search(r'\n\.btn\s*\{([^}]*)\}',css).group(1))
        self.assertIn('height: var(--control-h)',re.search(r'\n\.seg\s*\{([^}]*)\}',css).group(1))
        self.assertIn('height: var(--control-h)',re.search(r'\n\.emoji-trigger\s*\{([^}]*)\}',css).group(1))
        self.assertNotRegex(css,r'\.server-row\.is-unjoined \.btn\s*\{[^}]*min-height')

    def test_phone_touch_targets(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8');narrow=css[css.index('@media (max-width: 859px)'):]
        self.assertRegex(css,r'\n\.tog input\s*\{[^}]*inset: -9px 0')
        self.assertRegex(narrow,r'\.tog\s*\{[^}]*width: 48px;[^}]*height: 28px')
        self.assertRegex(narrow,r'\.tog input\s*\{[^}]*inset: -8px 0')
        self.assertRegex(narrow,r'\.tog input:checked \+ \.tog-track::after\s*\{[^}]*translateX\(20px\)')
        for sel in [r'\.nav-item',r'\.btn--icon',r'\.menu-btn',r'\.user-logout']:self.assertRegex(narrow,sel+r'\s*\{[^}]*min-height: 44px')
        self.assertRegex(narrow,r'\.theme-switch button\s*\{[^}]*width: 44px;[^}]*height: 36px')
        self.assertRegex(narrow,r'\.theme-switch button::after\s*\{[^}]*inset: -4px 0')

    def test_number_fields_read_left_with_units_inside(self):
        html,_=self.render('server.html')
        for id_,unit in [('am-si','秒'),('am-st','条'),('am-ct','%'),('am-rt','次'),('mod-mt','次警告'),('mod-kt','次警告'),('mod-bt','次警告')]:
            self.assertRegex(html,rf'<span class="num-field"><input class="num" type="number" inputmode="numeric" id="{id_}"[^>]*aria-describedby="{id_}-unit"[^>]*><span class="num-unit" id="{id_}-unit">{re.escape(unit)}</span></span>')
        self.assertNotIn('class="unit">条 /',html)
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        num=re.search(r'\n\.num\s*\{([^}]*)\}',css).group(1)
        for part in ['width: 120px','text-align: left','appearance: textfield']:self.assertIn(part,num)
        self.assertIn('::-webkit-inner-spin-button',css)
        self.assertIn('width: 120px',re.search(r'\n\.num-field\s*\{([^}]*)\}',css).group(1))
        self.assertIn('pointer-events: none',re.search(r'\n\.num-unit\s*\{([^}]*)\}',css).group(1))

    def test_spam_trigger_fits_small_phones(self):
        # [5 秒] 内发 [5 条] needs 284px; an indented row on a 320px phone has 272, so the fields may shrink to 96px instead of wrapping
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        field=re.search(r'\n\.num-field\s*\{([^}]*)\}',css).group(1)
        for part in ['flex: 0 1 120px','min-width: 96px']:self.assertIn(part,field)
        narrow=css[css.index('@media (max-width: 859px)'):]
        self.assertRegex(narrow,r'\.row--sentence \.row-control\s*\{[^}]*flex-wrap: nowrap')
        html,_=self.render('server.html')
        self.assertRegex(html,r'<div class="row row--sub row--sentence" data-depends-on="am-spam">')

    def test_spam_trigger_reads_seconds_then_messages(self):
        html,_=self.render('server.html')
        self.assertLess(html.index('id="am-si"'),html.index('>内发<'));self.assertLess(html.index('>内发<'),html.index('id="am-st"'))
        self.assertIn('<label class="row-title" for="am-si">触发条件</label>',html)
        self.assertRegex(html,r'id="am-st"[^>]*aria-label="消息条数"')
        zh=json.loads((ROOT/'i18n/zh.json').read_text(encoding='utf-8'))
        for key in ['messages_per','seconds_label']:self.assertNotIn(key,zh['automod'])
        self.assertEqual((zh['automod']['within'],zh['automod']['messages']),('内发','条'))

    def test_segments_are_equal_width(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        seg=re.search(r'\n\.seg\s*\{([^}]*)\}',css).group(1)
        for part in ['display: inline-grid','grid-auto-flow: column','grid-auto-columns: minmax(72px, 1fr)']:self.assertIn(part,seg)
        self.assertNotIn('flex-wrap',seg)
        after=re.search(r'\n\.seg-option::after\s*\{([^}]*)\}',css).group(1)
        for part in ['content: attr(data-label)','height: 0','visibility: hidden','font-weight: 600']:self.assertIn(part,after)
        narrow=css[css.index('@media (max-width: 859px)'):]
        self.assertRegex(narrow,r'\.seg\s*\{[^}]*display: grid;[^}]*width: 100%;[^}]*grid-auto-columns: minmax\(0, 1fr\)')
        # five options on a 320px phone leave 57px each; 4px side padding keeps a 3-character label inside its option
        self.assertRegex(narrow,r'\.seg-option\s*\{[^}]*padding: 0 4px')
        html,_=self.render('server.html')
        found=re.findall(r'class="seg-option" data-end-in="[^"]+" data-label="([^"]+)" aria-pressed="[a-z]+">([^<]+)<',html)
        self.assertEqual(len(found),4)
        for label,text in found:self.assertEqual(label,text)

    def test_sub_settings_are_indented(self):
        html,_=self.render('server.html')
        masters=set(re.findall(r'class="tog tog--head"><input type="checkbox" role="switch" id="([^"]+)"',html))
        rows=re.findall(r'<div class="(row[^"]*)" data-depends-on="([^"]+)"',html)
        self.assertEqual(sorted(d for c,d in rows if 'row--sub' in c.split()),['am-bw','am-caps','am-link','am-repeat','am-spam','am-spam'])
        for cls,dep in rows:self.assertEqual('row--sub' in cls.split(),dep not in masters,(cls,dep))
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertIn('margin-left: 16px',re.search(r'\n\.row--sub\s*\{([^}]*)\}',css).group(1))

    def test_editor_head_sits_in_the_form_column(self):
        html,_=self.render('server.html')
        for slug in EDITOR_PAGES:
            start=html.index(f'id="pg-{slug}"');page=html[start:html.index('</section>',start)]
            self.assertRegex(page,r'^[^>]*>\s*<div class="editor">\s*<div class="editor-form">\s*<div class="page-head">',slug)
            if slug=='welcome':self.assertLess(page.index('class="page-head"'),page.index('class="tabs"'))

    def test_master_switch_track_ends_on_the_control_line(self):
        # 开启/已关闭 sits left of the track so the track's right edge meets the row switches' right edge
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertIn('flex-direction: row-reverse',re.search(r'\n\.tog--head\s*\{([^}]*)\}',css).group(1))

    def test_switch_knob_sits_on_its_track(self):
        # the knob is absolutely placed; with the label text in front of the track (page heads) it must
        # measure from the track, not from the whole switch, or it lands on 开启/已关闭
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertIn('position: relative',re.search(r'\n\.tog-track\s*\{([^}]*)\}',css).group(1))
        self.assertIn('position: absolute',re.search(r'\n\.tog-track::after\s*\{([^}]*)\}',css).group(1))

    def test_page_title_takes_focus_without_a_ring(self):
        # switching pages moves focus to the title for screen readers; the title is not a control, so no ring
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertIn('outline: none',re.search(r'\n\.page-head h2:focus\s*\{([^}]*)\}',css).group(1))
        js=(ROOT/'static/js/console-core.js').read_text(encoding='utf-8')
        self.assertIn("heading.tabIndex = -1; heading.focus(",js)

    def test_giveaway_form_is_flat_rows(self):
        html,_=self.render('server.html')
        start=html.index('id="pg-giveaway"');gw=html[start:html.index('</section>',start)]
        self.assertNotIn('form-grid',gw);self.assertNotIn('class="field"',gw)
        titles=re.findall(r'class="row-title"[^>]*>([^<]+)<',gw)
        self.assertEqual(titles[:5],['奖品','中奖人数','发到哪个频道','参加限制','什么时候开奖'])
        self.assertIn('<label class="row-title" for="gw-role">参加限制</label><span class="row-hint">不选就是所有人都能参加</span>',gw)
        self.assertRegex(gw,r'<span class="num-field"><input class="num" type="number" inputmode="numeric" id="gw-winners"[^>]*><span class="num-unit" id="gw-winners-unit">人</span>')
        self.assertEqual(len(re.findall(r'class="seg-option" data-end-in="[^"]+" data-label=',gw)),4)
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertNotIn('.form-grid',css);self.assertNotRegex(css,r'\n\.field[ ,{]')
        self.assertIn('width: 240px',re.search(r'\n#gw-end\s*\{([^}]*)\}',css).group(1))

    def test_file_inputs_hide_behind_a_styled_button(self):
        for name in ['server.html','settings.html']:
            html,_=self.render(name)
            ids=re.findall(r'<input class="sr-only" type="file" id="([^"]+)"',html)
            self.assertTrue(ids,name)
            for id_ in ids:self.assertIn(f'<label class="btn btn--secondary" for="{id_}">',html)
            self.assertEqual(len(re.findall(r'type="file"',html)),len(ids),name)
        self.assertNotIn('file-selector-button',(ROOT/'static/css/console.css').read_text(encoding='utf-8'))

    def test_empty_lists_drop_their_hairlines(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertRegex(css,r':is\(\.list, \.case-list, \.lb-list, \.item-list\):has\(> \.empty:only-child\)\s*\{[^}]*border-block: 0')
        self.assertNotIn('.lb-list:has(.empty)',css)

    def test_brand_row_is_named_by_its_text(self):
        html,_=self.render('server.html')
        link=re.search(r'<a class="brand-row" href="/"[^>]*>(.*?)</a>',html,re.S)
        self.assertNotIn('aria-label',link.group(0).split('>')[0]);self.assertIn('alt=""',link.group(1))
        self.assertIn('小凛 RinBot',link.group(1));self.assertIn('主页',link.group(1))
        self.assertNotIn('homepage_label',json.loads((ROOT/'i18n/zh.json').read_text(encoding='utf-8'))['nav'])

    def test_fixed_height_fields_do_not_shrink_in_popups(self):
        # the select popup and emoji picker are column flex boxes that overflow; a fixed-height field must not be squashed
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertIn('flex-shrink: 0',re.search(r'\n\.input, \.select, \.num, \.select-trigger\s*\{([^}]*)\}',css).group(1))
        self.assertIn('flex-shrink: 0',re.search(r'\n\.seg\s*\{([^}]*)\}',css).group(1))
        self.assertIn('align-self: stretch',re.search(r'\n\.ep-tabs\s*\{([^}]*)\}',css).group(1))

    def test_hidden_file_inputs_show_focus_on_their_button(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertRegex(css,r'\n\.btn:has\(\+ \.sr-only:focus-visible\)\s*\{[^}]*outline: 2px solid var\(--accent\)')
        html,_=self.render('server.html')
        for kind in ['welcome','farewell']:
            self.assertRegex(html,rf'<span class="row-hint" id="w-{kind}-image-hint">')
            self.assertRegex(html,rf'<input class="sr-only" type="file" id="w-{kind}-file"[^>]*aria-describedby="w-{kind}-image-hint w-{kind}-image-state"')

    def test_phone_layout_keeps_new_controls_inside_the_column(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8');narrow=css[css.index('@media (max-width: 859px)'):]
        self.assertRegex(narrow,r'\.rr-row\s*\{[^}]*grid-template-columns: 44px minmax\(0, 1fr\) 44px')
        unit=re.search(r'\n\.actions > \.unit\s*\{([^}]*)\}',css).group(1)
        for part in ['min-width: 0','overflow-wrap: anywhere']:self.assertIn(part,unit)
        for sel in [r'\.brand-row',r'\.search-btn',r'\.switcher-item']:self.assertRegex(narrow,sel+r'\s*\{[^}]*min-height: 44px')

    def test_emoji_trigger_uses_the_field_colour(self):
        css=(ROOT/'static/css/console.css').read_text(encoding='utf-8')
        self.assertIn('background: var(--field)',re.search(r'\n\.emoji-trigger\s*\{([^}]*)\}',css).group(1))

class RiskyActionTests(unittest.TestCase):
    def test_risky_actions_use_the_bubble(self):
        from pathlib import Path
        site = Path(__file__).resolve().parents[1]
        for name in ['templates/settings.html', 'static/js/message-preview.js', 'static/js/modules/welcome.js']:
            self.assertNotRegex((site / name).read_text(encoding='utf-8'), r'(?<![.\w])confirm\(|window\.confirm\(', name)

class BusyGuardTests(unittest.TestCase):
    def setUp(self):
        from pathlib import Path
        self.site = Path(__file__).resolve().parents[1]

    def test_a_busy_button_cannot_ask_again(self):
        settings = (self.site / 'templates/settings.html').read_text(encoding='utf-8')
        for name in ['sendAnnounce', 'saveMaint', 'addBlacklist']:
            self.assertIn(f'async function {name}(btn){{\n        if(Console.isBusy(btn))return;', settings)
        welcome = (self.site / 'static/js/modules/welcome.js').read_text(encoding='utf-8')
        self.assertRegex(welcome, r"const button = el\(`w-\$\{kind\}-clear`\);\n\s*if \(Console\.isBusy\(button\)\) return;")

    def test_cleared_limited_fields_tell_their_ring(self):
        giveaway = (self.site / 'static/js/modules/giveaway.js').read_text(encoding='utf-8')
        self.assertRegex(giveaway, r"el\('gw-prize'\)\.value = '';\s*el\('gw-prize'\)\.dispatchEvent")
        settings = (self.site / 'templates/settings.html').read_text(encoding='utf-8')
        self.assertRegex(settings, r"getElementById\('ann-msg'\)\.value='';\s*document\.getElementById\('ann-msg'\)\.dispatchEvent")
        preview = (self.site / 'static/js/message-preview.js').read_text(encoding='utf-8')
        self.assertIn("el('w-title').dispatchEvent", preview)

class LimitFieldTests(unittest.TestCase):
    def test_limited_fields_opt_in(self):
        from pathlib import Path
        site = Path(__file__).resolve().parents[1]
        pages = (site / 'templates/server.html').read_text(encoding='utf-8') + (site / 'templates/settings.html').read_text(encoding='utf-8')
        for field in ['w-title', 'gw-prize', 'bp-act-text', 'bp-username', 'ann-msg', 'maint-msg']:
            self.assertIn(f'id="{field}" data-limit', pages)

if __name__=='__main__':unittest.main()
