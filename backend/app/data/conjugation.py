"""Deterministic French conjugation engine for the conjugation drill.

Regular groups follow the standard rules; irregular verbs carry explicit
present forms, future stems and past participles. Person order is
je, tu, il, nous, vous, ils (masculine defaults for agreement).
"""

PERSONS = ["je", "tu", "il", "nous", "vous", "ils"]
TENSES = ["present", "imparfait", "futur", "conditionnel", "passe_compose"]

# group: "er" | "ir" | "re" | "ouvrir" (er-like present, -ir future/participle)
# present_overrides: full 6 forms for irregular present stems.
# nous_override: special nous form (e.g. manger -> mangeons).
VERBS: dict[str, dict] = {}


def _add(infinitive, group, **kw):
    entry = {"infinitive": infinitive, "group": group}
    entry.update(kw)
    VERBS[infinitive] = entry


# --- Regular -ER verbs (stem = infinitive minus -er) ---
for _v in [
    "parler", "aimer", "travailler", "habiter", "regarder", "écouter",
    "jouer", "chercher", "arriver", "rester", "tomber", "monter",
    "entrer", "retourner", "danser", "manger", "commencer",
]:
    _add(_v, "er")
VERBS["manger"]["nous_override"] = "mangeons"
VERBS["commencer"]["nous_override"] = "commençons"
VERBS["manger"]["je_override"] = "mange"
for _v in ["arriver", "entrer", "retourner", "monter", "rester", "tomber"]:
    VERBS[_v]["aux"] = "etre"

# --- Regular -IR verbs (finir type) ---
for _v in ["finir", "choisir", "grandir", "réfléchir"]:
    _add(_v, "ir")

# --- -IR verbs with -ER-style present (ouvrir, partir, sortir) ---
_add("ouvrir", "ouvrir", past_participle="ouvert", aux="avoir")
_add("partir", "ouvrir", past_participle="parti", aux="etre")
_add("sortir", "ouvrir", past_participle="sorti", aux="etre")

# --- Regular -RE verbs (vendre type) ---
for _v in ["vendre", "attendre", "perdre", "répondre"]:
    _add(_v, "re")
_add("descendre", "re", past_participle="descendu", aux="etre")

# --- Irregulars: explicit present forms + future stem + participle ---
_add(
    "être", "irreg", aux="avoir", past_participle="été", future_stem="ser",
    present=["suis", "es", "est", "sommes", "êtes", "sont"],
    imparfait_stem="ét",
)
_add(
    "avoir", "irreg", aux="avoir", past_participle="eu", future_stem="aur",
    present=["ai", "as", "a", "avons", "avez", "ont"],
)
_add(
    "aller", "irreg", aux="etre", past_participle="allé", future_stem="ir",
    present=["vais", "vas", "va", "allons", "allez", "vont"],
)
_add(
    "faire", "irreg", aux="avoir", past_participle="fait", future_stem="fer",
    present=["fais", "fais", "fait", "faisons", "faites", "font"],
)
_add(
    "pouvoir", "irreg", aux="avoir", past_participle="pu", future_stem="pourr",
    present=["peux", "peux", "peut", "pouvons", "pouvez", "peuvent"],
)
_add(
    "vouloir", "irreg", aux="avoir", past_participle="voulu", future_stem="voudr",
    present=["veux", "veux", "veut", "voulons", "voulez", "veulent"],
)
_add(
    "devoir", "irreg", aux="avoir", past_participle="dû", future_stem="devr",
    present=["dois", "dois", "doit", "devons", "devez", "doivent"],
)
_add(
    "savoir", "irreg", aux="avoir", past_participle="su", future_stem="saur",
    present=["sais", "sais", "sait", "savons", "savez", "savent"],
)
_add(
    "venir", "irreg", aux="etre", past_participle="venu", future_stem="viendr",
    present=["viens", "viens", "vient", "venons", "venez", "viennent"],
)
_add(
    "voir", "irreg", aux="avoir", past_participle="vu", future_stem="verr",
    present=["vois", "vois", "voit", "voyons", "voyez", "voient"],
)
_add(
    "prendre", "irreg", aux="avoir", past_participle="pris", future_stem="prendr",
    present=["prends", "prends", "prend", "prenons", "prenez", "prennent"],
)
_add(
    "mettre", "irreg", aux="avoir", past_participle="mis", future_stem="mettr",
    present=["mets", "mets", "met", "mettons", "mettez", "mettent"],
)
_add(
    "dire", "irreg", aux="avoir", past_participle="dit", future_stem="dir",
    present=["dis", "dis", "dit", "disons", "dites", "disent"],
)
_add(
    "boire", "irreg", aux="avoir", past_participle="bu", future_stem="boir",
    present=["bois", "bois", "boit", "buvons", "buvez", "boivent"],
)
_add(
    "recevoir", "irreg", aux="avoir", past_participle="reçu", future_stem="recevr",
    present=["reçois", "reçois", "reçoit", "recevons", "recevez", "reçoivent"],
)
_add(
    "mourir", "irreg", aux="etre", past_participle="mort", future_stem="mourr",
    present=["meurs", "meurs", "meurt", "mourons", "mourez", "meurent"],
)
_add(
    "naître", "irreg", aux="etre", past_participle="né", future_stem="naîtr",
    present=["nais", "nais", "naît", "naissons", "naissez", "naissent"],
)

