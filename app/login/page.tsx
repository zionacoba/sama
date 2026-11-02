"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { supabaseBrowser as supabase } from "@/lib/supabase-browser";

function getSafeRedirect(redirectTo: string | null) {
  if (!redirectTo || !redirectTo.startsWith("/") || redirectTo.startsWith("//")) {
    return "/";
  }
  return redirectTo;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const authError = searchParams.get("error") === "auth";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showResend, setShowResend] = useState(false);
  const [resendState, setResendState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [mode, setMode] = useState<"password" | "code">("password");
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");

  const rawRedirectTo = searchParams.get("redirectTo");
  const redirectTo = getSafeRedirect(rawRedirectTo);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) router.replace(redirectTo);
    });
  }, [router, redirectTo]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setShowResend(false);
    setResendState("idle");
    setLoading(true);

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    setLoading(false);

    if (signInError) {
      const message = (signInError.message ?? "").toLowerCase();
      if (message.includes("invalid login credentials")) {
        // Keep this generic on purpose: do not reveal which field was wrong.
        setError("The email or password is incorrect. Please try again.");
      } else if (message.includes("not confirmed")) {
        setError("Your email address hasn't been confirmed yet. Please check your inbox for the confirmation link.");
        setShowResend(true);
      } else {
        setError("Something went wrong signing in. Please try again.");
      }
      return;
    }

    router.push(redirectTo);
    router.refresh();
  }

  async function handleResend() {
    if (!email) return;
    setResendState("sending");
    const { error: resendError } = await supabase.auth.resend({ type: "signup", email });
    setResendState(resendError ? "error" : "sent");
  }

  // Sign in with an emailed code. Never creates an account; the message stays the
  // same whether or not the email has one, like the password error above.
  async function handleSendCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { error: otpError } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false },
    });
    setLoading(false);
    if (otpError && otpError.status === 429) {
      setError("Too many codes requested. Please wait a minute and try again.");
      return;
    }
    setCode("");
    setCodeSent(true);
  }

  async function handleVerifyCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const token = code.replace(/\D/g, "");
    if (token.length < 6) {
      setError("Enter the code from your email.");
      return;
    }
    setError(null);
    setLoading(true);
    const { error: verifyError } = await supabase.auth.verifyOtp({ email: email.trim(), token, type: "email" });
    setLoading(false);
    if (verifyError) {
      setError("That code didn't work. Check it, or send a new one.");
      return;
    }
    router.push(redirectTo);
    router.refresh();
  }

  function switchMode(next: "password" | "code") {
    setMode(next);
    setError(null);
    setShowResend(false);
    setCodeSent(false);
    setCode("");
  }

  return (
    <div className="flex min-h-screen flex-col bg-stone-50 font-sans text-stone-900">
      <header className="border-b border-stone-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5">
          <Link
            href="/"
            className="flex items-center gap-2 text-lg font-bold tracking-tight text-trailhead"
          >
            <img src="/sama-mark.svg" alt="Sama" className="h-7 w-auto" /> Sama
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12 sm:py-16">
        <div className="w-full max-w-md">
          <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
            <h1 className="text-2xl font-bold tracking-tight text-stone-900">
              Welcome back
            </h1>
            <p className="mt-1 text-sm text-stone-600">
              Sign in to book trips and manage your adventures.
            </p>

            {mode === "code" ? (
              <form onSubmit={codeSent ? handleVerifyCode : handleSendCode} className="mt-8 space-y-5">
                {error && (
                  <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                    {error}
                  </p>
                )}
                {codeSent ? (
                  <>
                    <p className="text-sm text-stone-600">
                      If <span className="font-semibold text-stone-900">{email.trim()}</span> has a Sama account, we sent it a sign-in code. It works for 1 hour.
                    </p>
                    <div>
                      <label htmlFor="login-code" className="block text-sm font-medium text-stone-700">
                        Code
                      </label>
                      <input
                        id="login-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={10}
                        required
                        value={code}
                        onChange={(e) => { setCode(e.target.value.replace(/\D/g, "")); setError(null); }}
                        className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-900 shadow-sm outline-none ring-trailhead/30 placeholder:text-stone-400 focus:border-trailhead focus:ring-2 text-center text-lg tracking-widest"
                      />
                    </div>
                    <button type="submit" disabled={loading} className="w-full rounded-xl bg-trailhead px-5 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-trailhead-dark disabled:cursor-not-allowed disabled:opacity-60">
                      {loading ? "Signing in…" : "Sign in"}
                    </button>
                    <p className="text-center text-sm text-stone-500">
                      <button
                        type="button"
                        onClick={() => { setCodeSent(false); setCode(""); setError(null); }}
                        className="underline-offset-4 hover:text-trailhead hover:underline"
                      >
                        Send a new code or change email
                      </button>
                    </p>
                  </>
                ) : (
                  <>
                    <div>
                      <label htmlFor="login-code-email" className="block text-sm font-medium text-stone-700">
                        Email
                      </label>
                      <input
                        id="login-code-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-900 shadow-sm outline-none ring-trailhead/30 placeholder:text-stone-400 focus:border-trailhead focus:ring-2"
                        placeholder="you@example.com"
                      />
                    </div>
                    <button type="submit" disabled={loading} className="w-full rounded-xl bg-trailhead px-5 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-trailhead-dark disabled:cursor-not-allowed disabled:opacity-60">
                      {loading ? "Sending…" : "Send code"}
                    </button>
                  </>
                )}
                <p className="text-center text-sm text-stone-500">
                  <button
                    type="button"
                    onClick={() => switchMode("password")}
                    className="underline-offset-4 hover:text-trailhead hover:underline"
                  >
                    Use password instead
                  </button>
                </p>
              </form>
            ) : (
            <form onSubmit={handleSubmit} className="mt-8 space-y-5">
              {authError && (
                <p
                  role="alert"
                  className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
                >
                  Your link has expired or is invalid. Please try again.
                </p>
              )}
              {error && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  <p>{error}</p>
                  {showResend && (
                    <p className="mt-2">
                      {resendState === "sent" ? (
                        <span className="font-medium text-red-900">Confirmation email sent. Please check your inbox.</span>
                      ) : (
                        <button
                          type="button"
                          onClick={handleResend}
                          disabled={resendState === "sending"}
                          className="font-semibold text-red-900 underline underline-offset-2 hover:text-red-950 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {resendState === "sending" ? "Sending…" : "Resend confirmation email"}
                        </button>
                      )}
                      {resendState === "error" && (
                        <span className="mt-1 block text-xs text-red-700">
                          We couldn&apos;t resend it just now. Please try again in a moment.
                        </span>
                      )}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="email"
                  className="block text-sm font-medium text-stone-700"
                >
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  name="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-900 shadow-sm outline-none ring-trailhead/30 placeholder:text-stone-400 focus:border-trailhead focus:ring-2"
                  placeholder="you@example.com"
                />
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="block text-sm font-medium text-stone-700"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    name="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-stone-200 bg-white px-4 py-3 pr-10 text-sm text-stone-900 shadow-sm outline-none ring-trailhead/30 placeholder:text-stone-400 focus:border-trailhead focus:ring-2"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center rounded-lg px-3 text-stone-400 hover:text-stone-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-trailhead"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-trailhead px-5 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-trailhead-dark disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? "Signing in…" : "Sign in"}
              </button>

              <p className="text-center text-sm text-stone-500">
                <Link href="/forgot-password" className="underline-offset-4 hover:text-trailhead hover:underline">
                  Forgot password?
                </Link>
                {" · "}
                <button
                  type="button"
                  onClick={() => switchMode("code")}
                  className="underline-offset-4 hover:text-trailhead hover:underline"
                >
                  Email me a sign-in code instead
                </button>
              </p>
            </form>
            )}

            <p className="mt-6 text-center text-sm text-stone-600">
              Don&apos;t have an account?{" "}
              <Link
                href={`/signup${redirectTo !== "/" ? `?redirectTo=${encodeURIComponent(redirectTo)}` : ""}`}
                className="font-semibold text-trailhead underline-offset-4 hover:underline"
              >
                Sign up
              </Link>
            </p>
          </div>
        </div>
      </main>

      <footer className="border-t border-stone-200 bg-white px-4 py-6 text-center text-sm text-stone-500">
        © {new Date().getFullYear()} Sama.
        {" · "}
        <Link href="/terms" className="underline-offset-4 hover:text-trailhead hover:underline">
          Terms of Service
        </Link>
        {" · "}
        <Link href="/privacy" className="underline-offset-4 hover:text-trailhead hover:underline">
          Privacy Policy
        </Link>
        {" · "}
        <a href="mailto:hello@sama.com.ph" className="underline-offset-4 hover:text-trailhead hover:underline">
          Contact
        </a>
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
