// engine.js — moteur MOS partagé entre le navigateur et le pipeline Node.
// Aucune dépendance, aucun accès au DOM : ce fichier doit rester exécutable par Node 20+.
'use strict';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const NFc={};const NF=d=>NFc[d]||(NFc[d]=new Intl.NumberFormat('fr-FR',{minimumFractionDigits:d,maximumFractionDigits:d}));
const ok=x=>x!=null&&isFinite(x);
const fN=(x,d=2)=>ok(x)?NF(d).format(x):'—';
const fP=(x,d=1,sg=true)=>ok(x)?(sg&&x>0?'+':'')+NF(d).format(x*100)+' %':'—';
const fPx=x=>ok(x)?NF(Math.abs(x)>=20000?0:2).format(x):'—';
const CURS={EUR:'€',USD:'$',GBP:'£',JPY:'¥',CHF:'CHF'};
const fC=(x,cur='EUR',d)=>ok(x)?NF(d??(Math.abs(x)>=10000?0:2)).format(x)+' '+(CURS[cur]||cur):'—';
const MOIS=['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
const fD=d=>d?`${+d.slice(8,10)} ${MOIS[+d.slice(5,7)-1]} ${d.slice(0,4)}`:'—';
const fDs=d=>d?`${d.slice(8,10)}/${d.slice(5,7)}/${d.slice(2,4)}`:'—';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const T=(x,s)=>50+50*Math.tanh(x/s);
const interp=(tab,x)=>{if(x<=tab[0][0])return tab[0][1];for(let k=1;k<tab.length;k++){if(x<=tab[k][0]){const[x0,y0]=tab[k-1],[x1,y1]=tab[k];return y0+(y1-y0)*(x-x0)/(x1-x0)}}return tab[tab.length-1][1]};
const addDays=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*864e5).toISOString().slice(0,10);
const todayISO=()=>new Date().toISOString().slice(0,10);
const uid=()=>Math.random().toString(36).slice(2,10);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const scoreCls=s=>!ok(s)?'m':s<20?'r2':s<40?'r':s<60?'o':s<80?'g':'g2';
const scoreTxt=s=>!ok(s)?'Indisponible':s<20?'Très défavorable':s<40?'Défavorable':s<60?'Neutre':s<80?'Favorable':'Très favorable';
const riskCls=r=>!ok(r)?'m':r<30?'g':r<55?'o':r<75?'r':'r2';
const riskTxt=r=>!ok(r)?'—':r<30?'Faible':r<55?'Modéré':r<75?'Élevé':'Très élevé';
const SIG={RENF:['RENFORCEMENT','g2'],ACHAT:['ACHAT PROGRESSIF','g'],CONS:['CONSERVATION','o'],ATT:['ATTENTE','r'],PRUD:['PRUDENCE','r2'],NA:['INDISPONIBLE','m']};
const sigChip=c=>`<span class="chip b-${SIG[c][1]}">${SIG[c][0]}</span>`;
const trendTxt=t=>t===1?'Haussière':t===-1?'Baissière':t===0?'Latérale':'—';
const trendCls=t=>t===1?'g':t===-1?'r':'o';
const ASSETS=[
 {s:'^GSPC',n:'S&P 500',z:'États-Unis',k:'Actions',cur:'USD',t:'Indice de prix (dividendes exclus)',val:'cape',mac:'US'},
 {s:'^NDX',n:'Nasdaq 100',z:'États-Unis',k:'Actions',cur:'USD',t:'Indice de prix (dividendes exclus)',val:'capeproxy',mac:'US'},
 {s:'IWDA.AS',n:'MSCI World',z:'Monde',k:'Actions',cur:'EUR',t:'ETF iShares Core MSCI World (Euronext Amsterdam, EUR), capitalisant : dividendes réinvestis',mac:'US'},
 {s:'^STOXX50E',n:'Euro Stoxx 50',z:'Zone euro',k:'Actions',cur:'EUR',t:'Indice de prix (dividendes exclus)',mac:'EU'},
 {s:'^FCHI',n:'CAC 40',z:'France',k:'Actions',cur:'EUR',t:'Indice de prix (dividendes exclus)',mac:'EU'},
 {s:'^N225',n:'Nikkei 225',z:'Japon',k:'Actions',cur:'JPY',t:'Indice de prix (dividendes exclus)',mac:'US'},
 {s:'^FTSE',n:'FTSE 100',z:'Royaume-Uni',k:'Actions',cur:'GBP',t:'Indice de prix (dividendes exclus)',mac:'US'},
 {s:'EEM',n:'Marchés émergents',z:'Émergents',k:'Actions',cur:'USD',t:'ETF iShares MSCI Emerging Markets (USD), cours ajustés des dividendes',mac:'US'},
 {s:'BTC-USD',n:'Bitcoin',z:'Monde',k:'Crypto',cur:'USD',t:'BTC/USD, cotation 7 j/7',crypto:1},
 {s:'GLD',n:'Or',z:'Monde',k:'Matières premières',cur:'USD',t:'ETF SPDR Gold Shares (GLD, USD)'},
 {s:'NVDA',n:'NVIDIA',z:'États-Unis',k:'Actions',cur:'USD',t:'Action NVIDIA (Nasdaq, USD), cours ajustés des divisions et des dividendes. Action individuelle : exclue de la calibration et de la moyenne des marchés',mac:'US',single:1},
 {s:'BAYN.DE',n:'Bayer',z:'Allemagne',k:'Actions',cur:'EUR',t:'Action Bayer (Xetra, EUR), cours ajustés des dividendes. Action individuelle : exclue de la calibration et de la moyenne des marchés',mac:'EU',single:1},
 {s:'ALO.PA',n:'Alstom',z:'France',k:'Actions',cur:'EUR',t:'Action Alstom (Euronext Paris, EUR), cours ajustés des dividendes. Action individuelle : exclue de la calibration et de la moyenne des marchés',mac:'EU',single:1},
 {s:'FGR.PA',n:'Eiffage',z:'France',k:'Actions',cur:'EUR',t:'Action Eiffage (Euronext Paris, EUR), cours ajustés des dividendes. Action individuelle : exclue de la calibration et de la moyenne des marchés',mac:'EU',single:1},
 {s:'SAF.PA',n:'Safran',z:'France',k:'Actions',cur:'EUR',t:'Action Safran (Euronext Paris, EUR), cours ajustés des dividendes. Action individuelle : exclue de la calibration et de la moyenne des marchés',mac:'EU',single:1}];
