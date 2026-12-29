import request from 'supertest';
import jwt from 'jsonwebtoken';
import { AuthSession, User } from '../src/models/index.js';
import { Client, PASSWORD, app, createAdmin, createStudent, login, ok } from './helpers.js';

let admin;
let student;
beforeAll(async () => { admin = await createAdmin(); student = await createStudent(admin); });
const refresh = (cookie) => request(app).post('/api/auth/refresh').set('X-Requested-With', 'training-crm').set('Cookie', cookie);
const cookieOf = (res) => res.headers['set-cookie']?.[0].split(';')[0];

test('admin and student can log in and get their role', () => {
  expect(admin.user.role).toBe('super_admin');
  expect(student.user.role).toBe('student');
});
test('passwords are hashed and never returned', async () => {
  const row = await User.scope('withPassword').findByPk(student.user.id);
  expect(row.passwordHash).toMatch(/^\$2/);
  expect(JSON.stringify(ok(await admin.get(`/admin/users/${student.user.id}`)))).not.toMatch(/passwordHash|\$2/);
});
test('wrong password and unknown e-mail give the same answer', async () => {
  const a = await request(app).post('/api/auth/login').send({ email: student.user.email, password: 'wrong' });
  const b = await request(app).post('/api/auth/login').send({ email: 'nobody@test.local', password: 'wrong' });
  expect([a.status, b.status]).toEqual([401, 401]);
  expect(a.body).toEqual(b.body);
});
test('there is no public registration', async () => {
  expect((await request(app).post('/api/auth/register').send({})).status).toBe(404);
  expect((await new Client().post('/admin/users', {})).status).toBe(401);
});
test('every admin endpoint refuses students and guests', async () => {
  const { adminRoutes } = await import('../src/routes/admin.js');
  const endpoints = adminRoutes.stack.filter((l) => l.route).flatMap((l) => Object.keys(l.route.methods).map((m) => [m, l.route.path.replace(/:\w+/g, '1')]));
  expect(endpoints.length).toBeGreaterThan(40);
  for (const [method, path] of endpoints) {
    expect((await student.call(method, `/admin${path}`)).status, `${method} ${path}`).toBe(403);
    expect((await new Client().call(method, `/admin${path}`)).status, `${method} ${path}`).toBe(401);
  }
});
test('admins cannot act as students', async () => { expect((await admin.get('/student/tasks')).status).toBe(403); });
test('a forged or altered token is refused', async () => {
  const [h, , s] = student.token.split('.');
  const payload = Buffer.from(JSON.stringify({ sub: String(admin.user.id), sid: jwt.decode(admin.token).sid, exp: 9999999999 })).toString('base64url');
  expect((await new Client(`${h}.${payload}.${s}`).get('/admin/users')).status).toBe(401);
  const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${payload}.`;
  expect((await new Client(none).get('/admin/users')).status).toBe(401);
});
test('refresh rotates the token; reuse of an old one ends the session', async () => {
  const c = await login(student.user.email);
  const first = await refresh(c.cookie);
  expect(first.status).toBe(200);
  expect(cookieOf(first)).not.toBe(c.cookie);
  // Within the grace period a second tab still works, but gets no new cookie.
  const parallel = await refresh(c.cookie);
  expect(parallel.status).toBe(200);
  expect(cookieOf(parallel)).toBeUndefined();
  await AuthSession.update({ rotatedAt: new Date(Date.now() - 60_000) }, { where: { id: jwt.decode(c.token).sid } });
  expect((await refresh(c.cookie)).status).toBe(401);
  expect((await refresh(cookieOf(first))).status).toBe(401);
  expect((await c.get('/profile')).status).toBe(401);
});
test('refresh needs the app header and the cookie is protected', async () => {
  expect((await request(app).post('/api/auth/refresh').set('Cookie', student.cookie)).status).toBe(403);
  const res = await request(app).post('/api/auth/login').send({ email: student.user.email, password: PASSWORD });
  expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly; SameSite=Strict/);
});
test('logout revokes the access token at once', async () => {
  const c = await login(student.user.email);
  await request(app).post('/api/auth/logout').set('X-Requested-With', 'training-crm').set('Cookie', c.cookie);
  expect((await c.get('/profile')).status).toBe(401);
});
test('deactivation and password reset end sessions', async () => {
  const c = await createStudent(admin);
  const { id, fullName, email } = c.user;
  ok(await admin.put(`/admin/users/${id}`, { fullName, email, status: 'inactive' }));
  expect((await c.get('/profile')).status).toBe(401);
  await expect(login(email)).rejects.toThrow(/inactive/);
  ok(await admin.put(`/admin/users/${id}`, { fullName, email, status: 'active' }));
  const again = await login(email);
  ok(await admin.put(`/admin/users/${id}/password`, { password: 'Another1pass' }));
  expect((await again.get('/profile')).status).toBe(401);
  await login(email, 'Another1pass');
});
test('changing the password needs the current one', async () => {
  const c = await createStudent(admin);
  expect((await c.put('/profile/password', { currentPassword: 'nope', newPassword: 'Another1pass' })).status).toBe(422);
  expect((await c.put('/profile/password', { currentPassword: PASSWORD, newPassword: 'short' })).status).toBe(422);
  ok(await c.put('/profile/password', { currentPassword: PASSWORD, newPassword: 'Another1pass' }), 204);
  await login(c.user.email, 'Another1pass');
});
test('a student cannot raise their own role or status through the profile', async () => {
  const body = ok(await student.put('/profile', { fullName: 'New Name', roleId: 1, role: 'super_admin', status: 'inactive', email: 'x@y.z' }));
  expect(body).toMatchObject({ fullName: 'New Name', role: 'student', status: 'active', email: student.user.email });
});
test('SQL in search input is treated as text', async () => {
  expect(ok(await admin.get(`/admin/users?q=${encodeURIComponent("' OR 1=1 -- ")}`)).total).toBe(0);
});
