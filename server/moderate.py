#!/usr/bin/env python3
"""Look after the lantern words.

    python3 moderate.py list [n]      newest last
    python3 moderate.py delete <id>   remove one line
"""
import os
import sqlite3
import sys
import time

DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "words.db")


def main():
    args = sys.argv[1:]
    con = sqlite3.connect(DB)
    if args and args[0] == "list":
        n = int(args[1]) if len(args) > 1 else 50
        rows = con.execute(
            "SELECT id, created_at, text FROM words ORDER BY id DESC LIMIT ?", (n,)
        ).fetchall()[::-1]
        for wid, ts, text in rows:
            print(f"{wid:5d}  {time.strftime('%Y-%m-%d %H:%M', time.localtime(ts))}  {text}")
        print(f"({len(rows)} shown, {con.execute('SELECT COUNT(*) FROM words').fetchone()[0]} total)")
    elif args and args[0] == "delete" and len(args) == 2:
        cur = con.execute("DELETE FROM words WHERE id=?", (int(args[1]),))
        con.commit()
        print("deleted" if cur.rowcount else "no such id")
    else:
        print(__doc__.strip())


if __name__ == "__main__":
    main()
