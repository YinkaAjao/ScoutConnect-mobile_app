// src/components/EditAthleteModal.tsx
import React, { useEffect, useState, useMemo } from 'react';
import ModalBackdrop from './ModalBackdrop';
import { View, Text, StyleSheet, Modal, TextInput, TouchableOpacity, ScrollView, ActivityIndicator, Alert, KeyboardAvoidingView, Switch } from 'react-native';
import { apiFetch, ApiError } from '../lib/api';
import { isMinorDob } from '../lib/consent';
import { POSITION_CATEGORIES } from '../constants/positions';
import { useColors, useSheetPad, type ThemeColors } from '../theme/theme';

export interface EditableAthlete {
  id: string;
  name: string;
  dateOfBirth: string;
  position: string;
  version?: number;
  consentStatus?: string | null;
  consentType?: string | null;
  consentGuardian?: string | null;
  assentStatus?: string | null;
}

interface Props {
  athlete: EditableAthlete | null; // null = closed
  onClose: () => void;
  onSaved: (updated: EditableAthlete) => void;
}

const ALL_POSITIONS = Object.values(POSITION_CATEGORIES).flat();

export default function EditAthleteModal({ athlete, onClose, onSaved }: Props) {
  const Colors = useColors();
  const styles = useMemo(() => makeStyles(Colors), [Colors]);
  const sheetPad = useSheetPad();
  const [form, setForm] = useState({ name: '', dateOfBirth: '', position: '' });
  const [consent, setConsent] = useState(false);
  const [guardian, setGuardian] = useState('');
  const [assent, setAssent] = useState(false);
  const [saving, setSaving] = useState(false);

  // Under 18: a guardian consents AND the player agrees. 18 or over: the athlete consents for themselves.
  // The category follows the date of birth being typed, but only once it is a complete date.
  const originalMinor = athlete ? isMinorDob(athlete.dateOfBirth) : true;
  const dobComplete = /^\d{4}-\d{2}-\d{2}$/.test(form.dateOfBirth.trim());
  const minor = dobComplete ? isMinorDob(form.dateOfBirth.trim()) : originalMinor;

  useEffect(() => {
    if (!athlete) return;
    setForm({ name: athlete.name, dateOfBirth: athlete.dateOfBirth, position: athlete.position });
  }, [athlete]);

  // Consent on file belongs to the athlete's original age group. Move across the 18 line and it no longer applies,
  // so the switches start again; move back and what was recorded comes back.
  useEffect(() => {
    if (!athlete) return;
    const sameGroup = minor === originalMinor;
    setConsent(sameGroup && athlete.consentStatus === 'Recorded');
    setGuardian(sameGroup ? athlete.consentGuardian ?? '' : '');
    setAssent(sameGroup && athlete.assentStatus === 'Recorded');
  }, [athlete, minor, originalMinor]);

  const save = async () => {
    if (!athlete) return;
    if (!form.name.trim() || !form.position.trim()) {
      Alert.alert('Missing Information', 'Name and position are required.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.dateOfBirth.trim())) {
      Alert.alert('Invalid Date', 'Enter the date of birth as YYYY-MM-DD.');
      return;
    }
    if (consent && minor && !guardian.trim()) {
      Alert.alert("Guardian's name needed", "Enter the parent or guardian's name to record their consent.");
      return;
    }
    if (consent && minor && !assent) {
      Alert.alert("Player's assent needed", 'Under-18s must be told what is shared and agree too. Confirm that the player agrees, or switch consent off.');
      return;
    }

    // Only send the consent fields when they changed, so an ordinary edit never rewrites who gave consent or when.
    const wasRecorded = athlete.consentStatus === 'Recorded';
    const consentChanged =
      consent !== wasRecorded ||
      (consent && minor && guardian.trim() !== (athlete.consentGuardian ?? '').trim()) ||
      (consent && minor && assent !== (athlete.assentStatus === 'Recorded'));

    setSaving(true);
    try {
      const data = await apiFetch('/club/players/' + athlete.id, {
        method: 'PUT',
        body: {
          name: form.name,
          dateOfBirth: form.dateOfBirth.trim(),
          position: form.position,
          // The version this edit was made from: if another device changed the athlete meanwhile, the server refuses
          // the edit instead of silently overwriting that change.
          version: athlete.version,
          ...(consentChanged
            ? { consent, guardianName: consent && minor ? guardian : undefined, assent: consent && minor ? assent : undefined }
            : {}),
        },
      });
      onSaved(data.player);
    } catch (error: any) {
      if (error instanceof ApiError && error.code === 'VERSION_CONFLICT' && error.data?.player) {
        Alert.alert('Changed on another device', 'Someone else updated this athlete while you were editing. Their latest details are now shown. Please review and make your change again.');
        onSaved(error.data.player);
      } else {
        Alert.alert('Could not save changes', error?.message || 'Please try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal statusBarTranslucent navigationBarTranslucent visible={athlete !== null} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior="padding">
          <ModalBackdrop onPress={() => onClose()} />
        <View style={[styles.content, sheetPad]}>
          <Text style={styles.title}>Edit Athlete</Text>
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>Full Name *</Text>
            <TextInput style={styles.input} value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} />

            <Text style={styles.label}>Date of Birth * (YYYY-MM-DD)</Text>
            <TextInput style={styles.input} value={form.dateOfBirth} onChangeText={(v) => setForm({ ...form, dateOfBirth: v })} placeholder="2008-01-31" keyboardType="numbers-and-punctuation" />

            <Text style={styles.label}>Position *</Text>
            <View style={styles.chipRow}>
              {ALL_POSITIONS.map((pos) => (
                <TouchableOpacity key={pos} style={[styles.chip, form.position === pos && styles.chipActive]} onPress={() => setForm({ ...form, position: pos })}>
                  <Text style={[styles.chipText, form.position === pos && styles.chipTextActive]}>{pos}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.consentBox}>
              <View style={styles.consentRow}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={styles.consentTitle}>{minor ? 'Parent / guardian consent' : "Athlete's own consent"}</Text>
                  <Text style={styles.consentHint}>
                    {minor
                      ? 'This athlete is under 18. Scouts can only see them once a parent or guardian has agreed and the player has agreed too. Switch this on only if you hold both.'
                      : 'This athlete is 18 or over, so they agree for themselves; no guardian is needed. Switch this on only once they have confirmed that scouts may see their profile.'}
                  </Text>
                </View>
                <Switch
                  value={consent}
                  onValueChange={setConsent}
                  trackColor={{ true: Colors.primary }}
                  accessibilityLabel={minor ? 'Parent or guardian consent recorded' : 'Athlete consent recorded'}
                />
              </View>
              {consent && minor && (
                <>
                  <Text style={[styles.label, { marginTop: 12 }]}>Parent / guardian full name *</Text>
                  <TextInput style={styles.input} value={guardian} onChangeText={setGuardian} placeholder="e.g. Marie Uwase" />
                  <View style={styles.consentRow}>
                    <View style={{ flex: 1, paddingRight: 12 }}>
                      <Text style={styles.consentTitle}>Player's own agreement (assent)</Text>
                      <Text style={styles.consentHint}>The player has been told, in plain words, what scouts will see and is happy for it to be shared.</Text>
                    </View>
                    <Switch value={assent} onValueChange={setAssent} trackColor={{ true: Colors.primary }} accessibilityLabel="Player has agreed" />
                  </View>
                </>
              )}
            </View>
          </ScrollView>

          <View style={styles.actions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={saving}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.saveBtn} onPress={save} disabled={saving}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Save Changes</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (Colors: ThemeColors) => StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' },
  content: { backgroundColor: Colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: '90%' },
  title: { fontSize: 18, fontWeight: 'bold', color: Colors.textPrimary, marginBottom: 12 },
  label: { fontSize: 12, fontWeight: 'bold', color: Colors.textSecondary },
  input: { borderWidth: 1, borderColor: Colors.borderStrong, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, marginTop: 4, marginBottom: 12, color: Colors.textPrimary },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6, marginBottom: 12 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: Colors.borderStrong },
  chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { fontSize: 12, color: Colors.textPrimary, fontWeight: '600' },
  chipTextActive: { color: '#fff' },
  consentBox: { backgroundColor: Colors.inputBg, borderRadius: 10, padding: 12, borderWidth: 1, borderColor: Colors.border, marginBottom: 8 },
  consentRow: { flexDirection: 'row', alignItems: 'center' },
  consentTitle: { fontSize: 14, fontWeight: 'bold', color: Colors.textPrimary },
  consentHint: { fontSize: 12, color: Colors.textSecondary, lineHeight: 17, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  cancelBtn: { flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 10, borderWidth: 1, borderColor: Colors.borderStrong },
  cancelText: { fontWeight: 'bold', color: Colors.textSecondary },
  saveBtn: { flex: 1.4, alignItems: 'center', paddingVertical: 12, borderRadius: 10, backgroundColor: Colors.primary },
  saveText: { fontWeight: 'bold', color: '#fff' },
});
