import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionsService } from '../permissions/permissions.service';
import { CreateSoldDeviceDto } from './dto/create-sold-device.dto';

const BONUS_BY_LICENCE: Record<string, number> = {
  pc: 1200,
  'cloud middleware': 2400,
  'android phone/tablet': 1200,
  android: 1200,
  'fiscal box': 2400,
  tps900: 1200,
};

function mappedBonus(licenceName: string): number | undefined {
  return BONUS_BY_LICENCE[licenceName.trim().toLowerCase()];
}

const thinBorder: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD4D4D8' } },
  left: { style: 'thin', color: { argb: 'FFD4D4D8' } },
  bottom: { style: 'thin', color: { argb: 'FFD4D4D8' } },
  right: { style: 'thin', color: { argb: 'FFD4D4D8' } },
};

function monthKeyBelgrade(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Belgrade',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value ?? '';
  const month = parts.find((part) => part.type === 'month')?.value ?? '';
  return `${year}-${month}`;
}

function formatDateBelgrade(date: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Belgrade',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

function sheetTitle(month: string): string {
  const [year, monthNo] = month.split('-').map(Number);
  const label = new Date(Date.UTC(year, monthNo - 1, 1)).toLocaleDateString('sr-Latn', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const titled = label.charAt(0).toUpperCase() + label.slice(1);
  return titled.replace(/[\\/?*[\]:]/g, '').replace(/\.$/, '').slice(0, 31);
}

function styleHeader(row: ExcelJS.Row) {
  row.height = 22;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FF3F3F46' }, name: 'Calibri', size: 11 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F4F5' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    cell.border = thinBorder;
  });
}

function styleDataRow(row: ExcelJS.Row) {
  row.height = 18;
  row.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, color: { argb: 'FF18181B' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: false };
    cell.border = thinBorder;
  });
}

