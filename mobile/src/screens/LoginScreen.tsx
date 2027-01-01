import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import Button from '../components/Button';
import KeyboardAvoid from '../components/KeyboardAvoid';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useOnboarding } from '../context/OnboardingContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AgeGate from '../components/AgeGate';
import { SkeletonText } from '../components/Skeleton';
import BrandMark from '../components/BrandMark';
import ContentSections, { type ContentSection } from '../components/ContentSections';
import GridBackground from '../components/GridBackground';
import ScoreboardHero from '../components/ScoreboardHero';
import legalContent from '../data/legalContent.json';
import { legalPagesFor, type LegalContentFile } from '../lib/legalPages';
import { useAuth } from '../context/AuthContext';
import { hasPassedAgeGate } from '../lib/ageGate';
import { isAppleAuthAvailable, signInWithApple } from '../lib/appleAuth';
import { trackUse } from '../lib/analytics';
import { SESSION_ENDED_NOTICE } from '../lib/sessionEnded';
import { AUTH_PROMISE_LINE, SAMPLE_TRY_LABEL } from '../lib/sampleLeague';
import { HAVE_ACCOUNT_LABEL, ONBOARDING_CARDS, WELCOME_CTA } from '../lib/onboardingFlow';
import { continueWithEmail, PASSWORD_HINT } from '../lib/emailSignIn';
import { useGoogleSignIn } from '../lib/useGoogleSignIn';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, typography, type ThemeColors, FS } from '../theme';
import JoinWithCode from '../components/JoinWithCode';
import { Sheet } from '../components/Sheet';
import { SheetModal, SheetScrollView, SwipeDismissCard } from '../components/SwipeDismissSheet';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { JOIN_LEAGUE_COPY } from '../lib/simLobby';
import Input, { PasswordInput } from '../components/Input';

const LEGAL_PAGES = legalPagesFor(legalContent as LegalContentFile<{ title: string; sections: ContentSection[] }>, Platform.OS);

