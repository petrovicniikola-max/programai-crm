import { PrismaService } from '../prisma/prisma.service';
import { parseDateOnly } from './leave-date.util';

/**
 * Neradni dani za sve zaposlene, Zakon o državnim i drugim praznicima
 * (Sl. glasnik RS 43/01, 101/07 i 92/11).
 * 2027: spisak Narodne banke Srbije. 4. maj je prvi naredni radni dan jer
 * 2. maj (Praznik rada) pada u nedelju, a 3. maj je već Vaskršnji ponedeljak.
 * 2028: isto pravilo — prenos samo sa nedelje, ne sa subote, i ne za Božić i Vaskrs.
 * Praznici koji se obeležavaju radno (Sveti Sava, Vidovdan, Dan pobede, …)
 * i verski praznici samo za pripadnike pojedinih veroispovesti nisu u listi,
 * jer bi inače smanjili godišnji odmor svima.
 */
export const SERBIAN_PUBLIC_HOLIDAYS_2027_2028: { date: string; name: string }[] = [
  { date: '2027-01-01', name: 'Nova godina' },
  { date: '2027-01-02', name: 'Nova godina' },
  { date: '2027-01-07', name: 'Božić' },
  { date: '2027-02-15', name: 'Sretenje – Dan državnosti Srbije' },
  { date: '2027-02-16', name: 'Sretenje – Dan državnosti Srbije' },
  { date: '2027-04-30', name: 'Veliki petak' },
  { date: '2027-05-01', name: 'Praznik rada i Velika subota' },
  { date: '2027-05-02', name: 'Praznik rada i Vaskrs' },
  { date: '2027-05-03', name: 'Vaskršnji ponedeljak' },
  { date: '2027-05-04', name: 'Praznik rada (prenet neradni dan)' },
  { date: '2027-11-11', name: 'Dan primirja u Prvom svetskom ratu' },
  { date: '2028-01-01', name: 'Nova godina' },
  { date: '2028-01-02', name: 'Nova godina' },
  { date: '2028-01-03', name: 'Nova godina (prenet neradni dan)' },
  { date: '2028-01-07', name: 'Božić' },
  { date: '2028-02-15', name: 'Sretenje – Dan državnosti Srbije' },
  { date: '2028-02-16', name: 'Sretenje – Dan državnosti Srbije' },
  { date: '2028-04-14', name: 'Veliki petak' },
  { date: '2028-04-15', name: 'Velika subota' },
  { date: '2028-04-16', name: 'Vaskrs' },
  { date: '2028-04-17', name: 'Vaskršnji ponedeljak' },
  { date: '2028-05-01', name: 'Praznik rada' },
  { date: '2028-05-02', name: 'Praznik rada' },
  { date: '2028-11-11', name: 'Dan primirja u Prvom svetskom ratu' },
];

export async function ensureSerbianPublicHolidays(
  prisma: PrismaService,
  tenantId: string,
): Promise<void> {
  await prisma.publicHoliday.createMany({
    data: SERBIAN_PUBLIC_HOLIDAYS_2027_2028.map((h) => ({
      tenantId,
      date: parseDateOnly(h.date),
      name: h.name,
      isRecurring: false,
    })),
    skipDuplicates: true,
  });
}
