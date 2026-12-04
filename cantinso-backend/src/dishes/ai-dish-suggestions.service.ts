import { BadGatewayException, ForbiddenException, Injectable, Logger, ServiceUnavailableException, UnauthorizedException, HttpException, HttpStatus } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { buildNutritionSnapshot } from './dish-nutrition-calculator';
import type { AuthUser } from '../common/current-user.decorator';

type SuggestionInput = { ageBand: string; mealType: string; goal?: string; avoid?: string[] };

type OpenAiErrorBody = { error?: { code?: string; type?: string; message?: string } };

export function explainOpenAiError(status: number, body: OpenAiErrorBody | null): Error {
  const code = body?.error?.code;
  if (status === 401) return new UnauthorizedException('OpenAI từ chối API key (401). Hãy kiểm tra OPENAI_API_KEY trong backend và khởi động lại.');
  if (status === 403) return new ForbiddenException('OpenAI từ chối quyền truy cập (403). Kiểm tra quyền Chat Completions: Request trong API key và quyền truy cập model của project.');
  if (status === 429 && (code === 'insufficient_quota' || body?.error?.type === 'insufficient_quota')) {
    return new ServiceUnavailableException('OpenAI API hết hạn mức hoặc chưa có số dư thanh toán (429, insufficient_quota). Kiểm tra Billing và project.');
  }
  if (status === 429) return new HttpException('OpenAI giới hạn tốc độ gửi yêu cầu (429). Hãy thử lại sau.', HttpStatus.TOO_MANY_REQUESTS);
  if (status === 404 || code === 'model_not_found') return new ServiceUnavailableException('Model OpenAI không tồn tại hoặc project không có quyền dùng. Kiểm tra OPENAI_MODEL.');
  if (status === 400) return new BadGatewayException('OpenAI từ chối tham số yêu cầu (400). Kiểm tra model và khả năng hỗ trợ JSON mode.');
  if (status >= 500) return new BadGatewayException(`OpenAI đang gặp lỗi dịch vụ (${status}). Hãy thử lại sau.`);
  return new BadGatewayException(`OpenAI không xử lý được yêu cầu (HTTP ${status}). Kiểm tra cấu hình API trên backend.`);
}

const REFERENCE = 'MOH-3958-QD-BYT-2025-APPENDIX-7-V1';
const MEALS = new Set(['BREAKFAST', 'LUNCH', 'SNACK']);
const BANDS = new Set(['GRADES_1_2','GRADES_3_4','GRADES_5','GRADES_3_5','AGES_10_11','GRADES_6_9','GRADES_10_12']);
const GOALS = new Set(['BALANCED','PROTEIN','VEGETABLE','CALCIUM']);
const safeText = (value: unknown, limit: number) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const asRecord = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

@Injectable()
export class AiDishSuggestionsService {
  private readonly logger = new Logger(AiDishSuggestionsService.name);
  constructor(private readonly prisma: PrismaService) {}