const COMPS=[['trend','Tendance'],['mom','Momentum'],['vol','Volatilité & risque'],['val','Valorisation'],['macro','Macroéconomie'],['sent','Sentiment']];
const DEF={v:4,weights:{trend:25,mom:15,vol:20,val:15,macro:15,sent:10},th:{renf:80,achat:60,cons:40,prud:75},ref:'IWDA.AS',sel:'IWDA.AS',
 smart:{t:[20,40,60,80],m:[0.5,0.75,1,1.25,1.5]},dip:{t:[-5,-10,-20],m:[0.8,1,1.5,2]},
 custom:[{ind:'mos',op:'>',val:65,mult:1.75},{ind:'dd52',op:'<',val:-15,mult:1.5},{ind:'risk',op:'>',val:80,mult:0.5}],
 sim:{asset:'IWDA.AS',start:'2012-01-02',years:14,initial:5000,amt:300,freq:'M',fee:0.1,feeFix:0,cash:2,tax:30,rf:2,strats:['dca','smart','lump','dip','custom'],maxMult:3},
 bt:{asset:'^GSPC',start:'2008-01-02',end:'',split:'2017-01-02',win:5,amt:300,fee:0.1},
 refresh:{auto:true,hours:20,syms:ASSETS.map(a=>a.s).concat('^VIX'),macroDays:7},
 base:'EUR',fx:{},portfolio:[],alerts:[{id:'a1',sym:'IWDA.AS',type:'mos_up',val:60,on:true},{id:'a2',sym:'IWDA.AS',type:'drop1d',val:3,on:true},{id:'a3',sym:'^GSPC',type:'sig_change',val:0,on:true}],alertSeen:{},lastTry:0,lastMacroTry:0};
let S=structuredClone(DEF);
function setS(x){S=x}
const A={};let VIX=null,MAC=null,SH=null,META=null,RAW=null;const LIVE={bars:{},macro:null};
function setData(p,m){RAW=p;META=p.meta||{};MAC=m;MAC.fx=Object.assign({},m.fx);for(const k of Object.keys(A))delete A[k]}
function decode(o){const n=o.c.length,dates=new Array(n);let t=Date.parse(o.d0+'T00:00:00Z');dates[0]=o.d0;for(let i=1;i<n;i++){t+=parseInt(o.dd[i-1],36)*864e5;dates[i]=new Date(t).toISOString().slice(0,10)}
  const c=o.c.slice(),h=new Array(n),l=new Array(n);for(let i=0;i<n;i++){h[i]=c[i]*(1+o.hb[i]/1e4);l[i]=c[i]*(1-o.lb[i]/1e4)}return{dates,c,h,l,src:dates.map(()=>0)}}
function buildSeries(){for(const cfg of ASSETS){const r=RAW.assets[cfg.s];if(!r)continue;const d=decode(r);A[cfg.s]=Object.assign({},cfg,d,{snapLast:d.dates[d.dates.length-1]})}
  const v=RAW.assets['^VIX'];if(v){const d=decode(v);VIX=Object.assign({s:'^VIX',n:'VIX'},d,{snapLast:d.dates[d.dates.length-1]})}}
