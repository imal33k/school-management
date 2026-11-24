/**
 * Load-test seed: creates 2 fake schools with admins, teachers, students, parents,
 * enrollments, invoices, payments, exams, results, report cards and attendance.
 *
 * SAFETY: refuses to run unless DATABASE_URL points at the local Docker database.
 *
 * Run (from the backend project root):
 *   PowerShell:
 *     $env:DATABASE_URL="postgresql://postgres:postgres@localhost:5433/school_loadtest"
 *     npx tsx prisma/seed-loadtest.ts
 *   Mac/Linux:
 *     DATABASE_URL="postgresql://postgres:postgres@localhost:5433/school_loadtest" npx tsx prisma/seed-loadtest.ts
 */
import { randomUUID } from 'crypto';
import { faker } from '@faker-js/faker';
import * as bcrypt from 'bcrypt'; // CHECK: change to 'bcryptjs' or argon2 if that is what your app uses to hash passwords
import { PrismaClient, BillingInterval, SubscriptionStatus } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
// ---------- settings you can change ----------
const SCHOOLS = ['A', 'B'];
const STUDENTS_PER_SCHOOL = 500;
const TEACHERS_PER_SCHOOL = 10;
const ATTENDANCE_DAYS = 10;
const PASSWORD = 'LoadTest@123'; // every seeded user logs in with this
// ----------------------------------------------
const DATABASE_URL = process.env.DATABASE_URL;

if (!DATABASE_URL) {
  throw new Error('DATABASE_URL is not set.');
}

let parsedDatabaseUrl: URL;

try {
  parsedDatabaseUrl = new URL(DATABASE_URL);
} catch {
  throw new Error('DATABASE_URL is not a valid database URL.');
}

const isLocalLoadTestDatabase =
  ['localhost', '127.0.0.1'].includes(parsedDatabaseUrl.hostname) &&
  parsedDatabaseUrl.port === '5433' &&
  parsedDatabaseUrl.pathname === '/school_loadtest';

if (!isLocalLoadTestDatabase) {
  throw new Error(
    'Refusing to seed: DATABASE_URL must point to localhost:5433/school_loadtest.',
  );
}
// Your schema has no datasource url, so this is probably Prisma 7, which needs a driver adapter.
// If your app creates PrismaClient differently, copy that setup here.
const adapter = new PrismaPg({
  connectionString: DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10_000,
});

const prisma = new PrismaClient({
  adapter,
});

async function insertInChunks<T>(rows: T[], insert: (chunk: T[]) => Promise<unknown>, size = 1000) {
  for (let i = 0; i < rows.length; i += size) {
    await insert(rows.slice(i, i + size));
  }
}

function gradeFor(total: number): string {
  if (total >= 70) return 'A';
  if (total >= 60) return 'B';
  if (total >= 50) return 'C';
  if (total >= 45) return 'D';
  if (total >= 40) return 'E';
  return 'F';
}

function lastWeekdays(count: number): Date[] {
  const days: Date[] = [];
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  while (days.length < count) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) days.push(new Date(d));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return days;
}

