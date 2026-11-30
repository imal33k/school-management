import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../common/email.service';
import { AuthService } from './auth.service';

describe('AuthService refresh token rotation', () => {
  const now = new Date();
  const tx = {
    refreshToken: {
      updateMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      update: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    refreshTokenRotation: {
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      delete: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
  };
  const prismaMock = {
    refreshToken: {
      findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      findFirst: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      updateMany: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    refreshTokenRotation: {
      create: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
      delete: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
    },
    $transaction: jest.fn(
      (operation: (client: typeof tx) => Promise<unknown>) => operation(tx),
    ),
  };
  const jwtMock = {
    signAsync: jest.fn<(...args: unknown[]) => Promise<unknown>>(),
  };
  const authService = new AuthService(
    prismaMock as unknown as PrismaService,
    jwtMock as unknown as JwtService,
    {} as EmailService,
  );
  const storedToken = {
    id: 'refresh-1',
    userId: 'user-1',
    familyId: 'family-1',
    tokenHash: '',
    expiresAt: new Date(now.getTime() + 60_000),
    revokedAt: null,
    replacedById: null,
    user: {
      id: 'user-1',
      email: 'user@example.test',
      role: 'STUDENT',
      status: 'ACTIVE',
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.refreshToken.findUnique.mockResolvedValue(storedToken);
    prismaMock.refreshToken.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.refreshTokenRotation.create.mockResolvedValue({});
    prismaMock.refreshTokenRotation.findUnique.mockResolvedValue(null);
    prismaMock.refreshTokenRotation.delete.mockResolvedValue({});
    tx.refreshToken.updateMany.mockResolvedValue({ count: 1 });
    tx.refreshToken.create.mockResolvedValue({ id: 'refresh-2' });
    tx.refreshToken.update.mockResolvedValue({});
    tx.refreshTokenRotation.create.mockResolvedValue({});
    tx.refreshTokenRotation.findUnique.mockResolvedValue(null);
    tx.refreshTokenRotation.delete.mockResolvedValue({});
    jwtMock.signAsync.mockResolvedValue('new-access-token');
  });

  it('rotates an active refresh token atomically', async () => {
    const result = await authService.refresh('presented-refresh-token');

    expect(tx.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'refresh-1',
          revokedAt: null,
        }),
      }),
    );
    expect(tx.refreshToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          familyId: 'family-1',
        }),
      }),
    );
    expect(tx.refreshTokenRotation.create).toHaveBeenCalled();
    expect(result).toEqual(
      expect.objectContaining({
        access_token: 'new-access-token',
        token_type: 'bearer',
        expires_in: 900,
      }),
    );
  });

  it('revokes the active family when a rotated token is reused', async () => {
    prismaMock.refreshToken.findUnique.mockResolvedValue({
      ...storedToken,
      revokedAt: now,
      replacedById: 'refresh-2',
    });

    await expect(
      authService.refresh('replayed-refresh-token'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'family-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('rejects a concurrent second rotation and revokes the family', async () => {
    tx.refreshToken.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.refreshToken.findUnique
      .mockResolvedValueOnce(storedToken)
      .mockResolvedValueOnce({
        ...storedToken,
        revokedAt: now,
        replacedById: 'refresh-2',
      });
    prismaMock.refreshTokenRotation.findUnique.mockResolvedValue(null);

    await expect(
      authService.refresh('concurrently-reused-token'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(tx.refreshToken.create).not.toHaveBeenCalled();
    expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'family-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('handles legitimate concurrent refresh idempotently', async () => {
    tx.refreshToken.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.refreshToken.findUnique
      .mockResolvedValueOnce(storedToken)
      .mockResolvedValueOnce({
        ...storedToken,
        revokedAt: now,
        replacedById: 'refresh-2',
      })
      .mockResolvedValueOnce({
        id: 'refresh-2',
        userId: 'user-1',
        familyId: 'family-1',
        tokenHash: 'hash-2',
        expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
        revokedAt: null,
        replacedById: null,
        user: {
          id: 'user-1',
          email: 'user@example.test',
          role: 'STUDENT',
          status: 'ACTIVE',
        },
      });
    prismaMock.refreshTokenRotation.findUnique.mockResolvedValue(null);

    // Mock consumeRotationToken to return a valid raw token
    const consumeSpy = jest.spyOn(authService as any, 'consumeRotationToken').mockResolvedValue('raw-refresh-token-2');

    const result = await authService.refresh('concurrently-reused-token');

    expect(result).toEqual(
      expect.objectContaining({
        access_token: 'new-access-token',
        token_type: 'bearer',
        expires_in: 900,
      }),
    );
    expect(consumeSpy).toHaveBeenCalledWith('family-1');
    consumeSpy.mockRestore();
  });

  it('allows multiple concurrent refresh requests to succeed using the same rotation token', async () => {
    tx.refreshToken.updateMany.mockResolvedValue({ count: 0 });
    const rotatedToken = {
      ...storedToken,
      revokedAt: now,
      replacedById: 'refresh-2',
    };
    const successorToken = {
      id: 'refresh-2',
      userId: 'user-1',
      familyId: 'family-1',
      tokenHash: 'hash-2',
      expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
      revokedAt: null,
      replacedById: null,
      user: {
        id: 'user-1',
        email: 'user@example.test',
        role: 'STUDENT',
        status: 'ACTIVE',
      },
    };
    prismaMock.refreshToken.findUnique
      .mockResolvedValueOnce(storedToken)
      .mockResolvedValueOnce(rotatedToken)
      .mockResolvedValueOnce(successorToken)
      .mockResolvedValueOnce(storedToken)
      .mockResolvedValueOnce(rotatedToken)
      .mockResolvedValueOnce(successorToken);
    
    // Rotation token is available (not null) - simulates it being created by the first request's transaction
    const encryptedRotationToken = 'encrypted-token-data';
    const iv = 'iv-data';
    prismaMock.refreshTokenRotation.findUnique
      .mockResolvedValueOnce({ encryptedToken: encryptedRotationToken, iv, expiresAt: new Date(now.getTime() + 30_000) })
      .mockResolvedValueOnce({ encryptedToken: encryptedRotationToken, iv, expiresAt: new Date(now.getTime() + 30_000) });
    
    // Mock decryptRotationToken to return a valid token
    const decryptSpy = jest.spyOn(authService as any, 'decryptRotationToken').mockReturnValue('raw-refresh-token-2');

    // First concurrent request
    const result1 = await authService.refresh('concurrent-token-1');
    expect(result1).toEqual(
      expect.objectContaining({
        access_token: 'new-access-token',
        token_type: 'bearer',
        expires_in: 900,
        refresh_token: 'raw-refresh-token-2',
      }),
    );

    // Second concurrent request - should also succeed with the same rotation token
    const result2 = await authService.refresh('concurrent-token-2');
    expect(result2).toEqual(
      expect.objectContaining({
        access_token: 'new-access-token',
        token_type: 'bearer',
        expires_in: 900,
        refresh_token: 'raw-refresh-token-2',
      }),
    );

    // Rotation token should NOT have been deleted (allowing multiple reads)
    expect(prismaMock.refreshTokenRotation.delete).not.toHaveBeenCalled();
    expect(decryptSpy).toHaveBeenCalledTimes(2);
    decryptSpy.mockRestore();
  });
});