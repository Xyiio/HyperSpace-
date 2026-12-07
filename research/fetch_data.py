"""Download OHLCV candles from the public Hyperliquid API into research/data/.
usage: python3 research/fetch_data.py [COIN,COIN,...]
Hyperliquid serves the most recent 5000 candles per interval."""
import json, os, sys, time, urllib.request

DEFAULT = ("BTC,ETH,SOL,XRP,DOGE,AVAX,LINK,BNB,HYPE,NEAR,ADA,AAVE,UNI,WLD,ENA,SUI,TAO,LTC,"
           "CRV,HBAR,FET,TRX,ONDO,BCH,ARB,XLM,kPEPE,ZEC,DOT,ATOM,OP,APT,INJ,TIA,SEI,LDO")
INTERVALS = {"5m": 5, "15m": 15, "1h": 60, "4h": 240, "1d": 1440}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")


def main():
    coins = (sys.argv[1] if len(sys.argv) > 1 else DEFAULT).split(",")
    os.makedirs(OUT, exist_ok=True)
    now = int(time.time() * 1000)
    for c in coins:
        for iv, mins in INTERVALS.items():
            body = json.dumps({"type": "candleSnapshot", "req": {"coin": c, "interval": iv,
                               "startTime": now - 5000 * mins * 60_000, "endTime": now}}).encode()
            req = urllib.request.Request("https://api.hyperliquid.xyz/info", data=body,
                                         headers={"Content-Type": "application/json"})
            d = json.load(urllib.request.urlopen(req, timeout=60))
            rows = ["t,o,h,l,c,v"] + [f'{k["t"]},{k["o"]},{k["h"]},{k["l"]},{k["c"]},{k["v"]}' for k in d]
            with open(os.path.join(OUT, f"{c}_{iv}.csv"), "w") as f:
                f.write("\n".join(rows))
            print(c, iv, len(d))
            time.sleep(0.3)


if __name__ == "__main__":
    main()
