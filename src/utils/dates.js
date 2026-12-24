const twoDigits = (number) => String(number).padStart(2, "0");

// The day where the user is, as "2026-07-01", like a date field has it.
export const localDay = (date = new Date()) =>
  `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;

// The first day of the Australian financial year that the given day, "2026-07-01", is part of.
export const financialYearStart = (day) => {
  const [year, month] = day.split("-").map(Number);
  return `${month < 7 ? year - 1 : year}-07-01`;
};

// Whether a time is on one of these days. An empty day is no limit.
export const isWithinDays = (timestamp, firstDay, lastDay) => {
  const day = localDay(new Date(timestamp));
  return (!firstDay || day >= firstDay) && (!lastDay || day <= lastDay);
};
