import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { assertSafeTestDatabaseUrl } from '../helpers/testDbUrl.js'

// Test murni: hanya parsing URL, tidak ada koneksi database.
describe('assertSafeTestDatabaseUrl — menolak target tidak aman', () => {
  const rejects = (url: string | undefined, pattern: RegExp) => {
    assert.throws(() => assertSafeTestDatabaseUrl(url), pattern)
  }

  test('menolak WPC_TEST_DATABASE_URL yang kosong atau hilang', () => {
    rejects(undefined, /kosong atau tidak tersedia/)
    rejects('', /kosong atau tidak tersedia/)
    rejects('   ', /kosong atau tidak tersedia/)
  })

  test('menolak URL tidak valid', () => {
    rejects('bukan-url', /bukan URL valid/)
  })

  test('menolak protokol non-postgres', () => {
    rejects('mysql://postgres:123456@127.0.0.1:3306/wpc_test_x', /Protokol bukan postgres/)
  })

  test('menolak host non-loopback', () => {
    rejects('postgresql://postgres:123456@db.example.com:5432/wpc_test_x', /Host bukan loopback/)
    rejects('postgresql://postgres:123456@192.168.1.10:5432/wpc_test_x', /Host bukan loopback/)
  })

  test('menolak database produksi dan nama di luar pola wpc_test_*', () => {
    rejects('postgresql://postgres:123456@127.0.0.1:5432/wpc', /Nama database harus cocok/)
    rejects('postgresql://postgres:123456@127.0.0.1:5432/postgres', /Nama database harus cocok/)
    rejects('postgresql://postgres:123456@127.0.0.1:5432/wpc_audit', /Nama database harus cocok/)
    rejects('postgresql://postgres:123456@127.0.0.1:5432/', /Nama database harus cocok/)
  })

  test('menolak path yang dinormalisasi menjadi nama terlarang', () => {
    rejects('postgresql://postgres:123456@127.0.0.1:5432/wpc_test_a/../wpc', /Nama database harus cocok/)
  })
})

describe('assertSafeTestDatabaseUrl — menerima target test yang sah', () => {
  test('menerima 127.0.0.1 dengan nama wpc_test_*', () => {
    const target = assertSafeTestDatabaseUrl('postgresql://postgres:123456@127.0.0.1:5432/wpc_test_20261212')
    assert.equal(target.name, 'wpc_test_20261212')
    assert.equal(target.host, '127.0.0.1')
    assert.equal(target.port, '5432')
  })

  test('menerima localhost dan ::1', () => {
    assert.equal(
      assertSafeTestDatabaseUrl('postgresql://postgres:123456@localhost/wpc_test_abc').name,
      'wpc_test_abc',
    )
    const v6 = assertSafeTestDatabaseUrl('postgresql://postgres:123456@[::1]:5432/wpc_test_abc')
    assert.equal(v6.name, 'wpc_test_abc')
    assert.equal(v6.port, '5432')
  })

  test('menerima port default saat tidak ditulis', () => {
    assert.equal(assertSafeTestDatabaseUrl('postgresql://postgres:123456@127.0.0.1/wpc_test_x').port, '5432')
  })
})
