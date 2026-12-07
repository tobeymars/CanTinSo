import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { CurrentUser } from '../common/current-user.decorator';
import type { AuthUser } from '../common/current-user.decorator';
import { ProductCatalogService } from './product-catalog.service';

@Controller('supply/:kitchenId/products')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN', 'SCHOOL_ADMIN', 'UBND_ADMIN')
export class ProductCatalogController {
  constructor(private readonly products: ProductCatalogService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Param('kitchenId') kitchenId: string) {
    return this.products.list(user, kitchenId);
  }

  @Post()
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  create(@CurrentUser() user: AuthUser, @Param('kitchenId') kitchenId: string, @Body() body: unknown) {
    return this.products.save(user, kitchenId, body);
  }

  @Patch(':productId')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  update(@CurrentUser() user: AuthUser, @Param('kitchenId') kitchenId: string,
    @Param('productId') productId: string, @Body() body: unknown) {
    return this.products.save(user, kitchenId, body, productId);
  }

  @Patch(':productId/status')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  status(@CurrentUser() user: AuthUser, @Param('kitchenId') kitchenId: string,
    @Param('productId') productId: string, @Body() body: { isActive?: unknown }) {
    return this.products.setStatus(user, kitchenId, productId, body?.isActive);
  }
}
