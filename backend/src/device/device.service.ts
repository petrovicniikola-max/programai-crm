import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { DeviceStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../settings/audit-log.service';
import { CreateDeviceDto } from './dto/create-device.dto';
import { UpdateDeviceDto } from './dto/update-device.dto';
import { ListDevicesQueryDto } from './dto/list-devices-query.dto';
import { DistributorService } from '../distributor/distributor.service';

const BELGRADE_TZ = 'Europe/Belgrade';
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

function computeSubDistributorName(distributorName?: string | null): string | null {
  const n = (distributorName ?? '').trim();
  const idx = n.indexOf('/');
  if (idx === -1) return null;
  const sub = n.slice(idx + 1).trim();
  return sub || null;
}

/** Calendar month key (YYYY-MM) in Europe/Belgrade for an instant. */
export function belgradeMonthKeyFromDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BELGRADE_TZ,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  return `${year}-${month}`;
}

/** Current calendar month key (YYYY-MM) in Europe/Belgrade. */
export function belgradeCurrentMonthKey(now = new Date()): string {
  return belgradeMonthKeyFromDate(now);
}

/** Last selectable month for Novi klijenti month/year picker. */
export const NEW_GROWTH_LATEST_MONTH = '2030-12';

/**
 * Convert a Europe/Belgrade wall-clock local time to a UTC Date
 * (handles CET/CEST without an external timezone library).
 */
function belgradeLocalToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
): Date {
  const wantedAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: BELGRADE_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const wallAsUtc = (instantMs: number) => {
    const parts = Object.fromEntries(
      dtf
        .formatToParts(new Date(instantMs))
        .filter((p) => p.type !== 'literal')
        .map((p) => [p.type, p.value]),
    );
    return Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    );
  };
  let guess = wantedAsUtc;
  for (let i = 0; i < 3; i++) {
    const offset = wallAsUtc(guess) - guess;
    guess = wantedAsUtc - offset;
  }
  return new Date(guess);
}

/** Inclusive start / exclusive end of calendar month in Europe/Belgrade. */
export function belgradeMonthRange(month: string): { gte: Date; lt: Date } {
  const match = MONTH_RE.exec(month);
  if (!match) {
    throw new BadRequestException('Mesec mora biti u obliku YYYY-MM');
  }
  const year = Number(match[1]);
  const mon = Number(match[2]);
  const gte = belgradeLocalToUtc(year, mon, 1, 0, 0, 0);
  const nextMonth = mon === 12 ? 1 : mon + 1;
  const nextYear = mon === 12 ? year + 1 : year;
  const lt = belgradeLocalToUtc(nextYear, nextMonth, 1, 0, 0, 0);
  return { gte, lt };
}

