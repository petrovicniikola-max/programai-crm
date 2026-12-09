import { promises as fs } from 'fs';
import * as path from 'path';
import { TravelOrderDocumentService } from './travel-order-document.service';

describe('TravelOrderDocumentService regenerate', () => {
  const service = new TravelOrderDocumentService();
  const order = {
    id: `test-regen-${Date.now()}`,
    number: 'PN-2099-001',
    employeeName: 'Test User',
    decisionName: 'Testa Usera',
    jobTitle: 'Inzenjer',
    origin: 'Beograd',
    destination: 'Nis',
    hostName: 'Partner DOO',
    task: 'Servis',
    transport: 'Vozilo Estuara',
    startDate: '2099-01-10',
    endDate: '2099-01-12',
    departTime: '08:00',
    returnTime: '20:00',
    dayCount: 3,
    dailyRate: 3200,
    totalAmount: 9600,
    totalInWords: 'devet hiljada sest stotina',
    decisionDate: '2099-01-09',
    settlementDate: '2099-01-13',
  };

  afterAll(async () => {
    await fs.rm(path.join(process.cwd(), 'uploads', 'travel-orders', order.id), {
      recursive: true,
      force: true,
    });
  });

  it('writes nalog pdf and reports exists', async () => {
    const names = await service.write(order);
    await expect(service.exists(order.id, names.nalogName)).resolves.toBe(true);
    const buf = await service.read(order.id, names.nalogName);
    expect(buf.subarray(0, 4).toString('utf8')).toBe('%PDF');
  });

  it('resolves template from dist/travel-orders when next to wrong __dirname', async () => {
    // Smoke: write path must find the template even with nodenext dist/src layout.
    await expect(service.write({ ...order, id: `${order.id}-b` })).resolves.toMatchObject({
      nalogName: expect.stringContaining('putni-nalog'),
    });
    await fs.rm(path.join(process.cwd(), 'uploads', 'travel-orders', `${order.id}-b`), {
      recursive: true,
      force: true,
    });
  });
});