  async suggest(user: AuthUser, input: SuggestionInput) {
    if (!['CENTRAL_KITCHEN','SCHOOL_KITCHEN'].includes(user.role) || !user.kitchenId) {
      throw new ForbiddenException('Chỉ tài khoản bếp được yêu cầu AI gợi ý món.');
    }
    if (!BANDS.has(input?.ageBand) || !MEALS.has(input?.mealType) || (input.goal && !GOALS.has(input.goal))) {
      throw new ForbiddenException('Nhóm tuổi, loại bữa hoặc mục tiêu không được hỗ trợ cho AI.');
    }
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableException('Chưa cấu hình OPENAI_API_KEY trên backend. Không thể tạo gợi ý AI.');
    }
    const avoid = Array.isArray(input.avoid) ? input.avoid.filter(v => typeof v === 'string').slice(0, 12) : [];
    const ingredients = await this.prisma.ingredient.findMany({
      where: { nutritionProfiles: { some: { nutritionReference: { code: REFERENCE } } } },
      take: 150,
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
      select: {
        id: true, code: true, name: true, category: true, unit: true,
        nutritionProfiles: {
          where: { nutritionReference: { code: REFERENCE } }, take: 1,
          include: { nutritionReference: { select: {
            code:true,title:true,documentNo:true,appendix:true,sourceUrl:true,effectiveAt:true,
          } } },
        },
      },
    });
    if (ingredients.length < 3) {
      throw new ServiceUnavailableException('Danh mục nguyên liệu chuẩn chưa đủ dữ liệu để AI xây dựng công thức.');
    }
    const allowed = new Map(ingredients.map(i => [i.id, i]));
    const prompt = {
      task: 'Đề xuất chính xác 3 món hoặc suất ăn học đường khác nhau cho một suất, chưa được phê duyệt. Chỉ dùng ingredientId từ danh mục, trọng lượng là gam nguyên liệu trước chế biến.',
      ageBand: input.ageBand, mealType: input.mealType, goal: input.goal ?? 'BALANCED', avoid,
      rules: [
        'Không sử dụng thành phần thuộc danh sách cần tránh, kể cả dầu, gia vị hoặc thành phần ẩn.',
        'Mỗi món gồm 3 đến 7 nguyên liệu không trùng mã. Ưu tiên có tinh bột, nguồn đạm, rau nếu thích hợp.',
        'Mỗi nguyên liệu phải có gram > 0 và <= 500; không dùng ml, kg, thìa, quả hay định lượng không chắc chắn.',
        'Chỉ trả JSON dạng {"suggestions":[{"title":"...", "description":"...", "ingredients":[{"ingredientId":"...", "grams":80}]}]}.',
        'Không bịa nguyên liệu, dị ứng, dinh dưỡng, kết quả xét nghiệm hoặc khẳng định món đạt chuẩn.',
      ],
      catalog: ingredients.map(i => ({ id:i.id, name:i.name, category:i.category })),
    };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 22000);
    let modelResponse: unknown;
    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type':'application/json', Authorization:`Bearer ${apiKey}` },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
          temperature: 0.65, max_tokens: 1800,
          response_format: { type: 'json_object' },
          messages: [
            { role:'system', content:'Bạn là trợ lý lên công thức bữa ăn học đường. Chỉ tạo gợi ý để con người kiểm tra. Tuân thủ nghiêm dữ liệu mã nguyên liệu và yêu cầu JSON, không trả markdown.' },
            { role:'user', content:JSON.stringify(prompt) },
          ],
        }),
      });
      if (!response.ok) {
        const errorBody = await response.json().catch(() => null) as OpenAiErrorBody | null;
        this.logger.warn(`OpenAI request failed: HTTP ${response.status}, code=${errorBody?.error?.code || 'unknown'}, requestId=${response.headers?.get('x-request-id') || 'unknown'}`);
        throw explainOpenAiError(response.status, errorBody);
      }
      const body = await response.json() as {choices?: Array<{message?:{content?:string}}>} ;
      const content = body.choices?.[0]?.message?.content;
      if (!content) throw new BadGatewayException('OpenAI trả về nội dung rỗng. Hãy thử tạo gợi ý lại.');
      try {
        modelResponse = JSON.parse(content);
      } catch {
        throw new BadGatewayException('OpenAI trả về dữ liệu không đúng định dạng JSON. Hãy thử tạo gợi ý lại.');
      }
    } catch (error) {
      if (error instanceof UnauthorizedException || error instanceof ForbiddenException ||
          error instanceof ServiceUnavailableException || error instanceof HttpException ||
          error instanceof BadGatewayException) throw error;
      if (controller.signal.aborted) {
        throw new BadGatewayException('Yêu cầu AI quá thời gian xử lý (22 giây). Hãy thử lại.');
      }
      this.logger.warn('Unable to reach OpenAI API (network or TLS failure).');
      throw new BadGatewayException('Không kết nối được máy chủ OpenAI. Kiểm tra Internet, proxy, DNS hoặc tường lửa của backend.');
    } finally { clearTimeout(timeout); }

    const rawSuggestions = asRecord(modelResponse)?.suggestions;
    const result: Array<{title:string;description:string;ingredients:Array<{ingredientId:string;name:string;quantity:number;unitCode:'g'}>;energyKcal:number;warnings:string[]}> = [];
    if (Array.isArray(rawSuggestions)) for (const candidate of rawSuggestions.slice(0, 6)) {
      const recipe = asRecord(candidate);
      if (!recipe || !Array.isArray(recipe.ingredients)) continue;
      const title = safeText(recipe.title, 120);
      const description = safeText(recipe.description, 260);
      if (title.length < 5 || description.length < 8 || recipe.ingredients.length < 3 || recipe.ingredients.length > 7) continue;
      const selections: Array<{ingredientId:string;name:string;quantity:number;unitCode:'g'}> = [];
      const seen = new Set<string>();
      for (const raw of recipe.ingredients) {
        const entry = asRecord(raw);
        const id = entry?.ingredientId;
        const grams = entry?.grams;
        if (typeof id !== 'string' || seen.has(id) || !allowed.has(id) || typeof grams !== 'number' ||
            !Number.isFinite(grams) || grams <= 0 || grams > 500) break;
        seen.add(id);
        selections.push({ ingredientId:id, name:allowed.get(id)!.name, quantity:Math.round(grams * 10)/10, unitCode:'g' });
      }
      if (selections.length !== recipe.ingredients.length) continue;
      // Ingredient exclusions are enforced again after generation, never trusted to the model alone.
      const forbidden = avoid.map(v=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase());
      if (selections.some(i => forbidden.some(v => i.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(v)))) continue;
      const snapshot = buildNutritionSnapshot(selections.map(i=>({ingredientId:i.ingredientId,quantity:i.quantity,unitCode:i.unitCode})), ingredients.filter(i => seen.has(i.id)));
      if (!snapshot.coverage.recipeReady) continue;
      if (result.some(i=>i.title.toLocaleLowerCase('vi')===title.toLocaleLowerCase('vi'))) continue;
      result.push({
        title, description, ingredients:selections,
        energyKcal:snapshot.totals.energyKcal as number, warnings:snapshot.warnings,
      });
      if (result.length === 3) break;
    }
    if (!result.length) {
      throw new BadGatewayException('AI chưa tạo được công thức hợp lệ với danh mục nguyên liệu chuẩn. Hãy thử gợi ý lại.');
    }
    return { source:'AI', suggestions:result, note:'Gợi ý cần bếp kiểm tra định lượng, dị ứng, điều kiện chế biến và trình duyệt theo quy trình. Dinh dưỡng được backend tính lại từ Phụ lục 7.' };
  }
}
