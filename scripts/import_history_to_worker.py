#!/usr/bin/env python3
"""Upload generated M15/H1/H4/D1 monthly candles to Lucide's protected ingest endpoint."""
import argparse, csv, datetime as dt, json, os, time, urllib.error, urllib.request
from pathlib import Path

TF_FILES = {"M15":"M15.csv", "1H":"H1.csv", "4H":"H4.csv", "1D":"D1.csv"}
SYMBOL_MAP = {"XAUUSD":"XAU/USD", "EURUSD":"EUR/USD", "GBPUSD":"GBP/USD", "USDJPY":"USD/JPY", "USDCAD":"USD/CAD", "USDCHF":"USD/CHF", "AUDUSD":"AUD/USD", "NZDUSD":"NZD/USD", "EURGBP":"EUR/GBP", "EURJPY":"EUR/JPY", "EURCAD":"EUR/CAD", "GBPJPY":"GBP/JPY", "GBPCAD":"GBP/CAD", "BTCUSDT":"BTC/USD", "ETHUSDT":"ETH/USD"}

def read_months(path):
    months={}
    with path.open(newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            t=int(float(row["timestamp"]))
            if t < 10**12: t *= 1000
            month=dt.datetime.fromtimestamp(t/1000,dt.timezone.utc).strftime("%Y-%m")
            months.setdefault(month,[]).append({"t":t,"o":float(row["open"]),"h":float(row["high"]),"l":float(row["low"]),"c":float(row["close"])})
    return months

def post(url, token, payload):
    body=json.dumps(payload,separators=(",",":" )).encode()
    req=urllib.request.Request(url, data=body, method="POST", headers={"content-type":"application/json","x-history-token":token,"user-agent":"Lucide-History-Importer/1.0"})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req,timeout=60) as r: return json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            detail=e.read().decode("utf-8",errors="replace")[:500]
            raise RuntimeError(f"Worker HTTP {e.code}: {detail}") from e
        except (urllib.error.URLError, TimeoutError) as e:
            if attempt==4: raise
            print(f"Retry {attempt+1}/5: {e}",flush=True); time.sleep(2**attempt)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--symbol",required=True,choices=sorted(SYMBOL_MAP))
    p.add_argument("--history-dir",default="./historical")
    p.add_argument("--worker-url",default=os.getenv("WORKER_URL","https://trading-sniper.trading-snipersignal.workers.dev"))
    p.add_argument("--minimum-days",type=int,default=1095)
    a=p.parse_args(); token=os.getenv("HISTORY_INGEST_TOKEN")
    if not token: raise SystemExit("Missing HISTORY_INGEST_TOKEN environment secret")
    root=Path(a.history_dir)/a.symbol; target=SYMBOL_MAP[a.symbol]
    endpoint=a.worker_url.rstrip("/")+"/api/internal/backtest/import"
    total=0; m15_total=0
    for tf,filename in TF_FILES.items():
        path=root/filename
        if not path.exists(): raise SystemExit(f"Missing required history file: {path}")
        months=read_months(path)
        if tf == "M15":
            m15_total=sum(len(v) for v in months.values())
            if m15_total < a.minimum_days * 40:
                raise SystemExit(f"Historique M15 insuffisant: {m15_total} bougies pour {a.minimum_days} jours demandés (+ marge de chauffe). Import annulé.")
        for month,bars in sorted(months.items()):
            # A month of M15 normally has < 3,000 bars; keep request bodies bounded.
            for offset in range(0,len(bars),1000):
                part=bars[offset:offset+1000]
                result=post(endpoint,token,{"symbol":target,"timeframe":tf,"bars":part})
                total += len(part)
                print(f"{target} {tf} {month}: {min(offset+len(part),len(bars))}/{len(bars)} · {result.get('ok',False)}",flush=True)
    print(f"Imported {total} candles for {target}",flush=True)

if __name__=="__main__": main()
