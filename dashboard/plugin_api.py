"""Whale widget backend — DeepSeek balance, balance-diff ledger, peak/valley clock.

Routes mount under /api/plugins/whale-widget/:
    GET /balance   -> { ok, currency, total, granted, topped_up, today, history, peak }

The tracking rules are ported from MeteorNOX/DeepSeek-Balance-Whale-Widget:
balance drops are counted as spend for the Beijing day, balance rises are kept
separately as credits (never cancelling spend), a new day starts a fresh
baseline, and a currency switch only resets the baseline.
"""
from __future__ import annotations

import json
import os
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter

router = APIRouter()

BALANCE_URL = "https://api.deepseek.com/user/balance"
CACHE_TTL_S = 25.0
TIMEOUT_S = 20.0
BJT = timezone(timedelta(hours=8))
PARTIAL_GAP_MS = 10 * 60 * 1000
KEEP_DAYS = 60

# ---- peak / valley pricing window (Beijing time) ---------------------------
# Peak: Mon-Fri (not a public holiday) 09:00-12:00 and 14:00-18:00.
# Weekend valley from 2026-08-23; statutory holidays (and swapped-in weekend
# workdays) are valley all day from 2026-09-19.
PEAK_HOURS = ((9, 12), (14, 18))
WEEKEND_VALLEY_FROM = datetime(2026, 8, 23, tzinfo=BJT).timestamp()
HOLIDAY_VALLEY_FROM = datetime(2026, 9, 19, tzinfo=BJT).timestamp()
HOLIDAYS = {
    # 2026
    "2026-01-01", "2026-01-02", "2026-01-03",
    "2026-02-15", "2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19",
    "2026-02-20", "2026-02-21", "2026-02-22", "2026-02-23",
    "2026-04-04", "2026-04-05", "2026-04-06",
    "2026-05-01", "2026-05-02", "2026-05-03", "2026-05-04", "2026-05-05",
    "2026-06-19", "2026-06-20", "2026-06-21",
    "2026-09-25", "2026-09-26", "2026-09-27",
    "2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04",
    "2026-10-05", "2026-10-06", "2026-10-07",
    # 2027
    "2027-01-01", "2027-01-02", "2027-01-03",
    "2027-02-05", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09",
    "2027-02-10", "2027-02-11", "2027-02-12", "2027-02-13",
    "2027-04-03", "2027-04-04", "2027-04-05",
    "2027-05-01", "2027-05-02", "2027-05-03", "2027-05-04", "2027-05-05",
    "2027-06-09",
    "2027-09-15",
    "2027-10-01", "2027-10-02", "2027-10-03", "2027-10-04",
    "2027-10-05", "2027-10-06", "2027-10-07",
}

_LOCK = threading.Lock()
_CACHE: dict[str, Any] = {"at": 0.0, "payload": None}


# ---- paths -----------------------------------------------------------------
def _hermes_home() -> Path:
    env = os.environ.get("HERMES_HOME")
    if env:
        return Path(env)
    local = os.environ.get("LOCALAPPDATA")
    if local and (Path(local) / "hermes").is_dir():
        return Path(local) / "hermes"
    return Path.home() / ".hermes"


def _ledger_path() -> Path:
    d = _hermes_home() / "whale-widget"
    d.mkdir(parents=True, exist_ok=True)
    return d / "ledger.json"


def _api_key() -> str:
    key = (os.environ.get("DEEPSEEK_API_KEY") or "").strip()
    if key:
        return key
    env_file = _hermes_home() / ".env"
    try:
        for line in env_file.read_text(encoding="utf-8", errors="replace").splitlines():
            line = line.strip()
            if line.startswith("DEEPSEEK_API_KEY"):
                _, _, val = line.partition("=")
                return val.strip().strip('"').strip("'")
    except OSError:
        pass
    return ""


# ---- ledger ----------------------------------------------------------------
def _load_ledger() -> dict[str, Any]:
    try:
        data = json.loads(_ledger_path().read_text(encoding="utf-8"))
        if isinstance(data, dict):
            data.setdefault("days", {})
            return data
    except (OSError, ValueError):
        pass
    return {"days": {}}


def _save_ledger(led: dict[str, Any]) -> None:
    path = _ledger_path()
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(led, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, path)


def _bj_day(ms: float) -> str:
    return datetime.fromtimestamp(ms / 1000.0, BJT).date().isoformat()


