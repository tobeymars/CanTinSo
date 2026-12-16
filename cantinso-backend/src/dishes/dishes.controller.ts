import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Patch,
  Delete,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { CreateDishDto } from './dto/create-dish.dto';
import { CreateDishVersionDto } from './dto/create-dish-version.dto';
import { PreviewDishNutritionDto } from './dto/preview-dish-nutrition.dto';
import { DishDecisionDto } from './dto/dish-decision.dto';
import { SubmitDishVersionDto } from './dto/submit-dish-version.dto';
import { DishesService } from './dishes.service';
import { KitchenRecipeTemplatesService, RecipeTemplateInput } from './kitchen-recipe-templates.service';
import { AiDishSuggestionsService } from './ai-dish-suggestions.service';

@Controller('dishes')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DishesController {
  constructor(private readonly dishes: DishesService, private readonly aiSuggestions: AiDishSuggestionsService, private readonly templates: KitchenRecipeTemplatesService) {}

  @Get('recipe-templates')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  listRecipeTemplates(@CurrentUser() user: AuthUser) {
    return this.templates.list(user);
  }

  @Post('recipe-templates')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  createRecipeTemplate(@CurrentUser() user: AuthUser, @Body() input: RecipeTemplateInput) {
    return this.templates.create(user, input);
  }

  @Patch('recipe-templates/:id')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  updateRecipeTemplate(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() input: RecipeTemplateInput) {
    return this.templates.update(user, id, input);
  }

  @Delete('recipe-templates/:id')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  deleteRecipeTemplate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.templates.remove(user, id);
  }

  @Post('ai-suggestions')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  suggestWithAi(@CurrentUser() user: AuthUser, @Body() input: {ageBand:string;mealType:string;goal?:string;avoid?:string[]}) {
    return this.aiSuggestions.suggest(user, input);
  }

  @Post('nutrition-preview')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  previewNutrition(@CurrentUser() user: AuthUser, @Body() dto: PreviewDishNutritionDto) {
    return this.dishes.previewNutrition(user, dto);
  }

  @Get('ingredients')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  listIngredients(@CurrentUser() user: AuthUser) {
    return this.dishes.listIngredientCatalog(user);
  }

  @Patch(':dishId')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  updateMetadata(@CurrentUser() user: AuthUser, @Param('dishId') dishId: string, @Body() dto: CreateDishDto) {
    return this.dishes.updateMetadata(user, dishId, dto);
  }

  @Delete(':dishId')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  remove(@CurrentUser() user: AuthUser, @Param('dishId') dishId: string) {
    return this.dishes.removeDraft(user, dishId);
  }

  @Post()
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateDishDto) {
    return this.dishes.create(user, dto);
  }

  @Get()
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  list(@CurrentUser() user: AuthUser) {
    return this.dishes.listForKitchen(user);
  }

  @Get('pending-approvals')
  @Roles('SCHOOL_ADMIN')
  pendingApprovals(@CurrentUser() user: AuthUser) {
    return this.dishes.pendingApprovals(user);
  }

  @Get('approved-for-school')
  @Roles('SCHOOL_ADMIN')
  approvedForSchool(@CurrentUser() user: AuthUser) {
    return this.dishes.approvedForSchool(user);
  }

  @Get('ward-approved')
  @Roles('UBND_ADMIN')
  wardApproved(@CurrentUser() user: AuthUser) {
    return this.dishes.listWardApproved(user);
  }

  @Get(':dishId')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  getOne(@CurrentUser() user: AuthUser, @Param('dishId') dishId: string) {
    return this.dishes.getOneForKitchen(user, dishId);
  }

  @Post(':dishId/versions')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  createVersion(
    @CurrentUser() user: AuthUser,
    @Param('dishId') dishId: string,
    @Body() dto: CreateDishVersionDto,
  ) {
    return this.dishes.createVersion(user, dishId, dto);
  }

  @Post(':dishId/versions/:versionId/submit')
  @Roles('CENTRAL_KITCHEN', 'SCHOOL_KITCHEN')
  submitVersion(
    @CurrentUser() user: AuthUser,
    @Param('dishId') dishId: string,
    @Param('versionId') versionId: string,
    @Body() dto: SubmitDishVersionDto,
  ) {
    return this.dishes.submitVersion(user, dishId, versionId, dto.schoolIds);
  }

  @Post('approvals/:approvalId/approve')
  @Roles('SCHOOL_ADMIN')
  approve(
    @CurrentUser() user: AuthUser,
    @Param('approvalId') approvalId: string,
    @Body() dto: DishDecisionDto,
  ) {
    return this.dishes.decideApproval(user, approvalId, 'APPROVED', dto.reason);
  }

  @Post('approvals/:approvalId/return')
  @Roles('SCHOOL_ADMIN')
  returnForChanges(
    @CurrentUser() user: AuthUser,
    @Param('approvalId') approvalId: string,
    @Body() dto: DishDecisionDto,
  ) {
    return this.dishes.decideApproval(user, approvalId, 'RETURNED', dto.reason);
  }
}
