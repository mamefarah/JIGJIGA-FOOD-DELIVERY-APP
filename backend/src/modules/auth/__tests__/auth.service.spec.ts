import { ConflictException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from '../auth.service';
import { PrismaService } from '../../../prisma.service';

jest.mock('bcrypt', () => ({
  hash: jest.fn().mockResolvedValue('hashed-pw'),
  compare: jest.fn().mockResolvedValue(true),
}));

function makeMockPrisma(overrides: Record<string, unknown> = {}) {
  return {
    user: {
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        role: 'CUSTOMER',
      }),
      update: jest.fn(),
    },
    customerProfile: { update: jest.fn() },
    riderProfile: { update: jest.fn() },
    ...overrides,
  };
}

const mockJwt = { sign: jest.fn().mockReturnValue('jwt-token') };

async function buildService(prismaOverrides: Record<string, unknown> = {}) {
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      AuthService,
      { provide: PrismaService, useValue: makeMockPrisma(prismaOverrides) },
      { provide: JwtService, useValue: mockJwt },
    ],
  }).compile();

  return module.get<AuthService>(AuthService);
}

const validDto = {
  email: 'rider@test.com',
  phone: '+251900000001',
  name: 'Test Rider',
  password: 'password123',
};

describe('AuthService.register', () => {
  it('always creates a CUSTOMER account regardless of caller intent', async () => {
    const svc = await buildService();
    await svc.register(validDto);
    const prisma = (svc as any).prisma;
    const createCall = prisma.user.create.mock.calls[0][0];
    expect(createCall.data.role).toBe('CUSTOMER');
  });

  it('creates a customerProfile for every new registration', async () => {
    const svc = await buildService();
    await svc.register(validDto);
    const prisma = (svc as any).prisma;
    const createCall = prisma.user.create.mock.calls[0][0];
    expect(createCall.data.customerProfile).toBeDefined();
    expect(createCall.data.riderProfile).toBeUndefined();
  });

  it('throws ConflictException when email or phone is already registered', async () => {
    const svc = await buildService({
      user: {
        findFirst: jest.fn().mockResolvedValue({ id: 'existing-user' }),
        create: jest.fn(),
      },
    });
    await expect(svc.register(validDto)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('returns a JWT token on successful registration', async () => {
    const svc = await buildService();
    const result = await svc.register(validDto);
    expect(result).toHaveProperty('accessToken');
  });
});
