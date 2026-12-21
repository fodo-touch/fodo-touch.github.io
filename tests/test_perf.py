import sys, time, os, json, io
from playwright.sync_api import sync_playwright
from helpers import *
IMG = os.path.abspath('img')

def run(port, label, test_hook, settings=None):
    out = {}
    with sync_playwright() as p:
        b, ctx = launch(p)
        page = ctx.new_page(); errors=[]
        page.on('pageerror', lambda e: errors.append(str(e)))
        if settings: page.add_init_script(f"localStorage.setItem('fodo-touch:settings', JSON.stringify({json.dumps(settings)}))")
        page.goto(f'http://localhost:{port}/index.html' + ('?test' if test_hook else ''))
        # 4 foto besar sebagai layer
        t0=time.time()
        page.set_input_files('#file-input', [f'{IMG}/4k.jpg'])
        page.wait_for_timeout(500)
        if page.locator('dialog[open]').count(): page.click('dialog button.primary')
        page.wait_for_selector('#editor:not([hidden])')
        for i in range(3):
            page.click('[data-action=add-image]'); 
            page.set_input_files('#file-input', [f'{IMG}/4k.jpg']); page.wait_for_timeout(500)
            if page.locator('dialog[open]').count(): page.click('dialog button.primary')
            page.wait_for_timeout(1200)
        out['import4_s'] = round(time.time()-t0,2)
        # tambahkan efek bayangan pada layer atas via state agar komposit lebih berat
        tool(page,'move')
        # ukur frame selama drag
        page.evaluate("""() => { window.__frames=[]; let last=performance.now(); const loop=()=>{ const n=performance.now(); window.__frames.push(n-last); last=n; if(window.__run) requestAnimationFrame(loop); }; window.__run=true; requestAnimationFrame(loop); }""")
        box = page.locator('#view').bounding_box()
        cx, cy = box['x']+box['width']/2, box['y']+box['height']/2
        page.mouse.move(cx,cy); page.mouse.down()
        t0=time.time()
        for i in range(90):
            page.mouse.move(cx+ (i%45)*4, cy+ (i%45)*2)
        page.mouse.up()
        el = time.time()-t0
        page.wait_for_timeout(400)
        fr = page.evaluate("() => { window.__run=false; return window.__frames; }")
        fr = sorted(fr[3:])
        out['drag_elapsed_s']=round(el,2)
        out['frames']=len(fr)
        out['frame_ms_p50']=round(fr[len(fr)//2],1); out['frame_ms_p95']=round(fr[int(len(fr)*.95)],1); out['frame_ms_max']=round(fr[-1],1)
        out['heap_mb']=page.evaluate("()=>Math.round((performance.memory?.usedJSHeapSize||0)/1048576)")
        out['errors']=errors
        b.close()
    print(label, json.dumps(out))
    return out

run(8014,'Phase12 (4096 px)',False,{'maxImageSide':4096})
run(8013,'Phase13 (4096 px, Balanced)',True,{'maxImageSide':4096,'performanceMode':'balanced','importPrompt':'never'})
run(8013,'Phase13 (4096 px, Quality)',True,{'maxImageSide':4096,'performanceMode':'quality','importPrompt':'never'})
