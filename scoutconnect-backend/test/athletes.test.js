const test = require('node:test');
const assert = require('node:assert/strict');
const { Op } = require('sequelize');
const {
  nameKeyOf, ageOn, isMinor, consentUpdates, consentNoLongerFits, isNewerChange, resolveProfileChange,
  deviceTime, isClientIdConflict, migrateLegacyConsent
} = require('../lib/athletes');

const NOW = new Date('2026-10-29T12:00:00Z');

test('nameKeyOf makes spacing and case irrelevant', () => {
  assert.equal(nameKeyOf('  Jean   PAUL '), 'jean paul');
  assert.equal(nameKeyOf('Jean Paul'), nameKeyOf('jean  paul'));
});

test('age and the 18 line respect birthdays, and an unusable date is treated as a minor', () => {
  assert.equal(ageOn('2008-10-29', NOW), 18);
  assert.equal(ageOn('2008-10-30', NOW), 17);
  assert.equal(isMinor('2008-10-29', NOW), false);
  assert.equal(isMinor('2008-10-30', NOW), true);
  assert.equal(isMinor('not-a-date', NOW), true);
});

test('an adult consents for themselves: no guardian, no assent step', () => {
  const { updates, error } = consentUpdates({ dateOfBirth: '1999-01-01', consent: true }, { userId: 'c1', now: NOW });
  assert.equal(error, undefined);
  assert.deepEqual(updates, {
    consentStatus: 'Recorded', consentType: 'Self', consentGuardian: null,
    consentRecordedAt: NOW, consentRecordedBy: 'c1', assentStatus: 'NotRequired', assentRecordedAt: null
  });
});

test('a guardian name sent for an adult is ignored, never stored', () => {
  const { updates } = consentUpdates({ dateOfBirth: '1999-01-01', consent: true, guardianName: 'Someone' }, { userId: 'c1', now: NOW });
  assert.equal(updates.consentGuardian, null);
});

test('a minor needs a guardian name and their own assent', () => {
  const base = { dateOfBirth: '2011-10-30', consent: true };
  assert.match(consentUpdates({ ...base, assent: true }, { userId: 'c1', now: NOW }).error, /guardian/);
  assert.match(consentUpdates({ ...base, guardianName: 'Marie Uwase' }, { userId: 'c1', now: NOW }).error, /assent/);
  assert.match(consentUpdates({ ...base, guardianName: 'Marie Uwase', assent: 'yes' }, { userId: 'c1', now: NOW }).error, /assent/);

  const { updates } = consentUpdates({ ...base, guardianName: '  Marie   Uwase ', assent: true }, { userId: 'c1', now: NOW });
  assert.equal(updates.consentType, 'Guardian');
  assert.equal(updates.consentGuardian, 'Marie Uwase');
  assert.equal(updates.assentStatus, 'Recorded');
  assert.equal(updates.assentRecordedAt, NOW);
});

test('withdrawing consent clears everything, whatever the age', () => {
  for (const dateOfBirth of ['1999-01-01', '2011-10-30']) {
    const { updates } = consentUpdates({ dateOfBirth, consent: false }, { userId: 'c1', now: NOW });
    assert.equal(updates.consentStatus, 'Missing');
    assert.equal(updates.assentStatus, 'Missing');
    assert.equal(updates.consentGuardian, null);
    assert.equal(updates.consentType, null);
  }
});

test('consent no longer fits only when the date of birth crosses the 18 line', () => {
  assert.equal(consentNoLongerFits('2011-10-30', '2012-01-01', NOW), false); // minor -> minor
  assert.equal(consentNoLongerFits('1999-01-01', '2000-01-01', NOW), false); // adult -> adult
  assert.equal(consentNoLongerFits('2011-10-30', '1999-01-01', NOW), true);
  assert.equal(consentNoLongerFits('1999-01-01', '2011-10-30', NOW), true);
});

test('the newer device timestamp wins; an exact tie goes to the larger client id', () => {
  const player = { profileChangedAt: new Date('2026-05-01T10:00:00Z'), profileChangedBy: 'dev-b' };
  assert.equal(isNewerChange(player, { at: new Date('2026-05-01T10:00:01Z'), by: 'dev-a' }), true);
  assert.equal(isNewerChange(player, { at: new Date('2026-05-01T09:59:59Z'), by: 'dev-z' }), false);
  assert.equal(isNewerChange(player, { at: new Date('2026-05-01T10:00:00Z'), by: 'dev-c' }), true);
  assert.equal(isNewerChange(player, { at: new Date('2026-05-01T10:00:00Z'), by: 'dev-a' }), false);
  assert.equal(isNewerChange({}, { at: new Date('2020-01-01'), by: 'x' }), true); // nothing recorded yet
});

test('the same two changes give the same final position in either order', () => {
  const start = { position: 'Forward', profilePhoto: null, profileChangedAt: null, profileChangedBy: null };
  const a = { position: 'Defender', at: new Date('2026-05-01T10:00:00Z'), by: 'dev-a' };
  const b = { position: 'Midfielder', at: new Date('2026-05-01T10:05:00Z'), by: 'dev-b' };
  const run = (...order) => {
    const player = { ...start };
    for (const change of order) {
      const result = resolveProfileChange(player, change);
      if (result.apply) Object.assign(player, result.updates);
    }
    return player.position;
  };
  assert.equal(run(a, b), 'Midfielder');
  assert.equal(run(b, a), 'Midfielder');
});

test('a losing change is reported as a conflict, and a no-op change is neither applied nor a conflict', () => {
  const player = { position: 'Midfielder', profilePhoto: 'p.jpg', profileChangedAt: new Date('2026-05-01T10:05:00Z'), profileChangedBy: 'dev-b' };
  const lost = resolveProfileChange(player, { position: 'Defender', at: new Date('2026-05-01T10:00:00Z'), by: 'dev-a' });
  assert.deepEqual(lost, { apply: false, conflict: true, field: 'position' });
  assert.deepEqual(resolveProfileChange(player, { position: 'Midfielder', at: new Date('2020-01-01'), by: 'x' }), { apply: false });
  assert.deepEqual(resolveProfileChange(player, { position: null, photo: null, at: new Date('2020-01-01'), by: 'x' }), { apply: false });
});

test('deviceTime falls back to now for missing or garbage timestamps', () => {
  assert.equal(deviceTime('2026-01-01T00:00:00Z', NOW).toISOString(), '2026-01-01T00:00:00.000Z');
  assert.equal(deviceTime('garbage', NOW), NOW);
  assert.equal(deviceTime(undefined, NOW), NOW);
});

test('only a unique error about clientId counts as a re-sent record', () => {
  const unique = (fields) => ({ name: 'SequelizeUniqueConstraintError', fields, errors: Object.keys(fields).map((path) => ({ path })) });
  assert.equal(isClientIdConflict(unique({ clientId: 'abc' })), true);
  assert.equal(isClientIdConflict(unique({ nameKey: 'jean paul' })), false); // a duplicate athlete is not a duplicate evaluation
  assert.equal(isClientIdConflict(new Error('boom')), false);
});

test('the legacy consent migration only touches athletes with no consent type, and hides them', async () => {
  let call;
  const Player = { update: async (values, options) => { call = { values, options }; return [4]; } };
  assert.equal(await migrateLegacyConsent(Player), 4);
  assert.deepEqual(call.values, { consentStatus: 'Missing', assentStatus: 'Missing' });
  assert.deepEqual(call.options.where, { consentType: null, [Op.or]: [{ consentStatus: null }, { consentStatus: 'Recorded' }] });
});
