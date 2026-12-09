import { Injectable } from '@nestjs/common';
import { AlignmentType, Document, Packer, Paragraph, TabStopPosition, TabStopType, TextRun } from 'docx';
import { promises as fs } from 'fs';
import * as path from 'path';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const COMPANY_LINE =
  'Privredno društvo ESTUAR DOO BEOGRAD sa sedištem u ul. Ustanička 194., Beograd-Zvezdara, PIB: 108953705';

export interface TravelOrderDocInput {
  id: string;
  number: string;
  employeeName: string;
  decisionName: string;
  jobTitle: string;
  origin: string;
  destination: string;
  hostName: string;
  task: string;
  transport: string;
  startDate: string;
  endDate: string;
  departTime: string;
  returnTime: string;
  dayCount: number;
  dailyRate: number;
  totalAmount: number;
  totalInWords: string;
  decisionDate: string;
  settlementDate: string;
}

function foldAscii(value: string): string {
  return value
    .replace(/đ/g, 'dj')
    .replace(/Đ/g, 'Dj')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function nalogDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${Number(d)}.${Number(m)}.${y}.`;
}

function racunDate(iso: string): string {
  const [m, d] = iso.slice(0, 10).split('-').slice(1);
  return `${d}.${m}.`;
}

function fullDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${y}.`;
}

function p(
  text: string,
  opts?: { bold?: boolean; center?: boolean; size?: number; after?: number; before?: number },
): Paragraph {
  return new Paragraph({
    alignment: opts?.center ? AlignmentType.CENTER : AlignmentType.JUSTIFIED,
    spacing: { after: opts?.after ?? 200, before: opts?.before ?? 0, line: 276 },
    children: [
      new TextRun({
        text,
        bold: opts?.bold,
        size: opts?.size ?? 24,
        font: 'Times New Roman',
      }),
    ],
  });
}

