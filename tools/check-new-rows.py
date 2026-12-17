#!/usr/bin/env python3
"""Check employee rows before they go into the Employees sheet.

Rule: a row without a mobile number must never be imported. First entry needs the
fingerprint number and the registered mobile together, so a person loaded without a
mobile cannot enter the app at all and has no way to get a code.

Usage:
  check-new-rows.py --csv new_rows.csv
  check-new-rows.py --live --admin-code CODE

--csv expects a header row containing fingerprint (or البصمة), name (الاسم) and
mobile (الموبايل). --live asks the deployed web app for the current sheet.

Exit code 0 when every row is loadable, 2 when some rows must be held back.
"""
import argparse, csv, json, os, re, sys, urllib.request

# The web app URL is not stored in the repo: it belongs to the live deployment and
# changes when a deployment is replaced. Pass it with --exec or set LEAVES_EXEC.
EXEC = None
COLS = {
    "fingerprint": ("fingerprint", "البصمة", "id"),
    "name": ("name", "الاسم"),
    "mobile": ("mobile", "الموبايل", "رقم الموبايل"),
}


def pick(row, key):
    for name in COLS[key]:
        for col, value in row.items():
            if col is not None and str(col).strip() == name:
                return str(value or "").strip()
    return ""


def digits(value):
    return re.sub(r"[^0-9]", "", str(value or ""))


def check(rows):
    ok, held = [], []
    for row in rows:
        finger = digits(pick(row, "fingerprint"))
        name = pick(row, "name")
        mobile = digits(pick(row, "mobile"))
        if not finger:
            continue
        if len(mobile) < 9:
            held.append((finger, name))
        else:
            ok.append((finger, name))
    return ok, held


def post(payload):
    body = json.dumps(payload).encode()
    req = urllib.request.Request(EXEC, data=body, headers={"Content-Type": "text/plain"})
    with urllib.request.urlopen(req) as res:
        return json.loads(res.read().decode())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv")
    ap.add_argument("--live", action="store_true")
    ap.add_argument("--admin-code")
    ap.add_argument("--exec", default=os.environ.get("LEAVES_EXEC", ""))
    args = ap.parse_args()

    global EXEC
    if not args.exec:
        sys.exit("pass --exec URL (or set LEAVES_EXEC) to the deployed web app")
    EXEC = args.exec

    if args.csv:
        with open(args.csv, encoding="utf-8-sig", newline="") as fh:
            rows = list(csv.DictReader(fh))
    elif args.live:
        if not args.admin_code:
            sys.exit("--live needs --admin-code")
        data = post({"action": "admin_list", "adminCode": args.admin_code})
        if data.get("status") != "ok":
            sys.exit("server refused the request: %s" % data.get("status"))
        rows = [{"البصمة": e.get("id"), "الاسم": e.get("name"), "الموبايل": e.get("mobile")}
                for e in data.get("employees", [])]
    else:
        sys.exit("pass --csv FILE or --live")

    ok, held = check(rows)
    print("loadable rows: %d" % len(ok))
    if held:
        print("held back, no mobile (do not import these):")
        for finger, name in held:
            print("  %s  %s" % (finger, name))
        return 2
    print("every row has a mobile")
    return 0


if __name__ == "__main__":
    sys.exit(main())