def _record(balance: float, currency: str, now_ms: int) -> dict[str, Any]:
    led = _load_ledger()
    days = led.setdefault("days", {})
    day = _bj_day(now_ms)
    row = days.get(day)
    if not isinstance(row, dict):
        row = {"debit": 0.0, "credit": 0.0, "firstAt": now_ms, "lastAt": now_ms}
        days[day] = row
    prev_balance = led.get("lastBalance")
    prev_currency = led.get("lastCurrency")
    prev_at = led.get("lastAt")
    # Only diff within the same Beijing day and the same currency.
    if isinstance(prev_balance, (int, float)) and prev_currency == currency \
            and isinstance(prev_at, (int, float)) and _bj_day(prev_at) == day:
        delta = round(float(prev_balance) - float(balance), 8)
        if delta > 0:
            row["debit"] = round(float(row.get("debit", 0.0)) + delta, 8)
        elif delta < 0:
            row["credit"] = round(float(row.get("credit", 0.0)) - delta, 8)
    row["firstAt"] = int(row.get("firstAt") or now_ms)
    row["lastAt"] = now_ms
    led["lastBalance"] = float(balance)
    led["lastCurrency"] = currency
    led["lastAt"] = now_ms
    keep = sorted(days)[-KEEP_DAYS:]
    led["days"] = {k: days[k] for k in keep}
    _save_ledger(led)
    return led


def _today_summary(led: dict[str, Any], now_ms: int) -> dict[str, Any]:
    day = _bj_day(now_ms)
    row = (led.get("days") or {}).get(day) or {}
    first = row.get("firstAt")
    last = row.get("lastAt")
    day_start = datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=BJT).timestamp() * 1000.0
    leading_gap = (float(first) - day_start) if isinstance(first, (int, float)) else None
    partial = leading_gap is None or leading_gap > PARTIAL_GAP_MS
    return {
        "day": day,
        "spent": round(float(row.get("debit", 0.0)), 8),
        "credits": round(float(row.get("credit", 0.0)), 8),
        "first_at": int(first) if isinstance(first, (int, float)) else None,
        "last_at": int(last) if isinstance(last, (int, float)) else None,
        "partial": bool(partial),
    }


def _history(led: dict[str, Any], now_ms: int, days: int = 7) -> list[dict[str, Any]]:
    rows = led.get("days") or {}
    out = []
    for day in sorted(rows)[-days:]:
        row = rows[day] or {}
        out.append({"day": day, "spent": round(float(row.get("debit", 0.0)), 8)})
    return out


# ---- peak / valley ---------------------------------------------------------
def is_peak(ts: float) -> bool:
    dt = datetime.fromtimestamp(ts, BJT)
    if ts >= WEEKEND_VALLEY_FROM and dt.weekday() >= 5:
        return False
    if ts >= HOLIDAY_VALLEY_FROM and dt.date().isoformat() in HOLIDAYS:
        return False
    h = dt.hour
    return any(a <= h < b for a, b in PEAK_HOURS)


def peak_state(now_s: float) -> dict[str, Any]:
    cur = is_peak(now_s)
    today = datetime.fromtimestamp(now_s, BJT).date()
    nxt = None
    for offset in range(0, 21):
        d = today + timedelta(days=offset)
        for hh in (0, 9, 12, 14, 18):
            ts = datetime(d.year, d.month, d.day, hh, tzinfo=BJT).timestamp()
            if ts <= now_s:
                continue
            if is_peak(ts + 1) != cur:
                nxt = ts
                break
        if nxt is not None:
            break
    return {
        "is_peak": cur,
        "label": "高峰时段" if cur else "空闲时段",
        "next_change_at": int(nxt * 1000) if nxt is not None else None,
        "next_is_peak": (not cur) if nxt is not None else None,
    }


# ---- balance fetch ---------------------------------------------------------
class _Transient(Exception):
    pass


def _pick_balance(infos: Any) -> dict[str, Any] | None:
    if not isinstance(infos, list) or not infos:
        return None
    items = [i for i in infos if isinstance(i, dict)]

    def num(item: dict[str, Any], key: str) -> float:
        try:
            return float(item.get(key))
        except (TypeError, ValueError):
            return 0.0

    for item in items:  # CNY with a positive balance first
        if str(item.get("currency", "")).upper() == "CNY" and num(item, "total_balance") > 0:
            return item
    for item in items:  # then any non-zero entry
        if num(item, "total_balance") > 0:
            return item
    for item in items:  # then the CNY entry
        if str(item.get("currency", "")).upper() == "CNY":
            return item
    return items[0]