function mergeBars(a,bars){if(!a||!bars)return 0;let k=0;for(const b of bars){const[d,c,h,l]=b;if(!d||!ok(c))continue;const n=a.dates.length;if(d>a.dates[n-1]){a.dates.push(d);a.c.push(c);a.h.push(ok(h)?h:c);a.l.push(ok(l)?l:c);a.src.push(1);k++}else{let lo=0,hi=n-1;while(lo<hi){const m=(lo+hi)>>1;if(a.dates[m]<d)lo=m+1;else hi=m}if(a.dates[lo]===d&&d>=a.snapLast){a.c[lo]=c;a.h[lo]=ok(h)?h:c;a.l[lo]=ok(l)?l:c;a.src[lo]=1;k++}}}return k}
function build(){buildSeries();buildMacro()}
function buildMacro(){
  const F=JSON.parse(JSON.stringify(MAC.fred));
  if(LIVE.macro){for(const id in LIVE.macro){const cur=F[id]||[];const m=new Map(cur.map(x=>[x[0],x[1]]));for(const[d,v]of LIVE.macro[id])m.set(d,v);F[id]=[...m.entries()].sort((a,b)=>a[0]<b[0]?-1:1)}}
  const lag={CPIAUCSL:2,UNRATE:2,SAHMREALTIME:2};
  const M={};for(const id in F){const L=lag[id]||1;M[id]=F[id].map(([m,v])=>{let y=+m.slice(0,4),mo=+m.slice(5,7)+L;while(mo>12){mo-=12;y++}return{m,a:`${y}-${String(mo).padStart(2,'0')}-01`,v}})}
  MAC.M=M;
  // Shiller : CAPE, rendement CAPE excédentaire
  const sh=MAC.shiller,n=sh.m.length,capePct=new Array(n).fill(null),ecy=new Array(n).fill(null),ecyPct=new Array(n).fill(null);
  for(let k=0;k<n;k++){if(k>=12&&sh.cape[k]&&sh.lr[k]!=null&&sh.cpi[k]&&sh.cpi[k-12]){const inf=(sh.cpi[k]/sh.cpi[k-12]-1)*100;ecy[k]=100/sh.cape[k]-(sh.lr[k]-inf)}}
  const rp=(arr,k,w,min)=>{const x=arr[k];if(x==null)return null;let c=0,le=0;for(let j=k;j>=Math.max(0,k-w+1);j--){if(arr[j]==null)continue;c++;if(arr[j]<=x)le++}return c>=min?le/c:null};
  for(let k=0;k<n;k++){capePct[k]=rp(sh.cape,k,360,120);ecyPct[k]=rp(ecy,k,360,120)}
  SH={m:sh.m,cape:sh.cape,capePct,ecy,ecyPct,idx:new Map(sh.m.map((m,k)=>[m,k]))};
}
function shIdx(d){let y=+d.slice(0,4),mo=+d.slice(5,7)-2;while(mo<1){mo+=12;y--}const key=`${y}-${String(mo).padStart(2,'0')}`;let k=SH.idx.get(key);if(k==null){k=SH.m.length-1;while(k>0&&SH.m[k]>key)k--}return k}
function alignMacro(list,dates){const o=new Array(dates.length).fill(-1);if(!list)return o;let p=-1;for(let i=0;i<dates.length;i++){while(p+1<list.length&&list[p+1].a<=dates[i])p++;o[i]=p}return o}
/* ============================ indicateurs ============================ */
function sma(a,p){const n=a.length,o=new Array(n).fill(null);let s=0;for(let i=0;i<n;i++){s+=a[i];if(i>=p)s-=a[i-p];if(i>=p-1)o[i]=s/p}return o}
function ema(a,p){const n=a.length,o=new Array(n).fill(null),k=2/(p+1);let e=null;for(let i=0;i<n;i++){if(a[i]==null)continue;e=e==null?a[i]:a[i]*k+e*(1-k);o[i]=e}return o}
function rsiW(c,p=14){const n=c.length,o=new Array(n).fill(null);let g=0,l=0;for(let i=1;i<n;i++){const d=c[i]-c[i-1],G=d>0?d:0,L=d<0?-d:0;if(i<=p){g+=G;l+=L;if(i===p){g/=p;l/=p;o[i]=l===0?100:100-100/(1+g/l)}}else{g=(g*(p-1)+G)/p;l=(l*(p-1)+L)/p;o[i]=l===0?100:100-100/(1+g/l)}}return o}
function atrW(h,l,c,p=14){const n=c.length,o=new Array(n).fill(null);let a=0;for(let i=1;i<n;i++){const tr=Math.max(h[i]-l[i],Math.abs(h[i]-c[i-1]),Math.abs(l[i]-c[i-1]));if(i<=p){a+=tr;if(i===p){a/=p;o[i]=a}}else{a=(a*(p-1)+tr)/p;o[i]=a}}return o}
function rollStd(r,w,ann){const n=r.length,o=new Array(n).fill(null);let s=0,s2=0;for(let i=0;i<n;i++){s+=r[i];s2+=r[i]*r[i];if(i>=w){s-=r[i-w];s2-=r[i-w]*r[i-w]}if(i>=w){const m=s/w;o[i]=Math.sqrt(Math.max(0,s2/w-m*m)*w/(w-1))*Math.sqrt(ann)}}return o}
function rollPct(a,w,minN,st=2){const n=a.length,o=new Array(n).fill(null);for(let i=0;i<n;i++){const x=a[i];if(x==null)continue;let c=0,le=0;for(let j=i,e=Math.max(0,i-w+1);j>=e;j-=st){const v=a[j];if(v==null)continue;c++;if(v<=x)le++}if(c*st>=minN)o[i]=le/c}return o}
function rollMax(a,w){const n=a.length,o=new Array(n);const dq=[];for(let i=0;i<n;i++){while(dq.length&&a[dq[dq.length-1]]<=a[i])dq.pop();dq.push(i);if(dq[0]<=i-w)dq.shift();o[i]=a[dq[0]]}return o}
function trendZ(c,W,minW){const n=c.length,o=new Array(n).fill(null),y=c.map(Math.log);let Sx=0,Sy=0,Sxx=0,Sxy=0,Syy=0;for(let i=0;i<n;i++){Sx+=i;Sy+=y[i];Sxx+=i*i;Sxy+=i*y[i];Syy+=y[i]*y[i];if(i>=W){const j=i-W;Sx-=j;Sy-=y[j];Sxx-=j*j;Sxy-=j*y[j];Syy-=y[j]*y[j]}const m=Math.min(i+1,W);if(m<minW)continue;const den=m*Sxx-Sx*Sx;if(den<=0)continue;const b=(m*Sxy-Sx*Sy)/den,a=(Sy-b*Sx)/m;const sse=Syy-a*Sy-b*Sxy;const sd=Math.sqrt(Math.max(sse,1e-9)/(m-2));o[i]=(y[i]-(a+b*i))/sd}return o}

function computeVIX(){if(!VIX)return;const c=VIX.c;VIX.pct=rollPct(c,756,252,2);const m50=sma(c,50);VIX.ratio=c.map((x,i)=>m50[i]?x/m50[i]:null)}

