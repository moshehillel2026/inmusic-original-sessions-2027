const songs=[
 {id:'ani-yachol-livchor',title:'אני יכול לבחור',mood:'אמונה ובחירה',seconds:203.96,src:'media/ani-yachol-livchor.mp4.mp4',cover:'covers/ani-yachol-livchor.jpg'},
 {id:'gur-aryeh',title:'גור אריה',mood:'אהבת אב לבנו',seconds:256,src:'media/gur-aryeh.mp4.mp4',cover:'covers/gur-aryeh.webp.png'},
 {id:'kmo-sheani',title:'כמו שאני',mood:'אהבה וקבלה',seconds:236.8,src:'kmo-sheani.mp4',fallback:'media/kmo-sheani.mp4'},
 {id:'yesh-regaim',title:'יש רגעים',mood:'ילדות, זיכרונות ונוסטלגיה',seconds:219.77},
 {id:'hasod',title:'הסוד הנסתר',mood:'אמונה ומאבק פנימי',seconds:228.3,src:'media/'+encodeURIComponent('הסוד הנסתר - InMusic Studio.mp4'),fallback:'media/hasod.mp4'},
 {id:'ad-shetehi',title:'עד שתהיי כאן',mood:'געגוע ותקווה',seconds:189.6},
 {id:'matana',title:'המתנה שלי',mood:'אהבה והקדשה',seconds:227,src:'media/'+encodeURIComponent('המתנה שלי - InMusic Studio M.mp4')}
];
const $=id=>document.getElementById(id), media=$('media'), seek=$('seek'), status=$('status');let current=0, audioMode=false, seeking=false, fallbackUsed=false, playRequested=false;
const fmt=s=>Number.isFinite(s)?Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'):'0:00';
const trackEls=songs.map((song,i)=>{
 const b=document.createElement('button');b.className='track';b.type='button';b.dataset.id=song.id;b.setAttribute('aria-current','false');b.setAttribute('aria-label','נגן '+song.title);
 const img=document.createElement('img');img.src=song.cover||'covers/'+song.id+'.jpg';img.alt='';img.loading='lazy';
 const copy=document.createElement('div');let h=document.createElement('h3');h.textContent=song.title;let p=document.createElement('p');p.textContent=song.mood;let dur=document.createElement('span');dur.className='track-time';dur.textContent=fmt(song.seconds);copy.append(h,p,dur);
 const glyph=document.createElement('span');glyph.className='track-play';glyph.textContent='▶';glyph.setAttribute('aria-hidden','true');b.append(img,copy,glyph);b.addEventListener('click',()=>i===current?toggle():load(i,true));$('tracks').append(b);return b;
});
function updatePlay(){const playing=!media.paused&&!media.ended;$('play').textContent=playing?'Ⅱ':'▶';$('play').setAttribute('aria-label',playing?'השהה':'נגן');$('stage-play').hidden=playing;trackEls.forEach((b,i)=>b.querySelector('.track-play').textContent=i===current&&playing?'Ⅱ':'▶');status.textContent=playing?'מנגן כעת':'מוכן לניגון';}
function load(i,autoplay=false){current=(i+songs.length)%songs.length;const s=songs[current];fallbackUsed=false;playRequested=autoplay;media.pause();$('media-error').hidden=true;media.src=s.src||'media/'+s.id+'.mp4';media.poster=s.cover||'covers/'+s.id+'.jpg';$('audio-cover').src=media.poster;$('current-title').textContent=s.title;$('elapsed').textContent='0:00';$('duration').textContent=fmt(s.seconds);seek.value=0;trackEls.forEach((b,j)=>b.setAttribute('aria-current',String(j===current)));history.replaceState(null,'','#'+s.id);media.load();updatePlay();if(autoplay)start();}
function start(){playRequested=true;media.play().catch(()=>{if(media.error) return;status.textContent='לחצו לניגון';});}function toggle(){if(media.paused)start();else{playRequested=false;media.pause();}}
function setMode(a){audioMode=a;media.style.opacity=a?'0':'1';$('audio-cover').hidden=!a;$('video-mode').setAttribute('aria-pressed',String(!a));$('audio-mode').setAttribute('aria-pressed',String(a));$('fullscreen').disabled=a;}
$('play').addEventListener('click',toggle);$('stage-play').addEventListener('click',toggle);media.addEventListener('click',toggle);$('prev').addEventListener('click',()=>load(current-1,true));$('next').addEventListener('click',()=>load(current+1,true));
$('audio-mode').addEventListener('click',()=>setMode(true));$('video-mode').addEventListener('click',()=>setMode(false));$('audio-cover').addEventListener('click',toggle);
$('mute').addEventListener('click',()=>{media.muted=!media.muted;$('mute').textContent=media.muted?'×':'◖))';$('mute').setAttribute('aria-label',media.muted?'בטל השתקה':'השתק');});
$('volume').addEventListener('input',e=>{media.volume=+e.target.value;media.muted=false;$('mute').textContent='◖))';});
$('fullscreen').addEventListener('click',()=>{if(media.requestFullscreen)media.requestFullscreen().catch(()=>{});else if(media.webkitEnterFullscreen)media.webkitEnterFullscreen();});
media.addEventListener('loadedmetadata',()=>{$('duration').textContent=fmt(media.duration);});media.addEventListener('timeupdate',()=>{if(!seeking&&Number.isFinite(media.duration)&&media.duration>0){seek.value=media.currentTime/media.duration*1000;$('elapsed').textContent=fmt(media.currentTime);}});
seek.addEventListener('input',()=>{if(Number.isFinite(media.duration)){seeking=true;$('elapsed').textContent=fmt(seek.value/1000*media.duration);}});seek.addEventListener('change',()=>{if(Number.isFinite(media.duration))media.currentTime=seek.value/1000*media.duration;seeking=false;});
media.addEventListener('play',updatePlay);media.addEventListener('pause',updatePlay);media.addEventListener('ended',()=>{if($('continuous').checked&&current<songs.length-1)load(current+1,true);else updatePlay();});media.addEventListener('error',()=>{const song=songs[current];if(song.fallback&&!fallbackUsed){fallbackUsed=true;media.src=song.fallback;media.load();if(playRequested)start();return;}$('media-error').hidden=false;status.textContent='שגיאה בניגון';});
const hash=songs.findIndex(s=>'#'+s.id===location.hash);load(hash>=0?hash:0);
