import { SERBIAN_PUBLIC_HOLIDAYS_2027_2028 } from './serbian-public-holidays';

describe('Serbian public holidays 2027–2028', () => {
  const byDate = new Map(SERBIAN_PUBLIC_HOLIDAYS_2027_2028.map((h) => [h.date, h.name]));

  it('lists each statutory non-working day once', () => {
    expect(SERBIAN_PUBLIC_HOLIDAYS_2027_2028).toHaveLength(24);
    expect(byDate.size).toBe(24);
  });

  it('keeps the 2027 bridge from Easter through the transferred Labour Day', () => {
    expect(byDate.get('2027-04-30')).toBe('Veliki petak');
    expect(byDate.get('2027-05-01')).toMatch(/Praznik rada/);
    expect(byDate.get('2027-05-02')).toMatch(/Vaskrs/);
    expect(byDate.get('2027-05-03')).toBe('Vaskršnji ponedeljak');
    expect(byDate.get('2027-05-04')).toMatch(/prenet/);
  });

  it('moves only the Sunday New Year holiday in 2028, not Armistice Day on Saturday', () => {
    expect(byDate.get('2028-01-02')).toBe('Nova godina');
    expect(byDate.get('2028-01-03')).toMatch(/prenet/);
    expect(byDate.get('2028-11-11')).toMatch(/Dan primirja/);
    expect(byDate.has('2028-11-14')).toBe(false);
  });
});
