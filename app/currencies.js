export const currencies = ["USD", "CAD", "AUD", "EUR", "GBP"];
// Time zones by the money used there. Everywhere else a store starts in US dollars.
const zones = {
  GBP: "Europe/London Europe/Belfast Europe/Jersey Europe/Guernsey Europe/Isle_of_Man GB",
  EUR: "Europe/Amsterdam Europe/Andorra Europe/Athens Europe/Berlin Europe/Bratislava Europe/Brussels Europe/Dublin Europe/Helsinki Europe/Lisbon Europe/Ljubljana Europe/Luxembourg Europe/Madrid Europe/Malta Europe/Mariehamn Europe/Monaco Europe/Paris Europe/Podgorica Europe/Riga Europe/Rome Europe/San_Marino Europe/Sofia Europe/Tallinn Europe/Vatican Europe/Vienna Europe/Vilnius Europe/Zagreb Atlantic/Azores Atlantic/Canary Atlantic/Madeira Africa/Ceuta Asia/Nicosia Asia/Famagusta",
  CAD: "America/Toronto America/Montreal America/Vancouver America/Edmonton America/Winnipeg America/Halifax America/St_Johns America/Regina America/Moncton America/Atikokan America/Blanc-Sablon America/Cambridge_Bay America/Coral_Harbour America/Creston America/Dawson America/Dawson_Creek America/Fort_Nelson America/Glace_Bay America/Goose_Bay America/Inuvik America/Iqaluit America/Nipigon America/Pangnirtung America/Rainy_River America/Rankin_Inlet America/Resolute America/Swift_Current America/Thunder_Bay America/Whitehorse America/Yellowknife",
};
export const currencyIn = (zone) =>
  /^Australia\//.test(zone)
    ? "AUD"
    : /^Canada\//.test(zone)
      ? "CAD"
      : Object.keys(zones).find((k) => zones[k].split(" ").includes(zone)) ||
        "USD";