/** Radno mesto u rečenici odluke (npr. tehničara montaže...). */
export function jobTitleForOdluka(title: string): string {
  const trimmed = title.trim().replace(/\s+/g, ' ');
  if (!trimmed) return trimmed;
  const ascii = trimmed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (ascii === 'tehnicar montaze telekomunikacionih mreza') {
    return 'tehničara montaže telekomunikacionih mreža';
  }
  if (ascii.startsWith('tehnicar ')) {
    return `tehničara ${trimmed.slice(trimmed.indexOf(' ') + 1)}`
      .replace(/montaze/gi, 'montaže')
      .replace(/\bmreza\b/gi, 'mreža');
  }
  return trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

@Injectable()
export class TravelOrderDocumentService {
  async write(order: TravelOrderDocInput): Promise<{ nalogName: string; odlukaName: string }> {
    const dir = path.join(process.cwd(), 'uploads', 'travel-orders', order.id);
    await fs.mkdir(dir, { recursive: true });
    const nalogName = `putni-nalog-${order.number}.pdf`;
    const odlukaName = `odluka-${order.number}.docx`;
    const nalog = await this.nalogPdf(order);
    const odluka = await Packer.toBuffer(this.odlukaDoc(order));
    await fs.writeFile(path.join(dir, nalogName), nalog);
    await fs.writeFile(path.join(dir, odlukaName), odluka);
    return { nalogName, odlukaName };
  }

  async read(id: string, filename: string): Promise<Buffer> {
    return fs.readFile(path.join(process.cwd(), 'uploads', 'travel-orders', id, filename));
  }

  async exists(id: string, filename: string): Promise<boolean> {
    try {
      await fs.access(path.join(process.cwd(), 'uploads', 'travel-orders', id, filename));
      return true;
    } catch {
      return false;
    }
  }

  filenames(number: string): { nalogName: string; odlukaName: string } {
    return {
      nalogName: `putni-nalog-${number}.pdf`,
      odlukaName: `odluka-${number}.docx`,
    };
  }

  private async resolveNalogTemplate(): Promise<string> {
    // Nest assets land in dist/travel-orders/..., while compiled JS is under dist/src/travel-orders/.
    const candidates = [
      path.join(__dirname, 'templates', 'putni-nalog.pdf'),
      path.join(__dirname, '..', '..', 'travel-orders', 'templates', 'putni-nalog.pdf'),
      path.join(process.cwd(), 'dist', 'travel-orders', 'templates', 'putni-nalog.pdf'),
      path.join(process.cwd(), 'dist', 'src', 'travel-orders', 'templates', 'putni-nalog.pdf'),
      path.join(process.cwd(), 'src', 'travel-orders', 'templates', 'putni-nalog.pdf'),
    ];
    for (const candidate of candidates) {
      try {
        await fs.access(candidate);
        return candidate;
      } catch {
        // try next
      }
    }
    throw new Error(`putni-nalog.pdf nije pronađen. Pokušano: ${candidates.join(' | ')}`);
  }

  private async nalogPdf(order: TravelOrderDocInput): Promise<Buffer> {
    const templatePath = await this.resolveNalogTemplate();
    const pdf = await PDFDocument.load(await fs.readFile(templatePath));
    const form = pdf.getForm();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const set = (name: string, value: string) => {
      form.getTextField(name).setText(foldAscii(value));
    };
    const amount = String(order.totalAmount);
    const rate = String(order.dailyRate);
    set('fill_7', order.employeeName);
    set('fill_8', order.jobTitle);
    set('fill_10', nalogDate(order.startDate));
    set('fill_11', order.hostName);
    set('fill_13', order.task);
    set('fill_17', order.transport);
    set('fill_19', rate);
    set('fill_20', nalogDate(order.endDate));
    set('fill_21', 'Estuar DOO');
    set('fill_3', racunDate(order.startDate));
    set('fill_4', order.departTime);
    set('fill_6', racunDate(order.endDate));
    set('fill_5', order.returnTime);
    set('fill_47', order.origin);
    set('fill_48', order.destination);
    set('fill_51', order.destination);
    set('fill_52', order.origin);
    set('fill_91', String(order.dayCount));
    set('fill_44', rate);
    set('fill_45', amount);
    set('fill_87', amount);
    set('fill_88', '0');
    set('fill_89', '0');
    set('fill_24', 'Beogradu');
    set('fill_25', fullDate(order.settlementDate));
    set('fill_29', amount);
    set('fill_30', order.totalInWords);
    set('fill_33', 'Estuar DOO');
    set('fill_34', 'Beogradu');
    set('fill_35', fullDate(order.settlementDate));
    form.updateFieldAppearances(font);
    return Buffer.from(await pdf.save());
  }

  private odlukaDoc(order: TravelOrderDocInput): Document {
    const start = fullDate(order.startDate);
    const end = fullDate(order.endDate);
    const decided = fullDate(order.decisionDate);
    const title = jobTitleForOdluka(order.jobTitle);
    return new Document({
      sections: [
        {
          properties: {
            page: {
              margin: { top: 1134, right: 1134, bottom: 1134, left: 1134 },
            },
          },
          children: [
            p(
              `Na osnovu člana 118. Zakona o radu i za ${COMPANY_LINE}, direktor društva donosi:`,
              { bold: true, size: 24, after: 400 },
            ),
            p('ODLUKU', { bold: true, center: true, size: 32, after: 80 }),
            p('o službenom putu', { bold: true, center: true, size: 28, after: 400 }),
            p('Za potrebe Privrednog društva ESTUAR DOO, određujem (ime i prezime):', {
              after: 120,
            }),
            p(`-${order.decisionName} – ${title},`, { after: 200 }),
            p(`da izvrši službeno putovanje na ${order.destination}, ${order.hostName}.`, {
              after: 200,
            }),
            p(
              `Službeno putovanje će se izvršiti u periodu od ${start} do ${end}, odnosno do završetka poslova za koje se upućuje.`,
              { after: 200 },
            ),
            p(
              'Troškovi službenog putovanja padaju na teret Privrednog društva ESTUAR DOO u Beogradu.',
              { after: 400 },
            ),
            p('U Beogradu,___________________', { after: 200 }),
            new Paragraph({
              tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
              spacing: { before: 200, after: 200, line: 276 },
              children: [
                new TextRun({ text: decided, font: 'Times New Roman', size: 24 }),
                new TextRun({ text: '\t', font: 'Times New Roman', size: 24 }),
                new TextRun({ text: 'Direktor', font: 'Times New Roman', size: 24 }),
              ],
            }),
          ],
        },
      ],
    });
  }
}
