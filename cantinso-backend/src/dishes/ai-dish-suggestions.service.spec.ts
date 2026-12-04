import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma, UserRole } from '@prisma/client';
import { ForbiddenException, ServiceUnavailableException, BadGatewayException } from '@nestjs/common';
import type { AuthUser } from '../common/current-user.decorator';
import type { PrismaService } from '../prisma/prisma.service';
import { AiDishSuggestionsService, explainOpenAiError } from './ai-dish-suggestions.service';

const actor: AuthUser = {
  sub:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  email:'cook@example.test', role:UserRole.CENTRAL_KITCHEN,
  schoolId:null, wardId:null, kitchenId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
};
const input = {ageBand:'GRADES_1_2',mealType:'LUNCH',goal:'BALANCED'};
const nutritionReference = {
  code:'MOH-3958-QD-BYT-2025-APPENDIX-7-V1', title:'Phụ lục 7',
  documentNo:'3958/QD-BYT', appendix:'7', sourceUrl:'https://example.test',
  effectiveAt:new Date('2025-12-25'),
};
const profile = {
  sourceRowNo:1,sourceCategory:'Thực phẩm',
  edibleRatePercent:new Prisma.Decimal(100), energyKcal:new Prisma.Decimal(100),
  proteinG:new Prisma.Decimal(5), fatG:new Prisma.Decimal(2),
  carbohydrateG:new Prisma.Decimal(10),fiberG:new Prisma.Decimal(1),
  calciumMg:null,ironMg:new Prisma.Decimal(1),zincMg:null,vitaminARaeMcg:null,
  nutritionReference,
};
const ingredients = [1,2,3].map(i=>({
  id:`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`,
  code:`FOOD-${i}`,name:['Gạo','Thịt gà','Rau cải'][i-1],unit:'g',
  category:'Food',nutritionProfiles:[profile],
}));

test('AI suggestion generation enforces kitchen role and assigned kitchen', async () => {
  const service = new AiDishSuggestionsService({} as PrismaService);
  await assert.rejects(()=>service.suggest({...actor,role:UserRole.SCHOOL_ADMIN},input), ForbiddenException);
  await assert.rejects(()=>service.suggest({...actor,kitchenId:null},input),ForbiddenException);
});

test('AI cannot falsely claim to generate recipes without server API key', async () => {
  const prior=process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    await assert.rejects(()=>new AiDishSuggestionsService({} as PrismaService).suggest(actor,input),ServiceUnavailableException);
  } finally {
    if(prior === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY=prior;
  }
});

test('AI output is checked against catalog and calories are calculated on the server', async () => {
  const originalKey=process.env.OPENAI_API_KEY;
  const originalFetch=globalThis.fetch;
  process.env.OPENAI_API_KEY='test-server-key';
  globalThis.fetch=async (_url,request) => {
    const sent=JSON.parse(String(request?.body)) as {messages:Array<{content:string}>};
    assert.equal(sent.messages[1].content.includes(ingredients[0].id),true);
    return {
      ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({suggestions:[{
        title:'Cơm gà rau cải',description:'Cơm, thịt gà và rau luộc.',
        ingredients:ingredients.map(i=>({ingredientId:i.id,grams:100})),
      },{
        title:'Món không có trong danh mục',description:'AI không được tự đặt mã nguyên liệu.',
        ingredients: [{ingredientId:'unknown',grams:100},...ingredients.slice(1).map(i=>({ingredientId:i.id,grams:100}))],
      }]})}}]}),
    } as Response;
  };
  try{
    const service=new AiDishSuggestionsService({ingredient:{findMany:async()=>ingredients}} as unknown as PrismaService);
    const result=await service.suggest(actor,input);
    assert.equal(result.source,'AI');
    assert.equal(result.suggestions.length,1);
    assert.equal(result.suggestions[0].energyKcal,300);
    assert.equal(result.suggestions[0].ingredients.every(i=>i.unitCode==='g'),true);
    assert.equal(result.suggestions[0].warnings.length>0,true);
  } finally {
    globalThis.fetch=originalFetch;
    if(originalKey===undefined)delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY=originalKey;
  }
});

test('AI cannot return unvalidated or invented ingredients', async () => {
  const originalKey=process.env.OPENAI_API_KEY;
  const originalFetch=globalThis.fetch;
  process.env.OPENAI_API_KEY='test-server-key';
  globalThis.fetch=async()=>({
    ok:true,json:async()=>({choices:[{message:{content:JSON.stringify({suggestions:[{
      title:'Sai định lượng',description:'Không hợp lệ vì quá khối lượng.',
      ingredients:ingredients.map(i=>({ingredientId:i.id,grams:9999})),
    }]})}}]}),
  }) as Response;
  try{
    const service=new AiDishSuggestionsService({ingredient:{findMany:async()=>ingredients}} as unknown as PrismaService);
    await assert.rejects(()=>service.suggest(actor,input),BadGatewayException);
  } finally {
    globalThis.fetch=originalFetch;
    if(originalKey===undefined)delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY=originalKey;
  }
});

test('OpenAI errors are actionable without leaking upstream text or credentials', () => {
  const scenarios: Array<[number, {error?: {code?:string; type?:string; message?:string}} | null, RegExp]> = [
    [401, {error:{message:'secret value'}}, /API key.*401/],
    [403, {error:{message:'secret value'}}, /quyền.*403/],
    [429, {error:{code:'insufficient_quota',message:'secret value'}}, /hạn mức.*429/],
    [429, {error:{code:'rate_limit_exceeded',message:'secret value'}}, /giới hạn tốc độ.*429/],
    [404, {error:{code:'model_not_found',message:'secret value'}}, /Model OpenAI/],
    [400, {error:{message:'secret value'}}, /tham số.*400/],
    [503, null, /dịch vụ.*503/],
  ];
  for (const [status,body,message] of scenarios) {
    const error = explainOpenAiError(status,body);
    assert.match(error.message,message);
    assert.equal(error.message.includes('secret value'),false);
  }
});

test('AI API errors are propagated with actionable messages instead of generic failure', async () => {
  const originalKey=process.env.OPENAI_API_KEY;
  const originalFetch=globalThis.fetch;
  process.env.OPENAI_API_KEY='test-server-key';
  globalThis.fetch=async()=>({
    ok:false,status:429,headers:{get:()=> 'request-id'},
    json:async()=>({error:{code:'insufficient_quota',message:'Never expose upstream details'}}),
  }) as unknown as Response;
  try {
    const service=new AiDishSuggestionsService({ingredient:{findMany:async()=>ingredients}} as unknown as PrismaService);
    await assert.rejects(()=>service.suggest(actor,input),/hạn mức/);
  } finally {
    globalThis.fetch=originalFetch;
    if(originalKey===undefined)delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY=originalKey;
  }
});
