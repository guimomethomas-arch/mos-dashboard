"""fetch_yahoo.py — télécharge les cours Yahoo Finance avec la bibliothèque yfinance.

Yahoo bloque souvent les requêtes directes venant des serveurs de GitHub Actions (HTTP 429) ;
yfinance se présente comme un navigateur et passe généralement. Les cours sont écrits dans
YAHOO_CACHE (par défaut .cache/yahoo), puis relus par scripts/update.mjs qui fait tous les contrôles.
Ce script n'échoue jamais : un ticker manquant est simplement absent du cache.
"""
import json, math, os, re, sys, time

import yfinance as yf

cfg = json.load(open(sys.argv[1]))
out_dir = os.environ.get("YAHOO_CACHE", ".cache/yahoo")
os.makedirs(out_dir, exist_ok=True)
safe = lambda s: re.sub(r"[^A-Za-z0-9._-]", "_", s)


def fetch(sym, **kw):
    last = None
    for attempt in range(3):
        try:
            t = yf.Ticker(sym)
            df = t.history(interval="1d", auto_adjust=False, actions=False, raise_errors=True, **kw)
            rows = []
            for ts, r in df.iterrows():
                c = float(r["Close"])
                if not math.isfinite(c) or c <= 0:
                    continue
                h, l = float(r["High"]), float(r["Low"])
                a = float(r["Adj Close"]) if "Adj Close" in df.columns else c
                rows.append([ts.strftime("%Y-%m-%d"), c,
                             h if math.isfinite(h) and h > 0 else c,
                             l if math.isfinite(l) and l > 0 else c,
                             a if math.isfinite(a) and a > 0 else c])
            if not rows:
                raise ValueError("aucune séance")
            meta = getattr(t, "history_metadata", None) or {}
            return {"symbol": sym, "currency": meta.get("currency"), "name": meta.get("shortName") or meta.get("longName"), "rows": rows}
        except Exception as e:  # noqa: BLE001 — on réessaie puis on abandonne ce ticker
            last = e
            time.sleep(4 * (attempt + 1))
    raise last


ok = 0
jobs = [(s, {"start": cfg["start"]}) for s in cfg["full"]] + [(s, {"period": "1mo"}) for s in cfg["short"]]
for sym, kw in jobs:
    try:
        data = fetch(sym, **kw)
        json.dump(data, open(os.path.join(out_dir, safe(sym) + ".json"), "w"))
        ok += 1
        print(f"  {sym:<10} ✓ {len(data['rows'])} séances, dernière {data['rows'][-1][0]}")
    except Exception as e:  # noqa: BLE001
        print(f"  {sym:<10} ✗ {type(e).__name__}: {str(e)[:160]}")
    time.sleep(0.5)
print(f"yfinance : {ok}/{len(jobs)} tickers téléchargés")
