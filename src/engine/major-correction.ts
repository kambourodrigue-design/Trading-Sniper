import { SYMBOLS, SymbolCfg } from "./config";
import { Candle, Dir } from "./types";
import { getBundle, getOutcomeCandles } from "../lib/prices";
import { notify } from "../lib/telegram";
import { newId } from "../lib/auth";
import { evaluateOutcome, Sig } from "./outcome";

const H=3_600_000;
const avg=(a:number[])=>a.reduce((s,x)=>s+x,0)/Math.max(1,a.length);
const sma=(c:Candle[],n:number)=>avg(c.slice(-n).map(x=>x.c));
const atr=(c:Candle[],n=14)=>{const w=c.slice(-n);if(w.length<n)return 0;return avg(w.map((x,i)=>{const pc=i?w[i-1].c:c[c.length-n-1]?.c;return pc===undefined?x.h-x.l:Math.max(x.h-x.l,Math.abs(x.h-pc),Math.abs(x.l-pc));}));};
const fmt=(v:number)=>Number(v.toPrecision(7));
function engulfing(c:Candle[],dir:Dir){if(c.length<2)return false;const a=c[c.length-2],b=c[c.length-1];return dir==="BUY"?b.c>b.o&&a.c<a.o&&b.c>=a.o&&b.o<=a.c:b.c<b.o&&a.c>a.o&&b.c<=a.o&&b.o>=a.c;}
function candidate(h1:Candle[],h4:Candle[],d1:Candle[],m15:Candle[]){
 if(h1.length<60||h4.length<60||d1.length<60||m15.length<42)return null;
 const trendUp=h4[h4.length-1].c>sma(h4,20)&&sma(h4,20)>sma(h4,50)&&d1[d1.length-1].c>sma(d1,20);
 const trendDown=h4[h4.length-1].c<sma(h4,20)&&sma(h4,20)<sma(h4,50)&&d1[d1.length-1].c<sma(d1,20);
 if(!trendUp&&!trendDown)return null;
 const dir:Dir=trendUp?"BUY":"SELL", pull=h4.slice(-12,-1), last4=h4[h4.length-1];
 const a=atr(h4),a1=atr(h1);if(!(a>0&&a1>0))return null;
 const retrace=trendUp?last4.c<last4.o&&last4.l<Math.min(...pull.map(x=>x.l))+a*.65:last4.c>last4.o&&last4.h>Math.max(...pull.map(x=>x.h))-a*.65;
 const depth=trendUp?Math.max(...h4.slice(-13,-1).map(x=>x.h))-last4.l:last4.h-Math.min(...h4.slice(-13,-1).map(x=>x.l));
 if(!retrace||depth<a*.45||depth>a*3.2)return null;
 // Attendre la clôture M15 : engulfing dans le sens de la tendance + cassure du micro-swing.
 const m=m15[m15.length-1],prior=m15.slice(-9,-1),level=dir==="BUY"?Math.max(...prior.map(x=>x.h)):Math.min(...prior.map(x=>x.l));
 if(!engulfing(m15,dir)||(dir==="BUY"?m.c<=level:m.c>=level))return null;
 const entry=m.c,extreme=trendUp?Math.min(...h4.slice(-13).map(x=>x.l)):Math.max(...h4.slice(-13).map(x=>x.h));
 const sl=trendUp?extreme-a1*.2:extreme+a1*.2,risk=Math.abs(entry-sl);
 if(!(risk>0)||risk/a1>2.5||risk/Math.abs(entry)>.04)return null;
 const tps:[number,number,number]=dir==="BUY"?[entry+2*risk,entry+3.5*risk,entry+5*risk]:[entry-2*risk,entry-3.5*risk,entry-5*risk];
 return {dir,entry:fmt(entry),sl:fmt(sl),tps:tps.map(fmt) as [number,number,number],score:82,reason:`Tendance H4/D1 alignée ; retracement H4 profond (${(depth/a).toFixed(2)} ATR) ; reprise confirmée par englobante M15 clôturée et cassure du micro-swing. SL derrière l'extrême du retracement avec buffer 0,20 ATR H1.`};
}
async function track(env:Env,now:number){
 const rows=(await env.DB.prepare("SELECT id,symbol,direction,entry,stop_loss,tp1,tp2,tp3,tp_reached,created_at,progress_at FROM correction_signals WHERE outcome='open'").all<Sig>()).results;
 for(const s of rows){const cfg=SYMBOLS.find(x=>x.symbol===s.symbol);if(!cfg)continue;try{const h=await getOutcomeCandles(env,cfg,s.created_at*1000-H,now);const r=evaluateOutcome(s,h.candles,now,h.candleMs,30*24);if(r.outcome!=="open"||r.tp!==s.tp_reached){await env.DB.prepare("UPDATE correction_signals SET tp_reached=?,outcome=?,progress_at=?,closed_at=CASE WHEN ?='open' THEN NULL ELSE ? END WHERE id=?").bind(r.tp,r.outcome,r.progressAt??s.progress_at??null,r.outcome,Math.floor(now/1000),s.id).run();if(r.tp>s.tp_reached)await notify(env,`<b>CORRECTION MAJEURE · TP${r.tp}</b>\n${s.symbol} ${s.direction}`);if(r.outcome!=="open")await notify(env,`<b>CORRECTION MAJEURE · RÉSULTAT</b>\n${s.symbol} ${s.direction} · ${r.outcome.toUpperCase()} · TP ${r.tp}/3`);}}catch(e){console.error("Correction tracking",s.symbol,e);}}
}
async function scan(env:Env,cfg:SymbolCfg,now:number){
 const flags=await env.CACHE.get("admin:assets-enabled:v1");if(flags){try{if((JSON.parse(flags) as Record<string,boolean>)[cfg.symbol]===false)return;}catch{}}
 if(cfg.symbol==="USTECH")return;const b=await getBundle(env,cfg,now),c=candidate(b.h1,b.h4,b.d1,b.m15);if(!c)return;
 if(await env.DB.prepare("SELECT id FROM correction_signals WHERE symbol=? AND outcome='open'").bind(cfg.symbol).first())return;
 const id=newId(),created=Math.floor(now/1000);
 await env.DB.prepare("INSERT INTO correction_signals (id,symbol,direction,entry,stop_loss,tp1,tp2,tp3,confidence,strategy,timeframe,score,reasoning,outcome,tp_reached,created_at) VALUES (?,?,?,?,?,?,?,?,?,'Correction majeure','H4/H1/M15',?,?,'open',0,?)").bind(id,cfg.symbol,c.dir,c.entry,c.sl,...c.tps,c.score,c.score,c.reason,created).run();
 await notify(env,`<b>🟠 NOUVEAU SIGNAL · CORRECTION MAJEURE</b>\n${cfg.symbol} · ${c.dir}\nEntrée : ${c.entry}\nSL : ${c.sl}\nTP1 : ${c.tps[0]}\nTP2 : ${c.tps[1]}\nTP3 : ${c.tps[2]}\nScore : ${c.score}/100\n\n${c.reason}\n\nModule indépendant d'Origin et Shadow.`);
}
export async function runMajorCorrection(env:Env,now=Date.now(),symbol?:string){
 if(!(await env.CACHE.get("correction:track"))){await env.CACHE.put("correction:track","1",{expirationTtl:25*60});await track(env,now);}
 if(!symbol)return;const cfg=SYMBOLS.find(x=>x.symbol===symbol);if(!cfg)return;try{await scan(env,cfg,now);}catch(e){console.error("Major correction scan",symbol,e);}
}
