from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
source=(root/'driver-camera.js').read_text(encoding='utf-8')
setup="""
window.supported=true;window.failLight=false;window.stops=0;window.calls=[];
const track={getCapabilities:()=>({torch:window.supported}),applyConstraints:async value=>{window.calls.push(value);if(window.failLight&&value.advanced?.[0]?.torch===true)throw new Error('Not supported');},stop:()=>{window.stops++;}};
const stream={getTracks:()=>[track],getVideoTracks:()=>[track]};
Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>stream},configurable:true});
Object.defineProperty(HTMLMediaElement.prototype,'srcObject',{set(value){this._source=value;},get(){return this._source;},configurable:true});
HTMLMediaElement.prototype.play=async()=>{};
HTMLVideoElement.prototype.requestVideoFrameCallback=callback=>{queueMicrotask(callback);return 1;};
Object.defineProperty(HTMLVideoElement.prototype,'videoWidth',{get:()=>640});Object.defineProperty(HTMLVideoElement.prototype,'videoHeight',{get:()=>480});
window.ImageCapture=function(){this.takePhoto=async()=>new Blob(['photo'],{type:'image/jpeg'});};
window.openCamera=()=>{window.result='pending';window.captureDriverPhoto().then(value=>window.result=value?{size:value.file?.size,native:value.native}:null);};
"""
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content('<button>Task photo</button>');page.add_script_tag(content=source);page.add_script_tag(content=setup)
 page.evaluate('openCamera()');page.wait_for_function("!document.querySelector('[data-shutter]').disabled")
 light=page.locator('[data-light]');assert light.is_visible()
 light.click();page.wait_for_function("document.querySelector('[data-light]').getAttribute('aria-pressed')==='true'")
 assert page.evaluate('calls.at(-1).advanced[0].torch') is True
 page.locator('[data-shutter]').click();page.wait_for_function("result!=='pending'")
 assert page.evaluate('result.size')==5 and page.evaluate('stops')==1
 assert page.evaluate('calls.at(-1).advanced[0].torch') is False
 page.evaluate('supported=false;openCamera()');page.wait_for_function("!document.querySelector('[data-shutter]').disabled")
 assert page.locator('[data-light]').is_hidden() and page.locator('[data-shutter]').is_enabled()
 page.locator('[data-cancel]').click();assert page.evaluate('result') is None
 page.evaluate('supported=true;failLight=true;openCamera()');page.wait_for_function("!document.querySelector('[data-shutter]').disabled")
 page.locator('[data-light]').click();page.wait_for_function("document.querySelector('p').textContent.includes('light unavailable')")
 assert page.locator('[data-shutter]').is_enabled()
 page.locator('[data-cancel]').click()
 page.evaluate('failLight=false;openCamera()');page.wait_for_function("!document.querySelector('[data-shutter]').disabled")
 page.locator('[data-light]').click();page.wait_for_function("document.querySelector('[data-light]').getAttribute('aria-pressed')==='true'")
 page.evaluate("dispatchEvent(new Event('pagehide'))");assert page.locator('[role="dialog"]').count()==0
 assert page.evaluate('calls.at(-1).advanced[0].torch') is False
 assert not errors,errors
 browser.close()
print('PASS: supported web light toggle, capture and exit release, unsupported devices hide it, light failure leaves capture usable, and page exit turns the light off.')
