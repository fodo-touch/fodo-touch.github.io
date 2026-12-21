import sys, os, json
from playwright.sync_api import sync_playwright
from helpers import *
IMG=os.path.abspath('img'); PROFILE='/tmp/pw-profile-compat'; phase=sys.argv[1]
URLC='http://localhost:8014/index.html?test'
FLAT="""() => { const flat=(ls)=>ls.flatMap(l=>l.children?[l,...flat(l.children)]:[l]); return flat(__fodo.editor.store.state.layers).map(l=>({type:l.type,name:l.name,shape:l.shape,fill:l.fill,stroke:l.stroke,color:l.color,text:l.text,op:l.opacity,blend:l.blend,w:l.width,h:l.height,x:Math.round(l.x),y:Math.round(l.y),orig:!!l.original})) }"""
with sync_playwright() as p:
    ctx = p.chromium.launch_persistent_context(PROFILE, viewport={'width':1100,'height':760}, accept_downloads=True)
    page = ctx.pages[0] if ctx.pages else ctx.new_page(); errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    if phase=='make':
        page.goto('http://localhost:8014/index.html')
        page.set_input_files('#file-input', f'{IMG}/hd.jpg'); page.wait_for_selector('#editor:not([hidden])'); page.wait_for_timeout(400)
        tool(page,'brush'); drag(page,200,200,400,260)
        tool(page,'shape'); drag(page,100,100,300,250)
        tool(page,'text'); click(page,500,300); page.fill('dialog textarea','Phase 12'); page.click('dialog button.primary'); page.wait_for_timeout(200)
        tool(page,'pen')
        for (x,y) in [(150,400),(300,380),(380,470),(220,500)]: click(page,x,y)
        tool(page,'move'); page.fill('#project-name','Proyek Phase 12'); page.keyboard.press('Tab')
        page.click('#save'); page.wait_for_timeout(2500)
        print('P12 saved; layers:', page.locator('#tab-layers .layer').count())
    else:
        cdp=ctx.new_cdp_session(page); cdp.send('Network.enable'); cdp.send('Network.setCacheDisabled',{'cacheDisabled':True})
        page.goto(URLC); page.wait_for_selector('.project')
        print('daftar:', page.inner_text('.recent').replace('\n',' | '))
        page.click('.project-open'); page.wait_for_selector('#editor:not([hidden])'); page.wait_for_timeout(600)
        ls=page.evaluate(FLAT); print(json.dumps(ls)[:600])
        types=[l['type'] for l in ls]
        ok1 = types.count('image')>=1 and 'text' in types and types.count('shape')>=2
        print('PASS' if ok1 else 'FAIL','proyek Phase 12 terbuka di Phase 13 dengan semua layer', types)
        # edit warna teks lewat toolbar & simpan ulang
        page.click('[data-tab=layers]'); rows=page.locator('#tab-layers .layer')
        i=[k for k in range(rows.count()) if 'Phase 12' in rows.nth(k).inner_text()][0]; rows.nth(i).click(); page.wait_for_timeout(150)
        set_color_via_picker(page,'#layer-colors [data-lc=color]','#33cc99')
        page.wait_for_timeout(3500)
        print('PASS' if not page.evaluate("()=>__fodo.editor.store.dirty") else 'FAIL', 'autosave menimpa proyek Phase 12 (format baru) tanpa error')
        page.reload(); page.wait_for_selector('.project'); page.click('.project-open'); page.wait_for_selector('#editor:not([hidden])'); page.wait_for_timeout(600)
        ls2=page.evaluate(FLAT); t=[l for l in ls2 if l['type']=='text'][0]
        print('PASS' if t['color']=='#33cc99' and len(ls2)==len(ls) else 'FAIL','buka ulang setelah disimpan format Phase 13', t['color'], len(ls2))
        # ekspor
        page.click('#export'); page.select_option('[data-export=format]','png'); page.click('dialog button.primary'); page.wait_for_selector('[data-export=info]')
        print('PASS','ekspor proyek lama:', page.inner_text('[data-export=info]'))
    print('errors:', errors)
    ctx.close()
