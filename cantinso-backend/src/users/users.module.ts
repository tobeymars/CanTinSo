import { Module } from '@nestjs/common';
import { RolesGuard } from '../common/roles.guard';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { GuardianManagementService } from './guardian-management.service';
import { CentralKitchenManagementService } from './central-kitchen-management.service';
import { AccountManagementService } from './account-management.service';

@Module({
  controllers: [UsersController],
  providers: [UsersService, GuardianManagementService, CentralKitchenManagementService, AccountManagementService, RolesGuard],
})
export class UsersModule {}
