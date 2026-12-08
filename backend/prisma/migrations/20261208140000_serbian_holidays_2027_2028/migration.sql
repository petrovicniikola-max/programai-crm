-- Neradni dani 2027 i 2028 (Zakon o državnim i drugim praznicima).
-- Postojeći red za isti datum se ne dira.
INSERT INTO "PublicHoliday" ("id", "tenantId", "date", "name", "isRecurring", "createdAt")
SELECT
  'sr-hol-' || t."id" || '-' || v.d,
  t."id",
  v.d::date,
  v.name,
  false,
  NOW()
FROM "Tenant" t
CROSS JOIN (
  VALUES
    ('2027-01-01', 'Nova godina'),
    ('2027-01-02', 'Nova godina'),
    ('2027-01-07', 'Božić'),
    ('2027-02-15', 'Sretenje – Dan državnosti Srbije'),
    ('2027-02-16', 'Sretenje – Dan državnosti Srbije'),
    ('2027-04-30', 'Veliki petak'),
    ('2027-05-01', 'Praznik rada i Velika subota'),
    ('2027-05-02', 'Praznik rada i Vaskrs'),
    ('2027-05-03', 'Vaskršnji ponedeljak'),
    ('2027-05-04', 'Praznik rada (prenet neradni dan)'),
    ('2027-11-11', 'Dan primirja u Prvom svetskom ratu'),
    ('2028-01-01', 'Nova godina'),
    ('2028-01-02', 'Nova godina'),
    ('2028-01-03', 'Nova godina (prenet neradni dan)'),
    ('2028-01-07', 'Božić'),
    ('2028-02-15', 'Sretenje – Dan državnosti Srbije'),
    ('2028-02-16', 'Sretenje – Dan državnosti Srbije'),
    ('2028-04-14', 'Veliki petak'),
    ('2028-04-15', 'Velika subota'),
    ('2028-04-16', 'Vaskrs'),
    ('2028-04-17', 'Vaskršnji ponedeljak'),
    ('2028-05-01', 'Praznik rada'),
    ('2028-05-02', 'Praznik rada'),
    ('2028-11-11', 'Dan primirja u Prvom svetskom ratu')
) AS v(d, name)
ON CONFLICT ("tenantId", "date") DO NOTHING;
