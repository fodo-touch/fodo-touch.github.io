from helpers import *
R=[]
def ok(n,c,x=''): R.append(c); print('PASS' if c else 'GAGAL', n, x)
attr="()=>({...document.documentElement.dataset, r:document.documentElement.style.getPropertyValue('--radius')})"
with sync_playwright() as p:
    for vp,name in (((1100,760),'desktop'),((390,800),'ponsel')):
        b=p.chromium.launch(); pg=b.new_page(viewport={'width':vp[0],'height':vp[1]}); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.goto(URL); pg.wait_for_timeout(400)
        ok(name+' default liquid', pg.evaluate(attr)['ui']=='liquid')
        new_project(pg)
        pg.click('#editor [data-action="settings"]'); pg.click('[data-setting="appearance"]')
        for ui in ('frost','liquid'):
            pg.click(f'[data-ap="style-{ui}"]'); ok(name+' gaya '+ui, pg.evaluate(attr)['ui']==ui)
        for k,v,var,want in (('opacity',40,'--g-alpha','0.4'),('blur',20,'--g-blur','20px'),('reflection',90,'--g-refl','0.9'),('radius',20,'--radius','20px'),('depth',10,'--g-depth','0.1'),('tint',300,'--g-hue','300')):
            pg.fill(f'[data-ap="{k}"]',str(v))
            got=pg.evaluate(f"document.documentElement.style.getPropertyValue('{var}')"); ok(f'{name} slider {k}', got==want, got)
        for s in ('liquid','frost','solid','outline'):
            pg.click(f'[data-ap="button-{s}"]'); ok(name+' tombol '+s, pg.evaluate(attr)['btn']==s)
        pg.screenshot(path=f'/tmp/{name}-dialog.png')
        pg.click('[data-ap="done"]'); pg.click('#dialog button:has-text("Batal")')
        pg.reload(); pg.wait_for_timeout(500)
        a=pg.evaluate(attr); ok(name+' tersimpan setelah reload', a['btn']=='outline' and a['r']=='20px', a)
        pg.evaluate("localStorage.setItem('fodo-touch:appearance','{rusak')"); pg.reload(); pg.wait_for_timeout(500)
        ok(name+' data rusak -> default', pg.evaluate(attr)['r']=='12px')
        pg.screenshot(path=f'/tmp/{name}-home.png')
        new_project(pg); tool(pg,'brush'); drag(pg,80,120,220,200)
        pg.screenshot(path=f'/tmp/{name}-editor.png')
        pg.click('#editor [data-action="settings"]'); pg.select_option('[data-setting="performance-mode"]','performance'); pg.click('#dialog button.primary'); pg.wait_for_timeout(200)
        ok(name+' mode performance mematikan blur', pg.evaluate(attr)['blur']=='off')
        ok(name+' tanpa error JS', not errs, errs); b.close()
print(f'RINGKASAN: {sum(R)} / {len(R)} lulus')
