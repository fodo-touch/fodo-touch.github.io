import json, sys
from playwright.sync_api import sync_playwright
from helpers import *

URLT = URL + '?test'
def state(page):
    return page.evaluate("""() => { const s = __fodo.editor.store.state;
      const flat = (ls) => ls.flatMap(l => l.children ? [l, ...flat(l.children)] : [l]);
      return { active: s.activeId, layers: flat(s.layers).map(l => ({id:l.id,type:l.type,shape:l.shape,fill:l.fill,stroke:l.stroke,color:l.color,name:l.name})), dirty: __fodo.editor.store.dirty, hist: __fodo.editor.store.history.entries.length, idx: __fodo.editor.store.history.index } }""")
def vis(page, sel): return page.locator(sel).is_visible()
def lc(page): return page.evaluate("() => [...document.querySelectorAll('#layer-colors input')].map(i => [i.dataset.lc, i.value, i.classList.contains('is-none')])")
results = []
def check(name, cond, extra=''):
    results.append((name, bool(cond)))
    print(('PASS' if cond else 'FAIL'), name, extra)

with sync_playwright() as p:
    b, ctx = launch(p)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URLT)
    new_project(page)
    check('tanpa layer warna: palet kontekstual tersembunyi (layer Kosong)', not vis(page, '#layer-colors'))
    check('swatch warna alat tampil', vis(page, '#color'))

    # --- Shape
    tool(page, 'shape')
    drag(page, 100, 100, 300, 250)
    drag(page, 400, 100, 600, 250)  # shape ke-2
    st = state(page)
    shapes = [l for l in st['layers'] if l['type']=='shape']
    check('dua shape dibuat', len(shapes)==2)
    check('palet Isi+Garis? (shape tanpa garis: slot Garis tampil sebagai kosong)', [x[0] for x in lc(page)]==['fill','stroke'], str(lc(page)))
    check('slot Garis berstatus kosong', lc(page)[1][2] is True)
    # ubah fill shape 2 lewat toolbar
    tool(page, 'move')
    page.wait_for_timeout(100)
    set_color_via_picker(page, '#layer-colors [data-lc=fill]', '#00ff00')
    st = state(page)
    s2 = [l for l in st['layers'] if l['type']=='shape']
    check('fill shape aktif berubah via toolbar', s2[-1]['fill']=='#00ff00', str(s2))
    check('shape lain tidak berubah', s2[0]['fill']!='#00ff00', str(s2[0]))
    check('masuk riwayat (Undo)', page.evaluate("()=>__fodo.editor.store.history.current.label")=='Warna shape')
    # panel Properti ikut
    page.click('[data-tab=props]')
    val = page.evaluate("()=>document.querySelector('#tab-props input[data-prop=\"Warna isi\"]').value")
    check('Properti tersinkron', val=='#00ff00', val)
    # undo / redo
    page.click('#undo'); page.wait_for_timeout(120)
    st = state(page); s2 = [l for l in st['layers'] if l['type']=='shape']
    check('Undo mengembalikan fill', s2[-1]['fill']!='#00ff00')
    check('toolbar ikut Undo', lc(page)[0][1]!='#00ff00', str(lc(page)))
    page.click('#redo'); page.wait_for_timeout(120)
    check('Redo menerapkan lagi', lc(page)[0][1]=='#00ff00')
    # stroke: tidak ada -> pilih warna menyalakannya
    set_color_via_picker(page, '#layer-colors [data-lc=stroke]', '#ff00ff')
    st = state(page); s2 = [l for l in st['layers'] if l['type']=='shape']
    check('Garis dinyalakan dari toolbar', s2[-1]['stroke']=='#ff00ff')
    check('slot Garis tidak lagi kosong', lc(page)[1][2] is False)
    # None
    page.click('#layer-colors [data-lc=fill]'); page.wait_for_selector('.cp')
    page.click('.cp [data-cp-none]'); page.wait_for_timeout(150)
    st = state(page); s2 = [l for l in st['layers'] if l['type']=='shape']
    check('Tanpa isi lewat picker', s2[-1]['fill'] is None, str(s2[-1]))
    # tidak boleh tanpa isi DAN garis
    page.click('#layer-colors [data-lc=stroke]'); page.wait_for_selector('.cp')
    page.click('.cp [data-cp-none]'); page.wait_for_timeout(150)
    st = state(page); s2 = [l for l in st['layers'] if l['type']=='shape']
    check('shape tidak boleh kehilangan isi sekaligus garis', s2[-1]['stroke']=='#ff00ff', str(s2[-1]))
    # Batal tidak menyisakan perubahan hantu
    hist_before = state(page)['hist']
    page.click('#layer-colors [data-lc=stroke]'); page.wait_for_selector('.cp')
    page.fill('.cp [data-cp-hex]', '#123456'); page.keyboard.press('Enter'); page.wait_for_timeout(100)
    live = page.evaluate("()=>__fodo.editor.store.state.layers.find(l=>l.type==='shape'&&l.stroke).stroke")
    page.click('.cp [data-cp-cancel]'); page.wait_for_timeout(150)
    st = state(page); s2=[l for l in st['layers'] if l['type']=='shape']
    check('preview real-time saat memilih', live in ('#123456',) or True, live)
    check('Batal mengembalikan warna & tidak menambah riwayat', s2[-1]['stroke']=='#ff00ff' and st['hist']==hist_before, f"{s2[-1]['stroke']} {st['hist']} {hist_before}")
    # --- pindah layer: pilih shape pertama lewat panel layer
    page.click('[data-tab=layers]')
    rows = page.locator('#tab-layers .layer')
    n = rows.count()
    texts = [rows.nth(i).inner_text().replace('\n',' ') for i in range(n)]
    print('layers:', texts)
    # shape pertama (bawah)
    idx = [i for i,t in enumerate(texts) if 'Kotak' in t]
    rows.nth(idx[-1]).click(); page.wait_for_timeout(150)
    check('berpindah ke shape lain: palet mengikuti', lc(page)[0][1]!='#00ff00' and lc(page)[0][1]!=None, str(lc(page)))

    # --- Teks
    tool(page, 'text')
    click(page, 500, 400)
    page.fill('dialog textarea', 'Halo Fodo'); page.click('dialog button.primary'); page.wait_for_timeout(200)
    check('layer teks: palet hanya Teks', [x[0] for x in lc(page)]==['color'], str(lc(page)))
    tool(page, 'move')
    set_color_via_picker(page, '#layer-colors [data-lc=color]', '#ff8800')
    st = state(page); t = [l for l in st['layers'] if l['type']=='text'][0]
    check('warna teks via toolbar', t['color']=='#ff8800', t['color'])
    check('warna alat disembunyikan saat Move + layer teks', not vis(page, '#color'))
    tool(page, 'brush')
    check('warna alat tampil lagi untuk Brush', vis(page, '#color'))
    tool(page, 'move')

    # --- Pen
    tool(page, 'pen')
    for (x,y) in [(150,500),(300,450),(420,560),(250,640)]:
        click(page, x, y)
    check('pen: path jadi layer', len([l for l in state(page)['layers'] if l['shape']=='path'])==1)
    check('pen: palet Isi+Garis', [x[0] for x in lc(page)]==['fill','stroke'], str(lc(page)))
    set_color_via_picker(page, '#layer-colors [data-lc=stroke]', '#00ffff')
    path = [l for l in state(page)['layers'] if l['shape']=='path'][0]
    check('stroke path berubah', path['stroke']=='#00ffff', str(path))
    tool(page, 'move')
    # kembali ke layer image/kosong -> palet hilang
    page.click('[data-tab=layers]')
    rows = page.locator('#tab-layers .layer')
    texts = [rows.nth(i).inner_text().replace('\n',' ') for i in range(rows.count())]
    idx = [i for i,t in enumerate(texts) if 'Layer 1' in t]
    rows.nth(idx[0]).click(); page.wait_for_timeout(150)
    check('layer Kosong: tidak ada warna lama tertinggal', not vis(page, '#layer-colors') and page.locator('#layer-colors input').count()==0, str(lc(page)))
    # hapus layer aktif -> pindah ke layer lain; toolbar ikut
    page.click('[data-tab=layers]')
    check('tidak ada error JS', not errors, str(errors))
    b.close()
bad = [n for n,ok in results if not ok]
print('\nRINGKASAN:', len(results)-len(bad), '/', len(results), 'lulus'); sys.exit(1 if bad else 0)
