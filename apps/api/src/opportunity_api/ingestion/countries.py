"""ISO 3166-1 alpha-2 country codes and their common English names.

schema.org lets ``addressCountry`` hold a two-letter ISO code. C3 reads place
names, and after a comma it would take "DE" or "CA" for a US state, so career
pages expand structured codes before C3 sees them. The names use the spelling
C3's scope vocabulary already knows ("United Kingdom", "Netherlands", "Turkey").
Territories outside Europe carry no European country word in their name, so C3
never mistakes them for Europe.
"""

import re
from urllib.parse import urlsplit

ISO_COUNTRY_NAMES = {
    "AD": "Andorra", "AE": "United Arab Emirates", "AF": "Afghanistan",
    "AG": "Antigua and Barbuda", "AI": "Anguilla", "AL": "Albania", "AM": "Armenia",
    "AO": "Angola", "AQ": "Antarctica", "AR": "Argentina", "AS": "American Samoa",
    "AT": "Austria", "AU": "Australia", "AW": "Aruba", "AX": "Åland Islands",
    "AZ": "Azerbaijan", "BA": "Bosnia and Herzegovina", "BB": "Barbados",
    "BD": "Bangladesh", "BE": "Belgium", "BF": "Burkina Faso", "BG": "Bulgaria",
    "BH": "Bahrain", "BI": "Burundi", "BJ": "Benin", "BL": "Saint Barthélemy",
    "BM": "Bermuda", "BN": "Brunei", "BO": "Bolivia",
    "BQ": "Bonaire, Sint Eustatius and Saba", "BR": "Brazil", "BS": "Bahamas",
    "BT": "Bhutan", "BV": "Bouvet Island", "BW": "Botswana", "BY": "Belarus",
    "BZ": "Belize", "CA": "Canada", "CC": "Cocos (Keeling) Islands",
    "CD": "Democratic Republic of the Congo", "CF": "Central African Republic",
    "CG": "Republic of the Congo", "CH": "Switzerland", "CI": "Côte d'Ivoire",
    "CK": "Cook Islands", "CL": "Chile", "CM": "Cameroon", "CN": "China",
    "CO": "Colombia", "CR": "Costa Rica", "CU": "Cuba", "CV": "Cabo Verde",
    "CW": "Curaçao", "CX": "Christmas Island", "CY": "Cyprus", "CZ": "Czechia",
    "DE": "Germany", "DJ": "Djibouti", "DK": "Denmark", "DM": "Dominica",
    "DO": "Dominican Republic", "DZ": "Algeria", "EC": "Ecuador", "EE": "Estonia",
    "EG": "Egypt", "EH": "Western Sahara", "ER": "Eritrea", "ES": "Spain",
    "ET": "Ethiopia", "FI": "Finland", "FJ": "Fiji", "FK": "Falkland Islands",
    "FM": "Micronesia", "FO": "Faroe Islands", "FR": "France", "GA": "Gabon",
    "GB": "United Kingdom", "GD": "Grenada", "GE": "Georgia", "GF": "French Guiana",
    "GG": "Guernsey", "GH": "Ghana", "GI": "Gibraltar", "GL": "Greenland",
    "GM": "Gambia", "GN": "Guinea", "GP": "Guadeloupe", "GQ": "Equatorial Guinea",
    "GR": "Greece", "GS": "South Georgia and the South Sandwich Islands",
    "GT": "Guatemala", "GU": "Guam", "GW": "Guinea-Bissau", "GY": "Guyana",
    "HK": "Hong Kong", "HM": "Heard Island and McDonald Islands", "HN": "Honduras",
    "HR": "Croatia", "HT": "Haiti", "HU": "Hungary", "ID": "Indonesia",
    "IE": "Ireland", "IL": "Israel", "IM": "Isle of Man", "IN": "India",
    "IO": "British Indian Ocean Territory", "IQ": "Iraq", "IR": "Iran",
    "IS": "Iceland", "IT": "Italy", "JE": "Jersey", "JM": "Jamaica", "JO": "Jordan",
    "JP": "Japan", "KE": "Kenya", "KG": "Kyrgyzstan", "KH": "Cambodia",
    "KI": "Kiribati", "KM": "Comoros", "KN": "Saint Kitts and Nevis",
    "KP": "North Korea", "KR": "South Korea", "KW": "Kuwait", "KY": "Cayman Islands",
    "KZ": "Kazakhstan", "LA": "Laos", "LB": "Lebanon", "LC": "Saint Lucia",
    "LI": "Liechtenstein", "LK": "Sri Lanka", "LR": "Liberia", "LS": "Lesotho",
    "LT": "Lithuania", "LU": "Luxembourg", "LV": "Latvia", "LY": "Libya",
    "MA": "Morocco", "MC": "Monaco", "MD": "Moldova", "ME": "Montenegro",
    "MF": "Saint Martin", "MG": "Madagascar", "MH": "Marshall Islands",
    "MK": "North Macedonia", "ML": "Mali", "MM": "Myanmar", "MN": "Mongolia",
    "MO": "Macao", "MP": "Northern Mariana Islands", "MQ": "Martinique",
    "MR": "Mauritania", "MS": "Montserrat", "MT": "Malta", "MU": "Mauritius",
    "MV": "Maldives", "MW": "Malawi", "MX": "Mexico", "MY": "Malaysia",
    "MZ": "Mozambique", "NA": "Namibia", "NC": "New Caledonia", "NE": "Niger",
    "NF": "Norfolk Island", "NG": "Nigeria", "NI": "Nicaragua", "NL": "Netherlands",
    "NO": "Norway", "NP": "Nepal", "NR": "Nauru", "NU": "Niue", "NZ": "New Zealand",
    "OM": "Oman", "PA": "Panama", "PE": "Peru", "PF": "French Polynesia",
    "PG": "Papua New Guinea", "PH": "Philippines", "PK": "Pakistan", "PL": "Poland",
    "PM": "Saint Pierre and Miquelon", "PN": "Pitcairn", "PR": "Puerto Rico",
    "PS": "Palestine", "PT": "Portugal", "PW": "Palau", "PY": "Paraguay",
    "QA": "Qatar", "RE": "Réunion", "RO": "Romania", "RS": "Serbia", "RU": "Russia",
    "RW": "Rwanda", "SA": "Saudi Arabia", "SB": "Solomon Islands", "SC": "Seychelles",
    "SD": "Sudan", "SE": "Sweden", "SG": "Singapore", "SH": "Saint Helena",
    "SI": "Slovenia", "SJ": "Svalbard and Jan Mayen", "SK": "Slovakia",
    "SL": "Sierra Leone", "SM": "San Marino", "SN": "Senegal", "SO": "Somalia",
    "SR": "Suriname", "SS": "South Sudan", "ST": "Sao Tome and Principe",
    "SV": "El Salvador", "SX": "Sint Maarten", "SY": "Syria", "SZ": "Eswatini",
    "TC": "Turks and Caicos Islands", "TD": "Chad", "TF": "French Southern Territories",
    "TG": "Togo", "TH": "Thailand", "TJ": "Tajikistan", "TK": "Tokelau",
    "TL": "Timor-Leste", "TM": "Turkmenistan", "TN": "Tunisia", "TO": "Tonga",
    "TR": "Turkey", "TT": "Trinidad and Tobago", "TV": "Tuvalu", "TW": "Taiwan",
    "TZ": "Tanzania", "UA": "Ukraine", "UG": "Uganda",
    "UM": "United States Minor Outlying Islands", "US": "United States",
    "UY": "Uruguay", "UZ": "Uzbekistan", "VA": "Vatican City",
    "VC": "Saint Vincent and the Grenadines", "VE": "Venezuela",
    "VG": "British Virgin Islands", "VI": "U.S. Virgin Islands", "VN": "Vietnam",
    "VU": "Vanuatu", "WF": "Wallis and Futuna", "WS": "Samoa", "YE": "Yemen",
    "YT": "Mayotte", "ZA": "South Africa", "ZM": "Zambia", "ZW": "Zimbabwe",
}  # fmt: skip

