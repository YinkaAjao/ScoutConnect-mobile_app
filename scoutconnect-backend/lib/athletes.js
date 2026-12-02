// lib/athletes.js
// Rules for athlete records that are easy to get subtly wrong: who may consent, and which of two offline edits wins.
// Pure functions (plus one startup migration), so they are unit-testable without a database.
const { Op } = require('sequelize');
const { normaliseName } = require('./profile');

const ADULT_AGE = 18;

/** Lower-cased, whitespace-collapsed name. Stored on the athlete so a unique index can stop duplicates. */
const nameKeyOf = (name) => normaliseName(name).toLowerCase();

/** Whole years between a YYYY-MM-DD date of birth and `now`, or null when the date is unusable. */
function ageOn(dob, now = new Date()) {
  const [year, month, day] = String(dob || '').split('-').map(Number);
  if (!year || !month || !day) return null;
  let age = now.getUTCFullYear() - year;
  const birthdayPassed = now.getUTCMonth() + 1 > month || (now.getUTCMonth() + 1 === month && now.getUTCDate() >= day);
  if (!birthdayPassed) age -= 1;
  return age >= 0 ? age : null;
}

/** True when the athlete is under 18 and so needs a guardian's consent plus their own assent. */
const isMinor = (dob, now = new Date()) => {
  const age = ageOn(dob, now);
  return age === null ? true : age < ADULT_AGE; // an unusable date is treated as the safer case
};

const NO_CONSENT = {
  consentStatus: 'Missing', consentType: null, consentGuardian: null,
  consentRecordedAt: null, consentRecordedBy: null,
  assentStatus: 'Missing', assentRecordedAt: null
};

/**
 * Works out the consent columns for a coach's request. The athlete's age (from the date of birth on file, never from
 * anything the client says) decides which route applies:
 *   adult  -> the athlete consents for themselves; no guardian is asked for
 *   minor  -> a guardian's name AND the child's own assent are both required
 * Returns { error } or { updates }.
 */
function consentUpdates({ dateOfBirth, consent, guardianName, assent }, { userId, now = new Date() }) {
  if (!consent) return { updates: { ...NO_CONSENT } };

  if (!isMinor(dateOfBirth, now)) {
    return {
      updates: {
        consentStatus: 'Recorded', consentType: 'Self', consentGuardian: null,
        consentRecordedAt: now, consentRecordedBy: userId,
        assentStatus: 'NotRequired', assentRecordedAt: null
      }
    };
  }

  const guardian = normaliseName(guardianName).slice(0, 120);
  if (!guardian) return { error: 'This athlete is under 18. Enter the name of the parent or guardian who gave consent.' };
  if (assent !== true) return { error: 'This athlete is under 18. Confirm that the player has been told what is shared and agrees (assent).' };
  return {
    updates: {
      consentStatus: 'Recorded', consentType: 'Guardian', consentGuardian: guardian,
      consentRecordedAt: now, consentRecordedBy: userId,
      assentStatus: 'Recorded', assentRecordedAt: now
    }
  };
}

/** Changing a date of birth across the 18 line means the recorded consent no longer fits, so it is cleared. */
const consentNoLongerFits = (oldDob, newDob, now = new Date()) =>
  isMinor(oldDob, now) !== isMinor(newDob, now);

/**
 * Deterministic conflict rule for two devices that edited the same athlete offline.
 * The change with the later device timestamp wins; an exact tie goes to the larger client id. Because the decision depends
 * only on the data in the two changes (never on which device reached the server first), the result is the same
 * whatever order they sync in.
 */
function isNewerChange(player, { at, by }) {
  if (!player.profileChangedAt) return true; // nothing recorded yet (older rows)
  const last = new Date(player.profileChangedAt).getTime();
  const incoming = new Date(at).getTime();
  if (incoming !== last) return incoming > last;
  return String(by || '') > String(player.profileChangedBy || '');
}

/**
 * Decides what a synced record does to an existing athlete's profile fields (position, photo).
 * Returns { apply: true, updates } when the change wins, { conflict: true, field } when it loses to a newer change,
 * and { apply: false } when it changes nothing.
 */
function resolveProfileChange(player, { position, photo, at, by }) {
  const positionDiffers = Boolean(position) && position !== player.position;
  const photoDiffers = Boolean(photo) && photo !== player.profilePhoto;
  if (!positionDiffers && !photoDiffers) return { apply: false };

  if (!isNewerChange(player, { at, by })) return { apply: false, conflict: true, field: positionDiffers ? 'position' : 'photo' };

  const updates = { profileChangedAt: at, profileChangedBy: by || null };
  if (positionDiffers) updates.position = position;
  if (photoDiffers) updates.profilePhoto = photo;
  return { apply: true, updates };
}

/** A valid Date from a device timestamp, or now when the device sent nothing usable. */
function deviceTime(value, now = new Date()) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? now : date;
}

/** True when a unique-constraint error was about the record's clientId (a re-sent record), not something else. */
function isClientIdConflict(error) {
  if (error?.name !== 'SequelizeUniqueConstraintError') return false;
  const fields = [...Object.keys(error.fields || {}), ...(error.errors || []).map((e) => e.path)];
  return fields.includes('clientId');
}

const isUniqueConflict = (error) => error?.name === 'SequelizeUniqueConstraintError';

/**
 * Startup migration. The old rule gave pre-existing athletes a grace period and accepted a guardian's consent for
 * anyone. Athletes with no consent type are reset to 'Missing', so they stay hidden from scouts until a coach records
 * consent under the current rules. Safe to run on every start: it only touches rows with no consent type.
 */
async function migrateLegacyConsent(Player) {
  const [count] = await Player.update(
    { consentStatus: 'Missing', assentStatus: 'Missing' },
    { where: { consentType: null, [Op.or]: [{ consentStatus: null }, { consentStatus: 'Recorded' }] } }
  );
  return count;
}

/** Fills `nameKey` for rows created before it existed, so the duplicate-athlete index covers them too. */
async function backfillNameKeys(sequelize) {
  const [, result] = await sequelize.query(
    `UPDATE "Players" SET "nameKey" = lower(btrim(regexp_replace("name", '\\s+', ' ', 'g'))) WHERE "nameKey" IS NULL`
  );
  return result?.rowCount ?? 0;
}

module.exports = {
  ADULT_AGE, nameKeyOf, ageOn, isMinor, consentUpdates, consentNoLongerFits,
  isNewerChange, resolveProfileChange, deviceTime, isClientIdConflict, isUniqueConflict,
  migrateLegacyConsent, backfillNameKeys
};
