import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { MealPlanApprovalEventType, MealPlanRevisionStatus, Prisma } from '@prisma/client';
import { AuthUser } from '../common/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { canChangeMealChoice, mealChoiceDeadline } from './meal-serving-cutoff';

type PlanInput = {
  schoolId: string; serviceDate: string; mealType: 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';
  ageGroups: Array<{ ageGroupId: string; plannedServings?: number; notes?: string }>;
  items: Array<{ dishVersionId: string; mealSlot: string; sequence?: number; isDefault?: boolean; note?: string;
    portions?: Array<{ ageGroupId: string; portionFactor?: number; unitCode: string; overrideReason?: string }> }>;
};

@Injectable()
export class MealPlansService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MealPlansService.name);
  private weeklyLockTimer?: ReturnType<typeof setInterval>;
  private firstMinuteTimer?: ReturnType<typeof setTimeout>;
  private sweepInProgress = false;

  onModuleInit() {
    // Run on startup (recovery after downtime), then align to wall-clock minute
    // boundaries so Saturday 20:00 ICT is handled at 20:00:00, not a random offset.
    // Database UNIQUE(meal_plan_id) makes retries / multiple API replicas safe.
    void this.autoLockDuePlans();
    const delayToNextMinute = 60_000 - (Date.now() % 60_000);
    this.firstMinuteTimer = setTimeout(() => {
      void this.autoLockDuePlans();
      this.weeklyLockTimer = setInterval(() => void this.autoLockDuePlans(), 60_000);
      this.weeklyLockTimer.unref?.();
    }, delayToNextMinute);
    this.firstMinuteTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.firstMinuteTimer) clearTimeout(this.firstMinuteTimer);
    if (this.weeklyLockTimer) clearInterval(this.weeklyLockTimer);
  }

  private async autoLockDuePlans() {
    if (this.sweepInProgress) return;
    this.sweepInProgress = true;
    try {
      const now = new Date();
      const localToday = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
      }).format(now);
      const start = new Date(localToday + 'T00:00:00.000Z');
      const end = new Date(start);
      // Saturday -> next Sunday is 8 calendar days away; upper bound is exclusive.
      end.setUTCDate(end.getUTCDate() + 9);
      // Missed cutoffs catch up while the meal is still in the future.
      const plans = await this.prisma.mealPlan.findMany({
        where: {
          kitchenId: { not: null }, serviceDate: { gt: start, lt: end },
          servingLock: { is: null },
          revisions: { some: { status: 'APPROVED' } },
        },
        select: { id: true, kitchenId: true, serviceDate: true },
      });
      for (const plan of plans) {
        if (!plan.kitchenId || mealChoiceDeadline(plan.serviceDate) > now) continue;
        try {
          await this.saveServingLock(plan.kitchenId, plan.id, null);
          this.logger.log('Automatically locked servings for meal plan ' + plan.id);
        } catch (error) {
          // Another worker may have locked it. Do not overwrite the immutable snapshot.
          if ((error as { code?: string }).code !== 'P2002')
            this.logger.error('Automatic serving lock failed for plan ' + plan.id, error);
        }
      }
    } catch (error) {
      this.logger.error('Weekly meal serving lock sweep failed', error);
    } finally {
      this.sweepInProgress = false;
    }
  }

  constructor(private readonly prisma: PrismaService,private readonly notifications:NotificationsService) {}

  async listAgeGroups() {
    const groups = [
      { code: 'KINDERGARTEN_UNSPECIFIED', name: 'Mầm non · cần quy chuẩn riêng', minAgeMonths: null, maxAgeMonths: null, sortOrder: 0 },
      { code: 'GRADES_1_2', name: 'Tiểu học · Lớp 1–2', minAgeMonths: 72, maxAgeMonths: 95, sortOrder: 1 },
      { code: 'GRADES_3_4', name: 'Tiểu học · Lớp 3–4', minAgeMonths: 96, maxAgeMonths: 119, sortOrder: 2 },
      { code: 'GRADES_5', name: 'Tiểu học · Lớp 5', minAgeMonths: 120, maxAgeMonths: 131, sortOrder: 3 },
      { code: 'GRADES_3_5', name: 'Nhóm dữ liệu cũ · Lớp 3–5', minAgeMonths: null, maxAgeMonths: null, sortOrder: 4 },
      { code: 'AGES_10_11', name: 'THCS · 10–11 tuổi', minAgeMonths: 120, maxAgeMonths: 143, sortOrder: 5 },
      { code: 'GRADES_6_9', name: 'THCS · 12–14 tuổi', minAgeMonths: 144, maxAgeMonths: 179, sortOrder: 6 },
      { code: 'GRADES_10_12', name: 'THPT · 15–19 tuổi', minAgeMonths: 180, maxAgeMonths: 239, sortOrder: 7 },
    ];
    await this.prisma.mealPlanAgeGroup.createMany({ data: groups, skipDuplicates: true });
    return this.prisma.mealPlanAgeGroup.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } });
  }

  private kitchenId(user: AuthUser) {
    if (!['CENTRAL_KITCHEN', 'SCHOOL_KITCHEN'].includes(user.role) || !user.kitchenId) {
      throw new ForbiddenException('Tài khoản không thuộc phạm vi vận hành của bếp.');
    }
    return user.kitchenId;
  }

  /**
   * Parent-facing week view. The guardian/student relationship is checked in
   * PostgreSQL, never inferred from schoolId or a client-provided age group.
   * Only an approved revision and its matching age-group portions are exposed.
   */
  async parentWeek(user: AuthUser, studentId: string, week: string) {
    if (user.role !== 'PARENT') throw new ForbiddenException('Chỉ phụ huynh được truy cập thực đơn học sinh.');
    if (!/^[0-9a-f-]{36}$/i.test(studentId || '')) throw new BadRequestException('Mã học sinh không hợp lệ.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week || '')) throw new BadRequestException('Ngày đầu tuần không hợp lệ.');
    const start = new Date(week + 'T00:00:00.000Z');
    if (Number.isNaN(start.getTime()) || start.toISOString().slice(0,10) !== week || start.getUTCDay() !== 1)
      throw new BadRequestException('Vui lòng gửi ngày thứ Hai đầu tuần.');
    const link = await this.prisma.studentGuardianLink.findFirst({
      where: { guardianId: user.sub, studentId, student: { status: 'ACTIVE' } },
      select: { student: { select: {
        id: true, name: true, schoolId: true, code: true,
        classroom: { select: { id: true, name: true, grade: true } },
      } } },
    });
    if (!link) throw new ForbiddenException('Học sinh không nằm trong danh sách liên kết của phụ huynh.');
    const student = link.student;
    // Existing classes were created with classroom.grade = null.
    // When missing, parse only the explicit numeric grade prefix (1A2, 1A, Lớp 10A1).
    // Never infer a grade from a student's age or free-text substring.
    const className = student.classroom?.name?.trim() ?? '';
    const classMatch = /^(?:lớp\s*)?(1[0-2]|[1-9])(?=[A-Za-zÀ-ỹ0-9.\s-]|$)/iu.exec(className);
    const grade = student.classroom?.grade ?? (classMatch ? Number(classMatch[1]) : null);
    const code = grade === 1 || grade === 2 ? 'GRADES_1_2'
      : grade === 3 || grade === 4 ? 'GRADES_3_4'
      : grade === 5 ? 'GRADES_5'
      : grade === 6 ? 'AGES_10_11'
      : grade !== null && grade !== undefined && grade >= 7 && grade <= 9 ? 'GRADES_6_9'
      : grade !== null && grade !== undefined && grade >= 10 && grade <= 12 ? 'GRADES_10_12'
      : null;
    const next = new Date(start);
    next.setUTCDate(next.getUTCDate() + 7);
    if (!code) return {
      student: { id: student.id, name: student.name, schoolId: student.schoolId,
        className: student.classroom?.name ?? null, grade: grade ?? null },
      ageGroup: null, requiresGrade: true, days: [],
    };
    const group = await this.prisma.mealPlanAgeGroup.findUnique({
      where: { code }, select: { id: true, code: true, name: true },
    });
    if (!group || !group.id) return {
      student: { id: student.id, name: student.name, schoolId: student.schoolId,
        className: student.classroom?.name ?? null, grade },
      ageGroup: null, requiresGrade: true, days: [],
    };
    const plans = await this.prisma.mealPlan.findMany({
      where: {
        schoolId: student.schoolId, serviceDate: { gte: start, lt: next },
        revisions: { some: { status: 'APPROVED', ageGroups: { some: { ageGroupId: group.id } } } },
      },
      select: {
        id: true, serviceDate: true, mealType: true,
        servingLock: { select: { lockedAt: true } },
        revisions: {
          where: { status: 'APPROVED', ageGroups: { some: { ageGroupId: group.id } } },
          orderBy: { revisionNo: 'desc' }, take: 1,
          select: {
            revisionNo: true,
            ageGroups: { where: { ageGroupId: group.id }, select: { plannedServings: true } },
            items: {
              orderBy: [{ mealSlot: 'asc' }, { sequence: 'asc' }],
              select: {
                id: true, mealSlot: true, isDefault: true,
                portions: { select: { ageGroupId: true } },
                dishVersion: {
                  select: {
                    id: true, dish: { select: { name: true } },
                    recipeSnapshot: true,
                    nutritionSnapshot: true,
                    ingredients: { select: {
                      quantity: true, unitCode: true,
                      ingredient: { select: { name: true } },
                    } },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [{ serviceDate: 'asc' }, { mealType: 'asc' }],
    });
    // Read choices separately: the published menu stays readable during a staggered rollout
    // while the parent_meal_choices migration is waiting to be applied.
    const choices = await this.prisma.parentMealChoice.findMany({
      where: { studentId, mealPlanId: { in: plans.map(plan => plan.id) } },
      select: { mealPlanId: true, revisionItemId: true },
    }).catch(error => {
      if (error?.code === 'P2021') return [] as Array<{ mealPlanId: string; revisionItemId: string }>;
      throw error;
    });
    const selectedByPlan = new Map(choices.map(choice => [choice.mealPlanId, choice.revisionItemId]));
    return {
      student: { id: student.id, name: student.name, schoolId: student.schoolId,
        className: student.classroom?.name ?? null, grade },
      ageGroup: group, requiresGrade: false,
      days: plans.flatMap(plan => {
        const revision = plan.revisions[0];
        if (!revision) return [];
        // A row with portions explicitly scoped to other age groups is not public for this child.
        const items = revision.items.filter(item =>
          item.portions.length === 0 || item.portions.some(portion => portion.ageGroupId === group.id));
        return [{
          date: plan.serviceDate.toISOString().slice(0,10),
          mealType: plan.mealType,
          mealPlanId: plan.id,
          choiceDeadline: mealChoiceDeadline(plan.serviceDate).toISOString(),
          choiceClosed: !!plan.servingLock || !canChangeMealChoice(plan.serviceDate),
          selectedItemId: items.some(item => item.id === selectedByPlan.get(plan.id))
            ? selectedByPlan.get(plan.id) ?? null : null,
          plannedServings: 0,
          dishes: items.map(item => {
            const recipe = item.dishVersion.recipeSnapshot;
            const recipeData = recipe && typeof recipe === 'object' && !Array.isArray(recipe)
              ? recipe as Record<string, unknown> : {};
            const nutrition = item.dishVersion.nutritionSnapshot;
            const nutritionData = nutrition && typeof nutrition === 'object' && !Array.isArray(nutrition)
              ? nutrition as Record<string, unknown> : {};
            const coverageRaw = nutritionData.coverage;
            const coverage = coverageRaw && typeof coverageRaw === 'object' && !Array.isArray(coverageRaw)
              ? coverageRaw as Record<string, unknown> : {};
            const totalsRaw = nutritionData.totals;
            const totals = totalsRaw && typeof totalsRaw === 'object' && !Array.isArray(totalsRaw)
              ? totalsRaw as Record<string, unknown> : {};
            const numeric = (value: unknown): number | null =>
              typeof value === 'number' && Number.isFinite(value) ? value : null;
            return {
              id: item.id, name: item.dishVersion.dish.name,
              mealSlot: item.mealSlot, isDefault: item.isDefault,
              portionWeightGrams: numeric(recipeData.portionWeightGrams),
              ingredients: item.dishVersion.ingredients.map(line => ({
                name: line.ingredient.name, quantity: Number(line.quantity), unitCode: line.unitCode,
              })),
              nutrition: coverage.complete === true &&
                ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG'].every(key => numeric(totals[key]) !== null)
                ? {
                    energyKcal: numeric(totals.energyKcal)!,
                    proteinGrams: numeric(totals.proteinG)!,
                    carbohydrateGrams: numeric(totals.carbohydrateG)!,
                    fatGrams: numeric(totals.fatG)!,
                  } : null,
            };
          }),
        }];
      }),
    };
  }

  async list(user: AuthUser) {
    // School-side receiving staff: only the school's approved menus, never the
    // central kitchen's plans for other assigned schools or draft revisions.
    if (user.role === 'SCHOOL_KITCHEN' && !user.kitchenId) {
      if (!user.schoolId) throw new ForbiddenException('Tài khoản chưa được gắn với trường.');
      return this.prisma.mealPlan.findMany({
        where: { schoolId: user.schoolId, revisions: { some: { status: 'APPROVED' } } },
        orderBy: [{ serviceDate: 'desc' }, { mealType: 'asc' }],
        include: { servingLock: { select: { lockedAt: true, snapshot: true } }, school: { select: { id: true, name: true } },
          revisions: { where: { status: 'APPROVED' }, orderBy: { revisionNo: 'desc' }, include: this.revisionInclude() } },
      });
    }
    if (user.role === 'SCHOOL_ADMIN') {
      if (!user.schoolId) throw new ForbiddenException('Tài khoản chưa được gắn với trường.');
      return this.prisma.mealPlan.findMany({
        where: { schoolId: user.schoolId },
        orderBy: [{ serviceDate: 'desc' }, { mealType: 'asc' }],
        include: { servingLock: { select: { lockedAt: true, snapshot: true } }, school: { select: { id: true, name: true } }, kitchen: { select: { id: true, code: true, name: true } }, revisions: {
          orderBy: { revisionNo: 'desc' }, include: this.revisionInclude(),
        } },
      });
    }
    if (user.role === 'UBND_ADMIN') {
      if (!user.wardId) throw new ForbiddenException('Tài khoản UBND chưa được gắn với phường quản lý.');
      return this.prisma.mealPlan.findMany({
        where: { school: { wardId: user.wardId }, revisions: { some: { status: 'APPROVED' } } },
        orderBy: [{ serviceDate: 'desc' }, { mealType: 'asc' }],
        include: { servingLock: { select: { lockedAt: true, snapshot: true } }, school: { select: { id: true, name: true } }, kitchen: { select: { id: true, code: true, name: true } }, revisions: {
          where: { status: 'APPROVED' }, orderBy: { revisionNo: 'desc' }, include: this.revisionInclude(),
        } },
      });
    }
    const kitchenId = this.kitchenId(user);
    return this.prisma.mealPlan.findMany({
      where: { kitchenId },
      orderBy: [{ serviceDate: 'desc' }, { mealType: 'asc' }],
      include: { servingLock: { select: { lockedAt: true, snapshot: true } }, school: { select: { id: true, name: true } }, revisions: {
        orderBy: { revisionNo: 'desc' }, include: this.revisionInclude(),
      } },
    });
  }

  private revisionInclude(): Prisma.MealPlanRevisionInclude {
    return {
      ageGroups: { include: { ageGroup: true } },
      items: { orderBy: [{ mealSlot: 'asc' }, { sequence: 'asc' }], include: {
        portions: { include: { ageGroup: true } },
        _count: { select: { parentChoices: true } },
        dishVersion: { include: { dish: { select: { id: true, code: true, name: true, kitchenId: true } },
          ingredients: { include: { ingredient: { select: { id: true, code: true, name: true, unit: true } } } },
          approvals: { select: { schoolId: true, status: true } } },
      } } },
      proposedBy: { select: { id: true, fullName: true, role: true } },
      decidedBy: { select: { id: true, fullName: true, role: true } },
      events: { orderBy: { occurredAt: 'asc' }, include: { actor: { select: { id: true, fullName: true, role: true } } } },
    };
  }

  async history(user: AuthUser, mealPlanId: string) {
    let where: Prisma.MealPlanWhereInput;
    if (user.role === 'SCHOOL_ADMIN') {
      if (!user.schoolId) throw new ForbiddenException('Tài khoản chưa được gắn với trường.');
      where = { id: mealPlanId, schoolId: user.schoolId };
    } else if (user.role === 'UBND_ADMIN') {
      if (!user.wardId) throw new ForbiddenException('Tài khoản UBND chưa được gắn với phường quản lý.');
      where = { id: mealPlanId, school: { wardId: user.wardId }, revisions: { some: { status: 'APPROVED' } } };
    } else if (user.role === 'SCHOOL_KITCHEN' && !user.kitchenId && user.schoolId) {
      where = { id: mealPlanId, schoolId: user.schoolId, revisions: { some: { status: 'APPROVED' } } };
    } else {
      throw new ForbiddenException('Chỉ tài khoản được phân quyền mới xem được lịch sử thực đơn.');
    }
    const plan = await this.prisma.mealPlan.findFirst({
      where,
      include: { school: { select: { id: true, name: true } }, revisions: { ...((user.role === 'UBND_ADMIN' || (user.role === 'SCHOOL_KITCHEN' && !user.kitchenId)) ? { where: { status: 'APPROVED' as const } } : {}), orderBy: { revisionNo: 'desc' }, include: this.revisionInclude() } },
    });
    if (!plan) throw new NotFoundException('Không tìm thấy thực đơn trong phạm vi được phép xem.');
    return plan;
  }
  async create(user: AuthUser, raw: unknown) {
    const kitchenId = this.kitchenId(user);
    const body = raw as PlanInput;
    if (!body || !body.schoolId || !/^\d{4}-\d{2}-\d{2}$/.test(body.serviceDate) ||
      !['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'].includes(body.mealType) ||
      !Array.isArray(body.ageGroups) || !body.ageGroups.length || !Array.isArray(body.items) || !body.items.length) {
      throw new BadRequestException('Thiếu trường, ngày phục vụ, loại bữa, nhóm tuổi hoặc món ăn.');
    }
    if (body.items.length < 4 || body.items.length > 5 ||
      body.items.some(x => !x.dishVersionId || !x.mealSlot?.trim())) {
      throw new BadRequestException('Bếp phải chọn 4–5 món khác nhau cho mỗi bữa; không cần khai báo số suất dự kiến.');
    }
    const date = new Date(`${body.serviceDate}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('Ngày phục vụ không hợp lệ.');
    // Menu for next calendar week or later; no retroactive menu publishing.
    const now = new Date();
    const vnDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    const day = new Date(vnDay + 'T00:00:00.000Z');
    const weekday = (day.getUTCDay() + 6) % 7;
    day.setUTCDate(day.getUTCDate() - weekday + 7);
    if (date < day) throw new BadRequestException('Thực đơn phải được lên trước cho tuần kế tiếp hoặc các tuần tương lai.');
    if (!canChangeMealChoice(date)) throw new BadRequestException('Đã qua 20:00 thứ Bảy trước tuần phục vụ; không thể công bố hoặc đổi thực đơn của tuần đã khóa.');
    const kitchen = await this.prisma.kitchen.findFirst({
      where: { id: kitchenId, isActive: true },
      select: { type: true, schoolId: true },
    });
    if (!kitchen) throw new ForbiddenException('Bếp không tồn tại hoặc đã ngừng hoạt động.');
    if (kitchen.type === 'SCHOOL') {
      // A school kitchen serves its owning school directly, without a central-kitchen assignment.
      if (kitchen.schoolId !== body.schoolId || user.role !== 'SCHOOL_KITCHEN' || user.schoolId !== body.schoolId) {
        throw new ForbiddenException('Bếp tại trường chỉ được lập thực đơn cho trường sở hữu bếp.');
      }
    } else {
      // Central kitchens must have an active, effective assignment to the school.
      const now = new Date();
      const assignment = await this.prisma.kitchenSchoolAssignment.findFirst({
        where: { kitchenId, schoolId: body.schoolId, isActive: true, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        select: { id: true },
      });
      if (!assignment) throw new ForbiddenException('Bếp chưa được phân công hoạt động cho trường này.');
    }
    const ageIds = [...new Set(body.ageGroups.map(x => x.ageGroupId))];
    const ageRows = await this.prisma.mealPlanAgeGroup.findMany({ where: { id: { in: ageIds }, isActive: true }, select: { id: true } });
    if (ageRows.length !== ageIds.length) throw new BadRequestException('Có nhóm tuổi không hợp lệ.');
    const versionIds = [...new Set(body.items.map(x => x.dishVersionId))];
    if (versionIds.length !== body.items.length) throw new BadRequestException('Không thêm trùng một phiên bản món vào cùng thực đơn.');
    const available = await this.prisma.dishVersion.findMany({
      where: { id: { in: versionIds }, dish: { kitchenId, status: { not: 'ARCHIVED' } } },
      select: { id: true, dishId: true },
    });
    if (available.length !== versionIds.length || new Set(available.map(item => item.dishId)).size !== versionIds.length)
      throw new BadRequestException('Chỉ được chọn 4–5 món khác nhau thuộc thư viện của Bếp.');
    return this.prisma.$transaction(async tx => {
      const existing = await tx.mealPlan.findUnique({
        where: { schoolId_serviceDate_mealType: { schoolId: body.schoolId, serviceDate: date, mealType: body.mealType } },
        select: { servingLock: { select: { id: true } } },
      });
      if (existing?.servingLock) throw new BadRequestException('Bữa ăn đã chốt số suất, không thể công bố lại thực đơn.');
      const plan = await tx.mealPlan.upsert({
        where: { schoolId_serviceDate_mealType: { schoolId: body.schoolId, serviceDate: date, mealType: body.mealType } },
        create: { schoolId: body.schoolId, kitchenId, serviceDate: date, mealType: body.mealType, servings: 0, status: 'APPROVED' },
        update: { kitchenId, servings: 0, status: 'APPROVED' },
      });
      const latest = await tx.mealPlanRevision.findFirst({ where: { mealPlanId: plan.id }, orderBy: { revisionNo: 'desc' }, select: { revisionNo: true } });
      const revision = await tx.mealPlanRevision.create({
        data: {
          mealPlanId: plan.id, revisionNo: (latest?.revisionNo ?? 0) + 1, proposedById: user.sub, status: 'APPROVED', submittedAt: new Date(),
          ageGroups: { create: body.ageGroups.map(x => ({ ageGroupId: x.ageGroupId, plannedServings: 0, notes: x.notes?.trim() || null })) },
          items: { create: body.items.map(x => ({ dishVersionId: x.dishVersionId, mealSlot: x.mealSlot.trim(), sequence: x.sequence ?? 0,
            isDefault: false, note: x.note?.trim() || null,
            portions: x.portions?.length ? { create: x.portions.map(p => ({ ageGroupId: p.ageGroupId, portionFactor: p.portionFactor ?? 1, unitCode: p.unitCode, overrideReason: p.overrideReason?.trim() || null })) } : undefined,
          })) },
        },
        include: this.revisionInclude(),
      });
      return { ...revision, mealPlan: plan };
    });
  }

  /** A guardian chooses one of the current published menu items for their own student. */
  async chooseForStudent(user: AuthUser, input: { studentId: string; mealPlanId: string; revisionItemId: string }) {
    if (user.role !== 'PARENT') throw new ForbiddenException('Chỉ phụ huynh được chọn món cho học sinh.');
    if (![input?.studentId, input?.mealPlanId, input?.revisionItemId].every(value => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value)))
      throw new BadRequestException('Mã học sinh, thực đơn hoặc món ăn không hợp lệ.');
    const linked = await this.prisma.studentGuardianLink.findFirst({
      where: { guardianId: user.sub, studentId: input.studentId, student: { status: 'ACTIVE' } },
      select: { student: { select: { schoolId: true } } },
    });
    if (!linked) throw new ForbiddenException('Học sinh không thuộc quyền quản lý của phụ huynh.');
    const plan = await this.prisma.mealPlan.findFirst({
      where: { id: input.mealPlanId, schoolId: linked.student.schoolId },
      select: {
        serviceDate: true,
        servingLock: { select: { id: true } },
        revisions: {
          where: { status: 'APPROVED' }, orderBy: { revisionNo: 'desc' }, take: 1,
          select: { id: true, items: { select: { id: true } } },
        },
      },
    });
    if (!plan || !plan.revisions[0]) throw new NotFoundException('Chưa có thực đơn được công bố cho bữa này.');
    if (plan.servingLock || !canChangeMealChoice(plan.serviceDate))
      throw new BadRequestException('Đã hết hạn chọn món: 20:00 thứ Bảy trước tuần phục vụ. Hệ thống tự chốt số suất.');
    const monday = new Date(plan.serviceDate);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const weekView = await this.parentWeek(user, input.studentId, monday.toISOString().slice(0, 10));
    const visibleDays = weekView.days as Array<{ mealPlanId: string; dishes: Array<{ id: string }> }>;
    const allowed = visibleDays.some(day =>
      day.mealPlanId === input.mealPlanId && day.dishes.some(item => item.id === input.revisionItemId));
    if (!allowed) throw new ForbiddenException('Món không phù hợp nhóm lớp của học sinh.');
    // Serialize parent edits and all serving locks on the same meal-plan row.
    // An in-flight selection must either finish before the snapshot or be
    // rejected after the snapshot; it cannot silently change a frozen total.
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "meal_plans" WHERE "id" = ${input.mealPlanId}::uuid FOR UPDATE`;
      const state = await tx.mealPlan.findUnique({
        where: { id: input.mealPlanId },
        select: { serviceDate: true, servingLock: { select: { id: true } } },
      });
      if (!state || state.servingLock || !canChangeMealChoice(state.serviceDate))
        throw new BadRequestException('Đăng ký đã được Bếp chốt hoặc hết hạn lúc 20:00 thứ Bảy. Không thể đổi món.');
      return tx.parentMealChoice.upsert({
        where: { studentId_mealPlanId: { studentId: input.studentId, mealPlanId: input.mealPlanId } },
        create: { studentId: input.studentId, mealPlanId: input.mealPlanId, revisionItemId: input.revisionItemId, recordedById: user.sub },
        update: { revisionItemId: input.revisionItemId, recordedById: user.sub },
      });
    });
  }

  /**
   * The kitchen may close a published meal before the weekly deadline.
   * If nobody closes it, the existing Saturday 20:00 sweeper calls the same
   * transaction. Both mechanisms write the same immutable snapshot.
   */
  async manualLockServings(user: AuthUser, mealPlanId: string) {
    const kitchenId = this.kitchenId(user);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(mealPlanId))
      throw new BadRequestException('Mã thực đơn không hợp lệ.');
    return this.saveServingLock(kitchenId, mealPlanId, user.sub);
  }

  private async saveServingLock(kitchenId: string, mealPlanId: string, actorId: string | null) {
    try {
      return await this.prisma.$transaction(async tx => {
        // Same lock as the guardian choice writer, across all API replicas.
        await tx.$queryRaw`SELECT "id" FROM "meal_plans" WHERE "id" = ${mealPlanId}::uuid FOR UPDATE`;
        const plan = await tx.mealPlan.findFirst({
          where: { id: mealPlanId, kitchenId, revisions: { some: { status: 'APPROVED' } } },
          select: { serviceDate: true, servingLock: { select: { id: true } } },
        });
        if (!plan) throw new NotFoundException('Không tìm thấy thực đơn đã công bố thuộc Bếp.');
        if (plan.servingLock)
          throw new BadRequestException('Bữa ăn đã được chốt, không thể chốt lần thứ hai.');
        const startOfService = new Date(plan.serviceDate.toISOString().slice(0, 10) + 'T00:00:00+07:00');
        if (Date.now() >= startOfService.getTime())
          throw new BadRequestException('Đã đến ngày phục vụ; không được chốt số suất hồi tố.');
        if (!actorId && canChangeMealChoice(plan.serviceDate))
          throw new BadRequestException('Chưa đến thời điểm tự chốt 20:00 thứ Bảy.');
        const demand = await this.demandForKitchen(kitchenId, mealPlanId, tx);
        const snapshot: Prisma.InputJsonValue = {
          date: demand.date, mealType: demand.mealType,
          totalSelected: demand.totalSelected, items: demand.items,
          ingredients: demand.ingredients, note: demand.note,
          excludedSelections: demand.excludedSelections, deadline: demand.deadline,
          automaticallyLocked: !actorId,
        };
        return tx.mealServingLock.create({
          data: { mealPlanId, lockedById: actorId, snapshot },
        });
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw new BadRequestException('Bữa ăn vừa được một tài khoản Bếp khác hoặc hệ thống chốt.');
      throw error;
    }
  }

  /** Published menu demand preview is derived only from verified guardian selections. */
  async servingDemand(user: AuthUser, mealPlanId: string) {
    return this.demandForKitchen(this.kitchenId(user), mealPlanId);
  }

  private async demandForKitchen(kitchenId: string, mealPlanId: string, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    const plan = await db.mealPlan.findFirst({
      where: { id: mealPlanId, kitchenId },
      select: {
        id: true, schoolId: true, serviceDate: true, mealType: true,
        servingLock: { select: { id: true, lockedAt: true, lockedById: true, snapshot: true } },
        revisions: {
          where: { status: 'APPROVED' },
          orderBy: { revisionNo: 'desc' },
          select: {
            id: true, revisionNo: true,
            ageGroups: { select: { ageGroupId: true, ageGroup: { select: { code: true } } } },
            items: { select: {
              id: true, dishVersionId: true,
              dishVersion: { select: {
                dish: { select: { name: true } },
                ingredients: { select: { quantity: true, unitCode: true, ingredientId: true, ingredient: { select: { name: true } } } },
              } },
            } },
          },
        },
        parentChoices: { select: { revisionItemId: true, student: { select: { classroom: { select: { name: true, grade: true } } } } } },
      },
    });
    if (!plan) throw new NotFoundException('Không tìm thấy thực đơn thuộc phạm vi Bếp.');
    const deadline = mealChoiceDeadline(plan.serviceDate);
    // Each student belongs to the latest published revision for their grade.
    // Older items are not counted after a partial age-group menu replacement.
    const latestByGroup = new Map<string, (typeof plan.revisions)[number]>();
    plan.revisions.forEach(revision => revision.ageGroups.forEach(group => {
      if (!latestByGroup.has(group.ageGroup.code)) latestByGroup.set(group.ageGroup.code, revision);
    }));
    const activeRevisions = [...new Map([...latestByGroup.values()].map(revision => [revision.id, revision])).values()];
    const counts = new Map<string, number>();
    let excludedSelections = 0;
    for (const choice of plan.parentChoices) {
      const room = choice.student.classroom;
      const match = /^(?:lớp\s*)?(1[0-2]|[1-9])(?=[A-Za-zÀ-ỹ0-9.\s-]|$)/iu.exec(room?.name?.trim() ?? '');
      const grade = room?.grade ?? (match ? Number(match[1]) : null);
      const groupCode = grade === 1 || grade === 2 ? 'GRADES_1_2'
        : grade === 3 || grade === 4 ? 'GRADES_3_4'
        : grade === 5 ? 'GRADES_5'
        : grade === 6 ? 'AGES_10_11'
        : grade !== null && grade >= 7 && grade <= 9 ? 'GRADES_6_9'
        : grade !== null && grade >= 10 && grade <= 12 ? 'GRADES_10_12'
        : null;
      const latest = groupCode ? latestByGroup.get(groupCode) : undefined;
      if (!latest?.items.some(item => item.id === choice.revisionItemId)) {
        excludedSelections++;
        continue;
      }
      counts.set(choice.revisionItemId, (counts.get(choice.revisionItemId) ?? 0) + 1);
    }
    const ingredientMap = new Map<string, { ingredientId: string; name: string; unitCode: string; quantity: number }>();
    const items = activeRevisions.flatMap(revision => revision.items.map(item => {
      const servings = counts.get(item.id) ?? 0;
      item.dishVersion.ingredients.forEach(line => {
        const key = line.ingredientId + ':' + line.unitCode;
        const current = ingredientMap.get(key) ?? { ingredientId: line.ingredientId, name: line.ingredient.name, unitCode: line.unitCode, quantity: 0 };
        current.quantity += Number(line.quantity) * servings;
        ingredientMap.set(key, current);
      });
      return { revisionItemId: item.id, dishVersionId: item.dishVersionId,
        name: item.dishVersion.dish.name, servings };
    }));
    const total = items.reduce((sum, item) => sum + item.servings, 0);
    return {
      mealPlanId: plan.id, schoolId: plan.schoolId,
      date: plan.serviceDate.toISOString().slice(0, 10), mealType: plan.mealType,
      deadline: deadline.toISOString(), canLock: new Date() >= deadline && new Date() < new Date(plan.serviceDate.toISOString().slice(0, 10) + 'T00:00:00+07:00') && !plan.servingLock,
      locked: !!plan.servingLock, lock: plan.servingLock,
      totalSelected: total, items, ingredients: [...ingredientMap.values()],
      excludedSelections,
      note: 'Chỉ tính lượt chọn hợp lệ; chưa cộng học sinh chưa chọn, nghỉ học hoặc suất dự phòng. Hệ thống tự chốt lúc 20:00 thứ Bảy; không tự động trừ kho.',
    };
  }

  async submit(user: AuthUser, revisionId: string) {
    const kitchenId = this.kitchenId(user);
    const revision = await this.prisma.mealPlanRevision.findFirst({ where: { id: revisionId, mealPlan: { kitchenId } }, include: { mealPlan: true } });
    if (!revision) throw new NotFoundException('Không tìm thấy bản thực đơn trong phạm vi bếp.');
    if (!['DRAFT', 'RETURNED'].includes(revision.status)) throw new BadRequestException('Chỉ bản nháp hoặc bản được trả lại mới được gửi duyệt.');
    const result=await this.prisma.$transaction(async tx => {
      const changed = await tx.mealPlanRevision.updateMany({ where: { id: revisionId, status: revision.status }, data: { status: 'SUBMITTED', submittedAt: new Date(), decidedAt: null, decidedById: null, decisionNote: null } });
      if (changed.count !== 1) throw new BadRequestException('Bản thực đơn vừa được cập nhật ở thao tác khác.');
      await tx.mealPlan.update({ where: { id: revision.mealPlanId }, data: { status: 'SUBMITTED' } });
      await tx.mealPlanApprovalEvent.create({ data: { revisionId, eventType: 'SUBMITTED', actorId: user.sub, actorRole: user.role as any } });
      return tx.mealPlanRevision.findUnique({ where: { id: revisionId }, include: this.revisionInclude() });
    });
    await this.notifications.forSchool('meal-plan-submitted:'+revisionId+':'+(result?.submittedAt?.getTime()??0),revision.mealPlan.schoolId,
      'MENU_SUBMITTED','Thực đơn đang chờ duyệt','Bếp đã gửi thực đơn cần Ban Giám hiệu phê duyệt.',
      '/thuc-don',user.sub,'SCHOOL_ADMIN');
    return result;
  }

  async decide(user: AuthUser, revisionId: string, decision: 'APPROVED' | 'RETURNED', note?: string) {
    if (user.role !== 'SCHOOL_ADMIN' || !user.schoolId) throw new ForbiddenException('Chỉ quản trị trường được duyệt thực đơn.');
    if (decision === 'RETURNED' && !note?.trim()) throw new BadRequestException('Bắt buộc nhập lý do trả thực đơn.');
    const revision = await this.prisma.mealPlanRevision.findFirst({ where: { id: revisionId, mealPlan: { schoolId: user.schoolId } }, include: { mealPlan: true } });
    if (!revision) throw new NotFoundException('Không tìm thấy thực đơn của trường.');
    if (revision.status !== MealPlanRevisionStatus.SUBMITTED) throw new BadRequestException('Bản thực đơn không ở trạng thái chờ duyệt.');
    const status = decision === 'APPROVED' ? MealPlanRevisionStatus.APPROVED : MealPlanRevisionStatus.RETURNED;
    const eventType = decision === 'APPROVED' ? MealPlanApprovalEventType.APPROVED : MealPlanApprovalEventType.RETURNED;
    const result=await this.prisma.$transaction(async tx => {
      const changed = await tx.mealPlanRevision.updateMany({ where: { id: revisionId, status: 'SUBMITTED' }, data: { status, decidedAt: new Date(), decidedById: user.sub, decisionNote: note?.trim() || null } });
      if (changed.count !== 1) throw new BadRequestException('Bản thực đơn vừa được xử lý bởi thao tác khác.');
      await tx.mealPlan.update({ where: { id: revision.mealPlanId }, data: { status: decision } });
      await tx.mealPlanApprovalEvent.create({ data: { revisionId, eventType, actorId: user.sub, actorRole: user.role as any, note: note?.trim() || null } });
      return tx.mealPlanRevision.findUnique({ where: { id: revisionId }, include: this.revisionInclude() });
    });
    await this.notifications.forSchool('meal-plan-decision:'+revisionId+':'+decision+':'+(result?.decidedAt?.getTime()??0),
      revision.mealPlan.schoolId,'MENU_'+decision,
      decision==='APPROVED'?'Thực đơn đã được duyệt':'Thực đơn cần chỉnh sửa',
      decision==='APPROVED'?'Ban Giám hiệu đã duyệt thực đơn của trường.':'Ban Giám hiệu đã trả thực đơn để bếp chỉnh sửa.',
      '/thuc-don',user.sub,'CENTRAL_KITCHEN');
    return result;
  }
}
