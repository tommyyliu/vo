from playwright.sync_api import sync_playwright
from pathlib import Path
import zipfile
html=Path('Fold.html').read_text()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium')
 errors=[]
 for width in [1230,390]:
  page=b.new_page(viewport={'width':width,'height':824},has_touch=width==390)
  page.set_default_timeout(3500)
  page.on('pageerror',lambda e:errors.append(e))
  page.set_content(html)
  page.evaluate('''()=>{window.plays=[];const start=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(...args){plays.push({s:this.buffer.length,peak:Math.max(...this.buffer.getChannelData(0).map(Math.abs)),rate:this.playbackRate.value});return start.apply(this,args)}}''')
  def click(q):page.locator(q).click()
  def dump():return page.evaluate("plays.splice(0)")
  def until(n):page.wait_for_function('()=>plays.length==='+str(n),timeout=4800)
  assert not dump()
  if width==390:
    page.tap('#wet');assert dump()[0]['s']==3960
    page.tap('summary');page.wait_for_timeout(130);page.tap('#take')
    assert '2 removed' in page.inner_text('#boardText')
    assert len(dump())==1
    print('Mobile OK')
    page.close();continue
  for i,name in enumerate(['Fold','Velvet','Shell','Honed']):
    page.keyboard.press(str(i+1))
    until(2)
    assert [a['s'] for a in dump()]==[1752,3960]
    with page.expect_download() as d:click('#export')
    with zipfile.ZipFile(d.value.path()) as z:
     assert z.testzip()==None
     assert len(z.namelist())==len(list(Path(name).glob('*.wav')))+1
     for f in Path(name).glob('*.wav'):assert z.read(f.name)==f.read_bytes(),f
    print(name,'matched')
  click('#compare');until(4);assert [a['s'] for a in dump()]==[1752,3960]*2
  click('#slow');click('#phone');until(2);assert all(a['rate']==.5 for a in dump())
  click('#slow');click('#phone')
  page.evaluate('''()=>{for(let c of document.querySelectorAll('#faces button')){c.click();for(let b of document.querySelectorAll('#tails button'))b.click()}}''')
  x=dump()
  assert len(x)>=30 and all(0<v['peak']<.85 for v in x)
  print('25 custom combinations checked')
  page.locator('#strength').fill('83')
  assert page.inner_text('#value')=='83%'
  click('summary')
  page.wait_for_timeout(350)
  click('#lesson');click('#board')
  assert '2 removed' in page.inner_text('#boardText')
  click('#blank');click('#board')
  assert 'White to play' in page.inner_text('#boardText')
  dump()
  click('#record');until(8);assert sum(a['s']==3960 for a in dump())==3
  print('replay ok')
  page.close()
 assert not errors,errors