function TextLink({ label, onPress, block = false, accent = false }: { label: string; onPress: () => void; block?: boolean; accent?: boolean }) {
  const { colors } = useThemeMode();
  // `block`: a line that sits above a field (the back-arrow email). It reserves its own height and gap, so it can
  // never overlap the field below, and a long email truncates instead of wrapping.
  return (
    <PressableScale
      accessibilityRole="button"
      hitSlop={{ top: 12, bottom: 12, left: 24, right: 24 }}
      onPress={onPress}
      style={block ? { marginBottom: spacing.md, minHeight: 44, justifyContent: 'center' } : { minHeight: 44, justifyContent: 'center' }}
    >
      <AppText
        numberOfLines={block ? 1 : undefined}
        ellipsizeMode="middle"
        style={{ textAlign: 'center', marginTop: 0, color: accent ? colors.accent : colors.textSecondary, fontSize: accent ? FS.bodyLg : FS.bodySm }}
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
  const navigation = useNavigation<{ navigate: (name: string, params?: object) => void }>();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // One flow like the website's: email, then a password step that signs in or creates the account by itself.
  const [step, setStep] = useState<'email' | 'password' | 'check-email'>('email');
  // First screen: a large visual, one headline, one line, "Get started" and a plain account link. Nothing at the top.
  const [welcome, setWelcome] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [resetMode, setResetMode] = useState(false);
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [ageVerified, setAgeVerified] = useState<boolean | null>(null);
  const [legalPageKey, setLegalPageKey] = useState<string | null>(null);
  const google = useGoogleSignIn();
  const { addLeagueRequested } = useOnboarding();
  // Back from the signed-out sample's "Connect": say why the sign-in is being asked.
  useFocusEffect(
    React.useCallback(() => {
      if (addLeagueRequested()) setNotice('Sign in or create an account to connect your league.');
    }, [addLeagueRequested]),
  );

  useEffect(() => {
    void isAppleAuthAvailable().then(setAppleAvailable);
  }, []);

  useEffect(() => {
    void hasPassedAgeGate().then(setAgeVerified);
  }, []);

  // Google's error clears itself on retry; show it without a stale copy lingering.
  const shownError = error ?? google.error;
  const [appleBusy, setAppleBusy] = useState(false);

  // A ref as well as state: the keyboard's Return can fire twice before the re-render that disables the button.
  const submittingRef = useRef(false);
  const submit = async () => {
    setError(null);
    setNotice(null);
    if (submitting || submittingRef.current) return;
    if (!email.trim() || !password) return;
    submittingRef.current = true;
    setSubmitting(true);
    // A thrown network failure must end in a message, never a spinner that stays on.
    const outcome = await continueWithEmail({ email, password, signIn, signUp })
      .catch((): Awaited<ReturnType<typeof continueWithEmail>> => ({ kind: 'error', message: 'We could not reach the server. Check your connection and try again.' }))
      .finally(() => {
        submittingRef.current = false;
        setSubmitting(false);
      });
    trackUse('auth', outcome.kind === 'check-email' ? 'sign_up' : 'sign_in', { props: { result: outcome.kind === 'error' ? 'error' : 'ok' } });
    if (outcome.kind === 'error') {
      setError(outcome.message);
      return;
    }
    // The app confirms age before this form, so it never passes the hook that produces this outcome.
    if (outcome.kind === 'age-required') return;
    // Signed in: the session change takes over. A new account that needs confirming gets its own screen.
    if (outcome.kind === 'check-email') setStep('check-email');
  };

  // Android Back steps back inside sign-in (check email, password, email, welcome) instead of leaving the app.
  useEffect(() => {
    if (ageVerified !== true) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (legalPageKey !== null) return false; // the legal sheet closes itself
      if (welcome) return false;
      if (resetMode) {
        setResetMode(false);
        setError(null);
        setNotice(null);
      } else if (step === 'check-email') {
        setStep('password');
      } else if (step === 'password') {
        setStep('email');
        setError(null);
        setNotice(null);
      } else {
        setWelcome(true);
      }
      return true;
    });
    return () => sub.remove();
  }, [ageVerified, welcome, resetMode, step, legalPageKey]);

  const resetRef = useRef(false);
  const onResetPasswordPress = async () => {
    setError(null);
    setNotice(null);
    if (resetSubmitting || resetRef.current || !email.trim()) return;
    resetRef.current = true;
    setResetSubmitting(true);
    const result: { error: string | null } = await resetPassword(email)
      .catch(() => ({ error: 'We could not reach the server. Check your connection and try again.' }))
      .finally(() => {
        resetRef.current = false;
        setResetSubmitting(false);
      });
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

  const legalRow = (
    <View style={styles.legalRow}>
      <Pressable style={styles.legalTarget} onPress={() => setLegalPageKey('terms')} accessibilityRole="link" accessibilityLabel="Terms of Use">
        <AppText style={styles.legalLink}>Terms of Use</AppText>
      </Pressable>
      <AppText style={styles.legalDivider}>·</AppText>
      <Pressable style={styles.legalTarget} onPress={() => setLegalPageKey('privacy')} accessibilityRole="link" accessibilityLabel="Privacy Policy">
        <AppText style={styles.legalLink}>Privacy Policy</AppText>
      </Pressable>
    </View>
  );

  // A friend's code needs no account to look at: the invite screen shows the league first.
  const codeSheet = (
    <Sheet open={codeOpen} onClose={() => setCodeOpen(false)} title={JOIN_LEAGUE_COPY.signedOut} description={JOIN_LEAGUE_COPY.signedOutLine} size="sm" testID="login-code">
      <JoinWithCode
        onFind={(code) => {
          setCodeOpen(false);
          closeOverlaysThen(() => navigation.navigate('FriendInvite', { code }));
        }}
      />
    </Sheet>
  );

  const legalModal = (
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
  );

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
            onPress={() => setWelcome(false)}
          />
          <TextLink
            label={HAVE_ACCOUNT_LABEL}
            accent
            onPress={() => setWelcome(false)}
          />
          {legalRow}
        </View>
        {legalModal}
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <GridBackground />
      <KeyboardAvoid style={styles.avoid}>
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
              : step === 'check-email'
                ? 'Check your email'
                : 'Create your account or sign in'}
        </AppText>

        {shownError ? <AppText style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive">{shownError}</AppText> : null}
        {notice || sessionEnded ? <AppText style={styles.notice} accessibilityLiveRegion="polite">{notice ?? SESSION_ENDED_NOTICE}</AppText> : null}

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
              returnKeyType="send"
              onSubmitEditing={() => void onResetPasswordPress()}
              value={email}
              onChangeText={setEmail}
            />
            <Button label="Send reset link" onPress={onResetPasswordPress} disabled={!email.trim()} loading={resetSubmitting} style={styles.button} />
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
              returnKeyType="next"
              onSubmitEditing={() => {
                if (email.trim()) setStep('password');
              }}
              value={email}
              onChangeText={setEmail}
            />
            <Button label="Continue" variant="secondary" onPress={() => setStep('password')} disabled={!email.trim()} disabledReason={!email.trim() ? 'Enter your email to continue' : undefined} style={styles.button} />
            {/* A way to look around above the fold: no account wall before any value (first-time-user audit F2). */}
            <TextLink label={SAMPLE_TRY_LABEL} onPress={() => navigation.navigate('SampleLeague')} />
            <TextLink label={JOIN_LEAGUE_COPY.signedOut} onPress={() => setCodeOpen(true)} />
          </>
        ) : step === 'check-email' ? (
          <>
            <AppText style={styles.checkEmailBody}>
              {`Confirmation link sent to ${email.trim()}. Confirm it, then sign in. The link opens in your browser; then come back here.`}
            </AppText>
            <Button
              label="Back to sign in"
              variant="secondary"
              onPress={() => {
                setStep('password');
                setError(null);
                setNotice(null);
              }}
              style={styles.button}
            />
          </>
        ) : (
          <>
            <TextLink block label={`\u2190 ${email.trim()}`} onPress={() => { setStep('email'); setError(null); setNotice(null); }} />
            <AppText style={styles.hint}>{PASSWORD_HINT}</AppText>
            <AppText style={styles.fieldLabel}>Password</AppText>
            <PasswordInput
              style={styles.input}
              accessibilityLabel="Password"
              textContentType="password"
              autoComplete="password"
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
              value={password}
              onChangeText={setPassword}
            />
            <Button label="Continue" onPress={submit} disabled={!email.trim() || !password} disabledReason={!email.trim() ? 'Enter your email to continue' : !password ? 'Enter your password to continue' : undefined} loading={submitting} style={styles.button} />
            <TextLink
              label="Forgot password?"
              onPress={() => {
                setResetMode(true);
                setError(null);
                setNotice(null);
              }}
            />
          </>
        )}

        {legalRow}
        </ScrollView>
      </KeyboardAvoid>

      {codeSheet}
      {legalModal}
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
  hint: { fontSize: FS.bodySm, color: colors.textSecondary, marginBottom: spacing.md },
  checkEmailBody: { fontSize: FS.bodyLg, color: colors.textSecondary, textAlign: 'center', marginBottom: spacing.md },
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
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  });
}
