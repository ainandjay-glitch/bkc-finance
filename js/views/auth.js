import { supabase } from '../supabaseClient.js';
import { escapeHtml, showToast } from '../utils.js';

let authMode = 'signin'; // 'signin' | 'signup'

export function renderAuthView(container, { unauthorizedEmail = null, noticeMessage = null, onAuthSuccess }) {
  if (unauthorizedEmail) {
    container.innerHTML = `
      <div class="auth-shell">
        <div class="auth-card">
          <div class="auth-brand">
            <div class="brand-icon-lg">£</div>
            <h1>BKC Finance</h1>
            <p class="auth-subtitle">접근 권한 확인 필요</p>
          </div>
          <div class="alert-box alert-warning" style="margin-bottom:20px;">
            <strong>${escapeHtml(unauthorizedEmail)}</strong> 계정은 아직 BKC Finance 팀 멤버로 등록되지 않았습니다.<br/><br/>
            기존 관리자가 <strong>예산·설정 → 팀원 관리</strong>에서 이 이메일을 초대 목록에 추가한 후 새로고침해 주세요.
          </div>
          <div class="auth-actions-row">
            <button id="btn-retry-auth" class="btn btn-primary" style="flex:1;">권한 다시 확인</button>
            <button id="btn-signout-unauth" class="btn btn-ghost">로그아웃</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('btn-retry-auth')?.addEventListener('click', () => onAuthSuccess());
    document.getElementById('btn-signout-unauth')?.addEventListener('click', async () => {
      await supabase.auth.signOut();
      onAuthSuccess();
    });
    return;
  }

  container.innerHTML = `
    <div class="auth-shell">
      <div class="auth-card">
        <div class="auth-brand">
          <div class="brand-icon-lg">
            <svg viewBox="0 0 40 40" width="36" height="36" fill="none">
              <rect width="40" height="40" rx="10" fill="#18181B"/>
              <rect x="9" y="12.5" width="22" height="15" rx="2.5" stroke="white" stroke-width="2.2"/>
              <circle cx="20" cy="20" r="3.4" fill="#10B981"/>
            </svg>
          </div>
          <h1>BKC Finance</h1>
          <p class="auth-subtitle">Supabase Cloud 실시간 동기화 회계 앱<br/>Mac Mini · MacBook · iPhone 16</p>
        </div>

        <div class="segmented-control" style="margin-bottom:18px;">
          <button type="button" class="seg-btn ${authMode === 'signin' ? 'active' : ''}" data-mode="signin">로그인</button>
          <button type="button" class="seg-btn ${authMode === 'signup' ? 'active' : ''}" data-mode="signup">계정 만들기</button>
        </div>

        ${noticeMessage ? `
          <div class="alert-box alert-warning" style="margin-bottom:16px;font-size:0.83rem;">
            ${escapeHtml(noticeMessage)}
          </div>
        ` : ''}

        <form id="auth-form" class="form-stack">
          ${authMode === 'signup' ? `
            <div class="field">
              <label for="auth-name">이름 (표시명)</label>
              <input id="auth-name" type="text" placeholder="예: 김현민 (회계담당)" autocomplete="name" />
            </div>
          ` : ''}
          <div class="field">
            <label for="auth-email">이메일</label>
            <input id="auth-email" type="email" required placeholder="you@example.com" autocomplete="email" />
          </div>
          <div class="field">
            <label for="auth-password">비밀번호</label>
            <input id="auth-password" type="password" required minlength="6" placeholder="6자 이상 입력" autocomplete="${authMode === 'signin' ? 'current-password' : 'new-password'}" />
          </div>
          <div id="auth-error" class="form-error hidden"></div>
          <button type="submit" id="auth-submit-btn" class="btn btn-primary btn-lg" style="width:100%;margin-top:4px;">
            ${authMode === 'signin' ? '로그인' : '회원가입 및 시작하기'}
          </button>
        </form>

        <div class="auth-hint">
          ${authMode === 'signup'
            ? '최초 가입 계정은 <strong>관리자(Admin)</strong>로 등록되며, 이후 새로 가입하는 멤버는 기본으로 <strong>대시보드 읽기 전용</strong> 권한이 부여됩니다. 관리자가 설정에서 탭별 권한을 자유롭게 조정할 수 있습니다.'
            : '맥미니, 맥북, 아이폰 16에서 로그인하면 부여된 권한 범위 내에서 모든 회계 내역이 실시간으로 동기화됩니다.'}
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      authMode = btn.dataset.mode;
      renderAuthView(container, { unauthorizedEmail: null, noticeMessage: null, onAuthSuccess });
    });
  });

  const form = document.getElementById('auth-form');
  const errEl = document.getElementById('auth-error');
  const submitBtn = document.getElementById('auth-submit-btn');

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.classList.add('hidden');
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const displayName = document.getElementById('auth-name')?.value.trim() || '';

    submitBtn.disabled = true;
    submitBtn.textContent = authMode === 'signin' ? '로그인 중...' : '계정 생성 중...';

    try {
      if (authMode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        showToast('로그인되었습니다.', 'success');
        await onAuthSuccess();
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}${window.location.pathname}`,
            data: { display_name: displayName || email.split('@')[0] },
          },
        });
        if (error) throw error;
        if (data.session) {
          showToast('계정이 생성되어 바로 로그인되었습니다!', 'success');
          await onAuthSuccess(displayName);
        } else {
          errEl.textContent = '이메일 인증 링크가 발송되었습니다. 이메일을 확인한 뒤 로그인해 주세요.';
          errEl.classList.remove('hidden');
          errEl.style.color = '#047857';
          errEl.style.background = '#ecfdf5';
          submitBtn.disabled = false;
          submitBtn.textContent = '회원가입 및 시작하기';
        }
      }
    } catch (err) {
      errEl.textContent = translateAuthError(err.message);
      errEl.classList.remove('hidden');
      submitBtn.disabled = false;
      submitBtn.textContent = authMode === 'signin' ? '로그인' : '회원가입 및 시작하기';
    }
  });
}

function translateAuthError(msg = '') {
  const low = msg.toLowerCase();
  if (low.includes('invalid login credentials')) return '이메일 또는 비밀번호가 올바르지 않습니다.';
  if (low.includes('email not confirmed')) return '이메일 인증이 완료되지 않았습니다. 받은편지함을 확인해 주세요.';
  if (low.includes('already registered')) return '이미 등록된 이메일입니다. 로그인 탭을 이용해 주세요.';
  if (low.includes('password should be at least')) return '비밀번호는 최소 6자 이상이어야 합니다.';
  return msg || '인증 오류가 발생했습니다.';
}
