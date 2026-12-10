import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorator/public.decorator';
@Public()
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
