// Phone numbers as people type them, and as the phone network wants them ("+18335550142").
// What a customer typed is never rewritten: only the number a text goes to is worked out.
import { countryName } from "./emails.js";
// What follows the "+", for each country in countries.json. The North American countries
// share 1, and all but the first line are told apart by their area code.
const table = `1:United States,Canada,Puerto Rico,Guam,Virgin Islands (US),Samoa (American),Northern Mariana Islands,US minor outlying islands
1242:Bahamas
1246:Barbados
1264:Anguilla
1268:Antigua & Barbuda
1284:Virgin Islands (UK)
1345:Cayman Islands
1441:Bermuda
1473:Grenada
1649:Turks & Caicos Is
1658,1876:Jamaica
1664:Montserrat
1721:St Maarten (Dutch)
1758:St Lucia
1767:Dominica
1784:St Vincent
1809,1829,1849:Dominican Republic
1868:Trinidad & Tobago
1869:St Kitts & Nevis
7:Russia,Kazakhstan
20:Egypt
27:South Africa
30:Greece
31:Netherlands
32:Belgium
33:France
34:Spain
36:Hungary
39:Italy,Vatican City
40:Romania
41:Switzerland
43:Austria
44:Britain (UK),Guernsey,Isle of Man,Jersey
45:Denmark
46:Sweden
47:Norway,Svalbard & Jan Mayen
48:Poland
49:Germany
51:Peru
52:Mexico
53:Cuba
54:Argentina
55:Brazil
56:Chile
57:Colombia
58:Venezuela
60:Malaysia
61:Australia,Christmas Island,Cocos (Keeling) Islands
62:Indonesia
63:Philippines
64:New Zealand,Pitcairn
65:Singapore
66:Thailand
81:Japan
82:Korea (South)
84:Vietnam
86:China
90:Turkey
91:India
92:Pakistan
93:Afghanistan
94:Sri Lanka
95:Myanmar (Burma)
98:Iran
211:South Sudan
212:Morocco,Western Sahara
213:Algeria
216:Tunisia
218:Libya
220:Gambia
221:Senegal
222:Mauritania
223:Mali
224:Guinea
225:Côte d’Ivoire
226:Burkina Faso
227:Niger
228:Togo
229:Benin
230:Mauritius
231:Liberia
232:Sierra Leone
233:Ghana
234:Nigeria
235:Chad
236:Central African Rep.
237:Cameroon
238:Cape Verde
239:Sao Tome & Principe
240:Equatorial Guinea
241:Gabon
242:Congo (Rep.)
243:Congo (Dem. Rep.)
244:Angola
245:Guinea-Bissau
246:British Indian Ocean Territory
248:Seychelles
249:Sudan
250:Rwanda
251:Ethiopia
252:Somalia
253:Djibouti
254:Kenya
255:Tanzania
256:Uganda
257:Burundi
258:Mozambique
260:Zambia
261:Madagascar
262:Réunion,Mayotte
263:Zimbabwe
264:Namibia
265:Malawi
266:Lesotho
267:Botswana
268:Eswatini (Swaziland)
269:Comoros
290:St Helena
291:Eritrea
297:Aruba
298:Faroe Islands
299:Greenland
350:Gibraltar
351:Portugal
352:Luxembourg
353:Ireland
354:Iceland
355:Albania
356:Malta
357:Cyprus
358:Finland,Åland Islands
359:Bulgaria
370:Lithuania
371:Latvia
372:Estonia
373:Moldova
374:Armenia
375:Belarus
376:Andorra
377:Monaco
378:San Marino
380:Ukraine
381:Serbia
382:Montenegro
385:Croatia
386:Slovenia
387:Bosnia & Herzegovina
389:North Macedonia
420:Czech Republic
421:Slovakia
423:Liechtenstein
500:Falkland Islands,South Georgia & the South Sandwich Islands
501:Belize
502:Guatemala
503:El Salvador
504:Honduras
505:Nicaragua
506:Costa Rica
507:Panama
508:St Pierre & Miquelon
509:Haiti
590:Guadeloupe,St Barthelemy,St Martin (French)
591:Bolivia
592:Guyana
593:Ecuador
594:French Guiana
595:Paraguay
596:Martinique
597:Suriname
598:Uruguay
599:Curaçao,Caribbean NL
670:East Timor
672:Norfolk Island
673:Brunei
674:Nauru
675:Papua New Guinea
676:Tonga
677:Solomon Islands
678:Vanuatu
679:Fiji
680:Palau
681:Wallis & Futuna
682:Cook Islands
683:Niue
685:Samoa (western)
686:Kiribati
687:New Caledonia
688:Tuvalu
689:French Polynesia
690:Tokelau
691:Micronesia
692:Marshall Islands
850:Korea (North)
852:Hong Kong
853:Macau
855:Cambodia
856:Laos
880:Bangladesh
886:Taiwan
960:Maldives
961:Lebanon
962:Jordan
963:Syria
964:Iraq
965:Kuwait
966:Saudi Arabia
967:Yemen
968:Oman
970:Palestine
971:United Arab Emirates
972:Israel
973:Bahrain
974:Qatar
975:Bhutan
976:Mongolia
977:Nepal
992:Tajikistan
993:Turkmenistan
994:Azerbaijan
995:Georgia
996:Kyrgyzstan
998:Uzbekistan`,
  // Names people type that the list spells another way.
  other = {
    uk: "Britain (UK)",
    "united kingdom": "Britain (UK)",
    "great britain": "Britain (UK)",
    britain: "Britain (UK)",
    england: "Britain (UK)",
    scotland: "Britain (UK)",
    wales: "Britain (UK)",
    "northern ireland": "Britain (UK)",
    "republic of ireland": "Ireland",
    holland: "Netherlands",
    czechia: "Czech Republic",
    "south korea": "Korea (South)",
    uae: "United Arab Emirates",
    "trinidad and tobago": "Trinidad & Tobago",
    "u.s. virgin islands": "Virgin Islands (US)",
  },
  codes = new Map(),
  spelled = new Map(),
  all = [];