async function seedSchool(label: string, planId: string, passwordHash: string) {
  const slug = `loadtest-school-${label.toLowerCase()}`;
  if (await prisma.school.findUnique({ where: { slug } })) {
    throw new Error(`School ${slug} already exists. Wipe the database first (see instructions).`);
  }

  const schoolId = randomUUID();
  const now = new Date();
  console.log(`\nSeeding school ${label}...`);

  // School + subscription
  await prisma.school.create({
    data: { id: schoolId, name: `Loadtest School ${label}`, slug, email: `info.${slug}@example.com`, status: 'ACTIVE' },
  });
  await prisma.subscription.create({
    data: {
      schoolId,
      planId,
      status: SubscriptionStatus.ACTIVE,
      startDate: now,
      endDate: new Date(now.getTime() + 365 * 24 * 3600 * 1000),
    },
  });

  // Session + terms
  const sessionId = randomUUID();
  await prisma.academicSession.create({
    data: {
      id: sessionId,
      schoolId,
      name: '2026/2027',
      startDate: new Date('2026-09-01'),
      endDate: new Date('2027-07-31'),
      isActive: true,
    },
  });
  const termId = randomUUID();
  await prisma.term.createMany({
    data: [
      { id: termId, academicSessionId: sessionId, name: 'First Term', type: 'FIRST', startDate: new Date('2026-09-01'), endDate: new Date('2026-12-15'), isActive: true },
      { id: randomUUID(), academicSessionId: sessionId, name: 'Second Term', type: 'SECOND', startDate: new Date('2027-01-10'), endDate: new Date('2027-04-10') },
      { id: randomUUID(), academicSessionId: sessionId, name: 'Third Term', type: 'THIRD', startDate: new Date('2027-04-25'), endDate: new Date('2027-07-25') },
    ],
  });

  // Class levels + classes
  const levelNames = ['JSS 1', 'JSS 2', 'JSS 3', 'SS 1', 'SS 2', 'SS 3'];
  const levels = levelNames.map((name, i) => ({
    id: randomUUID(), schoolId, name, sortOrder: i, isFinal: i === levelNames.length - 1,
  }));
  await prisma.classLevel.createMany({ data: levels });
  const classes = levels.map((l) => ({
    id: randomUUID(), schoolId, academicSessionId: sessionId, name: `${l.name} A`, level: l.name, capacity: 120, levelId: l.id,
  }));
  await prisma.schoolClass.createMany({ data: classes });

  // Subjects + class subjects
  const subjectNames = ['Mathematics', 'English Language', 'Basic Science', 'Social Studies', 'Civic Education', 'Computer Studies', 'Agricultural Science', 'Business Studies'];
  const subjects = subjectNames.map((name) => ({ id: randomUUID(), schoolId, name, code: name.slice(0, 3).toUpperCase() }));
  await prisma.subject.createMany({ data: subjects });
  await prisma.classSubject.createMany({
    data: classes.flatMap((c) => subjects.map((s) => ({ id: randomUUID(), classId: c.id, subjectId: s.id }))),
  });

  // Admin + teachers (users, memberships, teacher profiles)
  const adminId = randomUUID();
  const adminEmail = `loadtest.admin.${label.toLowerCase()}@example.com`;
  const teacherUsers = Array.from({ length: TEACHERS_PER_SCHOOL }, (_, i) => ({
    id: randomUUID(),
    email: `loadtest.teacher${i + 1}.${label.toLowerCase()}@example.com`,
    firstName: faker.person.firstName(),
    lastName: faker.person.lastName(),
  }));
  await prisma.user.createMany({
    data: [
      { id: adminId, email: adminEmail, firstName: 'Load', lastName: `Admin ${label}`, role: 'SCHOOL_ADMIN', password: passwordHash, emailVerifiedAt: now, mustChangePassword: false },
      ...teacherUsers.map((t) => ({ ...t, role: 'TEACHER' as const, password: passwordHash, emailVerifiedAt: now, mustChangePassword: false })),
    ],
  });
  await prisma.schoolMembership.createMany({
    data: [
      { userId: adminId, schoolId, role: 'SCHOOL_ADMIN' as const },
      ...teacherUsers.map((t) => ({ userId: t.id, schoolId, role: 'TEACHER' as const })),
    ],
  });
  await prisma.teacher.createMany({
    data: teacherUsers.map((t, i) => ({
      id: randomUUID(), schoolId, userId: t.id, employeeId: `${label}-EMP-${String(i + 1).padStart(3, '0')}`,
      firstName: t.firstName, lastName: t.lastName, email: t.email,
    })),
  });

  // Students, parents, guardians, enrollments
  const students = Array.from({ length: STUDENTS_PER_SCHOOL }, (_, i) => {
    const cls = classes[i % classes.length];
    return {
      id: randomUUID(),
      classId: cls.id,
      admissionNumber: `${label}/2026/${String(i + 1).padStart(4, '0')}`,
      firstName: faker.person.firstName(),
      lastName: faker.person.lastName(),
      gender: faker.helpers.arrayElement(['MALE', 'FEMALE'] as const),
    };
  });
  await insertInChunks(students, (chunk) =>
    prisma.student.createMany({
      data: chunk.map((s) => ({
        id: s.id, schoolId, admissionNumber: s.admissionNumber, firstName: s.firstName, lastName: s.lastName,
        gender: s.gender, dateOfBirth: faker.date.birthdate({ min: 10, max: 18, mode: 'age' }), status: 'ACTIVE' as const,
      })),
    }),
  );
  const parents = students.map((s) => ({ id: randomUUID(), studentId: s.id, lastName: s.lastName }));
  await insertInChunks(parents, (chunk) =>
    prisma.parent.createMany({
      data: chunk.map((p) => ({
        id: p.id, schoolId, firstName: faker.person.firstName(), lastName: p.lastName,
        email: `parent.${p.id.slice(0, 8)}@example.com`, phone: faker.phone.number(),
      })),
    }),
  );
  await insertInChunks(parents, (chunk) =>
    prisma.studentGuardian.createMany({
      data: chunk.map((p) => ({ studentId: p.studentId, parentId: p.id, relationship: 'GUARDIAN' as const, isPrimary: true })),
    }),
  );
  await insertInChunks(students, (chunk) =>
    prisma.enrollment.createMany({
      data: chunk.map((s) => ({ studentId: s.id, classId: s.classId, academicSessionId: sessionId })),
    }),
  );

  // Fees, invoices, payments
  const feeByClass = new Map<string, string>();
  const fees = classes.map((c) => {
    const id = randomUUID();
    feeByClass.set(c.id, id);
    return { id, schoolId, termId, name: 'Tuition', amount: 150000, levelId: c.levelId, classId: c.id };
  });
  await prisma.feeStructure.createMany({ data: fees });

  const invoices = students.map((s, i) => {
    const roll = i % 10; // 50% paid, 20% partial, 30% unpaid
    const status = roll < 5 ? 'PAID' : roll < 7 ? 'PARTIALLY_PAID' : 'UNPAID';
    const amountPaid = status === 'PAID' ? 150000 : status === 'PARTIALLY_PAID' ? 75000 : 0;
    return {
      id: randomUUID(), studentId: s.id, feeStructureId: feeByClass.get(s.classId)!,
      invoiceNumber: `INV-${label}-${String(i + 1).padStart(5, '0')}`, amountPaid, status: status as 'PAID' | 'PARTIALLY_PAID' | 'UNPAID',
    };
  });
  await insertInChunks(invoices, (chunk) =>
    prisma.invoice.createMany({
      data: chunk.map((inv) => ({
        id: inv.id, schoolId, studentId: inv.studentId, feeStructureId: inv.feeStructureId, termId,
        invoiceNumber: inv.invoiceNumber, amount: 150000, amountPaid: inv.amountPaid, status: inv.status,
        dueDate: new Date('2026-10-15'),
      })),
    }),
  );
  await insertInChunks(invoices.filter((i) => i.amountPaid > 0), (chunk) =>
    prisma.payment.createMany({
      data: chunk.map((inv) => ({
        schoolId, studentId: inv.studentId, invoiceId: inv.id, reference: `LT-${label}-${randomUUID()}`,
        amount: inv.amountPaid, status: 'SUCCESSFUL' as const, provider: 'PAYSTACK', paidAt: now,
      })),
    }),
  );

  // Exams, results, report cards
  const exams = classes.map((c) => ({
    id: randomUUID(), schoolId, sessionId, termId, classId: c.id, name: 'First Term Examination', status: 'PUBLISHED' as const,
  }));
  await prisma.examination.createMany({ data: exams });
  const examByClass = new Map(classes.map((c, i) => [c.id, exams[i].id]));
  await prisma.examinationSubject.createMany({
    data: exams.flatMap((e) => subjects.map((s) => ({ examinationId: e.id, subjectId: s.id, maxScore: 100 }))),
  });

  const totals = new Map<string, number>(); // studentId -> total score
  const results = students.flatMap((s) =>
    subjects.map((sub) => {
      const ca = faker.number.int({ min: 10, max: 40 });
      const exam = faker.number.int({ min: 15, max: 60 });
      const total = ca + exam;
      totals.set(s.id, (totals.get(s.id) ?? 0) + total);
      return {
        studentId: s.id, examinationId: examByClass.get(s.classId)!, subjectId: sub.id, termId,
        caScore: ca, examScore: exam, totalScore: total, grade: gradeFor(total),
      };
    }),
  );
  await insertInChunks(results, (chunk) => prisma.result.createMany({ data: chunk }));

  const classSizes = new Map<string, number>();
  students.forEach((s) => classSizes.set(s.classId, (classSizes.get(s.classId) ?? 0) + 1));
  const reportCards = classes.flatMap((c) =>
    students
      .filter((s) => s.classId === c.id)
      .sort((a, b) => (totals.get(b.id) ?? 0) - (totals.get(a.id) ?? 0))
      .map((s, idx) => ({
        schoolId, studentId: s.id, examinationId: examByClass.get(c.id)!,
        totalScore: totals.get(s.id) ?? 0, average: (totals.get(s.id) ?? 0) / subjects.length,
        position: idx + 1, classSize: classSizes.get(c.id) ?? 0, subjectCount: subjects.length,
        status: 'PUBLISHED' as const, publishedAt: now,
      })),
  );
  await insertInChunks(reportCards, (chunk) => prisma.reportCard.createMany({ data: chunk }));

  // Attendance
  const days = lastWeekdays(ATTENDANCE_DAYS);
  const attendance = students.flatMap((s) =>
    days.map((date) => ({
      studentId: s.id, classId: s.classId, date,
      status: faker.helpers.weightedArrayElement([
        { weight: 88, value: 'PRESENT' as const },
        { weight: 6, value: 'ABSENT' as const },
        { weight: 6, value: 'LATE' as const },
      ]),
    })),
  );
  await insertInChunks(attendance, (chunk) => prisma.attendance.createMany({ data: chunk }));

  console.log(`  done: ${students.length} students, ${results.length} results, ${attendance.length} attendance rows`);
  return { school: slug, adminEmail, teacherEmail: teacherUsers[0].email };
}

async function main() {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);

  const plan = await prisma.plan.upsert({
    where: { name: 'Loadtest Plan' },
    update: {},
    create: { name: 'Loadtest Plan', price: 10000, billingInterval: BillingInterval.MONTHLY },
  });

  const summary = [];
  for (const label of SCHOOLS) {
    summary.push(await seedSchool(label, plan.id, passwordHash));
  }

  console.log('\nSeed complete. Log in with:');
  console.table(summary.map((s) => ({ ...s, password: PASSWORD })));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());