_ALPHA_2 = re.compile(r"[A-Z]{2}")


def country_name(value: str) -> str:
    """Expand an ISO alpha-2 code; return anything else unchanged, never guessed."""
    code = value.strip()
    if _ALPHA_2.fullmatch(code) and code in ISO_COUNTRY_NAMES:
        return ISO_COUNTRY_NAMES[code]
    return value


# D1: one country code, city and remote flag per posting, read from the location text.
# Local and alternative spellings seen in the launch data review map to one ISO code.
COUNTRY_ALIASES = {
    **{name.casefold(): code for code, name in ISO_COUNTRY_NAMES.items()},
    "deutschland": "DE", "nederland": "NL", "the netherlands": "NL", "holland": "NL",
    "frankrijk": "FR", "frankreich": "FR", "uk": "GB", "england": "GB", "scotland": "GB",
    "wales": "GB", "northern ireland": "GB", "great britain": "GB", "britain": "GB",
    "schweiz": "CH", "suisse": "CH", "svizzera": "CH", "österreich": "AT", "oesterreich": "AT",
    "españa": "ES", "espana": "ES", "italia": "IT", "polska": "PL", "românia": "RO",
    "sverige": "SE", "danmark": "DK", "norge": "NO", "suomi": "FI", "belgië": "BE",
    "belgique": "BE", "czech republic": "CZ", "éire": "IE", "usa": "US",
    "united states of america": "US",
    # Regions that stand in for the country ("Barleben, Saxony-Anhalt").
    "bavaria": "DE", "bayern": "DE", "saxony-anhalt": "DE", "sachsen-anhalt": "DE",
    "nordrhein-westfalen": "DE", "north rhine-westphalia": "DE", "baden-württemberg": "DE",
    "thüringen": "DE", "hessen": "DE", "niedersachsen": "DE", "île-de-france": "FR",
    "hesse": "DE", "lower saxony": "DE", "saxony": "DE", "sachsen": "DE",
    "thuringia": "DE", "brandenburg": "DE", "schleswig-holstein": "DE", "saarland": "DE",
    "rhineland-palatinate": "DE", "rheinland-pfalz": "DE", "mecklenburg-vorpommern": "DE",
    "baden-wurttemberg": "DE",
    "noord-holland": "NL", "zuid-holland": "NL",
    # Dutch names, from Arbeitnow postings written in Dutch ("Berlijn, Berlijn, Duitsland").
    "duitsland": "DE", "zwitserland": "CH", "oostenrijk": "AT", "verenigd koninkrijk": "GB",
    "spanje": "ES", "italië": "IT", "polen": "PL", "roemenië": "RO",
}  # fmt: skip
# Two-letter codes after a comma ("Dublin, IE") count only for European codes: "CA" or
# "IN" after a US city is a state, not Canada or India.
EUROPEAN_CODES = frozenset(
    "AD AL AT BA BE BG BY CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MC "
    "MD ME MK MT NL NO PL PT RO RS SE SI SK SM UA".split()
)
# Cities that often appear without a country (mostly Arbeitnow and "Office" labels).
CITY_COUNTRIES = {
    "berlin": "DE", "munich": "DE", "hamburg": "DE", "cologne": "DE", "frankfurt": "DE",
    "stuttgart": "DE", "dortmund": "DE", "düsseldorf": "DE", "bielefeld": "DE",
    "magdeburg": "DE", "potsdam": "DE", "hanover": "DE", "würzburg": "DE", "leipzig": "DE",
    "dresden": "DE", "karlsruhe": "DE", "bremen": "DE", "paris": "FR", "nantes": "FR", "lyon": "FR",
    "bordeaux": "FR", "toulouse": "FR", "montreuil": "FR", "saint-denis": "FR",
    "london": "GB", "manchester": "GB", "cambridge": "GB", "edinburgh": "GB",
    "amsterdam": "NL", "rotterdam": "NL", "the hague": "NL", "eindhoven": "NL",
    "utrecht": "NL", "zurich": "CH", "lausanne": "CH", "geneva": "CH", "basel": "CH",
    "dublin": "IE", "cork": "IE", "bucharest": "RO", "cluj-napoca": "RO", "iasi": "RO",
    "stockholm": "SE", "copenhagen": "DK", "oslo": "NO", "helsinki": "FI", "vienna": "AT",
    "madrid": "ES", "barcelona": "ES", "milan": "IT", "rome": "IT", "lisbon": "PT",
    "warsaw": "PL", "prague": "CZ", "brussels": "BE", "belgrade": "RS",
    # Towns seen without a country on arbeitnow.com and Lever (Dec 2026). Only names that
    # are not also a well-known place in another country.
    "frankfurt am main": "DE", "münster": "DE", "oldenburg": "DE", "wiesbaden": "DE",
    "ettlingen": "DE", "oberhaching": "DE", "gutach im breisgau": "DE", "glatten": "DE",
    "mannheim": "DE", "heidelberg": "DE", "nuremberg": "DE", "bonn": "DE", "essen": "DE",
    "freiburg im breisgau": "DE", "augsburg": "DE", "aachen": "DE", "kiel": "DE",
    "mainz": "DE", "darmstadt": "DE", "ulm": "DE", "regensburg": "DE", "ingolstadt": "DE",
    "erlangen": "DE", "paderborn": "DE", "göttingen": "DE", "kassel": "DE", "lübeck": "DE",
    "rostock": "DE", "jena": "DE", "garching": "DE", "walldorf": "DE",
    "grenoble": "FR", "lille": "FR", "marseille": "FR", "strasbourg": "FR", "rennes": "FR",
    "montpellier": "FR", "sophia antipolis": "FR",
}  # fmt: skip
CITY_SPELLINGS = {
    "münchen": "Munich", "köln": "Cologne", "zürich": "Zurich", "tuebingen": "Tübingen",
    "wien": "Vienna", "praha": "Prague", "den haag": "The Hague", "bucurești": "Bucharest",
    "genève": "Geneva", "hannover": "Hanover", "lisboa": "Lisbon", "milano": "Milan",
    "berlijn": "Berlin", "keulen": "Cologne", "parijs": "Paris", "londen": "London",
    "brussel": "Brussels", "wenen": "Vienna", "nürnberg": "Nuremberg",
}  # fmt: skip
# "Remote", and the German "Homeoffice" / "Home-Office", which is a way of working, not a city.
_REMOTE = re.compile(r"\b(?:remote|home[\s-]?office)\b", re.I)
# "UK Based with Global Travel", "Based in Germany": a country, not a city.
_BASED = re.compile(r"based in\s+(?P<after>.+)|(?P<before>.+?)\s+based\b.*", re.I)
# Area words that are not a city ("Europe, Paris").
_AREAS = frozenset({"europe", "eu", "emea", "global", "worldwide"})
# Arbeitnow runs one site per country; a posting from arbeitnow.ch is listed in
# Switzerland. arbeitnow.com is the international site and says nothing.
BOARD_COUNTRIES = {
    "arbeitnow.ch": "CH", "arbeitnow.co.uk": "GB", "arbeitnow.fr": "FR", "arbeitnow.nl": "NL",
}  # fmt: skip
# Labels around a city name: "Paris offices", "Hamburg (hybrid)", "The Hague - hybrid",
# "Munich HQ". The "office" of "Home Office" stays: that is remote work, not a label.
# A trailing German street and house number ("Stuttgart Schockenriedstr. 17") is not the city.
_CITY_NOISE = re.compile(
    r"\s*(?:\(.*?\)|-\s*hybrid\b.*"
    r"|(?<!home-)(?<!home )\b(?:office|offices|hybrid|hq|headquarters)\b)\s*"
    r"|\s+\S*?(?:str(?:aße|asse|\.)?|weg|platz|allee|gasse)\s+\d+\w*\s*$",
    re.I,
)


