// Compares addresses from different sources, such as "14 King St, Rockdale NSW 2216",
// "14, King Street, Rockdale, Sydney, New South Wales" and "3/14 king street rockdale".

// The long names of the street types and their short ones.
const STREET_TYPES = {
  street: "st",
  road: "rd",
  avenue: "ave",
  av: "ave",
  drive: "dr",
  boulevard: "blvd",
  court: "ct",
  lane: "ln",
  place: "pl",
  terrace: "tce",
  close: "cl",
  crescent: "cres",
  cr: "cres",
  parade: "pde",
  highway: "hwy",
  esplanade: "esp",
  circuit: "cct",
  grove: "gr",
  square: "sq",
  parkway: "pkwy",
  freeway: "fwy",
  motorway: "mwy",
  promenade: "prom",
  way: "way",
  walk: "walk",
  mews: "mews",
};
const isStreetType = (word, i) => i > 0 && Object.values(STREET_TYPES).includes(word);

const REGION =
  /\b(new south wales|victoria|queensland|western australia|south australia|tasmania|australian capital territory|northern territory|nsw|vic|qld|wa|sa|tas|act|nt|australia)\b/g;
const POSTCODE = /\b\d{4}\b/g;
const HOUSE_NUMBER = /(?:^|[\s/])(\d+[a-z]?(?:\s*-\s*\d+[a-z]?)?)(?:\s+(.*))?$/;
const ONLY_A_NUMBER = /^\d+[a-z]?(\s*-\s*\d+[a-z]?)?$/;

// The words in lower case, with street types in their short form.
const wordsOf = (text) =>
  text
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => STREET_TYPES[word] ?? word);

/** True when the words stand in the text one after another. "Home" is not in "Homebush". */
export const containsWords = (text, words) => {
  const wanted = wordsOf(words).join(" ");
  return wanted !== "" && ` ${wordsOf(text).join(" ")} `.includes(` ${wanted} `);
};

const partsOf = (address) => {
  const parts = address
    .toLowerCase()
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  // Some services write a comma after the house number.
  while (parts.length > 1 && ONLY_A_NUMBER.test(parts[0])) {
    parts.splice(0, 2, `${parts[0]} ${parts[1]}`);
  }
  const isStreetPart = (part) => part.match(HOUSE_NUMBER)?.[2] || wordsOf(part).some(isStreetType);
  const index = Math.max(0, parts.findIndex(isStreetPart));
  const part = parts[index] ?? "";
  const [, number, street] = part.match(HOUSE_NUMBER) ?? [];
  const words = wordsOf(street ?? part);
  const typeAt = words.findIndex(isStreetType);
  const nameLength = typeAt === -1 ? words.length : typeAt + 1;
  const rest = [words.slice(nameLength).join(" "), ...parts.slice(index + 1)];
  const isStreet = !!street || typeAt !== -1;
  const withoutRegion = (text) =>
    wordsOf(text.replace(REGION, " ").replace(POSTCODE, " ")).join(" ");
  const name = words.slice(0, nameLength).join(" ");
  return {
    // More than one for a range such as 12-14
    houseNumbers: street ? number.split("-").map((n) => n.trim()) : [],
    // The street, or the name of a place such as "Bondi Beach"
    name: isStreet ? name : withoutRegion(name),
    isStreet,
    // The suburb, the city and what else follows
    areas: rest.map(withoutRegion).filter(Boolean),
    postcode: rest.join(" ").match(POSTCODE)?.[0],
  };
};

/** True for "14 King St, Rockdale" and "King St", not for the name of a place: "Bondi Beach". */
export const isStreetAddress = (address) => partsOf(address).isStreet;

/** True when two addresses name the same house, or the same street without a house number. */
export const isSameAddress = (a, b) => {
  const one = partsOf(a);
  const other = partsOf(b);
  if (!one.name || one.name !== other.name) return false;
  const isSameHouse =
    one.houseNumbers.length === 0
      ? other.houseNumbers.length === 0
      : one.houseNumbers.some((number) => other.houseNumbers.includes(number));
  if (!isSameHouse) return false;
  if (one.postcode && other.postcode) return one.postcode === other.postcode;
  if (one.areas.length === 0 || other.areas.length === 0) return true;
  return one.areas.some((area) =>
    other.areas.some((another) => containsWords(area, another) || containsWords(another, area)),
  );
};