@Injectable()
export class DeviceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogService,
    private readonly distributors: DistributorService,
  ) {}

  async create(tenantId: string, userId: string, dto: CreateDeviceDto) {
    const serialNo = dto.serialNo?.trim() || null;
    if (serialNo) {
      const existing = await this.prisma.device.findUnique({
        where: { tenantId_serialNo: { tenantId, serialNo } },
      });
      if (existing) throw new ConflictException('Device with this serial number already exists');
    }
    let subDistributorName =
      dto.subDistributorName !== undefined ? (dto.subDistributorName?.trim() || null) : null;
    if (!subDistributorName && dto.distributorId) {
      const dist = await this.prisma.distributor.findFirst({
        where: { id: dto.distributorId, tenantId },
        select: { name: true },
      });
      subDistributorName = computeSubDistributorName(dist?.name ?? null);
    }

    const device = await this.prisma.device.create({
      data: {
        tenantId,
        companyId: dto.companyId || null,
        distributorId: dto.distributorId || null,
        subDistributorName,
        name: dto.name?.trim() || null,
        model: dto.model?.trim() || null,
        serialNo,
        status: dto.status ?? 'ACTIVE',
        notes: dto.notes?.trim() || null,
        testDevice: dto.testDevice ?? false,
        dpu: dto.dpu ?? false,
        sufEnvironment: dto.sufEnvironment?.trim() || null,
        eFakturaEnvironment: dto.eFakturaEnvironment?.trim() || null,
        paymentType: dto.paymentType?.trim() || null,
        accountSync: dto.accountSync?.trim() || null,
        teronPaymentGateway: dto.teronPaymentGateway ?? false,
        mdmProfileName: dto.mdmProfileName?.trim() || null,
      },
      include: { company: true, distributor: true },
    });
    await this.audit.log({
      tenantId,
      actorUserId: userId,
      action: 'CREATE_DEVICE',
      entityType: 'Device',
      entityId: device.id,
      metadata: { name: device.name, serialNo: device.serialNo },
    });
    return device;
  }

  async findAll(tenantId: string, query: ListDevicesQueryDto) {
    const where: {
      tenantId: string;
      id?: { in: string[] };
      companyId?: string;
      distributorId?: string | { in: string[] };
      status?: DeviceStatus;
      OR?: Array<Record<string, unknown>>;
      createdAt?: { gte?: Date; lte?: Date };
    } = { tenantId };
    if (query.ids && Array.isArray(query.ids) && query.ids.length > 0) {
      where.id = { in: query.ids };
    }
    if (query.companyId) where.companyId = query.companyId;
    if (query.distributorId) {
      const resolved = await this.distributors.resolveDistributorIdsForDeviceFilter(
        tenantId,
        query.distributorId,
      );
      where.distributorId =
        resolved.distributorIds.length > 1 ? { in: resolved.distributorIds } : query.distributorId;
    }
    if (query.status) where.status = query.status as DeviceStatus;
    const search = query.search?.trim();
    if (search) {
      where.OR = [
        { serialNo: { contains: search, mode: 'insensitive' } },
        { name: { contains: search, mode: 'insensitive' } },
        { model: { contains: search, mode: 'insensitive' } },
        { company: { name: { contains: search, mode: 'insensitive' } } },
        { distributor: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }
    if (query.createdAtFrom || query.createdAtTo) {
      where.createdAt = {};
      if (query.createdAtFrom) where.createdAt.gte = new Date(query.createdAtFrom);
      if (query.createdAtTo) where.createdAt.lte = new Date(query.createdAtTo);
    }
    return this.prisma.device.findMany({
      where,
      include: { company: true, distributor: true },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async findOne(tenantId: string, id: string) {
    const device = await this.prisma.device.findFirst({
      where: { id, tenantId },
      include: { company: true, distributor: true },
    });
    if (!device) throw new NotFoundException('Device not found');
    return device;
  }

  async update(tenantId: string, userId: string, id: string, dto: UpdateDeviceDto) {
    await this.findOne(tenantId, id);
    const serialNo = dto.serialNo !== undefined ? (dto.serialNo?.trim() || null) : undefined;
    if (serialNo !== undefined) {
      const existing = await this.prisma.device.findFirst({
        where: {
          tenantId,
          serialNo,
          id: { not: id },
        },
      });
      if (existing) throw new ConflictException('Device with this serial number already exists');
    }
    const data: Record<string, unknown> = {};
    if (dto.companyId !== undefined) data.companyId = dto.companyId || null;
    if (dto.distributorId !== undefined) data.distributorId = dto.distributorId || null;
    if (dto.subDistributorName !== undefined) {
      data.subDistributorName = dto.subDistributorName?.trim() || null;
    } else if (dto.distributorId !== undefined) {
      // distributor changed but sub-distributor not explicitly set -> recompute from distributor name
      if (dto.distributorId) {
        const dist = await this.prisma.distributor.findFirst({
          where: { id: dto.distributorId, tenantId },
          select: { name: true },
        });
        data.subDistributorName = computeSubDistributorName(dist?.name ?? null);
      } else {
        data.subDistributorName = null;
      }
    }
    if (dto.name !== undefined) data.name = dto.name?.trim() || null;
    if (dto.model !== undefined) data.model = dto.model?.trim() || null;
    if (dto.serialNo !== undefined) data.serialNo = serialNo ?? undefined;
    if (dto.status !== undefined) data.status = dto.status;
    if (dto.notes !== undefined) data.notes = dto.notes?.trim() || null;
    if (dto.testDevice !== undefined) data.testDevice = dto.testDevice;
    if (dto.dpu !== undefined) data.dpu = dto.dpu;
    if (dto.sufEnvironment !== undefined) data.sufEnvironment = dto.sufEnvironment?.trim() || null;
    if (dto.eFakturaEnvironment !== undefined) data.eFakturaEnvironment = dto.eFakturaEnvironment?.trim() || null;
    if (dto.paymentType !== undefined) data.paymentType = dto.paymentType?.trim() || null;
    if (dto.accountSync !== undefined) data.accountSync = dto.accountSync?.trim() || null;
    if (dto.teronPaymentGateway !== undefined) data.teronPaymentGateway = dto.teronPaymentGateway;
    if (dto.mdmProfileName !== undefined) data.mdmProfileName = dto.mdmProfileName?.trim() || null;
    const device = await this.prisma.device.update({
      where: { id },
      data: data as object,
      include: { company: true, distributor: true },
    });
    await this.audit.log({
      tenantId,
      actorUserId: userId,
      action: 'UPDATE_DEVICE',
      entityType: 'Device',
      entityId: id,
      metadata: data,
    });
    return device;
  }

  async remove(tenantId: string, userId: string, id: string) {
    await this.findOne(tenantId, id);
    await this.prisma.device.delete({ where: { id } });
    await this.audit.log({
      tenantId,
      actorUserId: userId,
      action: 'DELETE_DEVICE',
      entityType: 'Device',
      entityId: id,
    });
    return { deleted: true };
  }

  async findLicences(tenantId: string, deviceId: string) {
    await this.findOne(tenantId, deviceId);
    return this.prisma.licence.findMany({
      where: { tenantId, deviceId },
      include: { company: true, device: true },
      orderBy: { validTo: 'asc' },
    });
  }

  async stats(tenantId: string) {
    const activeCount = await this.prisma.device.count({
      where: { tenantId, status: 'ACTIVE' },
    });
    return { activeCount };
  }

  /**
   * Monthly growth by Teron sheet date (tableDate / Važenje od), not import time.
   * New company = first company date also in the month (else existing client + new device).
   * Churned = last Licence.validTo falls in the month (no coverage after month end).
   */
  async newGrowth(tenantId: string, monthParam?: string) {
    const currentMonth = belgradeCurrentMonthKey();
    const [earliestDeviceByTable, earliestDeviceByCreated, earliestCompanyByTable, earliestCompanyByCreated] =
      await Promise.all([
        this.prisma.device.findFirst({
          where: { tenantId, tableDate: { not: null } },
          orderBy: { tableDate: 'asc' },
          select: { tableDate: true },
        }),
        this.prisma.device.findFirst({
          where: { tenantId },
          orderBy: { createdAt: 'asc' },
          select: { createdAt: true },
        }),
        this.prisma.company.findFirst({
          where: { tenantId, tableDate: { not: null } },
          orderBy: { tableDate: 'asc' },
          select: { tableDate: true },
        }),
        this.prisma.company.findFirst({
          where: { tenantId },
          orderBy: { createdAt: 'asc' },
          select: { createdAt: true },
        }),
      ]);

    const earliestDates = [
      earliestDeviceByTable?.tableDate,
      earliestDeviceByCreated?.createdAt,
      earliestCompanyByTable?.tableDate,
      earliestCompanyByCreated?.createdAt,
    ].filter((d): d is Date => d instanceof Date);
    const earliestMonth =
      earliestDates.length > 0
        ? belgradeMonthKeyFromDate(new Date(Math.min(...earliestDates.map((d) => d.getTime()))))
        : currentMonth;
    const latestMonth = NEW_GROWTH_LATEST_MONTH;

    let month = monthParam?.trim() || currentMonth;
    if (!MONTH_RE.test(month)) {
      throw new BadRequestException('Mesec mora biti u obliku YYYY-MM');
    }
    if (month < earliestMonth) month = earliestMonth;
    if (month > latestMonth) month = latestMonth;

    const { gte, lt } = belgradeMonthRange(month);
    /** Match rows whose sheet date (or createdAt fallback) falls in the month. */
    const inMonth = {
      OR: [{ tableDate: { gte, lt } }, { tableDate: null, createdAt: { gte, lt } }],
    };

    const dateInMonth = (d: Date) => d.getTime() >= gte.getTime() && d.getTime() < lt.getTime();

    const [devices, churnRows] = await Promise.all([
      this.prisma.device.findMany({
        where: { tenantId, ...inMonth },
        include: {
          company: { select: { id: true, name: true, tableDate: true, createdAt: true } },
          distributor: { select: { name: true } },
        },
        orderBy: [{ tableDate: 'desc' }, { createdAt: 'desc' }],
      }),
      // Last Teron licence validTo in month ⇒ no coverage after month end.
      this.prisma.$queryRaw<Array<{ companyId: string; name: string; lastValidTo: Date }>>`
        SELECT c.id AS "companyId", c.name AS name, MAX(l."validTo") AS "lastValidTo"
        FROM "Licence" l
        INNER JOIN "Company" c ON c.id = l."companyId"
        WHERE l."tenantId" = ${tenantId}
        GROUP BY c.id, c.name
        HAVING MAX(l."validTo") >= ${gte} AND MAX(l."validTo") < ${lt}
        ORDER BY MAX(l."validTo") DESC
      `,
    ]);

    const mappedDevices = devices.map((d) => {
      const effective = d.tableDate ?? d.createdAt;
      const companyFirst = d.company
        ? (d.company.tableDate ?? d.company.createdAt)
        : null;
      const isNewCompany = companyFirst != null && dateInMonth(companyFirst);
      return {
        id: d.id,
        serialNo: d.serialNo ?? '',
        name: d.name,
        status: d.status,
        tableDate: effective.toISOString(),
        createdAt: effective.toISOString(),
        companyId: d.company?.id ?? null,
        companyName: d.company?.name ?? null,
        distributorName: d.distributor?.name ?? null,
        isNewCompany,
      };
    });

    const newCompanyIds = new Set(
      mappedDevices.filter((d) => d.isNewCompany && d.companyId).map((d) => d.companyId as string),
    );

    const churnedCompanies = churnRows.map((row) => ({
      id: row.companyId,
      name: row.name,
      lastValidTo: new Date(row.lastValidTo).toISOString(),
    }));

    return {
      month,
      earliestMonth,
      latestMonth,
      newDevicesCount: mappedDevices.length,
      newCompaniesCount: newCompanyIds.size,
      devices: mappedDevices,
      churnedCompaniesCount: churnedCompanies.length,
      churnedCompanies,
    };
  }

  /** CSV export with same filters as findAll */
  async exportCsv(tenantId: string, query: ListDevicesQueryDto): Promise<string> {
    const devices = await this.findAll(tenantId, query);
    const header =
      'companyId,companyName,distributorName,name,model,serialNo,status,notes,createdAt,updatedAt';
    const lines = devices.map(
      (d) =>
        [
          d.companyId ?? '',
          escapeCsv(d.company?.name ?? ''),
          escapeCsv(d.distributor?.name ?? ''),
          escapeCsv(d.name ?? ''),
          escapeCsv(d.model ?? ''),
          escapeCsv(d.serialNo ?? ''),
          d.status,
          escapeCsv(d.notes ?? ''),
          d.createdAt.toISOString(),
          d.updatedAt.toISOString(),
        ].join(','),
    );
    return [header, ...lines].join('\r\n');
  }

  /** CSV template for import (header + one example row) */
  getImportTemplateCsv(): string {
    const header = 'companyId,companyName,distributorName,name,model,serialNo,status,notes';
    const example =
      ',Moja Kompanija,Moj Distributer,Primer uređaj,Model X,SN001,ACTIVE,Primer napomena';
    return [header, example].join('\r\n');
  }

  /** Import devices from CSV file. Returns created count and per-row errors. */
  async importFromCsv(
    tenantId: string,
    userId: string,
    fileBuffer: Buffer,
  ): Promise<{ created: number; errors: { row: number; message: string }[] }> {
    const MAX_ROWS = 25000;
    const errors: { row: number; message: string }[] = [];
    let created = 0;
    const raw = fileBuffer.toString('utf-8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = raw.split('\n').map((s) => s.trim()).filter(Boolean);
    if (lines.length < 2) {
      return { created: 0, errors: [{ row: 0, message: 'CSV mora imati zaglavlje i bar jedan red podataka.' }] };
    }
    const headerLine = lines[0];
    const dataLines = lines.slice(1);
    if (dataLines.length > MAX_ROWS) {
      return { created: 0, errors: [{ row: 0, message: `Maksimalno dozvoljeno ${MAX_ROWS} redova.` }] };
    }
    const headerCols = parseCsvLine(headerLine);
    const col = (name: string) => {
      const i = headerCols.findIndex((h) => h.toLowerCase() === name.toLowerCase());
      return i >= 0 ? i : -1;
    };
    const idx = {
      companyId: col('companyId'),
      companyName: col('companyName'),
      distributorName: col('distributorName'),
      name: col('name'),
      model: col('model'),
      serialNo: col('serialNo'),
      status: col('status'),
      notes: col('notes'),
    };
    const statusSet = new Set<string>(['ACTIVE', 'INACTIVE', 'RETIRED']);

    for (let i = 0; i < dataLines.length; i++) {
      const rowNum = i + 2; // 1-based, + header
      const cells = parseCsvLine(dataLines[i]);
      const get = (k: keyof typeof idx) =>
        idx[k] >= 0 && cells[idx[k]] !== undefined ? String(cells[idx[k]]).trim() : '';
      const rawCompanyId = get('companyId') || null;
      const companyName = get('companyName') || null;
      const distributorName = get('distributorName') || null;
      const name = get('name') || null;
      const model = get('model') || null;
      const serialNo = get('serialNo') || null;
      const statusRaw = get('status') || 'ACTIVE';
      const status = statusSet.has(statusRaw) ? (statusRaw as DeviceStatus) : 'ACTIVE';
      const notes = get('notes') || null;

      let companyId: string | null = rawCompanyId;
      if (companyId) {
        const company = await this.prisma.company.findFirst({ where: { id: companyId, tenantId } });
        if (!company) {
          errors.push({ row: rowNum, message: `Kompanija sa ID "${companyId}" nije pronađena.` });
          continue;
        }
      } else if (companyName) {
        const matches = await this.prisma.company.findMany({
          where: { tenantId, name: { equals: companyName, mode: 'insensitive' } },
        });
        if (matches.length === 0) {
          errors.push({ row: rowNum, message: `Kompanija sa nazivom "${companyName}" nije pronađena.` });
          continue;
        }
        if (matches.length > 1) {
          errors.push({
            row: rowNum,
            message: `Više kompanija sa nazivom "${companyName}". Koristi companyId ili precizniji naziv.`,
          });
          continue;
        }
        companyId = matches[0].id;
      }

      let distributorId: string | null = null;
      if (distributorName) {
        const distMatches = await this.prisma.distributor.findMany({
          where: { tenantId, name: { equals: distributorName, mode: 'insensitive' } },
        });
        if (distMatches.length === 1) {
          distributorId = distMatches[0].id;
        } else if (distMatches.length > 1) {
          errors.push({
            row: rowNum,
            message: `Više distributera sa nazivom "${distributorName}".`,
          });
          continue;
        } else {
          errors.push({
            row: rowNum,
            message: `Distributer "${distributorName}" nije pronađen. Uvezi Teron Excel ili kreiraj distributera.`,
          });
          continue;
        }
      }

      try {
        await this.create(tenantId, userId, {
          companyId: companyId || undefined,
          distributorId: distributorId || undefined,
          name: name || undefined,
          model: model || undefined,
          serialNo: serialNo || undefined,
          status,
          notes: notes || undefined,
        });
        created++;
      } catch (e: any) {
        errors.push({ row: rowNum, message: e?.message ?? String(e) });
      }
    }
    return { created, errors };
  }
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === '"') {
      let val = '';
      i++;
      while (i < line.length) {
        if (line[i] === '"') {
          i++;
          if (line[i] === '"') {
            val += '"';
            i++;
          } else break;
        } else {
          val += line[i];
          i++;
        }
      }
      out.push(val);
      if (line[i] === ',') i++;
    } else {
      let val = '';
      while (i < line.length && line[i] !== ',') {
        val += line[i];
        i++;
      }
      out.push(val.trim());
      if (line[i] === ',') i++;
    }
  }
  return out;
}

function escapeCsv(val: string): string {
  if (/[,"\r\n]/.test(val)) return `"${val.replace(/"/g, '""')}"`;
  return val;
}
