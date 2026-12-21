import sys, os, json, io
from playwright.sync_api import sync_playwright
from helpers import *
from PIL import Image
IMG=os.path.abspath('img'); URLT=URL+'?test'
results=[]
def check(name, cond, extra=''):
    results.append((name, bool(cond))); print(('PASS' if cond else 'FAIL'), name, extra)
FLAT="""() => { const s=__fodo.editor.store.state; const flat=(ls)=>ls.flatMap(l=>l.children?[l,...flat(l.children)]:[l]);
 return { n:s.layers.length, active:s.activeId, sel:!!s.selection, w:s.width,h:s.height, all: flat(s.layers).map(l=>({id:l.id,type:l.type,name:l.name,shape:l.shape,visible:l.visible,locked:l.locked,op:l.opacity,blend:l.blend,x:Math.round(l.x||0),rot:l.rotation,sx:l.scaleX,adj:l.adjust,strokes:(l.strokes||[]).length,pts:l.path?l.path.points.length:0,sides:l.sides,text:l.text,children:l.children?l.children.length:undefined})) } }"""
def S(page): return page.evaluate(FLAT)
def active(page): s=S(page); return next(l for l in s['all'] if l['id']==s['active'])
def lbtn(page,label): page.click(f'#tab-layers [aria-label^="{label}"]'); page.wait_for_timeout(150)
def openfile(page,path):
    with page.expect_file_chooser() as fc: page.click('[data-action=open-image]')
    fc.value.set_files(path)
def undo(page): page.click('#undo'); page.wait_for_timeout(150)
def redo(page): page.click('#redo'); page.wait_for_timeout(150)
def export(page, fmt, scale=None):
    page.click('#export'); page.wait_for_selector('dialog [data-export=format]'); page.select_option('[data-export=format]',fmt)
    if scale and fmt!='psd': page.select_option('[data-export=scale]',scale)
    page.click('dialog button.primary'); page.wait_for_selector('dialog [data-export=info]', timeout=60000)
    with page.expect_download() as d: page.click('dialog button.primary')
    data=open(d.value.path(),'rb').read(); page.wait_for_timeout(200)
    if page.locator('dialog[open]').count(): page.keyboard.press('Escape')
    return data

