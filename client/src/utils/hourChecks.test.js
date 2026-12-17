import { unusualEntry } from './hourChecks';

test('flags early starts and very long days, not normal shifts', () => {
  expect(unusualEntry({ date: 'd', timeIn: '04:00', timeOut: '19:00' })).toMatch(/before 6 AM/);
  expect(unusualEntry({ date: 'd', timeIn: '08:00', timeOut: '21:30' })).toMatch(/13.5 hours/);
  expect(unusualEntry({ date: 'd', timeIn: '15:00', timeOut: '18:00' })).toBeNull();
});
