// The page that wraps one of your own websites: black boxes, click shields, zoom, scroll lock.
// Served by /embed/{id}. Runs on the Tricks Stream site, inside Ascent (or inside the editor preview).
export function embedPage(cfg, relaySrc, edit, title) {
  const data = JSON.stringify({ cfg, src: relaySrc, edit: !!edit }).replace(/</g, "\\u003c");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${String(title || "Page").replace(/[<>&"]/g, "")}</title><style>${CSS}</style></head><body><div id="stage"></div><script>var D=${data};${JS}</script><script>${CTL}</script></body></html>`;
}
const CSS = `html,body{margin:0;height:100%;background:#000;overflow:hidden;font-family:Inter,system-ui,sans-serif}
#stage{position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden;background:#000}
#sbar{position:absolute;left:0;top:0;right:0;height:46px;display:flex;gap:8px;padding:7px 10px;box-sizing:border-box;background:#111827;z-index:8}
#sbar input{flex:1;min-width:0;border:0;border-radius:999px;padding:0 16px;font:500 15px Inter,system-ui,sans-serif;background:#1f2937;color:#fff;outline:none}
#sbar button{border:0;border-radius:999px;padding:0 18px;font:600 14px Inter,system-ui,sans-serif;background:#6366f1;color:#fff;cursor:pointer}
#zin{position:absolute;left:0;top:0;width:100%;height:100%;transform-origin:0 0}
iframe{width:100%;height:100%;border:0;display:block;background:#fff}
.m{position:absolute;background:#000;z-index:5;box-sizing:border-box}
.m.s{background:transparent}.m.s.e{background:rgba(99,102,241,.16)}
.m.s.e::after{content:'Click shield';position:absolute;left:6px;top:4px;font:600 11px Inter,sans-serif;color:#4338CA}
.m.e{outline:2px dashed #818CF8;cursor:move;touch-action:none}
.m .rh{position:absolute;right:0;bottom:0;width:16px;height:16px;background:#818CF8;cursor:nwse-resize}
.m .rx{position:absolute;right:4px;top:4px;width:20px;height:20px;border-radius:50%;background:#fff;color:#111;font:700 13px/20px Inter,sans-serif;text-align:center;cursor:pointer}
.bl{position:absolute;inset:0;z-index:4;background:transparent}
.bar{position:absolute;right:8px;top:8px;z-index:6;display:flex;gap:4px;background:rgba(17,24,39,.78);border-radius:8px;padding:4px}
.bar button{all:unset;cursor:pointer;color:#fff;min-width:28px;text-align:center;font:600 14px/26px Inter,sans-serif;border-radius:6px}
.bar span{color:#fff;font:600 12px/26px Inter,sans-serif;min-width:40px;text-align:center}
.hint{position:absolute;left:8px;bottom:8px;z-index:6;background:rgba(17,24,39,.78);color:#fff;font:600 12px/1.4 Inter,sans-serif;border-radius:8px;padding:5px 9px}`;
const JS = `(function(){
var c=D.cfg||{},edit=D.edit,st=document.getElementById('stage');
c.m=Array.isArray(c.m)?c.m:[];
var fine=true;try{fine=!matchMedia('(pointer: coarse)').matches;}catch(e){}
var zin=document.createElement('div');zin.id='zin';
var f=document.createElement('iframe');
if(c.mirror){var wake=function(){f.src=D.src;};try{var ping=new URL(D.src).origin+'/__lockdown.js';var tm=setTimeout(wake,4000);fetch(ping,{mode:'no-cors',cache:'no-store'}).catch(function(){}).then(function(){clearTimeout(tm);wake();});}catch(x){wake();}}else f.src=D.src;f.allowFullscreen=true;
f.setAttribute('allow','autoplay; fullscreen; encrypted-media');
if(!c.nosb)f.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-presentation');
f.referrerPolicy='no-referrer';
zin.appendChild(f);st.appendChild(zin);
if(c.sqsrc){var sb=document.createElement('form');sb.id='sbar';var si=document.createElement('input');si.type='search';si.placeholder='Search...';si.autocomplete='off';var sg=document.createElement('button');sg.type='submit';sg.textContent='Search';sb.appendChild(si);sb.appendChild(sg);document.body.appendChild(sb);
  sb.addEventListener('submit',function(e){e.preventDefault();var q=si.value.trim();if(!q)return;var u=c.sqsrc.split('{q}').join(encodeURIComponent(q));try{f.contentWindow.location.href=u;}catch(x){f.src=u;}});}
var zs=1,lab=null,bar=null,hint=null;
function layout(){
  var t=Math.max(0,+c.t||0),b=Math.max(0,+c.b||0);
  var sbh=c.sqsrc?46:0;st.style.top=sbh+'px';st.style.height=(b||sbh)?'calc(100% - '+(b+sbh)+'px)':'100%';
  f.style.marginTop=t?'-'+t+'px':'';f.style.height=t?'calc(100% + '+t+'px)':'';
  var l=Math.max(0,+c.l||0),r=Math.max(0,+c.r||0);
  st.style.width=r?'calc(100% - '+r+'px)':'100%';
  f.style.marginLeft=l?'-'+l+'px':'';f.style.width=l?'calc(100% + '+l+'px)':'';
  f.setAttribute('scrolling',(c.lock&&!c.kb)?'no':'yes');
}
function setZ(v){zs=Math.max(0.5,Math.min(3,Math.round(v*100)/100));if(c.lock&&!c.kb&&zs>1)zs=1;
  zin.style.transform=zs===1?'':'scale('+zs+')';zin.style.width=zin.style.height=(100/zs)+'%';if(lab)lab.textContent=Math.round(zs*100)+'%';}
function post(){if(edit&&parent!==window)parent.postMessage({t:'aa-cfg',cfg:c},location.origin);}
function draw(){
  [].slice.call(st.querySelectorAll('.m,.bl,.bar,.hint')).forEach(function(n){n.remove();});
  layout();
  if(c.block||(c.kb&&fine)){var bl=document.createElement('div');bl.className='bl';bl.addEventListener('contextmenu',function(e){e.preventDefault();});
    if(c.kb)bl.addEventListener('mousedown',function(e){e.preventDefault();f.focus();});st.appendChild(bl);}
  if(c.kb&&!edit){hint=document.createElement('div');hint.className='hint';hint.textContent='Keyboard only: use the arrow keys, space and Page Up/Down to scroll.';st.appendChild(hint);}
  c.m.forEach(function(m,n){
    var d=document.createElement('div');d.className='m'+(m.s?' s':'')+(edit?' e':'');
    d.addEventListener('contextmenu',function(e){e.preventDefault();});
    function put(){d.style.left=m.x+'%';d.style.top=m.y+'%';d.style.width=m.w+'%';d.style.height=m.h+'%';}put();
    if(edit){
      var rx=document.createElement('div');rx.className='rx';rx.textContent='x';
      rx.addEventListener('pointerdown',function(e){e.stopPropagation();c.m.splice(n,1);draw();post();});
      var rh=document.createElement('div');rh.className='rh';d.appendChild(rx);d.appendChild(rh);
      var drag=function(e,mode){e.preventDefault();e.stopPropagation();
        var box=st.getBoundingClientRect(),sx=e.clientX,sy=e.clientY,o={x:m.x,y:m.y,w:m.w,h:m.h};
        var mv=function(ev){var dx=(ev.clientX-sx)/box.width*100,dy=(ev.clientY-sy)/box.height*100;
          if(mode==='move'){m.x=Math.max(0,Math.min(100-m.w,o.x+dx));m.y=Math.max(0,Math.min(100-m.h,o.y+dy));}
          else{m.w=Math.max(2,Math.min(100-m.x,o.w+dx));m.h=Math.max(2,Math.min(100-m.y,o.h+dy));}
          ['x','y','w','h'].forEach(function(k){m[k]=Math.round(m[k]*10)/10;});put();};
        var up=function(){window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);post();};
        window.addEventListener('pointermove',mv);window.addEventListener('pointerup',up);};
      d.addEventListener('pointerdown',function(e){drag(e,'move');});rh.addEventListener('pointerdown',function(e){drag(e,'size');});
    }
    st.appendChild(d);
  });
  bar=document.createElement('div');bar.className='bar';
  var mk=function(t,fn){var b=document.createElement('button');b.type='button';b.textContent=t;b.addEventListener('click',fn);return b;};
  if(c.z!==false&&c.z!==0){
    lab=document.createElement('span');lab.textContent='100%';
    bar.appendChild(mk('\\u2212',function(){setZ(zs-0.25);}));bar.appendChild(lab);
    bar.appendChild(mk('+',function(){setZ(zs+0.25);}));bar.appendChild(mk('\\u21BA',function(){setZ(1);}));
  }else lab=null;
  var nv=function(d){return function(){try{f.contentWindow.postMessage({t:'aa-nav',d:d},'*');}catch(x){}};};
  var nb=mk('\\u2039',nv(-1));nb.title='Back';var nf=mk('\\u203A',nv(1));nf.title='Forward';
  var hb=mk('\\u2302',function(){try{f.contentWindow.location.href=D.src;}catch(x){f.src=D.src;}});hb.title='Home';
  bar.insertBefore(hb,bar.firstChild);bar.insertBefore(nf,bar.firstChild);bar.insertBefore(nb,bar.firstChild);
  var de=document.documentElement,fsOn=function(){return document.fullscreenElement||document.webkitFullscreenElement;};
  var fb=mk('\\u26F6',function(){try{if(fsOn()){(document.exitFullscreen||document.webkitExitFullscreen).call(document);}else{(de.requestFullscreen||de.webkitRequestFullscreen).call(de);}}catch(x){}});
  fb.title='Full screen';bar.appendChild(fb);
  st.appendChild(bar);
  setZ(zs);
}
var note=document.createElement('div');note.style.cssText='position:absolute;left:0;right:0;top:40%;z-index:7;text-align:center;color:#fff;font:600 14px/1.5 Inter,sans-serif;padding:0 20px;pointer-events:none';note.textContent='Loading your page\u2026';st.appendChild(note);
var loaded=false;
function fail(m){if(loaded)return;note.style.background='transparent';note.textContent=m;}
f.addEventListener('load',function(){loaded=true;note.remove();});
if(!edit&&!c.direct&&!c.mirror){
  fetch(D.src,{cache:'no-store'}).then(function(r){if(!r.ok)return r.text().then(function(t){fail('This page could not be opened (error '+r.status+'). '+(r.status===403?'The link has expired. Close this and open the reward again.':r.status===404?'The saved page was not found in Tricks Stream.':t.slice(0,120)));});}).catch(function(){fail('Could not reach the page. Check your internet and try again.');});
  setTimeout(function(){fail('The page is taking too long to load. Your website may be blocking being shown here.');},12000);
}
f.addEventListener('load',function(){if(c.kb&&!edit){try{f.focus();}catch(e){}}});
if(edit)window.addEventListener('message',function(e){
  if(e.source!==parent||e.origin!==location.origin||!e.data||e.data.t!=='aa-cfg')return;
  c=e.data.cfg||c;c.m=Array.isArray(c.m)?c.m:[];draw();});
var dbg=null,dl=[];
if(edit){var md=document.createElement('div');md.style.cssText='position:absolute;left:8px;top:8px;z-index:10;background:#065f46;color:#fff;font:700 12px Inter,sans-serif;padding:4px 8px;border-radius:6px;pointer-events:none';md.textContent='Showing with: '+(c.mode==='mirror'?'the mirror site':c.mode==='direct'?'your website directly':'the old method (not the mirror)');st.appendChild(md);dbg=document.createElement('div');dbg.style.cssText='position:absolute;left:0;right:0;top:34px;z-index:9;max-height:40%;overflow:auto;background:rgba(127,29,29,.92);color:#fff;font:12px/1.4 monospace;padding:6px 8px;pointer-events:none;display:none';st.appendChild(dbg);
window.addEventListener('message',function(e){if(e.origin!==location.origin||!e.data||e.data.t!=='aa-err')return;dl.push(e.data.m);dl=dl.slice(-8);dbg.style.display='block';dbg.textContent='Page messages (send a screenshot of this):\\n'+dl.join('\\n');});}
document.addEventListener('contextmenu',function(e){e.preventDefault();},true);
draw();
})();`;
// passes Ascent's play/pause/volume buttons on to the page inside this embed
const CTL = "(function(){if(window.__ascCtl)return;window.__ascCtl=1;function med(){return [].slice.call(document.querySelectorAll('video,audio'));}window.addEventListener('message',function(e){var d=e.data;if(!d||typeof d!=='object'||!d.__ascentCtl)return;var c=d.__ascentCtl;med().forEach(function(m){try{if(c==='toggle'){if(m.paused)m.play();else m.pause();}else if(c==='play')m.play();else if(c==='pause')m.pause();else if(c==='up'){m.muted=false;m.volume=Math.min(1,Math.round((m.volume+0.1)*10)/10);}else if(c==='down'){m.volume=Math.max(0,Math.round((m.volume-0.1)*10)/10);}else if(c==='mute'){m.muted=!m.muted;}}catch(x){}});[].slice.call(document.querySelectorAll('iframe')).forEach(function(f){try{f.contentWindow.postMessage(d,'*');}catch(x){}});});})();";
