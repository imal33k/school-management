import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { EmailService } from '../common/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

describe('AuthService email verification', () => {
  const tx = {
    emailVerificationToken: {
      updateMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      deleteMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    user: {
      update: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
  };
  const prismaMock = {
    emailVerificationToken: {
      findFirst: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    $transaction: jest.fn(
      (operation: (client: typeof tx) => Promise<unknown>) => operation(tx),
    ),
  };
  const authService = new AuthService(
    prismaMock as unknown as PrismaService,
    {} as JwtService,
    {} as EmailService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.emailVerificationToken.findFirst.mockResolvedValue({
      id: 'verification-token',
      userId: 'user-1',
    });
    tx.emailVerificationToken.updateMany.mockResolvedValue({ count: 1 });
    tx.emailVerificationToken.deleteMany.mockResolvedValue({ count: 0 });
    tx.user.update.mockResolvedValue({});
  });

  it('consumes a valid token and marks the account verified', async () => {
    await expect(
      authService.verifyEmail({ token: 'valid-token' }),
    ).resolves.toEqual({
      message: 'Email verified. You can now sign in.',
    });

    expect(tx.emailVerificationToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'verification-token',
          usedAt: null,
        }),
      }),
    );
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-1' },
        data: expect.objectContaining({
          emailVerifiedAt: expect.any(Date),
        }),
      }),
    );
  });

  it('rejects a token that was consumed concurrently', async () => {
    tx.emailVerificationToken.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      authService.verifyEmail({ token: 'used-token' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('rejects an expired or unknown token', async () => {
    prismaMock.emailVerificationToken.findFirst.mockResolvedValue(null);

    await expect(
      authService.verifyEmail({ token: 'expired-token' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});

describe('AuthService email verification bypass', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
    delete process.env.EMAIL_VERIFICATION_BYPASS;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('isEmailVerificationBypassed returns false when env var is not set', async () => {
    const { AuthService: FreshAuthService } = await import('./auth.service');
    const service = new FreshAuthService(
      {} as PrismaService,
      {} as JwtService,
      {} as EmailService,
    );
    expect((service as any).isEmailVerificationBypassed()).toBe(false);
  });

  it('isEmailVerificationBypassed returns false when env var is set to false', async () => {
    process.env.EMAIL_VERIFICATION_BYPASS = 'false';
    const { AuthService: FreshAuthService } = await import('./auth.service');
    const service = new FreshAuthService(
      {} as PrismaService,
      {} as JwtService,
      {} as EmailService,
    );
    expect((service as any).isEmailVerificationBypassed()).toBe(false);
  });

  it('isEmailVerificationBypassed returns true when env var is set to true', async () => {
    process.env.EMAIL_VERIFICATION_BYPASS = 'true';
    const { AuthService: FreshAuthService } = await import('./auth.service');
    const service = new FreshAuthService(
      {} as PrismaService,
      {} as JwtService,
      {} as EmailService,
    );
    expect((service as any).isEmailVerificationBypassed()).toBe(true);
  });
});

describe('AuthService register with email verification bypass', () => {
  const originalEnv = process.env;

  const tx = {
    user: {
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    school: {
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    schoolMembership: {
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    emailVerificationToken: {
      deleteMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
  };
  const prismaMock = {
    user: {
      findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    $transaction: jest.fn(
      (arg: unknown) => {
        if (typeof arg === 'function') {
          return arg(tx);
        }
        if (Array.isArray(arg)) {
          return Promise.all(
            arg.map((op: { then: (fn: (v: unknown) => unknown) => unknown }) => op.then?.(v => v)),
          );
        }
        return Promise.resolve([]);
      },
    ),
    school: {
      findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    refreshToken: {
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    emailVerificationToken: {
      deleteMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.school.findUnique.mockResolvedValue(null);
    prismaMock.refreshToken.create.mockResolvedValue({});
    prismaMock.emailVerificationToken.deleteMany.mockResolvedValue({ count: 0 });
    prismaMock.emailVerificationToken.create.mockResolvedValue({});
    tx.user.create.mockResolvedValue({
      id: 'user-1',
      email: 'test@example.test',
      firstName: 'School',
      lastName: 'Admin',
      phone: null,
      role: 'SCHOOL_ADMIN',
      emailVerifiedAt: new Date(),
    });
    tx.school.create.mockResolvedValue({
      id: 'school-1',
      name: 'Test School',
      slug: 'test-school',
      email: 'test@example.test',
      phone: null,
      address: null,
    });
    tx.schoolMembership.create.mockResolvedValue({});
    tx.emailVerificationToken.deleteMany.mockResolvedValue({ count: 0 });
    tx.emailVerificationToken.create.mockResolvedValue({});
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('registers user with emailVerifiedAt set when bypass is enabled', async () => {
    process.env.EMAIL_VERIFICATION_BYPASS = 'true';
    const { AuthService: FreshAuthService } = await import('./auth.service');
    const emailMock = { 
      assertConfigured: jest.fn(),
      send: jest.fn().mockResolvedValue(undefined),
    };
    const jwtMock = { signAsync: jest.fn().mockResolvedValue('access-token') };
    const authService = new FreshAuthService(
      prismaMock as unknown as PrismaService,
      jwtMock as unknown as JwtService,
      emailMock as unknown as EmailService,
    );

    const result = await authService.register({
      schoolemail: 'test@example.test',
      password: 'password123',
      schoolName: 'Test School',
      phone: null,
      schooladdress: null,
    });

    expect(result.message).toContain('Email verification is disabled');
    expect(tx.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          emailVerifiedAt: expect.any(Date),
        }),
      }),
    );
    expect(emailMock.assertConfigured).not.toHaveBeenCalled();
    expect(emailMock.send).not.toHaveBeenCalled();
  });

  it('registers user without emailVerifiedAt when bypass is disabled', async () => {
    process.env.EMAIL_VERIFICATION_BYPASS = 'false';
    const { AuthService: FreshAuthService } = await import('./auth.service');
    const emailMock = { 
      assertConfigured: jest.fn(),
      send: jest.fn().mockResolvedValue(undefined),
    };
    const jwtMock = { signAsync: jest.fn().mockResolvedValue('access-token') };
    const authService = new FreshAuthService(
      prismaMock as unknown as PrismaService,
      jwtMock as unknown as JwtService,
      emailMock as unknown as EmailService,
    );

    tx.user.create.mockResolvedValue({
      id: 'user-1',
      email: 'test@example.test',
      firstName: 'School',
      lastName: 'Admin',
      phone: null,
      role: 'SCHOOL_ADMIN',
      emailVerifiedAt: null,
    });

    await authService.register({
      schoolemail: 'test@example.test',
      password: 'password123',
      schoolName: 'Test School',
      phone: null,
      schooladdress: null,
    });

    expect(tx.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          emailVerifiedAt: null,
        }),
      }),
    );
    expect(emailMock.assertConfigured).toHaveBeenCalled();
    expect(emailMock.send).toHaveBeenCalled();
  });
});

describe('AuthService login with email verification bypass', () => {
  const originalEnv = process.env;

  const prismaMock = {
    user: {
      findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      update: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      updateMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    refreshToken: {
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
  };

  const jwtMock = { signAsync: jest.fn().mockResolvedValue('access-token') };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    prismaMock.refreshToken.create.mockResolvedValue({});
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('allows login without email verification when bypass is enabled', async () => {
    process.env.EMAIL_VERIFICATION_BYPASS = 'true';
    const { AuthService: FreshAuthService } = await import('./auth.service');
    const bcrypt = await import('bcrypt');
    const authService = new FreshAuthService(
      prismaMock as unknown as PrismaService,
      jwtMock as unknown as JwtService,
      {} as EmailService,
    );

    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'test@example.test',
      password: await bcrypt.hash('password123', 10),
      status: 'ACTIVE',
      emailVerifiedAt: null,
      failedLoginAttempts: 0,
      lockedUntil: null,
      mustChangePassword: false,
      role: 'SCHOOL_ADMIN',
    });
    prismaMock.user.updateMany.mockResolvedValue({ count: 1 });

    const result = await authService.login({
      email: 'test@example.test',
      password: 'password123',
    });

    expect(result).toHaveProperty('access_token');
    expect(result).toHaveProperty('refresh_token');
  });

  it('rejects login without email verification when bypass is disabled', async () => {
    process.env.EMAIL_VERIFICATION_BYPASS = 'false';
    const { AuthService: FreshAuthService } = await import('./auth.service');
    const bcrypt = await import('bcrypt');
    const authService = new FreshAuthService(
      prismaMock as unknown as PrismaService,
      jwtMock as unknown as JwtService,
      {} as EmailService,
    );

    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'test@example.test',
      password: await bcrypt.hash('password123', 10),
      status: 'ACTIVE',
      emailVerifiedAt: null,
      failedLoginAttempts: 0,
      lockedUntil: null,
      mustChangePassword: false,
      role: 'SCHOOL_ADMIN',
    });

    await expect(
      authService.login({
        email: 'test@example.test',
        password: 'password123',
      }),
    ).rejects.toThrow('Verify your email address before signing in');
  });

  it('allows login with verified email when bypass is disabled', async () => {
    process.env.EMAIL_VERIFICATION_BYPASS = 'false';
    const { AuthService: FreshAuthService } = await import('./auth.service');
    const bcrypt = await import('bcrypt');
    const authService = new FreshAuthService(
      prismaMock as unknown as PrismaService,
      jwtMock as unknown as JwtService,
      {} as EmailService,
    );

    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-1',
      email: 'test@example.test',
      password: await bcrypt.hash('password123', 10),
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      failedLoginAttempts: 0,
      lockedUntil: null,
      mustChangePassword: false,
      role: 'SCHOOL_ADMIN',
    });
    prismaMock.user.updateMany.mockResolvedValue({ count: 1 });

    const result = await authService.login({
      email: 'test@example.test',
      password: 'password123',
    });

    expect(result).toHaveProperty('access_token');
    expect(result).toHaveProperty('refresh_token');
  });
});