const RSI_TAB=[[0,60],[25,72],[35,75],[50,68],[60,55],[70,38],[80,20],[100,10]];
const DD_TAB=[[-0.8,62],[-0.5,66],[-0.35,72],[-0.2,78],[-0.1,68],[-0.05,56],[0,45]];
function computeInd(a){
  const c=a.c,h=a.h,l=a.l,n=c.length,yr=a.crypto?365:252,ann=yr;
  const I={};I.ma50=sma(c,50);I.ma100=sma(c,100);I.ma200=sma(c,200);
  I.slope=I.ma200.map((m,i)=>i>=219&&m&&I.ma200[i-20]?m/I.ma200[i-20]-1:null);
  I.rsi=rsiW(c,14);
  const e12=ema(c,12),e26=ema(c,26);const macd=c.map((_,i)=>i>=25?e12[i]-e26[i]:null);const sg=ema(macd,9);
  I.macd=macd;I.macdH=macd.map((m,i)=>i>=34&&m!=null&&sg[i]!=null?m-sg[i]:null);
  const L1=Math.round(yr/12);I.mom12=c.map((x,i)=>i>=yr?c[i-L1]/c[i-yr]-1:null);I.mom3=c.map((x,i)=>i>=Math.round(yr/4)?x/c[i-Math.round(yr/4)]-1:null);
  const lr=c.map((x,i)=>i?Math.log(x/c[i-1]):0);I.vol20=rollStd(lr,20,ann);const v60=rollStd(lr,60,ann);
  I.volPct=rollPct(I.vol20,3*yr,yr);I.volRatio=I.vol20.map((v,i)=>v&&v60[i]?v/v60[i]:null);
  const hi=rollMax(c,yr);I.dd52=c.map((x,i)=>x/hi[i]-1);let ath=-Infinity;I.ddATH=c.map(x=>{ath=Math.max(ath,x);return x/ath-1});
  const atr=atrW(h,l,c,14);I.atrPct=atr.map((x,i)=>x==null?null:x/c[i]);I.atrPctPct=rollPct(I.atrPct,3*yr,yr);
  I.tz=trendZ(c,5*yr,3*yr);
  I.trendState=c.map((x,i)=>{const m2=I.ma200[i],m5=I.ma50[i],sl=I.slope[i];if(m2==null||sl==null)return null;if(x>m2&&sl>0&&m5>m2)return 1;if(x<m2&&sl<0&&m5<m2)return -1;return 0});
  // alignements
  const equity=a.k==='Actions';a.hasSent=equity&&!!VIX;a.hasMacro=equity;a.valMode=a.val||'proxy';
  if(a.hasSent){const vL=new Array(n).fill(null),vP=new Array(n).fill(null),vR=new Array(n).fill(null);let p=-1;for(let i=0;i<n;i++){while(p+1<VIX.dates.length&&VIX.dates[p+1]<=a.dates[i])p++;if(p>=0){vL[i]=VIX.c[p];vP[i]=VIX.pct[p];vR[i]=VIX.ratio[p]}}I.vixL=vL;I.vixP=vP;I.vixR=vR}
  if(a.hasMacro){const M=MAC.M;I.mx={};for(const id of['T10Y2Y','SAHMREALTIME','CPIAUCSL','FEDFUNDS','NFCI','ECBDFR','UNRATE','DGS10'])I.mx[id]=alignMacro(M[id],a.dates)}
  if(a.valMode==='cape'||a.valMode==='capeproxy')I.sh=a.dates.map(shIdx);
  a.I=I;
}
function mv(id,idx,back=0){const L=MAC.M[id];if(!L||idx-back<0)return null;const o=L[idx-back];return o?o.v:null}
/* sous-signaux d'un actif au jour i : renvoie {comp:[{l,x,f,s,w}]} */
function subScores(a,i){
  const I=a.I,c=a.c[i],o={};
  if(I.ma200[i]!=null&&I.slope[i]!=null){const d200=c/I.ma200[i]-1,d100=c/I.ma100[i]-1,d50=c/I.ma50[i]-1,cr=I.ma50[i]/I.ma200[i]-1;
    o.trend=[{l:'Cours vs MM200',x:d200,f:'p',s:T(d200,0.06),w:.3},{l:'Pente de la MM200 (20 séances)',x:I.slope[i],f:'p2',s:T(I.slope[i],0.01),w:.2},{l:'MM50 vs MM200',x:cr,f:'p',s:T(cr,0.03),w:.2},{l:'Cours vs MM100',x:d100,f:'p',s:T(d100,0.05),w:.15},{l:'Cours vs MM50',x:d50,f:'p',s:T(d50,0.04),w:.15}]}
  if(I.rsi[i]!=null&&I.macdH[i]!=null&&I.mom12[i]!=null){const mh=I.macdH[i]/c;
    o.mom=[{l:'RSI 14',x:I.rsi[i],f:'n0',s:interp(RSI_TAB,I.rsi[i]),w:.3},{l:'MACD (histogramme)',x:mh,f:'p2',s:T(mh,0.004),w:.2},{l:'Momentum 12-1 mois',x:I.mom12[i],f:'p',s:T(I.mom12[i],0.15),w:.3},{l:'Momentum 3 mois',x:I.mom3[i],f:'p',s:T(I.mom3[i],0.08),w:.2}]}
  if(I.volPct[i]!=null&&I.volRatio[i]!=null){
    o.vol=[{l:'Volatilité 20 j (centile 3 ans)',x:I.volPct[i],f:'pct',x2:I.vol20[i],s:85-70*I.volPct[i],w:.45},{l:'Volatilité 20 j / 60 j',x:I.volRatio[i],f:'r',s:50-40*Math.tanh((I.volRatio[i]-1)/0.3),w:.25},{l:'Repli depuis le plus haut 52 sem.',x:I.dd52[i],f:'p',s:interp(DD_TAB,I.dd52[i]),w:.3}]}
  // valorisation
  const val=[];if(I.tz[i]!=null)val.push({l:'Écart à la tendance 5 ans (proxy)',x:I.tz[i],f:'z',s:clamp(50-22*I.tz[i],5,95),w:.3,proxy:1});
  if(I.sh){const k=I.sh[i];if(k!=null&&SH.capePct[k]!=null){val.push({l:'CAPE Shiller S&P 500'+(a.valMode==='capeproxy'?' (proxy US)':''),x:SH.cape[k],f:'n1',x2:SH.capePct[k],s:5+90*(1-SH.capePct[k]),w:.45});if(SH.ecyPct[k]!=null)val.push({l:'Rendement CAPE excédentaire',x:SH.ecy[k],f:'pp',x2:SH.ecyPct[k],s:5+90*SH.ecyPct[k],w:.25})}}
  if(val.length)o.val=val;
  if(a.hasMacro){const X=I.mx,m=[];const cv=mv('T10Y2Y',X.T10Y2Y[i]);if(cv!=null)m.push({l:'Courbe des taux US 10a-2a',x:cv,f:'pt',s:clamp(50+25*cv,15,85),w:.2});
    const sa=mv('SAHMREALTIME',X.SAHMREALTIME[i]);if(sa!=null)m.push({l:'Indicateur de récession (Sahm)',x:sa,f:'pt',s:clamp(85-140*Math.max(0,sa),10,85),w:.25});
    const inf=mv('CPIAUCSL',X.CPIAUCSL[i]),inf6=mv('CPIAUCSL',X.CPIAUCSL[i],6);if(inf!=null){let s=clamp(85-14*Math.abs(inf-2.2),10,85);if(inf6!=null)s=clamp(s+(inf<inf6-0.2?8:inf>inf6+0.3?-8:0),10,90);m.push({l:'Inflation US sur 1 an',x:inf,f:'pc',s,w:.2})}
    const pid=a.mac==='EU'?'ECBDFR':'FEDFUNDS',p0=mv(pid,X[pid][i]),p6=mv(pid,X[pid][i],6);if(p0!=null&&p6!=null){const d=p0-p6;m.push({l:(a.mac==='EU'?'Taux BCE':'Taux Fed')+' : variation 6 mois',x:d,f:'pt',s:clamp(55-25*d,20,85),w:.15})}
    const nf=mv('NFCI',X.NFCI[i]);if(nf!=null)m.push({l:'Conditions financières (NFCI)',x:nf,f:'n2',s:clamp(55-45*nf,10,90),w:.2});
    if(m.length)o.macro=m}
  if(a.hasSent&&I.vixP[i]!=null){const s=[{l:'Peur implicite : VIX (centile 3 ans)',x:I.vixL[i],f:'n1',x2:I.vixP[i],s:30+55*I.vixP[i],w:.7}];if(I.vixR[i]!=null)s.push({l:'Pic de peur : VIX / moyenne 50 j',x:I.vixR[i],f:'r',s:clamp(50+60*(I.vixR[i]-1),25,85),w:.3});o.sent=s}
  return o}
