"""Deterministic French conjugation engine for the conjugation drill.

Regular groups follow the standard rules; irregular verbs carry explicit
present forms, future stems and past participles. Person order is
je, tu, il, nous, vous, ils (masculine defaults for agreement).
"""

PERSONS = ["je", "tu", "il", "nous", "vous", "ils"]
TENSES = [
    "present",
    "imparfait",
    "futur",
    "conditionnel",
    "passe_compose",
    "subjonctif",
    "imperatif",
    "plus_que_parfait",
    "futur_anterieur",
    "conditionnel_passe",
    "subjonctif_passe",
    "infinitif_passe",
    "passe_simple",
    "participe_present",
]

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
    if verb.get("group") == "re" and verb["infinitive"].endswith("e"):
        return verb["infinitive"][:-1]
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



# --- Reflexive verbs (pronoun + base conjugation; être auxiliary) ---
_add("lever", "er", aux="etre", reflexive=True,
     present=["lève", "lèves", "lève", "levons", "levez", "lèvent"])
_add("coucher", "er", aux="etre", reflexive=True)
_add("doucher", "er", aux="etre", reflexive=True)
_add("réveiller", "er", aux="etre", reflexive=True)
_add("promener", "er", aux="etre", reflexive=True,
     present=["promène", "promènes", "promène", "promenons", "promenez", "promènent"])
_add("habituer", "er", aux="etre", reflexive=True)
_add(
    "souvenir", "irreg", aux="etre", reflexive=True, past_participle="souvenu",
    future_stem="souviendr",
    present=["souviens", "souviens", "souvient", "souvenons", "souvenez", "souviennent"],
)

# Subjunctive stems (singular/plural) for irregulars whose ils-present stem
# does not derive the subjunctive. Default derivation: ils stem (sg) and
# nous stem (pl) — see _subjonctif.
SUBJ_FULL_OVERRIDES = {
    "être": ["sois", "sois", "soit", "soyons", "soyez", "soient"],
    "avoir": ["aie", "aies", "ait", "ayons", "ayez", "aient"],
}

SUBJ_STEMS = {
    "faire": ("fass", "fass"),
    "savoir": ("sach", "sach"),
    "pouvoir": ("puiss", "puiss"),
    "vouloir": ("veuill", "voul"),
    "aller": ("aill", "all"),
    "venir": ("vienn", "ven"),
    "devoir": ("doiv", "dev"),
    "boire": ("boiv", "buv"),
    "recevoir": ("reçoiv", "recev"),
    "prendre": ("prenn", "pren"),
    "mettre": ("mett", "mett"),
    "voir": ("voi", "voy"),
    "mourir": ("meur", "mour"),
    "souvenir": ("souvienn", "souvienn"),
}

# Passé simple full forms for irregulars (huit verbs use regular families).
PASSE_SIMPLE_IRREGULAR = {
    "être": ["fus", "fus", "fut", "fûmes", "fûtes", "furent"],
    "avoir": ["eus", "eus", "eut", "eûmes", "eûtes", "eurent"],
    "faire": ["fis", "fis", "fit", "fîmes", "fîtes", "firent"],
    "dire": ["dis", "dis", "dit", "dîmes", "dîtes", "dirent"],
    "pouvoir": ["pus", "pus", "put", "pûmes", "pûtes", "purent"],
    "vouloir": ["voulus", "voulus", "voulut", "voulûmes", "voulûtes", "voulurent"],
    "savoir": ["sus", "sus", "sut", "sûmes", "sûtes", "surent"],
    "venir": ["vins", "vins", "vint", "vînmes", "vîntes", "vinrent"],
    "voir": ["vis", "vis", "vit", "vîmes", "vîtes", "virent"],
    "prendre": ["pris", "pris", "prit", "prîmes", "prîtes", "prirent"],
    "mettre": ["mis", "mis", "mit", "mîmes", "mîtes", "mirent"],
    "boire": ["bus", "bus", "but", "bûmes", "bûtes", "burent"],
    "recevoir": ["reçus", "reçus", "reçut", "reçûmes", "reçûtes", "reçurent"],
    "mourir": ["mourus", "mourus", "mourut", "mourûmes", "mourûtes", "moururent"],
    "naître": ["naquis", "naquis", "naquit", "naquîmes", "naquîtes", "naquirent"],
    "devoir": ["dus", "dus", "dut", "dûmes", "dûtes", "durent"],
    "souvenir": ["souvins", "souvins", "souvint", "souvînmes", "souvîntes", "souvintent"],
}
PASSE_SIMPLE_ER_STEM = {"aller": "all"}

IMPERATIVE_OVERRIDES = {
    "être": {1: "sois", 3: "soyons", 4: "soyez"},
    "avoir": {1: "aie", 3: "ayons", 4: "ayez"},
    "savoir": {1: "sache", 3: "sachons", 4: "sachez"},
    "vouloir": {1: "veuille", 3: "veuillons", 4: "veuillez"},
    "aller": {1: "va"},
}

PARTICIPE_PRESENT_OVERRIDES = {"avoir": "ayant", "être": "étant", "savoir": "sachant"}


def _subjonctif(verb: dict, person: int) -> str:
    inf = verb["infinitive"]
    if inf in SUBJ_FULL_OVERRIDES:
        return SUBJ_FULL_OVERRIDES[inf][person]
    endings = ["e", "es", "e", "ions", "iez", "ent"]
    if inf in SUBJ_STEMS:
        sg, pl = SUBJ_STEMS[inf]
    else:
        ils = _present(verb, 5)
        sg = ils[:-3] if ils.endswith("ent") else ils
        nous = _present(verb, 3)
        pl = nous[:-3] if nous.endswith("ons") else nous
    stem = pl if person in (3, 4) else sg
    return stem + endings[person]


