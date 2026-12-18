import { Controller, Get, Param } from '@nestjs/common';
import { DishQrService } from './dish-qr.service';

@Controller('public/dish-qr')
export class PublicDishQrController {
  constructor(private readonly qr: DishQrService) {}

  @Get(':token')
  detail(@Param('token') token: string) {
    return this.qr.publicDetail(token);
  }
}

/** Public preview is limited to currently published menu dishes; no student data. */
@Controller('public/menu-dish')
export class PublicMenuDishController {
  constructor(private readonly qr: DishQrService) {}

  @Get(':revisionItemId/:ageGroupId')
  detail(@Param('revisionItemId') itemId: string, @Param('ageGroupId') groupId: string) {
    return this.qr.publicMenuDish(itemId, groupId);
  }
}
