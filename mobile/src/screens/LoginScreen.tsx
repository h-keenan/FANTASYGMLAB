import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import Button from '../components/Button';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AgeGate from '../components/AgeGate';
import { SkeletonText } from '../components/Skeleton';
import BrandMark from '../components/BrandMark';
import ContentSections, { type ContentSection } from '../components/ContentSections';
import GridBackground from '../components/GridBackground';
import ScoreboardHero from '../components/ScoreboardHero';
import legalContent from '../data/legalContent.json';
import { useAuth } from '../context/AuthContext';
import { hasPassedAgeGate } from '../lib/ageGate';
import { isAppleAuthAvailable, signInWithApple } from '../lib/appleAuth';
import { trackUse } from '../lib/analytics';
import { SESSION_ENDED_NOTICE } from '../lib/sessionEnded';
import { AUTH_PROMISE_LINE, SAMPLE_TRY_LABEL } from '../lib/sampleLeague';
import { HAVE_ACCOUNT_LABEL, ONBOARDING_CARDS, WELCOME_CTA } from '../lib/onboardingFlow';
import { useGoogleSignIn } from '../lib/useGoogleSignIn';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, typography, type ThemeColors, FS } from '../theme';
import { SheetModal, SheetScrollView, SwipeDismissCard } from '../components/SwipeDismissSheet';
import Input from '../components/Input';

const LEGAL_PAGES = (legalContent as { pages: Record<string, { title: string; sections: ContentSection[] }> }).pages;

function TextLink({ label, onPress, block = false, accent = false }: { label: string; onPress: () => void; block?: boolean; accent?: boolean }) {
  const { colors } = useThemeMode();
  // `block`: a line that sits above a field (the back-arrow email). It reserves its own height and gap, so it can
  // never overlap the field below, and a long email truncates instead of wrapping.
  return (
    <PressableScale
      accessibilityRole="button"
      hitSlop={{ top: 12, bottom: 12, left: 24, right: 24 }}
      onPress={onPress}
      style={block ? { marginBottom: spacing.md, minHeight: 24, justifyContent: 'center' } : undefined}
    >
      <AppText
        numberOfLines={block ? 1 : undefined}
        ellipsizeMode="middle"
        style={{ textAlign: 'center', marginTop: block ? 0 : spacing.md, color: accent ? colors.accent : colors.textSecondary, fontSize: accent ? FS.bodyLg : FS.bodySm }}
      >
        {label}
      </AppText>
    </PressableScale>
  );
}

