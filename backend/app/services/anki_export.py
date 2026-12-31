"""Export flashcards as an Anki .apkg package (stdlib only).

Builds a legacy schema-v11 package: a zip holding `collection.anki2`
(SQLite) and an empty `media` map. Structure mirrors the reference
format Anki imports: one note model (Word/Translation/Example/Note),
one deck, one card per note.
"""

from __future__ import annotations

import hashlib
import html
import io
import json
import os
import re
import sqlite3
import tempfile
import time
import zipfile

MODEL_ID = 1607392319
DECK_ID = 2059400110
DECK_NAME = "FreeLingo::Vocabulary"
MODEL_NAME = "FreeLingo Vocabulary"

_DDL = [
    """
    CREATE TABLE col (
        id integer primary key, crt integer not null, mod integer not null,
        scm integer not null, ver integer not null, dty integer not null,
        usn integer not null, ls integer not null, conf text not null,
        models text not null, decks text not null, dconf text not null,
        tags text not null
    )
    """,
    """
    CREATE TABLE notes (
        id integer primary key, guid text not null, mid integer not null,
        mod integer not null, usn integer not null, tags text not null,
        flds text not null, sfld text not null, csum integer not null,
        flags integer not null, data text not null
    )
    """,
    """
    CREATE TABLE cards (
        id integer primary key, nid integer not null, did integer not null,
        ord integer not null, mod integer not null, usn integer not null,
        type integer not null, queue integer not null, due integer not null,
        ivl integer not null, factor integer not null, reps integer not null,
        lapses integer not null, left integer not null, odue integer not null,
        odid integer not null, flags integer not null, data text not null
    )
    """,
    """
    CREATE TABLE revlog (
        id integer primary key, cid integer not null, usn integer not null,
        ease integer not null, ivl integer not null, lastIvl integer not null,
        factor integer not null, time integer not null, type integer not null
    )
    """,
    """
    CREATE TABLE graves (
        usn integer not null, oid integer not null, type integer not null
    )
    """,
    "CREATE INDEX ix_notes_usn on notes (usn)",
    "CREATE INDEX ix_cards_usn on cards (usn)",
    "CREATE INDEX ix_revlog_usn on revlog (usn)",
    "CREATE INDEX ix_cards_nid on cards (nid)",
    "CREATE INDEX ix_cards_sched on cards (did, queue, due)",
    "CREATE INDEX ix_revlog_cid on revlog (cid)",
    "CREATE INDEX ix_notes_csum on notes (csum)",
]


def _field(name: str, order: int) -> dict:
    return {
        "name": name,
        "ord": order,
        "font": "Liberation Sans",
        "media": [],
        "rtl": False,
        "size": 20,
        "sticky": False,
    }


def _models_json(now_s: int) -> str:
    model = {
        "css": ".card{font-family:sans-serif;font-size:20px;text-align:center;}",
        "did": DECK_ID,
        "flds": [_field(name, i) for i, name in enumerate(
            ["Word", "Translation", "Example", "Note"]
        )],
        "id": str(MODEL_ID),
        "latexPost": "\\end{document}",
        "latexPre": (
            "\\documentclass[12pt]{article}\n"
            "\\special{papersize=3in,5in}\n"
            "\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n"
            "\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n"
            "\\begin{document}\n"
        ),
        "latexsvg": False,
        "mod": now_s,
        "name": MODEL_NAME,
        "req": [[0, "all", [0]]],
        "sortf": 0,
        "tags": [],
        "tmpls": [
            {
                "name": "Card",
                "qfmt": "{{Word}}",
                "afmt": "{{FrontSide}}<hr id=\"answer\">{{Translation}}"
                "<br>{{Example}}<br>{{Note}}",
                "ord": 0,
                "bafmt": "",
                "bqfmt": "",
                "bfont": "",
                "bsize": 0,
                "did": None,
            }
        ],
        "type": 0,
        "usn": -1,
        "vers": [],
    }
    return json.dumps({str(MODEL_ID): model}, ensure_ascii=False)


