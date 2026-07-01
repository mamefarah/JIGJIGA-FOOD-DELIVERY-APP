import { Body, Controller, Patch, Post, UseGuards } from '@nestjs/common';
import { Throttle, SkipThrottle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { UpdateFcmTokenDto } from './dto/update-fcm-token.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthUser } from './auth.types';

// Login and register: max 10 attempts per 60 seconds per IP.
@Throttle({ default: { ttl: 60_000, limit: 10 } })
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @SkipThrottle()
  @Patch('fcm-token')
  @UseGuards(JwtAuthGuard)
  updateFcmToken(
    @Body() dto: UpdateFcmTokenDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.authService.updateFcmToken(user.sub, user.role, dto.fcmToken);
  }
}