const compScore=arr=>{let s=0,w=0;for(const x of arr){s+=x.s*x.w;w+=x.w}return w?s/w:null};
function computeComps(a){const n=a.c.length,C={};for(const[k]of COMPS)C[k]=new Array(n).fill(null);
  for(let i=0;i<n;i++){const o=subScores(a,i);for(const k in o)C[k][i]=compScore(o[k])}a.C=C;
  const I=a.I;a.risk=a.c.map((x,i)=>{if(I.volPct[i]==null)return null;const ts=I.trendState[i];const vp=a.hasSent&&I.vixP[i]!=null?I.vixP[i]:I.volPct[i];const ap=I.atrPctPct[i]??I.volPct[i];return 35*I.volPct[i]+20*Math.min(1,Math.abs(I.ddATH[i])/0.4)+20*(ts===-1?1:ts===0?0.5:0.15)+15*vp+10*ap})}
function combineRaw(a){const W=S.weights,n=a.c.length;a.raw=new Array(n).fill(null);
  for(let i=0;i<n;i++){if(a.C.trend[i]==null||a.C.mom[i]==null||a.C.vol[i]==null)continue;let s=0,w=0;for(const[k]of COMPS){const v=a.C[k][i];if(v==null||!(W[k]>0))continue;s+=v*W[k];w+=W[k]}if(w)a.raw[i]=s/w}}
