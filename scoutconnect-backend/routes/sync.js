// routes/sync.js
// Offline sync from the coach app: idempotent, with partial success.
const express = require('express');
const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize, Player, Evaluation, MatchStat, Achievement, SyncLog } = require('../models');
const { normaliseName, isValidDob } = require('../lib/profile');
const { nameKeyOf, resolveProfileChange, deviceTime, isClientIdConflict, isUniqueConflict } = require('../lib/athletes');
const { byLowerName } = require('../lib/query');
const { authenticateToken, requireActiveCoach } = require('../middleware/auth');

const router = express.Router();

// --- SYNC (idempotent, partial-success) ---
/**
 * Finds the athlete a synced item refers to. Prefers the server id (survives renames), then name + date of birth.
 * Evaluations may create the athlete; match stats and achievements may not.
 */
async function resolveAthlete(item, clubId, { create, defaults }, transaction) {
  if (item.playerId) {
    const byId = await Player.findOne({ where: { id: item.playerId, currentClubId: clubId }, transaction });
    return byId ? { player: byId } : { reason: 'athlete_removed' };
  }
  const name = normaliseName(item.playerName);
  if (!name || !isValidDob(item.dateOfBirth)) return { reason: 'invalid_athlete_details' };

  const existing = await Player.findOne({
    where: { [Op.and]: [byLowerName(name), { dateOfBirth: item.dateOfBirth, currentClubId: clubId }] },
    transaction
  });
  if (existing) return { player: existing };
  if (!create) return { reason: 'athlete_not_found' };
  const player = await Player.create({ name, nameKey: nameKeyOf(name), dateOfBirth: item.dateOfBirth, currentClubId: clubId, ...defaults }, { transaction });
  return { player, created: true };
}

