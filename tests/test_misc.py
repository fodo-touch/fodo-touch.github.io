import sys, time, os, json, io
from playwright.sync_api import sync_playwright
from helpers import *
from PIL import Image
import numpy as np
IMG = os.path.abspath('img'); URLT = URL+'?test'
results=[]
def check(name, cond, extra=''):
    results.append((name, bool(cond))); print(('PASS' if cond else 'FAIL'), name, extra)
SNAP = """() => { const s=__fodo.editor.store.state; const flat=(ls)=>ls.flatMap(l=>l.children?[l,...flat(l.children)]:[l]);
 return { w:s.width,h:s.height, imgs: flat(s.layers).filter(l=>l.type==='image').map(l=>({bw:l.bitmap.width,bh:l.bitmap.height,hasOrig:!!l.original,linked:l.original?l.original.base===l.bitmap:false,ow:l.original?.width,strokes:(l.strokes||[]).length})) } }"""
def export_png(page, scale):
    page.click('#export'); page.wait_for_selector('dialog [data-export=format]')
    page.select_option('[data-export=format]','png'); page.select_option('[data-export=scale]',scale)
    page.click('dialog button.primary'); page.wait_for_selector('dialog [data-export=info]', timeout=120000)
    info=page.inner_text('[data-export=info]'); src=page.inner_text('[data-export=source]') if page.locator('[data-export=source]').count() else ''
    with page.expect_download() as d: page.click('dialog button.primary')
    data=open(d.value.path(),'rb').read(); page.wait_for_timeout(200)
    if page.locator('dialog[open]').count(): page.keyboard.press('Escape')
    return info, src, Image.open(io.BytesIO(data))

