import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const users = await prisma.user.findMany({
    where: { role: 'SCHOOL_ADMIN' },
    select: { email: true, firstName: true, lastName: true }
  });
  console.log(users);
  await prisma.$disconnect();
}

main().catch(console.error);