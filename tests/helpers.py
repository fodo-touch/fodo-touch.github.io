from playwright.sync_api import sync_playwright
URL = 'http://localhost:8013/index.html'

def launch(p, **kw):
    b = p.chromium.launch(args=['--enable-precise-memory-info'])
    ctx = b.new_context(viewport={'width': 1100, 'height': 760}, **kw)
    return b, ctx

def new_project(page, w=1000, h=800, name='Uji'):
    page.click('[data-action="new-project"]')
    page.fill('dialog input[name=name]', name)
    page.fill('dialog input[name=width]', str(w))
    page.fill('dialog input[name=height]', str(h))
    page.click('dialog button.primary')
    page.wait_for_selector('#editor:not([hidden])')
    page.wait_for_timeout(200)

def tool(page, tid):
    page.click(f'[data-tool="{tid}"]')

def drag(page, x1, y1, x2, y2, steps=6):
    box = page.locator('#view').bounding_box()
    page.mouse.move(box['x']+x1, box['y']+y1)
    page.mouse.down()
    for i in range(1, steps+1):
        page.mouse.move(box['x']+x1+(x2-x1)*i/steps, box['y']+y1+(y2-y1)*i/steps)
    page.mouse.up()
    page.wait_for_timeout(120)

def click(page, x, y):
    box = page.locator('#view').bounding_box()
    page.mouse.click(box['x']+x, box['y']+y)
    page.wait_for_timeout(150)

def set_color_via_picker(page, selector, hex_):
    page.click(selector)
    page.wait_for_selector('.cp')
    page.fill('.cp [data-cp-hex]', hex_)
    page.keyboard.press('Enter')
    page.wait_for_timeout(100)
    page.click('.cp [data-cp-done]')
    page.wait_for_timeout(150)
