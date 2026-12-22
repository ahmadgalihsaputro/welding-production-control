import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function check() {
  try {
    const calendar = await prisma.appSetting.findUnique({ where: { key: 'production-calendar' } });
    console.log('CALPRODUCTION_CALENDAR:', JSON.stringify(calendar, null, 2));
    
    const shifts = await prisma.shiftConfig.findMany();
    console.log('SHIFTCONFIG_COUNT:', shifts.length);
    console.log('SHIFTCONFIG_DATA:', JSON.stringify(shifts, null, 2));
  } catch(e) {
    console.log('ERROR:', e.message);
  } finally {
    await prisma.$disconnect();
  }
}
check();