-- Radno mesto samo za korisnika Nikola Petrović / Petrovic
UPDATE "User"
SET "jobTitle" = 'Tehnicar montaze telekomunikacionih mreza'
WHERE lower(trim("displayName")) IN (
  'nikola petrovic',
  'nikola petrović'
);