def _deck(name: str, deck_id: int, mod: int, usn: int = -1) -> dict:
    return {
        "collapsed": False,
        "conf": 1,
        "desc": "",
        "dyn": 0,
        "extendNew": 0,
        "extendRev": 50,
        "id": deck_id,
        "lrnToday": [0, 0],
        "mod": mod,
        "name": name,
        "newToday": [0, 0],
        "revToday": [0, 0],
        "timeToday": [0, 0],
        "usn": usn,
    }


def _guid(*fields: str) -> str:
    digest = hashlib.sha1("\x1f".join(fields).encode("utf-8")).digest()
    return hashlib.sha256(digest).hexdigest()[:10]


def _strip_html(text: str) -> str:
    return re.sub(r"<[^>]+>", "", text).strip()


def build_apkg(cards: list[dict]) -> bytes:
    """Build an .apkg from dicts with word/translation/example/note keys."""
    now_ms = int(time.time() * 1000)
    now_s = now_ms // 1000
    fd, path = tempfile.mkstemp(suffix=".anki2")
    os.close(fd)
    try:
        db = sqlite3.connect(path)
        try:
            for statement in _DDL:
                db.execute(statement)
            decks = {
                "1": _deck("Default", 1, 1425279151, usn=0),
                str(DECK_ID): _deck(DECK_NAME, DECK_ID, now_s),
            }
            dconf = {
                "1": {
                    "autoplay": True,
                    "id": 1,
                    "lapse": {
                        "delays": [10],
                        "leechAction": 0,
                        "leechFails": 8,
                        "minInt": 1,
                        "mult": 0,
                    },
                    "maxTaken": 60,
                    "mod": 0,
                    "name": "Default",
                    "new": {
                        "bury": True,
                        "delays": [1, 10],
                        "initialFactor": 2500,
                        "ints": [1, 4, 7],
                        "order": 1,
                        "perDay": 20,
                        "separate": True,
                    },
                    "replayq": True,
                    "rev": {
                        "bury": True,
                        "ease4": 1.3,
                        "fuzz": 0.05,
                        "ivlFct": 1,
                        "maxIvl": 36500,
                        "minSpace": 1,
                        "perDay": 100,
                    },
                    "timer": 0,
                    "usn": 0,
                }
            }
            conf = {"activeDecks": [1], "curDeck": 1, "curModel": str(MODEL_ID)}
            db.execute(
                "INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, ?)",
                (
                    now_s,
                    now_ms,
                    now_ms,
                    json.dumps(conf),
                    _models_json(now_s),
                    json.dumps(decks, ensure_ascii=False),
                    json.dumps(dconf),
                    "{}",
                ),
            )
            next_id = now_ms
            for card in cards:
                fields = [
                    html.escape(str(card.get("word") or "")),
                    html.escape(str(card.get("translation") or "")),
                    html.escape(str(card.get("example") or "")),
                    html.escape(str(card.get("note") or "")),
                ]
                sfld = _strip_html(fields[0])
                csum = int(hashlib.sha1(sfld.encode("utf-8")).hexdigest()[:8], 16)
                next_id += 1
                note_id = next_id
                db.execute(
                    "INSERT INTO notes VALUES (?, ?, ?, ?, -1, '  ', ?, ?, ?, 0, '')",
                    (
                        note_id,
                        _guid(*fields),
                        MODEL_ID,
                        now_s,
                        "\x1f".join(fields),
                        sfld,
                        csum,
                    ),
                )
                next_id += 1
                db.execute(
                    "INSERT INTO cards VALUES (?, ?, ?, 0, ?, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, '')",
                    (next_id, note_id, DECK_ID, now_s),
                )
            db.commit()
        finally:
            db.close()
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
            archive.write(path, "collection.anki2")
            archive.writestr("media", "{}")
        return buffer.getvalue()
    finally:
        os.unlink(path)
