// src/lib/consent.ts
// Pure helper (no React Native imports) so it can be unit-tested with plain Node.
import { ageFromDob } from './age.ts';

export const ADULT_AGE = 18;

export interface ConsentFields {
  consentStatus?: string | null;
  consentType?: string | null; // 'Self' (an adult) | 'Guardian' (under 18)
  consentGuardian?: string | null;
  assentStatus?: string | null; // 'Recorded' | 'NotRequired' | 'Missing'
}

export type ConsentTone = 'ok' | 'warn' | 'bad';

export interface ConsentBadge {
  label: string;
  tone: ConsentTone;
  visibleToScouts: boolean;
}

/**
 * True when the athlete is under 18, so needs a guardian's consent AND their own assent.
 * A missing or unusable date counts as a minor: the safer assumption.
 */
export const isMinorDob = (dob: string | null | undefined, now: Date = new Date()): boolean => {
  const age = ageFromDob(dob, now);
  return age === null ? true : age < ADULT_AGE;
};

/**
 * What a coach should see about an athlete's consent. Mirrors the server rule: scouts see an athlete only when consent is
 * on record (their own if they are an adult, a guardian's if not) and, for a minor, their own assent too.
 * There is no grace period: anything else is hidden.
 */
export const consentBadge = (athlete: ConsentFields): ConsentBadge => {
  const assentOk = athlete.assentStatus === 'Recorded' || athlete.assentStatus === 'NotRequired';

  if (athlete.consentStatus === 'Recorded' && assentOk) {
    return {
      label: athlete.consentType === 'Self' ? 'Athlete consent recorded' : 'Guardian consent and player assent recorded',
      tone: 'ok',
      visibleToScouts: true,
    };
  }
  if (athlete.consentStatus === 'Recorded') {
    return { label: 'Hidden from scouts · player assent needed', tone: 'bad', visibleToScouts: false };
  }
  return { label: 'Hidden from scouts · consent needed', tone: 'bad', visibleToScouts: false };
};
