import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  Flame,
  History,
  Infinity as InfinityIcon,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Target,
  Timer,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  ensureAudioContext,
  playBeadClick,
  playGoalChime,
  playTempleBell,
  startKeepAliveAudio,
  stopKeepAliveAudio,
  triggerHaptic,
} from './utils/audio';

const STORAGE_KEY = 'naam_jap_studio_v1';
const RAPID_INTERVAL_MS = 100;
const MALA_RADIUS = 112;
const TIMER_RADIUS = 96;
const MALA_CIRCUMFERENCE = 2 * Math.PI * MALA_RADIUS;
const TIMER_CIRCUMFERENCE = 2 * Math.PI * TIMER_RADIUS;

const QUICK_TIMERS = [
  { label: '0s Rapid', h: 0, m: 0, s: 0 },
  { label: '1s', h: 0, m: 0, s: 1 },
  { label: '2s', h: 0, m: 0, s: 2 },
  { label: '5s', h: 0, m: 0, s: 5 },
  { label: '10s', h: 0, m: 0, s: 10 },
  { label: '30s', h: 0, m: 0, s: 30 },
  { label: '1m', h: 0, m: 1, s: 0 },
];

const QUICK_GOALS = [
  { label: 'None', value: 0 },
  { label: '108 (1 Mala)', value: 108 },
  { label: '540 (5 Malas)', value: 540 },
  { label: '1,008', value: 1008 },
];

const THEMES = [
  { id: 'saffron', label: 'Saffron', icon: Sun },
  { id: 'midnight', label: 'Midnight', icon: Sparkles },
  { id: 'amoled', label: 'AMOLED', icon: Moon },
];

function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getYesterdayDateString() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return getLocalDateString(d);
}

function loadSavedState() {
  const today = getLocalDateString();
  const defaults = {
    theme: 'midnight',
    mode: 'auto',
    mantra: 'Radha Radha',
    soundEnabled: true,
    vibrateEnabled: true,
    wakeLockEnabled: false,
    hours: 0,
    minutes: 0,
    seconds: 5,
    goal: 0,
    stopOnGoal: true,
    todayDate: today,
    todayJaps: 0,
    lifetimeJaps: 0,
    streak: 0,
    lastActiveDate: null,
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const merged = { ...defaults, ...parsed };

    // Roll over date if needed
    if (merged.todayDate !== today) {
      const yesterday = getYesterdayDateString();
      if (merged.lastActiveDate !== yesterday && merged.lastActiveDate !== today) {
        merged.streak = 0;
      }
      merged.todayDate = today;
      merged.todayJaps = 0;
    }
    return merged;
  } catch {
    return defaults;
  }
}

