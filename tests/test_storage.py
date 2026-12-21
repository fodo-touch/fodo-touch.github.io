import json, sys, time
from playwright.sync_api import sync_playwright
from helpers import *

URLT = URL + '?test'
results = []
def check(name, cond, extra=''):
    results.append((name, bool(cond))); print(('PASS' if cond else 'FAIL'), name, extra)

def layers(page):
    return page.evaluate("""() => { const flat = (ls) => ls.flatMap(l => l.children ? [l, ...flat(l.children)] : [l]);
      return flat(__fodo.editor.store.state.layers).map(l => ({type:l.type, shape:l.shape, fill:l.fill, stroke:l.stroke, color:l.color, text:l.text, name:l.name, opacity:l.opacity, blend:l.blend, visible:l.visible, x:Math.round(l.x), y:Math.round(l.y), sx:l.scaleX, rot:l.rotation, pts: l.path ? l.path.points.length : undefined, size:l.size, font:l.font})) }""")
def info(page): return page.evaluate("() => ({ id: __fodo.projects.currentId, dirty: __fodo.editor.store.dirty, name: __fodo.editor.store.name })")
def idb_projects(page): return page.evaluate("""() => new Promise((res, rej) => { const r = indexedDB.open('fodo-touch'); r.onsuccess = () => { const db=r.result; const t = db.transaction('projects'); const g = t.objectStore('projects').getAll(); g.onsuccess = () => { res(g.result.map(m => ({id:m.id,name:m.name,bytes:m.bytes,schema:m.schema}))); db.close(); }; }; r.onerror = () => rej(r.error); })""")

