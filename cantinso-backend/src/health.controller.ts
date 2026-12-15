import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service';

/** Minimal, non-sensitive readiness probe for the API and its database. */
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async status(): Promise<{status:'ok'}> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {status:'ok'};
    } catch {
      throw new ServiceUnavailableException('Service temporarily unavailable');
    }
  }
}