function styleTotalRow(row: ExcelJS.Row) {
  row.height = 22;
  for (let column = 1; column <= 8; column++) {
    const cell = row.getCell(column);
    cell.font = { bold: true, name: 'Calibri', size: 11, color: { argb: 'FF18181B' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F4F5' } };
    cell.alignment = { vertical: 'middle', horizontal: column === 5 ? 'right' : 'left' };
    cell.border = thinBorder;
  }
}

@Injectable()
export class SoldDevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}

  async list(tenantId: string, userId: string, role: string, roleId?: string | null) {
    const allowed = await this.can(userId, role, roleId, 'view');
    if (!allowed) throw new ForbiddenException('Nema pristupa prodati uređajima');

    const rows = await this.prisma.soldDevice.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      include: { user: { select: { displayName: true, email: true } } },
    });

    return rows.map((row) => this.toRow(row));
  }

  async exportMonth(tenantId: string, userId: string, role: string, roleId: string | null | undefined, month: string) {
    const allowed = await this.can(userId, role, roleId, 'view');
    if (!allowed) throw new ForbiddenException('Nema pristupa prodati uređajima');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException('Mesec nije ispravan.');

    const rows = await this.prisma.soldDevice.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      include: { user: { select: { displayName: true, email: true } } },
    });
    const visible = rows.filter((row) => monthKeyBelgrade(row.createdAt) === month);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'CRM Estuar';
    const ws = wb.addWorksheet(sheetTitle(month), {
      views: [{ state: 'frozen', ySplit: 1 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
    });

    const headers = ['SN', 'Naziv', 'Licenca', 'Meseci', 'Bonus', 'Opis', 'Uneo', 'Datum'];
    const widths = [38, 92, 24, 12, 16, 28, 22, 14];
    ws.columns = widths.map((width) => ({ width }));

    const header = ws.addRow(headers);
    styleHeader(header);

    for (const row of visible) {
      const added = ws.addRow([
        row.serialNo,
        row.name?.trim() || '—',
        row.licenceName,
        row.months,
        row.bonusAmount || 0,
        row.description?.trim() || '—',
        row.user.displayName?.trim() || row.user.email,
        formatDateBelgrade(row.createdAt),
      ]);
      styleDataRow(added);
      added.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
      added.getCell(5).numFmt = '#,##0" din"';
      added.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
    }

    const bonusSum = visible.reduce((sum, row) => sum + (row.bonusAmount || 0), 0);
    const firstData = 2;
    const lastData = Math.max(firstData, visible.length + 1);
    const total = ws.addRow([
      'Suma',
      '',
      '',
      '',
      visible.length ? { formula: `SUM(E${firstData}:E${lastData})`, result: bonusSum } : 0,
      '',
      '',
      '',
    ]);
    ws.mergeCells(total.number, 1, total.number, 4);
    styleTotalRow(total);
    total.getCell(5).numFmt = '#,##0" din"';

    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: Math.max(1, visible.length + 1), column: headers.length },
    };

    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return { buffer, filename: `prodati-uredjaji-${month}.xlsx` };
  }

  async create(
    tenantId: string,
    userId: string,
    role: string,
    roleId: string | null | undefined,
    dto: CreateSoldDeviceDto,
  ) {
    const allowed = await this.can(userId, role, roleId, 'edit');
    if (!allowed) throw new ForbiddenException('Nemate pravo da unosite prodate uređaje');

    const serialNo = dto.serialNo.trim();
    const licenceName = dto.licenceName.trim();
    const name = dto.name?.trim() || null;
    const description = dto.description?.trim() || null;
    if (!serialNo) throw new BadRequestException('Unesite SN');
    if (!licenceName) throw new BadRequestException('Unesite licencu');

    const existing = await this.prisma.soldDevice.findFirst({
      where: { tenantId, serialNo },
      select: { id: true },
    });
    if (existing) throw new BadRequestException('Uređaj sa ovim SN već postoji.');

    const bonusAmount = await this.resolveBonus(tenantId, licenceName, dto.bonusAmount, 'create');

    const row = await this.prisma.soldDevice.create({
      data: {
        tenantId,
        userId,
        serialNo,
        name,
        licenceName,
        months: dto.months,
        bonusAmount,
        description,
      },
      include: { user: { select: { displayName: true, email: true } } },
    });

    return this.toRow(row);
  }

  async update(
    tenantId: string,
    userId: string,
    role: string,
    roleId: string | null | undefined,
    id: string,
    dto: CreateSoldDeviceDto,
  ) {
    const allowed = await this.can(userId, role, roleId, 'edit');
    if (!allowed) throw new ForbiddenException('Nemate pravo da menjate prodate uređaje');

    const current = await this.prisma.soldDevice.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!current) throw new NotFoundException('Unos nije pronađen');

    const serialNo = dto.serialNo.trim();
    const licenceName = dto.licenceName.trim();
    const name = dto.name?.trim() || null;
    const description = dto.description?.trim() || null;
    if (!serialNo) throw new BadRequestException('Unesite SN');
    if (!licenceName) throw new BadRequestException('Unesite licencu');

    const existing = await this.prisma.soldDevice.findFirst({
      where: { tenantId, serialNo, NOT: { id } },
      select: { id: true },
    });
    if (existing) throw new BadRequestException('Uređaj sa ovim SN već postoji.');

    const bonusAmount = await this.resolveBonus(tenantId, licenceName, dto.bonusAmount, 'update');

    const row = await this.prisma.soldDevice.update({
      where: { id },
      data: { serialNo, name, licenceName, months: dto.months, bonusAmount, description },
      include: { user: { select: { displayName: true, email: true } } },
    });
    return this.toRow(row);
  }

  private async resolveBonus(
    tenantId: string,
    licenceName: string,
    explicit: number | undefined,
    mode: 'create' | 'update',
  ): Promise<number> {
    const mapped = mappedBonus(licenceName);
    if (mapped !== undefined) return mapped;

    const stored = await this.latestCustomBonus(tenantId, licenceName);
    const price = explicit !== undefined && Number.isInteger(explicit) && explicit >= 1 ? explicit : undefined;

    if (mode === 'create') {
      if (stored !== null) return stored;
      if (price === undefined) throw new BadRequestException('Unesite cenu nove licence.');
      return price;
    }

    if (price !== undefined) return price;
    if (stored !== null) return stored;
    throw new BadRequestException('Unesite cenu nove licence.');
  }

  private async latestCustomBonus(tenantId: string, licenceName: string): Promise<number | null> {
    const row = await this.prisma.soldDevice.findFirst({
      where: {
        tenantId,
        licenceName: { equals: licenceName.trim(), mode: 'insensitive' },
      },
      orderBy: { createdAt: 'desc' },
      select: { bonusAmount: true },
    });
    return row?.bonusAmount ?? null;
  }

  private toRow(row: {
    id: string;
    serialNo: string;
    name: string | null;
    licenceName: string;
    months: number;
    bonusAmount: number;
    description: string | null;
    createdAt: Date;
    user: { displayName: string | null; email: string };
  }) {
    return {
      id: row.id,
      serialNo: row.serialNo,
      name: row.name,
      licenceName: row.licenceName,
      months: row.months,
      bonusAmount: row.bonusAmount,
      description: row.description,
      createdAt: row.createdAt.toISOString(),
      enteredBy: row.user.displayName?.trim() || row.user.email,
    };
  }

  private can(
    userId: string,
    role: string,
    roleId: string | null | undefined,
    action: 'view' | 'edit',
  ) {
    return this.permissions.userHasPermission(userId, role, roleId, 'soldDevices', action);
  }
}
