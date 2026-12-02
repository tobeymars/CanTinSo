import { ConflictException, ForbiddenException, Injectable } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { AuthUser } from "../common/current-user.decorator";
import { PrismaService } from "../prisma/prisma.service";
import { CreateSchoolDto } from "./dto/create-school.dto";

@Injectable()
export class SchoolsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Ward-wide, read-only daily report. All access is scoped by the logged-in
   * UBND user's wardId. No demo, local data, or cross-ward identifiers.
   */
  async wardDailyReport(user: AuthUser, date: string) {
    if (user.role !== UserRole.UBND_ADMIN || !user.wardId) {
      throw new ForbiddenException("Chỉ tài khoản UBND được xem báo cáo của phường.");
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new ForbiddenException("Ngày báo cáo không hợp lệ.");
    }
    const serviceDate = new Date(date + "T00:00:00.000Z");
    if (Number.isNaN(serviceDate.getTime()) || serviceDate.toISOString().slice(0, 10) !== date) {
      throw new ForbiddenException("Ngày báo cáo không hợp lệ.");
    }
    // Meal service dates use a UTC calendar day, but feedback timestamps are instants
    // recorded in UTC. Count feedback over the Vietnam-local calendar day (UTC+7).
    const feedbackStart = new Date(serviceDate.getTime() - 7 * 60 * 60 * 1000);
    const feedbackEnd = new Date(feedbackStart.getTime() + 24 * 60 * 60 * 1000);
    const dayEnd = new Date(date + "T23:59:59.999Z");
    const wardId = user.wardId;
    const [schools, plans, operations, feedbackCount, assignments] = await Promise.all([
      this.prisma.school.findMany({
        where: { wardId },
        select: { id: true, name: true, code: true, onSiteKitchen: { select: { isActive: true } } },
        orderBy: { name: "asc" },
      }),
      this.prisma.mealPlan.findMany({
        where: { school: { wardId }, serviceDate, revisions: { some: { status: "APPROVED" } } },
        select: {
          id: true, schoolId: true, mealType: true, kitchen: { select: { type: true } },
          revisions: { where: { status: "APPROVED" }, orderBy: { revisionNo: "desc" }, take: 1,
            select: { id: true, revisionNo: true, ageGroups: { select: { plannedServings: true } } } },
        },
        orderBy: { mealType: "asc" },
      }),
      this.prisma.supervisionMeal.findMany({
        where: { school: { wardId }, serviceDate },
        select: { schoolId: true, mealType: true, stages: true },
      }),
      this.prisma.parentSchoolFeedback.count({
        where: { school: { wardId }, createdAt: { gte: feedbackStart, lt: feedbackEnd } },
      }),
      this.prisma.kitchenSchoolAssignment.findMany({
        where: { school: { wardId }, startsAt: { lte: dayEnd },
          OR: [{ endsAt: null }, { endsAt: { gte: serviceDate } }] },
        select: { schoolId: true, kitchen: { select: { type: true } } },
      }),
    ]);
    const planBySchool = new Map<string, typeof plans>();
    for (const plan of plans) {
      const group = planBySchool.get(plan.schoolId) ?? [];
      group.push(plan);
      planBySchool.set(plan.schoolId, group);
    }
    const supervisionByKey = new Map<string, unknown>(operations.map(row => [
      row.schoolId + "|" + row.mealType, row.stages,
    ] as const));
    const centrallyServed = new Set(assignments
      .filter(row => row.kitchen.type === "CENTRAL")
      .map(row => row.schoolId));
    const stageStatus = (raw: unknown) => {
      const stage = raw && typeof raw === "object" && !Array.isArray(raw)
        ? raw as Record<string, unknown> : {};
      const recorded = (key: string) => {
        const entry = stage[key];
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
        const data = entry as Record<string, unknown>;
        return data.confirmed === true && data.revisionRequested !== true && data.needsAttention !== true;
      };
      if (recorded("READY")) return "READY";
      if (recorded("PLATED")) return "PLATED";
      if (recorded("ARRIVED")) return "ARRIVED";
      if (recorded("DISPATCHED")) return "DISPATCHED";
      return "NOT_RECORDED";
    };
    type WardReportRow = {
      id: string;
      schoolId: string;
      schoolName: string;
      mode: "CENTRAL_KITCHEN" | "ON_SITE" | "UNKNOWN";
      mealType: string | null;
      plannedServings: number | null;
      status: string;
      menuStatus: string;
      revisionNo: number | null;
    };
    const rows: WardReportRow[] = schools.flatMap<WardReportRow>(school => {
      const relevant = planBySchool.get(school.id) ?? [];
      const mode = centrallyServed.has(school.id) ? "CENTRAL_KITCHEN" :
        school.onSiteKitchen?.isActive ? "ON_SITE" : "UNKNOWN";
      if (!relevant.length) {
        return [{
          id: school.id + "|none", schoolId: school.id, schoolName: school.name,
          mode, mealType: null, plannedServings: null, status: "NO_APPROVED_MENU",
          menuStatus: "NO_APPROVED_MENU", revisionNo: null,
        }];
      }
      return relevant.map(plan => {
        const revision = plan.revisions[0];
        const steps = supervisionByKey.get(school.id + "|" + plan.mealType);
        return {
          id: plan.id, schoolId: school.id, schoolName: school.name,
          mode: plan.kitchen?.type === "CENTRAL" ? "CENTRAL_KITCHEN" :
            plan.kitchen?.type === "SCHOOL" ? "ON_SITE" : mode,
          mealType: plan.mealType,
          plannedServings: revision?.ageGroups.reduce((n,group) => n + group.plannedServings, 0) ?? null,
          status: stageStatus(steps),
          menuStatus: "APPROVED", revisionNo: revision?.revisionNo ?? null,
        };
      });
    });
    return {
      date, schoolsCount: schools.length, feedbackCount,
      plannedServings: rows.reduce((n,row) => n + (row.plannedServings ?? 0), 0),
      mealsInProgress: rows.filter(row =>
        !["NO_APPROVED_MENU", "NOT_RECORDED", "READY"].includes(row.status)).length,
      rows,
    };
  }

  async getMySchool(user: AuthUser) {
    if ((user.role !== UserRole.SCHOOL_ADMIN && user.role !== UserRole.SCHOOL_KITCHEN) || !user.schoolId) {
      throw new ForbiddenException("Tài khoản chưa được gán trường.");
    }
    const school = await this.prisma.school.findUnique({
      where: { id: user.schoolId },
      select: {
        id: true,
        name: true,
        code: true,
        address: true,
        ward: { select: { id: true, name: true, code: true } },
      },
    });
    if (!school) throw new ForbiddenException("Không tìm thấy trường được gán.");
    return school;
  }

  async getMyOverview(user: AuthUser, date: string) {
    if (user.role !== UserRole.SCHOOL_ADMIN || !user.schoolId) {
      throw new ForbiddenException("Tài khoản chưa được gán trường để xem tổng quan.");
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
      throw new ForbiddenException("Ngày xem tổng quan không hợp lệ.");
    }

    const serviceDate = new Date(`${date}T00:00:00.000Z`);
    const school = await this.prisma.school.findUnique({
      where: { id: user.schoolId },
      select: {
        id: true,
        name: true,
        code: true,
        ward: { select: { id: true, name: true, code: true } },
        _count: {
          select: {
            students: true,
            suppliers: true,
            foodSafetyChecks: true,
          },
        },
        mealPlans: {
          where: { serviceDate },
          select: { id: true, mealType: true, servings: true, status: true },
          orderBy: { mealType: "asc" },
        },
      },
    });

    if (!school) {
      throw new ForbiddenException("Không tìm thấy trường được gán cho tài khoản.");
    }

    return {
      school: {
        id: school.id,
        name: school.name,
        code: school.code,
        ward: school.ward,
      },
      counts: {
        students: school._count.students,
        suppliers: school._count.suppliers,
        foodSafetyChecks: school._count.foodSafetyChecks,
        mealPlans: school.mealPlans.length,
        plannedServings: school.mealPlans.reduce((total, plan) => total + plan.servings, 0),
        mealsInProgress: school.mealPlans.filter(plan => !["COMPLETED", "CANCELLED", "SERVED"].includes(plan.status.toUpperCase())).length,
      },
      mealPlans: school.mealPlans,
      date,
    };
  }

  async create(user: AuthUser, dto: CreateSchoolDto) {
    if (user.role !== UserRole.UBND_ADMIN || !user.wardId) {
      throw new ForbiddenException("Chỉ tài khoản UBND đã được gán phường mới được tạo trường.");
    }

    const name = dto.name.trim();
    const code = dto.code?.trim() || null;
    if (code && await this.prisma.school.findUnique({ where: { code }, select: { id: true } })) {
      throw new ConflictException("Mã trường đã tồn tại trong hệ thống.");
    }

    return this.prisma.school.create({
      data: {
        name,
        code,
        address: dto.address?.trim() || null,
        contactName: dto.contactName?.trim() || null,
        phone: dto.phone?.trim() || null,
        // Luôn lấy địa bàn từ JWT; không nhận wardId từ dữ liệu client.
        wardId: user.wardId,
      },
      select: {
        id: true,
        name: true,
        code: true,
        address: true,
        contactName: true,
        phone: true,
        wardId: true,
        ward: { select: { id: true, name: true, code: true } },
        createdAt: true,
        updatedAt: true,
      },
    });
  }

  async list(user: AuthUser) {
    if (user.role === UserRole.SUPER_ADMIN) {
      return this.prisma.school.findMany({
        select: {
          id: true,
          name: true,
          code: true,
          address: true,
          contactName: true,
          phone: true,
          wardId: true,
          ward: {
            select: {
              id: true,
              name: true,
              code: true,
            },
          },
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { name: "asc" },
      });
    }

    if (user.role === UserRole.UBND_ADMIN) {
      if (!user.wardId) {
        throw new ForbiddenException(
          "Tài khoản UBND chưa được gán phường quản lý.",
        );
      }

      return this.prisma.school.findMany({
        where: { wardId: user.wardId },
        select: {
          id: true,
          name: true,
          code: true,
          address: true,
          contactName: true,
          phone: true,
          wardId: true,
          ward: {
            select: {
              id: true,
              name: true,
              code: true,
            },
          },
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { name: "asc" },
      });
    }

    throw new ForbiddenException("Bạn không có quyền xem danh sách trường.");
  }
}
