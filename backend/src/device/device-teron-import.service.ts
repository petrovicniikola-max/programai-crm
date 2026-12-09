import { Injectable } from '@nestjs/common';
import { DeviceStatus, LicenceStatus } from '@prisma/client';
import ExcelJS from 'exceljs';
import { PrismaService } from '../prisma/prisma.service';
import { DistributorService } from '../distributor/distributor.service';

export const TERON_IMPORT_MAX_ROWS = 50000;

export interface TeronImportResult {
  created: number;
  updated: number;
  companiesCreated: number;
  distributorsCreated: number;
  licencesCreated: number;
  licencesUpdated: number;
  errors: { row: number; message: string }[];
}

const HEADER_ALIASES: Record<string, string[]> = {
  serialNo: ['serijski broj', 'serialno', 'serial no'],
  name: ['naziv uredjaja', 'naziv uređaja', 'naziv uredaja'],
  productName: ['proizvod', 'product'],
  model: ['model uredjaja', 'model uređaja', 'model'],
  status: ['status'],
  companyName: ['naziv korisnika', 'korisnik', 'companyname', 'company name'],
  distributorName: ['distributer', 'distributor'],
  mdmProfileName: ['mdm profil', 'mdm'],
  sufEnvironment: ['suf okruzenje', 'suf okruženje', 'suf'],
  paymentType: ['tip placanja', 'tip plaćanja', 'payment type'],
  licenceKey: ['bezbednosni element', 'bezbednosni', 'licence key'],
  /** Explicit sheet date column for Novi klijenti (preferred over validFrom). */
  tableDate: [
    'datum registracije',
    'datum aktivacije',
    'datum unosa',
    'datum kreiranja',
    'datum',
    'date',
  ],
  validFrom: ['vazenje od', 'važenje od', 'valid from'],
  validTo: ['vazenje do', 'važenje do', 'valid to'],
  licenceValidTo: ['vazenje licence', 'važenje licence', 'licence expiry'],
  eFakturaEnvironment: ['efaktura okruzenje', 'efaktura okruženje', 'efaktura'],
  accountSync: ['sinhronizacija racuna', 'sinhronizacija računa', 'account sync'],
  environment: ['okruzenje', 'okruženje', 'environment'],
};

function normalizeHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ');
}

function normalizeNameKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ');
}

function cellStr(v: unknown): string {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString();
  return String(v).trim();
}

function parseSerbianDate(raw: string): Date | null {
  const s = raw.trim();
  if (!s || s === '-') return null;
  const m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\.\s*(\d{1,2}):(\d{1,2}))?/);
  if (!m) {
    const iso = Date.parse(s);
    return Number.isNaN(iso) ? null : new Date(iso);
  }
  const day = parseInt(m[1], 10);
  const month = parseInt(m[2], 10) - 1;
  const year = parseInt(m[3], 10);
  const hour = m[4] != null ? parseInt(m[4], 10) : 0;
  const min = m[5] != null ? parseInt(m[5], 10) : 0;
  const d = new Date(year, month, day, hour, min);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Parse a Teron cell as Date (Excel Date, serial number, Serbian or ISO string). */
function parseCellDate(value: unknown): Date | null {
  if (value == null || value === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'object' && value !== null && 'result' in value) {
    return parseCellDate((value as { result: unknown }).result);
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Excel serial date (days since 1899-12-30)
    const ms = Date.UTC(1899, 11, 30) + value * 86400000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return parseSerbianDate(cellStr(value));
}

function getColDate(row: unknown[], col: Record<string, number>, field: string): Date | null {
  const i = col[field];
  if (i == null || i < 0 || i >= row.length) return null;
  return parseCellDate(row[i]);
}

/** Prefer explicit Datum column, else Važenje od. */
function rowTableDate(row: unknown[], col: Record<string, number>): Date | null {
  return getColDate(row, col, 'tableDate') || getColDate(row, col, 'validFrom');
}

function earlierDate(a: Date | null | undefined, b: Date | null | undefined): Date | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return a.getTime() <= b.getTime() ? a : b;
}

function mapDeviceStatus(raw: string): DeviceStatus {
  const s = raw.trim().toLowerCase();
  if (s === 'inactive' || s === 'neaktivan') return 'INACTIVE';
  if (s === 'retired' || s === 'povucen' || s === 'povučen') return 'RETIRED';
  return 'ACTIVE';
}

function mapLicenceStatus(validTo: Date | null): LicenceStatus {
  if (!validTo) return 'ACTIVE';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return validTo < today ? 'EXPIRED' : 'ACTIVE';
}

function buildColumnMap(headers: string[]): Record<string, number> {
  const normHeaders = headers.map(normalizeHeader);
  const col: Record<string, number> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const idx = normHeaders.findIndex((h) => aliases.some((a) => h === a || h.includes(a)));
    col[field] = idx >= 0 ? idx : -1;
  }
  return col;
}

