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
import ContentSections, { type ContentSection } from '../components/ContentSections';
import GridBackground from '../components/GridBackground';
import { WelcomeSample } from '../components/OnboardingSamples';
import Svg, { Path } from 'react-native-svg';
import legalContent from '../data/legalContent.json';
import { legalPagesFor, type LegalContentFile } from '../lib/legalPages';
import { useAuth } from '../context/AuthContext';
import { hasPassedAgeGate } from '../lib/ageGate';
import { isAppleAuthAvailable, signInWithApple } from '../lib/appleAuth';
import { trackUse } from '../lib/analytics';
import { SESSION_ENDED_NOTICE } from '../lib/sessionEnded';
import { SAMPLE_TRY_LABEL } from '../lib/sampleLeague';
import { HAVE_ACCOUNT_LABEL, ONBOARDING_CARDS, WELCOME_CTA } from '../lib/onboardingFlow';
import { ACCOUNT_QUESTION, continueWithEmail, CREATE_ACCOUNT, NEW_HERE, NO_MATCH_MESSAGE, PASSWORD_HINT, RESET_MY_PASSWORD, TRY_PASSWORD_AGAIN } from '../lib/emailSignIn';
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

const LOGIN_SUBTITLE = 'New here? The same steps create your free account.';

/** Google's own "Continue with Google" button: its dark theme button on a dark page, its light one on a light page, with the four-colour G. */
function GoogleButton({ onPress, disabled, loading }: { onPress: () => void; disabled?: boolean; loading?: boolean }) {
  const { isDark } = useThemeMode();
  const bg = isDark ? '#131314' : '#ffffff';
  const ink = isDark ? '#e3e3e3' : '#1f1f1f';
  const border = isDark ? '#8e918f' : '#747775';
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      accessibilityState={{ disabled: Boolean(disabled || loading), busy: Boolean(loading) }}
      style={{ alignSelf: 'stretch', height: 48, borderRadius: radii.pill, borderWidth: 1, borderColor: border, backgroundColor: bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, opacity: disabled ? 0.5 : 1 }}
    >
      <Svg width={18} height={18} viewBox="0 0 48 48">
        <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </Svg>
      <AppText style={{ fontSize: FS.body, fontWeight: '600', color: ink }}>Continue with Google</AppText>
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
  const [askNew, setAskNew] = useState(false);

  // A ref as well as state: the keyboard's Return can fire twice before the re-render that disables the button.
  const submittingRef = useRef(false);
  /** `isNew`: they pressed "Create my account" on the question below, so an account may be created. */
  const submit = async (isNew = false) => {
    setError(null);
    setNotice(null);
    if (submitting || submittingRef.current) return;
    if (!email.trim() || !password) return;
    submittingRef.current = true;
    setSubmitting(true);
    // A thrown network failure must end in a message, never a spinner that stays on.
    const outcome = await continueWithEmail({ email, password, signIn, signUp, confirmNewAccount: () => isNew })
      .catch((): Awaited<ReturnType<typeof continueWithEmail>> => ({ kind: 'error', message: 'We could not reach the server. Check your connection and try again.' }))
      .finally(() => {
        submittingRef.current = false;
        setSubmitting(false);
      });
    if (outcome.kind === 'confirm-new-account') {
      // Nothing exists yet: an old password or a mistyped email must never make a second account.
      setAskNew(true);
      return;
    }
    setAskNew(false);
    trackUse('auth', outcome.kind === 'check-email' ? 'sign_up' : 'sign_in', { props: { result: outcome.kind === 'error' ? 'error' : 'ok' } });
    if (outcome.kind === 'error') {
      setError(outcome.message);
      return;
    }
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
      } else if (askNew) {
        setAskNew(false);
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
  }, [ageVerified, welcome, resetMode, askNew, step, legalPageKey]);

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
        <GridBackground />
        <ScrollView contentContainerStyle={[styles.welcomeScroll, { paddingTop: insets.top + spacing.xl }]} showsVerticalScrollIndicator={false}>
          <WelcomeSample />
          <View style={styles.welcomeCopy}>
            <AppText style={styles.welcomeTitle} accessibilityRole="header">
              {card.title}
            </AppText>
            <AppText style={styles.welcomeBody}>{card.body}</AppText>
          </View>
        </ScrollView>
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
        <AppText style={styles.title} accessibilityRole="header">
          {resetMode
            ? 'Reset your password'
            : step === 'email'
              ? 'Log in'
              : step === 'check-email'
                ? 'Check your email'
                : askNew
                  ? ACCOUNT_QUESTION
                  : 'Enter your password'}
        </AppText>
        {step === 'email' && !resetMode ? <AppText style={styles.subtitle}>{LOGIN_SUBTITLE}</AppText> : askNew && !resetMode ? <AppText style={styles.subtitle} accessibilityRole="alert" accessibilityLiveRegion="assertive">{NO_MATCH_MESSAGE}</AppText> : <View style={styles.titleGap} />}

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
                cornerRadius={24}
                style={styles.appleButton}
                onPress={onApplePress}
              />
            ) : null}
            {google.available ? (
              <GoogleButton
                onPress={() => {
                  setError(null);
                  void google.signIn();
                }}
                disabled={!google.ready}
                loading={google.submitting}
              />
            ) : null}
            {appleAvailable || google.available ? (
              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <AppText style={styles.dividerText}>or</AppText>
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
            <Button label="Continue" onPress={() => setStep('password')} disabled={!email.trim()} disabledReason={!email.trim() ? 'Enter your email to continue' : undefined} style={styles.button} />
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
            <View style={styles.emailRow}>
              <View style={styles.emailChip}>
                <AppText numberOfLines={1} ellipsizeMode="middle" style={styles.emailChipText}>{email.trim()}</AppText>
              </View>
              <TextLink label="Change" accent onPress={() => { setStep('email'); setAskNew(false); setError(null); setNotice(null); }} />
            </View>
            {askNew ? (
              <>
                <Button label={TRY_PASSWORD_AGAIN} onPress={() => setAskNew(false)} style={styles.button} />
                <Button
                  label={RESET_MY_PASSWORD}
                  variant="secondary"
                  onPress={() => {
                    setAskNew(false);
                    setResetMode(true);
                    setError(null);
                    setNotice(null);
                  }}
                  style={styles.button}
                />
                <AppText style={styles.newHere}>{NEW_HERE}</AppText>
                <Button label={CREATE_ACCOUNT} variant="secondary" onPress={() => void submit(true)} loading={submitting} style={styles.button} />
              </>
            ) : (
              <>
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
            <AppText style={styles.hint}>{PASSWORD_HINT}</AppText>
            <Button label="Continue" onPress={() => void submit()} disabled={!email.trim() || !password} disabledReason={!email.trim() ? 'Enter your email to continue' : !password ? 'Enter your password to continue' : undefined} loading={submitting} style={styles.button} />
            <TextLink
              accent
              label="Forgot password?"
              onPress={() => {
                setResetMode(true);
                setError(null);
                setNotice(null);
              }}
            />
              </>
            )}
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
  title: {
    ...typography.title,
    lineHeight: 40,
    fontSize: FS.display,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.xs,
  },
  newHere: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary, marginTop: spacing.lg, marginBottom: spacing.sm },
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
  titleGap: { height: spacing.lg },
  emailRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
  emailChip: { flexShrink: 1, minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radii.pill, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.border, backgroundColor: colors.glassInset },
  emailChipText: { fontSize: FS.body, color: colors.textPrimary },
  dividerRow: { flexDirection: 'row', alignItems: 'center', marginVertical: spacing.md },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  dividerText: { color: colors.textTertiary, fontSize: FS.label, marginHorizontal: spacing.sm },
  input: { marginBottom: spacing.md },
  hint: { fontSize: FS.bodySm, color: colors.textSecondary, marginBottom: spacing.md },
  checkEmailBody: { fontSize: FS.bodyLg, color: colors.textSecondary, textAlign: 'center', marginBottom: spacing.md },
  fieldLabel: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary, marginBottom: spacing.xs },
  // Sits low, right above the buttons, the way the picture was drawn; the field behind shows above it.
  welcomeScroll: { flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: spacing.xl, paddingBottom: spacing.lg },
  welcomeCopy: { gap: spacing.sm, marginTop: spacing.lg },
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