/* calibration : le MOS est le centile du score brut dans la distribution historique 2007-2016 (tous marchés) */
const CAL_END='2016-12-31';let CAL=null;
function calibrate(){const pool=[];for(const s in A){const a=A[s];if(a.single)continue;for(let i=0;i<a.raw.length;i++)if(a.raw[i]!=null&&a.dates[i]<=CAL_END)pool.push(a.raw[i])}pool.sort((x,y)=>x-y);const N=200,q=[];for(let k=0;k<=N;k++)q.push(pool[Math.round(k/N*(pool.length-1))]);CAL={q,n:pool.length,med:q[100]}}
function calMap(r){if(r==null)return null;const q=CAL.q,N=q.length-1;if(r<=q[0])return 0;if(r>=q[N])return 100;let lo=0,hi=N;while(hi-lo>1){const m=(lo+hi)>>1;if(q[m]<=r)lo=m;else hi=m}const f=q[hi]>q[lo]?(r-q[lo])/(q[hi]-q[lo]):0;return(lo+f)/N*100}
function finalize(a){const n=a.c.length;a.mos=a.raw.map(calMap);a.sig=new Array(n).fill('NA');for(let i=0;i<n;i++)if(a.mos[i]!=null)a.sig[i]=sigOf(a.mos[i],a.risk[i],a.I.trendState[i])}
function sigOf(m,r,ts){const t=S.th;if(m==null)return'NA';if(r!=null&&(r>=Math.max(85,t.prud+10)||(r>=t.prud&&(ts===-1||m<t.achat))))return'PRUD';if(m>=t.renf)return'RENF';if(m>=t.achat)return'ACHAT';if(m>=t.cons)return'CONS';return'ATT'}
function computeAll(){computeVIX();for(const s in A){computeInd(A[s]);computeComps(A[s])}recombine()}
function recombine(){for(const s in A)combineRaw(A[s]);calibrate();for(const s in A)finalize(A[s])}
const last=a=>a.c.length-1;
function lastValid(a){let i=last(a);while(i>0&&a.mos[i]==null)i--;return i}
function chg(a,i,b){const j=i-b;return j>=0?a.c[i]/a.c[j]-1:null}
function contrib(a,i){const W=S.weights;let w=0;const out=[];for(const[k,lab]of COMPS){const v=a.C[k][i];if(v!=null&&W[k]>0)w+=W[k]}for(const[k,lab]of COMPS){const v=a.C[k][i];out.push({k,lab,v,w:W[k],pts:v!=null&&W[k]>0?v*W[k]/w:null,share:v!=null&&W[k]>0?W[k]/w:0})}return out}
function fmtSub(x){const v=x.x;switch(x.f){case'p':return fP(v,1);case'p2':return fP(v,2);case'n0':return fN(v,0);case'n1':return fN(v,1)+(x.x2!=null?` · ${fN(x.x2*100,0)}e centile`:'');case'n2':return fN(v,2);case'pct':return `${fN(v*100,0)}e centile (${fN(x.x2*100,1)} %)`;case'r':return fN(v,2);case'z':return (v>0?'+':'')+fN(v,1)+' σ';case'pt':return (v>0?'+':'')+fN(v,2)+' pt';case'pc':return fN(v,1)+' %';case'pp':return fN(v,1)+' %'+(x.x2!=null?` · ${fN(x.x2*100,0)}e centile`:'');default:return fN(v,2)}}
function signals(a,i){const o=subScores(a,i),all=[];for(const[k,lab]of COMPS){if(!o[k])continue;for(const x of o[k])all.push(Object.assign({comp:lab},x))}
  const pos=all.filter(x=>x.s>=60).sort((p,q)=>q.s*q.w-p.s*p.w).slice(0,4),neg=all.filter(x=>x.s<=40).sort((p,q)=>p.s*(1-p.w)-q.s*(1-q.w)).slice(0,4);return{pos,neg,all,o}}
function explain(a,i){const m=a.mos[i],I=a.I,sg=a.sig[i],c=a.c[i];if(m==null)return'Historique insuffisant pour calculer le score.';const parts=[];const ts=I.trendState[i];
  parts.push(ts===1?'tendance long terme positive':ts===-1?'tendance long terme négative':'tendance sans direction nette');
  const r=I.rsi[i];parts.push(r>=70?`RSI élevé (${fN(r,0)}, zone de surachat)`:r<=30?`RSI bas (${fN(r,0)}, zone de survente)`:`RSI modéré (${fN(r,0)})`);
  const vr=I.volRatio[i];parts.push(vr<0.9?'volatilité en baisse':vr>1.15?'volatilité en hausse':'volatilité stable');
  const d50=c/I.ma50[i]-1;parts.push(Math.abs(d50)<0.02?'cours proche de sa moyenne mobile 50 jours':d50>0?`cours ${fP(d50)} au-dessus de sa MM50`:`cours ${fP(-d50).replace('+','')} sous sa MM50`);
  const dd=I.dd52[i];if(dd<-0.1)parts.push(`repli de ${fP(-dd,0).replace('+','')} depuis le plus haut annuel`);
  if(a.C.val[i]!=null&&a.valMode==='cape'){const k=I.sh[i];if(k!=null&&SH.capePct[k]!=null&&SH.capePct[k]>0.85)parts.push(`valorisation tendue (CAPE ${fN(SH.cape[k],1)})`);else if(k!=null&&SH.capePct[k]!=null&&SH.capePct[k]<0.3)parts.push('valorisation modérée')}
  const end={RENF:'Conditions particulièrement favorables à un renforcement selon le modèle.',ACHAT:'Conditions favorables à un investissement progressif selon le modèle.',CONS:'Conditions neutres : maintien de la stratégie en cours selon le modèle.',ATT:'Conditions défavorables à un nouvel investissement selon le modèle.',PRUD:`Risque élevé (indice de risque ${fN(a.risk[i],0)}/100) : prudence selon le modèle.`}[sg]||'';
  const txt=parts.join(', ');return`Score ${fN(m,0)}/100. ${txt.charAt(0).toUpperCase()+txt.slice(1)}. ${end}`}