router.post('/sync', authenticateToken, requireActiveCoach, async (req, res) => {
  const { records = [], matchStats = [], achievements = [] } = req.body;
  const deviceId = String(req.body.deviceId || '').slice(0, 64) || null;
  const clubId = req.user.clubId;
  const coachId = req.user.id;
  const syncedIds = { records: [], matchStats: [], achievements: [] };
  const skipped = [];
  const conflicts = []; // edits that lost to a newer change from another device: reported, never silently dropped
  let created = 0;
  let duplicates = 0;

  // Each item commits on its own, so one bad item never rolls back (or blocks) the rest of the batch.
  const processItem = async (type, item, work, isRetry = false) => {
    try {
      const outcome = await sequelize.transaction(async (transaction) => {
        if (item.clientId) {
          const Model = { records: Evaluation, matchStats: MatchStat, achievements: Achievement }[type];
          if (await Model.findOne({ where: { clientId: item.clientId }, transaction })) return 'duplicate';
        }
        return work(transaction);
      });
      if (outcome === 'duplicate') duplicates += 1;
      else if (outcome === 'created') created += 1;
      else { skipped.push({ type, id: item.id, reason: outcome }); return; }
      syncedIds[type].push(item.id);
    } catch (error) {
      if (isClientIdConflict(error)) {
        duplicates += 1; // a parallel request stored the same item first
        syncedIds[type].push(item.id);
        return;
      }
      if (isUniqueConflict(error) && !isRetry) {
        // Another device created the same athlete a moment earlier; try once more so this item attaches to that athlete.
        return processItem(type, item, work, true);
      }
      console.error(`Sync error (${type} ${item.id}):`, error);
      skipped.push({ type, id: item.id, reason: 'server_error' });
    }
  };

  for (const record of Array.isArray(records) ? records : []) {
    await processItem('records', record, async (transaction) => {
      let parsedChecklist = null;
      if (record.checklistJson) {
        try {
          parsedChecklist = typeof record.checklistJson === 'string' ? JSON.parse(record.checklistJson) : record.checklistJson;
        } catch (e) {
          parsedChecklist = null;
        }
      }
      const explicitPosition = record.position || parsedChecklist?.position || null;
      const resolvedPosition = explicitPosition || 'Forward'; // only used when this record creates the athlete
      const recordDate = deviceTime(record.timestamp);

      const found = await resolveAthlete(record, clubId, {
        create: true,
        defaults: {
          position: resolvedPosition, profilePhoto: record.profilePhoto || null,
          consentStatus: 'Missing', assentStatus: 'Missing', version: 1,
          profileChangedAt: recordDate, profileChangedBy: record.clientId || null
        }
      }, transaction);
      if (!found.player) return found.reason;
      const player = found.player;

      // An existing athlete: the newer device timestamp wins, whichever device reaches the server first.
      if (!found.created) {
        const change = resolveProfileChange(player, {
          position: explicitPosition, photo: record.profilePhoto || null, at: recordDate, by: record.clientId
        });
        if (change.apply) {
          await player.update({ ...change.updates, version: (player.version || 1) + 1 }, { transaction });
        } else if (change.conflict) {
          conflicts.push({
            type: 'records', id: record.id, playerId: player.id, playerName: player.name, field: change.field,
            kept: change.field === 'position' ? player.position : player.profilePhoto,
            discarded: change.field === 'position' ? explicitPosition : record.profilePhoto
          });
        }
      }

      if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set; refusing to sign evaluations with a default key.');
      const signaturePayload = `${coachId}-${player.id}-${record.sprintSpeed}-${record.dribblingScore}-${recordDate.getTime()}`;
      const coachSignature = crypto.createHmac('sha256', process.env.JWT_SECRET).update(signaturePayload).digest('hex');

      await Evaluation.create({
        playerId: player.id,
        clientId: record.clientId || null,
        sprintSpeed: record.sprintSpeed,
        dribblingScore: record.dribblingScore,
        workRate: record.workRate,
        evalType: record.evalType,
        evaluatorName: parsedChecklist?.evaluatorName || null,
        evaluationDate: parsedChecklist?.evaluationDate || null,
        overallRating: parsedChecklist?.overallRating || null,
        strengths: parsedChecklist?.strengths || null,
        areasForImprovement: parsedChecklist?.areasForImprovement || null,
        checklistData: parsedChecklist,
        coachSignature
      }, { transaction });
      return 'created';
    });
  }

  for (const stat of Array.isArray(matchStats) ? matchStats : []) {
    await processItem('matchStats', stat, async (transaction) => {
      const found = await resolveAthlete(stat, clubId, { create: false }, transaction);
      if (!found.player) return found.reason;
      await MatchStat.create({
        playerId: found.player.id,
        clientId: stat.clientId || null,
        competition: stat.competition,
        matchDate: stat.matchDate,
        opponent: stat.opponent,
        matchResult: stat.matchResult,
        goals: stat.goals,
        assists: stat.assists,
        minutesPlayed: stat.minutesPlayed
      }, { transaction });
      return 'created';
    });
  }

  for (const ach of Array.isArray(achievements) ? achievements : []) {
    await processItem('achievements', ach, async (transaction) => {
      const found = await resolveAthlete(ach, clubId, { create: false }, transaction);
      if (!found.player) return found.reason;
      await Achievement.create({ playerId: found.player.id, clientId: ach.clientId || null, title: ach.title, year: ach.year }, { transaction });
      return 'created';
    });
  }

  await logSync({ coachId, clubId, deviceId, records, matchStats, achievements, created, duplicates, skipped, conflicts });

  res.status(200).json({
    message: skipped.length ? 'Synchronized with some items skipped.' : 'Synchronized successfully with accountability audit trail.',
    syncedIds,
    skipped,
    conflicts,
    summary: { created, duplicates, skipped: skipped.length, conflicts: conflicts.length }
  });
});

/** One audit row per sync request. Best effort: logging must never fail the sync itself. */
async function logSync({ coachId, clubId, deviceId, records, matchStats, achievements, created, duplicates, skipped, conflicts }) {
  try {
    const list = (value) => (Array.isArray(value) ? value : []);
    const queued = list(records).map((r) => deviceTime(r.timestamp, null)).filter(Boolean).map((d) => d.getTime());
    const oldest = queued.length ? Math.min(...queued) : null;
    const reasons = {};
    for (const item of skipped) reasons[item.reason] = (reasons[item.reason] || 0) + 1;
    await SyncLog.create({
      userId: coachId, clubId, deviceId,
      received: list(records).length + list(matchStats).length + list(achievements).length,
      created, duplicates, skipped: skipped.length, conflicts: conflicts.length,
      oldestQueuedAt: oldest ? new Date(oldest) : null,
      maxQueueSeconds: oldest ? Math.max(0, Math.round((Date.now() - oldest) / 1000)) : null,
      skippedReasons: reasons
    });
  } catch (error) {
    console.error('Could not write the sync log:', error.message);
  }
}

module.exports = router;