with sync_playwright() as p:
    b, ctx = launch(p)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URLT)
    new_project(page, 800, 600, 'Proyek Uji A')
    check('dokumen baru tanpa edit: belum disimpan otomatis', info(page)['id'] is None)
    page.wait_for_timeout(2600)
    check('tetap tidak membuat proyek kosong sendiri', len(idb_projects(page))==0)

    # buat konten: shape, teks, pen path, ubah opacity & blend
    tool(page,'shape'); drag(page,100,100,300,250)
    tool(page,'text'); click(page,400,300); page.fill('dialog textarea','Simpan Aku'); page.click('dialog button.primary'); page.wait_for_timeout(200)
    tool(page,'pen')
    for (x,y) in [(150,400),(300,380),(380,470),(220,500)]: click(page,x,y)
    tool(page,'move')
    page.evaluate("""() => { const s = __fodo.editor.store; const st = s.state; const sh = st.layers.find(l=>l.type==='shape' && l.shape==='rect');
      s.commit('uji', { ...st, layers: st.layers.map(l => l===sh ? {...l, opacity:0.5, blend:'multiply', name:'Kotak Uji', rotation: 15} : l) }); }""")
    before = layers(page)
    page.wait_for_timeout(3500)
    inf = info(page)
    check('autosave membuat proyek otomatis setelah edit', inf['id'] is not None and not inf['dirty'], str(inf))
    metas = idb_projects(page)
    check('meta menyimpan ukuran (bytes) & schema 13', len(metas)==1 and metas[0]['bytes']>0 and metas[0]['schema']==13, str(metas))

    # edit lagi -> autosave menimpa proyek yang sama, bukan menggandakan
    tool(page,'shape'); drag(page,500,100,600,200); tool(page,'move')
    page.wait_for_timeout(3500)
    check('autosave berikutnya menimpa proyek yang sama', len(idb_projects(page))==1 and not info(page)['dirty'])
    before = layers(page)

    # refresh: proyek tetap ada dan layer lengkap
    page.reload(); page.wait_for_selector('.project')
    check('proyek muncul di Proyek Terakhir setelah refresh', page.locator('.project').count()==1)
    page.click('.project-open'); page.wait_for_selector('#editor:not([hidden])'); page.wait_for_timeout(400)
    after = layers(page)
    check('semua layer kembali (jumlah)', len(after)==len(before), f'{len(before)} vs {len(after)}')
    check('properti layer sama (opacity, blend, nama, rotasi, teks, path, warna)', after==before, json.dumps([a for a,b_ in zip(after,before) if a!=b_])[:400])
    # masih bisa diedit: ubah warna teks
    page.click('[data-tab=layers]')
    rows = page.locator('#tab-layers .layer'); names=[rows.nth(i).inner_text() for i in range(rows.count())]
    ti = [i for i,t in enumerate(names) if 'Simpan' in t][0]
    rows.nth(ti).click(); page.wait_for_timeout(150)
    set_color_via_picker(page,'#layer-colors [data-lc=color]','#112233')
    check('layer teks tetap bisa diedit setelah dibuka lagi', [l for l in layers(page) if l['type']=='text'][0]['color']=='#112233')
    page.wait_for_timeout(3500)

    # manajer penyimpanan
    page.click('[data-action=home]'); page.wait_for_timeout(400)
    page.click('[data-action=storage]'); page.wait_for_selector('[data-pm-list] .pm-row')
    check('manajer menampilkan proyek + ukuran', 'MB' in page.inner_text('.pm-row') or 'KB' in page.inner_text('.pm-row'), page.inner_text('.pm-row').replace('\n',' | '))
    page.click('[data-pm-rename]'); page.fill('[data-pm-name-input]','Nama Baru'); page.click('[data-pm-rename-ok]'); page.wait_for_timeout(300)
    check('ganti nama proyek', 'Nama Baru' in page.inner_text('.pm-row') and idb_projects(page)[0]['name']=='Nama Baru')
    # hapus: batal dulu
    page.click('[data-pm-delete]'); page.click('.pm-row .btn:has-text("Batal")'); page.wait_for_timeout(100)
    check('hapus perlu konfirmasi (batal = tetap ada)', len(idb_projects(page))==1)
    # tutup & buat proyek baru: yang lama tidak rusak
    page.click('dialog button:has-text("Tutup")'); page.wait_for_timeout(200)
    page.click('[data-action=new-project]'); page.fill('dialog input[name=name]','Proyek B'); page.click('dialog button.primary'); page.wait_for_selector('#editor:not([hidden])')
    tool(page,'shape'); drag(page,100,100,200,200); tool(page,'move'); page.wait_for_timeout(3500)
    metas = idb_projects(page)
    check('proyek baru tidak menimpa proyek lama (2 proyek)', len(metas)==2 and sorted(m['name'] for m in metas)==['Nama Baru','Proyek B'], str(metas))
    # buka proyek lama lagi dari manajer
    page.click('[data-action=home]'); page.wait_for_timeout(400)
    page.click('[data-action=storage]'); page.wait_for_selector('[data-pm-list] .pm-row')
    page.locator('.pm-row', has_text='Nama Baru').locator('[data-pm-open]').click(); page.wait_for_selector('#editor:not([hidden])'); page.wait_for_timeout(400)
    check('buka proyek lama via manajer: layer utuh', len(layers(page))==len(before) and page.input_value('#project-name')=='Nama Baru')
    # hapus proyek B
    page.click('[data-action=home]'); page.wait_for_timeout(300); page.click('[data-action=storage]'); page.wait_for_selector('[data-pm-list] .pm-row')
    page.locator('.pm-row', has_text='Proyek B').locator('[data-pm-delete]').click(); page.locator('.pm-row', has_text='Proyek B').locator('[data-pm-delete-ok]').click(); page.wait_for_timeout(400)
    check('hapus dengan konfirmasi', [m['name'] for m in idb_projects(page)]==['Nama Baru'])
    page.click('dialog button:has-text("Tutup")')

    # offline
    ctx.set_offline(True)
    page.click('.resume') if page.locator('.resume').is_visible() else None
    page.wait_for_selector('#editor:not([hidden])')
    tool(page,'shape'); drag(page,50,50,120,120); tool(page,'move')
    page.wait_for_timeout(3500)
    check('autosave saat offline', not info(page)['dirty'])
    ctx.set_offline(False)
    n_before = len(layers(page))
    page.reload(); page.wait_for_selector('.project'); page.click('.project-open'); page.wait_for_selector('#editor:not([hidden])'); page.wait_for_timeout(400)
    check('data offline tetap ada setelah refresh', len(layers(page))==n_before)

    # beforeunload melindungi perubahan yang belum sempat tersimpan
    tool(page,'shape'); drag(page,300,300,380,380); tool(page,'move')
    prevented = page.evaluate("() => { const e = new Event('beforeunload', {cancelable:true}); window.dispatchEvent(e); return e.defaultPrevented; }")
    check('refresh cepat sebelum autosave: pengguna diperingatkan (beforeunload)', prevented)
    page.wait_for_timeout(3500)
    prevented = page.evaluate("() => { const e = new Event('beforeunload', {cancelable:true}); window.dispatchEvent(e); return e.defaultPrevented; }")
    check('setelah tersimpan otomatis: tidak ada peringatan', not prevented)

    # autosave dimatikan -> draf (pemulihan) tetap bekerja
    page.evaluate("() => { __fodo.settings.autosave = false; __fodo.projects.applySettings(); }")
    tool(page,'shape'); drag(page,60,300,120,360); tool(page,'move')
    page.wait_for_timeout(3200)
    check('autosave mati: perubahan tetap belum tersimpan', info(page)['dirty'])
    page.evaluate("() => { __fodo.editor.store.history; }")
    page.reload(); page.wait_for_selector('.draft', timeout=5000)
    check('pemulihan: draf muncul setelah aplikasi ditutup tak sengaja', page.locator('.draft').count()>=1, page.inner_text('.drafts')[:80])
    page.click('.draft .btn.primary'); page.wait_for_selector('#editor:not([hidden])'); page.wait_for_timeout(400)
    check('draf dipulihkan dengan layer', len(layers(page))>=n_before+1, str(len(layers(page))))
    check('tidak ada error JS', not errors, str(errors))
    b.close()
bad=[n for n,ok in results if not ok]
print('\nRINGKASAN:', len(results)-len(bad), '/', len(results), 'lulus'); sys.exit(1 if bad else 0)
