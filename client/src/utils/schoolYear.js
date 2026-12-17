// A school year runs Aug 1 - Jul 31 (same rule as server/utils/schoolYear.js).
const START_MONTH = 8;

export const schoolYearStart = (now = new Date()) => {
  const year = now.getMonth() + 1 >= START_MONTH ? now.getFullYear() : now.getFullYear() - 1;
  return new Date(year, START_MONTH - 1, 1);
};

export const schoolYearLabel = (now = new Date()) => {
  const start = schoolYearStart(now).getFullYear();
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
};
