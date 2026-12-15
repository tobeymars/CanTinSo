import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { json } from 'express';
import { AppModule } from './app.module';

function productionConfiguration() {
  const corsOrigins=(process.env.CORS_ORIGIN??'http://localhost:5173')
    .split(',').map(origin=>origin.trim()).filter(Boolean);
  if(process.env.NODE_ENV==='production'){
    const secret=process.env.JWT_SECRET??'';
    if(secret.length<32 || /replace.this|changeme|test.secret|development|example|your.secret/i.test(secret))
      throw new Error('Production JWT_SECRET must be a strong, unique secret (at least 32 characters).');
    if(!process.env.DATABASE_URL)
      throw new Error('Production DATABASE_URL is required.');
    if(!process.env.CORS_ORIGIN||corsOrigins.some(origin=>!/^https:\/\/[^/]+$/i.test(origin)))
      throw new Error('Production CORS_ORIGIN must contain only explicit HTTPS website origins.');
  }
  return corsOrigins;
}

async function bootstrap() {
 const origins=productionConfiguration();
 const app = await NestFactory.create(AppModule);
 app.use(helmet());
 // Authenticated legal attachment uploads are base64 JSON (8 MB binary maximum).
 app.use(json({ limit: '12mb' }));
 app.setGlobalPrefix('api/v1');
 app.enableCors({ origin:origins, credentials:true });
 app.useGlobalPipes(new ValidationPipe({ whitelist:true, transform:true, forbidNonWhitelisted:true }));
 const port=Number(process.env.PORT??3000);
 await app.listen(port,'0.0.0.0');
 console.log(`CanTinSo API listening on port ${port}`);
}
void bootstrap();