_ETRE_AUX_PRESENT = ["suis", "es", "est", "sommes", "êtes", "sont"]
_AVOIR_AUX_PRESENT = ["ai", "as", "a", "avons", "avez", "ont"]
_IMPARFAIT_ENDINGS = ["ais", "ais", "ait", "ions", "iez", "aient"]
_FUTUR_ENDINGS = ["ai", "as", "a", "ons", "ez", "ont"]


def _present(verb: dict, person: int) -> str:
    if verb.get("present"):
        return verb["present"][person]
    inf = verb["infinitive"]
    group = verb["group"]
    if group == "er":
        stem = inf[:-2]
        if person == 3 and verb.get("nous_override"):
            return verb["nous_override"]
        endings = ["e", "es", "e", "ons", "ez", "ent"]
        form = stem + endings[person]
        if person in (0, 2, 5) and verb.get("je_override") and person == 0:
            return verb["je_override"]
        # -ger verbs: mangeons covered by override; -cer: commençons override
        return form
    if group == "ir":
        stem = inf[:-2]
        endings = ["is", "is", "it", "issons", "issez", "issent"]
        return stem + endings[person]
    if group == "ouvrir":
        stem = inf[:-2]  # ouvr-, part-, sort-
        endings = ["e", "es", "e", "ons", "ez", "ent"]
        return stem + endings[person]
    if group == "re":
        stem = inf[:-2]
        endings = ["s", "s", "", "ons", "ez", "ent"]
        return stem + endings[person]
    raise ValueError(f"Unknown verb group {group}")


def _imparfait_stem(verb: dict) -> str:
    if verb.get("imparfait_stem"):
        return verb["imparfait_stem"]
    inf = verb["infinitive"]
    group = verb["group"]
    if group == "er":
        return inf[:-2]
    if group == "ir":
        return inf[:-2] + "iss"
    if group == "ouvrir":
        return inf[:-2]
    if group == "re":
        return inf[:-2]
    # irregulars: imparfait is regular from the nous present stem, except être
    present = verb.get("present") or []
    if len(present) == 6:
        nous = present[3]
        if nous.endswith("ons"):
            return nous[:-3]
    return inf[:-2]


def _future_stem(verb: dict) -> str:
    if verb.get("future_stem"):
        return verb["future_stem"]
    return verb["infinitive"]


def _past_participle(verb: dict) -> str:
    if verb.get("past_participle"):
        return verb["past_participle"]
    inf = verb["infinitive"]
    group = verb["group"]
    if group == "er":
        return inf[:-2] + "é"
    if group == "ir":
        return inf[:-2] + "i"
    if group == "re":
        return inf[:-2] + "u"
    if group == "ouvrir":
        return inf[:-2] + "ert"
    return inf


def _agree_participle(participle: str, person: int) -> str:
    """Masculine-default agreement for être + past participle (il/ils)."""
    if person == 2:  # il (masc. sg.): unchanged
        return participle
    if person == 5:  # ils (masc. pl.): +s unless already ending in s/x
        return participle if participle.endswith(("s", "x")) else participle + "s"
    return participle


def conjugate(infinitive: str, tense: str, person: int) -> str:
    """Return the conjugated form for verb × tense × person (0=je … 5=ils)."""
    verb = VERBS[infinitive]
    if tense == "present":
        return _present(verb, person)
    if tense == "imparfait":
        return _imparfait_stem(verb) + _IMPARFAIT_ENDINGS[person]
    if tense == "futur":
        return _future_stem(verb) + _FUTUR_ENDINGS[person]
    if tense == "conditionnel":
        return _future_stem(verb) + _IMPARFAIT_ENDINGS[person]
    if tense == "passe_compose":
        aux_forms = (
            _ETRE_AUX_PRESENT if verb.get("aux") == "etre" else _AVOIR_AUX_PRESENT
        )
        participle = _past_participle(verb)
        if verb.get("aux") == "etre":
            participle = _agree_participle(participle, person)
        return f"{aux_forms[person]} {participle}"
    raise ValueError(f"Unknown tense {tense}")
