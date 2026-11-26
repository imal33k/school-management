import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend } from 'k6/metrics';

const endpointDurations = [
  new Trend('dashboard_duration'),
  new Trend('aggregates_duration'),
  new Trend('students_duration'),
  new Trend('teachers_duration'),
  new Trend('classes_duration'),
  new Trend('attendance_duration'),
];

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';

export const options = {
  vus: 10,
  duration: '1m',
};

export function setup() {
  const login = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({
      email: __ENV.TEST_EMAIL,
      password: __ENV.TEST_PASSWORD,
    }),
    {
      headers: {
        'Content-Type': 'application/json',
      },
    },
  );

  check(login, {
    'admin login successful': (r) => r.status === 200 || r.status === 201,
  });

  if (login.status !== 200 && login.status !== 201) {
    throw new Error(`Login failed: ${login.status} ${login.body}`);
  }

  const token = login.json('access_token');

  if (!token) {
    throw new Error('Access token was not returned.');
  }

  return { token };
}

export default function (data) {
  const headers = {
    Authorization: `Bearer ${data.token}`,
  };

  const endpoints = [
    '/dashboard',
    '/dashboard/aggregates',
    '/students?page=1&limit=20',
    '/teachers?page=1&limit=20',
    '/classes?page=1&limit=20',
    '/attendance?page=1&limit=20',
  ];

  const responses = http.batch(
    endpoints.map((endpoint) => ({
      method: 'GET',
      url: `${BASE_URL}${endpoint}`,
      params: { headers },
    })),
  );

  responses.forEach((response, index) => {
    if (response.status !== 200) {
      console.error(
        `${endpoints[index]} FAILED: status=${response.status}, body=${String(response.body).slice(0, 300)}`
      );
    }

  check(response, {
  [`${endpoints[index]} returns 200`]: (r) => r.status === 200,
});

endpointDurations[index].add(response.timings.duration);
});
}