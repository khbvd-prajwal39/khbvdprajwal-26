import { useState, useEffect, useCallback } from 'react';
import { ShieldCheck, Lock, User, MapPin, Calendar, Eye, EyeOff, Fingerprint, AlertCircle, Check, RefreshCw, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { navigate } from '@/App';
import { AppHeader } from '@/components/AppHeader';

interface AuthPageProps {
  mode: 'login' | 'register';
}

type PolicyDialog = 'terms' | 'privacy' | 'refund' | null;

const policyTitles = {
  terms: 'KHBV.D Education Platform – Terms & Conditions',
  privacy: 'Privacy Policy',
  refund: 'Refund & Cancellation Policy',
} as const;

function generateCaptcha(): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

const indianStates = [
  'Andhra Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala',
  'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
  'Delhi', 'Jammu and Kashmir',
];

export function AuthPage({ mode }: AuthPageProps) {
  const [isLogin, setIsLogin] = useState(mode === 'login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [emailAddress, setEmailAddress] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [gender, setGender] = useState('');
  const [age, setAge] = useState('');
  const [district, setDistrict] = useState('');
  const [state, setState] = useState('');
  const [pincode, setPincode] = useState('');
  const [captcha, setCaptcha] = useState(generateCaptcha());
  const [captchaInput, setCaptchaInput] = useState('');
  const [biometricStatus, setBiometricStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [policyDialog, setPolicyDialog] = useState<PolicyDialog>(null);

  useEffect(() => {
    setIsLogin(mode === 'login');
  }, [mode]);

  // Supabase auth requires an email field internally — we use username to construct a fake email
  const emailFromUsername = (uname: string) => `${uname.toLowerCase().replace(/[^a-z0-9]/g, '')}@khbvd.app`;

const handleRegister = useCallback(async () => {
  setError('');
  setNotice('');

  if (!username || !password || !fullName || !gender || !age || !district || !state || !pincode) {
    setError('Please fill in all required fields.');
    return;
  }
  if (!/^[a-z0-9]{3,64}$/i.test(username.trim())) {
    setError('Use 3–64 letters and numbers for your username.');
    return;
  }
  if (emailAddress.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress.trim())) {
    setError('Enter a valid email address.');
    return;
  }
  if (Number(age) < 14 || Number(age) > 60 || !/^\d{6}$/.test(pincode)) {
    setError('Enter an age from 14 to 60 and a valid 6-digit pincode.');
    return;
  }
  if (password.length < 6) {
    setError('Your password must be at least 6 characters.');
    return;
  }

 if (captchaInput.trim().toUpperCase() !== captcha) {
  setError('Incorrect captcha. Please try again.');
  return;
  }
 if (!termsAccepted) {
   setError('Please accept the Terms & Conditions, Privacy Policy, and Refund & Cancellation Policy.');
   return;
 }
  setLoading(true);

  try {
    const fakeEmail = emailFromUsername(username);
   const termsAcceptedAt = new Date().toISOString();

    const { data, error: signUpError } = await supabase.auth.signUp({
      email: fakeEmail,
      password,
      options: {
        data: {
          full_name: fullName.trim(),
          username: username.trim(),
          email_address: emailAddress.trim(),
          mobile_number: mobileNumber.trim(),
          gender,
          age: parseInt(age, 10),
          district: district.trim(),
          state,
          pincode: pincode.trim(),
          terms_accepted: true,
          terms_accepted_at: termsAcceptedAt,
        },
      },
    });

    if (signUpError) {
      if (
        signUpError.message.includes('already registered') ||
        signUpError.message.includes('already been registered')
      ) {
        setError('This username is already taken. Please choose another.');
      } else {
        setError(signUpError.message);
      }
      return;
    }
if (data.session) {
      navigate('/');
} else if (data.user) {
  setNotice('Your account was created, but this Supabase project requires email confirmation. Contact the administrator to confirm this username-based account.');
    }
  } catch (err) {
    setError(
      err instanceof Error
        ? err.message
        : 'Registration failed. Please try again.'
      );
    } finally {
    setLoading(false);
  }
  }, [
  username,
  password,
  fullName,
  emailAddress,
  mobileNumber,
  gender,
  age,
  district,
  state,
  pincode,
  captcha,
  captchaInput,
  termsAccepted,
  ]);
  const handleLogin = useCallback(async () => {
    setError('');
    setNotice('');
    if (!username || !password) {
      setError('Please enter your username and password.');
      return;
    }
    setLoading(true);
    try {
      const fakeEmail = emailFromUsername(username);
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: fakeEmail, password });
      if (signInError) {
        setError('Invalid username or password.');
        return;
      }
      navigate('/');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Sign in failed. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [username, password]);

  const handleBiometric = async () => {
    setBiometricStatus('Scanning...');
    setError('');
    setTimeout(() => {
      setBiometricStatus('Biometric authentication is a demonstration feature. Please use username/password to sign in.');
      setTimeout(() => setBiometricStatus(''), 4000);
    }, 1500);
  };

  const switchMode = () => {
    setError('');
    setUsername('');
    setPassword('');
    setCaptchaInput('');
    navigate(isLogin ? '/auth/register' : '/auth/login');
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <AppHeader />

      <div className="max-w-md mx-auto px-4 py-12">
        <div className="text-center mb-8">
          <div className="w-16 h-16 rounded-2xl bg-emerald-600 flex items-center justify-center mx-auto mb-4">
            <ShieldCheck className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-2xl font-heading font-bold text-slate-900">
            {isLogin ? 'Welcome Back' : 'Create Your Account'}
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            {isLogin ? 'Sign in to continue your learning journey' : 'Join KHBV.D and start learning today'}
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2 animate-fade-in">
            <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-rose-700">{error}</p>
          </div>
        )}
        {notice && <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

        {biometricStatus && (
          <div className="mb-4 p-3 bg-teal-50 border border-teal-200 rounded-xl flex items-start gap-2 animate-fade-in">
            <Fingerprint className="w-5 h-5 text-teal-600 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-teal-700">{biometricStatus}</p>
          </div>
        )}

        <div className="card p-6 space-y-4">
          {isLogin ? (
            <>
              <div>
                <label className="label-text">Username</label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="input-field pl-10"
                    placeholder="Enter your username"
                    onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                  />
                </div>
              </div>
              <div>
                <label className="label-text">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input-field pl-10 pr-10"
                    placeholder="••••••••"
                    onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                  />
                  <button
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <button
                onClick={handleLogin}
                disabled={loading}
                className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {loading ? 'Signing in...' : 'Sign In'}
              </button>

              <div className="relative py-2">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center">
                  <span className="bg-white px-3 text-xs text-slate-400">or</span>
                </div>
              </div>

              <button
                onClick={handleBiometric}
                className="w-full px-6 py-3 bg-slate-100 text-slate-700 font-semibold rounded-xl hover:bg-slate-200 transition-all duration-200 flex items-center justify-center gap-2"
              >
                <Fingerprint className="w-5 h-5" />
                Sign in with Biometric
              </button>
            </>
          ) : (
            <>
              <div>
                <label className="label-text">Username</label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value.replace(/\s/g, ''))}
                    className="input-field pl-10"
                    placeholder="Choose a username"
                    minLength={3}
                  />
                </div>
                <p className="text-xs text-slate-400 mt-1">You'll use this to sign in. No email needed.</p>
              </div>

              <div>
                <label className="label-text">Full Name</label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="input-field pl-10"
                    placeholder="John Doe"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text">Gender</label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="input-field"
                  >
                    <option value="">Select</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="label-text">Age</label>
                  <div className="relative">
                    <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="number"
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      className="input-field pl-9"
                      placeholder="18"
                      min="14"
                      max="60"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="label-text">District</label>
                <div className="relative">
                  <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <input
                    type="text"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    className="input-field pl-10"
                    placeholder="e.g. Bangalore Rural"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text">State</label>
                  <select
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    className="input-field"
                  >
                    <option value="">Select State</option>
                    {indianStates.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-text">Pincode</label>
                  <input
                    type="text"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="input-field"
                    placeholder="560001"
                    maxLength={6}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text">Email Address (optional)</label>
                  <input
                    type="email"
                    value={emailAddress}
                    onChange={(e) => setEmailAddress(e.target.value)}
                    className="input-field"
                    placeholder="you@example.com"
                    autoComplete="email"
                  />
                </div>
                <div>
                  <label className="label-text">Mobile Number (optional)</label>
                  <input
                    type="tel"
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    className="input-field"
                    placeholder="Enter mobile number"
                    autoComplete="tel"
                  />
                </div>
              </div>

              <div>
                <label className="label-text">Password</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="input-field pl-10 pr-10"
                    placeholder="Min 6 characters"
                  />
                  <button
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {/* Captcha */}
              <div>
                <label className="label-text">Captcha Verification</label>
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 px-4 py-3 bg-slate-900 rounded-xl select-none">
                    <span className="text-xl font-bold text-white tracking-wider italic" style={{ fontFamily: 'monospace' }}>
                      {captcha}
                    </span>
                    <button
                      onClick={() => setCaptcha(generateCaptcha())}
                      className="text-slate-400 hover:text-white"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                  <input
                    type="text"
                    value={captchaInput}
                    onChange={(e) => setCaptchaInput(e.target.value.toUpperCase())}
                    className="input-field flex-1"
                    placeholder="Enter captcha"
                    maxLength={6}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <h2 className="text-sm font-semibold text-slate-800">{policyTitles.terms}</h2>
                <ol className="mt-2 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-slate-600">
                  <li><strong>Account Responsibility:</strong> Users must provide correct registration details and keep their login credentials secure. Users under 18 must have parental or guardian consent.</li>
                  <li><strong>Payments &amp; Subscriptions:</strong> Users must follow the selected subscription plan, payment rules and refund policy. Paid features are available according to the purchased plan.</li>
                  <li><strong>Educational Content:</strong> Study materials, assignments and mock tests are for educational purposes only. Copying, sharing or selling platform content without permission is prohibited.</li>
                </ol>
                <div className="mt-4 flex min-h-11 items-start gap-3 text-sm leading-relaxed text-slate-700">
                  <input
                    id="terms-acceptance"
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(event) => setTermsAccepted(event.target.checked)}
                    aria-labelledby="terms-acceptance-label"
                    className="mt-0.5 h-5 w-5 flex-shrink-0 accent-emerald-600"
                  />
                  <span id="terms-acceptance-label">
                    I agree to the{' '}
                    <button type="button" onClick={() => setPolicyDialog('terms')} className="font-medium text-teal-700 underline underline-offset-2">Terms &amp; Conditions</button>,{' '}
                    <button type="button" onClick={() => setPolicyDialog('privacy')} className="font-medium text-teal-700 underline underline-offset-2">Privacy Policy</button>, and{' '}
                    <button type="button" onClick={() => setPolicyDialog('refund')} className="font-medium text-teal-700 underline underline-offset-2">Refund &amp; Cancellation Policy</button>.
                  </span>
                </div>
              </div>

              <button
                onClick={handleRegister}
                disabled={loading || !termsAccepted}
                className="btn-primary w-full flex items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? 'Creating account...' : 'Create Account'}
                {!loading && <Check className="w-4 h-4" />}
              </button>
            </>
          )}
        </div>

        <p className="text-center text-sm text-slate-500 mt-6">
          {isLogin ? "Don't have an account? " : 'Already have an account? '}
          <button
            onClick={switchMode}
            className="text-teal-600 font-semibold hover:underline"
          >
            {isLogin ? 'Sign up' : 'Sign in'}
          </button>
        </p>
      </div>

      {policyDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPolicyDialog(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="policy-dialog-title"
            className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="policy-dialog-title" className="font-heading text-lg font-bold text-slate-900">{policyTitles[policyDialog]}</h2>
              <button type="button" onClick={() => setPolicyDialog(null)} aria-label="Close policy" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            {policyDialog === 'terms' ? (
              <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-relaxed text-slate-700">
                <li><strong>Account Responsibility:</strong> Users must provide correct registration details and keep their login credentials secure. Users under 18 must have parental or guardian consent.</li>
                <li><strong>Payments &amp; Subscriptions:</strong> Users must follow the selected subscription plan, payment rules and refund policy. Paid features are available according to the purchased plan.</li>
                <li><strong>Educational Content:</strong> Study materials, assignments and mock tests are for educational purposes only. Copying, sharing or selling platform content without permission is prohibited.</li>
              </ol>
            ) : policyDialog === 'privacy' ? (
              <div className="mt-4 space-y-3 text-sm leading-relaxed text-slate-700">
                <p>Registration details are used to create and manage your account and provide the platform’s educational features. Account information is stored in the platform’s Supabase database.</p>
                <p>Keep your login credentials secure. For questions about your account information, contact the platform administrator.</p>
              </div>
            ) : (
              <div className="mt-4 space-y-3 text-sm leading-relaxed text-slate-700">
                <p>Paid features are available according to the subscription plan purchased. Payment, cancellation and refund requests are handled according to the applicable plan and payment rules.</p>
                <p>For help with a cancellation or refund request, contact the platform administrator with your account and payment details.</p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
