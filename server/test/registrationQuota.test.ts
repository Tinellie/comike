import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { MysqlAuthStore } from '../src/auth/repository.js'
import { pool } from '../src/db/index.js'

const databaseUrl = process.env.COMIKE_TEST_MYSQL_URL
test('registration limits persist and serialize simultaneous registrations', { skip: !databaseUrl }, async t => {
  assert.ok(databaseUrl)
  const url = new URL(databaseUrl)
  assert.equal(url.hostname, '127.0.0.1')
  assert.equal(url.port, '58081')
  assert.equal(url.pathname, '/comike_register_test')
  assert.equal(process.env.DATABASE_URL, databaseUrl)
  assert.ok(pool)
  t.after(() => pool.end())
  const store = new MysqlAuthStore()
  const prefix = randomUUID().slice(0, 8)
  const register = (name: string, ip: string) => store.createUser({
    id: randomUUID(), username: `${prefix}${name}`, isAdmin: false, passwordHash: 'test',
  }, ip.padEnd(64, '0'))
  await pool.query('DELETE FROM registration_events')
  const first = await register('first', 'a')
  assert.equal(first, 'created')
  assert.equal(await register('sameip', 'a'), 'limited')
  for (const [name, ip] of [['second', 'b'], ['third', 'c'], ['fourth', 'd'], ['fifth', 'e']] as const) {
    assert.equal(await register(name, ip), 'created')
  }
  assert.equal(await register('sixth', 'f'), 'limited')
  await pool.query('UPDATE registration_events SET created_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 31 MINUTE)')
  assert.equal(await register('sameip', 'a'), 'limited')
  assert.equal(await register('sixth', 'f'), 'created')
  await pool.query('UPDATE registration_events SET created_at = DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 25 HOUR)')
  const simultaneous = await Promise.all([register('raceone', 'a'), register('racetwo', 'a')])
  assert.deepEqual(simultaneous.sort(), ['created', 'limited'])
  const user = await store.findUser(`${prefix}first`)
  assert.equal(user?.permissionLevel, 0)
  assert.equal(user?.isAdmin, false)
})
