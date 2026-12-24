// Reads a typed odometer such as "85010", "85,010.4" or "85 010" as whole units.
// The tenths are dropped, as on the dashboard. Gives NaN when there is no number.
export const parseOdometer = (text) => Math.floor(parseFloat(text.replace(/[,\s]/g, "")));
