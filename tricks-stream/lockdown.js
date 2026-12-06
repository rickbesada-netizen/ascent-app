/* Ascent embed lockdown: put this on YOUR OWN pages that you show inside the Reward vault.
   Add before </body>:   <script src="ascent-embed-lockdown.js"></script>
   It only switches on when the page is inside a frame (the vault), so you can still use the page normally on its own.
   It stops: right-click menus (Open link / Copy link), dragging links out, and middle-click / Ctrl+click on links.
   It also hides link addresses (the little address bar at the bottom of the browser) while you hover a link. Add data-show-links to turn that off.
   Scrolling, clicking, typing in the search bar, and selecting text all keep working.
   Optional: add data-no-select to also stop text selecting and copying, and data-no-keys to block Ctrl+S / Ctrl+U / F12:
   <script src="ascent-embed-lockdown.js" data-no-select data-no-keys></script> */
(function(){
  if(window.self === window.top) return;                    // not framed: do nothing
  window.addEventListener('message', e => { try{ if(e.source === window.parent && e.data && e.data.t === 'aa-nav'){ if(e.data.d === 'reload') location.reload(); else history.go(e.data.d < 0 ? -1 : 1); } }catch(_){} });
  const stop = e => { e.preventDefault(); e.stopPropagation(); return false; };
  const me = document.currentScript, noSel = me && me.hasAttribute('data-no-select'), noKeys = me && me.hasAttribute('data-no-keys');
  const evs = ['contextmenu','dragstart']; if(noSel) evs.push('selectstart','copy','cut');
  evs.forEach(t => document.addEventListener(t, stop, true));
  document.addEventListener('auxclick', stop, true);        // middle-click
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a');
    if(!a) return;
    if(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || a.target === '_blank') return stop(e);
  }, true);
  if(noKeys) document.addEventListener('keydown', e => {
    const k = (e.key || '').toLowerCase();
    if(e.key === 'F12' || ((e.ctrlKey || e.metaKey) && ['s','u','p'].includes(k)) || ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i','j','c'].includes(k))) return stop(e);
  }, true);
  const st = document.createElement('style');
  st.textContent = (noSel ? '*{-webkit-user-select:none;user-select:none}' : '') + '*{-webkit-touch-callout:none}a,img{-webkit-user-drag:none}';
  document.head.appendChild(st);
  if(!(me && me.hasAttribute('data-show-links'))){           // hide link addresses: no href while the mouse is over a link
    document.addEventListener('mouseover', e => { const a = e.target.closest && e.target.closest('a[href]'); if(a){ a.setAttribute('data-ah', a.getAttribute('href')); a.removeAttribute('href'); if(!a.hasAttribute('tabindex')) a.setAttribute('tabindex', '0'); } }, true);
    document.addEventListener('mousedown', e => { if(e.button !== 0) return; const a = e.target.closest && e.target.closest('a[data-ah]'); if(a){ a.setAttribute('href', a.getAttribute('data-ah')); a.removeAttribute('data-ah'); } }, true);
    document.addEventListener('keydown', e => { if(e.key !== 'Enter') return; const a = e.target.closest && e.target.closest('a[data-ah]'); if(a){ a.setAttribute('href', a.getAttribute('data-ah')); a.removeAttribute('data-ah'); } }, true);
    const sh = document.createElement('style'); sh.textContent = 'a[data-ah]{cursor:pointer}'; document.head.appendChild(sh);
  }
  document.querySelectorAll('a[target="_blank"]').forEach(a => { a.removeAttribute('target'); });
})();
