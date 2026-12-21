import json, sys, time, os, io
from playwright.sync_api import sync_playwright
from helpers import *
from PIL import Image
import numpy as np

URLT = URL + '?test'
IMG = os.path.abspath('img')
results = []
def check(name, cond, extra=''):
    results.append((name, bool(cond))); print(('PASS' if cond else 'FAIL'), name, extra)

def snap(page):
    return page.evaluate("""() => { const s = __fodo.editor.store.state; const flat=(ls)=>ls.flatMap(l=>l.children?[l,...flat(l.children)]:[l]);
      return { w:s.width, h:s.height, imgs: flat(s.layers).filter(l=>l.type==='image').map(l=>({bw:l.bitmap.width,bh:l.bitmap.height,lw:l.width,lh:l.height,hasOrig: !!l.original, ow:l.original?.width, oh:l.original?.height, linked: l.original ? l.original.base===l.bitmap : false})) } }""")

def do_export(page, fmt='png', scale=None, w=None):
    page.click('#export'); page.wait_for_selector('dialog [data-export=format]')
    page.select_option('[data-export=format]', fmt)
    if scale: page.select_option('[data-export=scale]', scale)
    if w: page.fill('[data-export=width]', str(w))
    t0=time.time()
    page.click('dialog button.primary')
    page.wait_for_selector('dialog [data-export=info]', timeout=120000)
    dt=time.time()-t0
    info = page.inner_text('[data-export=info]')
    src = page.inner_text('[data-export=source]') if page.locator('[data-export=source]').count() else ''
    # grab blob via preview img src? use download instead
    with page.expect_download() as d:
        page.click('dialog button.primary')
    path = d.value.path()
    data = open(path,'rb').read()
    page.wait_for_timeout(200)
    if page.locator('dialog[open]').count(): page.keyboard.press('Escape')
    return info, src, data, dt

with sync_playwright() as p:
    b, ctx = launch(p, accept_downloads=True)
    page = ctx.new_page(); errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URLT)
    print('profil:', page.evaluate("()=>({mem:navigator.deviceMemory, cores:navigator.hardwareConcurrency})"))
    ws = page.evaluate("async()=>{const m=await import('./js/perf.js'); return {ws:m.workingSide(__fodo.settings), mode:m.effectiveMode(__fodo.settings), maxExp:m.maxExportPixels(__fodo.settings)}}")
    print(ws)

    # --- gambar kecil: tidak ada dialog
    t0=time.time()
    page.set_input_files('#file-input', f'{IMG}/hd.jpg'); page.wait_for_selector('#editor:not([hidden])')
    check('1920x1080: tanpa dialog, tanpa downscale', page.locator('dialog[open]').count()==0 and snap(page)['imgs'][0]['bw']==1920 and not snap(page)['imgs'][0]['hasOrig'], f'{time.time()-t0:.2f}s')
    page.click('[data-action=home]'); page.wait_for_timeout(300)

    # --- 4000x3000
    t0=time.time()
    page.set_input_files('#file-input', f'{IMG}/4k.jpg'); page.wait_for_timeout(800)
    dlg = page.locator('dialog[open]').count()
    if dlg: page.click('dialog button.primary')
    page.wait_for_selector('#editor:not([hidden])')
    s=snap(page); print('4k', s, 'dialog' if dlg else 'tanpa dialog', f'{time.time()-t0:.2f}s')
    page.click('[data-action=home]'); page.wait_for_timeout(300)

    # --- 6000x4000: dialog muncul
    t0=time.time()
    page.set_input_files('#file-input', f'{IMG}/6k.jpg'); page.wait_for_selector('dialog[open] [data-import-detail]', timeout=15000)
    txt = page.inner_text('dialog'); print(txt.replace('\n',' | ')[:400])
    check('6000x4000: dialog impor muncul dengan resolusi asli & kerja', '6000 × 4000' in txt and 'Gambar kerja' in txt)
    page.click('dialog button.primary'); page.wait_for_selector('#editor:not([hidden])')
    s=snap(page); im=s['imgs'][0]; print('6k', s, f'{time.time()-t0:.2f}s')
    check('6000x4000: working image diperkecil & original tertaut', im['hasOrig'] and im['linked'] and im['ow']==6000 and im['bw']<6000, str(im))
    check('dokumen mengikuti gambar kerja (<=4096)', s['w']<=4096)
    page.wait_for_timeout(300)

    # ekspor: ukuran dokumen vs resolusi asli
    info1, src1, d1, t1 = do_export(page,'png','1')
    info2, src2, d2, t2 = do_export(page,'png','original')
    print(info1,'|',src1,f'{t1:.1f}s'); print(info2,'|',src2,f'{t2:.1f}s')
    i1 = Image.open(io.BytesIO(d1)); i2 = Image.open(io.BytesIO(d2))
    check('ekspor 100% = ukuran dokumen', i1.size==(s['w'],s['h']), str(i1.size))
    check('ekspor "resolusi asli" = 6000 px lebar', i2.size[0]==6000, str(i2.size))
    check('ekspor asli menyebut pemakaian file asli', 'file asli' in src2 and 'file asli' not in src1.replace('tidak ada yang perlu file asli',''), src2)
    # kualitas: bandingkan dengan sumber asli
    src = Image.open(f'{IMG}/6k.jpg').convert('RGB')
    a = np.asarray(i2.convert('RGB').resize((6000,4000)) if i2.size!=(6000,4000) else i2.convert('RGB'), dtype=np.float32)
    ref = np.asarray(src, dtype=np.float32)
    mse = ((a-ref)**2).mean(); psnr = 10*np.log10(255**2/max(mse,1e-9))
    up = np.asarray(i1.convert('RGB').resize((6000,4000), Image.BICUBIC), dtype=np.float32)
    psnr_low = 10*np.log10(255**2/max(((up-ref)**2).mean(),1e-9))
    print(f'PSNR vs asli: ekspor-asli={psnr:.1f} dB, ekspor-dokumen-dibesarkan={psnr_low:.1f} dB')
    check('ekspor resolusi asli hampir identik dengan sumber (PSNR>45 dB)', psnr>45, f'{psnr:.1f}')
    check('ekspor asli jauh lebih tajam daripada working yang dibesarkan', psnr>psnr_low+8, f'{psnr:.1f} vs {psnr_low:.1f}')
    # format lain
    for fmt in ['jpg','webp','pdf','svg','psd']:
        info, src_, data, dt = do_export(page, fmt, None if fmt=='psd' else ('1' if fmt=='svg' else 'original'))
        ok = {'jpg':data[:2]==b'\xff\xd8','webp':data[:4]==b'RIFF','pdf':data[:4]==b'%PDF','svg':b'<svg' in data[:300],'psd':data[:4]==b'8BPS'}[fmt]
        print(fmt, info, f'{dt:.1f}s', len(data)//1024,'KB')
        check(f'ekspor {fmt.upper()} valid', ok)
    check('tidak ada error JS', not errors, str(errors))
    b.close()
bad=[n for n,ok in results if not ok]
print('\nRINGKASAN:', len(results)-len(bad), '/', len(results), 'lulus'); sys.exit(1 if bad else 0)
