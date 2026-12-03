import { Injectable } from "@nestjs/common";
import { AuthUser } from "../common/current-user.decorator";
import { CreateUserDto } from "./dto/create-user.dto";
import { UpdateUserDto } from "./dto/update-user.dto";
import { CreateCentralKitchenDto } from "./dto/create-central-kitchen.dto";
import { GuardianManagementService } from "./guardian-management.service";
import { CentralKitchenManagementService } from "./central-kitchen-management.service";
import { AccountManagementService } from "./account-management.service";
import { SchoolKitchenProviderService } from "./school-kitchen-provider.service";
import { KitchenShiftTasksService } from "./kitchen-shift-tasks.service";

@Injectable()
export class UsersService {
  constructor(private readonly guardians: GuardianManagementService, private readonly centralKitchens: CentralKitchenManagementService, private readonly accounts: AccountManagementService, private readonly kitchenProviders: SchoolKitchenProviderService, private readonly shiftTasks: KitchenShiftTasksService) {}

  // Compatibility facade: existing UsersController endpoints and response
  // contracts remain unchanged while guardian workflows live in their own service.
  eligibleGuardianStudents(actor: AuthUser) {
    return this.guardians.eligibleGuardianStudents(actor);
  }

  parentRoster(actor: AuthUser) {
    return this.guardians.parentRoster(actor);
  }

  registerGuardian(actor: AuthUser, input: { email?: string; fullName?: string; studentIds?: string[] }) {
    return this.guardians.registerGuardian(actor, input);
  }

  unlinkGuardian(actor: AuthUser, linkId: string) {
    return this.guardians.unlinkGuardian(actor, linkId);
  }

  list(user: AuthUser) {
    return this.accounts.list(user);
  }

  create(actor: AuthUser, dto: CreateUserDto) {
    return this.accounts.create(actor, dto);
  }

  // Stable compatibility facade for the existing UsersController routes.
  getMyKitchen(actor: AuthUser) {
    return this.kitchenProviders.getMyKitchen(actor);
  }

  readKitchenShiftTasks(actor: AuthUser, date: string, role: string) {
    return this.shiftTasks.readKitchenShiftTasks(actor, date, role);
  }

  updateKitchenShiftTask(actor: AuthUser, date: string, role: string, taskId: string, body: { completed?: unknown }) {
    return this.shiftTasks.updateKitchenShiftTask(actor, date, role, taskId, body);
  }

  // Compatibility facade: public controller methods and API contracts remain intact.
  listCentralKitchens(actor: AuthUser) {
    return this.centralKitchens.listCentralKitchens(actor);
  }

  assignCentralKitchenSchools(actor: AuthUser, kitchenId: string, schoolIds: unknown) {
    return this.centralKitchens.assignCentralKitchenSchools(actor, kitchenId, schoolIds);
  }

  unassignCentralKitchenSchool(actor: AuthUser, kitchenId: string, schoolId: string) {
    return this.centralKitchens.unassignCentralKitchenSchool(actor, kitchenId, schoolId);
  }

  createCentralKitchen(actor: AuthUser, dto: CreateCentralKitchenDto) {
    return this.centralKitchens.createCentralKitchen(actor, dto);
  }

  // Existing UsersController endpoints keep their signatures; account rules
  // now live in the dedicated, independently testable service.
  update(actor: AuthUser, id: string, dto: UpdateUserDto) {
    return this.accounts.update(actor, id, dto);
  }

  resetPassword(actor: AuthUser, id: string, password: string) {
    return this.accounts.resetPassword(actor, id, password);
  }

}