const STRATS={dca:['DCA classique','var(--s1)'],smart:['DCA intelligent (MOS)','var(--s6)'],lump:['Investissement initial','var(--s3)'],dip:['DCA renforcé (baisses)','var(--s4)'],custom:['Stratégie personnalisée','var(--s2)']};
function weekKey(d){const t=new Date(d+'T00:00:00Z');const day=(t.getUTCDay()+6)%7;t.setUTCDate(t.getUTCDate()-day+3);const y=t.getUTCFullYear();const w=Math.floor((t-Date.UTC(y,0,4))/6048e5);return y+'W'+w}
function schedule(a,i0,iE,freq){const out=[];let lk=null;for(let i=i0;i<=iE;i++){const d=a.dates[i];const k=freq==='W'?weekKey(d):freq==='Q'?d.slice(0,4)+'Q'+Math.floor((+d.slice(5,7)-1)/3):d.slice(0,7);if(k!==lk){out.push(i);lk=k}}return out}
function idxOnOrAfter(a,d){let lo=0,hi=a.dates.length;while(lo<hi){const m=(lo+hi)>>1;if(a.dates[m]<d)lo=m+1;else hi=m}return lo}
function idxOnOrBefore(a,d){const i=idxOnOrAfter(a,d);return a.dates[i]===d?i:i-1}
function bandMult(m,t,mm){if(m==null)return 1;let b=0;for(const x of t)if(m>=x)b++;return mm[b]}
function stratMult(a,type,i,o){const p=i-1;if(p<0)return 1;switch(type){case'smart':return bandMult(a.mos[p],o.smart.t,o.smart.m);
  case'dip':{const dd=a.I.dd52[p]*100;const t=o.dip.t;const mm=o.dip.m;if(dd>t[0])return mm[0];if(dd>t[1])return mm[1];if(dd>t[2])return mm[2];return mm[3]}
  case'custom':{for(const r of o.custom){let v=null;if(r.ind==='mos')v=a.mos[p];else if(r.ind==='rsi')v=a.I.rsi[p];else if(r.ind==='dd52')v=a.I.dd52[p]*100;else if(r.ind==='d200')v=a.I.ma200[p]?(a.c[p]/a.I.ma200[p]-1)*100:null;else if(r.ind==='risk')v=a.risk[p];if(v==null)continue;if(r.op==='<'?v<r.val:v>r.val)return r.mult}return 1}
  default:return 1}}
function simulate(a,o,type,light){const i0=idxOnOrAfter(a,o.start),iE=Math.min(last(a),idxOnOrBefore(a,o.end||a.dates[last(a)]));if(i0>=a.c.length||iE<=i0)return null;
  const sch=schedule(a,i0,iE,o.freq),isS=new Uint8Array(a.c.length);for(const i of sch)isS[i]=1;const nP=sch.length;const ann=a.crypto?365:252;const dr=Math.pow(1+(o.cash||0)/100,1/ann)-1;
  let units=0,cash=0,contrib=0,fees=0,prevV=0,twr=1;const flows=[],buys=[],vals=light?null:[],invA=light?null:[],twrA=light?null:[],cashA=light?null:[],rets=light?null:[];
  const buy=(i,amt)=>{if(amt<=0)return;const fee=amt*(o.fee||0)/100+(o.feeFix||0);const net=amt-fee;if(net<=0)return;units+=net/a.c[i];cash-=amt;fees+=fee};
  for(let i=i0;i<=iE;i++){cash*=1+dr;let ext=0;
    if(i===i0){const tot=type==='lump'?o.initial+o.amt*nP:o.initial;if(tot>0){ext+=tot;cash+=tot;buy(i,tot)}}
    if(isS[i]&&type!=='lump'&&o.amt>0){ext+=o.amt;cash+=o.amt;let m=type==='dca'?1:stratMult(a,type,i,o);m=clamp(m,0,o.maxMult||3);const want=Math.min(o.amt*m,cash);buy(i,want);buys.push({i,d:a.dates[i],amt:want,m,mos:a.mos[i-1]})}
    contrib+=ext;if(ext>0)flows.push({t:Date.parse(a.dates[i]),v:-ext});
    const V=units*a.c[i]+cash;if(i>i0&&prevV>0){const r=(V-ext)/prevV-1;twr*=1+r;if(rets)rets.push(r)}prevV=V;
    if(!light){vals.push(V);invA.push(contrib);twrA.push(twr);cashA.push(cash)}}
  const final=units*a.c[iE]+cash;const res={type,final,contrib,gain:final-contrib,ret:final/contrib-1,units,cash,fees,nP,buys,d0:a.dates[i0],d1:a.dates[iE],i0,iE};
  if(!light){flows.push({t:Date.parse(a.dates[iE]),v:final});res.irr=xirr(flows);res.vals=vals;res.inv=invA;res.twr=twrA;res.cashA=cashA;res.dates=a.dates.slice(i0,iE+1);
    let pk=-Infinity,md=0;for(const t of twrA){pk=Math.max(pk,t);md=Math.min(md,t/pk-1)}res.mdd=md;const mu=rets.reduce((s,x)=>s+x,0)/Math.max(1,rets.length);res.vol=Math.sqrt(rets.reduce((s,x)=>s+(x-mu)**2,0)/Math.max(1,rets.length-1)*ann);
    const yrs=(Date.parse(res.d1)-Date.parse(res.d0))/31557600000;res.cagr=yrs>0?Math.pow(twr,1/yrs)-1:null;res.sharpe=res.vol>0&&res.cagr!=null?(res.cagr-(o.rf||0)/100)/res.vol:null;res.afterTax=final-(o.tax||0)/100*Math.max(0,final-contrib);res.yrs=yrs}
  return res}
