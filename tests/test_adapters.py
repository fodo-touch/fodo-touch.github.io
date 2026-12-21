import sys, os, json
from playwright.sync_api import sync_playwright
from helpers import *
URLT = URL+'?test'
results=[]
def check(name, cond, extra=''):
    results.append((name, bool(cond))); print(('PASS' if cond else 'FAIL'), name, extra)

with sync_playwright() as p:
    b, ctx = launch(p, accept_downloads=True)
    page = ctx.new_page(); errors=[]
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(URLT)
    # --- Web: tanpa folder kustom -> unduhan biasa
    r = page.evaluate("""async()=>{ const m=await import('./js/platform/export-location.js'); return {desc: await m.describeLocation(), can: m.canPickFolder(), saved: await m.saveToExportLocation(new Blob(['x']),'a.txt')} }""")
    check('Web tanpa folder: describe = Folder Unduhan browser, write -> null (pakai unduhan biasa)', r['desc']['custom'] is False and r['saved'] is None, str(r))

    # --- Web: folder dipilih (OPFS sebagai pengganti showDirectoryPicker), diingat setelah reload
    page.evaluate("""()=>{ window.showDirectoryPicker = async () => { const root = await navigator.storage.getDirectory(); return root.getDirectoryHandle('Fodo-Ekspor',{create:true}); }; }""")
    r = page.evaluate("""async()=>{ const m=await import('./js/platform/export-location.js'); const picked=await m.chooseFolder(); const s1=await m.saveToExportLocation(new Blob(['halo']),'hasil.png'); const s2=await m.saveToExportLocation(new Blob(['halo2']),'hasil.png'); return {picked,s1,s2,desc:await m.describeLocation()} }""")
    check('Web: pilih folder, ekspor langsung ke folder itu', r['s1']['filename']=='hasil.png' and r['desc']['custom'] and r['picked']['label']=='Fodo-Ekspor', str(r))
    check('Web: nama bentrok -> otomatis hasil (2).png (tidak menimpa)', r['s2']['filename']=='hasil (2).png', r['s2']['filename'])
    page.reload()
    r = page.evaluate("""async()=>{ const m=await import('./js/platform/export-location.js'); const s=await m.saveToExportLocation(new Blob(['lagi']),'dua.png'); const root=await navigator.storage.getDirectory(); const d=await root.getDirectoryHandle('Fodo-Ekspor'); const names=[]; for await (const [n] of d.entries()) names.push(n); return {s, names, desc: await m.describeLocation()} }""")
    check('Web: pilihan folder diingat setelah aplikasi dibuka kembali', r['desc']['custom'] and 'dua.png' in r['names'] and 'hasil.png' in r['names'], str(r))

    # --- Web: folder tak bisa diakses -> minta lokasi baru
    r = page.evaluate("""async()=>{ const m=await import('./js/platform/export-location.js'); const idb=await import('./js/storage.js');
       const rec = await idb.getPref('export-dir');
       // handle rusak: melempar NotFoundError saat dipakai
       const bad = { name:'Hilang', queryPermission: async()=>'granted', requestPermission: async()=>'granted', getFileHandle: async()=>{ throw new DOMException('gone','NotFoundError') } };
       bad.getFileHandle = async (n,o)=>{ if(o?.create) throw new DOMException('gone','NotAllowedError'); throw new DOMException('gone','NotFoundError') };
       await idb.putPref('export-dir', { handle: bad, name:'Hilang' }).catch(e=>'clone-fail:'+e.name);
       return 'ok' }""")
    print('putPref handle palsu:', r)
    b.close() if False else None
    # handle palsu tidak bisa di-structured-clone: uji logika lewat adapter tiruan
    r = page.evaluate("""async()=>{ const idx=await import('./js/platform/index.js'); const loc=await import('./js/platform/export-location.js'); const {ExportLocationError}=await import('./js/platform/errors.js');
       let folder='lama'; let writes=[]; let asked=0;
       idx.setAdapter({ id:'fake', capabilities:{pickFolder:()=>true}, async describe(){return {custom:true,label:folder}},
         async pickFolder(){ folder='baru'; return {label:'baru'} }, async clearFolder(){},
         async write(blob,name){ if(folder==='lama') throw new ExportLocationError('inaccessible','hilang'); writes.push([folder,name]); return {label:folder, filename:name}; } });
       const ok = await loc.saveToExportLocation(new Blob(['x']),'f.png',{ onInaccessible: async()=>{ asked++; return true; } });
       // pengguna menolak memilih folder baru
       folder='lama'; let err=null; try { await loc.saveToExportLocation(new Blob(['x']),'g.png',{ onInaccessible: async()=>false }); } catch(e){ err=e.code }
       idx.setAdapter(null); return {ok,asked,writes,err} }""")
    check('folder hilang: aplikasi meminta lokasi baru lalu menyimpan ke sana', r['asked']==1 and r['writes']==[['baru','f.png']], str(r))
    check('folder hilang + pengguna menolak: error "inaccessible" (pemanggil memakai unduhan biasa)', r['err']=='inaccessible', str(r))

    # --- Android (Capacitor) dengan plugin tiruan: alur tanpa izin MANAGE_EXTERNAL_STORAGE
    r = page.evaluate("""async()=>{ const calls=[]; const files={};
       window.Capacitor = { isNativePlatform:()=>true, getPlatform:()=>'android', Plugins:{
         Filesystem:{ async writeFile(o){calls.push(['writeFile',o.path,o.directory]); files[o.path]=o.data; return {}}, async appendFile(o){calls.push(['appendFile']); files[o.path]+=o.data; return {}}, async getUri(o){return {uri:'file:///cache/'+o.path}}, async deleteFile(o){calls.push(['deleteFile']); delete files[o.path]} },
         FodoStorage:{ async saveToDownloads(o){calls.push(['saveToDownloads',o.subfolder,o.mime]); return {name:o.filename,path:'Download/Fodo Touch/'+o.filename}},
                       async pickExportFolder(){calls.push(['pick']); const second = !!window.__gone; window.__gone=false; return second ? {uri:'content://tree/xyz',name:'Foto Baru'} : {uri:'content://tree/abc',name:'Foto Saya'}},
                       async checkFolder(o){calls.push(['check',o.uri]); return {accessible: !window.__gone}},
                       async copyToFolder(o){calls.push(['copyToFolder',o.uri,o.filename]); return {name:o.filename}} } } };
       const idx=await import('./js/platform/index.js'); const loc=await import('./js/platform/export-location.js');
       const blob = new Blob([new Uint8Array(4*1024*1024).fill(7)],{type:'image/png'});
       const d0 = await loc.describeLocation();
       const s1 = await loc.saveToExportLocation(blob,'a.png');
       const picked = await loc.chooseFolder(); const d1=await loc.describeLocation();
       const s2 = await loc.saveToExportLocation(blob,'b.png');
       window.__gone = true; let asked=0;
       const s3 = await loc.saveToExportLocation(blob,'c.png',{onInaccessible: async()=>{asked++; return true}});
       const chunks = calls.filter(c=>c[0]==='appendFile').length;
       return {platform: idx.platformName(), d0, s1, picked, d1, s2, s3, asked, chunks, calls: calls.map(c=>c[0]+(c[1]?':'+c[1]:'')).slice(0,12), leftover:Object.keys(files).length } }""")
    check('Android: lokasi awal Download/Fodo Touch lewat MediaStore', r['platform']=='android' and r['d0']['label']=='Download/Fodo Touch' and r['s1']['label']=='Download/Fodo Touch', str(r['s1']))
    check('Android: pilih folder (SAF) diingat & dipakai otomatis', r['d1']['custom'] and r['s2']['label']=='Foto Saya', str(r['s2']))
    check('Android: folder tak bisa diakses -> minta folder baru, lalu tersimpan', r['asked']==1 and r['s3']['label']=='Foto Baru', str(r['s3']))
    check('Android: data dikirim bertahap (potongan) dan cache dibersihkan', r['chunks']>=2 and r['leftover']==0, f"chunks={r['chunks']} leftover={r['leftover']}")
    check('tidak ada error JS', not errors, str(errors))
    b.close()
bad=[n for n,ok in results if not ok]
print('\nRINGKASAN:', len(results)-len(bad), '/', len(results), 'lulus'); sys.exit(1 if bad else 0)
