import { ConflictException, ForbiddenException, Injectable } from "@nestjs/common";
import { Prisma, UserRole } from "@prisma/client";
import { randomUUID } from "node:crypto";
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
          _count: {select:{parentChoices:true}},
          servingLock: {select:{snapshot:true}},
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
      registeredServings: number | null;
      lockedServings: number | null;
      actualServings: number | null;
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
          mode, mealType: null, registeredServings:null,lockedServings:null,actualServings:null,plannedServings: null, status: "NO_APPROVED_MENU",
          menuStatus: "NO_APPROVED_MENU", revisionNo: null,
        }];
      }
      return relevant.map(plan => {
        const revision = plan.revisions[0];
        const steps = supervisionByKey.get(school.id + "|" + plan.mealType);
        const lockSnapshot=plan.servingLock?.snapshot;
        const lockData=lockSnapshot && typeof lockSnapshot==='object' && !Array.isArray(lockSnapshot)
          ? lockSnapshot as Record<string,unknown> : {};
        const lockedTotal=lockData.totalSelected;
        const lockedServings=plan.servingLock && typeof lockedTotal==='number' && Number.isSafeInteger(lockedTotal) && lockedTotal>=0
          ? lockedTotal : null;
        const plated=steps && typeof steps==='object' && !Array.isArray(steps)
          ? (steps as Record<string,unknown>).PLATED : null;
        const platedData=plated && typeof plated==='object' && !Array.isArray(plated)
          ? plated as Record<string,unknown> : {};
        const servingData=platedData.serving && typeof platedData.serving==='object' && !Array.isArray(platedData.serving)
          ? platedData.serving as Record<string,unknown> : {};
        const actual=servingData.actualServings;
        const actualServings=platedData.confirmed===true && platedData.revisionRequested!==true && platedData.needsAttention!==true &&
          typeof actual==='number' && Number.isSafeInteger(actual) && actual>=0 ? actual:null;
        return {
          id: plan.id, schoolId: school.id, schoolName: school.name,
          mode: plan.kitchen?.type === "CENTRAL" ? "CENTRAL_KITCHEN" :
            plan.kitchen?.type === "SCHOOL" ? "ON_SITE" : mode,
          mealType: plan.mealType,
          registeredServings: plan._count.parentChoices,
          lockedServings, actualServings,
          plannedServings: lockedServings,
          status: stageStatus(steps),
          menuStatus: "APPROVED", revisionNo: revision?.revisionNo ?? null,
        };
      });
    });
    return {
      date, schoolsCount: schools.length, feedbackCount,
      registeredServings: rows.reduce((n,row)=>n+(row.registeredServings??0),0),
      lockedServings: rows.reduce((n,row)=>n+(row.lockedServings??0),0),
      actualServings: rows.reduce((n,row)=>n+(row.actualServings??0),0),
      plannedServings: rows.reduce((n,row) => n + (row.plannedServings ?? 0), 0),
      mealsInProgress: rows.filter(row =>
        !["NO_APPROVED_MENU", "NOT_RECORDED", "READY"].includes(row.status)).length,
      rows,
    };
  }

  /** Aggregated chart data for UBND only; max 31 calendar days per request. */
  async wardReportInsights(
    user: AuthUser,
    input: { from?: string; to?: string; schoolId?: string; mealType?: string },
  ) {
    if (user.role !== UserRole.UBND_ADMIN || !user.wardId) {
      throw new ForbiddenException("Chỉ UBND được xem thống kê thuộc phường quản lý.");
    }
    const parseDate = (raw: string | undefined) => {
      if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw))
        throw new ForbiddenException("Ngày thống kê không hợp lệ.");
      const value = new Date(raw + "T00:00:00.000Z");
      if (!Number.isFinite(value.getTime()) || value.toISOString().slice(0, 10) !== raw)
        throw new ForbiddenException("Ngày thống kê không hợp lệ.");
      return value;
    };
    const from = parseDate(input.from);
    const to = parseDate(input.to);
    const spanDays = Math.round((to.getTime() - from.getTime()) / 86400000) + 1;
    if (spanDays < 1 || spanDays > 31) {
      throw new ForbiddenException("Chỉ xem tối đa 31 ngày liên tiếp mỗi lần.");
    }
    const allowedMeals = ["BREAKFAST", "LUNCH", "SNACK", "DINNER"];
    if (input.mealType && !allowedMeals.includes(input.mealType)) {
      throw new ForbiddenException("Loại bữa ăn không hợp lệ.");
    }
    if (input.schoolId && !/^[0-9a-f-]{36}$/i.test(input.schoolId)) {
      throw new ForbiddenException("Mã trường không hợp lệ.");
    }
    const wardId = user.wardId;
    const schools = await this.prisma.school.findMany({
      where: { wardId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
    if (input.schoolId && !schools.some(school => school.id === input.schoolId)) {
      throw new ForbiddenException("Trường không thuộc phạm vi quản lý.");
    }
    const end = new Date(to.getTime() + 86400000);
    const schoolScope = { school: { wardId }, ...(input.schoolId ? { schoolId: input.schoolId } : {}) };
    const [plans, supervision, feedback] = await Promise.all([
      this.prisma.mealPlan.findMany({
        where: {
          ...schoolScope, serviceDate: { gte: from, lt: end },
          ...(input.mealType ? { mealType: input.mealType as "BREAKFAST" | "LUNCH" | "SNACK" | "DINNER" } : {}),
          revisions: { some: { status: "APPROVED" } },
        },
        select: {
          id: true, schoolId: true, serviceDate: true, mealType: true,
          kitchen: { select: { type: true } },
          revisions: {
            where: { status: "APPROVED" }, orderBy: { revisionNo: "desc" }, take: 1,
            select: { ageGroups: { select: { plannedServings: true } } },
          },
        },
      }),
      this.prisma.supervisionMeal.findMany({
        where: {
          ...schoolScope, serviceDate: { gte: from, lt: end },
          ...(input.mealType ? { mealType: input.mealType } : {}),
        },
        select: { schoolId: true, serviceDate: true, mealType: true, stages: true, checks: true,
          kitchen: { select: { type: true } } },
      }),
      // Feedback is timestamped in UTC, and its reporting day is local UTC+7.
      this.prisma.parentSchoolFeedback.findMany({
        where: {
          ...schoolScope,
          createdAt: {
            gte: new Date(from.getTime() - 7 * 3600000),
            lt: new Date(end.getTime() - 7 * 3600000),
          },
        },
        select: { schoolId: true, status: true, createdAt: true },
      }),
    ]);
    type DayRow = {
      date: string; approvedMeals: number; plannedServings: number;
      ready: number; progress: number; notRecorded: number;
      feedbackTotal: number; feedbackReplied: number;
    };
    type SchoolRow = {
      schoolId: string; schoolName: string; plannedServings: number;
      approvedMeals: number; readyMeals: number; feedbackTotal: number;
    };
    const days: DayRow[] = Array.from({ length: spanDays }, (_, index) => ({
      date: new Date(from.getTime() + index * 86400000).toISOString().slice(0, 10),
      approvedMeals: 0, plannedServings: 0, ready: 0, progress: 0,
      notRecorded: 0, feedbackTotal: 0, feedbackReplied: 0,
    }));
    const dayMap = new Map(days.map(row => [row.date, row]));
    const schoolMap = new Map<string, SchoolRow>(
      schools.filter(school => !input.schoolId || school.id === input.schoolId).map(school => [
        school.id,
        { schoolId: school.id, schoolName: school.name, plannedServings: 0,
          approvedMeals: 0, readyMeals: 0, feedbackTotal: 0 },
      ]),
    );
    const supervisionKey = (schoolId: string, date: string, mealType: string) =>
      schoolId + "|" + date + "|" + mealType;
    const records = new Map(supervision.map(item => [
      supervisionKey(item.schoolId, item.serviceDate.toISOString().slice(0, 10), item.mealType), item,
    ] as const));
    const checkIds = [
      { key: "ingredient_receipt", label: "Kiểm thực bước 1" },
      { key: "processing", label: "Kiểm thực bước 2" },
      { key: "before_serving", label: "Kiểm thực bước 3" },
      { key: "food_sample", label: "Lưu mẫu thức ăn" },
    ];
    const checks = checkIds.map(item => ({
      ...item, confirmed: 0, reported: 0, notRecorded: 0,
    }));
    const stages = [
      { key: "DISPATCHED", label: "Xuất bếp", confirmed: 0, eligible: 0 },
      { key: "ARRIVED", label: "Đến trường", confirmed: 0, eligible: 0 },
      { key: "PLATED", label: "Ra món", confirmed: 0, eligible: 0 },
      { key: "READY", label: "Sẵn sàng phục vụ", confirmed: 0, eligible: 0 },
    ];
    const object = (raw: unknown): Record<string, unknown> =>
      raw && typeof raw === "object" && !Array.isArray(raw)
        ? raw as Record<string, unknown> : {};
    const confirmedStage = (raw: unknown) => {
      const value = object(raw);
      return value.confirmed === true &&
        value.revisionRequested !== true && value.needsAttention !== true;
    };
    for (const plan of plans) {
      const date = plan.serviceDate.toISOString().slice(0, 10);
      const day = dayMap.get(date);
      const school = schoolMap.get(plan.schoolId);
      if (!day || !school) continue;
      const servings = plan.revisions[0]?.ageGroups.reduce(
        (sum, group) => sum + group.plannedServings, 0,
      ) ?? 0;
      day.approvedMeals++;
      day.plannedServings += servings;
      school.approvedMeals++;
      school.plannedServings += servings;
      const record = records.get(supervisionKey(plan.schoolId, date, plan.mealType));
      const stageData = object(record?.stages);
      const ready = confirmedStage(stageData.READY);
      const progressing = ["DISPATCHED", "ARRIVED", "PLATED"]
        .some(key => confirmedStage(stageData[key]));
      if (ready) { day.ready++; school.readyMeals++; }
      else if (progressing) day.progress++;
      else day.notRecorded++;
      for (const stage of stages) {
        // School kitchens do not have dispatch/arrival milestones.
        const applicable = ["DISPATCHED", "ARRIVED"].includes(stage.key)
          ? (plan.kitchen?.type ?? record?.kitchen?.type) === "CENTRAL"
          : true;
        if (applicable) {
          stage.eligible++;
          if (confirmedStage(stageData[stage.key])) stage.confirmed++;
        }
      }
      const checkData = object(record?.checks);
      for (const check of checks) {
        const status = object(checkData[check.key]).status;
        if (status === "confirmed" || status === "CONFIRMED") check.confirmed++;
        else if (status === "reported") check.reported++;
        else check.notRecorded++;
      }
    }
    for (const item of feedback) {
      const date = new Date(item.createdAt.getTime() + 7 * 3600000)
        .toISOString().slice(0, 10);
      const day = dayMap.get(date);
      const school = schoolMap.get(item.schoolId);
      if (!day || !school) continue;
      day.feedbackTotal++;
      school.feedbackTotal++;
      if (item.status === "REPLIED") day.feedbackReplied++;
    }
    return {
      from: input.from, to: input.to, schools: [...schoolMap.values()],
      days, stages, checks,
      feedback: {
        total: feedback.length,
        replied: feedback.filter(item => item.status === "REPLIED").length,
        received: feedback.filter(item => item.status !== "REPLIED").length,
      },
      notes: {
        plannedServings: "Suất dự kiến theo phiên bản thực đơn đã duyệt.",
        supervision: "Chỉ tính các mốc xác nhận, không suy diễn mốc chưa ghi nhận.",
        checks: "Trạng thái ghi nhận hồ sơ kiểm thực không phải kết luận an toàn thực phẩm.",
        feedback: "Trạng thái phản hồi tính tại thời điểm xem cho ý kiến gửi trong kỳ.",
      },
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

  /** School-only daily report. Never take the school ID from browser input. */
  async schoolDailyReport(user: AuthUser, date: string) {
    if (user.role !== UserRole.SCHOOL_ADMIN || !user.schoolId)
      throw new ForbiddenException('Chỉ BGH được xem báo cáo trường của mình.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
      throw new ForbiddenException('Ngày báo cáo không hợp lệ.');
    const serviceDate = new Date(date + 'T00:00:00.000Z');
    if (!Number.isFinite(serviceDate.getTime()) || serviceDate.toISOString().slice(0, 10) !== date)
      throw new ForbiddenException('Ngày báo cáo không hợp lệ.');
    const schoolId = user.schoolId;
    const feedbackStart = new Date(serviceDate.getTime() - 7 * 3600000);
    const feedbackEnd = new Date(feedbackStart.getTime() + 86400000);
    const [school, plans, operations, feedbackCount] = await Promise.all([
      this.prisma.school.findUnique({where:{id:schoolId},select:{id:true,name:true,code:true}}),
      this.prisma.mealPlan.findMany({
        where:{schoolId,serviceDate},
        select:{
          id:true,mealType:true,
          _count:{select:{parentChoices:true}},
          servingLock:{select:{snapshot:true,lockedAt:true}},
          revisions:{orderBy:{revisionNo:'desc'},take:1,select:{status:true,revisionNo:true}},
        },
        orderBy:{mealType:'asc'},
      }),
      this.prisma.supervisionMeal.findMany({
        where:{schoolId,serviceDate},
        select:{mealType:true,stages:true},
      }),
      this.prisma.parentSchoolFeedback.count({
        where:{schoolId,createdAt:{gte:feedbackStart,lt:feedbackEnd}},
      }),
    ]);
    if (!school) throw new ForbiddenException('Không tìm thấy trường được phân quyền.');
    const stagesByMeal = new Map<string,unknown>(operations.map(item=>[item.mealType,item.stages] as const));
    const stagesFor = (raw:unknown):string => {
      const stages = raw && typeof raw === 'object' && !Array.isArray(raw)
        ? raw as Record<string,unknown> : {};
      const confirmed = (key:string) => {
        const value=stages[key];
        if(!value || typeof value !== 'object' || Array.isArray(value))return false;
        const item=value as Record<string,unknown>;
        return item.confirmed===true && item.revisionRequested!==true && item.needsAttention!==true;
      };
      if(confirmed('READY'))return 'READY';
      if(confirmed('PLATED'))return 'PLATED';
      if(confirmed('ARRIVED'))return 'ARRIVED';
      if(confirmed('DISPATCHED'))return 'DISPATCHED';
      return 'NOT_RECORDED';
    };
    const rows=plans.map(plan=>{
      const revision=plan.revisions[0];
      const snapshot=plan.servingLock?.snapshot;
      const data=snapshot && typeof snapshot==='object' && !Array.isArray(snapshot)
        ? snapshot as Record<string,unknown> : {};
      const totalSelected=data.totalSelected;
      const servings=plan.servingLock && typeof totalSelected==='number' && Number.isSafeInteger(totalSelected) && totalSelected>=0
        ? totalSelected : null;
      return {
        id:plan.id,schoolId,schoolName:school.name,mealType:plan.mealType,
        registeredServings:plan._count.parentChoices,
        lockedServings:servings,
        actualServings:(()=>{
          const raw=stagesByMeal.get(plan.mealType);
          const stages=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:{};
          const plated=stages.PLATED&&typeof stages.PLATED==='object'&&!Array.isArray(stages.PLATED)?stages.PLATED as Record<string,unknown>:{};
          const serving=plated.serving&&typeof plated.serving==='object'&&!Array.isArray(plated.serving)?plated.serving as Record<string,unknown>:{};
          const value=serving.actualServings;
          return plated.confirmed===true&&plated.needsAttention!==true&&plated.revisionRequested!==true&&typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:null;
        })(),
        plannedServings:servings,
        servingLocked:!!plan.servingLock,
        menuStatus:revision?.status??'NO_MENU',
        revisionNo:revision?.revisionNo??null,
        status:stagesFor(stagesByMeal.get(plan.mealType)),
      };
    });
    return {
      date,schoolId,schoolName:school.name,feedbackCount,
      mealsCount:rows.length,
      approvedMeals:rows.filter(row=>row.menuStatus==='APPROVED').length,
      registeredServings:rows.reduce((sum,row)=>sum+row.registeredServings,0),
      lockedServings:rows.reduce((sum,row)=>sum+(row.lockedServings??0),0),
      actualServings:rows.reduce((sum,row)=>sum+(row.actualServings??0),0),
      plannedServings:rows.reduce((sum,row)=>sum+(row.plannedServings??0),0),
      mealsInProgress:rows.filter(row=>['DISPATCHED','ARRIVED','PLATED'].includes(row.status)).length,
      readyMeals:rows.filter(row=>row.status==='READY').length,
      rows,
    };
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
    const suppliedCode = dto.code?.trim() || "";
    let code = suppliedCode || "TR-" + randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.prisma.school.create({
          data: {
            name,
            code,
            address: dto.address?.trim() || null,
            contactName: dto.contactName?.trim() || null,
            phone: dto.phone?.trim() || null,
            // Phường quản lý luôn lấy từ tài khoản UBND, không lấy từ client.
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
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          if (suppliedCode) throw new ConflictException("Mã trường đã tồn tại. Vui lòng làm mới mã và thử lại.");
          code = "TR-" + randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
          continue;
        }
        throw error;
      }
    }
    throw new ConflictException("Không thể cấp mã trường duy nhất. Vui lòng thử lại.");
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
