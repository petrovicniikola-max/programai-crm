import { Body, Controller, Get, Header, Param, Patch, Post, Query, Res, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { TenantGuard } from '../auth/guards/tenant.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { SoldDevicesService } from './sold-devices.service';
import { CreateSoldDeviceDto } from './dto/create-sold-device.dto';

@ApiTags('sold-devices')
@Controller('sold-devices')
@UseGuards(JwtAuthGuard, TenantGuard)
@ApiBearerAuth()
export class SoldDevicesController {
  constructor(private readonly devices: SoldDevicesService) {}

  @Get()
  @ApiOperation({ summary: 'Lista prodatih uređaja' })
  list(
    @CurrentUser('tenantId') tenantId: string,
    @CurrentUser('userId') userId: string,
    @CurrentUser('role') role: string,
    @CurrentUser('roleId') roleId: string | undefined,
  ) {
    return this.devices.list(tenantId, userId, role, roleId);
  }

  @Get('export')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Excel tabela prodatih uređaja za izabrani mesec' })
  async exportMonth(
    @CurrentUser('tenantId') tenantId: string,
    @CurrentUser('userId') userId: string,
    @CurrentUser('role') role: string,
    @CurrentUser('roleId') roleId: string | undefined,
    @Query('month') month: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { buffer, filename } = await this.devices.exportMonth(tenantId, userId, role, roleId, month ?? '');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return new StreamableFile(buffer);
  }

  @Post()
  @ApiOperation({ summary: 'Unos prodatog uređaja' })
  create(
    @CurrentUser('tenantId') tenantId: string,
    @CurrentUser('userId') userId: string,
    @CurrentUser('role') role: string,
    @CurrentUser('roleId') roleId: string | undefined,
    @Body() dto: CreateSoldDeviceDto,
  ) {
    return this.devices.create(tenantId, userId, role, roleId, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Izmena prodatog uređaja' })
  update(
    @CurrentUser('tenantId') tenantId: string,
    @CurrentUser('userId') userId: string,
    @CurrentUser('role') role: string,
    @CurrentUser('roleId') roleId: string | undefined,
    @Param('id') id: string,
    @Body() dto: CreateSoldDeviceDto,
  ) {
    return this.devices.update(tenantId, userId, role, roleId, id, dto);
  }
}
