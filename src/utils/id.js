// A new id for a trip or a snapshot. crypto.randomUUID does not exist when another device, such as
// a phone in the home network, opens the app over http.
export const newId = () =>
  crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