export default function App() {
  const initial = useMemo(() => loadSavedState(), []);

  // Preferences & Persistent Stats
  const [theme, setTheme] = useState(initial.theme);
  const [mode, setMode] = useState(initial.mode);
  const [mantra, setMantra] = useState(initial.mantra);
  const [soundEnabled, setSoundEnabled] = useState(initial.soundEnabled);
  const [vibrateEnabled, setVibrateEnabled] = useState(initial.vibrateEnabled);
  const [wakeLockEnabled, setWakeLockEnabled] = useState(initial.wakeLockEnabled);
  const [hours, setHours] = useState(initial.hours);
  const [minutes, setMinutes] = useState(initial.minutes);
  const [seconds, setSeconds] = useState(initial.seconds);
  const [goal, setGoal] = useState(initial.goal);
  const [stopOnGoal, setStopOnGoal] = useState(initial.stopOnGoal);

  const [todayDate, setTodayDate] = useState(initial.todayDate);
  const [todayJaps, setTodayJaps] = useState(initial.todayJaps);
  const [lifetimeJaps, setLifetimeJaps] = useState(initial.lifetimeJaps);
  const [streak, setStreak] = useState(initial.streak);
  const [lastActiveDate, setLastActiveDate] = useState(initial.lastActiveDate);

  // Runtime Counter State
  const [sessionCount, setSessionCount] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  const [remainingMs, setRemainingMs] = useState(() => {
    const ms = (initial.hours * 3600 + initial.minutes * 60 + initial.seconds) * 1000;
    return ms === 0 ? RAPID_INTERVAL_MS : ms;
  });
  const [pulseKey, setPulseKey] = useState(0);
  const [goalBanner, setGoalBanner] = useState('');
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [keepAliveActive, setKeepAliveActive] = useState(false);

  // Refs for accurate Web Worker + Date.now() delta loop
  const workerRef = useRef(null);
  const cycleEndTimeRef = useRef(0);
  const remainingMsRef = useRef(remainingMs);
  const isRunningRef = useRef(false);
  const sessionCountRef = useRef(0);
  const goalReachedRef = useRef(false);
  const wakeLockRef = useRef(null);

  const configRef = useRef({
    hours,
    minutes,
    seconds,
    goal,
    stopOnGoal,
    soundEnabled,
    vibrateEnabled,
  });

  useEffect(() => {
    configRef.current = { hours, minutes, seconds, goal, stopOnGoal, soundEnabled, vibrateEnabled };
  }, [hours, minutes, seconds, goal, stopOnGoal, soundEnabled, vibrateEnabled]);

  useEffect(() => {
    sessionCountRef.current = sessionCount;
  }, [sessionCount]);

  useEffect(() => {
    isRunningRef.current = isRunning;
  }, [isRunning]);

  // Apply theme attribute to <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Persist to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          theme,
          mode,
          mantra,
          soundEnabled,
          vibrateEnabled,
          wakeLockEnabled,
          hours,
          minutes,
          seconds,
          goal,
          stopOnGoal,
          todayDate,
          todayJaps,
          lifetimeJaps,
          streak,
          lastActiveDate,
        })
      );
    } catch {}
  }, [
    theme,
    mode,
    mantra,
    soundEnabled,
    vibrateEnabled,
    wakeLockEnabled,
    hours,
    minutes,
    seconds,
    goal,
    stopOnGoal,
    todayDate,
    todayJaps,
    lifetimeJaps,
    streak,
    lastActiveDate,
  ]);

  const configuredMs = useMemo(() => {
    const h = Math.max(0, Math.floor(Number(hours) || 0));
    const m = Math.max(0, Math.floor(Number(minutes) || 0));
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    return (h * 3600 + m * 60 + s) * 1000;
  }, [hours, minutes, seconds]);

  const isRapidMode = configuredMs === 0;
  const effectiveIntervalMs = isRapidMode ? RAPID_INTERVAL_MS : configuredMs;

  // Wake Lock management
  const requestWakeLock = useCallback(async () => {
    if (!('wakeLock' in navigator)) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener('release', () => {
        wakeLockRef.current = null;
        setWakeLockActive(false);
      });
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {}
      wakeLockRef.current = null;
      setWakeLockActive(false);
    }
  }, []);

  useEffect(() => {
    if (wakeLockEnabled) {
      requestWakeLock();
    } else {
      releaseWakeLock();
    }
  }, [wakeLockEnabled, requestWakeLock, releaseWakeLock]);

  const stopWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.postMessage('stop');
      workerRef.current.terminate();
      workerRef.current = null;
    }
  }, []);

  const pauseTimer = useCallback(() => {
    if (!isRunningRef.current) return;
    const rem = Math.max(0, cycleEndTimeRef.current - Date.now());
    remainingMsRef.current = rem;
    setRemainingMs(rem);
    isRunningRef.current = false;
    setIsRunning(false);
    stopWorker();
    stopKeepAliveAudio();
    setKeepAliveActive(false);
  }, [stopWorker]);

  const applyIncrements = useCallback(
    (count) => {
      if (count <= 0) return;

      const { goal: g, stopOnGoal: stopAtG, soundEnabled: snd, vibrateEnabled: vib } = configRef.current;
      const currentSession = sessionCountRef.current;

      let inc = count;
      let reachedGoalNow = false;

      if (g > 0 && stopAtG) {
        const left = Math.max(0, g - currentSession);
        if (left === 0) {
          pauseTimer();
          return;
        }
        if (inc >= left) {
          inc = left;
          reachedGoalNow = true;
        }
      } else if (g > 0 && !goalReachedRef.current) {
        if (currentSession < g && currentSession + inc >= g) {
          reachedGoalNow = true;
        }
      }

      const prevMalas = Math.floor(currentSession / 108);
      const nextSession = currentSession + inc;
      const nextMalas = Math.floor(nextSession / 108);

      sessionCountRef.current = nextSession;
      setSessionCount(nextSession);
      setPulseKey((k) => k + 1);

      const today = getLocalDateString();
      const yesterday = getYesterdayDateString();
      setTodayDate((prevDate) => {
        if (prevDate !== today) {
          setTodayJaps(inc);
          return today;
        }
        setTodayJaps((prev) => prev + inc);
        return prevDate;
      });
      setLifetimeJaps((prev) => prev + inc);
      setLastActiveDate((prevActive) => {
        if (prevActive !== today) {
          setStreak((prevStreak) => (prevActive === yesterday ? prevStreak + 1 : 1));
          return today;
        }
        return prevActive;
      });

      if (reachedGoalNow) {
        goalReachedRef.current = true;
        setGoalBanner(`Target goal of ${g.toLocaleString()} Japs completed!`);
        if (snd) playGoalChime();
        if (vib) triggerHaptic([80, 60, 80, 60, 140]);
        if (stopAtG) pauseTimer();
      } else if (nextMalas > prevMalas) {
        if (snd) playTempleBell();
        if (vib) triggerHaptic([70, 50, 110]);
      } else {
        if (snd) playBeadClick();
        if (vib) triggerHaptic(22);
      }
    },
    [pauseTimer]
  );

  const processTick = useCallback(() => {
    if (!isRunningRef.current) return;
    const now = Date.now();
    const { hours: h, minutes: m, seconds: s } = configRef.current;
    const cfgMs = (Math.max(0, h) * 3600 + Math.max(0, m) * 60 + Math.max(0, s)) * 1000;
    const intervalMs = cfgMs === 0 ? RAPID_INTERVAL_MS : cfgMs;

    if (now >= cycleEndTimeRef.current) {
      const overdue = now - cycleEndTimeRef.current;
      const completed = 1 + Math.floor(overdue / intervalMs);
      cycleEndTimeRef.current += completed * intervalMs;
      const rem = Math.max(0, cycleEndTimeRef.current - now);
      remainingMsRef.current = rem;
      setRemainingMs(rem);
      applyIncrements(completed);
    } else {
      const rem = cycleEndTimeRef.current - now;
      remainingMsRef.current = rem;
      setRemainingMs(rem);
    }
  }, [applyIncrements]);

  const startTimer = useCallback(() => {
    if (mode !== 'auto') return;
    if (goal > 0 && stopOnGoal && sessionCountRef.current >= goal) {
      setGoalBanner(`Goal of ${goal.toLocaleString()} already reached. Reset or increase goal.`);
      return;
    }

    ensureAudioContext();
    setKeepAliveActive(startKeepAliveAudio());

    const intervalMs = effectiveIntervalMs;
    let rem = remainingMsRef.current;
    if (rem <= 0 || rem > intervalMs) rem = intervalMs;

    remainingMsRef.current = rem;
    setRemainingMs(rem);
    cycleEndTimeRef.current = Date.now() + rem;
    isRunningRef.current = true;
    setIsRunning(true);

    stopWorker();
    const w = new Worker(new URL('./workers/timerWorker.js', import.meta.url), { type: 'module' });
    w.onmessage = () => processTick();
    w.postMessage('start');
    workerRef.current = w;
  }, [effectiveIntervalMs, goal, mode, processTick, stopOnGoal, stopWorker]);

  const resetSession = useCallback(() => {
    pauseTimer();
    sessionCountRef.current = 0;
    goalReachedRef.current = false;
    setSessionCount(0);
    setGoalBanner('');
    remainingMsRef.current = effectiveIntervalMs;
    setRemainingMs(effectiveIntervalMs);
  }, [effectiveIntervalMs, pauseTimer]);

  // Re-sync visibility & cleanup on unmount
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (wakeLockEnabled) requestWakeLock();
        if (isRunningRef.current) processTick();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stopWorker();
      stopKeepAliveAudio();
    };
  }, [processTick, requestWakeLock, stopWorker, wakeLockEnabled]);

  // Update remainingMs when H/M/S inputs change
  const updateTimerValues = (nextH, nextM, nextS) => {
    const h = Math.max(0, Math.floor(Number(nextH) || 0));
    const m = Math.max(0, Math.floor(Number(nextM) || 0));
    const s = Math.max(0, Math.floor(Number(nextS) || 0));
    setHours(h);
    setMinutes(m);
    setSeconds(s);

    const nextMs = (h * 3600 + m * 60 + s) * 1000;
    const eff = nextMs === 0 ? RAPID_INTERVAL_MS : nextMs;
    remainingMsRef.current = eff;
    setRemainingMs(eff);
    if (isRunningRef.current) {
      cycleEndTimeRef.current = Date.now() + eff;
    }
  };

  // Manual Tap + Spacebar
  const handleManualTap = useCallback(() => {
    if (mode !== 'manual') return;
    ensureAudioContext();
    applyIncrements(1);
  }, [applyIncrements, mode]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.code !== 'Space') return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
      if (mode === 'manual') {
        e.preventDefault();
        handleManualTap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleManualTap, mode]);

  // Derived Mala & Countdown Display
  const completedMalas = Math.floor(sessionCount / 108);
  const currentBead = sessionCount > 0 && sessionCount % 108 === 0 ? 108 : sessionCount % 108;
  const malaOffset = MALA_CIRCUMFERENCE * (1 - currentBead / 108);

  const timerProgress = isRapidMode
    ? 0
    : Math.min(1, Math.max(0, 1 - remainingMs / effectiveIntervalMs));
  const timerOffset = TIMER_CIRCUMFERENCE * timerProgress;

  const formattedCountdown = useMemo(() => {
    if (isRapidMode) return 'RAPID 0.1s';
    const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }, [isRapidMode, remainingMs]);

  return (
    <div className="relative min-h-screen overflow-x-hidden">
      {/* Ambient Aura */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background: `radial-gradient(circle at 18% 12%, var(--aura-1), transparent 48%), radial-gradient(circle at 82% 85%, var(--aura-2), transparent 48%)`,
        }}
      />

      <div className="mx-auto flex max-w-6xl flex-col gap-3.5 px-3 py-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:gap-5 sm:px-6 sm:py-6">
        {/* Top Bar */}
        <header className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div
              className="font-display flex h-9 w-9 items-center justify-center rounded-xl border text-xl font-bold shadow-sm sm:h-11 sm:w-11 sm:rounded-2xl sm:text-2xl"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--border-glow)',
                color: 'var(--accent)',
              }}
            >
              ॐ
            </div>
            <div>
              <h1 className="font-display text-xl font-bold leading-none tracking-wide sm:text-2xl">
                Naam Jap Studio
              </h1>
              <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium sm:mt-1 sm:gap-1.5 sm:text-xs" style={{ color: 'var(--text-secondary)' }}>
                <ShieldCheck className="h-3 w-3 sm:h-3.5 sm:w-3.5" style={{ color: 'var(--accent)' }} />
                <span className="hidden xs:inline sm:inline">Background Worker + Keep-Alive</span>
                <span className="xs:hidden sm:hidden">Background Ready</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Hardware & Audio Toggles */}
            <button
              type="button"
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) ensureAudioContext();
              }}
              className="flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition"
              style={{
                backgroundColor: soundEnabled ? 'var(--accent-soft)' : 'var(--bg-card)',
                borderColor: soundEnabled ? 'var(--border-glow)' : 'var(--border)',
                color: soundEnabled ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              title="Toggle Sound"
            >
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Sound</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !vibrateEnabled;
                setVibrateEnabled(next);
                if (next) triggerHaptic(20);
              }}
              className="flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition"
              style={{
                backgroundColor: vibrateEnabled ? 'var(--accent-soft)' : 'var(--bg-card)',
                borderColor: vibrateEnabled ? 'var(--border-glow)' : 'var(--border)',
                color: vibrateEnabled ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              title="Toggle Haptic Vibration"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Haptic</span>
            </button>

            <button
              type="button"
              onClick={() => setWakeLockEnabled((v) => !v)}
              className="flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition"
              style={{
                backgroundColor: wakeLockEnabled ? 'var(--accent-soft)' : 'var(--bg-card)',
                borderColor: wakeLockEnabled ? 'var(--border-glow)' : 'var(--border)',
                color: wakeLockEnabled ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              title="Keep Screen Awake (Wake Lock API)"
            >
              <Zap className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{wakeLockActive ? 'Awake On' : 'Awake'}</span>
            </button>

            {/* Theme Switcher */}
            <div
              className="flex items-center rounded-full border p-1"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
              role="radiogroup"
              aria-label="Theme Switcher"
            >
              {THEMES.map((t) => {
                const Icon = t.icon;
                const active = theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTheme(t.id)}
                    className="flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition"
                    style={{
                      backgroundColor: active ? 'var(--bg-card)' : 'transparent',
                      color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    <Icon className="h-3 w-3" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </header>

        {/* Main Workspace Grid */}
        <main className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Sanctuary Card (7 cols) */}
          <section className="flex flex-col gap-4 lg:col-span-7">
            {/* Mode Switcher + Mantra Input */}
            <div className="flex flex-wrap items-center gap-3">
              <div
                className="flex rounded-xl border p-1"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
              >
                <button
                  type="button"
                  onClick={() => setMode('auto')}
                  className="cursor-pointer rounded-lg px-3.5 py-2 text-xs font-semibold transition sm:text-sm"
                  style={{
                    backgroundColor: mode === 'auto' ? 'var(--bg-card)' : 'transparent',
                    color: mode === 'auto' ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  Auto-Timer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pauseTimer();
                    setMode('manual');
                  }}
                  className="cursor-pointer rounded-lg px-3.5 py-2 text-xs font-semibold transition sm:text-sm"
                  style={{
                    backgroundColor: mode === 'manual' ? 'var(--bg-card)' : 'transparent',
                    color: mode === 'manual' ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  Manual Tap
                </button>
              </div>

              <input
                type="text"
                value={mantra}
                maxLength={60}
                onChange={(e) => setMantra(e.target.value)}
                placeholder="Enter Sacred Name or Mantra (e.g. Radha Radha)"
                className="min-w-[180px] flex-1 rounded-xl border px-3.5 py-2.5 text-base font-medium outline-none transition sm:px-4 sm:text-sm"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {/* Interactive Counter Sanctuary */}
            <div
              onClick={(e) => {
                if (e.target.closest('button')) return;
                handleManualTap();
              }}
              className={`relative flex flex-col items-center gap-3.5 rounded-3xl border p-4 backdrop-blur-xl transition sm:gap-5 sm:p-8 ${
                mode === 'manual' ? 'cursor-pointer select-none active:scale-[0.99]' : ''
              }`}
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: isRunning ? 'var(--border-glow)' : 'var(--border)',
                boxShadow: isRunning ? '0 0 42px -12px var(--glow)' : 'none',
              }}
            >
              {/* Mantra Display & Live Telemetry Pill */}
              <div className="flex flex-col items-center gap-2 text-center">
                <p
                  key={pulseKey}
                  className={`font-display text-3xl font-bold tracking-wide sm:text-4xl ${
                    pulseKey > 0 ? 'animate-mantra-pulse' : ''
                  }`}
                  style={{ color: 'var(--text-primary)' }}
                >
                  {mantra.trim() || 'Radha Radha'}
                </p>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-[11px] font-semibold uppercase tracking-wider"
                    style={{
                      backgroundColor: isRunning ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                      borderColor: isRunning ? 'var(--border-glow)' : 'var(--border)',
                      color: isRunning ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    <Activity className={`h-3 w-3 ${isRunning ? 'animate-pulse' : ''}`} />
                    {mode === 'manual'
                      ? 'Manual Tap Mode'
                      : isRunning
                        ? isRapidMode
                          ? 'Rapid Engine Active'
                          : 'Background Timer Active'
                        : sessionCount > 0
                          ? 'Paused'
                          : 'Ready'}
                  </span>

                  {isRunning && keepAliveActive && (
                    <span
                      className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      Audio Keep-Alive
                    </span>
                  )}
                </div>
              </div>

              {/* Dual Orbital SVG Ring */}
              <div className="relative flex h-52 w-52 items-center justify-center sm:h-64 sm:w-64">
                <svg className="h-full w-full -rotate-90" viewBox="0 0 260 260" aria-hidden="true">
                  <defs>
                    <linearGradient id="malaGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="var(--accent)" />
                      <stop offset="100%" stopColor="var(--accent-2)" />
                    </linearGradient>
                  </defs>
                  {/* 108-Bead Mala Track & Progress */}
                  <circle
                    cx="130"
                    cy="130"
                    r={MALA_RADIUS}
                    fill="none"
                    stroke="var(--ring-track)"
                    strokeWidth="10"
                  />
                  <circle
                    cx="130"
                    cy="130"
                    r={MALA_RADIUS}
                    fill="none"
                    stroke="url(#malaGrad)"
                    strokeWidth="10"
                    strokeLinecap="round"
                    strokeDasharray={MALA_CIRCUMFERENCE}
                    strokeDashoffset={malaOffset}
                    style={{ transition: 'stroke-dashoffset 0.35s cubic-bezier(0.22, 1, 0.36, 1)' }}
                  />
                  {/* Inner Countdown Ring */}
                  {mode === 'auto' && (
                    <>
                      <circle
                        cx="130"
                        cy="130"
                        r={TIMER_RADIUS}
                        fill="none"
                        stroke="var(--ring-track)"
                        strokeWidth="4"
                      />
                      <circle
                        cx="130"
                        cy="130"
                        r={TIMER_RADIUS}
                        fill="none"
                        stroke="var(--accent-2)"
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeDasharray={TIMER_CIRCUMFERENCE}
                        strokeDashoffset={timerOffset}
                        style={{ transition: 'stroke-dashoffset 0.08s linear' }}
                      />
                    </>
                  )}
                </svg>

                {/* Center Readout */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="font-mono-num text-4xl font-bold tracking-tight sm:text-5xl">
                    {sessionCount.toLocaleString()}
                  </span>
                  <div
                    className="mt-2 flex items-center gap-1.5 text-xs font-semibold"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <span>{currentBead} / 108</span>
                    <span>•</span>
                    <span>
                      {completedMalas} {completedMalas === 1 ? 'Mala' : 'Malas'}
                    </span>
                  </div>
                  {mode === 'auto' && (
                    <span
                      className="font-mono-num mt-2 rounded-full px-3 py-0.5 text-xs font-semibold"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        color: 'var(--accent)',
                      }}
                    >
                      {formattedCountdown}
                    </span>
                  )}
                </div>
              </div>

              {/* Linear Countdown Bar */}
              {mode === 'auto' && (
                <div
                  className="h-1.5 w-full max-w-xs overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--ring-track)' }}
                >
                  <div
                    className="h-full rounded-full transition-[width] duration-75"
                    style={{
                      width: isRapidMode
                        ? isRunning
                          ? '100%'
                          : '0%'
                        : `${(1 - timerProgress) * 100}%`,
                      background: 'linear-gradient(90deg, var(--accent), var(--accent-2))',
                    }}
                  />
                </div>
              )}

              {mode === 'manual' && (
                <p className="text-center text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Tap anywhere on this card or press{' '}
                  <kbd
                    className="rounded border px-1.5 py-0.5 font-mono text-[11px]"
                    style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
                  >
                    Space
                  </kbd>{' '}
                  to count +1
                </p>
              )}

              {goalBanner && (
                <div
                  className="rounded-xl border px-4 py-2 text-center text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    borderColor: 'var(--border-glow)',
                    color: 'var(--accent)',
                  }}
                >
                  {goalBanner}
                </div>
              )}

              {/* Primary Start / Pause / Reset */}
              <div className="flex w-full max-w-xs gap-2.5 sm:gap-3">
                {mode === 'auto' && (
                  <button
                    type="button"
                    onClick={() => (isRunning ? pauseTimer() : startTimer())}
                    className="flex min-h-[48px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-bold text-white shadow-lg transition hover:opacity-95 active:scale-[0.98]"
                    style={{
                      backgroundColor: 'var(--accent)',
                      boxShadow: '0 8px 24px -6px var(--glow)',
                    }}
                  >
                    {isRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    <span>
                      {isRunning
                        ? 'Pause'
                        : sessionCount > 0 && remainingMs < effectiveIntervalMs
                          ? 'Resume'
                          : 'Start'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={resetSession}
                  className="flex min-h-[48px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl border px-5 py-3 text-sm font-bold transition hover:opacity-90 active:scale-[0.98]"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    borderColor: 'var(--border)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          </section>

          {/* Right Configuration & Stats (5 cols) */}
          <aside className="flex flex-col gap-4 lg:col-span-5">
            {/* Custom Timer Card */}
            <section
              className={`rounded-3xl border p-5 backdrop-blur-xl transition ${
                mode === 'manual' ? 'pointer-events-none opacity-50' : ''
              }`}
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold">
                  <Timer className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                  Custom Jap Timer
                </h2>
                <span
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                  style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                >
                  {isRapidMode ? '0s Rapid (100ms)' : 'Unrestricted H:M:S'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { label: 'Hours', val: hours, onChange: (v) => updateTimerValues(v, minutes, seconds) },
                  { label: 'Minutes', val: minutes, onChange: (v) => updateTimerValues(hours, v, seconds) },
                  { label: 'Seconds', val: seconds, onChange: (v) => updateTimerValues(hours, minutes, v) },
                ].map((field) => (
                  <div key={field.label} className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                      {field.label}
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      step="1"
                      value={field.val}
                      onChange={(e) => field.onChange(e.target.value)}
                      className="font-mono-num w-full rounded-xl border py-2.5 text-center text-base font-bold outline-none transition"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {QUICK_TIMERS.map((chip) => {
                  const active = chip.h === hours && chip.m === minutes && chip.s === seconds;
                  return (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => updateTimerValues(chip.h, chip.m, chip.s)}
                      className="cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        borderColor: active ? 'var(--border-glow)' : 'var(--border)',
                        color: active ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Target Goal Card */}
            <section
              className="rounded-3xl border p-5 backdrop-blur-xl"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold">
                  <Target className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                  Target Goal
                </h2>
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={stopOnGoal}
                    onChange={(e) => setStopOnGoal(e.target.checked)}
                    className="h-4 w-4 cursor-pointer accent-[var(--accent)]"
                  />
                  Stop at goal
                </label>
              </div>

              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                value={goal > 0 ? goal : ''}
                placeholder="No limit (0)"
                onChange={(e) => {
                  const val = Math.max(0, Math.floor(Number(e.target.value) || 0));
                  setGoal(val);
                  goalReachedRef.current = val > 0 && sessionCount >= val;
                  if (!goalReachedRef.current) setGoalBanner('');
                }}
                className="font-mono-num w-full rounded-xl border px-3.5 py-2.5 text-base font-bold outline-none sm:text-sm"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              />

              <div className="mt-3 flex flex-wrap gap-1.5">
                {QUICK_GOALS.map((gChip) => {
                  const active = goal === gChip.value;
                  return (
                    <button
                      key={gChip.label}
                      type="button"
                      onClick={() => {
                        setGoal(gChip.value);
                        goalReachedRef.current = gChip.value > 0 && sessionCount >= gChip.value;
                        if (!goalReachedRef.current) setGoalBanner('');
                      }}
                      className="cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-subtle)',
                        borderColor: active ? 'var(--border-glow)' : 'var(--border)',
                        color: active ? 'var(--accent)' : 'var(--text-secondary)',
                      }}
                    >
                      {gChip.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Sadhana Persistent Stats */}
            <section
              className="rounded-3xl border p-5 backdrop-blur-xl"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border)' }}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold">
                  <History className="h-4 w-4" style={{ color: 'var(--accent)' }} />
                  Sadhana Telemetry
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    if (!window.confirm('Clear all saved Sadhana stats?')) return;
                    setTodayJaps(0);
                    setLifetimeJaps(0);
                    setStreak(0);
                    setLastActiveDate(null);
                  }}
                  className="flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition hover:opacity-80"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { label: "Today's Japs", value: todayJaps.toLocaleString(), icon: Sparkles },
                  { label: 'Lifetime Japs', value: lifetimeJaps.toLocaleString(), icon: InfinityIcon },
                  { label: 'Total Malas', value: Math.floor(lifetimeJaps / 108).toLocaleString(), icon: Award },
                  { label: 'Daily Streak', value: `${streak}d`, icon: Flame },
                ].map((stat) => {
                  const Icon = stat.icon;
                  return (
                    <div
                      key={stat.label}
                      className="flex flex-col gap-1 rounded-2xl border p-3"
                      style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border)' }}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
                          {stat.label}
                        </span>
                        <Icon className="h-3.5 w-3.5" style={{ color: 'var(--accent)' }} />
                      </div>
                      <span className="font-mono-num text-xl font-bold">{stat.value}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          </aside>
        </main>
      </div>
    </div>
  );
}
