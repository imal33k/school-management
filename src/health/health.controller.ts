import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  checkHealth() {
    return {
      status: 'ok',
      application: 'school-management',
      timestamp: new Date().toISOString(),
    };
  }
}