def _fetch_balance(key: str) -> dict[str, Any]:
    req = urllib.request.Request(
        BALANCE_URL,
        headers={"Authorization": f"Bearer {key}", "Accept": "application/json"},
    )
    last_exc: Exception | None = None
    for attempt in (0, 1):
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_S) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
            picked = _pick_balance(data.get("balance_infos"))
            if picked is None:
                raise ValueError("余额接口未返回 balance_infos")
            return {
                "currency": str(picked.get("currency") or "CNY"),
                "total": float(picked.get("total_balance") or 0.0),
                "granted": float(picked.get("granted_balance") or 0.0),
                "topped_up": float(picked.get("topped_up_balance") or 0.0),
            }
        except urllib.error.HTTPError as exc:
            detail = ""
            try:
                detail = exc.read().decode("utf-8", errors="replace")[:200]
            except Exception:
                pass
            if exc.code in (401, 403):
                raise PermissionError("DEEPSEEK_API_KEY 无效或无权限") from exc
            if exc.code >= 500 and attempt == 0:
                last_exc = exc
                time.sleep(0.5)
                continue
            raise RuntimeError(f"余额接口 HTTP {exc.code} {detail}".strip()) from exc
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            last_exc = exc
            if attempt == 0:
                time.sleep(0.5)
                continue
            raise _Transient(str(exc)) from exc
    raise _Transient(str(last_exc))


def _balance_payload() -> dict[str, Any]:
    now_ms = int(time.time() * 1000)
    peak = peak_state(now_ms / 1000.0)
    with _LOCK:
        cached = _CACHE.get("payload")
        if cached and (time.time() - float(_CACHE.get("at") or 0)) < CACHE_TTL_S:
            payload = dict(cached)
            payload["peak"] = peak
            return payload
        key = _api_key()
        if not key:
            return {"ok": False, "code": "no_key", "error": "未找到 DEEPSEEK_API_KEY", "peak": peak}
        try:
            info = _fetch_balance(key)
        except PermissionError as exc:
            return {"ok": False, "code": "auth", "error": str(exc), "peak": peak}
        except _Transient as exc:
            if isinstance(cached, dict) and cached.get("ok"):
                payload = dict(cached)
                payload["stale"] = True
                payload["peak"] = peak
                return payload
            return {"ok": False, "code": "network", "error": f"网络错误：{exc}", "peak": peak}
        except Exception as exc:  # noqa: BLE001 - the widget must always get JSON
            return {"ok": False, "code": "error", "error": str(exc), "peak": peak}
        led = _record(info["total"], info["currency"], now_ms)
        payload = {
            "ok": True,
            "currency": info["currency"],
            "total": info["total"],
            "granted": info["granted"],
            "topped_up": info["topped_up"],
            "updated_at": now_ms,
            "today": _today_summary(led, now_ms),
            "history": _history(led, now_ms),
            "peak": peak,
        }
        _CACHE["at"] = time.time()
        _CACHE["payload"] = payload
        return payload


@router.post("/reconcile")
async def reconcile(body: dict[str, Any]) -> dict[str, Any]:
    """Manually correct today's observed spend (小鲸鱼记账 → 余额校正)."""
    try:
        spent = float(body.get("spent"))
    except (TypeError, ValueError):
        return {"ok": False, "error": "金额无效"}
    if not (0.0 <= spent <= 1_000_000.0):
        return {"ok": False, "error": "金额超出范围"}
    now_ms = int(time.time() * 1000)
    with _LOCK:
        led = _load_ledger()
        day = _bj_day(now_ms)
        row = led.setdefault("days", {}).setdefault(
            day, {"debit": 0.0, "credit": 0.0, "firstAt": now_ms, "lastAt": now_ms}
        )
        row["debit"] = round(spent, 8)
        row["correctedAt"] = now_ms
        row["lastAt"] = now_ms
        led["lastAt"] = now_ms
        _save_ledger(led)
        today = _today_summary(led, now_ms)
        if isinstance(_CACHE.get("payload"), dict):
            _CACHE["payload"]["today"] = today
    return {"ok": True, "today": today}


@router.get("/balance")
async def balance() -> dict[str, Any]:
    try:
        return _balance_payload()
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "code": "error", "error": str(exc), "peak": peak_state(time.time())}
