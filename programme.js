// Shared by the public pages and the Apps Script preview (ProgrammeView.html).
(() => {
  const themes = {
    winter:['Новый год · Ржевская, 12','#122e58','#f4f8ff','#215291'],
    bell:['Последний звонок','#742237','#fff6f1','#a12640'],
    books:['День знаний','#23453c','#fff9ec','#805018'],
    flag:['Патриотическое','#142e58','#f5f8ff','#a12e38'],
    spring:['Весенний праздник','#61283d','#fff4ee','#913a5a'],
    sport:['Спортивный праздник','#133e37','#f0f9f1','#00654d'],
    lenina:['Ленина, 16 · капремонт','#192f53','#f5f6fb','#355985'],
    school:['Ржевская, 12','#192f53','#f5f6fb','#355985'],
    custom:['Своя картинка','#183345','#f2f7fa','#1b5261'],
    plain:['Без картинки','#153832','#edf7f4','#166452']
  };
  const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function image(theme,photo){
    if(theme==='custom')return /^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(photo||'')?photo:'';
    return Object.hasOwn(themes,theme)&&theme!=='plain'?'https://sosh20tver.ru/assets/programmes/'+theme+'.jpg':'';
  }
  function timer(date,events){
    for(const e of events){
      const seconds=Math.ceil((Date.parse((e.date||date)+'T'+e.time+':00+03:00')-Date.now())/1000);
      if(seconds>0)return 'До события «'+e.name+'» · '+(seconds>=86400?Math.floor(seconds/86400)+' д. ':'')+
        [Math.floor(seconds/3600)%24,Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
    }
    return '';
  }
  function render(p,tv=false){
    const d=p.design||{}, theme=Object.hasOwn(themes,d.theme)?d.theme:'plain';
    const [,ink,paper,accent]=themes[theme], src=image(theme,p.photo), bg=src&&d.position==='background';
    const events=Array.isArray(d.events)?d.events:[],shade=Math.min(90,Math.max(30,Number(d.shade)||60))/100;
    const fx=src&&['snow','lights','confetti'].includes(d.effect)?d.effect:'';
    const particles=fx?'<div class="pd-fx '+fx+'" aria-hidden="true">'+Array.from({length:fx==='lights'?14:32},(_,i)=>
      '<i style="left:'+(fx==='lights'?3+i*7:i*37%100)+'%;top:'+(fx==='lights'?5+5*Math.sin(i/13*Math.PI):-5)+'%;animation-delay:-'+(i*1.73%7)+'s;animation-duration:'+(fx==='lights'?2+i%3:5+i%5)+'s"></i>').join('')+'</div>':'';
    const cover=src?'<div class="pd-art"><img alt="" src="'+src+'">'+particles+'</div>':'';
    const times=d.countdown&&events.length?'<div class="pd-count" data-pd="'+esc(JSON.stringify([p.date,events]))+'">'+esc(timer(p.date,events))+'</div>':'';
    return '<article class="pd-card pd-'+theme+(bg?' pd-bg':'')+(tv?' pd-tv':'')+'" style="--pd-ink:'+(bg?'#fff':ink)+';--pd-paper:'+paper+';--pd-detail:'+(bg?'#fff':accent)+';--pd-dim:'+shade+'">'+cover+
      '<div class="pd-copy"><div class="pd-date">'+esc((p.advanceLabel?'ЗАВТРА · ':'')+p.date.split('-').reverse().join('.')+' · '+(p.classes.length?p.classes.join(', '):'Все классы'))+'</div>'+
      '<div class="pd-title">'+esc(p.title)+'</div><div class="pd-text">'+esc(p.text).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>')+'</div>'+times+
      events.map(e=>'<div class="pd-event"><b>'+esc(e.time)+(e.date&&e.date!==p.date?'<small style="display:block;font-size:.68em">'+esc(e.date.split('-').reverse().join('.'))+'</small>':'')+'</b><div><strong>'+esc(e.name)+'</strong>'+(e.place?'<div>'+esc(e.place)+'</div>':'')+'</div></div>').join('')+'</div></article>';
  }
  const css = document.createElement('style');
  css.textContent = [
    '.pd-card{position:relative;isolation:isolate;overflow:hidden;border-radius:18px;text-align:left;background:var(--pd-paper);color:var(--pd-ink);font:inherit;line-height:1.45;overflow-wrap:anywhere;white-space:normal;min-width:0;width:100%}',
    '.pd-card .pd-art{position:relative;overflow:hidden}.pd-card .pd-art img{width:100%;height:auto;max-height:22em;object-fit:contain;display:block}',
    '.pd-card:not(.pd-bg):not(.pd-custom) .pd-art img{object-fit:cover;object-position:50% 50%}.pd-card.pd-winter:not(.pd-bg) .pd-art img{object-position:center top;max-height:30em}.pd-card.pd-winter .pd-art{background:#122e58}',
    '.pd-card .pd-copy{position:relative;padding:1.25em;min-width:0}.pd-card .pd-date{color:var(--pd-detail);font-size:.86em;font-weight:650}',
    '.pd-card .pd-title{font-size:1.5em;letter-spacing:-.025em;font-weight:800;line-height:1.14;margin:.35em 0 .55em}.pd-text{white-space:pre-wrap}',
    '.pd-card .pd-event{display:grid;grid-template-columns:4em 1fr;border-top:1px solid color-mix(in srgb,currentColor 22%,transparent);padding:.7em 0 0;margin-top:.7em}.pd-event>b{color:var(--pd-detail);font-variant-numeric:tabular-nums}',
    '.pd-count:not(:empty){font-weight:650;font-size:.92em;line-height:1.45;padding:.7em 1em;margin-top:1em;border-radius:12px;background:var(--pd-detail);color:var(--pd-paper);font-variant-numeric:tabular-nums}.pd-bg .pd-count:not(:empty){color:#152c4b;background:#fffe}',
    '.pd-card.pd-bg .pd-art{position:absolute;inset:0}.pd-card.pd-bg img{height:100%;max-height:none;object-fit:cover}.pd-bg .pd-art:after{content:"";position:absolute;inset:0;background:rgba(4,17,37,var(--pd-dim))}.pd-bg .pd-copy{text-shadow:0 1px 5px #000;min-height:14em}.pd-bg .pd-count{text-shadow:none}',
    '.pd-tv:not(.pd-bg):has(.pd-art){display:grid;grid-template-columns:39% 61%;align-items:center}.pd-tv .pd-art{border-radius:0 12px 12px 0}.pd-tv .pd-copy{padding:1em}.pd-tv .pd-title{font-size:1.3em}',
    '.pd-fx{position:absolute;inset:0;pointer-events:none;overflow:hidden}.pd-fx i{position:absolute;width:5px;height:5px;background:white;border-radius:50%;box-shadow:0 0 5px #fff9;animation:pd-drop 7s linear infinite}.pd-fx i:nth-child(odd){width:3px;height:3px}.pd-fx.lights i{animation-name:pd-glow;background:#fff2ad;width:8px;height:8px;box-shadow:0 0 8px 4px #ffbd51}.pd-fx.confetti i{border-radius:0;width:6px;height:10px;background:#ffca44}.pd-fx.confetti i:nth-child(2n){background:#fc5164}.pd-fx.confetti i:nth-child(3n){background:#52d3ff}',
    '@keyframes pd-drop{to{top:105%;transform:translateX(15px) rotate(420deg)}}@keyframes pd-glow{50%{opacity:.3}}@media(prefers-reduced-motion:reduce),print{.pd-fx{display:none}}'
  ].join('\n');
  document.head.append(css);
  setInterval(()=>document.querySelectorAll('[data-pd]').forEach(node=>{
    const value=timer(...JSON.parse(node.dataset.pd));
    if(node.textContent!==value)node.textContent=value;
  }),1000);
  window.Programme={themes,image,render,timer};
})();
