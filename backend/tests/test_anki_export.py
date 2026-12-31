import io
import sqlite3
import zipfile

from app.services.anki_export import DECK_NAME, MODEL_ID, build_apkg


def _open(apkg: bytes) -> sqlite3.Connection:
    archive = zipfile.ZipFile(io.BytesIO(apkg))
    assert archive.namelist() == ["collection.anki2", "media"]
    assert archive.read("media") == b"{}"
    db = sqlite3.connect(":memory:")
    db.deserialize(archive.read("collection.anki2"))
    return db


def test_build_apkg_contains_notes_and_cards() -> None:
    db = _open(
        build_apkg(
            [
                {
                    "word": "bonjour",
                    "translation": "hello",
                    "example": "Bonjour tout le monde.",
                    "note": "greeting",
                },
                {
                    "word": "allée",
                    "translation": "gone (fem.)",
                    "example": "Elle est allée à l'hôtel.",
                    "note": "être agreement",
                },
            ]
        )
    )

    assert db.execute("select count(*) from notes").fetchone()[0] == 2
    assert db.execute("select count(*) from cards").fetchone()[0] == 2
    flds = db.execute("select flds from notes order by id limit 1").fetchone()[0]
    assert flds.split("\x1f") == [
        "bonjour",
        "hello",
        "Bonjour tout le monde.",
        "greeting",
    ]
    assert db.execute("select distinct mid from notes").fetchone()[0] == MODEL_ID
    decks = db.execute("select decks from col").fetchone()[0]
    assert DECK_NAME in decks
    assert db.execute("pragma integrity_check").fetchone()[0] == "ok"