function getCol(row: unknown[], col: Record<string, number>, field: string): string {
  const i = col[field];
  if (i == null || i < 0 || i >= row.length) return '';
  return cellStr(row[i]);
}

@Injectable()
export class DeviceTeronImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly distributorService: DistributorService,
  ) {}

  async importFromExcel(
    tenantId: string,
    userId: string,
    fileBuffer: Buffer,
  ): Promise<TeronImportResult> {
    const result: TeronImportResult = {
      created: 0,
      updated: 0,
      companiesCreated: 0,
      distributorsCreated: 0,
      licencesCreated: 0,
      licencesUpdated: 0,
      errors: [],
    };

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(fileBuffer as any);
    const sheet = wb.worksheets[0];
    if (!sheet) {
      result.errors.push({ row: 0, message: 'Excel fajl nema listova.' });
      return result;
    }

    const rows: unknown[][] = [];
    sheet.eachRow((row) => {
      const vals: unknown[] = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        vals[colNumber - 1] = cell.value;
      });
      rows.push(vals);
    });

    if (rows.length < 2) {
      result.errors.push({ row: 0, message: 'Fajl mora imati zaglavlje i bar jedan red podataka.' });
      return result;
    }

    const headerRow = rows[0].map((c) => cellStr(c));
    const col = buildColumnMap(headerRow);
    if ((col.serialNo ?? -1) < 0) {
      result.errors.push({ row: 1, message: 'Kolona "Serijski broj" nije pronađena u zaglavlju.' });
      return result;
    }

    const dataRows = rows.slice(1).filter((r) => r.some((c) => cellStr(c) !== ''));
    if (dataRows.length > TERON_IMPORT_MAX_ROWS) {
      result.errors.push({
        row: 0,
        message: `Maksimalno dozvoljeno ${TERON_IMPORT_MAX_ROWS} redova (fajl ima ${dataRows.length}).`,
      });
      return result;
    }

    const companyByKey = new Map<string, { id: string; tableDate: Date | null }>();
    const existingCompanies = await this.prisma.company.findMany({
      where: { tenantId },
      select: { id: true, name: true, tableDate: true },
    });
    for (const c of existingCompanies) {
      companyByKey.set(normalizeNameKey(c.name), { id: c.id, tableDate: c.tableDate });
    }
    let companySeq = existingCompanies.length;

    const distributorByKey = new Map<string, string>();
    const existingDistributors = await this.prisma.distributor.findMany({
      where: { tenantId },
      select: { id: true, name: true },
    });
    for (const d of existingDistributors) {
      distributorByKey.set(normalizeNameKey(d.name), d.id);
    }

    const resolveCompany = async (
      displayName: string,
      sheetDate?: Date | null,
    ): Promise<string | null> => {
      const trimmed = displayName.trim();
      if (!trimmed || trimmed === '-') return null;
      const key = normalizeNameKey(trimmed);
      const cached = companyByKey.get(key);
      if (cached) {
        const next = earlierDate(cached.tableDate, sheetDate);
        if (next && cached.tableDate?.getTime() !== next.getTime()) {
          await this.prisma.company.update({
            where: { id: cached.id },
            data: { tableDate: next },
          });
          cached.tableDate = next;
        }
        return cached.id;
      }

      const matches = await this.prisma.company.findMany({
        where: { tenantId, name: { equals: trimmed, mode: 'insensitive' } },
        select: { id: true, name: true, tableDate: true },
      });
      if (matches.length === 1) {
        const next = earlierDate(matches[0].tableDate, sheetDate);
        if (next && matches[0].tableDate?.getTime() !== next.getTime()) {
          await this.prisma.company.update({
            where: { id: matches[0].id },
            data: { tableDate: next },
          });
        }
        companyByKey.set(key, { id: matches[0].id, tableDate: next ?? matches[0].tableDate });
        return matches[0].id;
      }

      companySeq += 1;
      const created = await this.prisma.company.create({
        data: {
          tenantId,
          key: `C-${String(companySeq).padStart(6, '0')}`,
          name: trimmed,
          tableDate: sheetDate ?? undefined,
        },
      });
      companyByKey.set(key, { id: created.id, tableDate: created.tableDate });
      result.companiesCreated += 1;
      return created.id;
    };

    const resolveDistributor = async (displayName: string): Promise<string | null> => {
      const trimmed = displayName.trim();
      if (!trimmed || trimmed === '-') return null;
      const key = normalizeNameKey(trimmed);
      const cached = distributorByKey.get(key);
      if (cached) return cached;

      const { id, created } = await this.distributorService.findOrCreateByName(tenantId, trimmed);
      distributorByKey.set(key, id);
      if (created) result.distributorsCreated += 1;
      return id;
    };

    for (let i = 0; i < dataRows.length; i++) {
      const rowNum = i + 2;
      const row = dataRows[i];
      try {
        const serialNo = getCol(row, col, 'serialNo');
        if (!serialNo) {
          result.errors.push({ row: rowNum, message: 'Serijski broj je obavezan.' });
          continue;
        }

        const sheetDate = rowTableDate(row, col);
        const companyName = getCol(row, col, 'companyName');
        const distributorName = getCol(row, col, 'distributorName');
        const companyId = companyName ? await resolveCompany(companyName, sheetDate) : null;
        const distributorId = distributorName ? await resolveDistributor(distributorName) : null;

        const nameRaw = getCol(row, col, 'name');
        const name = nameRaw && nameRaw !== '-' ? nameRaw : null;
        const model = getCol(row, col, 'model') || null;
        const status = mapDeviceStatus(getCol(row, col, 'status') || 'aktivan');
        const mdmProfileName = getCol(row, col, 'mdmProfileName') || null;
        const sufEnvironment = getCol(row, col, 'sufEnvironment') || getCol(row, col, 'environment') || null;
        const eFakturaEnvironment = getCol(row, col, 'eFakturaEnvironment') || null;
        const paymentType = getCol(row, col, 'paymentType') || null;
        const accountSyncRaw = getCol(row, col, 'accountSync');
        const accountSync =
          accountSyncRaw && accountSyncRaw !== '-'
            ? accountSyncRaw.toLowerCase().includes('uklj')
              ? 'uključena'
              : accountSyncRaw.toLowerCase().includes('iskl')
                ? 'isključena'
                : accountSyncRaw
            : null;
        const testDevice =
          (name?.toLowerCase().includes('test') ?? false) ||
          (companyName?.toLowerCase().includes('test') ?? false);

        const deviceData = {
          companyId,
          distributorId,
          name,
          model: model || null,
          status,
          mdmProfileName: mdmProfileName || null,
          sufEnvironment: sufEnvironment || null,
          eFakturaEnvironment: eFakturaEnvironment || null,
          paymentType: paymentType || null,
          accountSync,
          testDevice,
        };

        const existing = await this.prisma.device.findUnique({
          where: { tenantId_serialNo: { tenantId, serialNo } },
        });

        let deviceId: string;
        if (existing) {
          const nextTableDate = earlierDate(existing.tableDate, sheetDate);
          await this.prisma.device.update({
            where: { id: existing.id },
            data: {
              ...deviceData,
              ...(nextTableDate &&
              existing.tableDate?.getTime() !== nextTableDate.getTime()
                ? { tableDate: nextTableDate }
                : {}),
            },
          });
          deviceId = existing.id;
          result.updated += 1;
        } else {
          const created = await this.prisma.device.create({
            data: {
              tenantId,
              serialNo,
              ...deviceData,
              tableDate: sheetDate ?? new Date(),
            },
          });
          deviceId = created.id;
          result.created += 1;
        }

        const productName = getCol(row, col, 'productName') || 'Teron POS';
        const licenceKeyRaw = getCol(row, col, 'licenceKey');
        const licenceKey = licenceKeyRaw && licenceKeyRaw !== '-' ? licenceKeyRaw : null;
        let validTo =
          getColDate(row, col, 'licenceValidTo') || getColDate(row, col, 'validTo');
        const validFrom = getColDate(row, col, 'validFrom');

        if (!validTo && !validFrom && !licenceKey) continue;
        if (!validTo) validTo = validFrom ? new Date(validFrom.getTime()) : new Date();
        if (validFrom && validTo < validFrom) validTo = validFrom;

        const licenceCompanyId = companyId;
        if (!licenceCompanyId) continue;

        const existingLicence = await this.prisma.licence.findFirst({
          where: {
            tenantId,
            deviceId,
            productName,
          },
          orderBy: { updatedAt: 'desc' },
        });

        const licenceStatus = mapLicenceStatus(validTo);
        if (existingLicence) {
          await this.prisma.licence.update({
            where: { id: existingLicence.id },
            data: {
              companyId: licenceCompanyId,
              licenceKey,
              validFrom,
              validTo,
              status: licenceStatus,
            },
          });
          result.licencesUpdated += 1;
        } else {
          const licence = await this.prisma.licence.create({
            data: {
              tenantId,
              companyId: licenceCompanyId,
              deviceId,
              productName,
              licenceKey,
              validFrom,
              validTo,
              status: licenceStatus,
            },
          });
          await this.prisma.licenceEvent.create({
            data: {
              tenantId,
              licenceId: licence.id,
              type: 'CREATED',
              createdByUserId: userId,
            },
          });
          result.licencesCreated += 1;
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        result.errors.push({ row: rowNum, message: msg });
      }
    }

    return result;
  }
}
