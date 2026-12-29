import test from 'node:test';
import assert from 'node:assert/strict';
import migrationsData from '../opcode-migrations.json' with { type: 'json' };

test('5.1.0 maps all documented ST opcode names', () => {
  const migration = migrationsData.migrations.find(
    (item) => item.version === '5.1.0',
  );

  assert.ok(migration);
  assert.equal(Object.keys(migration.map).length, 16);
  for (const [from, to] of Object.entries(migration.map)) {
    assert.match(from, /^ST_/);
    assert.equal(to, `gl_${from.slice(3)}`);
  }
});