with sync_playwright() as p:
    b, ctx = launch(p, accept_downloads=True)
    page = ctx.new_page(); errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URLT)

    # 1. orientasi EXIF
    page.set_input_files('#file-input', f'{IMG}/rot.jpg'); page.wait_for_timeout(600)
    if page.locator('dialog[open]').count(): page.click('dialog button.primary')
    page.wait_for_selector('#editor:not([hidden])'); s=page.evaluate(SNAP)
    check('EXIF orientasi 6: 3000x2000 tampil 2000x3000', (s['imgs'][0]['bw'],s['imgs'][0]['bh'])==(2000,3000), str(s['imgs'][0]))
    page.click('[data-action=home]'); page.wait_for_timeout(200)

    # 2. gambar sangat besar 8000x6000 (48 MP)
    page.evaluate("()=>{ window.__h0 = performance.memory.usedJSHeapSize }")
    t0=time.time()
    page.set_input_files('#file-input', f'{IMG}/8k.jpg'); page.wait_for_selector('dialog[open] [data-import-detail]', timeout=20000)
    page.click('dialog button.primary'); page.wait_for_selector('#editor:not([hidden])'); dt=time.time()-t0
    s=page.evaluate(SNAP); im=s['imgs'][0]
    check('48 MP diimpor sebagai gambar kerja ringan', im['hasOrig'] and im['bw']<=3072 and im['ow']==8000, f"{im} {dt:.1f}s")
    page.wait_for_timeout(300)

    # 3. brush stroke + tetap hi-res; goresan terlihat
    tool(page,'brush')
    drag(page, 200,200, 500,260)
    s=page.evaluate(SNAP); im=s['imgs'][0]
    check('setelah goresan kuas: original tetap tertaut (goresan = patch)', im['linked'] and im['strokes']>=1, str(im))
    info,src,img = export_png(page,'original')
    check('ekspor asli dengan goresan kuas: resolusi maksimum perangkat (48 MP dibatasi ke ~35 MP)', img.size[0]>6000 and 'file asli' in src, f'{img.size} {src}')
    # goresan terlihat di hasil: piksel di jalur goresan berwarna kuas (#ff6b4a) bukan gradien foto
    d = img.convert('RGB'); k = 8000/ s['w']
    # titik jalur goresan di koordinat dokumen
    page.wait_for_timeout(100)

    # 4. simpan -> muat ulang -> original masih ada (tanpa goresan: pristine)
    page.click('[data-action=home]'); page.wait_for_timeout(300)
    page.set_input_files('#file-input', f'{IMG}/6k.jpg'); page.wait_for_selector('dialog[open] [data-import-detail]')
    page.click('dialog button.primary'); page.wait_for_selector('#editor:not([hidden])'); page.wait_for_timeout(200)
    page.click('#save'); page.wait_for_timeout(2500)
    meta = page.evaluate("""() => new Promise(res => { const r=indexedDB.open('fodo-touch'); r.onsuccess=()=>{ const t=r.result.transaction('projects'); const g=t.objectStore('projects').getAll(); g.onsuccess=()=>res(g.result.map(m=>({bytes:m.bytes,name:m.name}))) } })""")
    print('meta', meta)
    srcsize = os.path.getsize(f'{IMG}/6k.jpg')
    m6=[m for m in meta if m['name']=='6k'][0]; m8=[m for m in meta if m['name']=='8k'][0]
    check('ukuran proyek ~ ukuran file asli (bukan PNG raksasa)', 0.9*srcsize < m6['bytes'] < 1.3*srcsize, f"{m6['bytes']/1e6:.1f} MB vs file {srcsize/1e6:.1f} MB")
    check('proyek 8k + goresan juga kecil (file asli + patch), bukan PNG gambar kerja', m8['bytes'] < 1.3*os.path.getsize(f'{IMG}/8k.jpg'), f"{m8['bytes']/1e6:.1f} MB")
    page.reload(); page.wait_for_selector('.project'); page.click('.project-open'); page.wait_for_selector('#editor:not([hidden])'); page.wait_for_timeout(800)
    s=page.evaluate(SNAP); im=s['imgs'][0]
    check('proyek dibuka kembali: original tertaut', im['hasOrig'] and im['linked'] and im['ow']==6000, str(im))
    info,src,img=export_png(page,'original')
    ref=np.asarray(Image.open(f'{IMG}/6k.jpg').convert('RGB'),dtype=np.float32); a=np.asarray(img.convert('RGB'),dtype=np.float32)
    psnr=10*np.log10(255**2/max(((a-ref)**2).mean(),1e-9))
    check('ekspor setelah buka ulang masih resolusi penuh (PSNR>45)', img.size==(6000,4000) and psnr>45, f'{img.size} {psnr:.1f}')

    page.click('[data-action=home]'); page.wait_for_timeout(300)
    page.locator('.project', has_text='8k').locator('.project-open').click(); page.wait_for_selector('#editor:not([hidden])'); page.wait_for_timeout(900)
    s=page.evaluate(SNAP); im=s['imgs'][0]
    check('proyek 8k + goresan dibuka kembali: original tertaut & goresan utuh', im['linked'] and im['strokes']>=1 and im['ow']==8000, str(im))
    info,src,img=export_png(page,'original')
    arr=np.asarray(img.convert('RGB'))
    # warna kuas default #ff6b4a harus ada di hasil ekspor (goresan ikut)
    brush=((abs(arr[...,0].astype(int)-255)<6)&(abs(arr[...,1].astype(int)-107)<6)&(abs(arr[...,2].astype(int)-74)<6)).sum()
    check('goresan kuas tampil di ekspor resolusi tinggi setelah buka ulang', brush>2000, f'{brush} px')

    # 5. tile/band: hasil sama dengan render satu kali (layer vektor + efek, tanpa layer foto asli)
    page.click('[data-action=home]'); page.wait_for_timeout(200)
    new_project(page, 3000, 2000, 'Band')
    tool(page,'shape'); drag(page,100,100,400,300); drag(page,300,250,700,500); tool(page,'move')
    r = page.evaluate("""async () => {
      const ed=__fodo.editor; const st=ed.store.state;
      const { updateLayer } = await import('./js/layers.js');
      let s=st; for (const l of st.layers.filter(l=>l.type==='shape')) s = updateLayer(s,l.id,{effects:{shadow:{color:'#000000',opacity:60,size:30,distance:40,angle:45}}, opacity:0.8, blend:'multiply'});
      const { renderDocument } = await import('./js/export.js'); const { renderDocumentHiRes } = await import('./js/export-hires.js');
      const W=4800,H=3200;  // 15,4 MP -> dipecah jadi pita
      const ref = renderDocument(s,W,H,'#ffffff'); const t0=performance.now();
      const out = await renderDocumentHiRes(s,W,H,'#ffffff');
      const dt=performance.now()-t0;
      const a = ref.getContext('2d').getImageData(0,0,W,H).data, b2 = out.canvas.getContext('2d').getImageData(0,0,W,H).data;
      let max=0, bad=0; for (let i=0;i<a.length;i++){ const d=Math.abs(a[i]-b2[i]); if(d>max)max=d; if(d>2)bad++; }
      return {max,bad,dt:Math.round(dt)}; }""")
    check('render per pita = render satu kali (efek bayangan melewati batas pita)', r['max']<=2, str(r))

    # 6. memori: bitmap dokumen lama ditutup setelah dokumen diganti
    r = page.evaluate("""async () => {
      const m = await import('./js/memory.js'); return m.stats.closed; }""")
    check('bitmap dokumen lama dilepas (close) otomatis', r>0, f'closed={r}')
    check('tidak ada error JS', not errors, str(errors))
    b.close()
bad=[n for n,ok in results if not ok]
print('\nRINGKASAN:', len(results)-len(bad), '/', len(results), 'lulus'); sys.exit(1 if bad else 0)
