import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../prisma.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { AuthUser } from './auth.types';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  async register(dto: RegisterDto) {
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.email }, { phone: dto.phone }] },
    });
    if (existing)
      throw new ConflictException('Email or phone already registered.');

    const passwordHash = await bcrypt.hash(dto.password, 12);
    // Public registration always creates CUSTOMER accounts.
    // Rider accounts are created by admins after an explicit approval workflow.
    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        phone: dto.phone,
        name: dto.name,
        passwordHash,
        role: 'CUSTOMER',
        customerProfile: { create: {} },
      },
    });

    return this.signToken({ sub: user.id, email: user.email, role: user.role });
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid credentials.');
    }
    if (!user.isActive)
      throw new UnauthorizedException('Account is suspended.');
    return this.signToken({ sub: user.id, email: user.email, role: user.role });
  }

  async updateFcmToken(userId: string, role: string, fcmToken: string) {
    if (role === 'CUSTOMER') {
      await this.prisma.customerProfile.update({
        where: { userId },
        data: { fcmToken },
      });
    } else if (role === 'RIDER') {
      await this.prisma.riderProfile.update({
        where: { userId },
        data: { fcmToken },
      });
    }
    return { ok: true };
  }

  private signToken(payload: AuthUser) {
    return {
      accessToken: this.jwtService.sign(payload),
      user: { role: payload.role },
    };
  }
}