function xirr(fl){if(fl.length<2)return null;const t0=fl[0].t;const f=r=>{let s=0;for(const x of fl)s+=x.v/Math.pow(1+r,(x.t-t0)/31557600000);return s};let lo=-0.95,hi=5,flo=f(lo),fhi=f(hi);if(!isFinite(flo)||!isFinite(fhi)||flo*fhi>0)return null;for(let k=0;k<120;k++){const m=(lo+hi)/2,fm=f(m);if(Math.abs(fm)<1e-6)return m;if(flo*fm<0){hi=m}else{lo=m;flo=fm}}return(lo+hi)/2}
function mosDist(a){const t=S.smart.t,c=[0,0,0,0,0];let n=0;for(const m of a.mos){if(m==null)continue;n++;let b=0;for(const x of t)if(m>=x)b++;c[b]++}return{p:c.map(x=>n?x/n:0),n}}
function weekly(a,weeks=104){const m=new Map();for(let i=0;i<a.c.length;i++)m.set(weekKey(a.dates[i]),a.c[i]);const keys=[...m.keys()];const ks=keys.slice(-weeks-1);const r=new Map();for(let k=1;k<ks.length;k++)r.set(ks[k],m.get(ks[k])/m.get(ks[k-1])-1);return r}
function corrMat(list){const W=list.map(a=>weekly(a));const keys=[...W[0].keys()].filter(k=>W.every(w=>w.has(k)));const R=W.map(w=>keys.map(k=>w.get(k)));const n=list.length,C=[];const mu=R.map(r=>r.reduce((s,x)=>s+x,0)/r.length);const sd=R.map((r,i)=>Math.sqrt(r.reduce((s,x)=>s+(x-mu[i])**2,0)/(r.length-1)));
  for(let i=0;i<n;i++){C[i]=[];for(let j=0;j<n;j++){let s=0;for(let t=0;t<keys.length;t++)s+=(R[i][t]-mu[i])*(R[j][t]-mu[j]);C[i][j]=s/(keys.length-1)/(sd[i]*sd[j])}}return{C,sd:sd.map(x=>x*Math.sqrt(52)),keys,R}}
const ATYPES={mos_up:['MOS franchit à la hausse',60,''],mos_down:['MOS franchit à la baisse',40,''],drop1d:['Baisse du jour supérieure à (%)',3,'%'],move1d:['Variation du jour supérieure à (%)',2.5,'%'],volpct:['Volatilité anormale : centile 3 ans au-dessus de',90,'e'],rsi_lt:['RSI 14 passe sous',30,''],rsi_gt:['RSI 14 passe au-dessus de',70,''],ma_cross:['Cours croise la moyenne mobile (jours)',200,''],sig_change:['Changement de signal',0,''],opp:['Opportunité détectée (achat progressif ou renforcement)',0,'']};
function alertEvent(a,r,i){if(i<1)return null;const I=a.I,m=a.mos,v=r.val;switch(r.type){
  case'mos_up':return m[i-1]!=null&&m[i]!=null&&m[i-1]<v&&m[i]>=v?`MOS ${fN(m[i],0)} ≥ ${v}`:null;
  case'mos_down':return m[i-1]!=null&&m[i]!=null&&m[i-1]>=v&&m[i]<v?`MOS ${fN(m[i],0)} < ${v}`:null;
  case'drop1d':{const c=a.c[i]/a.c[i-1]-1;return c<=-v/100?`Baisse de ${fP(c,2)}`:null}
  case'move1d':{const c=a.c[i]/a.c[i-1]-1;return Math.abs(c)>=v/100?`Variation de ${fP(c,2)}`:null}
  case'volpct':return I.volPct[i]!=null&&I.volPct[i-1]!=null&&I.volPct[i]*100>=v&&I.volPct[i-1]*100<v?`Volatilité au ${fN(I.volPct[i]*100,0)}e centile`:null;
  case'rsi_lt':return I.rsi[i]<v&&I.rsi[i-1]>=v?`RSI ${fN(I.rsi[i],0)}`:null;
  case'rsi_gt':return I.rsi[i]>v&&I.rsi[i-1]<=v?`RSI ${fN(I.rsi[i],0)}`:null;
  case'ma_cross':{const ma=v<=50?I.ma50:v<=100?I.ma100:I.ma200;const p=v<=50?50:v<=100?100:200;if(ma[i]==null||ma[i-1]==null)return null;const a1=a.c[i-1]>ma[i-1],a2=a.c[i]>ma[i];return a1!==a2?`Cours ${a2?'au-dessus':'en dessous'} de la MM${p}`:null}
  case'sig_change':return a.sig[i]!==a.sig[i-1]&&a.sig[i]!=='NA'&&a.sig[i-1]!=='NA'?`${SIG[a.sig[i-1]][0]} → ${SIG[a.sig[i]][0]}`:null;
  case'opp':return(a.sig[i]==='ACHAT'||a.sig[i]==='RENF')&&!(a.sig[i-1]==='ACHAT'||a.sig[i-1]==='RENF')?`Signal ${SIG[a.sig[i]][0]}`:null}return null}
function alertScan(r,days=130){const a=A[r.sym];if(!a)return[];const out=[];const n=last(a);for(let i=Math.max(1,n-days);i<=n;i++){const e=alertEvent(a,r,i);if(e)out.push({d:a.dates[i],msg:e,i})}return out}
export {NF,VIX,MAC,SH,META,RAW,LIVE,CAL,esc,ok,fN,fP,fPx,CURS,fC,MOIS,fD,fDs,clamp,T,interp,addDays,todayISO,uid,sleep,scoreCls,scoreTxt,riskCls,riskTxt,SIG,sigChip,trendTxt,trendCls,ASSETS,COMPS,DEF,S,setS,A,setData,decode,buildSeries,mergeBars,build,buildMacro,shIdx,alignMacro,sma,ema,rsiW,atrW,rollStd,rollPct,rollMax,trendZ,computeVIX,RSI_TAB,DD_TAB,computeInd,mv,subScores,compScore,computeComps,combineRaw,CAL_END,calibrate,calMap,finalize,sigOf,computeAll,recombine,last,lastValid,chg,contrib,fmtSub,signals,explain,STRATS,weekKey,schedule,idxOnOrAfter,idxOnOrBefore,bandMult,stratMult,simulate,xirr,mosDist,weekly,corrMat,ATYPES,alertEvent,alertScan};