export default function LoginScreen() {
  const { signIn, signUp, resetPassword, sessionEnded } = useAuth();
  const { colors, isDark } = useThemeMode();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<{ navigate: (name: string) => void }>();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn');
  const [step, setStep] = useState<'email' | 'password'>('email');
  // First screen: a large visual, one headline, one line, "Get started" and a plain account link. Nothing at the top.
  const [welcome, setWelcome] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [ageVerified, setAgeVerified] = useState<boolean | null>(null);
  const [legalPageKey, setLegalPageKey] = useState<string | null>(null);
  const google = useGoogleSignIn();

  useEffect(() => {
    void isAppleAuthAvailable().then(setAppleAvailable);
  }, []);

  useEffect(() => {
    void hasPassedAgeGate().then(setAgeVerified);
  }, []);

  // Google's error clears itself on retry; show it without a stale copy lingering.
  const shownError = error ?? google.error;
  const [appleBusy, setAppleBusy] = useState(false);

  const submit = async () => {
    setError(null);
    setNotice(null);
    if (submitting) return;
    setSubmitting(true);
    // A thrown network failure must end in a message, never a spinner that stays on.
    const result: { error: string | null } = await (mode === 'signIn' ? signIn(email, password) : signUp(email, password))
      .catch(() => ({ error: 'We could not reach the server. Check your connection and try again.' }))
      .finally(() => setSubmitting(false));
    trackUse('auth', mode === 'signIn' ? 'sign_in' : 'sign_up', {
      props: { result: result.error ? 'error' : 'ok' },
    });
    if (result.error) {
      setError(result.error);
      return;
    }
    if (mode === 'signUp') {
      setNotice('Check your email to confirm your account. The link opens in your browser; then come back here and sign in.');
    }
  };

  const onResetPasswordPress = async () => {
    setError(null);
    setNotice(null);
    if (resetSubmitting) return;
    setResetSubmitting(true);
    const result: { error: string | null } = await resetPassword(email)
      .catch(() => ({ error: 'We could not reach the server. Check your connection and try again.' }))
      .finally(() => setResetSubmitting(false));
    if (result.error) {
      setError(result.error);
      return;
    }
    // Enumeration-safe: identical copy whether or not an account exists
    // for this email (mirrors Supabase's own /recover response).
    setNotice(
      'If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder. The link opens in your browser, where you choose a new password; then come back here and sign in.',
    );
  };

  const onApplePress = async () => {
    if (appleBusy) return;
    setError(null);
    setNotice(null);
    setAppleBusy(true);
    try {
      const result = await signInWithApple();
      trackUse('auth', 'sign_in_apple', { props: { result: result.error ? 'error' : 'ok' } });
      if (result.error) setError(result.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Apple sign-in failed. Try again, or use email.');
    } finally {
      // Cancel returns no error and no session: the button is usable again.
      setAppleBusy(false);
    }
  };

  if (ageVerified === null) {
    return (
      <View style={styles.root}>
        <GridBackground />
        <View style={styles.initialLoading}>
          <SkeletonText label="sign in" lines={3} />
        </View>
      </View>
    );
  }
  if (!ageVerified) {
    return <AgeGate onPassed={() => setAgeVerified(true)} />;
  }

  if (welcome) {
    const card = ONBOARDING_CARDS.welcome;
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]} testID="login-welcome">
        <ScoreboardHero />
        <View style={[styles.welcomeCopy]}>
          <AppText style={styles.welcomeTitle} accessibilityRole="header">
            {card.title}
          </AppText>
          <AppText style={styles.welcomeBody}>{card.body}</AppText>
        </View>
        <View style={[styles.welcomeFooter, { paddingBottom: insets.bottom + spacing.lg }]}>
          <Button
            label={WELCOME_CTA}
            onPress={() => {
              setMode('signUp');
              setWelcome(false);
            }}
          />
          <TextLink
            label={HAVE_ACCOUNT_LABEL}
            accent
            onPress={() => {
              setMode('signIn');
              setWelcome(false);
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <GridBackground />
      <KeyboardAvoidingView
        style={styles.avoid}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Centered when it fits; scrolls on a short screen or with the keyboard up so no field or button is pushed off. */}
        <ScrollView
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
        <BrandMark width={112} style={styles.brandMark} />
        <AppText style={styles.title}>FantasyDesk</AppText>
        <AppText style={styles.subtitle}>
          {resetMode
            ? 'Reset your password'
            : step === 'email'
              ? AUTH_PROMISE_LINE
              : mode === 'signIn'
                ? 'Enter your password to sign in'
                : 'Choose a password to create your account'}
        </AppText>

        {shownError ? <AppText style={styles.error}>{shownError}</AppText> : null}
        {notice || sessionEnded ? <AppText style={styles.notice}>{notice ?? SESSION_ENDED_NOTICE}</AppText> : null}

        {resetMode ? (
          <>
            <AppText style={styles.fieldLabel}>Email</AppText>
            <Input
              style={styles.input}
              accessibilityLabel="Email"
              autoCapitalize="none"
              keyboardType="email-address"
              textContentType="username"
              autoComplete="email"
              value={email}
              onChangeText={setEmail}
            />
            <Button label="Send reset link" onPress={onResetPasswordPress} disabled={!email} loading={resetSubmitting} style={styles.button} />
            <TextLink
              label="Back to sign in"
              onPress={() => {
                setResetMode(false);
                setError(null);
                setNotice(null);
              }}
            />
          </>
        ) : step === 'email' ? (
          <>
            {/* Apple + Google are the only filled primaries; email is one field + Continue. */}
            {appleAvailable ? (
              <AppleAuthentication.AppleAuthenticationButton
                buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                // Apple's own rule: a white button on a dark page, a black one on a light page (white on white was invisible).
                buttonStyle={isDark ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
                cornerRadius={radii.sm}
                style={styles.appleButton}
                onPress={onApplePress}
              />
            ) : null}
            {google.available ? (
              <Button
                label="Continue with Google"
                onPress={() => {
                  setError(null);
                  void google.signIn();
                }}
                disabled={!google.ready}
                loading={google.submitting}
                style={styles.socialButton}
              />
            ) : null}
            {appleAvailable || google.available ? (
              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <AppText style={styles.dividerText}>or use email</AppText>
                <View style={styles.dividerLine} />
              </View>
            ) : null}
            <AppText style={styles.fieldLabel}>Email</AppText>
            <Input
              style={styles.input}
              accessibilityLabel="Email"
              autoCapitalize="none"
              keyboardType="email-address"
              // Without these, iOS/Android can't tell this is the username half
              // of a credential pair, so saved-password autofill can misfire.
              textContentType="username"
              autoComplete="email"
              value={email}
              onChangeText={setEmail}
            />
            <Button label="Continue" variant="secondary" onPress={() => setStep('password')} disabled={!email} style={styles.button} />
            <TextLink
              label={mode === 'signIn' ? 'New here? Create an account' : 'Have an account? Sign in'}
              onPress={() => setMode(mode === 'signIn' ? 'signUp' : 'signIn')}
            />
            {/* A way to look around above the fold: no account wall before any value (first-time-user audit F2). */}
            <TextLink label={SAMPLE_TRY_LABEL} onPress={() => navigation.navigate('SampleLeague')} />
          </>
        ) : (
          <>
            <TextLink block label={`\u2190 ${email}`} onPress={() => { setStep('email'); setError(null); setNotice(null); }} />
            <AppText style={styles.fieldLabel}>Password</AppText>
            <Input
              style={styles.input}
              accessibilityLabel="Password"
              secureTextEntry
              textContentType={mode === 'signUp' ? 'newPassword' : 'password'}
              autoComplete={mode === 'signUp' ? 'new-password' : 'password'}
              value={password}
              onChangeText={setPassword}
            />
            <Button label={mode === 'signIn' ? 'Sign in' : 'Sign up'} onPress={submit} disabled={!email || !password} loading={submitting} style={styles.button} />
            {mode === 'signIn' ? (
              <TextLink
                label="Forgot password?"
                onPress={() => {
                  setResetMode(true);
                  setError(null);
                  setNotice(null);
                }}
              />
            ) : null}
            <TextLink
              label={mode === 'signIn' ? 'New here? Create an account' : 'Have an account? Sign in'}
              onPress={() => setMode(mode === 'signIn' ? 'signUp' : 'signIn')}
            />
          </>
        )}

        <View style={styles.legalRow}>
          <Pressable style={styles.legalTarget} onPress={() => setLegalPageKey('terms')} accessibilityRole="link" accessibilityLabel="Terms of Use">
            <AppText style={styles.legalLink}>Terms of Use</AppText>
          </Pressable>
          <AppText style={styles.legalDivider}>·</AppText>
          <Pressable style={styles.legalTarget} onPress={() => setLegalPageKey('privacy')} accessibilityRole="link" accessibilityLabel="Privacy Policy">
            <AppText style={styles.legalLink}>Privacy Policy</AppText>
          </Pressable>
        </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <SheetModal visible={legalPageKey !== null} animationType="slide" onRequestClose={() => setLegalPageKey(null)}>
        <SwipeDismissCard style={styles.root} onDismiss={() => setLegalPageKey(null)}>
          <GridBackground />
          <View style={[styles.legalModalHeader, { paddingTop: insets.top + spacing.md }]}>
            <AppText style={styles.legalModalTitle}>{legalPageKey ? LEGAL_PAGES[legalPageKey]?.title : ''}</AppText>
            <Pressable accessibilityRole="button" onPress={() => setLegalPageKey(null)} hitSlop={12}>
              <AppText style={styles.legalModalClose}>Done</AppText>
            </Pressable>
          </View>
          <SheetScrollView contentContainerStyle={styles.legalModalContent}>
            {legalPageKey ? <ContentSections sections={LEGAL_PAGES[legalPageKey]?.sections ?? []} /> : null}
          </SheetScrollView>
        </SwipeDismissCard>
      </SheetModal>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  initialLoading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  avoid: { flex: 1 },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  brandMark: {
    alignSelf: 'center',
    marginBottom: spacing.md,
  },
  title: {
    ...typography.title,
    lineHeight: 40,
    fontSize: FS.display,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  subtitle: {
    fontSize: FS.bodyLg,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  appleButton: {
    width: '100%',
    height: 48,
    marginBottom: spacing.sm,
  },
  socialButton: { alignSelf: 'stretch' },
  dividerRow: { flexDirection: 'row', alignItems: 'center', marginVertical: spacing.md },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  dividerText: { color: colors.textTertiary, fontSize: FS.label, marginHorizontal: spacing.sm },
  input: { marginBottom: spacing.md },
  fieldLabel: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary, marginBottom: spacing.xs },
  welcomeCopy: { paddingHorizontal: spacing.xl, paddingTop: spacing.xl, gap: spacing.sm },
  welcomeTitle: { fontSize: FS.display, lineHeight: 40, fontWeight: '800', letterSpacing: -0.5, color: colors.textPrimary },
  welcomeBody: { fontSize: FS.bodyLg, lineHeight: 24, color: colors.textSecondary },
  welcomeFooter: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg },
  button: { marginTop: spacing.xs },
  legalRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: spacing.xl,
  },
  // A 44pt target around each 13pt link.
  legalTarget: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xs },
  legalLink: {
    color: colors.textSecondary,
    fontSize: FS.label,
    textDecorationLine: 'underline',
  },
  legalDivider: {
    color: colors.textTertiary,
    fontSize: FS.label,
    marginHorizontal: spacing.sm,
  },
  legalModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  legalModalTitle: { ...typography.title, fontSize: FS.title, color: colors.textPrimary, flexShrink: 1 },
  legalModalClose: { color: colors.accent, fontSize: FS.titleSm, fontWeight: '600' },
  legalModalContent: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xl * 2 },
  error: {
    color: colors.danger,
    marginBottom: spacing.sm,
  },
  notice: {
    color: colors.success,
    marginBottom: spacing.sm,
  },
  });
}
