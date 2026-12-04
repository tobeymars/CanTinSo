import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { IsEmail, IsString, MinLength, MaxLength } from 'class-validator';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';

class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(8) password!: string;
}

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto.email, dto.password);
  }

  @Post('activate-parent')
  activateParent(@Body() body:{token:string;password:string}){
    return this.auth.activateParent(body?.token,body?.password);
  }

  @UseGuards(JwtAuthGuard)
  @Post('change-password')
  changePassword(@CurrentUser() user:AuthUser,@Body() body:{currentPassword:string;newPassword:string}){
    return this.auth.changeOwnPassword(user.sub,body?.currentPassword,body?.newPassword);
  }

  @UseGuards(JwtAuthGuard)
  @Get('my-children')
  children(@CurrentUser() user:AuthUser){return this.auth.parentChildren(user.sub);}

  @UseGuards(JwtAuthGuard)
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    // Return the same public user shape as POST /auth/login.
    // JWT's "sub" is the internal subject, never the client-facing "id".
    return this.auth.profile(user.sub);
  }
}
