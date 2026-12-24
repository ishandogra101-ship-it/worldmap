"""What a Wikidata record allows the map to say. Pure functions: no network, no names.

A date is always a pair (first possible year, last possible year). When records
disagree the pair widens. It is never settled by choosing. Years are counted as
people write them: 1 BCE is -1 and there is no year 0.
"""
import re

CLOSE = 3      # years; sources this near each other are shown as "about"
WIDE = 100     # years; wider than this and the record does not say when
OLDEST = 115   # years a person can be shown to have lived
LAST = 2024


def years(v):
    """[time, precision] -> (lo, hi), or None when it is vaguer than a century."""
    if not isinstance(v, list) or len(v) != 2 or not isinstance(v[0], str):
        return None
    m = re.match(r"^([+-])(\d+)", v[0])
    if not m or not int(m[2]):
        return None
    a, bce, p = int(m[2]), m[1] == "-", v[1]
    if p >= 9:
        lo = hi = a
    elif p == 8:
        lo, hi = max(a // 10 * 10, 1), a // 10 * 10 + 9
    elif p == 7:
        hi = -(-a // 100) * 100
        lo = hi - 99
    else:
        return None
    return (-hi, -lo) if bce else (lo, hi)


def gap(a, b):
    """Years from a to b, allowing for the missing year 0."""
    return b - a - (1 if a < 0 < b else 0)


def span_of(st):
    """What one statement says, using its own earliest and latest dates when it is vague."""
    got = years(st[0])
    q = st[3] if len(st) > 3 else {}
    lo = years(q["P1319"][0]) if q.get("P1319") else None
    hi = years(q["P1326"][0]) if q.get("P1326") else None
    if lo and hi and lo[0] <= hi[1]:
        return (lo[0], hi[1])
    return got


def date(claims, pid):
    """(state, lo, hi). States: ok, none (nothing recorded), unknown (recorded as not known), wide."""
    sts = claims.get(pid, [])
    if not sts:
        return ("none", None, None)
    widest = None
    # the preferred date first; if it is too vague to use, every other date on the record
    for group in ([s for s in sts if s[1]], sts, [s for s in sts if s[2]]):
        got = [g for g in map(span_of, group) if g]
        if not got:
            continue
        # a date vaguer than a century does not count where narrower ones are recorded
        narrow = [g for g in got if gap(*g) <= WIDE]
        got = narrow or got
        lo, hi = min(g[0] for g in got), max(g[1] for g in got)
        if gap(lo, hi) <= WIDE:
            return ("ok", lo, hi)
        widest = (lo, hi)
    return ("wide", *widest) if widest else ("unknown", None, None)


def how_sure(*pairs):
    d = max(gap(lo, hi) for lo, hi in pairs)
    return {} if d == 0 else {"approx": True} if d <= CLOSE else {"vague": True}


def certain(a, b):
    """The years that are inside the span whichever end of the vague dates is the true one:
    from the last possible start to the first possible end. Empty when there are none."""
    if a[0] == a[1] and b[0] == b[1]:
        return {}
    return {"sure": [a[1], b[0]] if gap(a[1], b[0]) >= 0 else []}


def life(c):
    """({startYear, endYear, ...}, None) or (None, reason)."""
    b, d = date(c, "P569"), date(c, "P570")
    if b[0] != "ok":
        return None, {"none": "no birth date", "unknown": "birth date not known", "wide": "birth date known only to within more than a century"}[b[0]]
    if d[0] == "none":
        if gap(b[1], b[2]) > 9:
            return None, "no death date, and birth not known to the decade"
        if gap(b[2], LAST) <= 100 and b[2] <= LAST:
            return dict(startYear=b[1], endYear=LAST, ongoing=True, **how_sure(b[1:]), **certain(b[1:], (LAST, LAST))), None
        return None, "no death date, and born too long ago to be alive"
    if d[0] != "ok":
        return None, "death date not known, or known only to within more than a century"
    if gap(b[1], d[2]) < 0 or gap(b[2], d[1]) > OLDEST:
        return None, "birth and death dates do not fit one life"
    sure = how_sure(b[1:], d[1:])
    if not sure.get("vague") and gap(b[1], d[2]) > OLDEST:
        return None, "birth and death dates do not fit one life"
    return dict(startYear=b[1], endYear=min(d[2], LAST), **sure, **certain(b[1:], [min(y, LAST) for y in d[1:]])), None


def lived(c, terms=()):
    """(born, died or still living, and how sure that is, None) for somebody shown by a reign, or ({}, reason).

    Each year is left out when the record does not give it. When the life cannot hold the
    reigns the same record gives, one of the two is wrong and nothing says which, so the
    life is left out.
    """
    b, d = date(c, "P569"), date(c, "P570")
    # known only as "20th century", a birth is too loose to say that somebody still lives
    alive = d[0] == "none" and b[0] == "ok" and gap(b[1], LAST) <= 100
    b, d = (x if x[0] == "ok" else None for x in (b, d))
    if not b and not d:
        return {}, "no birth or death date for a ruler"
    if b and d and (gap(b[1], d[2]) < 0 or gap(b[2], d[1]) > OLDEST):
        return {}, "a ruler's birth and death dates do not fit one life"
    if any(b and gap(b[1], t["endYear"]) < 0 or b and not t.get("vague") and gap(b[1], t["startYear"]) < -1 or d and not t.get("ongoing") and gap(t["startYear"], d[2]) < 0
           or d and not t.get("vague") and gap(t["endYear"], d[2]) < -1 for t in terms):
        return {}, "a ruler's life and reign do not fit each other"
    out = dict(**({"born": b[1]} if b else {}), **({"died": min(d[2], LAST)} if d and d[1] <= LAST else {}))
    if alive or d and d[1] > LAST:
        out["living"] = True
    sure = how_sure(*(x[1:] for x in (b, d) if x))
    if sure:
        out["lifeVague" if sure.get("vague") else "lifeApprox"] = True
    return out, None


def when(c):
    """When something happened. Start and end come before a single point in time."""
    a, b = date(c, "P580"), date(c, "P582")
    if a[0] == "none":
        a = date(c, "P571")
        b = b if b[0] != "none" else date(c, "P576")
    if a[0] == "ok" and b[0] == "ok" and gap(a[1], b[2]) >= 0:
        return dict(startYear=a[1], endYear=b[2], **how_sure(a[1:], b[1:])), None
    # a start and no end: the point in time beside it is seldom an end, so it is not taken for one
    # (unless it is earlier: a treaty is signed in one year and in force from another)
    p = date(c, "P585")
    signed = p[0] == "ok" and p[1] == p[2] and a[0] == "ok" and p[2] < a[1]
    began = a[0] == "ok" and b[0] == "none" and "P580" in c and not signed
    for pid in () if began else ("P585", "P619", "P575"):
        p = date(c, pid)
        if p[0] == "ok":
            sure = how_sure(p[1:])
            return dict(startYear=p[1], endYear=p[2], **sure), None
    if a[0] == "ok":
        if b[0] == "none":     # shown in the year it began, and the panel says the end is not recorded
            return dict(startYear=a[1], endYear=a[2], open=True, **how_sure(a[1:])), None
        return None, "a start, but the end is recorded as not known"
    return None, "no date" if a[0] == "none" else "date not known, or known only to within more than a century"


def capitals_in(c, year):
    """The capital in that year, as a list. Dated statements decide; today's favourite does not.
    Several come back only when the record names several and dates none of them."""
    dated, plain = [], []
    for st in c.get("P36", []):
        q = st[3] if len(st) > 3 else {}
        a = years(q["P580"][0]) if q.get("P580") else None
        b = years(q["P582"][0]) if q.get("P582") else None
        if not re.match(r"^Q\d+$", str(st[0])):
            continue
        if a or b:
            if (not a or a[0] <= year) and (not b or b[1] >= year):
                dated.append((a[0] if a else -99999, st[0]))
        elif not (q.get("P580") or q.get("P582")):
            plain.append(st[0])
    if dated:
        return [max(dated)[1]]     # in the year of a move, the new one
    return list(dict.fromkeys(plain))


def dated_capital(c, q):
    return any(st[0] == q and len(st) > 3 and (st[3].get("P580") or st[3].get("P582")) for st in c.get("P36", []))


def existed(c, year):
    """False only when the record's own dates put the state outside that year."""
    a = [y for y in (years(s[0]) for s in c.get("P571", [])) if y]
    b = [y for y in (years(s[0]) for s in c.get("P576", [])) if y]
    return not (a and min(y[0] for y in a) > year or b and max(y[1] for y in b) < year)
