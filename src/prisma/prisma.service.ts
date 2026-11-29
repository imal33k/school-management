import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient,Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import type { PoolClient } from 'pg';

type PoolEvent = 'connect' | 'acquire' | 'release' | 'remove';

interface PoolListener {
  event: PoolEvent;
  listener: (...args: any[]) => void;
}

@Injectable()
export class PrismaService
  extends PrismaClient<Prisma.PrismaClientOptions, 'query'>
  implements OnModuleInit, OnModuleDestroy
{
  private readonly pool: Pool;
  private poolMonitorTimer?: NodeJS.Timeout;
  private readonly checkoutTimes = new WeakMap<PoolClient, number>();
  private readonly poolListeners: PoolListener[] = [];

  constructor() {
    const connectionString = process.env.DATABASE_URL;

    if (!connectionString) {
      throw new Error('DATABASE_URL is not configured');
    }

    const pool = new Pool({
      connectionString,
      max: 20,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    });

    const adapter = new PrismaPg(pool, { disposeExternalPool: true });

    super({
      adapter,
     log:
  process.env.NODE_ENV === 'test'
    ? [{ emit: 'event', level: 'query' }]
    : [],
    });

    this.pool = pool;

    if (process.env.NODE_ENV === 'test') {
    this.$on('query', (event) => {
      console.log(
        `[DB QUERY] ${event.duration}ms | ${event.query}`,
      );
    });

    this.registerPoolMonitoring();

    this.poolMonitorTimer = setInterval(() => {
      this.logPoolSnapshot('snapshot');
    }, 5_000);
  }

  }

  private registerPoolMonitoring() {
    const onConnect = (_client: PoolClient) => {
      this.logPoolSnapshot('connect');
    };

    const onAcquire = (client: PoolClient) => {
      try {
        this.checkoutTimes.set(client, Date.now());
      } catch {
        // never throw from a pool listener
      }
      this.logPoolSnapshot('acquire');
    };

    const onRelease = (error: Error, client: PoolClient) => {
      try {
        const startedAt = this.checkoutTimes.get(client);
        const heldMs =
          startedAt !== undefined ? Date.now() - startedAt : undefined;
        this.checkoutTimes.delete(client);
        this.logPoolSnapshot(
          'release',
          heldMs !== undefined ? `heldMs=${heldMs}` : 'heldMs=unknown',
        );
      } catch {
        // never throw from a pool listener
      }
    };

    const onRemove = (_client: PoolClient) => {
      this.logPoolSnapshot('remove');
    };

    this.pool.on('connect', onConnect);
    this.pool.on('acquire', onAcquire);
    this.pool.on('release', onRelease);
    this.pool.on('remove', onRemove);

    this.poolListeners.push(
      { event: 'connect', listener: onConnect },
      { event: 'acquire', listener: onAcquire },
      { event: 'release', listener: onRelease },
      { event: 'remove', listener: onRemove },
    );
  }

  private logPoolSnapshot(event: string, extra?: string) {
    try {
      const suffix = extra ? ` ${extra}` : '';
      console.log(
        `[DB POOL] ${new Date().toISOString()} event=${event} totalCount=${this.pool.totalCount} idleCount=${this.pool.idleCount} waitingCount=${this.pool.waitingCount}${suffix}`,
      );
    } catch {
      // never throw from monitoring
    }
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    if (this.poolMonitorTimer) {
      clearInterval(this.poolMonitorTimer);
      this.poolMonitorTimer = undefined;
    }
    for (const { event, listener } of this.poolListeners) {
      this.pool.removeListener(event, listener);
    }
    this.poolListeners.length = 0;
    await this.$disconnect();
  }
}