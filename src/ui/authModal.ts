import { isFirebaseConfigured } from '../firebase/config';
import {
  friendlyAuthError,
  getCurrentUser,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  signUpWithEmail,
  type AuthUserSummary,
} from '../firebase/auth';
import {
  getCloudStatus,
  syncAllBoards,
  type CloudStatus,
} from '../firebase/cloudSync';
import { isPaddleConfigured, startPaddleCheckout, startPaymongoCheckout } from '../firebase/billing';
import { myServer } from '../sync/config';
import { h, showModal, toast } from './dom';

const GOOGLE_ICON_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.4H12v4.6h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1C3.3 21.3 7.3 24 12 24z"/><path fill="#FBBC05" d="M5.3 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3V6.6H1.3C.5 8.2 0 10 0 12s.5 3.8 1.3 5.4l4-3.1z"/><path fill="#EA4335" d="M12 4.7c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.1 15.2 0 12 0 7.3 0 3.3 2.7 1.3 6.6l4 3.1c.9-2.9 3.6-5 6.7-5z"/></svg>`;

export function showAuthModal(onChanged?: () => void): void {
  if (!isFirebaseConfigured()) {
    const body = h(
      'div',
      { class: 'auth-modal' },
      h('p', { class: 'muted' }, 'Cloud sign-in is not configured in this build yet. Local boards continue to work 100% offline.'),
    );
    let close: () => void = () => {};
    close = showModal('Cloud Account', body, [
      h('button', { class: 'btn primary', type: 'button', onclick: () => close() }, 'Close'),
    ]);
    return;
  }

  let close: () => void = () => {};
  const container = h('div', { class: 'auth-modal' });

  const renderSignedOut = () => {
    let mode: 'signin' | 'signup' = 'signin';
    let busy = false;
    const errorEl = h('p', { class: 'auth-error', hidden: true });
    const infoEl = h('p', { class: 'auth-info', hidden: true });

    const setStatus = (err: string | null, info: string | null = null) => {
      errorEl.textContent = err ?? '';
      errorEl.hidden = !err;
      infoEl.textContent = info ?? '';
      infoEl.hidden = !info;
    };

    const googleIcon = h('span', { class: 'auth-google-icon' });
    googleIcon.innerHTML = GOOGLE_ICON_SVG;
    const googleBtn = h('button', { class: 'btn auth-google-btn', type: 'button' }, googleIcon, 'Continue with Google');

    const nameField = h('label', { class: 'auth-field', hidden: true },
      h('span', { class: 'field-label' }, 'Name (optional)'),
      h('input', { class: 'text-input', type: 'text', placeholder: 'Your name', maxlength: 80, autocomplete: 'name' }),
    );
    const nameInput = nameField.querySelector('input') as HTMLInputElement;

    const emailInput = h('input', { class: 'text-input', type: 'email', placeholder: 'you@example.com', required: true, autocomplete: 'email' });
    const passwordInput = h('input', { class: 'text-input', type: 'password', placeholder: 'Password (min. 6 characters)', required: true, autocomplete: 'current-password' });
    const submitBtn = h('button', { class: 'btn primary auth-submit', type: 'submit' }, 'Sign in');
    const forgotBtn = h('button', { class: 'auth-link-btn', type: 'button' }, 'Forgot password?');

    const tabSignIn = h('button', { class: 'active', type: 'button', role: 'tab', 'aria-selected': 'true' }, 'Sign in');
    const tabSignUp = h('button', { type: 'button', role: 'tab', 'aria-selected': 'false' }, 'Create account');

    const setMode = (next: 'signin' | 'signup') => {
      mode = next;
      const isSignUp = next === 'signup';
      tabSignIn.classList.toggle('active', !isSignUp);
      tabSignUp.classList.toggle('active', isSignUp);
      tabSignIn.setAttribute('aria-selected', String(!isSignUp));
      tabSignUp.setAttribute('aria-selected', String(isSignUp));
      nameField.hidden = !isSignUp;
      forgotBtn.hidden = isSignUp;
      submitBtn.textContent = isSignUp ? 'Create account' : 'Sign in';
      passwordInput.autocomplete = isSignUp ? 'new-password' : 'current-password';
      setStatus(null);
    };

    const setBusy = (next: boolean) => {
      busy = next;
      googleBtn.disabled = next;
      submitBtn.disabled = next;
      forgotBtn.disabled = next;
    };

    tabSignIn.addEventListener('click', () => setMode('signin'));
    tabSignUp.addEventListener('click', () => setMode('signup'));

    googleBtn.addEventListener('click', async () => {
      if (busy) return;
      setBusy(true);
      setStatus(null);
      try {
        const user = await signInWithGoogle();
        toast(`Signed in as ${user.displayName}`);
        onChanged?.();
        renderSignedIn(user);
      } catch (err) {
        setStatus(friendlyAuthError(err));
      } finally {
        setBusy(false);
      }
    });

    forgotBtn.addEventListener('click', async () => {
      if (busy) return;
      const email = emailInput.value.trim();
      if (!email) {
        setStatus('Enter your email above first, then click Forgot password.');
        emailInput.focus();
        return;
      }
      setBusy(true);
      setStatus(null);
      try {
        await sendPasswordReset(email);
        setStatus(null, `Password reset email sent to ${email}.`);
      } catch (err) {
        setStatus(friendlyAuthError(err));
      } finally {
        setBusy(false);
      }
    });

    const form = h('form', { class: 'auth-form' },
      nameField,
      h('label', { class: 'auth-field' }, h('span', { class: 'field-label' }, 'Email'), emailInput),
      h('label', { class: 'auth-field' }, h('span', { class: 'field-label' }, 'Password'), passwordInput),
      errorEl,
      infoEl,
      submitBtn,
      forgotBtn,
    );

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return;
      const email = emailInput.value.trim();
      const password = passwordInput.value;
      if (!email || !password) {
        setStatus('Please enter both your email and password.');
        return;
      }
      setBusy(true);
      setStatus(null);
      try {
        const user = mode === 'signup'
          ? await signUpWithEmail(email, password, nameInput.value)
          : await signInWithEmail(email, password);
        toast(mode === 'signup' ? `Welcome, ${user.displayName}!` : `Signed in as ${user.displayName}`);
        onChanged?.();
        renderSignedIn(user);
      } catch (err) {
        setStatus(friendlyAuthError(err));
      } finally {
        setBusy(false);
      }
    });

    container.replaceChildren(
      h('p', { class: 'muted auth-lede' }, 'Sign in to sync your latest boards across devices. When free cloud sync fills up, older boards automatically stay saved locally so your newest work keeps syncing.'),
      googleBtn,
      h('div', { class: 'auth-divider' }, h('span', {}, 'or with email')),
      h('div', { class: 'segmented auth-tabs', role: 'tablist' }, tabSignIn, tabSignUp),
      form,
    );
  };

  const renderSignedIn = (user: AuthUserSummary) => {
    const initial = (user.displayName[0] || user.email[0] || '?').toUpperCase();
    const avatar = user.photoURL
      ? h('img', { class: 'auth-avatar', src: user.photoURL, alt: '', referrerpolicy: 'no-referrer' })
      : h('span', { class: 'auth-avatar auth-avatar-fallback', 'aria-hidden': 'true' }, initial);

    const planBadge = h('span', { class: 'auth-plan-badge' }, 'Free');
    const meterText = h('span', { class: 'muted auth-meter-text' }, 'Checking cloud sync usage…');
    const meterFill = h('div', { class: 'auth-meter-fill', style: { '--fill': '0%' } });
    const warnBanner = h('p', { class: 'auth-warn-banner', hidden: true });
    const statusLine = h('p', { class: 'auth-status', hidden: true });
    const syncBtn = h('button', { class: 'btn primary', type: 'button' }, 'Sync boards now');
    const signOutBtn = h('button', { class: 'btn', type: 'button' }, 'Sign out');
    const usePaddle = isPaddleConfigured();
    const upgradeLabel = usePaddle ? 'Upgrade to Cloud Pro ($6/mo)' : 'Upgrade to Cloud Pro (GCash / Maya / Card)';
    const upgradeBtn = h('button', { class: 'btn auth-upgrade-btn', type: 'button', hidden: true }, upgradeLabel);
    const canOfferCheckout = usePaddle || Boolean(myServer());

    upgradeBtn.addEventListener('click', async () => {
      upgradeBtn.disabled = true;
      upgradeBtn.textContent = 'Opening checkout…';
      statusLine.hidden = true;
      try {
        if (usePaddle) await startPaddleCheckout('pro', 'monthly');
        else await startPaymongoCheckout('pro', 'monthly');
      } catch (err) {
        statusLine.textContent = err instanceof Error ? err.message : 'Could not open checkout.';
        statusLine.hidden = false;
      } finally {
        upgradeBtn.disabled = false;
        upgradeBtn.textContent = upgradeLabel;
      }
    });

    const updateMeter = (usedBytes: number, maxTotalBytes: number, boardCount: number, maxBoards: number, isFree: boolean) => {
      const bytesPct = Math.round((usedBytes / Math.max(1, maxTotalBytes)) * 100);
      const countPct = Math.round((boardCount / Math.max(1, maxBoards)) * 100);
      const pct = Math.min(100, Math.max(bytesPct, countPct));
      meterFill.style.setProperty('--fill', `${pct}%`);
      meterFill.classList.toggle('is-warn', pct >= 80 && pct < 95);
      meterFill.classList.toggle('is-full', pct >= 95);
      meterText.textContent = `${pct}% of ${isFree ? 'free ' : ''}cloud sync used`;
      upgradeBtn.hidden = !(isFree && canOfferCheckout);
      if (isFree && pct >= 80) {
        warnBanner.textContent = 'Your free cloud sync is almost full. Older boards will automatically stay local-only so your latest work keeps syncing.';
        warnBanner.hidden = false;
      } else {
        warnBanner.hidden = true;
      }
    };

    const applyStatus = (status: CloudStatus) => {
      const { profile, quota, policy } = status;
      const isFree = profile.plan === 'free';
      planBadge.textContent = profile.plan === 'pro' ? 'Cloud Pro' : profile.plan === 'enterprise' ? 'Enterprise' : 'Free';
      updateMeter(profile.usedBytes, quota.maxTotalBytes, profile.boardCount, quota.maxBoards, isFree);
      if (isFree && !policy.freeSyncEnabled) {
        statusLine.textContent = 'Free cloud sync is currently paused while the free pool resets. Your local boards remain saved offline.';
        statusLine.hidden = false;
      }
    };

    void getCloudStatus(user).then(applyStatus).catch((err) => {
      meterText.textContent = 'Cloud sync status unavailable';
      statusLine.textContent = err instanceof Error ? err.message : 'Could not load cloud usage.';
      statusLine.hidden = false;
    });

    syncBtn.addEventListener('click', async () => {
      syncBtn.disabled = true;
      syncBtn.textContent = 'Syncing…';
      statusLine.hidden = true;
      try {
        const report = await syncAllBoards(user);
        const parts: string[] = [];
        if (report.pushed) parts.push(`pushed ${report.pushed}`);
        if (report.pulled) parts.push(`pulled ${report.pulled}`);
        if (report.evicted) parts.push(`moved ${report.evicted} older board${report.evicted === 1 ? '' : 's'} to local-only`);
        if (report.skippedOversized.length) parts.push(`kept ${report.skippedOversized.length} large board${report.skippedOversized.length === 1 ? '' : 's'} local-only`);
        if (report.skippedQuota.length) parts.push(`kept ${report.skippedQuota.length} board${report.skippedQuota.length === 1 ? '' : 's'} local-only`);
        const summary = report.blockedReason
          ? report.blockedReason
          : parts.length
            ? `Sync complete: ${parts.join(', ')}.`
            : 'Everything is already up to date.';
        statusLine.textContent = summary;
        statusLine.hidden = false;
        const isFree = planBadge.textContent === 'Free';
        updateMeter(report.usedBytes, report.quota.maxTotalBytes, report.boardCount, report.quota.maxBoards, isFree);
        onChanged?.();
      } catch (err) {
        statusLine.textContent = err instanceof Error ? err.message : 'Sync failed. Please try again.';
        statusLine.hidden = false;
      } finally {
        syncBtn.disabled = false;
        syncBtn.textContent = 'Sync boards now';
      }
    });

    signOutBtn.addEventListener('click', async () => {
      signOutBtn.disabled = true;
      await signOutUser();
      toast('Signed out');
      onChanged?.();
      renderSignedOut();
    });

    container.replaceChildren(
      h('div', { class: 'auth-profile' },
        avatar,
        h('div', { class: 'auth-profile-text' },
          h('div', { class: 'auth-name-row' }, h('strong', {}, user.displayName), planBadge),
          h('span', { class: 'muted auth-email' }, user.email),
        ),
      ),
      h('div', { class: 'auth-meter-wrap' },
        h('div', { class: 'auth-meter-track' }, meterFill),
        meterText,
      ),
      warnBanner,
      statusLine,
      h('div', { class: 'auth-signed-in-actions' }, syncBtn, signOutBtn),
      upgradeBtn,
      h('p', { class: 'muted auth-note' }, 'Boards with large embedded PDFs or images stay safely on your device and are skipped automatically.'),
    );
  };

  const current = getCurrentUser();
  if (current) renderSignedIn(current);
  else renderSignedOut();

  close = showModal('Cloud Account', container, [
    h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Close'),
  ]);
}