for (const line of table.split("\n")) {
  const [starts, names] = line.split(":"),
    list = starts.split(",");
  all.push(...list);
  for (const name of names.split(",")) {
    codes.set(name, list);
    spelled.set(name.toLowerCase(), name);
  }
}
const america = all.filter((v) => v.length === 4 && v[0] === "1");
// A country as countries.json spells it, however somebody typed it, or "" when we do not
// know it.
export function knownCountry(typed) {
  const name = countryName(typed).toLowerCase().replace(/^the /, "");
  return other[name] || spelled.get(name) || "";
}
// What a country's numbers start with, or null for a country we do not know. A store that has
// not said where it is counts as American, as it does elsewhere.
export const startsOf = (country) =>
  codes.get(knownCountry(String(country || "").trim() || "United States")) ||
  null;
// How long the numbers of some countries are, code included. The rest go by the network's own
// limits.
const long = { 1: 11, 27: 11, 44: 12, 61: 11 };
// A typed number for the network, or null when it cannot be read as one. Without a country
// code in front it is a number of the store's own country.
export function e164(text, country) {
  const typed = String(text ?? "")
    .normalize("NFKC")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .trim()
    // "+44 (0)7700" is written for people at home and abroad at once.
    .replace(/^((?:\+|00)[\d\s]+)\(0\)/, "$1");
  // Letters are an extension or a word, and an extension gets no texts.
  if (!/^\+?[\d\s().\/-]+$/.test(typed)) return null;
  const digits = typed.replace(/\D/g, ""),
    code = startsOf(country)?.[0],
    american = code?.[0] === "1",
    // What people dial to call abroad. 011 is only that in America: 0113 is Leeds.
    out = (american ? /^(011|00)/ : /^(0011|00)/).exec(digits)?.[0];
  let full = digits;
  if (out) full = digits.slice(out.length);
  else if (!typed.startsWith("+")) {
    if (!code) return null;
    if (american) full = (digits.length === 10 ? "1" : "") + digits;
    else if (!digits.startsWith(code) || digits.length <= 10)
      full = code + digits.replace({ 7: /^8/, 36: /^06/ }[code] || /^0/, "");
    if (american && full[0] !== "1") return null;
  }
  const length = long[Object.keys(long).find((v) => full.startsWith(v))];
  return /^[1-9]\d{7,14}$/.test(full) &&
    (!length || full.length === length) &&
    (full[0] !== "1" || /^1[2-9]\d\d[2-9]\d{6}$/.test(full))
    ? "+" + full
    : null;
}
// Whether a number belongs to the store's own country. Anyone can type a number in a store,
// and texts abroad can cost a dollar each.
export function atHome(number, country) {
  const digits = String(number).slice(1),
    starts = startsOf(country);
  if (!starts?.some((v) => digits.startsWith(v))) return false;
  return (
    starts[0] !== "1" ||
    (!america.some((v) => digits.startsWith(v)) && !/^1900/.test(digits))
  );
}
export const tollFree = (number) => /^\+18(00|33|44|55|66|77|88)/.test(number);
// "(833) 555-0142" for people.
export function phoneText(number) {
  const digits = String(number || "").replace(/\D/g, "");
  if (/^1\d{10}$/.test(digits))
    return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  const code = [3, 2, 1]
    .map((n) => digits.slice(0, n))
    .find((v) => all.includes(v));
  return code ? "+" + code + " " + digits.slice(code.length) : number || "";
}
