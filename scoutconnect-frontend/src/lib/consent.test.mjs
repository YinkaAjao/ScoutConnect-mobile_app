import test from 'node:test';
import assert from 'node:assert/strict';
import { consentBadge, isMinorDob } from './consent.ts';

test('a minor with guardian consent and their own assent is shown as fine and visible', () => {
  assert.deepEqual(
    consentBadge({ consentStatus: 'Recorded', consentType: 'Guardian', assentStatus: 'Recorded' }),
    { label: 'Guardian consent and player assent recorded', tone: 'ok', visibleToScouts: true },
  );
});

test("an adult's own consent is shown as fine and visible", () => {
  assert.deepEqual(
    consentBadge({ consentStatus: 'Recorded', consentType: 'Self', assentStatus: 'NotRequired' }),
    { label: 'Athlete consent recorded', tone: 'ok', visibleToScouts: true },
  );
});

test("a guardian's consent without the player's assent keeps the athlete hidden", () => {
  assert.deepEqual(
    consentBadge({ consentStatus: 'Recorded', consentType: 'Guardian', assentStatus: 'Missing' }),
    { label: 'Hidden from scouts · player assent needed', tone: 'bad', visibleToScouts: false },
  );
  assert.equal(consentBadge({ consentStatus: 'Recorded' }).visibleToScouts, false); // older rows with no assent decision
});

test('missing consent means hidden from scouts; there is no grace period', () => {
  for (const athlete of [{ consentStatus: 'Missing' }, { consentStatus: null }, {}, { consentStatus: 'Missing', assentStatus: 'Recorded' }]) {
    assert.deepEqual(consentBadge(athlete), { label: 'Hidden from scouts · consent needed', tone: 'bad', visibleToScouts: false });
  }
});

test('the 18 line follows birthdays, and an unusable date counts as a minor', () => {
  const now = new Date(2026, 9, 29);
  assert.equal(isMinorDob('2008-10-29', now), false); // turns 18 today
  assert.equal(isMinorDob('2008-10-30', now), true);
  assert.equal(isMinorDob('1999-01-01', now), false);
  assert.equal(isMinorDob('', now), true);
  assert.equal(isMinorDob('2008-0', now), true);
});
