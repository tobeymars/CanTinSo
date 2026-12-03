import { Module } from '@nestjs/common';
import { RolesGuard } from '../common/roles.guard';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { GuardianManagementService } from './guardian-management.service';

@Module({
  controllers: [UsersController],
  providers: [UsersService, GuardianManagementService, RolesGuard],
})
export class UsersModule {}
