The middle of every postal code Relay knows, one file per country, for the order of a day's
stops and the delivery price by distance. The server reads a file when a store of that
country needs it. Make them again, for example once a year, with:

  node server/build-postal.mjs

Where the data comes from, and what its licences ask us to say:

US.txt        2026 ZIP Code Tabulation Area gazetteer, US Census Bureau, public domain
              https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html
              with codes it does not have from GeoNames
all others    Postal codes from GeoNames (https://www.geonames.org), licensed under
and US.txt    CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Changed: one point
              for each code, rounded to a thousandth of a degree, and packed.
GB.txt        Also: Contains Royal Mail data © Royal Mail copyright and database right 2026.

Keep these lines and the credit in Settings when you use or pass on the files.