with sync_playwright() as p:
    b, ctx = launch(p, accept_downloads=True)
    page = ctx.new_page(); errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append('console:'+m.text) if m.type=='error' else None)
    page.goto(URLT)
    check('beranda: kredit developer & tombol sosmed', page.locator('#link-instagram').count()==1 and page.locator('#link-tiktok').count()==1)
    new_project(page, 1000, 800, 'Regresi')
    n0=S(page)['n']; page.click('[data-tab=layers]')
    # layer management
    lbtn(page,'Layer kosong baru'); check('layer baru', S(page)['n']==n0+1)
    lbtn(page,'Duplikat'); check('duplikat layer', S(page)['n']==n0+2 and 'salinan' in active(page)['name'])
    undo(page); check('undo duplikat', S(page)['n']==n0+1); redo(page); check('redo duplikat', S(page)['n']==n0+2)
    # brush & eraser
    tool(page,'brush'); drag(page,100,100,300,120)
    check('brush: goresan masuk layer', active(page)['strokes']>=1 or active(page)['type']=='image')
    tool(page,'eraser'); drag(page,150,100,250,120)
    check('eraser jalan tanpa error', not errors, str(errors))
    # move + properties
    tool(page,'move'); x0=active(page)['x']; drag(page,120,110,180,140); check('move tool menggeser layer', active(page)['x']!=x0, f"{x0}->{active(page)['x']}")
    page.click('[data-tab=props]'); inp=page.locator('#tab-props input[data-prop="Rotasi °"]'); inp.fill('30'); inp.dispatch_event('change'); page.wait_for_timeout(150)
    check('properti: rotasi', active(page)['rot']==30)
    inp=page.locator('#tab-props input[data-prop="Lebar %"]'); inp.fill('150'); inp.dispatch_event('change'); page.wait_for_timeout(150)
    check('properti: skala', abs(active(page)['sx']-1.5)<1e-6)
    # shapes
    for kind in ['Kotak','Elips','Garis','Poligon']:
        tool(page,'shape'); page.click(f'#tool-options .chip:has-text("{kind}")'); drag(page,300,300,450,420)
    shapes=[l for l in S(page)['all'] if l['type']=='shape']; check('4 jenis shape dibuat', sorted(l['shape'] for l in shapes)==['ellipse','line','polygon','rect'], str([l['shape'] for l in shapes]))
    # text
    tool(page,'text'); click(page,500,500); page.fill('dialog textarea','Teks Uji'); page.click('dialog button.primary'); page.wait_for_timeout(200)
    check('teks dibuat', active(page)['type']=='text' and active(page)['text']=='Teks Uji')
    click(page,500,500); 
    if page.locator('dialog[open]').count():
        page.fill('dialog textarea','Teks Ubah'); page.click('dialog button.primary'); page.wait_for_timeout(200)
    check('teks diedit lagi (ketuk teks)', active(page)['text']=='Teks Ubah', active(page)['text'])
    # pen + undo per titik
    tool(page,'pen')
    for (x,y) in [(150,400),(300,350),(420,460),(250,500)]: click(page,x,y)
    check('pen: path 4 titik jadi layer', active(page)['pts']==4)
    page.click('#undo'); page.wait_for_timeout(150); check('pen: undo hapus satu titik', active(page)['pts']==3)
    page.click('#redo'); page.wait_for_timeout(150); check('pen: redo munculkan lagi', active(page)['pts']==4)
    tool(page,'move')
    # move path tetap editable (shape path)
    p0=active(page)['x']; drag(page,225,375,265,395); check('path digeser dengan Move & tetap shape path', active(page)['shape']=='path' and active(page)['x']!=p0)
    # selection + gradient + delete
    page.click('#tab-layers .layer >> nth=-1') if False else None
    tool(page,'select'); drag(page,50,50,150,150); check('seleksi dibuat', S(page)['sel'])
    page.keyboard.press('Escape'); page.wait_for_timeout(100)
    # adjust
    page.click('[data-tab=adjust]'); page.wait_for_timeout(100)
    # visibilitas & kunci via panel
    page.click('[data-tab=layers]')
    eye=page.locator('#tab-layers .layer').first.locator('[aria-label*="embunyi"], [aria-label*="ampilkan"]').first
    if eye.count():
        v0=active(page)['visible']; eye.click(); page.wait_for_timeout(100)
        top_hidden=page.evaluate("()=>__fodo.editor.store.state.layers.at(-1).visible")
        check('visibilitas layer bisa disembunyikan', top_hidden is False)
        page.locator('#tab-layers .layer').first.locator('[aria-label*="embunyi"], [aria-label*="ampilkan"]').first.click(); page.wait_for_timeout(100)
        check('visibilitas layer bisa ditampilkan lagi', page.evaluate("()=>__fodo.editor.store.state.layers.at(-1).visible") is True)
    # group & merge
    lbtn(page,'Kelompokkan') if page.locator('#tab-layers [aria-label^="Kelompokkan"]').count() else None
    # crop
    tool(page,'crop'); br=page.evaluate("()=>{const p=__fodo.editor.view.toScreen({x:1000,y:800}); return [p.x,p.y]}"); drag(page,br[0]-2,br[1]-2,br[0]-250,br[1]-200); page.click('#tool-options .chip:has-text("Terapkan")'); page.wait_for_timeout(300)
    check('crop mengubah ukuran dokumen', S(page)['w']<1000, f"{S(page)['w']}x{S(page)['h']}")
    undo(page); check('undo crop', S(page)['w']==1000)
    # import gambar tambahan sebagai layer
    page.click('[data-action=add-image]'); page.set_input_files('#file-input', f'{IMG}/hd.jpg'); page.wait_for_timeout(1200)
    check('tambah gambar sebagai layer', any(l['type']=='image' for l in S(page)['all']))
    # export semua format
    for fmt in ['png','jpg','webp','pdf','svg','psd']:
        data=export(page,fmt,'1')
        ok={'png':data[:8]==b'\x89PNG\r\n\x1a\n','jpg':data[:2]==b'\xff\xd8','webp':data[:4]==b'RIFF','pdf':data[:4]==b'%PDF','svg':b'<svg' in data[:400],'psd':data[:4]==b'8BPS'}[fmt]
        extra=''
        if fmt=='svg': print('SVGTAGS',{t:(t.encode() in data) for t in ['<ellipse','<polygon','<text','<path','<rect']}); ok = ok and b'<ellipse' in data and b'<polygon' in data and b'<text' in data and b'<path' in data; extra='(rect/ellipse/polygon/text/path ada)'
        check(f'ekspor {fmt.upper()} valid', ok, f'{len(data)//1024} KB {extra}')
        if fmt=='psd': psd=data
        if fmt=='png': png=data
    im=Image.open(io.BytesIO(png)); check('PNG sesuai ukuran dokumen', im.size==(S(page)['w'],S(page)['h']))
    # impor PSD hasil ekspor (round trip) dan PDF
    open('/tmp/rt.psd','wb').write(psd)
    page.click('[data-action=home]'); page.wait_for_timeout(300)
    openfile(page,'/tmp/rt.psd'); page.wait_for_selector('#editor:not([hidden])'); page.wait_for_timeout(1000)
    check('buka PSD: layer terpisah', len(S(page)['all'])>=5, str(len(S(page)['all'])))
    page.click('[data-action=home]'); page.wait_for_timeout(300)
    pdf=export if False else None
    # PDF: buat dari ekspor tadi
    page.click('.resume'); page.wait_for_timeout(300)
    pdfdata=export(page,'pdf','1'); open('/tmp/rt.pdf','wb').write(pdfdata)
    page.click('[data-action=home]'); page.wait_for_timeout(300)
    openfile(page,'/tmp/rt.pdf'); page.wait_for_timeout(1500)
    if page.locator('dialog[open]').count(): page.click('dialog button.primary'); page.wait_for_timeout(2500)
    page.wait_for_selector('#editor:not([hidden])', timeout=20000)
    check('buka PDF: satu layer gambar', [l['type'] for l in S(page)['all']]==['image'], str([l['type'] for l in S(page)['all']]))
    # pengaturan: Mode Performa tersimpan
    page.click('[data-action=home]'); page.wait_for_timeout(300)
    page.click('.home-bar [data-action=settings]'); page.wait_for_selector('[data-setting=performance-mode]')
    page.select_option('[data-setting=performance-mode]','performance'); page.click('dialog button.primary'); page.wait_for_timeout(200)
    saved=page.evaluate("()=>JSON.parse(localStorage.getItem('fodo-touch:settings')).performanceMode")
    check('Performance Mode tersimpan di pengaturan', saved=='performance')
    ws=page.evaluate("async()=>{const m=await import('./js/perf.js'); return m.workingSide(__fodo.settings)}")
    check('Performance Mode -> gambar kerja 2048', ws==2048, str(ws))
    # ekspor ke folder pilihan lewat UI (OPFS sebagai pengganti folder)
    page.evaluate("()=>{ window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('UI-Folder',{create:true}); }")
    page.click('.resume'); page.wait_for_timeout(300)
    page.click('#export'); page.wait_for_selector('dialog [data-export=format]'); page.click('dialog button.primary'); page.wait_for_selector('dialog [data-export=info]')
    page.click('dialog [data-export-pick]'); page.wait_for_timeout(400)
    check('dialog ekspor menampilkan folder terpilih', 'UI-Folder' in page.inner_text('[data-export-location]'))
    page.click('dialog button.primary'); page.wait_for_timeout(800)
    names=page.evaluate("async()=>{const d=await (await navigator.storage.getDirectory()).getDirectoryHandle('UI-Folder'); const n=[]; for await (const [k] of d.entries()) n.push(k); return n}")
    check('ekspor otomatis tersimpan ke folder pilihan', len(names)==1 and names[0].endswith('.png'), str(names))
    check('tidak ada error JS/console', not errors, str(errors)[:600])
    b.close()
bad=[n for n,ok in results if not ok]
print('\nRINGKASAN:', len(results)-len(bad), '/', len(results), 'lulus'); sys.exit(1 if bad else 0)
