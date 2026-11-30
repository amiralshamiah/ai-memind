/* Fixed, alpha-channel brain artwork on the app's own background.
   Only the two-way binary data and electrical activity animate. */
window.createBrainMotion = function(canvas, fallback) {
 const W=760,H=410,T=8,TAU=Math.PI*2;
 const ctx=canvas.getContext('2d',{alpha:true});
 const layer=()=>{const c=document.createElement('canvas');c.width=W;c.height=H;return c};
 const art=layer(),ac=art.getContext('2d'),electrical=layer(),ec=electrical.getContext('2d');
 const img=new Image();
 let signalLevel=1, phaseName="idle", phaseEnergy=.45, targetEnergy=.45;let time=0, running=false, ready=false, raf=0, prev=0;
 // Normalized, irregular paths on the surface of each brain.
 const traces=[
  [[.13,.30],[.22,.28],[.26,.39],[.33,.37],[.38,.52],[.49,.49],[.54,.57]],
  [[.32,.12],[.35,.21],[.47,.25],[.43,.34],[.53,.42],[.62,.37],[.70,.45]],
  [[.75,.20],[.67,.31],[.77,.40],[.72,.49],[.82,.56],[.87,.45]],
  [[.16,.54],[.25,.49],[.32,.63],[.43,.60],[.39,.74],[.51,.78],[.59,.85]],
  [[.58,.60],[.64,.55],[.70,.69],[.79,.64],[.85,.73],[.79,.81]],
  [[.48,.17],[.57,.20],[.64,.15],[.69,.27],[.78,.23],[.85,.32]],
  [[.19,.68],[.28,.75],[.24,.84],[.38,.88],[.46,.82],[.52,.87]],
  [[.40,.43],[.45,.47],[.51,.37],[.57,.46],[.63,.41],[.71,.49]]
 ];
 const sides=[
  {x:24,y:54,w:312,h:258,color:'#ffad75',core:'#fff3d7',shade:'#b54b2b',label:'MENSCH',cx:180},
  {x:424,y:54,w:312,h:258,color:'#71ffb7',core:'#e8fff1',shade:'#087b51',label:'KI',cx:580}
 ];
 const lanes=[
  {y:145,a:-16,rev:false,phase:.03,speed:3},
  {y:182,a:9,rev:true,phase:.54,speed:3},
  {y:222,a:15,rev:false,phase:.33,speed:3},
  {y:256,a:-8,rev:true,phase:.73,speed:3}
 ];
 function pt(l,p){return [286+188*p,l.y+Math.sin(p*Math.PI)*l.a];}
 function point(p,r,color,c=ctx){c.fillStyle=color;c.beginPath();c.arc(p[0],p[1],r,0,TAU);c.fill();}
 function lerp(a,b,t){return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]}
 function polySample(pts,q){const n=pts.length-1,k=Math.max(0,Math.min(n,q*n)),i=Math.min(n-1,Math.floor(k));return lerp(pts[i],pts[i+1],k-i)}
 function strike(pts,start,end,alpha,color,core){
  if(end<=start)return;
  function stroke(width,tone,a){ec.globalAlpha=a;ec.strokeStyle=tone;ec.lineWidth=width;ec.beginPath();ec.moveTo(...polySample(pts,start));for(let j=1;j<=15;j++)ec.lineTo(...polySample(pts,start+(end-start)*j/15));ec.stroke()}
  ec.shadowColor=color;ec.shadowBlur=12;stroke(4.3,color,alpha*.66);
  ec.shadowBlur=2;stroke(1.55,core,alpha);
  point(polySample(pts,end),2.5,core,ec);
  ec.shadowBlur=0;ec.globalAlpha=1;
 }
 function prepare(){
  ac.shadowColor='rgba(25,68,48,.15)';ac.shadowBlur=14;ac.shadowOffsetY=7;
  ac.drawImage(img,0,0,W,H);ac.shadowBlur=0;ac.shadowOffsetY=0;
 }
 const energyMap={idle:.78,listening:.95,thinking:1.26,speaking:1.2,answer:.85,paused:0};
 function field(t){
  if(phaseName==='paused')return;
  const e=phaseEnergy;
  // A soft double heartbeat, not a strobe: the light rises and falls continuously.
  const beat=(t%4.3)/4.3,pulse=.30+.7*(Math.exp(-Math.pow((beat-.21)/.12,2))+.58*Math.exp(-Math.pow((beat-.43)/.11,2)));
  const intensity=Math.min(1.25,e);
  // An atmospheric neural field: light travels, never the brain artwork.
  for(const [i,s] of sides.entries()){
   const x=s.cx,y=177, warm=i===0;
   const color=warm?'237,124,77':'37,190,129';
   const g=ctx.createRadialGradient(x,y,75,x,y,182);
   g.addColorStop(0,'rgba('+color+','+(.15+.11*intensity+.09*pulse)+')');
   g.addColorStop(.66,'rgba('+color+','+(.12+.13*pulse)+')');
   g.addColorStop(1,'rgba('+color+',0)');
   ctx.fillStyle=g;ctx.fillRect(x-182,y-182,364,364);
   for(let j=0;j<3;j++){
    const a=t*(.24+j*.09)*(warm?1:-1)+j*2.3+i*1.6;
    ctx.lineWidth=1.5+j*.47;ctx.strokeStyle='rgba('+color+','+(.18+.24*intensity)+')';ctx.shadowColor='rgb('+color+')';ctx.shadowBlur=7;
    ctx.beginPath();ctx.ellipse(x,y,157+j*10,118+j*11,-.11*(warm?1:-1),a,a+1.55+j*.4);ctx.stroke();
    const q=a+1.55+j*.4, px=x+(157+j*10)*Math.cos(q),py=y+(118+j*11)*Math.sin(q);
    ctx.shadowColor='rgb('+color+')';ctx.shadowBlur=9;
    point([px,py],2.4+intensity*.85,'rgba('+color+',.9)');ctx.shadowBlur=0;
   }
   // Small traveling synaptic lights, each following a fixed elliptical route.
   for(let j=0;j<13;j++){
    const a=(t*.13+j*.483+i*1.2)*(warm?1:-1),fade=.25+.55*Math.pow(Math.max(0,Math.sin(t*1.9+j)),3);
    ctx.globalAlpha=fade*Math.min(1,.4+intensity*.55);
    point([x+Math.cos(a)*(158+j%3*9),y+Math.sin(a)*(122+j%2*12)],j%3===0?2.1:1.25,'rgb('+color+')');
   }
   ctx.globalAlpha=1;
  }
  // A refined, luminous bridge behind the two stationary silhouettes.
  const glow=ctx.createLinearGradient(296,0,464,0);glow.addColorStop(0,'rgba(250,132,83,0)');glow.addColorStop(.46,'rgba(248,173,112,.7)');glow.addColorStop(.54,'rgba(113,233,174,.75)');glow.addColorStop(1,'rgba(35,186,125,0)');
  ctx.strokeStyle=glow;ctx.lineWidth=2.3+intensity;ctx.shadowColor='#7addae';ctx.shadowBlur=13;
  for(let j=0;j<3;j++){ctx.globalAlpha=.30+.16*pulse;ctx.beginPath();ctx.moveTo(286,190+j*8);ctx.bezierCurveTo(340,147+j*29,421,237-j*19,474,190+j*8);ctx.stroke()}
  ctx.globalAlpha=1;ctx.shadowBlur=0;
  // Bidirectional expanding signal rings in the space between the brains.
  for(let i=0;i<3;i++){
   const q=(t*(phaseName==='thinking'?.8:.43)+i/3)%1;
   ctx.beginPath();ctx.ellipse(380,198,15+q*34,23+q*42,0,0,TAU);
   ctx.lineWidth=1.6;ctx.strokeStyle='rgba(41,157,110,'+((1-q)*(.18+.34*intensity))+')';ctx.stroke();
  }
 }
 function render(t){
  if(!ready)return;
  ctx.clearRect(0,0,W,H);ctx.lineCap='round';ctx.lineJoin='round';
  field(t);
  // Fine paths are subtle and sit behind the two fixed silhouettes.
  for(const l of lanes){
   const grad=ctx.createLinearGradient(300,0,460,0);grad.addColorStop(0,'#db835e');grad.addColorStop(1,'#329d73');
   ctx.strokeStyle=grad;ctx.globalAlpha=phaseName==='paused'?.10:.23+.14*phaseEnergy;ctx.lineWidth=1.5;
   ctx.beginPath();ctx.moveTo(...pt(l,0));for(let k=1;k<=35;k++)ctx.lineTo(...pt(l,k/35));ctx.stroke();
   ctx.globalAlpha=1;
   if(phaseName==='paused')continue;
   for(let k=0;k<(phaseName==='thinking'?3:2);k++){
    const q=(t/T*l.speed+l.phase+k/(phaseName==='thinking'?3:2))%1,p=l.rev?1-q:q;
    const pos=pt(l,p),opacity=Math.pow(Math.sin(q*Math.PI),.52);
    const color=l.rev?'#077e55':'#bd6237',light=l.rev?'#55d79e':'#ffc18b';
    ctx.globalAlpha=opacity;
    // A moving binary digit in the clear gap, followed by a short energy tail.
    ctx.font='700 23px ui-monospace, SFMono-Regular, Consolas, monospace';
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color;
    ctx.shadowColor=light;ctx.shadowBlur=12;
    ctx.fillText((Math.floor(t*1.55)+k+(l.rev?1:0))%2?'1':'0',pos[0],pos[1]);
    ctx.shadowBlur=0;
    const a=pt(l,Math.max(0,Math.min(1,p+(l.rev?.12:-.12))));
    ctx.globalAlpha=opacity*.65;point(a,1.7,color);
    ctx.globalAlpha=1;
   }
  }
  ctx.drawImage(art,0,0);
  // Electrical pulses follow local paths and are masked to each brain silhouette.
  ec.clearRect(0,0,W,H);ec.lineCap='round';ec.lineJoin='round';
  if(phaseName!=='paused')for(const [si,s] of sides.entries()){
   for(let j=0;j<traces.length;j++){
    const pts=traces[j].map(([x,y])=>[s.x+(si?1-x:x)*s.w,s.y+y*s.h]);
    const phase=(t/T*(3+(j%2))+j*.231+si*.43)%1;
    const glow=Math.pow(Math.sin(Math.PI*phase),.48);
    strike(pts,Math.max(0,phase-.27),phase,(.74+.25*Math.min(1,phaseEnergy))*glow,s.color,s.core);
    // A tiny node flashes at the end of the electrical route.
    const end=pts.at(-1),flash=Math.pow(Math.max(0,Math.sin(TAU*(phase-.52))),7);
    ec.globalAlpha=.65*flash;point(end,3.3,s.color,ec);point(end,1.45,s.core,ec);ec.globalAlpha=1;
   }
  }
  if(phaseName!=='paused'){
   const p=(t%4.3)/4.3,beat=Math.exp(-Math.pow((p-.21)/.12,2))+.45*Math.exp(-Math.pow((p-.43)/.11,2));
   for(const [i,s] of sides.entries()){
    const x=s.cx+Math.sin(t*.62+i)*44,y=164+Math.cos(t*.4)*28;
    const sheen=ec.createRadialGradient(x,y,12,x,y,134);sheen.addColorStop(0,i?'rgba(179,255,215,'+(.055+.12*beat)+')':'rgba(255,229,197,'+(.055+.13*beat)+')');sheen.addColorStop(1,'rgba(255,255,255,0)');
    ec.fillStyle=sheen;ec.fillRect(s.x,45,s.w,270);
   }
  }
  ec.globalCompositeOperation='destination-in';ec.drawImage(img,0,0,W,H);ec.globalCompositeOperation='source-over';
  ctx.drawImage(electrical,0,0);
  // Small understated labels are in German to match the rest of the application.
  ctx.font='700 18px system-ui, sans-serif';ctx.textBaseline='middle';ctx.textAlign='center';
  for(const s of sides){
   ctx.fillStyle=document.documentElement.dataset.theme==='dark'?(s.label==='KI'?'#8ef0be':'#ffb28a'):s.shade;ctx.globalAlpha=.94;
   point([s.cx-(s.label==='KI'?28:59),347],3.7,s.shade);
   ctx.fillText(s.label,s.cx+4,347);
  }
  ctx.globalAlpha=1;
 }
 function tick(now){
  if(!running)return;
  if(!prev)prev=now;
  const dt=now-prev;
  if(dt>=30){phaseEnergy+=(targetEnergy-phaseEnergy)*.09;time+=Math.min(dt,100)/1000*signalLevel*(.65+phaseEnergy*.75);prev=now;render(time)}
  raf=requestAnimationFrame(tick);
 }
 function setRunning(on){
  if(on===running)return;
  running=on;cancelAnimationFrame(raf);prev=0;
  if(on&&ready)raf=requestAnimationFrame(tick);
 }
 function loaded(){
  if(ready)return;prepare();ready=true;render(time);canvas.classList.add('ready');fallback.classList.add('is-hidden');
  if(running)raf=requestAnimationFrame(tick);
 }
 img.onload=loaded;img.src=fallback.getAttribute('src');
 if(img.complete&&img.naturalWidth)loaded();
 return {setRunning,setPhase:v=>{phaseName=v in energyMap?v:'idle';targetEnergy=energyMap[phaseName];if(!running){phaseEnergy=targetEnergy;render(time)}},setSignalLevel:v=>{signalLevel=Math.max(.5,Math.min(2,Number(v)||1))},getTime:()=>time,isRunning:()=>running,isReady:()=>ready};
};
