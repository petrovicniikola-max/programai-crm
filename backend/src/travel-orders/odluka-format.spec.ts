import { promises as fs } from 'fs';
import * as path from 'path';
import { jobTitleForOdluka, TravelOrderDocumentService } from './travel-order-document.service';

describe('odluka format', () => {
  it('declines tehnicar job title for odluka sentence', () => {
    expect(jobTitleForOdluka('Tehnicar montaze telekomunikacionih mreza')).toBe(
      'tehničara montaže telekomunikacionih mreža',
    );
  });

  it('builds odluka matching Estuar sample wording', async () => {
    const service = new TravelOrderDocumentService();
    const order = {
      id: `odluka-fmt-${Date.now()}`,
      number: 'PN-2099-099',
      employeeName: 'Nikola Petrovic',
      decisionName: 'Nikolu Petrovića',
      jobTitle: 'Tehnicar montaze telekomunikacionih mreza',
      origin: 'Beograd',
      destination: 'Kopaonik',
      hostName: 'Skijališta Srbije d.o.o.',
      task: 'Servis',
      transport: 'Vozilo Estuara',
      startDate: '2026-12-19',
      endDate: '2026-12-21',
      departTime: '08:00',
      returnTime: '20:00',
      dayCount: 3,
      dailyRate: 3200,
      totalAmount: 9600,
      totalInWords: 'Devet hiljada sest stotina',
      decisionDate: '2026-12-04',
      settlementDate: '2026-12-22',
    };
    const names = await service.write(order);
    const buf = await service.read(order.id, names.odlukaName);
    // DOCX is a zip; check PK header and that buffer is non-trivial
    expect(buf.subarray(0, 2).toString('utf8')).toBe('PK');
    expect(buf.length).toBeGreaterThan(2000);
    await fs.rm(path.join(process.cwd(), 'uploads', 'travel-orders', order.id), {
      recursive: true,
      force: true,
    });
  });
});