def _country(part: str, *, first: bool) -> str | None:
    if not first and part in EUROPEAN_CODES:
        return part
    return COUNTRY_ALIASES.get(part.casefold())


def board_country(url: str | None) -> str | None:
    """The country of the Arbeitnow site a posting was listed on, if it has one."""
    if not url:
        return None
    host = (urlsplit(url).hostname or "").removeprefix("www.")
    return BOARD_COUNTRIES.get(host)


def _city_part(part: str) -> str | None:
    """The city a comma-separated part names, or None for a postal code, a country,
    a region, an area such as "Europe", or "Remote"."""
    name = _CITY_NOISE.sub(" ", part).strip()
    if (
        not name
        or name.isdigit()
        or name.casefold() in _AREAS
        or _REMOTE.search(name)
        or _country(name, first=True)
    ):
        return None
    return CITY_SPELLINGS.get(name.casefold(), name)


def parse_location(
    location: str | None, url: str | None = None
) -> tuple[str | None, str | None, bool]:
    """(ISO country, city, remote) from free location text; unknown stays None.

    Several places in different countries give no single country (None), so a country
    filter never shows a posting under a country it may not be in. The city is the
    first part that is not a postal code, country or region ("France, Paris",
    "80331, München"). When the text names one place but no country, the country of
    the Arbeitnow site in ``url`` fills it ("Birr" on arbeitnow.ch is in Switzerland).
    """
    if not location:
        return None, None, False
    remote = _REMOTE.search(location) is not None
    places = [place for place in re.split(r"\s*[;/|]\s*", location) if place.strip()]
    countries, cities = set(), []
    for place in places:
        based = _BASED.fullmatch(place.strip())
        if based and (code := _country(based["after"] or based["before"], first=True)):
            countries.add(code)  # "UK Based with Global Travel" names no city
            cities.append(None)
            continue
        parts = [part.strip() for part in place.split(",") if part.strip()]
        found = [code for i, part in enumerate(parts) if (code := _country(part, first=i == 0))]
        city = next((city for part in parts if (city := _city_part(part))), None)
        if len(set(found)) > 1:
            city = None  # "Canada, San Francisco, London, United Kingdom" lists places
        if not found and city:
            found = [code] if (code := CITY_COUNTRIES.get(city.casefold())) else []
        countries.update(found)
        cities.append(city)
    country = countries.pop() if len(countries) == 1 else None
    if country is None and not countries and not remote and len(places) == 1:
        country = board_country(url)
    city = cities[0] if len(places) == 1 else None
    return country, city[:100] if city else None, remote
