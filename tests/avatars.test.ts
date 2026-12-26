import { describe, expect, it } from 'vitest';
import { Client, signedIn } from './helpers';

// Any base64 passes the upload check; the server stores the bytes as the person's picture.
const PICTURE = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBD';
const upload = (c: Client) => c.put('/api/me/avatar', { image: PICTURE });

describe('profile pictures across the portal', () => {
  it('shows a student their own picture, and the sidebar and lists can fetch it by id', async () => {
    const { client, user } = await signedIn('student');
    expect((await client.get(`/api/avatars/${user.id}`)).status).toBe(404); // none yet
    expect((await upload(client)).status).toBe(200);
    const res = await client.get(`/api/avatars/${user.id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/jpeg');
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(10);
  });

  it('shows a student’s picture to staff, but never to other students', async () => {
    const student = await signedIn('student');
    const classmate = await signedIn('student');
    const lecturer = await signedIn('lecturer');
    const admin = await signedIn('admin');
    const bursar = await signedIn('bursar');
    await upload(student.client);
    const url = `/api/avatars/${student.user.id}`;
    expect((await lecturer.client.get(url)).status).toBe(200);
    expect((await admin.client.get(url)).status).toBe(200);
    expect((await bursar.client.get(url)).status).toBe(200);
    expect((await classmate.client.get(url)).status).toBe(404);
  });

  it('shows staff pictures to everyone signed in', async () => {
    const lecturer = await signedIn('lecturer');
    const student = await signedIn('student');
    await upload(lecturer.client);
    expect((await student.client.get(`/api/avatars/${lecturer.user.id}`)).status).toBe(200);
  });

  it('needs a sign-in, rejects odd ids, and replaces a picture when a new one is saved', async () => {
    const { client, user } = await signedIn('student');
    expect((await new Client().get(`/api/avatars/${user.id}`)).status).toBe(401);
    expect((await client.get('/api/avatars/not..valid')).status).toBe(404);
    await upload(client);
    const first = await client.get(`/api/avatars/${user.id}`);
    await client.put('/api/me/avatar', { image: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAEBAQEBAQE=' });
    const second = await client.get(`/api/avatars/${user.id}`);
    expect(second.headers.get('etag')).not.toBe(first.headers.get('etag'));
  });

  it('answers 304 when the browser already has the current picture', async () => {
    const { client, user } = await signedIn('student');
    await upload(client);
    const etag = (await client.get(`/api/avatars/${user.id}`)).headers.get('etag')!;
    const again = await client.request('GET', `/api/avatars/${user.id}`, undefined, { 'if-none-match': etag });
    expect(again.status).toBe(304);
  });
});