def _passe_simple(verb: dict, person: int) -> str:
    inf = verb["infinitive"]
    if inf in PASSE_SIMPLE_IRREGULAR:
        return PASSE_SIMPLE_IRREGULAR[inf][person]
    group = verb["group"]
    if inf in PASSE_SIMPLE_ER_STEM or group == "er" or inf == "aller":
        stem = PASSE_SIMPLE_ER_STEM.get(inf, inf[:-2])
        endings = ["ai", "as", "a", "âmes", "âtes", "èrent"]
        return stem + endings[person]
    stem = inf[:-2]
    endings = ["is", "is", "it", "îmes", "îtes", "irent"]
    return stem + endings[person]


def _imperatif(verb: dict, person: int) -> str:
    if person not in (1, 3, 4):
        raise ValueError("Impératif only exists for tu, nous and vous")
    overrides = IMPERATIVE_OVERRIDES.get(verb["infinitive"], {})
    if person in overrides:
        return overrides[person]
    form = _present(verb, person)
    if person == 1 and verb["group"] == "er" and form.endswith("es"):
        form = form[:-1]  # -er tu drops final -s (parles -> parle)
    return form


def _participe_present(verb: dict) -> str:
    inf = verb["infinitive"]
    if inf in PARTICIPE_PRESENT_OVERRIDES:
        return PARTICIPE_PRESENT_OVERRIDES[inf]
    return _imparfait_stem(verb) + "ant"


_REFLEXIVE_PRONOUNS = ["me", "te", "se", "nous", "vous", "se"]
_VOWELS = "aeiouàâéèêëîïoôùûh"


def _join_pronoun(pronoun: str, word: str) -> str:
    if pronoun in ("me", "te", "se") and word[:1].lower() in _VOWELS:
        return f"{pronoun[0]}'{word}"
    return f"{pronoun} {word}"


def _aux_form(aux: str, tense: str, person: int) -> str:
    endings = _IMPARFAIT_ENDINGS if tense == "imparfait" else _FUTUR_ENDINGS
    if tense == "present":
        return (_ETRE_AUX_PRESENT if aux == "etre" else _AVOIR_AUX_PRESENT)[person]
    if tense == "subjonctif":
        if aux == "etre":
            return ["sois", "sois", "soit", "soyons", "soyez", "soient"][person]
        return ["aie", "aies", "ait", "ayons", "ayez", "aient"][person]
    stem = "ét" if aux == "etre" else "av"
    if tense == "futur":
        stem = "ser" if aux == "etre" else "aur"
    return stem + endings[person]


_COMPOUND_AUX_TENSE = {
    "passe_compose": "present",
    "plus_que_parfait": "imparfait",
    "futur_anterieur": "futur",
    "conditionnel_passe": "conditionnel",
    "subjonctif_passe": "subjonctif",
}


def _compound(verb: dict, tense: str, person: int, negative: bool) -> str:
    aux_tense = _COMPOUND_AUX_TENSE[tense]
    aux = "etre" if verb.get("reflexive") else verb.get("aux", "avoir")
    participle = _past_participle(verb)
    if aux == "etre":
        participle = _agree_participle(participle, person)
    if aux_tense == "conditionnel":
        aux_form = ("ser" if aux == "etre" else "aur") + _IMPARFAIT_ENDINGS[person]
    else:
        aux_form = _aux_form(aux, aux_tense, person)
    if verb.get("reflexive"):
        pronoun = _REFLEXIVE_PRONOUNS[person]
        aux_form = _join_pronoun(pronoun, aux_form)
    if negative:
        return f"ne {aux_form} pas {participle}"
    return f"{aux_form} {participle}"


def conjugate(
    infinitive: str, tense: str, person: int, *, negative: bool = False
) -> str:
    """Return the conjugated form for verb × tense × person (0=je … 5=ils)."""
    verb = VERBS[infinitive]
    reflexive = bool(verb.get("reflexive"))

    if tense == "infinitif_passe":
        aux = "être" if (reflexive or verb.get("aux") == "etre") else "avoir"
        participle = _past_participle(verb)
        if negative:
            return f"ne pas {aux} {participle}"
        return f"{aux} {participle}"
    if tense == "participe_present":
        form = _participe_present(verb)
        return f"en ne {form} pas" if negative else f"en {form}"
    if tense in _COMPOUND_AUX_TENSE:
        return _compound(verb, tense, person, negative)

    if tense == "present":
        form = _present(verb, person)
    elif tense == "imparfait":
        form = _imparfait_stem(verb) + _IMPARFAIT_ENDINGS[person]
    elif tense == "futur":
        form = _future_stem(verb) + _FUTUR_ENDINGS[person]
    elif tense == "conditionnel":
        form = _future_stem(verb) + _IMPARFAIT_ENDINGS[person]
    elif tense == "subjonctif":
        form = _subjonctif(verb, person)
    elif tense == "imperatif":
        form = _imperatif(verb, person)
        if reflexive:
            tonic = {1: "toi", 3: "nous", 4: "vous"}[person]
            if negative:
                return f"ne {_join_pronoun(_REFLEXIVE_PRONOUNS[person], form)} pas"
            return f"{form}-{tonic}"
    elif tense == "passe_simple":
        form = _passe_simple(verb, person)
    else:
        raise ValueError(f"Unknown tense {tense}")

    if reflexive and tense != "imperatif":
        form = _join_pronoun(_REFLEXIVE_PRONOUNS[person], form)
    if negative:
        return f"ne {form} pas"
    return form
