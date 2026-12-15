"use client";
import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { useEffect, useState, useCallback, useRef } from "react";

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyAO8YIGatrM_OsiDYKOpObnCDyz5cbssm4",
  authDomain: "edugrade-42851.firebaseapp.com",
  projectId: "edugrade-42851",
  storageBucket: "edugrade-42851.firebasestorage.app",
  messagingSenderId: "966927749579",
  appId: "1:966927749579:web:1b3aa2aa1746d3b2548057",
  measurementId: "G-LMCWHSE517"
};

const ADMIN_EMAIL = "mustafaroshid@gmail.com";

const DEFAULT_GRADING = [
  { min:80, gp:5, grade:"A+" }, { min:70, gp:4, grade:"A" },
  { min:60, gp:3.5, grade:"A-" }, { min:50, gp:3, grade:"B" },
  { min:40, gp:2, grade:"C" }, { min:33, gp:1, grade:"D" }, { min:0, gp:0, grade:"F" },
];
const makeGetGP = (scale) => (m) => {
  for (const r of [...(scale||DEFAULT_GRADING)].sort((a,b)=>b.min-a.min)) if (m>=r.min) return r.gp;
  return 0;
};
const makeGetGrade = (scale) => (g) => {
  for (const r of [...(scale||DEFAULT_GRADING)].sort((a,b)=>b.gp-a.gp)) if (g>=r.gp) return r.grade;
  return "F";
};
const getGP    = makeGetGP(null);
const getGrade = makeGetGrade(null);
// Keeps a typed mark between 0 and max (returns a string for the input box).
const clampMark = (v, max) => {
  if (v === "" || v == null) return "";
  const n = Number(v);
  if (Number.isNaN(n)) return "";
  if (n < 0) return "0";
  if (n > Number(max)) return String(max);
  return v;
};
const gradeColor = (g) =>
  g === "A+" ? "#0ea5e9" : g === "A" ? "#0284c7" : g === "A-" ? "#0369a1"
  : g === "B" ? "#6366f1" : g === "C" ? "#f59e0b" : g === "D" ? "#fb923c" : "#ef4444";

const rollCompare = (a, b) =>
  String(a.roll).localeCompare(String(b.roll), undefined, { numeric: true });

// GPA ↓, total ↓, manual tieOrder ↑ (if set), then roll ↑ (lower roll = better merit)
const meritCompare = (a, b) =>
  (b.gpa - a.gpa) || (b.total - a.total) ||
  ((a.tieOrder ?? 1e9) - (b.tieOrder ?? 1e9)) || rollCompare(a, b);

const sortByMerit = (students) => [...students].sort(meritCompare);

// Groups of students sharing the exact same GPA and total (the ones a tie-break applies to)
const getTieGroups = (students) => {
  const map = {};
  students.forEach(s => { const k = `${s.gpa}|${Math.round(s.total)}`; (map[k] = map[k] || []).push(s); });
  return Object.values(map)
    .filter(g => g.length > 1)
    .map(g => g.sort(meritCompare))
    .sort((a, b) => meritCompare(a[0], b[0]));
};

const getMeritRank = (students) =>
  sortByMerit(students)
    .reduce((acc, s, i) => { acc[String(s.roll)] = i + 1; return acc; }, {});

const greetNow = () => { const h = new Date().getHours(); return h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : h < 21 ? "Good evening" : "Good night"; };
const todayLabel = () => { try { return new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }); } catch { return ""; } };

// ─── Browser-history state (keeps Next.js internals, adds our screen) ────────
const mkHistState = (p, root) => {
  const base = { ...((typeof window !== "undefined" && window.history.state) || {}) };
  delete base.root;
  return { ...base, edu: 1, page: p, ...(root ? { root: true } : {}) };
};

// ─── Theme options ───────────────────────────────────────────────────────────
const ACCENTS = {
  sky:     { label: "Sky",     s: "#0ea5e9", s2: "#38bdf8", s3: "#0284c7", s4: "#075985" },
  indigo:  { label: "Indigo",  s: "#6366f1", s2: "#818cf8", s3: "#4f46e5", s4: "#3730a3" },
  emerald: { label: "Emerald", s: "#10b981", s2: "#34d399", s3: "#059669", s4: "#065f46" },
  rose:    { label: "Rose",    s: "#f43f5e", s2: "#fb7185", s3: "#e11d48", s4: "#9f1239" },
  amber:   { label: "Amber",   s: "#f59e0b", s2: "#fbbf24", s3: "#d97706", s4: "#92400e" },
};
const TEXT_SCALES = { normal: 1, large: 1.1, xl: 1.2 };
const GRADE_ORDER = ["A+", "A", "A-", "B", "C", "D", "F"];
const gradeKeysOf = (dist) => [...GRADE_ORDER.filter(g => dist[g]), ...Object.keys(dist).filter(g => !GRADE_ORDER.includes(g) && dist[g])];

// ─── CSS ─────────────────────────────────────────────────────────────────────
const GlobalStyle = ({ dark, accent = "sky", textScale = 1 }) => {
  const A = ACCENTS[accent] || ACCENTS.sky;
  const css = `
    @import url('https://fonts.googleapis.com/css2?family=Sora:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap');
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    :root {
      --bg:       ${dark ? "#060d19" : "#f0f4f9"};
      --surface:  ${dark ? "#0d1626" : "#ffffff"};
      --surface2: ${dark ? "#111e30" : "#f5f8fc"};
      --surface3: ${dark ? "#172338" : "#eaeff6"};
      --border:   ${dark ? "#1e2f47" : "#dde4ef"};
      --text:     ${dark ? "#e2e8f5" : "#0b1729"};
      --text2:    ${dark ? "#8197b9" : "#5a6e88"};
      --text3:    ${dark ? "#5d78a0" : "#8396ae"};
      --sky:      ${A.s};
      --sky2:     ${A.s2};
      --sky3:     ${A.s3};
      --sky4:     ${A.s4};
      --indigo:   #6366f1;
      --green:    #10b981;
      --red:      #ef4444;
      --yellow:   #f59e0b;
      --amber:    #f97316;
      --glow:     color-mix(in srgb, ${A.s} ${dark ? 15 : 10}%, transparent);
      --shadow-card: ${dark ? "0 1px 2px rgba(0,0,0,0.35)" : "0 1px 2px rgba(16,24,40,0.06)"};
      --font-sans: 'Sora', sans-serif;
      --font-mono: 'JetBrains Mono', monospace;
    }
    body {
      background: var(--bg); color: var(--text);
      font-family: var(--font-sans); min-height: 100vh;
      transition: background 0.4s, color 0.4s;
      -webkit-font-smoothing: antialiased;
    }
    ::-webkit-scrollbar { width: 4px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: var(--border); border-radius: 4px; }

    input[type="text"], input[type="number"], input[type="email"], input[type="password"], input:not([type]) {
      width: 100%; padding: 11px 14px; border-radius: 10px;
      border: 1px solid var(--border); background: var(--surface2);
      color: var(--text); font-family: var(--font-sans); font-size: 13.5px;
      font-weight: 400; outline: none; transition: border-color 0.2s, box-shadow 0.2s, background 0.2s;
    }
    input:focus {
      border-color: var(--sky);
      background: var(--surface);
      box-shadow: 0 0 0 3px var(--glow);
    }
    input::placeholder { color: var(--text3); }
    @media (max-width: 640px) {
      input[type="text"], input[type="number"], input[type="email"], input[type="password"], input:not([type]) { font-size: 16px; min-height: 44px; }
    }
    button { cursor: pointer; font-family: var(--font-sans); }
    table { width: 100%; border-collapse: collapse; }
    th {
      background: var(--surface2); color: var(--text2);
      font-size: 10px; font-weight: 700; letter-spacing: 0.08em;
      text-transform: uppercase; padding: 10px 14px; text-align: left;
      white-space: nowrap; border-bottom: 1px solid var(--border);
    }
    td { padding: 11px 14px; border-bottom: 1px solid var(--border); font-size: 13px; }
    tr:last-child td { border-bottom: none; }
    tr:hover td { background: color-mix(in srgb, var(--sky) 4%, transparent); }

    @keyframes up { from { opacity:0; transform:translateY(18px); } to { opacity:1; transform:translateY(0); } }
    @keyframes spTile { from { opacity: 0; transform: scale(.92); } to { opacity: 1; transform: none; } }
    @keyframes spRing { from { stroke-dasharray: 0 131.9; } to { stroke-dasharray: 105.5 131.9; } }
    @keyframes spCap { from { opacity: 0; transform: translateY(-5px); } to { opacity: 1; transform: none; } }
    @keyframes spWord { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
    .sp-tile { animation: spTile .35s cubic-bezier(.2,.8,.2,1) both; }
    .sp-ring { animation: spRing .8s .2s cubic-bezier(.3,.7,.2,1) both; }
    .sp-cap { animation: spCap .45s .6s cubic-bezier(.2,.8,.2,1) both; }
    .sp-word { animation: spWord .45s .75s cubic-bezier(.2,.8,.2,1) both; }
    @media (prefers-reduced-motion: reduce) { .sp-tile, .sp-ring, .sp-cap, .sp-word { animation: none !important; stroke-dasharray: 105.5 131.9; } }
    @keyframes splashFade { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
    @keyframes splashOut { from{opacity:1} to{opacity:0} }
    @keyframes toastPop { 0%{opacity:0;transform:translateX(-50%) translateY(-10px) scale(0.92);}100%{opacity:1;transform:translateX(-50%) translateY(0) scale(1);} }
    @keyframes spin { from{transform:rotate(0deg);}to{transform:rotate(360deg);} }
    @keyframes badgePop { 0%{transform:scale(0);}70%{transform:scale(1.2);}100%{transform:scale(1);} }
    @keyframes fadeIn { from{opacity:0;}to{opacity:1;} }
    @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.35} }
    @keyframes pulseGlow {
      0%,100% { box-shadow: 0 0 0 0 rgba(14,165,233,0); }
      50% { box-shadow: 0 0 20px 6px rgba(14,165,233,0.18); }
    }
    @keyframes shimmer {
      0% { background-position: -400px 0; }
      100% { background-position: 400px 0; }
    }
    @keyframes orbit {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    @keyframes counterOrbit {
      from { transform: rotate(0deg); }
      to { transform: rotate(-360deg); }
    }
    @keyframes floatUp {
      0%,100% { transform: translateY(0px); }
      50% { transform: translateY(-6px); }
    }
    @keyframes gradientShift {
      0%,100% { background-position: 0% 50%; }
      50% { background-position: 100% 50%; }
    }

    .hover-lift { transition: transform 0.2s, box-shadow 0.2s; }
    .hover-lift:hover { transform: translateY(-2px); box-shadow: 0 8px 24px rgba(0,0,0,0.15); }

    .project-card { transition: all 0.2s; }
    .project-card:hover { border-color: color-mix(in srgb, var(--sky) 40%, var(--border)) !important; }

    /* ── polish ── */
    html { -webkit-text-size-adjust: 100%; scroll-behavior: smooth; zoom: ${textScale}; }
    body { -webkit-tap-highlight-color: transparent; overscroll-behavior-y: none; }
    body::before {
      content: ""; position: fixed; inset: 0; z-index: -1; pointer-events: none;
      background: radial-gradient(70% 42% at 50% -8%, color-mix(in srgb, ${A.s} ${dark ? 8 : 6}%, transparent), transparent 70%);
    }
    ::selection { background: color-mix(in srgb, var(--sky) 30%, transparent); }
    button { transition: transform 0.12s ease, filter 0.15s ease, background 0.18s, border-color 0.18s, opacity 0.18s; -webkit-tap-highlight-color: transparent; }
    button:not(:disabled):hover { filter: brightness(1.07); }
    button:not(:disabled):active { transform: scale(0.97); }
    button:focus-visible, input:focus-visible { outline: 2px solid var(--sky); outline-offset: 2px; }
    .dock-btn { position: relative; }
    .dock-btn[data-active="1"] { background: color-mix(in srgb, var(--sky) 8%, transparent) !important; }
    .dock-btn[data-active="1"]::before { content: ""; position: absolute; top: -7px; left: 28%; right: 28%; height: 2px; border-radius: 0 0 3px 3px; background: var(--sky); box-shadow: 0 2px 10px var(--sky); }
    tbody tr { transition: background 0.15s; }
    .table-scroll { overflow: auto; max-height: 72vh; -webkit-overflow-scrolling: touch; overscroll-behavior-x: contain; scrollbar-width: thin; }
    .table-scroll table { width: 100%; min-width: 0; border-collapse: separate; border-spacing: 0; }
    .table-scroll th { padding: 11px 9px; font-size: 10px; }
    .table-scroll td { padding: 12px 9px; font-size: 12.5px; }
    .table-scroll th:first-child, .table-scroll td:first-child { padding-left: 14px; }
    .table-scroll tbody tr:last-child td { border-bottom: none; }
    .table-scroll th, .table-scroll td { white-space: nowrap; }
    .table-scroll thead th { position: sticky; top: 0; z-index: 3; }
    .table-scroll th:first-child, .table-scroll td:first-child { position: sticky; left: 0; z-index: 2; background: var(--surface); min-width: 96px; }
    .table-scroll thead th:first-child { z-index: 4; background: var(--surface2); }
    .table-scroll tr:hover td:first-child { background: color-mix(in srgb, var(--sky) 4%, var(--surface)); }
    .table-scroll.sticky1 td:first-child, .table-scroll.sticky1 th:first-child { box-shadow: 6px 0 8px -6px rgba(0,0,0,0.45); }
    .fab {
      position: fixed; right: 18px; bottom: calc(84px + env(safe-area-inset-bottom));
      width: 54px; height: 54px; border-radius: 18px; border: none; z-index: 900;
      display: flex; align-items: center; justify-content: center; color: #fff;
      background: linear-gradient(135deg, var(--sky2), var(--sky3));
      box-shadow: 0 12px 26px -8px color-mix(in srgb, var(--sky) 70%, transparent), 0 2px 6px rgba(0,0,0,0.3);
    }
    @media (min-width: 1024px) {
      nav.dock {
        top: 0 !important; bottom: 0 !important; right: auto !important; left: 0; width: 232px;
        flex-direction: column; justify-content: flex-start; gap: 4px;
        padding: 28px 14px !important; border-top: none !important; border-right: 1px solid var(--border);
        box-shadow: none !important; background: var(--surface) !important;
        backdrop-filter: none !important; -webkit-backdrop-filter: none !important;
      }
      nav.dock > button {
        flex: none !important; flex-direction: row !important; justify-content: flex-start !important;
        gap: 12px !important; padding: 12px 14px !important; border-radius: 12px !important;
      }
      nav.dock > button span:last-child { font-size: 13.5px !important; }
      .dock-btn[data-active="1"]::before { top: 22%; bottom: 22%; left: -14px; right: auto; width: 3px; height: auto; border-radius: 0 3px 3px 0; }
      .app-shell { max-width: 860px !important; width: auto !important; margin-left: max(232px, calc((100vw - 628px) / 2)) !important; margin-right: auto !important; padding: 0 40px 80px !important; }
      .fab { right: 32px; bottom: 32px; }
    }
    .tbl { position: relative; }
    .thead, .trow { display: grid; grid-template-columns: var(--cols); align-items: center; column-gap: 8px; padding: 0 12px 0 18px; }
    .thead { position: sticky; top: 0; z-index: 3; height: 38px; background: var(--surface2); border-bottom: 1px solid var(--border); font-size: 10px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--text2); }
    .th-btn { background: none; border: none; color: inherit; font: inherit; letter-spacing: inherit; text-transform: inherit; display: inline-flex; align-items: center; gap: 4px; padding: 0; cursor: pointer; }
    .th-btn[data-on="1"] { color: var(--sky); }
    .th-btn i { font-style: normal; font-size: 8px; }
    .c-r { justify-self: end; text-align: right; }
    .c-c { justify-self: center; }
    .trow { position: relative; min-height: 60px; border-bottom: 1px solid var(--border); cursor: pointer; transition: background .15s; animation: rowIn .45s cubic-bezier(.2,.7,.2,1) backwards; animation-delay: calc(var(--i, 0) * 40ms); -webkit-tap-highlight-color: transparent; }
    .trow:last-child { border-bottom: none; }
    .trow:nth-child(even) { background: color-mix(in srgb, var(--text) 2.6%, transparent); }
    .trow[data-fail="1"] { background: color-mix(in srgb, var(--red) 6%, transparent); }
    .trow:hover { background: color-mix(in srgb, var(--sky) 6%, transparent); }
    .trow:active { background: color-mix(in srgb, var(--sky) 11%, transparent); }
    .trow::before { content: ""; position: absolute; left: 0; top: 12px; bottom: 12px; width: 3px; border-radius: 0 3px 3px 0; background: var(--rowc, var(--sky)); box-shadow: 0 0 10px color-mix(in srgb, var(--rowc, var(--sky)) 55%, transparent); }
    .trow[data-top="1"] { background: linear-gradient(90deg, color-mix(in srgb, var(--rowc) 12%, transparent), transparent 70%); }
    .tgpa { font-family: var(--font-mono); font-weight: 800; font-size: 14px; font-variant-numeric: tabular-nums; }
    .ttot { display: flex; flex-direction: column; align-items: flex-end; gap: 5px; width: 100%; }
    .ttot b { font-family: var(--font-mono); font-size: 12.5px; font-weight: 600; font-variant-numeric: tabular-nums; }
    .ttot .srow-bar { width: 100%; margin-top: 0; height: 3px; }
    .gchip { display: inline-flex; align-items: center; justify-content: center; min-width: 30px; height: 24px; padding: 0 4px; border-radius: 8px; font-size: 11px; font-weight: 800; color: var(--gc); background: color-mix(in srgb, var(--gc) 15%, transparent); border: 1px solid color-mix(in srgb, var(--gc) 28%, transparent); }
    @keyframes rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
    .page { padding-top: 8px; }
    .page > * { animation: rise .38s cubic-bezier(.2,.7,.2,1) backwards; }
    .page > *:nth-child(2) { animation-delay: 60ms; } .page > *:nth-child(3) { animation-delay: 120ms; }
    .page > *:nth-child(4) { animation-delay: 180ms; } .page > *:nth-child(5) { animation-delay: 240ms; }
    .page > *:nth-child(6) { animation-delay: 300ms; } .page > *:nth-child(7) { animation-delay: 360ms; }
    .page > *:nth-child(n+8) { animation-delay: 420ms; }
    .appbar { position: sticky; top: 0; z-index: 950; display: flex; align-items: center; gap: 10px; margin: 0 -16px 10px; padding: calc(10px + env(safe-area-inset-top)) 16px 10px; background: color-mix(in srgb, var(--bg) 78%, transparent); backdrop-filter: blur(18px) saturate(1.5); -webkit-backdrop-filter: blur(18px) saturate(1.5); border-bottom: 1px solid color-mix(in srgb, var(--border) 70%, transparent); }
    .appbar-brand { display: flex; align-items: center; gap: 9px; font-weight: 800; font-size: 16px; letter-spacing: -0.02em; }
    .appbar-avatar { width: 34px; height: 34px; border-radius: 50%; border: 1px solid color-mix(in srgb, var(--sky) 40%, var(--border)); background: linear-gradient(135deg, var(--sky2), var(--sky3)); color: #fff; font-weight: 800; font-size: 13px; display: flex; align-items: center; justify-content: center; }
    .sync { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; color: var(--text2); }
    .sync i { width: 7px; height: 7px; border-radius: 50%; background: var(--green); box-shadow: 0 0 0 3px color-mix(in srgb, var(--green) 20%, transparent); }
    .sync[data-off="1"] i { background: var(--amber); box-shadow: 0 0 0 3px color-mix(in srgb, var(--amber) 22%, transparent); }
    .hero { position: relative; overflow: hidden; border-radius: 24px; padding: 22px 20px 18px; margin-bottom: 24px; border: 1px solid color-mix(in srgb, var(--sky) 28%, var(--border)); background: linear-gradient(140deg, color-mix(in srgb, var(--sky) 20%, var(--surface)) 0%, color-mix(in srgb, var(--indigo) 12%, var(--surface)) 55%, var(--surface) 100%); box-shadow: var(--shadow-card); }
    .hero::before { content: ""; position: absolute; right: -50px; top: -64px; width: 200px; height: 200px; border-radius: 50%; background: radial-gradient(circle, color-mix(in srgb, var(--sky) 34%, transparent), transparent 70%); pointer-events: none; }
    .hero-eyebrow { position: relative; font-size: 10.5px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: var(--sky); }
    .hero h1 { position: relative; font-size: 25px; font-weight: 800; letter-spacing: -.025em; margin: 6px 0 4px; line-height: 1.15; }
    .hero p { position: relative; font-size: 13px; color: var(--text2); }
    .hero-stats { position: relative; display: grid; grid-template-columns: repeat(3, 1fr); margin-top: 18px; padding-top: 16px; border-top: 1px solid color-mix(in srgb, var(--text) 10%, transparent); }
    .hero-stat + .hero-stat { border-left: 1px solid color-mix(in srgb, var(--text) 10%, transparent); padding-left: 16px; }
    .hero-stat b { display: block; font-family: var(--font-mono); font-size: 24px; font-weight: 800; line-height: 1.1; margin-bottom: 4px; }
    .hero-stat span { font-size: 10px; font-weight: 700; letter-spacing: .09em; text-transform: uppercase; color: var(--text2); }
    .pcard { background: var(--surface); border: 1px solid var(--border); border-radius: 20px; margin-bottom: 12px; overflow: hidden; box-shadow: var(--shadow-card); }
    .pcard-main { display: flex; align-items: center; gap: 14px; padding: 16px; cursor: pointer; }
    .pcard-icon { width: 44px; height: 44px; border-radius: 14px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; background: color-mix(in srgb, var(--sky) 13%, var(--surface2)); border: 1px solid color-mix(in srgb, var(--sky) 24%, var(--border)); }
    .pcard-title { font-weight: 700; font-size: 15px; letter-spacing: -.01em; display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
    .pcard-sub { font-size: 12px; color: var(--text2); margin-top: 2px; }
    .pcard-meta { display: flex; flex-wrap: wrap; gap: 3px 9px; font-size: 11.5px; color: var(--text2); margin-top: 7px; }
    .pcard-meta span { white-space: nowrap; }
    .pcard-meta span + span::before { content: "·"; margin-right: 9px; opacity: .6; }
    .pcard-actions { display: flex; gap: 2px; padding: 6px 8px; border-top: 1px solid var(--border); background: color-mix(in srgb, var(--text) 2.2%, transparent); }
    .pcard-actions button { display: inline-flex; align-items: center; gap: 6px; padding: 8px 11px; border: none; background: none; border-radius: 10px; color: var(--text2); font-size: 11.5px; font-weight: 600; }
    .pcard-actions button:hover { background: color-mix(in srgb, var(--sky) 9%, transparent); color: var(--text); }
    .pcard-actions button.danger { margin-left: auto; color: var(--red); }
    .pcard-actions button.danger:hover { background: color-mix(in srgb, var(--red) 11%, transparent); color: var(--red); }
    @media (min-width: 1024px) { .appbar { margin: 0 -40px 10px; padding: 14px 40px; } }
    @keyframes barGrow { from { width: 0; } }
    [style*="transition: width"] { animation: barGrow .9s cubic-bezier(.2,.7,.2,1) backwards; }
    .srow[data-top="1"] { background: linear-gradient(90deg, color-mix(in srgb, var(--rowc) 10%, transparent), transparent 65%); }
    .srow-bar { height: 4px; border-radius: 3px; background: var(--border); margin-top: 9px; overflow: hidden; }
    .srow-bar i { display: block; height: 100%; border-radius: 3px; background: var(--rowc, var(--sky)); transition: width .8s cubic-bezier(.2,.7,.2,1); animation: barGrow .9s cubic-bezier(.2,.7,.2,1) backwards; }
    .srow-gpa, .count-chip, .rank-num { font-variant-numeric: tabular-nums; }
    @keyframes rowIn { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
    @keyframes shineSweep { 0%,55% { left: -60%; } 100% { left: 135%; } }
    .project-card, .srow { animation: rowIn .45s cubic-bezier(.2,.7,.2,1) backwards; animation-delay: calc(var(--i, 0) * 45ms); }
    .shine { position: relative; overflow: hidden; }
    .shine::after { content: ""; position: absolute; top: 0; left: -60%; width: 38%; height: 100%; pointer-events: none; background: linear-gradient(100deg, transparent, rgba(255,255,255,.2), transparent); transform: skewX(-18deg); animation: shineSweep 5s ease-in-out infinite; }
    #student-card { scroll-margin-top: 14px; }
    .srow { position: relative; display: flex; align-items: center; gap: 12px; padding: 13px 10px 13px 18px; border-bottom: 1px solid var(--border); cursor: pointer; transition: background .15s; -webkit-tap-highlight-color: transparent; }
    .srow:last-child { border-bottom: none; }
    .srow:hover { background: color-mix(in srgb, var(--sky) 4%, transparent); }
    .srow:active { background: color-mix(in srgb, var(--sky) 9%, transparent); }
    .srow::before { content: ""; position: absolute; left: 0; top: 11px; bottom: 11px; width: 3px; border-radius: 0 3px 3px 0; background: var(--rowc, var(--sky)); box-shadow: 0 0 10px color-mix(in srgb, var(--rowc, var(--sky)) 55%, transparent); }
    .srow-name { font-weight: 700; font-size: 14px; letter-spacing: -0.01em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .srow-meta { display: flex; flex-wrap: wrap; gap: 0 7px; font-size: 11.5px; color: var(--text2); margin-top: 3px; }
    .srow-meta span + span::before { content: "·"; margin-right: 7px; opacity: .55; }
    .srow-right { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; flex-shrink: 0; }
    .srow-gpa { font-family: var(--font-mono); font-weight: 800; font-size: 17px; line-height: 1; }
    .srow-pills { display: flex; gap: 5px; }
    .srow-del { width: 36px; height: 36px; border-radius: 11px; border: none; background: transparent; color: var(--text3); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .srow-del:hover { background: color-mix(in srgb, var(--red) 13%, transparent); color: var(--red); }
    .srow-scroll { max-height: 70vh; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; scrollbar-width: thin; }
    .rank-slot { width: 34px; display: flex; justify-content: center; flex-shrink: 0; }
    .rank-num { font-family: var(--font-mono); font-weight: 700; font-size: 12.5px; color: var(--text2); }
    .chip { padding: 6px 13px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface2); color: var(--text2); font-size: 11.5px; font-weight: 700; white-space: nowrap; }
    .chip[data-on="1"] { background: color-mix(in srgb, var(--cc, var(--sky)) 14%, transparent); border-color: color-mix(in srgb, var(--cc, var(--sky)) 42%, transparent); color: var(--cc, var(--sky)); }
    .count-chip { min-width: 22px; height: 22px; padding: 0 7px; border-radius: 999px; display: inline-flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--sky) 15%, transparent); color: var(--sky); font-size: 11.5px; font-weight: 800; font-family: var(--font-mono); }
    @keyframes dockPop { 0%{transform:scale(.7) translateY(2px)} 60%{transform:scale(1.18) translateY(-2px)} 100%{transform:scale(1) translateY(-1px)} }
    @keyframes blobA { 0%,100%{transform:translate(0,0) scale(1)} 50%{transform:translate(50px,36px) scale(1.18)} }
    @keyframes blobB { 0%,100%{transform:translate(0,0) scale(1.1)} 50%{transform:translate(-44px,-30px) scale(.92)} }
    .dock-btn[data-active="1"] > span:first-child { animation: dockPop .42s cubic-bezier(.34,1.56,.64,1) both; }
    .project-card:active { transform: scale(.985); }
    .auth-blob { position: fixed; border-radius: 50%; filter: blur(70px); pointer-events: none; z-index: 0; opacity: ${dark ? 0.38 : 0.3}; }
    @media (max-width: 1023px) {
      nav.dock { background: var(--surface) !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; box-shadow: none !important; border-top: 1px solid var(--border) !important; }
      .dock-btn[data-active="1"] { background: transparent !important; }
    }
    /* ── Restraint layer: flat, quiet, consistent ── */
    :focus-visible { outline: 2px solid var(--sky); outline-offset: 2px; }
    input[type="checkbox"], input[type="radio"] { accent-color: var(--sky); }
    .fab, .auth-blob { display: none !important; }
    body::before { display: none; }
    .shine::after { display: none; }
    .appbar { background: var(--bg); backdrop-filter: none; -webkit-backdrop-filter: none; }
    .appbar-avatar { background: var(--sky3); border-color: var(--border); }
    .sync i { box-shadow: none; }
    .hero { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; box-shadow: none; padding: 18px; margin-bottom: 20px; }
    .hero::before { display: none; }
    .hero-eyebrow { color: var(--text2); }
    .hero h1 { font-size: 20px; letter-spacing: -.02em; margin: 5px 0 3px; }
    .hero-stats { margin-top: 14px; padding-top: 14px; }
    .hero-stat b { font-size: 22px; }
    .pcard { border-radius: 14px; box-shadow: none; }
    .pcard-icon { border-radius: 10px; background: var(--surface2); border-color: var(--border); }
    .pcard-meta { gap: 3px 14px; }
    .pcard-meta span + span::before { content: none; }
    .trow::before, .srow::before { box-shadow: none; }
    .trow[data-top="1"] { background: color-mix(in srgb, var(--rowc) 7%, transparent); }
    /* ── v22 Aurora: rich, lit, per-section character (static effects only) ── */
    .page { position: relative; --sec: var(--sky); --sec2: var(--indigo); }
    .page[data-sec="entry"]    { --sec: var(--indigo); --sec2: var(--sky); }
    .page[data-sec="stats"]    { --sec: var(--green);  --sec2: var(--sky); }
    .page[data-sec="merit"]    { --sec: var(--amber);  --sec2: var(--red); }
    .page[data-sec="settings"] { --sec: #a78bfa;       --sec2: var(--indigo); }
    .page::before { content: ""; position: absolute; left: -16px; right: -16px; top: -72px; height: 340px; z-index: -1; pointer-events: none;
      background: radial-gradient(60% 100% at 18% 0%, color-mix(in srgb, var(--sec) ${dark ? 30 : 18}%, transparent), transparent 70%),
                  radial-gradient(50% 90% at 92% 0%, color-mix(in srgb, var(--sec2) ${dark ? 15 : 10}%, transparent), transparent 70%); }
    body::before { display: block !important; content: ""; position: fixed; inset: 0; z-index: -2; pointer-events: none;
      background: radial-gradient(80% 50% at 50% 110%, color-mix(in srgb, var(--indigo) ${dark ? 12 : 8}%, transparent), transparent 70%); }
    .page h1 { background: linear-gradient(180deg, var(--text) 40%, color-mix(in srgb, var(--text) 62%, var(--sec))); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; letter-spacing: -.03em; }
    .page > div:first-child > div:first-child { color: var(--sec) !important; }

    .card { position: relative; background: linear-gradient(180deg, color-mix(in srgb, var(--surface) 100%, ${dark ? "#fff" : "#fff"} ${dark ? 3.5 : 0}%), var(--surface)) !important;
      border-color: color-mix(in srgb, var(--text) ${dark ? 11 : 9}%, transparent) !important;
      box-shadow: 0 1px 0 ${dark ? "rgba(255,255,255,.06)" : "rgba(255,255,255,.9)"} inset, 0 10px 28px -14px rgba(${dark ? "0,0,0,.65" : "20,40,80,.22"}) !important; }
    .card::before { content: ""; position: absolute; left: 14px; right: 14px; top: 0; height: 1px; pointer-events: none;
      background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--sec) 70%, transparent), transparent); opacity: .55; }
    .card .card { box-shadow: none !important; background: var(--surface2) !important; }
    .card .card::before { display: none; }

    .hero { border: 1px solid color-mix(in srgb, var(--sky) 30%, var(--border)) !important; border-radius: 20px !important; padding: 22px 20px 18px !important;
      background:
        radial-gradient(90% 120% at 100% 0%, color-mix(in srgb, var(--indigo) ${dark ? 34 : 22}%, transparent), transparent 60%),
        radial-gradient(70% 110% at 0% 0%, color-mix(in srgb, var(--sky) ${dark ? 30 : 20}%, transparent), transparent 62%),
        linear-gradient(180deg, color-mix(in srgb, var(--surface) 92%, var(--sky)), var(--surface)) !important;
      box-shadow: 0 1px 0 rgba(255,255,255,${dark ? .09 : .8}) inset, 0 18px 40px -20px color-mix(in srgb, var(--sky) 55%, transparent) !important; }
    .hero::before { display: block !important; width: 100%; height: 100%; right: 0; top: 0; border-radius: 0; opacity: .5;
      background-image: radial-gradient(color-mix(in srgb, var(--text) 18%, transparent) 1px, transparent 1.2px); background-size: 16px 16px;
      -webkit-mask-image: linear-gradient(200deg, #000, transparent 55%); mask-image: linear-gradient(200deg, #000, transparent 55%); }
    .hero-eyebrow { color: var(--sky) !important; }
    .hero h1 { font-size: 26px !important; background: linear-gradient(180deg, var(--text), color-mix(in srgb, var(--text) 70%, var(--sky))); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }
    .hero-stat b { font-size: 26px !important; }
    .hero-stat:last-child b { background: linear-gradient(135deg, var(--green), var(--sky)); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; }

    .pcard { background: linear-gradient(180deg, color-mix(in srgb, var(--surface) 100%, #fff ${dark ? 3 : 0}%), var(--surface)) !important; border-radius: 16px !important;
      box-shadow: 0 1px 0 ${dark ? "rgba(255,255,255,.06)" : "rgba(255,255,255,.9)"} inset, 0 10px 26px -14px rgba(${dark ? "0,0,0,.6" : "20,40,80,.2"}) !important;
      transition: transform .2s ease, border-color .2s, box-shadow .2s; }
    @media (hover: hover) { .pcard:hover { transform: translateY(-2px); border-color: color-mix(in srgb, var(--sky) 45%, var(--border)) !important; box-shadow: 0 1px 0 rgba(255,255,255,.07) inset, 0 16px 34px -14px color-mix(in srgb, var(--sky) 40%, rgba(0,0,0,.5)) !important; } }
    .pcard-icon { background: linear-gradient(145deg, color-mix(in srgb, var(--sky) 22%, var(--surface2)), color-mix(in srgb, var(--indigo) 14%, var(--surface2))) !important; border-color: color-mix(in srgb, var(--sky) 30%, var(--border)) !important; }

    /* Stats: ring glows softly in its own colour */
    .page[data-sec="stats"] .card:first-of-type > div:first-child svg:first-child { filter: drop-shadow(0 0 10px color-mix(in srgb, var(--green) 38%, transparent)); }
    .page[data-sec="stats"] .card:first-of-type { background: radial-gradient(70% 120% at 0% 0%, color-mix(in srgb, var(--green) ${dark ? 14 : 10}%, transparent), transparent 65%), linear-gradient(180deg, var(--surface), var(--surface)) !important; }
    /* Merit: gold-lit podium */
    .page[data-sec="merit"] .card:first-of-type, .page[data-sec="merit"] [class="card"] { }
    .page[data-sec="merit"] .tbl { background: linear-gradient(180deg, color-mix(in srgb, var(--amber) 5%, var(--surface)), var(--surface)); }
    /* Entry: focus card gets an indigo-lit edge */
    .page[data-sec="entry"] input:focus { border-color: var(--indigo) !important; box-shadow: 0 0 0 3px color-mix(in srgb, var(--indigo) 22%, transparent) !important; }

    button[class]:not(.seg-btn):not(.chip):not(.dock-btn) { }
    .btn-primary-glow { box-shadow: 0 1px 0 rgba(255,255,255,.2) inset, 0 8px 18px -8px color-mix(in srgb, var(--sky3) 80%, transparent) !important; }
    .appbar { border-bottom: 1px solid color-mix(in srgb, var(--text) 9%, transparent) !important; box-shadow: 0 8px 24px -18px rgba(0,0,0,.6); }
    .dock-ind::after { box-shadow: 0 0 12px color-mix(in srgb, var(--sky) 70%, transparent); }
    .seg { box-shadow: 0 1px 2px rgba(0,0,0,.2) inset; }
    .seg-thumb { background: linear-gradient(180deg, color-mix(in srgb, var(--surface) 100%, #fff 6%), var(--surface)); border: 1px solid color-mix(in srgb, var(--text) 10%, transparent); }
    .page[data-sec="stats"] > .card, .page[data-sec="stats"] > div > .card { margin-bottom: 20px !important; }
    .page[data-sec="stats"] .kpis { margin-bottom: 20px; gap: 12px; }
    .page[data-sec="stats"] .kpi { background: var(--surface); }
    .page[data-sec="stats"] svg + div > div:last-child { border-bottom: none !important; }
    .kpis { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-bottom: 14px; }
    .kpi { position: relative; overflow: hidden; padding: 14px 14px 12px; border-radius: 14px; border: 1px solid var(--border);
      background: radial-gradient(90% 130% at 0% 0%, color-mix(in srgb, var(--kc) ${dark ? 16 : 10}%, transparent), transparent 65%), var(--surface);
      box-shadow: 0 1px 0 ${dark ? "rgba(255,255,255,.06)" : "rgba(255,255,255,.9)"} inset; }
    .kpi::before { content: ""; position: absolute; left: 0; top: 14px; bottom: 14px; width: 3px; border-radius: 0 3px 3px 0; background: var(--kc); }
    .kpi-l { font-size: 10px; font-weight: 700; letter-spacing: .09em; text-transform: uppercase; color: var(--text2); }
    .kpi-v { font-family: var(--font-mono); font-size: 26px; font-weight: 800; line-height: 1.15; margin: 4px 0 2px; color: var(--text); }
    .kpi-v small { font-size: 13px; color: var(--text2); margin-left: 1px; }
    .kpi-s { font-size: 11.5px; color: var(--text2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    @media (min-width: 640px) { .kpis { grid-template-columns: repeat(4, 1fr); } }
    .pfbar { display: flex; height: 8px; gap: 3px; border-radius: 6px; overflow: hidden; }
    .pfbar span { display: block; height: 100%; border-radius: 4px; transition: width .7s cubic-bezier(.2,.7,.2,1); }
    .hist { display: flex; align-items: flex-end; gap: 5px; }
    .hist-col { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; height: 100%; }
    .hist-n { font-size: 10px; font-weight: 700; font-family: var(--font-mono); color: var(--text2); margin-bottom: 3px; }
    .hist-axis { display: flex; justify-content: space-between; margin-top: 6px; font-size: 10px; color: var(--text2); font-family: var(--font-mono); }
    @media (hover: hover) { .hist-col:hover > div { filter: brightness(1.25); } }
    /* ── v25: glow removal (neutral, calm surfaces) ── */
    .page::before { display: none !important; }
    body::before { display: none !important; }
    .page > div:first-child > div:first-child { color: var(--text2) !important; }
    .page h1, .hero h1 { background: none !important; -webkit-text-fill-color: currentColor !important; color: var(--text); }
    .card::before { display: none !important; }
    .hero { background: linear-gradient(180deg, color-mix(in srgb, var(--surface) 100%, #fff ${dark ? 3 : 0}%), var(--surface)) !important;
      border-color: var(--border) !important; box-shadow: 0 1px 0 ${dark ? "rgba(255,255,255,.06)" : "rgba(255,255,255,.9)"} inset, 0 10px 26px -14px rgba(${dark ? "0,0,0,.6" : "20,40,80,.2"}) !important; }
    .hero::before { display: none !important; }
    .hero-eyebrow { color: var(--text2) !important; }
    .hero-stat:last-child b { background: none !important; -webkit-text-fill-color: currentColor !important; color: var(--green); }
    .pcard-icon { background: var(--surface2) !important; border-color: var(--border) !important; }
    @media (hover: hover) { .pcard:hover { border-color: color-mix(in srgb, var(--text) 22%, var(--border)) !important; box-shadow: 0 1px 0 rgba(255,255,255,.05) inset, 0 12px 26px -14px rgba(0,0,0,.5) !important; } }
    .page[data-sec="stats"] .card:first-of-type > div:first-child svg:first-child { filter: none !important; }
    .page[data-sec="stats"] .card:first-of-type { background: linear-gradient(180deg, color-mix(in srgb, var(--surface) 100%, #fff ${dark ? 3 : 0}%), var(--surface)) !important; }
    .page[data-sec="merit"] .tbl { background: none; }
    .dock-ind::after { box-shadow: none !important; }
    .kpi { background: var(--surface) !important; }
    /* ── Motion & interaction layer ── */
    @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
    @keyframes sheetIn { from { opacity: 0; transform: translateY(12px) scale(.985); } to { opacity: 1; transform: none; } }
    @keyframes barRise { from { height: 0; } }
    @keyframes syncPulse { 50% { opacity: .3; } }
    button { transition: transform .12s ease, background-color .15s, border-color .15s, color .15s, opacity .15s, filter .15s; }
    button:not(:disabled):active { transform: scale(.97); }
    @media (hover: hover) { button:not(:disabled):hover { filter: brightness(1.08); } }
    input:focus-visible { outline: none; }
    .chip { transition: background .15s, border-color .15s, color .15s, transform .12s; }
    .pcard-main { transition: background .15s; }
    .pcard-main:hover { background: color-mix(in srgb, var(--text) 2.5%, transparent); }
    input.err { border-color: var(--red) !important; box-shadow: 0 0 0 3px color-mix(in srgb, var(--red) 16%, transparent) !important; }
    input[type="checkbox"] { -webkit-appearance: none; appearance: none; width: 18px; height: 18px; border-radius: 5px; border: 1.5px solid var(--text3); background: var(--surface2); display: inline-grid; place-content: center; transition: background .15s, border-color .15s, transform .1s; cursor: pointer; flex-shrink: 0; vertical-align: middle; }
    input[type="checkbox"]::after { content: ""; width: 10px; height: 10px; background: #fff; transform: scale(0); transition: transform .16s cubic-bezier(.3,.9,.4,1.2); clip-path: polygon(14% 44%, 0 65%, 50% 100%, 100% 16%, 80% 0%, 43% 62%); }
    input[type="checkbox"]:checked { background: var(--sky3); border-color: var(--sky3); }
    input[type="checkbox"]:checked::after { transform: scale(1); }
    input[type="checkbox"]:active { transform: scale(.92); }
    .seg { position: relative; display: grid; grid-template-columns: repeat(var(--n), 1fr); padding: 3px; background: var(--surface2); border: 1px solid var(--border); border-radius: 10px; }
    .seg-thumb { position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc((100% - 6px) / var(--n)); background: var(--surface); border-radius: 8px; box-shadow: 0 1px 2px rgba(0,0,0,.28); transform: translateX(calc(var(--i) * 100%)); transition: transform .26s cubic-bezier(.3,.7,.2,1); }
    .seg-btn { position: relative; z-index: 1; padding: 8px 6px; border: none; background: transparent; font-size: 12px; font-weight: 600; color: var(--text2); border-radius: 8px; transition: color .2s; }
    .seg-btn[data-on="1"] { color: var(--sky); }
    .acc { display: grid; grid-template-rows: 0fr; transition: grid-template-rows .26s cubic-bezier(.3,.7,.2,1); }
    .acc[data-open="1"] { grid-template-rows: 1fr; }
    .acc-in { overflow: hidden; min-height: 0; }
    .dock-ind { position: absolute; top: 0; left: 4px; height: 2px; width: calc((100% - 8px) / var(--n)); transform: translateX(calc(var(--i) * 100%)); transition: transform .28s cubic-bezier(.3,.7,.2,1), opacity .2s; display: flex; justify-content: center; pointer-events: none; }
    .dock-ind::after { content: ""; width: 26px; height: 2px; border-radius: 2px; background: var(--sky); }
    nav.dock[style*="--i: -1"] .dock-ind { opacity: 0; }
    @media (min-width: 1024px) { .dock-ind { display: none; } }
    [style*="position: fixed"][style*="inset: 0px"] { animation: fadeIn .18s ease; }
    [style*="position: fixed"][style*="inset: 0px"] > div { animation: sheetIn .24s cubic-bezier(.2,.8,.2,1); }
    [style*="transition: height"] { animation: barRise .7s cubic-bezier(.2,.7,.2,1) backwards; }
    .sync[data-saving="1"] i { background: var(--sky); box-shadow: none; animation: syncPulse 1s ease-in-out infinite; }
    .appbar { background: color-mix(in srgb, var(--bg) 97%, transparent); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); }
    @media (max-width: 1023px) {
      nav.dock { background: color-mix(in srgb, var(--surface) 93%, transparent) !important; backdrop-filter: blur(12px) !important; -webkit-backdrop-filter: blur(12px) !important; }
      .dock-btn[data-active="1"]::before { display: none; }
    }
    @media (prefers-reduced-motion: reduce) { .seg-thumb, .dock-ind, .acc, button, input[type="checkbox"], input[type="checkbox"]::after { transition: none !important; } [style*="position: fixed"][style*="inset: 0px"], [style*="position: fixed"][style*="inset: 0px"] > div, [style*="transition: height"] { animation: none !important; } }
    @media (prefers-reduced-motion: reduce) { .page > *, .trow, .srow, .project-card, .srow-bar i, [style*="transition: width"] { animation: none !important; } }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
    }
    input[type=number]::-webkit-inner-spin-button,
    input[type=number]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
  `;
  return <style>{css}</style>;
};

// ─── EduGrade Logo SVG Component ─────────────────────────────────────────────
const EduGradeLogo = ({ size = 44, style = {}, animated = false }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" style={style} role="img" aria-label="EduGrade">
    <defs>
      <linearGradient id="logoGrad" x1="6" y1="0" x2="58" y2="64" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#12335a"/><stop offset="1" stopColor="#071426"/></linearGradient>
    </defs>
    <rect width="64" height="64" rx="17" fill="url(#logoGrad)"/>
    <rect x=".5" y=".5" width="63" height="63" rx="16.5" fill="none" stroke="#fff" strokeOpacity=".08"/>
    <circle cx="32" cy="32" r="21" stroke="#fff" strokeOpacity=".14" strokeWidth="6"/>
    <circle className={animated ? "sp-ring" : undefined} cx="32" cy="32" r="21" stroke="#38bdf8" strokeWidth="6" strokeLinecap="round" strokeDasharray={animated ? undefined : "105.5 131.9"} transform="rotate(-90 32 32)"/>
    <g className={animated ? "sp-cap" : undefined}>
      <path d="M32 22L17 29l15 7 15-7z" fill="#fff"/>
      <path d="M23 34v5c0 2 4 4 9 4s9-2 9-4v-5l-9 4z" fill="#fff" fillOpacity=".7"/>
    </g>
  </svg>
);

// ─── Primitives ───────────────────────────────────────────────────────────────
const Card = ({ children, style = {}, animate, glass, id }) => (
  <div id={id} className="card" style={{
    background: glass ? "color-mix(in srgb, var(--surface) 88%, transparent)" : "var(--surface)",
    border: "1px solid var(--border)",
    borderRadius: 14,
    padding: 18,
    animation: animate ? "up 0.3s ease" : "none",
    boxShadow: "var(--shadow-card)",
    backdropFilter: glass ? "blur(16px)" : "none",
    ...style,
  }}>{children}</div>
);

const Label = ({ children }) => (
  <div style={{
    fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase",
    color: "var(--text2)", marginBottom: 8
  }}>{children}</div>
);

const Btn = ({ children, onClick, variant = "primary", style = {}, disabled, loading, size = "md" }) => {
  const sizes = {
    sm: { padding: "6px 12px", fontSize: 12, borderRadius: 8, minHeight: 34 },
    md: { padding: "9px 18px", fontSize: 13.5, borderRadius: 9, minHeight: 42 },
    lg: { padding: "13px 22px", fontSize: 14.5, borderRadius: 10, minHeight: 48 },
  };
  const base = {
    display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 7,
    border: "none", fontWeight: 600,
    transition: "all 0.18s", cursor: disabled || loading ? "not-allowed" : "pointer",
    opacity: disabled || loading ? 0.5 : 1, letterSpacing: "0.01em",
    ...sizes[size],
  };
  const v = {
    primary: {
      background: "linear-gradient(180deg, color-mix(in srgb, var(--sky3) 86%, #fff), var(--sky3))",
      color: "#fff",
      boxShadow: "0 1px 0 rgba(255,255,255,0.18) inset, 0 1px 2px rgba(0,0,0,0.25)",
    },
    secondary: {
      background: "var(--surface2)", color: "var(--text)",
      border: "1px solid var(--border)"
    },
    danger: {
      background: "color-mix(in srgb,var(--red) 10%,transparent)", color: "var(--red)",
      border: "1px solid color-mix(in srgb,var(--red) 22%,transparent)"
    },
    ghost: {
      background: "transparent", color: "var(--text2)",
      border: "1px solid var(--border)"
    },
    sky: {
      background: "color-mix(in srgb,var(--sky) 12%,transparent)",
      color: "var(--sky)", border: "1px solid color-mix(in srgb,var(--sky) 28%,transparent)"
    },
    green: {
      background: "color-mix(in srgb,var(--green) 12%,transparent)",
      color: "var(--green)", border: "1px solid color-mix(in srgb,var(--green) 28%,transparent)"
    },
  };
  return (
    <button style={{ ...base, ...v[variant], ...style }} onClick={onClick} disabled={disabled || loading}>
      {loading
        ? <span style={{ animation: "spin 0.7s linear infinite", display: "inline-block", fontSize: 16 }}>⟳</span>
        : children}
    </button>
  );
};

const Pill = ({ children, color }) => {
  // Pass/fail are shown with an icon as well as colour (colour-blind friendly)
  const t = typeof children === "string" ? children : null;
  const mark = (t === "PASS" || t === "P") ? "✓" : (t === "FAIL" || t === "F") ? "✗" : null;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 4, padding: "2px 9px", borderRadius: 20,
      fontSize: 10.5, fontWeight: 700,
      background: `color-mix(in srgb,${color} 13%,transparent)`, color,
    }}>{mark && <span aria-hidden="true">{mark}</span>}{children}</span>
  );
};

const Toast = ({ msg }) => {
  const c0 = String(msg || "").trim().charAt(0);
  const tone = c0 === "✓" ? "var(--green)" : c0 === "✗" ? "var(--red)" : c0 === "⚠" ? "var(--amber)" : "var(--sky)";
  return (
  <div role="status" style={{
    position: "fixed", top: "calc(18px + env(safe-area-inset-top))", left: "50%", transform: "translateX(-50%)",
    background: `linear-gradient(90deg, color-mix(in srgb, ${tone} 14%, var(--surface)), var(--surface) 55%)`, border: `1px solid color-mix(in srgb, ${tone} 38%, var(--border))`,
    color: "var(--text)", padding: "10px 22px", borderRadius: 40, fontSize: 13,
    fontWeight: 600, zIndex: 9999, boxShadow: "0 12px 40px rgba(0,0,0,0.28)",
    animation: "toastPop 0.24s cubic-bezier(0.34,1.56,0.64,1)", whiteSpace: "nowrap",
    display: "flex", alignItems: "center", gap: 8,
  }}>{msg}</div>
  );
};

const StatTile = ({ label, value, color, style = {}, onClick, actionLabel }) => (
  <div style={{
    background: `linear-gradient(140deg, color-mix(in srgb, ${color || "var(--sky)"} 11%, var(--surface2)), var(--surface2) 62%)`,
    border: "1px solid var(--border)", boxShadow: "0 1px 0 rgba(255,255,255,0.05) inset, 0 12px 24px -18px rgba(0,0,0,0.6)",
    borderRadius: 14, padding: "14px 16px", flex: 1, ...style
  }}>
    <div style={{
      fontSize: 10, fontWeight: 700, letterSpacing: "0.09em", textTransform: "uppercase",
      color: "var(--text2)", marginBottom: 7
    }}>{label}</div>
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 8 }}>
      <div style={{
        fontSize: 26, fontWeight: 800, color: color || "var(--sky)",
        fontFamily: "var(--font-mono)",
        lineHeight: 1, textShadow: `0 0 24px color-mix(in srgb, ${color || "var(--sky)"} 45%, transparent)`,
      }}><AnimatedNumber value={value} /></div>
      {onClick && (
        <button onClick={onClick} style={{
          padding: "5px 11px", borderRadius: 8,
          border: "1px solid var(--border)",
          background: "var(--surface)", color: "var(--sky)",
          fontSize: 10.5, fontWeight: 700,
          cursor: "pointer", transition: "all 0.15s",
          flexShrink: 0, whiteSpace: "nowrap",
        }}
          onMouseEnter={e => {
            e.currentTarget.style.background = "color-mix(in srgb,var(--sky) 10%,var(--surface))";
            e.currentTarget.style.borderColor = "var(--sky)";
          }}
          onMouseLeave={e => {
            e.currentTarget.style.background = "var(--surface)";
            e.currentTarget.style.borderColor = "var(--border)";
          }}
        >
          {actionLabel || "View →"}
        </button>
      )}
    </div>
  </div>
);

const Spinner = () => (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "60vh" }}>
    <div style={{
      width: 36, height: 36,
      border: "3px solid var(--border)", borderTop: "3px solid var(--sky)",
      borderRadius: "50%", animation: "spin 0.8s linear infinite"
    }} />
  </div>
);

const SectionHeader = ({ label, title, subtitle }) => (
  <div style={{ marginBottom: 18 }}>
    {label && <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text2)", marginBottom: 4 }}>{label}</div>}
    <h1 style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.2, margin: 0 }}>{title}</h1>
    {subtitle && <p style={{ fontSize: 13, color: "var(--text2)", marginTop: 4 }}>{subtitle}</p>}
  </div>
);

// ─── Count-up number ─────────────────────────────────────────────────────────
const zeroOf = (value) => {
  const m = String(value).match(/^(-?\d+(?:\.(\d+))?)(.*)$/);
  return m ? (0).toFixed((m[2] || "").length) + m[3] : value;
};
const AnimatedNumber = ({ value }) => {
  const [shown, setShown] = useState(() => zeroOf(value));
  const prev = useRef(0);
  useEffect(() => {
    const m = String(value).match(/^(-?\d+(?:\.(\d+))?)(.*)$/);
    if (!m) { setShown(value); return; }
    const target = parseFloat(m[1]), suffix = m[3], dec = (m[2] || "").length;
    const from = prev.current; prev.current = target;
    const still = typeof window === "undefined" || from === target ||
      (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (still) { setShown(value); return; }
    let raf; const t0 = performance.now(), dur = 650;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      if (p < 1) { setShown((from + (target - from) * e).toFixed(dec) + suffix); raf = requestAnimationFrame(tick); }
      else setShown(value);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown}</>;
};


// ─── Progress ring ───────────────────────────────────────────────────────────
const ProgressRing = ({ value, size = 46, stroke = 5 }) => {
  const r = (size - stroke) / 2, C = 2 * Math.PI * r, v = Math.max(0, Math.min(100, value || 0));
  const c = v >= 80 ? "var(--green)" : v >= 50 ? "var(--yellow)" : "var(--red)";
  const [shown, setShown] = useState(0);
  useEffect(() => { const t = setTimeout(() => setShown(v), 80); return () => clearTimeout(t); }, [v]);
  return (
    <div title="Pass rate" style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={c} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${(shown / 100) * C} ${C}`} style={{ transition: "stroke-dasharray 1s cubic-bezier(.2,.7,.2,1)" }} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.25, fontWeight: 800, fontFamily: "var(--font-mono)" }}>{Math.round(v)}%</div>
    </div>
  );
};

// ─── Charts ──────────────────────────────────────────────────────────────────
const DonutChart = ({ data, size = 132, thickness = 16, centerValue, centerLabel, active, onSelect }) => {
  const total = data.reduce((a, d) => a + d.value, 0);
  const r = (size - thickness) / 2, C = 2 * Math.PI * r;
  const [drawn, setDrawn] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setDrawn(true)); return () => cancelAnimationFrame(t); }, []);
  const sel = active ? data.find(d => d.label === active) : null;
  let acc = 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0 }} role="img" aria-label={`${centerValue} ${centerLabel}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={thickness} />
      {total > 0 && data.filter(d => d.value > 0).map((d, i) => {
        const frac = d.value / total, len = Math.max(frac * C - 2, 0.5);
        const shown = drawn ? len : 0;
        const el = (
          <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={d.color} strokeWidth={thickness}
            strokeDasharray={`${shown} ${C - shown}`} strokeDashoffset={-acc * C}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: "stroke-dasharray .9s cubic-bezier(.2,.7,.2,1), opacity .2s", opacity: active && active !== d.label ? 0.28 : 1, cursor: onSelect ? "pointer" : "default" }}
            onMouseEnter={onSelect ? () => onSelect(d.label) : undefined} onMouseLeave={onSelect ? () => onSelect(null) : undefined}
            onClick={onSelect ? () => onSelect(active === d.label ? null : d.label) : undefined}>
            <title>{`${d.label}: ${d.value} ${d.value === 1 ? "student" : "students"} (${Math.round(frac * 100)}%)`}</title>
          </circle>
        );
        acc += frac;
        return el;
      })}
      <text x="50%" y="47%" textAnchor="middle" dominantBaseline="middle" style={{ fontSize: size * 0.22, fontWeight: 800, fill: "var(--text)", fontFamily: "var(--font-mono)" }}>{sel ? sel.value : centerValue}</text>
      <text x="50%" y="64%" textAnchor="middle" dominantBaseline="middle" style={{ fontSize: size * 0.085, fontWeight: 600, fill: "var(--text2)", textTransform: "uppercase", letterSpacing: "0.08em" }}>{sel ? `Grade ${sel.label}` : centerLabel}</text>
    </svg>
  );
};

const GradeOverviewCard = ({ dist, total, onView, tops }) => {
  const keys = gradeKeysOf(dist);
  const [act, setAct] = useState(null);
  return (
    <Card style={{ marginBottom: 14, borderRadius: 14 }}>
      <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 14 }}>Grade Overview</div>
      <div style={{ display: "flex", alignItems: "center", gap: 20, flexWrap: "wrap", justifyContent: "center" }}>
        <DonutChart data={keys.map(g => ({ label: g, value: dist[g], color: gradeColor(g) }))} centerValue={total} centerLabel="students" active={act} onSelect={setAct} />
        <div style={{ flex: 1, minWidth: 250, display: "flex", flexDirection: "column" }}>
          {keys.map(g => {
            const n = dist[g]; const pc = total ? Math.round((n / total) * 100) : 0;
            return (
              <div key={g} onMouseEnter={() => setAct(g)} onMouseLeave={() => setAct(null)} onClick={() => onView ? onView(g) : setAct(a => a === g ? null : g)} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, fontSize: 12.5, padding: "8px 0", borderBottom: "1px solid var(--border)", cursor: "pointer", opacity: act && act !== g ? 0.4 : 1, transition: "opacity .2s" }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: gradeColor(g), flexShrink: 0 }} />
                <span style={{ fontFamily: "var(--font-mono)", fontWeight: 700, width: 30 }}>{g}</span>
                <span style={{ flex: 1, color: "var(--text2)", whiteSpace: "nowrap" }}>{n} {n === 1 ? "student" : "students"}</span>
                <span style={{ fontFamily: "var(--font-mono)", fontWeight: 600 }}>{pc}%</span>
                {onView && <span style={{ color: "var(--text3)", display: "inline-flex", transform: "rotate(-90deg)" }}><IcoChevron s={13} /></span>}
                {tops && tops[g] && <span style={{ flexBasis: "100%", paddingLeft: 40, marginTop: -3, fontSize: 11, color: "var(--text3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Top · <span style={{ color: "var(--text2)" }}>{tops[g]}</span></span>}
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
};

const SubjectBarChart = ({ items }) => {
  const H = 120;
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: H + 52, overflowX: "auto", paddingBottom: 2 }}>
      {items.map((it, i) => {
        const v = Math.max(0, Math.min(100, Number(it.avg) || 0));
        const c = v >= 60 ? "var(--green)" : v >= 40 ? "var(--yellow)" : "var(--red)";
        return (
          <div key={i} style={{ flex: "1 0 40px", minWidth: 40, height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end" }}>
            <div style={{ fontSize: 10, fontWeight: 700, fontFamily: "var(--font-mono)", color: c, marginBottom: 4 }}>{Math.round(v)}%</div>
            <div style={{ width: "100%", maxWidth: 34, height: Math.max(3, (v / 100) * H), borderRadius: "8px 8px 3px 3px", background: `linear-gradient(180deg, ${c}, color-mix(in srgb, ${c} 50%, transparent))`, transition: "height 0.6s ease" }} />
            <div title={it.name} style={{ fontSize: 9.5, color: "var(--text2)", marginTop: 6, maxWidth: 52, textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.name}</div>
          </div>
        );
      })}
    </div>
  );
};


// ─── Stats dashboard extras (computed from real student totals only) ─────────
const classPcts = (students, maxMarks) => students.map(s => ({ s, p: pctOf(s.total, maxMarks) })).filter(x => x.p !== null);

const StatKpis = ({ students, maxMarks }) => {
  const rows = classPcts(students, maxMarks);
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) => b.p - a.p);
  const avg = rows.reduce((a, x) => a + x.p, 0) / rows.length;
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid].p : (sorted[mid - 1].p + sorted[mid].p) / 2;
  const top = sorted[0], low = sorted[sorted.length - 1];
  const tiles = [
    { l: "Top score", v: top.p, sub: top.s.name, c: "var(--amber)" },
    { l: "Class average", v: avg, sub: `${rows.length} students`, c: "var(--sky)" },
    { l: "Median", v: median, sub: "middle student", c: "var(--indigo)" },
    { l: "Lowest", v: low.p, sub: low.s.name, c: "var(--red)" },
  ];
  return (
    <div className="kpis">
      {tiles.map(t => (
        <div key={t.l} className="kpi" style={{ "--kc": t.c }}>
          <div className="kpi-l">{t.l}</div>
          <div className="kpi-v">{t.v.toFixed(1)}<small>%</small></div>
          <div className="kpi-s" title={t.sub}>{t.sub}</div>
        </div>
      ))}
    </div>
  );
};

const PassFailBar = ({ pass, fail }) => {
  const total = pass + fail;
  if (!total) return null;
  return (
    <div style={{ marginTop: 16 }}>
      <div className="pfbar" role="img" aria-label={`${pass} passed, ${fail} failed`}>
        {pass > 0 && <span style={{ width: `${(pass / total) * 100}%`, background: "var(--green)" }} title={`Passed: ${pass}`} />}
        {fail > 0 && <span style={{ width: `${(fail / total) * 100}%`, background: "var(--red)" }} title={`Failed: ${fail}`} />}
      </div>
    </div>
  );
};

const ScoreHistogram = ({ students, maxMarks, passMark = 33 }) => {
  const rows = classPcts(students, maxMarks);
  if (!rows.length) return null;
  const bins = Array.from({ length: 10 }, (_, i) => ({ lo: i * 10, hi: i * 10 + 10, n: 0 }));
  rows.forEach(({ p }) => { bins[Math.min(9, Math.floor(p / 10))].n++; });
  const mx = Math.max(1, ...bins.map(b => b.n));
  const H = 110;
  return (
    <div>
      <div className="hist" style={{ height: H + 22 }}>
        {bins.map((b, i) => {
          const fail = b.hi <= passMark;
          const c = fail ? "var(--red)" : "var(--sky)";
          return (
            <div key={i} className="hist-col" title={`${b.lo}–${b.hi}%: ${b.n} ${b.n === 1 ? "student" : "students"}`}>
              <span className="hist-n" style={{ opacity: b.n ? 1 : 0 }}>{b.n}</span>
              <div style={{ width: "100%", height: b.n ? Math.max(4, (b.n / mx) * H) : 2, borderRadius: "6px 6px 2px 2px", background: b.n ? `linear-gradient(180deg, ${c}, color-mix(in srgb, ${c} 45%, transparent))` : "var(--border)", transition: "height .5s cubic-bezier(.2,.7,.2,1)" }} />
            </div>
          );
        })}
      </div>
      <div className="hist-axis">{["0", "20", "40", "60", "80", "100%"].map(t => <span key={t}>{t}</span>)}</div>
    </div>
  );
};

// ─── Sticky live result bar (Entry) ──────────────────────────────────────────
const LiveResultBar = ({ status, gpa, total, passed, count, name, roll }) => {
  const pass = status === "PASS";
  const c = pass ? "var(--green)" : "var(--red)";
  return (
    <div style={{
      position: "sticky", top: 8, zIndex: 40, display: "flex", alignItems: "center", gap: 12, padding: "10px 12px",
      borderRadius: 14, border: `1px solid color-mix(in srgb, ${c} 35%, var(--border))`,
      background: `color-mix(in srgb, ${c} 9%, color-mix(in srgb, var(--surface) 92%, transparent))`,
      backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)", boxShadow: "0 10px 24px -14px rgba(0,0,0,0.5)",
    }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: 12.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {(name || "").trim() || "New student"}{roll ? <span style={{ color: "var(--text2)", fontWeight: 500 }}> · Roll {roll}</span> : null}
        </div>
        <div style={{ fontSize: 10.5, color: "var(--text2)", marginTop: 1 }}>{passed}/{count} subjects passed</div>
      </div>
      {[{ l: "GPA", v: gpa }, { l: "Total", v: Math.round(total) }].map(({ l, v }) => (
        <div key={l} style={{ textAlign: "center" }}>
          <div style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: "0.09em", textTransform: "uppercase", color: "var(--text2)" }}>{l}</div>
          <div style={{ fontSize: 15, fontWeight: 800, fontFamily: "var(--font-mono)", color: c, lineHeight: 1.2 }}>{v}</div>
        </div>
      ))}
      <Pill color={c}>{status}</Pill>
    </div>
  );
};

// ─── Empty-state illustration ────────────────────────────────────────────────
// ─── 3D-style medal (SVG, no images) ─────────────────────────────────────────
const MEDAL_TONES = { 1: ["#fef3c7", "#f59e0b", "#b45309"], 2: ["#f8fafc", "#94a3b8", "#475569"], 3: ["#fed7aa", "#cd7c2f", "#7c3a0e"] };
const Medal3D = ({ rank, size = 36 }) => {
  const [c1, c2, c3] = MEDAL_TONES[rank] || MEDAL_TONES[3];
  const id = "m3d" + rank;
  return (
    <svg width={size} height={Math.round(size * 1.15)} viewBox="0 0 40 46" role="img" aria-label={"Rank " + rank} style={{ display: "block", filter: "drop-shadow(0 4px 5px rgba(0,0,0,0.38))" }}>
      <defs>
        <radialGradient id={id + "f"} cx="35%" cy="28%" r="85%"><stop offset="0" stopColor={c1} /><stop offset="0.5" stopColor={c2} /><stop offset="1" stopColor={c3} /></radialGradient>
        <linearGradient id={id + "e"} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={c1} /><stop offset="1" stopColor={c3} /></linearGradient>
      </defs>
      <path d="M9 0h10l5 18h-9z" fill="#3b82f6" />
      <path d="M31 0H21l-5 18h9z" fill="#1d4ed8" />
      <circle cx="20" cy="29" r="15.5" fill={`url(#${id}e)`} />
      <circle cx="20" cy="29" r="13.4" fill={`url(#${id}f)`} />
      <circle cx="20" cy="29" r="10.6" fill="none" stroke={c1} strokeOpacity="0.55" strokeWidth="1" />
      <ellipse cx="14.5" cy="21.5" rx="6" ry="3.2" fill="#fff" opacity="0.38" transform="rotate(-28 14.5 21.5)" />
      <text x="20" y="34.4" textAnchor="middle" fontSize="14.5" fontWeight="800" fill={c3} style={{ fontFamily: "var(--font-sans)" }}>{rank}</text>
    </svg>
  );
};

const EmptyArt = ({ kind = "project" }) => (
  <svg width="148" height="118" viewBox="0 0 148 118" fill="none" aria-hidden="true" style={{ marginBottom: 14 }}>
    <defs>
      <linearGradient id="eaFace" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={{ stopColor: "var(--surface)" }} /><stop offset="1" style={{ stopColor: "var(--surface3)" }} /></linearGradient>
      <radialGradient id="eaOrb" cx="35%" cy="30%" r="80%"><stop offset="0" style={{ stopColor: "var(--sky2)" }} /><stop offset="1" style={{ stopColor: "var(--sky3)" }} /></radialGradient>
    </defs>
    <ellipse cx="72" cy="106" rx="48" ry="6" style={{ fill: "var(--text)", opacity: 0.12 }} />
    <rect x="34" y="26" width="76" height="66" rx="12" transform="rotate(-7 72 59)" style={{ fill: "var(--surface3)", stroke: "var(--border)", strokeWidth: 1.5 }} />
    <rect x="32" y="24" width="80" height="68" rx="13" style={{ fill: "var(--border)" }} />
    <rect x="32" y="18" width="80" height="68" rx="13" style={{ fill: "url(#eaFace)", stroke: "color-mix(in srgb, var(--sky) 40%, var(--border))", strokeWidth: 1.5 }} />
    <path d="M42 19.5h60" style={{ stroke: "#fff", opacity: 0.35, strokeWidth: 1.5, strokeLinecap: "round" }} />
    {kind === "students" ? (
      <>
        <circle cx="72" cy="44" r="10" style={{ fill: "color-mix(in srgb, var(--sky) 22%, transparent)", stroke: "var(--sky)", strokeWidth: 1.5 }} />
        <path d="M53 72c2-10 11-15 19-15s17 5 19 15" style={{ stroke: "var(--sky)", strokeWidth: 1.5, strokeLinecap: "round" }} />
      </>
    ) : (
      <>
        <rect x="46" y="34" width="52" height="7" rx="3.5" style={{ fill: "var(--sky)", opacity: 0.6 }} />
        <rect x="46" y="49" width="38" height="5.5" rx="2.75" style={{ fill: "var(--text3)", opacity: 0.6 }} />
        <rect x="46" y="61" width="45" height="5.5" rx="2.75" style={{ fill: "var(--text3)", opacity: 0.4 }} />
      </>
    )}
    <circle cx="116" cy="22" r="9" fill="url(#eaOrb)" />
    <ellipse cx="113" cy="18.5" rx="3.4" ry="2" fill="#fff" opacity="0.5" transform="rotate(-30 113 18.5)" />
    <circle cx="20" cy="70" r="3" style={{ fill: "var(--sky)", opacity: 0.4 }} />
  </svg>
);

const fmtGpa = (g) => { const n = parseFloat(g); return isNaN(n) ? g : n.toFixed(2); };
const getMaxMarks = (project) => {
  if (!project) return 0;
  const n = project.subjectCount || (((project.students || [])[0] || {}).subjectResults || []).length;
  return Array.from({ length: n }).reduce((acc, _, i) => {
    const ss = (project.subjectSettings || [])[i] || { caFull: 30, examFull: 100, examPct: 70 };
    return acc + Math.round((ss.caFull || 30) + ((ss.examPct || 70) / 100) * (ss.examFull || 100));
  }, 0);
};
const pctOf = (total, max) => (max > 0 && typeof total === "number") ? Math.max(0, Math.min(100, (total / max) * 100)) : null;

// ─── Student rows (phone-friendly replacement for the wide table) ─────────────
const GradeChip = ({ grade, ok }) => <span className="gchip" style={{ "--gc": ok ? gradeColor(grade) : "var(--red)" }}>{grade}</span>;
const TotalCell = ({ total, maxMarks, color }) => {
  const pc = pctOf(total, maxMarks);
  const tot = typeof total === "number" ? Math.round(total) : total;
  return (
    <div className="ttot c-r" title={pc !== null ? `${Math.round(pc)}%` : undefined}>
      <b>{tot}</b>
      {pc !== null && <div className="srow-bar" style={{ "--rowc": color }}><i style={{ width: `${pc}%` }} /></div>}
    </div>
  );
};

const StudentList = ({ students, onOpen, onDelete, maxMarks }) => {
  const [flt, setFlt] = useState("all");
  const [sort, setSort] = useState({ k: "roll", dir: 1 });
  const byRoll = (a, b) => String(a.roll).localeCompare(String(b.roll), undefined, { numeric: true });
  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
  const cmp = { roll: byRoll, gpa: (a, b) => num(a.gpa) - num(b.gpa) || byRoll(a, b), total: (a, b) => num(a.total) - num(b.total) || byRoll(a, b) }[sort.k];
  const np = students.filter(s => s.status === "PASS").length;
  const nf = students.length - np;
  const list = [...students].filter(s => flt === "all" || (flt === "pass" ? s.status === "PASS" : s.status !== "PASS")).sort((a, b) => cmp(a, b) * sort.dir);
  const chips = [
    { id: "all", label: `All ${students.length}`, c: "var(--sky)" },
    { id: "pass", label: `Passed ${np}`, c: "var(--green)" },
    { id: "fail", label: `Failed ${nf}`, c: "var(--red)" },
  ];
  const pick = (k) => setSort(s => s.k === k ? { k, dir: -s.dir } : { k, dir: k === "roll" ? 1 : -1 });
  const Th = ({ k, children, cls }) => (
    <div className={cls}><button className="th-btn" data-on={sort.k === k ? "1" : "0"} onClick={() => pick(k)}>{children}{sort.k === k && <i>{sort.dir === 1 ? "▲" : "▼"}</i>}</button></div>
  );
  return (
    <>
      <div style={{ display: "flex", gap: 7, padding: "10px 14px", borderBottom: "1px solid var(--border)", overflowX: "auto" }}>
        {chips.map(c => (
          <button key={c.id} className="chip" data-on={flt === c.id ? "1" : "0"} style={{ "--cc": c.c }} onClick={() => setFlt(c.id)}>{c.label}</button>
        ))}
      </div>
      <div className="tbl srow-scroll" style={{ "--cols": "minmax(0,1fr) 46px 40px 58px 32px" }}>
        <div className="thead">
          <Th k="roll">Student</Th>
          <Th k="gpa" cls="c-r">GPA</Th>
          <div className="c-c">Grade</div>
          <Th k="total" cls="c-r">Total</Th>
          <span />
        </div>
        {list.length === 0 ? (
          <div style={{ textAlign: "center", color: "var(--text2)", fontSize: 12.5, padding: "26px 0" }}>No students in this view</div>
        ) : list.map((s, idx) => {
          const ok = s.status === "PASS";
          const col = ok ? "var(--green)" : "var(--red)";
          return (
            <div key={s.roll} className="trow" data-fail={ok ? "0" : "1"} style={{ "--rowc": col, "--i": Math.min(idx, 10) }} onClick={() => onOpen(s)}>
              <div style={{ minWidth: 0 }}>
                <div className="srow-name">{s.name}</div>
                <div className="srow-meta"><span>Roll {s.roll}</span>{!ok && <span style={{ color: "var(--red)", fontWeight: 700 }}>Failed</span>}</div>
              </div>
              <div className="tgpa c-r" style={{ color: ok ? gradeColor(s.grade) : "var(--red)" }}>{fmtGpa(s.gpa)}</div>
              <div className="c-c"><GradeChip grade={s.grade} ok={ok} /></div>
              <TotalCell total={s.total} maxMarks={maxMarks} color={col} />
              <button className="srow-del" style={{ width: 32, height: 32 }} aria-label={`Remove ${s.name}`} onClick={e => { e.stopPropagation(); onDelete(s.roll); }}><IcoTrash s={15} /></button>
            </div>
          );
        })}
      </div>
    </>
  );
};

const MEDAL_HEX = ["#f59e0b", "#94a3b8", "#cd7c2f"];
const MeritList = ({ students, ranks, maxMarks }) => (
  <div className="tbl srow-scroll" style={{ "--cols": "30px minmax(0,1fr) 46px 40px 58px" }}>
    <div className="thead">
      <div>#</div><div>Student</div><div className="c-r">GPA</div><div className="c-c">Grade</div><div className="c-r">Total</div>
    </div>
    {students.map((s, idx) => {
      const rank = ranks[s.roll];
      const ok = s.status === "PASS";
      const top = !!rank && rank <= 3 && ok;
      const col = top ? MEDAL_HEX[rank - 1] : (ok ? gradeColor(s.grade) : "var(--red)");
      return (
        <div key={s.roll} className="trow" data-top={top ? "1" : "0"} data-fail={ok ? "0" : "1"} style={{ "--rowc": col, "--i": Math.min(idx, 10), cursor: "default" }}>
          <div className="c-c">{top ? <Medal3D rank={rank} size={24} /> : <span className="rank-num">{rank}</span>}</div>
          <div style={{ minWidth: 0 }}>
            <div className="srow-name">{s.name}</div>
            <div className="srow-meta"><span>Roll {s.roll}</span>{!ok && <span style={{ color: "var(--red)", fontWeight: 700 }}>Failed</span>}</div>
          </div>
          <div className="tgpa c-r" style={{ color: ok ? gradeColor(s.grade) : "var(--red)" }}>{fmtGpa(s.gpa)}</div>
          <div className="c-c"><GradeChip grade={s.grade} ok={ok} /></div>
          <TotalCell total={s.total} maxMarks={maxMarks} color={col} />
        </div>
      );
    })}
  </div>
);

// ─── Segmented control ───────────────────────────────────────────────────────
const Segmented = ({ options, value, onChange }) => {
  const i = Math.max(0, options.findIndex(o => o.value === value));
  return (
    <div role="group" className="seg" style={{ "--n": options.length, "--i": i }}>
      <span className="seg-thumb" aria-hidden="true" />
      {options.map(o => (
        <button key={o.value} className="seg-btn" data-on={value === o.value ? "1" : "0"} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
};

// ─── Student List Modal ───────────────────────────────────────────────────────
const StudentListModal = ({ title, students, color, onClose }) => (
  <div style={{
    position: "fixed", inset: 0, zIndex: 6000,
    background: "rgba(0,0,0,0.6)",
    display: "flex", alignItems: "center", justifyContent: "center",
    backdropFilter: "blur(8px)", padding: "20px 16px",
  }} onClick={e => e.target === e.currentTarget && onClose()}>
    <div style={{
      background: "var(--surface)", border: "1px solid var(--border)",
      borderRadius: 22, width: "100%", maxWidth: 400,
      maxHeight: "72vh", display: "flex", flexDirection: "column",
      animation: "up 0.26s cubic-bezier(0.34,1.56,0.64,1)",
      boxShadow: "0 28px 80px rgba(0,0,0,0.4)",
    }}>
      <div style={{
        padding: "18px 20px",
        borderBottom: "1px solid var(--border)",
        display: "flex", justifyContent: "space-between", alignItems: "center"
      }}>
        <div>
          <div style={{
            fontSize: 9.5, fontWeight: 700, letterSpacing: "0.12em",
            textTransform: "uppercase", color, marginBottom: 4
          }}>{title}</div>
          <div style={{ fontWeight: 800, fontSize: 18, letterSpacing: "-0.02em" }}>
            {students.length} Student{students.length !== 1 ? "s" : ""}
          </div>
        </div>
        <button onClick={onClose} style={{
          width: 32, height: 32, borderRadius: "50%",
          border: "1px solid var(--border)",
          background: "var(--surface2)", color: "var(--text2)",
          fontSize: 17, display: "flex", alignItems: "center", justifyContent: "center",
        }}>×</button>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
        {students.length === 0 ? (
          <div style={{ textAlign: "center", color: "var(--text2)", padding: "30px 0", fontSize: 13 }}>
            No students in this category
          </div>
        ) : students.map((s, i) => (
          <div key={s.roll} style={{
            display: "flex", alignItems: "center", gap: 12,
            padding: "10px 14px", borderRadius: 12, marginBottom: 7,
            background: "var(--surface2)", border: "1px solid var(--border)",
          }}>
            <div style={{
              width: 30, height: 30, borderRadius: "50%", flexShrink: 0,
              background: `color-mix(in srgb,${color} 18%,transparent)`,
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 12, fontWeight: 800, color,
            }}>{i + 1}</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</div>
              <div style={{ color: "var(--text2)", fontSize: 11 }}>Roll: {s.roll}</div>
            </div>
            <Pill color={color}>{s.grade}</Pill>
          </div>
        ))}
      </div>
    </div>
  </div>
);

// ─── Tie-break modal: manually order students with identical GPA + total ─────
const TieBreakModal = ({ students, onClose, onSave, saving }) => {
  const [groups, setGroups] = useState(() => getTieGroups(students));
  const [reset, setReset] = useState(false);
  const rankOf = getMeritRank(students);

  const move = (gi, i, dir) => {
    setGroups(prev => prev.map((g, k) => {
      if (k !== gi) return g;
      const t = i + dir;
      if (t < 0 || t >= g.length) return g;
      const arr = [...g];
      [arr[i], arr[t]] = [arr[t], arr[i]];
      return arr;
    }));
    setReset(false);
  };
  const resetOrder = () => {
    setGroups(prev => prev.map(g => [...g].sort(rollCompare)));
    setReset(true);
  };
  const save = () => {
    const updates = {};
    groups.forEach(g => g.forEach((s, i) => { updates[String(s.roll)] = reset ? null : i; }));
    onSave(updates);
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 9999 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ background: "var(--surface)", borderRadius: "20px 20px 0 0", padding: 20, width: "100%", maxWidth: 480, maxHeight: "82vh", overflowY: "auto", border: "1px solid var(--border)", borderBottom: "none" }}>
        <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 4 }}>Resolve Tied Merit</div>
        <div style={{ fontSize: 11.5, color: "var(--text2)", marginBottom: 14, lineHeight: 1.5 }}>
          Students with the same GPA and total are ranked by roll (lower roll first) unless you reorder them here. Use the arrows to decide who ranks higher. Editing a student's marks later clears their manual order.
        </div>
        {groups.length === 0 ? (
          <div style={{ textAlign: "center", color: "var(--text2)", padding: "24px 0", fontSize: 13 }}>No tied students</div>
        ) : groups.map((g, gi) => {
          const base = Math.min(...g.map(s => rankOf[String(s.roll)] || 1));
          return (
            <div key={gi} style={{ marginBottom: 14 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 7 }}>
                <Pill color="var(--amber)">GPA {g[0].gpa}</Pill>
                <Pill color="var(--sky)">Total {Math.round(g[0].total)}</Pill>
                <span style={{ fontSize: 10.5, color: "var(--text2)" }}>{g.length} students tied</span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                {g.map((s, i) => (
                  <div key={s.roll} style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 12, padding: "9px 12px" }}>
                    <div style={{ minWidth: 34, fontWeight: 800, fontSize: 13, color: "var(--yellow)", fontFamily: "var(--font-mono)" }}>#{base + i}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</div>
                      <div style={{ color: "var(--text2)", fontSize: 11 }}>Roll: {s.roll}</div>
                    </div>
                    <button onClick={() => move(gi, i, -1)} disabled={i === 0} style={{ background: "var(--surface3)", border: "1px solid var(--border)", borderRadius: 6, color: "var(--text2)", width: 28, height: 24, fontSize: 11, cursor: i === 0 ? "default" : "pointer", opacity: i === 0 ? 0.35 : 1 }}>▲</button>
                    <button onClick={() => move(gi, i, 1)} disabled={i === g.length - 1} style={{ background: "var(--surface3)", border: "1px solid var(--border)", borderRadius: 6, color: "var(--text2)", width: 28, height: 24, fontSize: 11, cursor: i === g.length - 1 ? "default" : "pointer", opacity: i === g.length - 1 ? 0.35 : 1 }}>▼</button>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
        {groups.length > 0 && (
          <button onClick={resetOrder} style={{ background: "none", border: "none", color: "var(--sky)", fontSize: 12, fontWeight: 700, cursor: "pointer", marginBottom: 14, padding: 0 }}>↺ Reset all to roll order</button>
        )}
        <div style={{ display: "flex", gap: 10 }}>
          <Btn variant="secondary" onClick={onClose} style={{ flex: 1 }}>Cancel</Btn>
          <Btn onClick={save} loading={saving} disabled={groups.length === 0} style={{ flex: 1 }}>Save Merit Order</Btn>
        </div>
      </div>
    </div>
  );
};

// ─── Share modal: invite co-teachers by email ────────────────────────────────
const ShareModal = ({ project, firebase, user, userData, showToast, onClose, onChanged }) => {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const list = project.collaborators || [];

  const add = async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return showToast("⚠ Go online to manage sharing");
    const em = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return showToast("⚠ Enter a valid email");
    if (em === (user.email || "").toLowerCase()) return showToast("⚠ That's your own email");
    if (list.includes(em)) return showToast("⚠ Already shared with this email");
    setBusy(true);
    try {
      await firebase.db.addCollaborator(user.uid, project.id, em, {
        projectName: project.examName, ownerName: userData?.name || user.email,
      });
      onChanged([...list, em]); setEmail(""); showToast("✓ Shared with " + em);
    } catch (e) { showToast("✗ " + (e.message || "Could not share")); }
    setBusy(false);
  };
  const remove = async (em) => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return showToast("⚠ Go online to manage sharing");
    setBusy(true);
    try {
      await firebase.db.removeCollaborator(user.uid, project.id, em);
      onChanged(list.filter(x => x !== em)); showToast("✓ Access removed");
    } catch (e) { showToast("✗ " + (e.message || "Could not remove")); }
    setBusy(false);
  };

  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 9999, backdropFilter: "blur(6px)" }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ background: "var(--surface)", borderRadius: "22px 22px 0 0", padding: 20, width: "100%", maxWidth: 480, maxHeight: "82vh", overflowY: "auto", border: "1px solid var(--border)", borderBottom: "none", animation: "up 0.25s ease" }}>
        <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--sky)", marginBottom: 4 }}>👥 Co-teachers</div>
        <div style={{ fontWeight: 800, fontSize: 17, letterSpacing: "-0.02em", marginBottom: 4 }}>{project.examName}</div>
        <div style={{ fontSize: 11.5, color: "var(--text2)", marginBottom: 16, lineHeight: 1.55 }}>
          Invited teachers sign in with their own EduGrade account (using this email) and see this project under Home as "Shared". They can enter and edit marks, but can't rename, delete or share it.
        </div>
        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          <input type="email" placeholder="teacher@example.com" value={email} onChange={e => setEmail(e.target.value)} onKeyDown={e => e.key === "Enter" && add()} />
          <Btn onClick={add} loading={busy} style={{ whiteSpace: "nowrap" }}>Invite</Btn>
        </div>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--text2)", marginBottom: 8 }}>Has access ({list.length})</div>
        {list.length === 0 ? (
          <div style={{ textAlign: "center", color: "var(--text2)", fontSize: 12.5, padding: "18px 0" }}>Not shared with anyone yet</div>
        ) : list.map(em => (
          <div key={em} style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 12, padding: "9px 12px", marginBottom: 7 }}>
            <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{em}</div>
            <Btn variant="danger" size="sm" disabled={busy} onClick={() => remove(em)}>Remove</Btn>
          </div>
        ))}
        <Btn variant="secondary" onClick={onClose} style={{ width: "100%", marginTop: 8 }}>Done</Btn>
      </div>
    </div>
  );
};

// ─── Blocked Modal ────────────────────────────────────────────────────────────
const BlockedModal = ({ onSignOut }) => (
  <div style={{
    position: "fixed", inset: 0, zIndex: 99999,
    background: "rgba(0,0,0,0.8)",
    display: "flex", alignItems: "center", justifyContent: "center",
    backdropFilter: "blur(8px)",
  }}>
    <Card style={{ maxWidth: 340, textAlign: "center", animation: "splashIn 0.4s ease", padding: 32 }}>
      <div style={{ fontSize: 48, marginBottom: 16 }}>🚫</div>
      <h2 style={{ fontWeight: 800, fontSize: 20, marginBottom: 10, letterSpacing: "-0.02em" }}>Account Blocked</h2>
      <p style={{ color: "var(--text2)", fontSize: 13, marginBottom: 24, lineHeight: 1.6 }}>
        Your account has been blocked by the administrator. Contact your admin for assistance.
      </p>
      <Btn onClick={onSignOut} style={{ width: "100%" }}>Sign Out</Btn>
    </Card>
  </div>
);

// ─── Logo Splash ──────────────────────────────────────────────────────────────
const LogoSplash = ({ onDone }) => {
  const [out, setOut] = useState(false);
  useEffect(() => {
    const t1 = setTimeout(() => setOut(true), 1200);
    const t2 = setTimeout(() => onDone(), 1600);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [onDone]);
  return (
    <div style={{
      position:"fixed",inset:0,zIndex:99999,
      background:"var(--bg)",
      display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:18,
      animation: out ? "splashOut 0.4s ease forwards" : "none",
    }}>
      <div className="sp-tile"><EduGradeLogo size={84} animated /></div>
      <div className="sp-word">
        <div style={{fontWeight:800,fontSize:26,letterSpacing:"-0.03em",textAlign:"center"}}>EduGrade</div>
        <div style={{fontSize:11,color:"var(--text2)",textAlign:"center",letterSpacing:"0.14em",marginTop:3}}>STUDENT RESULT MANAGEMENT</div>
      </div>
    </div>
  );
};

// ─── Auth Page ────────────────────────────────────────────────────────────────
const AuthPage = ({ firebase, onAuth, showToast }) => {
  const [mode, setMode] = useState("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPass] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!email || (!password && mode !== "reset")) return showToast("⚠ Fill all fields");
    if (mode === "signup" && !name.trim()) return showToast("⚠ Enter your name");
    if (password.length < 6 && mode !== "reset") return showToast("⚠ Password min 6 chars");
    setLoading(true);
    try {
      if (mode === "login") {
        const cred = await firebase.auth.signInWithEmailAndPassword(email, password);
        const snap = await firebase.db.collection("users").doc(cred.user.uid).get();
        if (snap.exists && snap.data().blocked) {
          await firebase.auth.signOut();
          showToast("🚫 Your account has been blocked");
          setLoading(false); return;
        }
        showToast("✓ Welcome back!");
      } else if (mode === "signup") {
        const cred = await firebase.auth.createUserWithEmailAndPassword(email, password);
        await firebase.db.collection("users").doc(cred.user.uid).set({
          name: name.trim(), email, createdAt: new Date().toISOString(), blocked: false, uid: cred.user.uid,
        });
        await firebase.db.collection("adminNotifications").add({
          type: "newUser", name: name.trim(), email,
          uid: cred.user.uid, createdAt: new Date().toISOString(), read: false,
        });
        showToast("✓ Account created!");
      } else {
        await firebase.auth.sendPasswordResetEmail(email);
        showToast("✓ Reset email sent"); setMode("login");
      }
    } catch (e) { showToast("✗ " + (e.message?.replace("Firebase: ", "") || "Error")); }
    setLoading(false);
  };

  return (
    <div style={{
      minHeight: "100vh", display: "flex", alignItems: "center",
      justifyContent: "center", padding: "20px 16px",
      background: "radial-gradient(ellipse at 50% 0%, color-mix(in srgb, var(--sky) 8%, transparent) 0%, transparent 60%)",
      position: "relative", overflow: "hidden",
    }}>
      <div className="auth-blob" style={{ width: 300, height: 300, top: "-70px", left: "-90px", background: "var(--sky)", animation: "blobA 14s ease-in-out infinite" }} />
      <div className="auth-blob" style={{ width: 260, height: 260, bottom: "-60px", right: "-80px", background: "var(--indigo)", animation: "blobB 17s ease-in-out infinite" }} />
      <div className="auth-blob" style={{ width: 180, height: 180, top: "46%", right: "10%", background: "var(--green)", opacity: 0.16, animation: "blobA 20s ease-in-out infinite reverse" }} />
      <div style={{ width: "100%", maxWidth: 380, animation: "up 0.35s ease", position: "relative", zIndex: 1 }}>
        <div style={{ textAlign: "center", marginBottom: 30 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 16 }}>
            <EduGradeLogo size={72} />
          </div>
          <h1 style={{ fontSize: 28, fontWeight: 800, marginBottom: 5, letterSpacing: "-0.03em" }}>EduGrade</h1>
          <p style={{ color: "var(--text2)", fontSize: 13 }}>
            {mode === "login" ? "Sign in to your workspace" : mode === "signup" ? "Create your account" : "Reset your password"}
          </p>
        </div>

        <Card style={{ padding: 26 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {mode === "signup" && (
              <div><Label>Full Name</Label>
                <input placeholder="Your name" value={name} onChange={e => setName(e.target.value)} />
              </div>
            )}
            <div><Label>Email Address</Label>
              <input type="email" placeholder="you@example.com" value={email}
                onChange={e => setEmail(e.target.value)}
                onKeyDown={e => e.key === "Enter" && handleSubmit()} />
            </div>
            {mode !== "reset" && (
              <div><Label>Password</Label>
                <input type="password" placeholder="••••••••" value={password}
                  onChange={e => setPass(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleSubmit()} />
              </div>
            )}
            <Btn onClick={handleSubmit} loading={loading} style={{ width: "100%", marginTop: 4 }}>
              {mode === "login" ? "Sign In →" : mode === "signup" ? "Create Account →" : "Send Reset Email →"}
            </Btn>
          </div>

          <div style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 8, alignItems: "center" }}>
            {mode === "login" && (
              <>
                <button onClick={() => setMode("reset")} style={{
                  background: "none", border: "none", color: "var(--sky)",
                  fontSize: 12, cursor: "pointer", fontWeight: 600
                }}>Forgot password?</button>
                <div style={{ color: "var(--text2)", fontSize: 12.5 }}>
                  No account?{" "}
                  <span style={{ color: "var(--sky)", cursor: "pointer", fontWeight: 700 }}
                    onClick={() => setMode("signup")}>Sign up</span>
                </div>
              </>
            )}
            {mode !== "login" && (
              <div style={{ color: "var(--text2)", fontSize: 12.5 }}>
                <span style={{ color: "var(--sky)", cursor: "pointer", fontWeight: 700 }}
                  onClick={() => setMode("login")}>← Back to Sign In</span>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
};

// ─── Admin Panel ──────────────────────────────────────────────────────────────
// ─── Admin User Workspace (impersonation) ─────────────────────────────────────
const AdminUserWorkspace = ({ firebase, showToast, targetUser, onBack, onUserUpdated }) => {
  const [projects,            setProjects]            = useState([]);
  const [loading,             setLoading]             = useState(true);
  const [page,                setPage]                = useState("home"); // "home" | "entry" | "setup"
  const [activeProjectIndex,  setActiveProjectIndex]  = useState(null);
  const [renamingProject,     setRenamingProject]     = useState(null);
  const [renameValue,         setRenameValue]         = useState("");
  const [confirmModal,        setConfirmModal]        = useState(null);
  const [viewStudent,         setViewStudent]         = useState(null);
  const [saving,              setSaving]              = useState(false);

  // entry form
  const [studentName,    setStudentName]    = useState("");
  const [formErr, setFormErr] = useState(false);
  const [roll,           setRoll]           = useState("");
  const [subjectEntries, setSubjectEntries] = useState([]);

  // setup form
  const [institution,    setInstitution]    = useState("");
  const [className,      setClassName]      = useState("");
  const [examName,       setExamName]       = useState("");
  const [subjectCount,   setSubjectCount]   = useState("");
  const [subjectNames,   setSubjectNames]   = useState([]);
  const [numAssignments, setNumAssignments] = useState(1);
  const [assignOutOf,    setAssignOutOf]    = useState(20);
  const [passThreshold,  setPassThreshold]  = useState(33);
  const [subjectSettings,setSubjectSettings]= useState([]);

  // subject reorder — setup form (pre-creation) drag state
  const [setupDragIdx, setSetupDragIdx] = useState(null);
  const setupDragStartY = useRef(0);

  // subject reorder — existing project modal
  const [reorderModalOpen, setReorderModalOpen] = useState(false);
  const [reorderList,      setReorderList]      = useState([]); // [{origIndex, name}]
  const [dragIdx,          setDragIdx]           = useState(null);
  const dragStartY = useRef(0);

  const uid = targetUser.id;

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const snap = await firebase.db.collection("users").doc(uid)
          .collection("projects").orderBy("createdAt", "asc").get();
        setProjects(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      } catch (e) { showToast("✗ " + e.message); }
      setLoading(false);
    })();
  }, [uid]);

  const activeProject = projects[activeProjectIndex] ?? null;

  function freshEntries(proj) {
    return Array(proj.subjectCount || 0).fill(null).map(() => ({
      assignments: Array(proj.numAssignments || 1).fill(""),
      mcq: "", cq: "",
    }));
  }

  function calcSubject(entry, ss, proj) {
    const caFull = Number(ss.caFull ?? 30), examFull = Number(ss.examFull ?? 100), examPct = Number(ss.examPct ?? 70);
    const na = Number(proj.numAssignments || 1), aoof = Number(proj.assignOutOf || 20);
    const assignTotal = (entry.assignments || []).reduce((s, v) => s + Number(v || 0), 0);
    const ca    = Math.round(na * aoof > 0 ? (assignTotal / (na * aoof)) * caFull : 0);
    const mcq   = Number(entry.mcq || 0), cq = Number(entry.cq || 0);
    const rawExam = mcq + cq;
    const b     = Math.round(rawExam * (examPct / 100) + 1e-9);
    const ab    = ca + b;
    const subFull = caFull + (examPct / 100) * examFull;
    const pct   = subFull > 0 ? (ab / subFull) * 100 : 0;
    return { ca, mcq, cq, rawExam, b, ab, subFull, pct, assignTotal, assignments: entry.assignments || [] };
  }

  function calcStudent(entries, proj) {
    const scale = proj?.gradingScale || null;
    const gpFn = makeGetGP(scale), gradeFn = makeGetGrade(scale);
    const thresh = proj?.passThreshold ?? 33;
    const ss = proj?.subjectSettings || [];
    const subResults = entries.map((entry, i) => {
      const s = ss[i] || { caFull: 30, examFull: 100, examPct: 70 };
      const r = calcSubject(entry, s, proj);
      // Exam component (MCQ+CQ, before the examPct scaling) must independently
      // clear the pass threshold against the exam's full marks — a student
      // can't pass a subject on CA marks alone if their raw exam score is
      // below the threshold, even if the combined mark clears it.
      const examFullN   = Number(s.examFull ?? 100);
      const examOnlyPct = examFullN > 0 ? (r.rawExam / examFullN) * 100 : 0;
      const examPassed  = examOnlyPct >= Number(thresh);
      const overallPassed = r.pct >= Number(thresh);
      const pass  = examPassed && overallPassed;
      const gp    = pass ? gpFn(r.pct) : 0;
      const grade = pass ? gradeFn(gp) : "F";
      return { ...r, gp, grade, pass, examOnlyPct };
    });
    const total   = Math.round(subResults.reduce((s, r) => s + r.ab, 0));
    const fail    = subResults.some(r => !r.pass);
    const avgGP   = subResults.reduce((s, r) => s + r.gp, 0) / (subResults.length || 1);
    const gpa     = fail ? 0 : Math.min(parseFloat(avgGP.toFixed(2)), 5);
    const grade   = fail ? "F" : makeGetGrade(scale)(gpa);
    return { gpa, grade, total, subResults, status: fail ? "FAIL" : "PASS" };
  }

  const getSS = (i) => ({ caFull: 30, examFull: 100, examPct: 70, ...(subjectSettings[i] || {}) });

  // ── Subject reorder: setup form (pre-creation, plain local-state swap) ──
  const moveSetupSubject = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= Number(subjectCount)) return;
    const namesArr = [...subjectNames]; const setsArr = [...subjectSettings];
    const [nMoved] = namesArr.splice(idx, 1); namesArr.splice(target, 0, nMoved);
    const [sMoved] = setsArr.splice(idx, 1); setsArr.splice(target, 0, sMoved);
    setSubjectNames(namesArr); setSubjectSettings(setsArr);
  };
  const handleSetupPointerDown = (idx) => (e) => {
    setSetupDragIdx(idx); setupDragStartY.current = e.clientY;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const handleSetupPointerMove = (e) => {
    if (setupDragIdx === null) return;
    const deltaY = e.clientY - setupDragStartY.current;
    const itemHeight = 150; // approx row height incl. margin
    if (Math.abs(deltaY) >= itemHeight) {
      const shift = deltaY > 0 ? 1 : -1;
      const target = setupDragIdx + shift;
      if (target >= 0 && target < Number(subjectCount)) {
        moveSetupSubject(setupDragIdx, shift);
        setSetupDragIdx(target); setupDragStartY.current = e.clientY;
      }
    }
  };
  const handleSetupPointerUp = () => setSetupDragIdx(null);

  // ── Subject reorder: existing project (modal + Firestore transaction) ──
  const openReorderModal = () => {
    const full = Array.from({ length: activeProject.subjectCount || 0 }, (_, i) => ({
      origIndex: i, name: (activeProject.subjectNames?.[i] || "").trim() || `Subject ${i + 1}`,
    }));
    setReorderList(full); setReorderModalOpen(true);
  };
  const moveReorderItem = (idx, dir) => {
    setReorderList(prev => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const arr = [...prev];
      const [moved] = arr.splice(idx, 1); arr.splice(target, 0, moved);
      return arr;
    });
  };
  const handleReorderPointerDown = (idx) => (e) => {
    setDragIdx(idx); dragStartY.current = e.clientY;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const handleReorderPointerMove = (e) => {
    if (dragIdx === null) return;
    const deltaY = e.clientY - dragStartY.current;
    const itemHeight = 56;
    if (Math.abs(deltaY) >= itemHeight) {
      const shift = deltaY > 0 ? 1 : -1;
      const target = dragIdx + shift;
      if (target >= 0 && target < reorderList.length) {
        moveReorderItem(dragIdx, shift);
        setDragIdx(target); dragStartY.current = e.clientY;
      }
    }
  };
  const handleReorderPointerUp = () => setDragIdx(null);
  const saveReorderOrder = async () => {
    const newOrder = reorderList.map(it => it.origIndex);
    const newNames = reorderList.map(it => it.name);
    setSaving(true);
    try {
      const result = await firebase.db.reorderSubjects(uid, activeProject.id, newOrder, newNames);
      const pr = { ...activeProject, ...result };
      const updated = [...projects]; updated[activeProjectIndex] = pr;
      setProjects(updated);
      setSubjectEntries(freshEntries(pr));
      setViewStudent(null);
      setReorderModalOpen(false);
      showToast("✓ Subject order updated");
    } catch (e) { showToast("✗ " + e.message); }
    setSaving(false);
  };

  // ── Project CRUD ───────────────────────────────────────────────────────────────
  const createProject = async () => {
    if (!examName.trim() || !subjectCount) return showToast("⚠ Fill exam name and subject count");
    const n = Number(subjectCount);
    if (n < 1 || n > 20) return showToast("⚠ Subjects: 1–20");
    setSaving(true);
    try {
      const finalSettings = Array(n).fill(null).map((_, i) => ({
        caFull: Number(subjectSettings[i]?.caFull ?? 30),
        examFull: Number(subjectSettings[i]?.examFull ?? 100),
        examPct: Number(subjectSettings[i]?.examPct ?? 70),
      }));
      const np = {
        institution: institution.trim(), className: className.trim(),
        examName: examName.trim(), subjectCount: n,
        subjectNames: Array.from({ length: n }, (_, i) => (subjectNames[i] || "").trim() || `Subject ${i + 1}`),
        numAssignments: Number(numAssignments) || 1,
        assignOutOf: Number(assignOutOf) || 20,
        passThreshold: Number(passThreshold) || 33,
        subjectSettings: finalSettings, gradingScale: null,
        students: [], createdAt: new Date().toISOString(),
      };
      const ref = await firebase.db.collection("users").doc(uid).collection("projects").add(np);
      const newP = { ...np, id: ref.id };
      const updated = [...projects, newP];
      setProjects(updated);
      setActiveProjectIndex(updated.length - 1);
      setSubjectEntries(freshEntries(newP));
      setInstitution(""); setClassName(""); setExamName(""); setSubjectCount("");
      setSubjectNames([]); setSubjectSettings([]); setNumAssignments(1); setAssignOutOf(20); setPassThreshold(33);
      setPage("entry"); showToast("✓ Project created");
    } catch (e) { showToast("✗ " + e.message); }
    setSaving(false);
  };

  const deleteProject = (id) => {
    setConfirmModal({ title: "Delete Project", msg: "Delete this project and ALL student data?", ok: "Delete", onOk: async () => {
      setConfirmModal(null);
      try {
        await firebase.db.collection("users").doc(uid).collection("projects").doc(id).delete();
        const updated = projects.filter(p => p.id !== id);
        setProjects(updated);
        if (activeProject?.id === id) { setActiveProjectIndex(null); setPage("home"); }
        showToast("✓ Deleted");
      } catch (e) { showToast("✗ " + e.message); }
    }});
  };

  const renameProject = async (id, newName) => {
    if (!newName.trim()) return showToast("⚠ Name required");
    try {
      await firebase.db.collection("users").doc(uid).collection("projects").doc(id).update({ examName: newName.trim() });
      setProjects(prev => prev.map(p => p.id === id ? { ...p, examName: newName.trim() } : p));
      setRenamingProject(null); setRenameValue(""); showToast("✓ Renamed");
    } catch (e) { showToast("✗ " + e.message); }
  };

  // ── Student CRUD ───────────────────────────────────────────────────────────────
  const addStudent = () => {
    if (!activeProject) return;
    if (!studentName.trim() || !roll.trim()) { setFormErr(true); return showToast("⚠ Name & Roll required"); }
    const rollKey = roll.trim();
    const existing = activeProject.students.find(s => String(s.roll) === rollKey);
    if (existing) {
      setConfirmModal({ title: "Update Student?", msg: `Roll ${rollKey} (${existing.name}) is already saved. Replace the saved marks with these new ones?`, ok: "Update", variant: "primary", onOk: () => commitStudent() });
      return;
    }
    commitStudent();
  };

  const commitStudent = async () => {
    if (!activeProject) return;
    if (!studentName.trim() || !roll.trim()) { setFormErr(true); return showToast("⚠ Name & Roll required"); }
    const { gpa, grade, total, subResults, status } = calcStudent(subjectEntries, activeProject);
    const obj = { name: studentName.trim(), roll: roll.trim(), gpa, grade, total, status, subjectResults: subResults, finalMarks: subResults.map(r => r.ab) };
    setSaving(true);
    try {
      let confirmedUpdate = true;
      const nextStudents = await firebase.db.mutateStudents(uid, activeProject.id, (current) => {
        const list = [...current];
        const idx = list.findIndex(s => s.roll === obj.roll);
        if (idx !== -1) {
          
          list[idx] = obj;
        } else { list.push(obj); }
        return list;
      });
      if (!confirmedUpdate) { setSaving(false); return; }
      const pr = { ...activeProject, students: nextStudents };
      const updated = [...projects]; updated[activeProjectIndex] = pr;
      setProjects(updated); setViewStudent(obj);
      setStudentName(""); setRoll(""); setSubjectEntries(freshEntries(activeProject));
      showToast(typeof navigator!=="undefined"&&!navigator.onLine?"✓ Saved offline — will sync":"✓ Saved");
    } catch (e) { showToast("✗ " + e.message); }
    setSaving(false);
  };

  const deleteStudent = (rollNo) => {
    setConfirmModal({ title: "Remove Student", msg: "Remove this student permanently?", ok: "Remove", onOk: async () => {
      setConfirmModal(null);
      try {
        const nextStudents = await firebase.db.mutateStudents(uid, activeProject.id, (current) => current.filter(s => s.roll !== rollNo));
        const pr = { ...activeProject, students: nextStudents };
        const updated = [...projects]; updated[activeProjectIndex] = pr;
        setProjects(updated);
        if (viewStudent?.roll === rollNo) setViewStudent(null);
        showToast("✓ Student removed");
      } catch (e) { showToast("✗ " + e.message); }
    }});
  };

  const meritRanks   = activeProject ? getMeritRank(activeProject.students) : {};
  const sortedByRoll = activeProject ? [...activeProject.students].sort((a, b) => String(a.roll).localeCompare(String(b.roll), undefined, { numeric: true })) : [];

  // ── UI ─────────────────────────────────────────────────────────────────────────
  const [adminTab, setAdminTab] = useState("entry"); // "entry" | "stats" | "merit"
  const [tieModalOpen, setTieModalOpen] = useState(false);
  const saveTieOrder = async (updates) => {
    setSaving(true);
    try {
      const next = await firebase.db.mutateStudents(uid, activeProject.id, (current) => current.map(s => {
        const key = String(s.roll);
        if (!(key in updates)) return s;
        const copy = { ...s };
        delete copy.tieOrder;
        return updates[key] == null ? copy : { ...copy, tieOrder: updates[key] };
      }));
      const updated = [...projects]; updated[activeProjectIndex] = { ...activeProject, students: next };
      setProjects(updated); setTieModalOpen(false); showToast("✓ Merit order updated");
    } catch (e) { showToast("✗ " + e.message); }
    setSaving(false);
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 5500, background: "var(--bg)", display: "flex", flexDirection: "column", overflowY: "auto" }}>
      {/* Admin impersonation banner */}
      <div style={{ background: "linear-gradient(90deg,#f59e0b,#fb923c)", padding: "8px 16px", display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
        <button onClick={onBack} style={{ background: "rgba(0,0,0,0.2)", border: "none", borderRadius: 8, color: "#fff", padding: "4px 10px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>← Users</button>
        <div style={{ flex: 1, fontSize: 11.5, fontWeight: 700, color: "#fff" }}>
          <span style={{display:"inline-flex",verticalAlign:"-2px",marginRight:6}}><IcoEye s={14}/></span>Viewing as <span style={{ fontWeight: 800 }}>{targetUser.name || targetUser.email}</span>
        </div>
        {targetUser.email !== ADMIN_EMAIL && (
          <button onClick={async () => {
            const newBlocked = !targetUser.blocked;
            try {
              await firebase.db.collection("users").doc(uid).update({ blocked: newBlocked });
              showToast(newBlocked ? "🚫 User blocked" : "✓ User unblocked");
              onUserUpdated?.({ ...targetUser, blocked: newBlocked });
            } catch (e) { showToast("✗ " + e.message); }
          }} style={{ background: targetUser.blocked ? "#10b981" : "#ef4444", border: "none", borderRadius: 8, color: "#fff", padding: "4px 10px", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
            {targetUser.blocked ? "Unblock" : "Block"}
          </button>
        )}
      </div>

      {confirmModal && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 24px" }}>
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 20, padding: 24, width: "100%", maxWidth: 340, animation: "up 0.2s ease" }}>
            <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 8 }}>{confirmModal.title}</div>
            <div style={{ color: "var(--text2)", fontSize: 13, marginBottom: 20, lineHeight: 1.5 }}>{confirmModal.msg}</div>
            <div style={{ display: "flex", gap: 10 }}>
              <Btn variant="ghost" onClick={() => setConfirmModal(null)} style={{ flex: 1 }}>Cancel</Btn>
              <Btn variant={confirmModal.variant || "danger"} onClick={() => { setConfirmModal(null); confirmModal.onOk(); }} style={{ flex: 1 }}>{confirmModal.ok}</Btn>
            </div>
          </div>
        </div>
      )}

      {renamingProject && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", zIndex: 999, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 20px" }}>
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 20, padding: 24, width: "100%", maxWidth: 380 }}>
            <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 16 }}>Rename Project</div>
            <input autoFocus value={renameValue} onChange={e => setRenameValue(e.target.value)} onKeyDown={e => e.key === "Enter" && renameProject(renamingProject, renameValue)} placeholder="Project name" style={{ marginBottom: 14 }} />
            <div style={{ display: "flex", gap: 10 }}>
              <Btn variant="secondary" onClick={() => setRenamingProject(null)} style={{ flex: 1 }}>Cancel</Btn>
              <Btn onClick={() => renameProject(renamingProject, renameValue)} style={{ flex: 1 }}>Save</Btn>
            </div>
          </div>
        </div>
      )}

      <div style={{ maxWidth: 520, margin: "0 auto", padding: "0 16px 120px", width: "100%" }}>

        {/* ── HOME ── */}
        {page === "home" && (
          <div style={{ animation: "up 0.28s ease", paddingTop: 20 }}>
            <div style={{ marginBottom: 20 }}>
              <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--sky)", marginBottom: 6 }}>Dashboard</div>
              <h1 style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-0.02em", marginBottom: 2 }}>{targetUser.name || "—"}'s Projects</h1>
              <p style={{ color: "var(--text2)", fontSize: 12 }}>{targetUser.email}</p>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>Projects ({projects.length})</div>
              <Btn size="sm" onClick={() => setPage("setup")}>+ New</Btn>
            </div>
            {loading ? <Spinner /> : projects.length === 0 ? (
              <div style={{ textAlign: "center", padding: "48px 24px", background: "var(--surface)", border: "1.5px dashed var(--border)", borderRadius: 20 }}>
                <div style={{ fontSize: 40, marginBottom: 12 }}>📋</div>
                <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 8 }}>No projects yet</div>
                <Btn onClick={() => setPage("setup")}>＋ New Project</Btn>
              </div>
            ) : projects.map((p, i) => {
              const pass = p.students.filter(s => s.status === "PASS").length;
              const passRate = p.students.length ? ((pass / p.students.length) * 100).toFixed(0) : 0;
              const accent = ["#38bdf8","#a78bfa","#34d399","#fb923c","#f472b6","#facc15"][i % 6];
              return (
                <div key={p.id} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderLeft: `3px solid ${accent}`, borderRadius: 16, marginBottom: 9, overflow: "hidden" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 16px" }}>
                    <div style={{ width: 46, height: 46, borderRadius: 14, flexShrink: 0, background: `color-mix(in srgb,${accent} 12%,var(--surface2))`, border: `1px solid color-mix(in srgb,${accent} 20%,var(--border))`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <IcoDoc s={22} c={accent} />
                    </div>
                    <div onClick={() => { setActiveProjectIndex(i); setSubjectEntries(freshEntries(p)); setViewStudent(null); setPage("entry"); }} style={{ flex: 1, cursor: "pointer" }}>
                      <div style={{ fontWeight: 700, fontSize: 14.5, marginBottom: 2 }}>{p.examName}</div>
                      <div style={{ color: "var(--text2)", fontSize: 12 }}>
                        {p.institution && <span>{p.institution}{p.className ? " · " + p.className : ""} · </span>}
                        {p.students.length} students · {p.subjectCount} subjects
                        {p.students.length > 0 && <span style={{ marginLeft: 8, color: "var(--green)", fontWeight: 600 }}>{passRate}% pass</span>}
                      </div>
                      {p.students.length > 0 && (
                        <div style={{ height: 3, borderRadius: 2, background: "var(--border)", marginTop: 7, overflow: "hidden" }}>
                          <div style={{ height: 3, borderRadius: 2, background: "var(--green)", width: `${passRate}%`, transition: "width 0.8s ease" }} />
                        </div>
                      )}
                    </div>
                  </div>
                  <div style={{ display: "flex", borderTop: "1px solid var(--border)" }}>
                    {[
                      { icon: <IcoPencil s={14}/>, label: "Rename", action: () => { setRenamingProject(p.id); setRenameValue(p.examName); } },
                      { icon: <IcoTrash s={14}/>, label: "Delete", action: () => deleteProject(p.id), danger: true },
                    ].map(({ icon, label, action, danger }) => (
                      <button key={label} onClick={e => { e.stopPropagation(); action(); }} style={{ flex: 1, padding: "8px 2px", border: "none", background: "transparent", color: danger ? "var(--red)" : "var(--text2)", fontSize: 10.5, fontWeight: 600, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 2, borderRight: label !== "Delete" ? "1px solid var(--border)" : undefined }}>
                        <span style={{ display: "flex" }}>{icon}</span><span>{label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ── SETUP ── */}
        {page === "setup" && (
          <div style={{ animation: "up 0.28s ease", paddingTop: 20 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
              <button onClick={() => setPage("home")} style={{ background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 10, padding: "6px 12px", fontSize: 12, fontWeight: 700, color: "var(--text2)", cursor: "pointer" }}>← Back</button>
              <h2 style={{ fontWeight: 800, fontSize: 18, letterSpacing: "-0.02em" }}>New Project</h2>
            </div>
            <Card style={{ marginBottom: 14 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div><Label>Exam / Project Name ✱</Label><input placeholder="e.g. Annual Exam 2025" value={examName} onChange={e => setExamName(e.target.value)} /></div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div><Label>Institution</Label><input placeholder="School name" value={institution} onChange={e => setInstitution(e.target.value)} /></div>
                  <div><Label>Class / Grade</Label><input placeholder="e.g. Class 6" value={className} onChange={e => setClassName(e.target.value)} /></div>
                </div>
                <div><Label>Number of Subjects ✱</Label>
                  <input type="number" placeholder="e.g. 5" value={subjectCount} min={1} max={20} onChange={e => {
                    setSubjectCount(e.target.value);
                    const n = Number(e.target.value);
                    setSubjectNames(Array(n).fill(""));
                    setSubjectSettings(Array(n).fill(null).map(() => ({ caFull: 30, examFull: 100, examPct: 70 })));
                  }} />
                </div>
              </div>
            </Card>
            {subjectCount && Number(subjectCount) >= 1 && (
              <Card style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 10 }}>Subjects <span style={{opacity:0.7,textTransform:"none",letterSpacing:0}}>· drag ⠿ or use arrows to reorder</span></div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }} onPointerMove={handleSetupPointerMove} onPointerUp={handleSetupPointerUp} onPointerLeave={handleSetupPointerUp}>
                  {Array(Number(subjectCount)).fill(null).map((_, i) => {
                    const ss = getSS(i);
                    return (
                      <div key={i} style={{ background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 14, padding: "14px 16px", transition:"border-color 0.2s", position:"relative", overflow:"hidden", opacity: setupDragIdx===i?0.6:1 }}>
                        <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:12}}>
                          <div onPointerDown={handleSetupPointerDown(i)} style={{cursor:"grab",touchAction:"none",fontSize:16,color:"var(--text3)",padding:"2px 4px",flexShrink:0,userSelect:"none"}}>⠿</div>
                          <div style={{width:22,height:22,borderRadius:7,background:"color-mix(in srgb,var(--sky) 16%,var(--surface))",color:"var(--sky)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:10,fontWeight:800,flexShrink:0}}>{i+1}</div>
                          <input placeholder={`Subject ${i + 1} name`} value={subjectNames[i] || ""} onChange={e => { const u = [...subjectNames]; u[i] = e.target.value; setSubjectNames(u); }} style={{ margin:0 }} />
                          <div style={{display:"flex",flexDirection:"column",gap:2,flexShrink:0}}>
                            <button onClick={() => moveSetupSubject(i, -1)} disabled={i===0} style={{background:"var(--surface3)",border:"1px solid var(--border)",borderRadius:5,color:"var(--text2)",width:22,height:16,fontSize:9,cursor:i===0?"default":"pointer",opacity:i===0?0.35:1,lineHeight:"1"}}>▲</button>
                            <button onClick={() => moveSetupSubject(i, 1)} disabled={i===Number(subjectCount)-1} style={{background:"var(--surface3)",border:"1px solid var(--border)",borderRadius:5,color:"var(--text2)",width:22,height:16,fontSize:9,cursor:i===Number(subjectCount)-1?"default":"pointer",opacity:i===Number(subjectCount)-1?0.35:1,lineHeight:"1"}}>▼</button>
                          </div>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                          <div>
                            <div style={{ fontSize: 9.5, fontWeight: 700, color: "#818cf8", letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 4 }}>CA Full</div>
                            <input type="number" value={ss.caFull??30} min={0} onChange={e=>{ const u=[...subjectSettings]; u[i]={...(u[i]||{caFull:30,examFull:100,examPct:70}),caFull:e.target.value}; setSubjectSettings(u); }} style={{ textAlign: "center" }} />
                          </div>
                          <div>
                            <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--sky)", letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 4 }}>Exam Full</div>
                            <input type="number" value={ss.examFull??100} min={1} onChange={e=>{ const u=[...subjectSettings]; u[i]={...(u[i]||{caFull:30,examFull:100,examPct:70}),examFull:e.target.value}; setSubjectSettings(u); }} style={{ textAlign: "center" }} />
                          </div>
                          <div>
                            <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--amber)", letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 4 }}>Exam %</div>
                            <input type="number" value={ss.examPct??70} min={0} max={100} onChange={e=>{ const u=[...subjectSettings]; u[i]={...(u[i]||{caFull:30,examFull:100,examPct:70}),examPct:e.target.value}; setSubjectSettings(u); }} style={{ textAlign: "center" }} />
                          </div>
                        </div>
                        <div style={{marginTop:10,fontSize:11,color:"var(--text2)",display:"flex",gap:12,flexWrap:"wrap",paddingTop:8,borderTop:"1px solid var(--border)"}}>
                          <span>CA: <b style={{color:"#818cf8"}}>{ss.caFull??30}</b></span>
                          <span>B: <b style={{color:"var(--amber)"}}>{((Number(ss.examPct)||70)/100*(Number(ss.examFull)||100)).toFixed(0)}</b></span>
                          <span>Max: <b style={{color:"var(--sky)"}}>{Math.round(Number(ss.caFull??30)+((Number(ss.examPct)||70)/100)*Number(ss.examFull||100))}</b></span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            )}
            <Card style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text2)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 10 }}>CA Settings</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontSize: 12, color: "var(--text2)", flex: 1 }}>Number of Assignments</span>
                  <input type="number" value={numAssignments} min={1} max={10} onChange={e => setNumAssignments(Math.max(1, Number(e.target.value)))} style={{ width: 70, textAlign: "center" }} />
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontSize: 12, color: "var(--text2)", flex: 1 }}>Full Marks per Assignment</span>
                  <input type="number" value={assignOutOf} min={1} onChange={e => setAssignOutOf(Number(e.target.value))} style={{ width: 70, textAlign: "center" }} />
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontSize: 12, color: "var(--text2)", flex: 1 }}>Pass Threshold (%)</span>
                  <input type="number" value={passThreshold} min={0} max={100} onChange={e => setPassThreshold(Number(e.target.value))} style={{ width: 70, textAlign: "center" }} />
                </div>
              </div>
            </Card>
            <Btn onClick={createProject} loading={saving} style={{ width: "100%", marginBottom: 80 }} size="lg">Create Project →</Btn>
          </div>
        )}

        {/* ── ENTRY ── */}
        {page === "entry" && adminTab === "entry" && (
          <div style={{ animation: "up 0.28s ease", paddingTop: 20 }}>
            {!activeProject ? (
              <div style={{ textAlign: "center", padding: "60px 0" }}>
                <div style={{ color: "var(--text2)", marginBottom: 16 }}>No project selected</div>
                <Btn onClick={() => setPage("home")}>← Go Home</Btn>
              </div>
            ) : (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
                  <button onClick={() => { setPage("home"); setViewStudent(null); }} style={{ background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 10, padding: "6px 12px", fontSize: 12, fontWeight: 700, color: "var(--text2)", cursor: "pointer" }}>← Projects</button>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 800, fontSize: 15, letterSpacing: "-0.01em" }}>{activeProject.examName}</div>
                    <div style={{ color: "var(--text2)", fontSize: 11 }}>{[activeProject.institution, activeProject.className].filter(Boolean).join(" · ") || "Mark Entry"}</div>
                  </div>
                  <button onClick={openReorderModal} style={{ background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 10, padding: "6px 10px", fontSize: 12, fontWeight: 700, color: "var(--sky)", cursor: "pointer", flexShrink: 0 }}>🔀 Reorder</button>
                </div>

                {reorderModalOpen && (
                  <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 9999 }} onClick={() => setReorderModalOpen(false)}>
                    <div onClick={e => e.stopPropagation()} style={{ background: "var(--surface)", borderRadius: "20px 20px 0 0", padding: 20, width: "100%", maxWidth: 480, maxHeight: "80vh", overflowY: "auto", border: "1px solid var(--border)", borderBottom: "none" }}>
                      <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 4 }}>Reorder Subjects</div>
                      <div style={{ fontSize: 11.5, color: "var(--text2)", marginBottom: 14 }}>Drag ⠿ or use the arrows. This updates the order everywhere — entry page, marksheet, and every student already saved.</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }} onPointerMove={handleReorderPointerMove} onPointerUp={handleReorderPointerUp} onPointerLeave={handleReorderPointerUp}>
                        {reorderList.map((item, i) => (
                          <div key={item.origIndex} style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 12, padding: "10px 12px", opacity: dragIdx===i?0.6:1 }}>
                            <div onPointerDown={handleReorderPointerDown(i)} style={{cursor:"grab",touchAction:"none",fontSize:16,color:"var(--text3)",userSelect:"none"}}>⠿</div>
                            <div style={{width:20,height:20,borderRadius:6,background:"color-mix(in srgb,var(--sky) 16%,var(--surface))",color:"var(--sky)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:10,fontWeight:800,flexShrink:0}}>{i+1}</div>
                            <div style={{flex:1,fontSize:13,fontWeight:600}}>{item.name}</div>
                            <button onClick={() => moveReorderItem(i, -1)} disabled={i===0} style={{background:"var(--surface3)",border:"1px solid var(--border)",borderRadius:6,color:"var(--text2)",width:26,height:22,fontSize:11,cursor:i===0?"default":"pointer",opacity:i===0?0.35:1}}>▲</button>
                            <button onClick={() => moveReorderItem(i, 1)} disabled={i===reorderList.length-1} style={{background:"var(--surface3)",border:"1px solid var(--border)",borderRadius:6,color:"var(--text2)",width:26,height:22,fontSize:11,cursor:i===reorderList.length-1?"default":"pointer",opacity:i===reorderList.length-1?0.35:1}}>▼</button>
                          </div>
                        ))}
                      </div>
                      <div style={{ display: "flex", gap: 10 }}>
                        <Btn variant="secondary" onClick={() => setReorderModalOpen(false)} style={{ flex: 1 }}>Cancel</Btn>
                        <Btn onClick={saveReorderOrder} loading={saving} style={{ flex: 1 }}>Save Order</Btn>
                      </div>
                    </div>
                  </div>
                )}

                {/* Add Student Card */}
                <Card style={{ marginBottom: 14, borderRadius: 14 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 14 }}>+ Add / Update Student</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
                    <div><Label>Student Name</Label><input placeholder="Full name" value={studentName} className={formErr&&!studentName.trim()?"err":undefined} aria-invalid={formErr&&!studentName.trim()} onChange={e => setStudentName(e.target.value)} /></div>
                    <div><Label>Roll No.</Label><input placeholder="Roll" value={roll} className={formErr&&!roll.trim()?"err":undefined} aria-invalid={formErr&&!roll.trim()} onChange={e => setRoll(e.target.value)} /></div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
                    {Array(activeProject.subjectCount).fill(null).map((_, si) => {
                      const subName = activeProject.subjectNames?.[si] || `Subject ${si + 1}`;
                      const ss = activeProject.subjectSettings?.[si] || { caFull: 30, examFull: 100, examPct: 70 };
                      const entry = subjectEntries[si] || { assignments: [], mcq: "", cq: "" };
                      const na = activeProject.numAssignments || 1, aoof = activeProject.assignOutOf || 20;
                      const r = calcSubject(entry, ss, activeProject);
                      const gpFn = makeGetGP(activeProject.gradingScale || null);
                      const gradeFn = makeGetGrade(activeProject.gradingScale || null);
                      const grLive = gradeFn(gpFn(r.pct));
                      const examFullLive   = Number(ss.examFull ?? 100);
                      const examOnlyPctLive = examFullLive > 0 ? (r.rawExam / examFullLive) * 100 : 0;
                      const passLive = r.pct >= (activeProject.passThreshold ?? 33) && examOnlyPctLive >= (activeProject.passThreshold ?? 33);
                      const subFull = Number(ss.caFull) + ((Number(ss.examPct) || 70) / 100) * Number(ss.examFull || 100);
                      return (
                        <div key={si} style={{ background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 14, overflow: "hidden" }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 14px", borderBottom: "1px solid var(--border)", background: "var(--surface3)" }}>
                            <div style={{ fontWeight: 700, fontSize: 13 }}>{subName}</div>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <span style={{ fontSize: 11, color: "var(--text2)" }}>/{Math.round(subFull)}</span>
                              <span style={{ fontWeight: 800, fontSize: 14, color: gradeColor(grLive), fontFamily: "var(--font-mono)" }}>{grLive}</span>
                              <span style={{ fontWeight: 700, fontSize: 13, color: "var(--sky)", fontFamily: "var(--font-mono)" }}>{r.ab}</span>
                              <Pill color={passLive ? "var(--green)" : "var(--red)"}>{passLive ? "P" : "F"}</Pill>
                            </div>
                          </div>
                          <div style={{ padding: "8px 12px", display: "flex", flexDirection: "column", gap: 6 }}>
                            {Array(na).fill(null).map((_, ai) => (
                              <div key={ai} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                <span style={{ fontSize: 11, color: "var(--indigo)", fontWeight: 600, minWidth: 80 }}>Assignment {ai + 1}</span>
                                <input type="number" placeholder="0" min={0} max={aoof}
                                  value={(entry.assignments || [])[ai] ?? ""}
                                  onChange={e => setSubjectEntries(prev => prev.map((en, s) => {
                                    if (s !== si) return en;
                                    const a = [...(en.assignments || [])]; a[ai] = clampMark(e.target.value, aoof);
                                    return { ...en, assignments: a };
                                  }))}
                                  style={{ flex: 1, textAlign: "center" }} />
                                <span style={{ fontSize: 11, color: "var(--text3)", minWidth: 28 }}>/{aoof}</span>
                              </div>
                            ))}
                            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              <span style={{ fontSize: 11.5, color: "var(--sky)", fontWeight: 600, minWidth: 90 }}>MCQ / Oral</span>
                              <input type="number" placeholder="0" min={0} value={entry.mcq ?? ""} onChange={e => setSubjectEntries(prev => prev.map((en, s) => s === si ? { ...en, mcq: clampMark(e.target.value, ss.examFull || 100) } : en))} style={{ flex: 1, textAlign: "center" }} />
                              <span style={{ fontSize: 11, color: "var(--text3)", minWidth: 28 }}>/{ss.examFull || 100}</span>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              <span style={{ fontSize: 11.5, color: "var(--amber)", fontWeight: 600, minWidth: 90 }}>CQ / Written</span>
                              <input type="number" placeholder="0" min={0} value={entry.cq ?? ""} onChange={e => setSubjectEntries(prev => prev.map((en, s) => s === si ? { ...en, cq: clampMark(e.target.value, ss.examFull || 100) } : en))} style={{ flex: 1, textAlign: "center" }} />
                              <span style={{ fontSize: 11, color: "var(--text3)", minWidth: 28 }}>/{ss.examFull || 100}</span>
                            </div>
                            <div style={{borderTop:"1px solid var(--border)",paddingTop:9,marginTop:2}}>
                                  <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:6}}>
                                    {[
                                      {l:"Assign",v:`${r.assignTotal}/${na*aoof}`,c:"#818cf8"},
                                      {l:"CA",v:r.ca,c:"#818cf8"},
                                      {l:"Exam",v:r.rawExam,c:"var(--sky)"},
                                      {l:"B",v:r.b,c:"var(--amber)"},
                                    ].map(({l,v,c})=>(
                                      <div key={l} style={{padding:"2px 4px",textAlign:"left"}}>
                                        <div style={{fontSize:8.5,fontWeight:700,letterSpacing:"0.09em",textTransform:"uppercase",color:"var(--text2)",marginBottom:3}}>{l}</div>
                                        <div style={{fontSize:12.5,fontWeight:700,color:"var(--text)",fontFamily:"var(--font-mono)",lineHeight:1.1}}>{v}</div>
                                      </div>
                                    ))}
                                  </div>
                                  <div style={{marginTop:10}}>
                                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",marginBottom:5}}>
                                      <span style={{fontSize:10.5,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase",color:"var(--text2)"}}>Total <b style={{color:"var(--green)",fontFamily:"var(--font-mono)",fontSize:13,letterSpacing:0}}>{r.ab}/{Math.round(r.subFull)}</b></span>
                                      <span style={{fontSize:13,fontWeight:800,fontFamily:"var(--font-mono)",color:(r.pct>=0&&r.pct<(activeProject.passThreshold??33))?"var(--red)":"var(--green)"}}>{r.pct.toFixed(1)}%</span>
                                    </div>
                                    <div style={{height:4,borderRadius:2,background:"var(--border)",overflow:"hidden"}}>
                                      <div style={{height:4,borderRadius:2,width:`${Math.min(r.pct,100)}%`,background:(r.pct<(activeProject.passThreshold??33))?"var(--red)":"var(--green)",transition:"width 0.4s ease"}}/>
                                    </div>
                                  </div>
                                </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <Btn onClick={addStudent} loading={saving} style={{ width: "100%" }} size="lg">Save Student</Btn>
                </Card>

                {/* Student list */}
                {sortedByRoll.length > 0 && (
                  <Card style={{ padding: 0, borderRadius: 14, overflow: "hidden", marginBottom: 14 }}>
                    <div style={{ padding: "14px 16px 10px", fontWeight: 700, fontSize: 13, borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                      <span>Students ({sortedByRoll.length})</span>
                      <Btn variant="sky" size="sm" onClick={() => downloadAllMarksheetsZip(activeProject, showToast)}><IcoZip s={14}/> All Marksheets (ZIP)</Btn>
                    </div>
                    {sortedByRoll.map(s => {
                      const rank = meritRanks[s.roll];
                      const isViewing = viewStudent?.roll === s.roll;
                      return (
                        <div key={s.roll}>
                          <div onClick={() => setViewStudent(isViewing ? null : s)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", cursor: "pointer", background: isViewing ? "color-mix(in srgb,var(--sky) 6%,var(--surface))" : undefined, borderBottom: "1px solid var(--border)" }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontWeight: 700, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</div>
                              <div style={{ color: "var(--text2)", fontSize: 11 }}>Roll: {s.roll} · #{rank} merit</div>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                              <span style={{ fontWeight: 800, fontSize: 14, color: gradeColor(s.grade), fontFamily: "var(--font-mono)" }}>{s.gpa}</span>
                              <Pill color={gradeColor(s.grade)}>{s.grade}</Pill>
                              <Pill color={s.status === "PASS" ? "var(--green)" : "var(--red)"}>{s.status}</Pill>
                            </div>
                          </div>
                          {isViewing && (
                            <div style={{ padding: "10px 16px 14px", background: "var(--surface2)", borderBottom: "1px solid var(--border)" }}>
                              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
                                {(s.subjectResults || []).map((sr, si) => (
                                  <div key={si} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, padding: "8px 12px", minWidth: 90 }}>
                                    <div style={{ fontSize: 10, color: "var(--text2)", fontWeight: 700, marginBottom: 3 }}>{activeProject.subjectNames?.[si] || `Sub ${si + 1}`}</div>
                                    <div style={{ fontWeight: 800, fontSize: 15, color: gradeColor(sr.grade), fontFamily: "var(--font-mono)" }}>{sr.ab}</div>
                                    <div style={{ fontSize: 10, color: "var(--text2)" }}>{sr.pct?.toFixed(1)}% · {sr.grade}</div>
                                  </div>
                                ))}
                              </div>
                              <div style={{ display: "flex", gap: 8 }}>
                                <Btn variant="sky" size="sm" style={{ flex: 1 }} onClick={() => {
                                  setStudentName(s.name); setRoll(s.roll);
                                  const entries = (s.subjectResults || []).map(sr => ({
                                    assignments: sr.assignments || Array(activeProject.numAssignments || 1).fill(""),
                                    mcq: String(sr.mcq || ""), cq: String(sr.cq || ""),
                                  }));
                                  setSubjectEntries(entries);
                                  window.scrollTo({ top: 0, behavior: "smooth" });
                                  showToast("✏️ Loaded for editing");
                                }}>✏️ Edit Marks</Btn>
                                <Btn variant="danger" size="sm" style={{ flex: 1 }} onClick={() => deleteStudent(s.roll)}><IcoTrash s={14}/> Delete</Btn>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </Card>
                )}
              </>
            )}
          </div>
        )}
        {/* ── ADMIN STATS ── */}
        {page === "entry" && activeProject && adminTab === "stats" && (
          <div style={{ animation: "up 0.28s ease", paddingTop: 20 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <button onClick={() => setPage("home")} style={{ background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 10, padding: "6px 12px", fontSize: 12, fontWeight: 700, color: "var(--text2)", cursor: "pointer" }}>← Projects</button>
              <div style={{ flex: 1, fontWeight: 800, fontSize: 15 }}>{activeProject.examName} · Stats</div>
            </div>
            {activeProject.students.length === 0 ? (
              <div style={{ textAlign: "center", color: "var(--text2)", padding: "60px 0" }}>No students yet</div>
            ) : (() => {
              const pass = activeProject.students.filter(s => s.status === "PASS").length;
              const fail = activeProject.students.length - pass;
              const avgGPA = (activeProject.students.reduce((a, s) => a + s.gpa, 0) / activeProject.students.length).toFixed(2);
              const topStudent = sortByMerit(activeProject.students)[0];
              const gradeDist = activeProject.students.reduce((acc, s) => { acc[s.grade] = (acc[s.grade] || 0) + 1; return acc; }, {});
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    {[
                      { label: "Total", value: activeProject.students.length, color: "var(--sky)" },
                      { label: "Pass", value: pass, color: "var(--green)" },
                      { label: "Fail", value: fail, color: "var(--red)" },
                      { label: "Avg GPA", value: avgGPA, color: "var(--indigo)" },
                      { label: "Pass Rate", value: `${((pass/activeProject.students.length)*100).toFixed(1)}%`, color: "var(--amber)" },
                      { label: "Top GPA", value: topStudent?.gpa, color: "var(--yellow)" },
                    ].map(({ label, value, color }) => (
                      <div key={label} style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 14, padding: "14px 16px", textAlign: "center" }}>
                        <div style={{ fontSize: 9.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.1em", color: "var(--text2)", marginBottom: 4 }}>{label}</div>
                        <div style={{ fontSize: 22, fontWeight: 800, color, fontFamily: "var(--font-mono)" }}>{value}</div>
                      </div>
                    ))}
                  </div>
                  <GradeOverviewCard dist={gradeDist} total={activeProject.students.length} />
                  <Card>
                    <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10 }}>Grade Details</div>
                    {Object.entries(gradeDist).sort().map(([g, cnt]) => (
                      <div key={g} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                        <div style={{ width: 32, fontWeight: 800, fontSize: 13, color: gradeColor(g) }}>{g}</div>
                        <div style={{ flex: 1, height: 8, borderRadius: 4, background: "var(--border)", overflow: "hidden" }}>
                          <div style={{ height: 8, borderRadius: 4, background: gradeColor(g), width: `${(cnt/activeProject.students.length)*100}%`, transition: "width 0.6s ease" }}/>
                        </div>
                        <div style={{ fontWeight: 700, fontSize: 12, color: "var(--text2)", minWidth: 24 }}>{cnt}</div>
                      </div>
                    ))}
                  </Card>
                  {topStudent && (
                    <Card style={{ border: "1px solid var(--yellow)", background: "color-mix(in srgb,var(--yellow) 5%,var(--surface))" }}>
                      <div style={{ fontSize: 10, fontWeight: 700, color: "var(--yellow)", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 6 }}>🏆 Top Student</div>
                      <div style={{ fontWeight: 800, fontSize: 16 }}>{topStudent.name}</div>
                      <div style={{ color: "var(--text2)", fontSize: 12 }}>Roll: {topStudent.roll} · GPA {topStudent.gpa} · {topStudent.grade}</div>
                    </Card>
                  )}
                </div>
              );
            })()}
          </div>
        )}

        {/* ── ADMIN MERIT ── */}
        {page === "entry" && activeProject && adminTab === "merit" && (
          <div style={{ animation: "up 0.28s ease", paddingTop: 20 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <button onClick={() => setPage("home")} style={{ background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 10, padding: "6px 12px", fontSize: 12, fontWeight: 700, color: "var(--text2)", cursor: "pointer" }}>← Projects</button>
              <div style={{ flex: 1, fontWeight: 800, fontSize: 15 }}>{activeProject.examName} · Merit</div>
              {getTieGroups(activeProject.students).length > 0 && (
                <button onClick={() => setTieModalOpen(true)} style={{ background: "color-mix(in srgb,var(--amber) 10%,var(--surface))", border: "1px solid color-mix(in srgb,var(--amber) 35%,var(--border))", borderRadius: 10, padding: "6px 10px", fontSize: 11.5, fontWeight: 700, color: "var(--amber)", cursor: "pointer", flexShrink: 0, display: "flex", alignItems: "center", gap: 6 }}><IcoScale s={13}/> Ties ({getTieGroups(activeProject.students).length})</button>
              )}
              {tieModalOpen && <TieBreakModal students={activeProject.students} onClose={() => setTieModalOpen(false)} onSave={saveTieOrder} saving={saving} />}
            </div>
            {activeProject.students.length === 0 ? (
              <div style={{ textAlign: "center", color: "var(--text2)", padding: "60px 0" }}>No students yet</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {sortByMerit(activeProject.students).map((s, idx) => {
                  const rank = idx + 1;
                  const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : null;
                  return (
                    <div key={s.roll} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", borderRadius: 14, background: rank <= 3 ? `color-mix(in srgb,${gradeColor(s.grade)} 8%,var(--surface))` : "var(--surface2)", border: `1px solid ${rank <= 3 ? gradeColor(s.grade) : "var(--border)"}` }}>
                      <div style={{ width: 32, textAlign: "center", fontWeight: 800, fontSize: medal ? 22 : 14, color: "var(--text2)", flexShrink: 0 }}>{medal || `#${rank}`}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</div>
                        <div style={{ color: "var(--text2)", fontSize: 11 }}>Roll: {s.roll} · Total: {s.total}</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                        <span style={{ fontWeight: 800, fontSize: 16, color: gradeColor(s.grade), fontFamily: "var(--font-mono)" }}>{s.gpa}</span>
                        <Pill color={gradeColor(s.grade)}>{s.grade}</Pill>
                        <Pill color={s.status === "PASS" ? "var(--green)" : "var(--red)"}>{s.status}</Pill>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

      </div>

      {/* Admin bottom nav (only when in entry page with a project) */}
      {page === "entry" && activeProject && (
        <div style={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 100, background: "var(--surface)", borderTop: "1px solid var(--border)", display: "flex", justifyContent: "space-around", padding: "8px 0 calc(12px + env(safe-area-inset-bottom))" }}>
          {[
            { id: "entry", label: "Entry", icon: <IcoPencil s={19}/> },
            { id: "stats",  label: "Stats",  icon: <IcoBar s={19}/> },
            { id: "merit",  label: "Merit",  icon: <IcoTrophy s={19}/> },
          ].map(({ id, label, icon }) => (
            <button key={id} onClick={() => setAdminTab(id)} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, background: "transparent", border: "none", cursor: "pointer", color: adminTab === id ? "var(--sky)" : "var(--text3)", padding: "4px 0" }}>
              <span style={{ display: "flex" }}>{icon}</span>
              <span style={{ fontSize: 10, fontWeight: adminTab === id ? 800 : 500 }}>{label}</span>
              {adminTab === id && <div style={{ width: 20, height: 2, borderRadius: 1, background: "var(--sky)" }}/>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// ─── Admin Panel (User List) ───────────────────────────────────────────────────
const AdminPanel = ({ firebase, showToast, onClose }) => {
  const [users,        setUsers]        = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [permError,    setPermError]    = useState(false);
  const [impersonating,setImpersonating]= useState(null);
  const [search,       setSearch]       = useState("");

  useEffect(() => {
    if (!firebase) return;
    (async () => {
      setLoading(true);
      try {
        const snap = await firebase.db.collection("users").get();
        setUsers(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      } catch (e) {
        if (e.code === "permission-denied" || e.message?.includes("permission")) setPermError(true);
        else showToast("✗ " + e.message);
      }
      setLoading(false);
    })();
  }, [firebase]);

  const filteredUsers = users.filter(u =>
    !search || u.name?.toLowerCase().includes(search.toLowerCase()) || u.email?.toLowerCase().includes(search.toLowerCase())
  );

  // If impersonating a user, show full workspace
  if (impersonating) {
    return (
      <AdminUserWorkspace
        firebase={firebase}
        showToast={showToast}
        targetUser={impersonating}
        onBack={() => setImpersonating(null)}
        onUserUpdated={(updatedUser) => {
          setImpersonating(updatedUser);
          setUsers(prev => prev.map(u => u.id === updatedUser.id ? updatedUser : u));
        }}
      />
    );
  }

  return (
    <div style={{ position:"fixed",inset:0,zIndex:5000,background:"rgba(0,0,0,0.65)",display:"flex",alignItems:"flex-end",justifyContent:"center",backdropFilter:"blur(8px)" }}
      onClick={e => e.target===e.currentTarget && onClose()}>
      <div style={{ background:"var(--surface)",border:"1px solid var(--border)",borderRadius:"22px 22px 0 0",width:"100%",maxWidth:560,maxHeight:"88vh",display:"flex",flexDirection:"column",animation:"up 0.3s ease",boxShadow:"0 -16px 60px rgba(0,0,0,0.28)" }}>

        <div style={{ padding:"20px 22px 14px",borderBottom:"1px solid var(--border)" }}>
          <div style={{ display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14 }}>
            <div>
              <div style={{ fontSize:9.5,fontWeight:700,letterSpacing:"0.12em",textTransform:"uppercase",color:"var(--yellow)",marginBottom:4 }}>⚡ Admin Control</div>
              <h2 style={{ fontWeight:800,fontSize:20,letterSpacing:"-0.02em" }}>Dashboard</h2>
            </div>
            <button onClick={onClose} style={{ width:34,height:34,borderRadius:"50%",border:"1px solid var(--border)",background:"var(--surface2)",color:"var(--text2)",fontSize:17,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer" }}>×</button>
          </div>
          {!loading && !permError && (
            <div style={{ display:"flex",gap:8,marginBottom:14 }}>
              {[
                { label:"Total", value:users.length,                         color:"var(--sky)"   },
                { label:"Active",value:users.filter(u=>!u.blocked).length,   color:"var(--green)" },
                { label:"Blocked",value:users.filter(u=>u.blocked).length,   color:"var(--red)"   },
              ].map(({ label,value,color }) => (
                <div key={label} style={{ flex:1,background:"var(--surface2)",border:"1px solid var(--border)",borderRadius:12,padding:"10px 12px",textAlign:"center" }}>
                  <div style={{ fontSize:9,fontWeight:700,textTransform:"uppercase",letterSpacing:"0.08em",color:"var(--text2)",marginBottom:3 }}>{label}</div>
                  <div style={{ fontSize:20,fontWeight:800,color,fontFamily:"var(--font-mono)" }}>{value}</div>
                </div>
              ))}
            </div>
          )}
          {!loading && !permError && users.length > 0 && (
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name or email…" style={{ marginBottom:0 }} />
          )}
        </div>

        <div style={{ flex:1,overflowY:"auto",padding:16 }}>
          {loading ? <Spinner /> : permError ? (
            <div style={{ padding:"24px 4px" }}>
              <div style={{ textAlign:"center",fontSize:36,marginBottom:14 }}>🔒</div>
              <div style={{ fontWeight:800,fontSize:16,textAlign:"center",marginBottom:8 }}>Firestore Permission Denied</div>
              <p style={{ color:"var(--text2)",fontSize:12.5,lineHeight:1.7,marginBottom:16,textAlign:"center" }}>Update your Firestore rules in Firebase Console:</p>
              <div style={{ background:"var(--surface2)",border:"1px solid var(--border)",borderRadius:12,padding:"14px 16px",fontFamily:"var(--font-mono)",fontSize:11,color:"var(--sky)",lineHeight:1.9,whiteSpace:"pre-wrap",userSelect:"all" }}>{`rules_version = '2';\nservice cloud.firestore {\n  match /databases/{database}/documents {\n    function isAdmin() {\n      return request.auth != null &&\n        request.auth.token.email == "${ADMIN_EMAIL}";\n    }\n    match /users/{userId} {\n      allow read, write: if request.auth.uid == userId || isAdmin();\n      match /projects/{projectId} {\n        function isCollab() {\n          return request.auth != null && request.auth.token.email != null &&\n            request.auth.token.email.lower() in resource.data.get('collaborators', []);\n        }\n        allow read: if request.auth.uid == userId || isAdmin() || isCollab();\n        allow create, delete: if request.auth.uid == userId || isAdmin();\n        allow update: if request.auth.uid == userId || isAdmin() ||\n          (isCollab() && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['students', 'subjectNames', 'subjectSettings']));\n      }\n    }\n    match /adminNotifications/{docId} {\n      allow read, update, delete: if isAdmin();\n      allow create: if request.auth != null;\n    }\n    match /sharedProjects/{shareId} {\n      allow create: if request.auth != null && request.resource.data.ownerUid == request.auth.uid;\n      allow read: if request.auth != null && (resource.data.ownerUid == request.auth.uid || resource.data.email == request.auth.token.email) || isAdmin();\n      allow delete: if request.auth != null && resource.data.ownerUid == request.auth.uid || isAdmin();\n    }\n  }\n}`}</div>
              <Btn onClick={onClose} style={{ width:"100%",marginTop:16 }} variant="secondary">Close</Btn>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div style={{ textAlign:"center",color:"var(--text2)",padding:"40px 0",fontSize:13 }}>{search ? "No users match" : "No users found"}</div>
          ) : filteredUsers.map(u => (
            <div key={u.id} onClick={() => setImpersonating(u)} style={{ display:"flex",alignItems:"center",gap:12,padding:"13px 15px",borderRadius:16,marginBottom:8,background:u.blocked?"color-mix(in srgb,var(--red) 5%,var(--surface2))":"var(--surface2)",border:`1px solid ${u.blocked?"color-mix(in srgb,var(--red) 22%,var(--border))":"var(--border)"}`,cursor:"pointer",transition:"opacity 0.15s" }}>
              <div style={{ flex:1,minWidth:0 }}>
                <div style={{ fontWeight:700,fontSize:13.5,display:"flex",alignItems:"center",gap:6,flexWrap:"wrap" }}>
                  {u.name}
                  {u.email===ADMIN_EMAIL&&<Pill color="var(--yellow)">Admin</Pill>}
                  {u.blocked&&<Pill color="var(--red)">Blocked</Pill>}
                </div>
                <div style={{ color:"var(--text2)",fontSize:11.5,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",marginTop:1 }}>{u.email}</div>
              </div>
              <div style={{ color:"var(--text3)",fontSize:18 }}>›</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

// ─── SVG Icons ────────────────────────────────────────────────────────────────
const SvgIcon = ({ children, size=20, stroke="currentColor", fill="none", sw=2 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke={stroke}
    strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);
const IcoHome     = ({s=20,c="currentColor"}) => <SvgIcon size={s} stroke={c}><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></SvgIcon>;
const IcoPlus     = ({s=20,c="currentColor"}) => <SvgIcon size={s} stroke={c}><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></SvgIcon>;
const IcoPencil   = ({s=20,c="currentColor"}) => <SvgIcon size={s} stroke={c}><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></SvgIcon>;
const IcoBar      = ({s=20,c="currentColor"}) => <SvgIcon size={s} stroke={c}><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></SvgIcon>;
const IcoTrophy   = ({s=20,c="currentColor"}) => <SvgIcon size={s} stroke={c}><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4v6a5 5 0 0 0 10 0V4"/><line x1="3" y1="8" x2="7" y2="8"/><line x1="17" y1="8" x2="21" y2="8"/></SvgIcon>;
const IcoSettings = ({s=20,c="currentColor"}) => <SvgIcon size={s} stroke={c}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></SvgIcon>;
const IcoDoc      = ({s=20,c="currentColor"}) => <SvgIcon size={s} stroke={c}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></SvgIcon>;
const IcoUsers    = ({s=20,c="currentColor"}) => <SvgIcon size={s} stroke={c}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></SvgIcon>;
const IcoSun      = ({s=16}) => <SvgIcon size={s}><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></SvgIcon>;
const IcoTrash    = ({s=16}) => <SvgIcon size={s}><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></SvgIcon>;
const IcoZip      = ({s=16}) => <SvgIcon size={s}><path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3.3 7L12 12l8.7-5"/><path d="M12 22V12"/></SvgIcon>;
const IcoScale    = ({s=16}) => <SvgIcon size={s}><path d="M12 3v18"/><path d="M5 21h14"/><path d="M3 8h18"/><path d="M6 8l-3 7a4 4 0 0 0 6 0z"/><path d="M18 8l-3 7a4 4 0 0 0 6 0z"/></SvgIcon>;
const IcoDownload = ({s=16}) => <SvgIcon size={s}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></SvgIcon>;
const IcoEye      = ({s=16}) => <SvgIcon size={s}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></SvgIcon>;
const IcoWifiOff  = ({s=16}) => <SvgIcon size={s}><line x1="1" y1="1" x2="23" y2="23"/><path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55"/><path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39"/><path d="M10.71 5.05A16 16 0 0 1 22.58 9"/><path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88"/><path d="M8.53 16.11a6 6 0 0 1 6.95 0"/><line x1="12" y1="20" x2="12.01" y2="20"/></SvgIcon>;
const IcoBolt     = ({s=16}) => <SvgIcon size={s}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></SvgIcon>;
const IcoChevron  = ({s=16}) => <SvgIcon size={s}><polyline points="6 9 12 15 18 9"/></SvgIcon>;
const IcoMoon     = ({s=16}) => <SvgIcon size={s}><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></SvgIcon>;

// ─── Dock ─────────────────────────────────────────────────────────────────────
const Dock = ({ page, go, isAdmin, onAdminOpen }) => {
  const tabs = [
    { id: "home",     icon: <IcoHome s={18}/>,     label: "Home" },
        { id: "app",      icon: <IcoPencil s={18}/>,   label: "Entry" },
    { id: "summary",  icon: <IcoBar s={18}/>,      label: "Stats" },
    { id: "merit",    icon: <IcoTrophy s={18}/>,   label: "Merit" },
    { id: "settings", icon: <IcoSettings s={18}/>, label: "Settings" },
  ];
  return (
    <nav className="dock" style={{
      "--n": tabs.length + (isAdmin ? 1 : 0), "--i": tabs.findIndex(t => t.id === page),
      position: "fixed", bottom: 0, left: 0, right: 0,
      display: "flex", gap: 0, padding: "6px 4px calc(10px + env(safe-area-inset-bottom))",
      background: "color-mix(in srgb, var(--surface) 90%, transparent)",
      backdropFilter: "blur(16px) saturate(1.4)", WebkitBackdropFilter: "blur(16px) saturate(1.4)",
      borderTop: "1px solid var(--border)",
      boxShadow: "0 -10px 30px -14px rgba(0,0,0,0.4)",
      zIndex: 1000,
    }}>
      <span className="dock-ind" aria-hidden="true" />
      {tabs.map(t => {
        const active = page === t.id;
        return (
          <button key={t.id} className="dock-btn" data-active={active ? "1" : "0"} onClick={() => go(t.id)} style={{
            display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
            padding: "6px 4px", borderRadius: 10, border: "none", flex: 1,
            background: "transparent",
            color: active ? "var(--sky)" : "var(--text2)",
            fontSize: 16, transition: "all 0.18s", cursor: "pointer",
          }}>
            <span style={{ display:"flex", alignItems:"center", justifyContent:"center", transition: "all 0.18s", opacity: active ? 1 : 0.6, color: active ? "var(--sky)" : "var(--text2)" }}>{t.icon}</span>
            <span style={{ fontSize: 10, fontWeight: active ? 600 : 500, letterSpacing: "0.02em" }}>{t.label}</span>
          </button>
        );
      })}
      {isAdmin && (
        <button onClick={onAdminOpen} style={{
          display: "flex", flexDirection: "column", alignItems: "center", gap: 2,
          padding: "6px 4px", borderRadius: 10, border: "none", flex: 1,
          background: "transparent", color: "var(--text2)", transition: "all 0.18s", cursor: "pointer",
        }}>
          <IcoBolt s={18}/>
          <span style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.02em" }}>Admin</span>
        </button>
      )}
    </nav>
  );
};
// ─── Marksheet themes (stored per device in localStorage) ────────────────────
const MARKSHEET_THEMES = {
  classic: { label: "Classic", accent: null, strip1: null, strip2: null, border: [0, 0, 0], headFill: [255, 255, 255], headText: [15, 28, 46], zebra: [255, 255, 255], value: [14, 100, 180] },
  ocean:   { label: "Ocean",   accent: [3, 105, 161], strip1: [14, 165, 233], strip2: [125, 211, 252], border: [3, 105, 161], headFill: [3, 105, 161], headText: [255, 255, 255], zebra: [240, 249, 255], value: [3, 105, 161] },
  emerald: { label: "Emerald", accent: [4, 120, 87], strip1: [16, 185, 129], strip2: [110, 231, 183], border: [4, 120, 87], headFill: [4, 120, 87], headText: [255, 255, 255], zebra: [236, 253, 245], value: [4, 120, 87] },
  royal:   { label: "Royal",   accent: [67, 56, 202], strip1: [99, 102, 241], strip2: [165, 180, 252], border: [67, 56, 202], headFill: [67, 56, 202], headText: [255, 255, 255], zebra: [238, 242, 255], value: [67, 56, 202], innerFrame: true },
  crimson: { label: "Crimson", accent: [159, 18, 57], strip1: [225, 29, 72], strip2: [253, 164, 175], border: [159, 18, 57], headFill: [159, 18, 57], headText: [255, 255, 255], zebra: [255, 241, 242], value: [159, 18, 57] },
  mono:    { label: "Mono",    accent: [0, 0, 0], strip1: [0, 0, 0], strip2: [150, 150, 150], border: [0, 0, 0], headFill: [230, 230, 230], headText: [0, 0, 0], zebra: [255, 255, 255], value: [0, 0, 0] },
};
const getMarksheetThemeKey = () => {
  try { const k = localStorage.getItem("edu_ms_theme"); return MARKSHEET_THEMES[k] ? k : "classic"; }
  catch { return "classic"; }
};
const getMarksheetTheme = () => MARKSHEET_THEMES[getMarksheetThemeKey()];

// ─── PDF: Marksheet ───────────────────────────────────────────────────────────
const downloadMarksheet = async (student, project, showToast, opts = {}) => {
  if (!student) return showToast("⚠ No student selected");
  showToast("⏳ Generating marksheet…");

  const loadScript = (src) => new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) { res(); return; }
    const s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = rej;
    document.head.appendChild(s);
  });
  try {
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js");
  } catch { return showToast("✗ Could not load PDF library"); }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();

  const T = getMarksheetTheme();
  const BLACK  = [0, 0, 0];
  const WHITE  = [255, 255, 255];
  const LGREY  = [245, 245, 245];
  const MGREY  = [200, 200, 200];
  const DGREY  = [80, 80, 80];
  const DARK   = [15, 28, 46];
  const GREEN  = [16, 185, 129];
  const RED    = [239, 68, 68];

  // ── Outer border ─────────────────────────────────────────────────────────────
  doc.setDrawColor(...BLACK);
  doc.setLineWidth(1.2);
  doc.setDrawColor(...T.border);
  doc.rect(8, 8, W - 16, H - 16, "S");
  if (T.innerFrame) { doc.setLineWidth(0.3); doc.rect(10.2, 10.2, W - 20.4, H - 20.4, "S"); doc.setLineWidth(1.2); }

  // ── Header: Institution name ──────────────────────────────────────────────────
  const institution = project.institution || "Institution";
  const examName    = project.examName    || "Annual Progress Report";
  const className   = project.className   || "";

  // Grade-based color accent
  const gradeAccent = student.status === "FAIL" ? [220,38,38] :
    student.grade==="A+"||student.grade==="A" ? [5,150,105] :
    student.grade==="A-"||student.grade==="B" ? [14,100,180] :
    student.grade==="C" ? [180,130,0] : [107,114,128];
  // Top color strip
  doc.setFillColor(...(T.strip1 || gradeAccent.map(v=>Math.min(255,Math.round(v*0.8+150)))));
  doc.rect(0,0,W,3,"F");
  doc.setFillColor(...(T.strip2 || gradeAccent.map(v=>Math.min(255,Math.round(v*0.6+170)))));
  doc.rect(0,3,W,1.5,"F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(...(T.accent || gradeAccent));
  doc.text(institution, W / 2, 21, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...DGREY);
  doc.text(className || "—", W / 2, 27, { align: "center" });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(...DARK);
  doc.text("ANNUAL", W / 2, 34, { align: "center" });
  doc.text("PROGRESS REPORT", W / 2, 40, { align: "center" });

  // ── Grade Interval table (top right) ─────────────────────────────────────────
  const gi = project.gradingScale || [
    { min:80, max:100, gp:5, grade:"A+" }, { min:70, max:79, gp:4, grade:"A" },
    { min:60, max:69, gp:3.5, grade:"A-" }, { min:50, max:59, gp:3, grade:"B" },
    { min:40, max:49, gp:2, grade:"C" }, { min:33, max:39, gp:1, grade:"D" }, { min:0, max:32, gp:0, grade:"F" },
  ];
  const gx = W - 70, gy = 12, gw = 60, gh = 5;
  doc.setFont("helvetica", "bold"); doc.setFontSize(7); doc.setTextColor(...DARK);
  doc.text("Grade Interval", gx + gw / 2, gy + 4, { align: "center" });
  // header row
  doc.setDrawColor(...MGREY); doc.setLineWidth(0.3);
  doc.rect(gx, gy + 5.5, gw, gh, "FD");
  doc.setFillColor(...LGREY); doc.rect(gx, gy + 5.5, gw, gh, "F");
  doc.setFont("helvetica", "bold"); doc.setFontSize(6); doc.setTextColor(...DARK);
  doc.text("Grade Interval", gx + 14, gy + 9.3, { align: "center" });
  doc.text("GPA",            gx + 42, gy + 9.3, { align: "center" });
  doc.text("LG",             gx + 56, gy + 9.3, { align: "center" });
  // data rows
  const sortedGi = [...gi].sort((a, b) => b.min - a.min);
  sortedGi.forEach((row, idx) => {
    const ry = gy + 5.5 + (idx + 1) * gh;
    if (idx % 2 === 1) { doc.setFillColor(248, 248, 248); doc.rect(gx, ry, gw, gh, "F"); }
    doc.setDrawColor(...MGREY); doc.rect(gx, ry, gw, gh, "S");
    doc.setFont("helvetica", "normal"); doc.setFontSize(6); doc.setTextColor(...DARK);
    const nextRow = sortedGi[idx + 1];
    const minLabel = row.max != null ? `${row.min} – ${row.max}` : (!nextRow ? `00 – ${row.min}` : (idx === 0 ? `${row.min} – 100` : `${nextRow.min} – ${row.min}`));
    doc.text(minLabel,       gx + 14, ry + 3.6, { align: "center" });
    doc.text(String(row.gp), gx + 42, ry + 3.6, { align: "center" });
    doc.text(row.grade,      gx + 56, ry + 3.6, { align: "center" });
  });

  // ── Student Info fields ───────────────────────────────────────────────────────
  const infoY = 46;
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...DARK);
  doc.text("Student Name  :", 12, infoY + 6);
  doc.text("Class             :", 12, infoY + 13);
  doc.text("Roll No          :", 12, infoY + 20);

  doc.setFont("helvetica", "bold");
  doc.text(student.name, 48, infoY + 6);
  doc.text(className || "—", 48, infoY + 13);
  doc.text(String(student.roll), 48, infoY + 20);

  const subjectNames = (project.subjectNames && project.subjectNames.length > 0) ? project.subjectNames : Array.from({ length: project.subjectCount }, (_, i) => `Subject ${i + 1}`);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...DARK);
  doc.text("Total Subjects  :", W / 2 - 10, infoY + 13);
  doc.text("Total Marks     :", W / 2 - 10, infoY + 20);
  doc.setFont("helvetica", "bold");
  doc.text(String(subjectNames.length), W / 2 + 28, infoY + 13);
  const maxTotalMarks = (project.subjectSettings || []).reduce((acc, ss) => {
    return acc + Math.round((ss.caFull || 30) + ((ss.examPct || 70) / 100) * (ss.examFull || 100));
  }, 0) || (project.subjectCount * 100);
  doc.text(String(maxTotalMarks), W / 2 + 28, infoY + 20);

  // underlines
  doc.setDrawColor(...DARK); doc.setLineWidth(0.3);
  doc.line(48, infoY + 7, 100, infoY + 7);
  doc.line(48, infoY + 14, 85, infoY + 14);
  doc.line(48, infoY + 21, 85, infoY + 21);
  doc.line(W / 2 + 28, infoY + 14, W - 12, infoY + 14);
  doc.line(W / 2 + 28, infoY + 21, W - 12, infoY + 21);

  // ── Subject Marks Table ───────────────────────────────────────────────────────
  const subSettings = project.subjectSettings || Array(project.subjectCount).fill(null).map(() => ({ caFull: 30, examFull: 100, examPct: 70 }));
  const gpFn    = makeGetGP(project.gradingScale || null);
  const gradeFn = makeGetGrade(project.gradingScale || null);

  // Columns matching B&W: Subject | Full Marks | (A) CA | MCQ/Oral | Creative/Written | Total | (B) | Obtained A+B | GP
  const tableHead = [[
    "Subject",
    "Full\nMarks",
    "(A)\nCA",
    "MCQ",
    "CQ /\nWritten",
    "Total",
    "(B)",
    "Obtained\nMarks\nA+B",
    "GP",
  ]];

  const tableBody = subjectNames.map((subName, i) => {
    const sr  = (student.subjectResults || [])[i] || {};
    const ss  = subSettings[i] || { caFull: 30, examFull: 100, examPct: 70 };
    const subFull = Math.round((ss.caFull || 30) + ((ss.examPct || 70) / 100) * (ss.examFull || 100));
    const ca      = sr.ca      != null ? Math.round(sr.ca)  : "-";
    const mcq     = sr.mcq     != null ? sr.mcq             : "-";
    const cq      = sr.cq      != null ? sr.cq              : "-";
    const rawExam = sr.rawExam != null ? sr.rawExam         : "-";
    const b       = sr.b       != null ? Math.round(sr.b)   : "-";
    const ab      = sr.ab      != null ? Math.round(sr.ab)  : "-";
    const gp      = sr.gp      != null ? sr.gp              : "-";

    return [
      subName || `Subject ${i + 1}`,
      subFull,
      ca,
      mcq,
      cq,
      rawExam,
      b,
      { content: String(ab), styles: { fontStyle: "bold" } },
      gp,
    ];
  });

  doc.autoTable({
    head: tableHead,
    body: tableBody,
    startY: infoY + 26,
    styles: {
      font: "helvetica",
      fontSize: 8,
      cellPadding: { top: 3, bottom: 3, left: 2.5, right: 2.5 },
      textColor: DARK,
      lineColor: MGREY,
      lineWidth: 0.3,
    },
    headStyles: {
      fillColor: T.headFill,
      textColor: T.headText,
      fontStyle: "bold",
      fontSize: 7,
      cellPadding: { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 },
      halign: "center",
      valign: "middle",
      lineColor: T.border,
      lineWidth: 0.4,
    },
    alternateRowStyles: { fillColor: T.zebra },
    columnStyles: {
      0: { cellWidth: 'auto', fontStyle: "bold" },
      1: { halign: "center", cellWidth: 14 },
      2: { halign: "center", cellWidth: 13 },
      3: { halign: "center", cellWidth: 14 },
      4: { halign: "center", cellWidth: 18 },
      5: { halign: "center", cellWidth: 13 },
      6: { halign: "center", cellWidth: 11 },
      7: { halign: "center", cellWidth: 24, fontStyle: "bold" },
      8: { halign: "center", cellWidth: 10 },
    },
    tableWidth: W - 20,
    didParseCell: (data) => {
      if (data.section === "body") {
        if (data.column.index === 7) {
          const v = parseFloat(data.cell.raw?.content ?? data.cell.raw);
          const ss = subSettings[data.row.index] || {};
          const sf = Math.round((ss.caFull || 30) + ((ss.examPct || 70) / 100) * (ss.examFull || 100));
          const pct = sf > 0 ? (v / sf) * 100 : 0;
          data.cell.styles.textColor = pct >= 80 ? GREEN : pct < 33 ? RED : DARK;
        }
      }
    },
    margin: { left: 10, right: 10 },
    tableLineColor: T.border,
    tableLineWidth: 0.5,
  });

  // ── Result Summary row ────────────────────────────────────────────────────────
  const rsY = doc.lastAutoTable.finalY + 8;
  const meritRanks = getMeritRank(project.students);
  const myRank     = meritRanks[String(student.roll)] || "—";

  // Three-cell summary: Total Obtained | Percentage | Total GP
  const sumW = (W - 20) / 3;
  [
    { label: "Total Obtained Marks", value: String(student.total != null ? Math.round(student.total) : "—") },
    { label: "Percentage of Marks (%)", value: (() => {
      const maxMarks = subjectNames.reduce((acc, _, i) => {
        const ss = subSettings[i] || { caFull: 30, examFull: 100, examPct: 70 };
        return acc + Math.round((ss.caFull || 30) + ((ss.examPct || 70) / 100) * (ss.examFull || 100));
      }, 0);
      return maxMarks > 0 ? ((student.total / maxMarks) * 100).toFixed(1) + "%" : "—";
    })() },
    { label: "Total GP", value: String((student.subjectResults||[]).reduce((s,r)=>s+(r.gp||0),0).toFixed(2)), large: true },
  ].forEach(({ label, value, large }, i) => {
    const tx = 10 + i * sumW;
    doc.setDrawColor(...BLACK); doc.setLineWidth(0.4);
    doc.setDrawColor(...T.border);
    doc.rect(tx, rsY, sumW, 20, "S");
    doc.setFont("helvetica", "bold"); doc.setFontSize(7); doc.setTextColor(...DARK);
    doc.text(label, tx + sumW / 2, rsY + 5, { align: "center" });
    doc.setDrawColor(...MGREY); doc.setLineWidth(0.3);
    doc.line(tx + 6, rsY + 8, tx + sumW - 6, rsY + 8);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(large ? 14 : 11);
    if (large) doc.setTextColor(...T.value); else doc.setTextColor(...DARK);
    doc.text(value, tx + sumW / 2, rsY + 16, { align: "center" });
  });

  // ── GPA / LG / Merit Position row ────────────────────────────────────────────
  const gpRowY = rsY + 26;
  const gpCols = [
    { label: "GPA",            value: String(student.gpa) },
    { label: "LG",             value: student.grade || gradeFn(student.gpa) },
    { label: "Merit Position", value: `#${myRank}` },
  ];
  const gpW = (W - 20) / 3;
  gpCols.forEach(({ label, value }, i) => {
    const tx = 10 + i * gpW;
    doc.setDrawColor(...BLACK); doc.setLineWidth(0.4);
    doc.setDrawColor(...T.border);
    doc.rect(tx, gpRowY, gpW, 20, "S");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...DARK);
    doc.text(label, tx + gpW / 2, gpRowY + 6, { align: "center" });
    doc.setDrawColor(...MGREY); doc.setLineWidth(0.3);
    doc.line(tx + 8, gpRowY + 10, tx + gpW - 8, gpRowY + 10);
    doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor(...T.value);
    doc.text(value, tx + gpW / 2, gpRowY + 17, { align: "center" });
  });

  // ── Signature lines ───────────────────────────────────────────────────────────
  const sigY = gpRowY + 28;
  doc.setDrawColor(...DARK); doc.setLineWidth(0.3);
  doc.line(14, sigY, 70, sigY);
  doc.line(W - 70, sigY, W - 14, sigY);
  doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(...DGREY);
  doc.text("Student Signature", 42, sigY + 5, { align: "center" });
  doc.text("Authorized Signature", W - 42, sigY + 5, { align: "center" });

  const fileName = `${student.name.replace(/\s+/g, "_")}_Marksheet.pdf`;
  if (opts.returnBlob) return { blob: doc.output("blob"), fileName };
  doc.save(fileName);
  showToast("✓ Marksheet downloaded!");
};

// ─── ZIP: every student's marksheet as its own PDF ───────────────────────────
let _zipBusy = false;
const downloadAllMarksheetsZip = async (project, showToast) => {
  if (!project?.students?.length) return showToast("⚠ No students to export");
  if (_zipBusy) return;
  _zipBusy = true;
  try {
    showToast("⏳ Preparing ZIP…");
    const loadScript = (src) => new Promise((res, rej) => {
      if (document.querySelector(`script[src="${src}"]`)) { res(); return; }
      const s = document.createElement("script");
      s.src = src; s.onload = res; s.onerror = rej;
      document.head.appendChild(s);
    });
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js");
    const zip = new window.JSZip();
    const list = [...project.students].sort((a, b) =>
      String(a.roll).localeCompare(String(b.roll), undefined, { numeric: true }));
    const noop = () => {};
    const clean = (t) => String(t).replace(/[\\/:*?"<>|]+/g, "");
    let done = 0;
    for (let i = 0; i < list.length; i++) {
      showToast(`⏳ Marksheet ${i + 1} of ${list.length}…`);
      const res = await downloadMarksheet(list[i], project, noop, { returnBlob: true });
      if (!res) continue;
      zip.file(`${clean(list[i].roll)}_${clean(res.fileName)}`, res.blob);
      done++;
    }
    if (!done) { showToast("✗ Could not build marksheets"); return; }
    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(project.examName || "Exam").replace(/\s+/g, "_")}_Marksheets.zip`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(`✓ ${done} marksheet${done !== 1 ? "s" : ""} zipped!`);
  } catch (e) {
    showToast("✗ " + (e?.message || "ZIP failed"));
  } finally {
    _zipBusy = false;
  }
};

// ─── PDF: Merit List — FIXED & Improved ──────────────────────────────────────
// FIX 1: Table column widths tuned so GPA, Grade, Status headers don't wrap
// FIX 2: Better logo
// NEW: Pass/fail bar chart added
const downloadMeritListPDF = async (project, showToast, sortMode = "roll") => {
  if (!project?.students.length) return showToast("⚠ No students to export");
  showToast("⏳ Generating Merit List PDF…");

  const loadScript = (src) => new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) { res(); return; }
    const s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = rej;
    document.head.appendChild(s);
  });

  try {
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js");
  } catch { return showToast("✗ Could not load PDF library"); }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();

  const SKY     = [14, 165, 233];
  const SKY_LT  = [240, 249, 255];
  const SKY_MID = [186, 230, 253];
  const SKY_DK  = [3, 105, 161];
  const DARK    = [15, 28, 46];
  const GREY    = [100, 116, 132];
  const LGREY   = [241, 245, 249];
  const WHITE   = [255, 255, 255];
  const GREEN   = [16, 185, 129];
  const RED     = [239, 68, 68];
  const GOLD    = [180, 130, 0];
  const SILVER  = [100, 116, 139];
  const BRONZE  = [160, 80, 30];
  const INDIGO  = [99, 102, 241];

  // ── Top accent ────────────────────────────────────────────────────────────
  doc.setFillColor(...SKY_DK);
  doc.rect(0, 0, W / 2, 5, "F");
  doc.setFillColor(...SKY);
  doc.rect(W / 2, 0, W / 2, 5, "F");

  // ── Logo ──────────────────────────────────────────────────────────────────
  const logoX = 14, logoY = 10, logoSize = 16;
  doc.setFillColor(10, 29, 54);
  doc.roundedRect(logoX, logoY, logoSize, logoSize, 3.5, 3.5, "F");
  const lcx = logoX + logoSize / 2, lcy = logoY + logoSize / 2;
  doc.setDrawColor(56, 189, 248);
  doc.setLineWidth(1.4);
  doc.circle(lcx, lcy, 5.3, "S");
  doc.setFillColor(255, 255, 255);
  doc.lines([[3.7, 1.9], [-3.7, 1.9], [-3.7, -1.9]], lcx, lcy - 2.6, [1, 1], "F", true);
  doc.setFillColor(190, 215, 240);
  doc.lines([[0, 1.6], [1.5, 1.0], [1.5, -1.0], [0, -1.6]], lcx - 1.5, lcy + 0.9, [1, 1], "F", true);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.setTextColor(...DARK);
  doc.text("EduGrade", logoX + logoSize + 4, logoY + 7);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...GREY);
  doc.text(`Merit List  ·  Sorted by ${sortMode === "merit" ? "Merit" : "Roll No."}`, logoX + logoSize + 4, logoY + 12.5);

  // ── Info badge (top right) ─────────────────────────────────────────────────
  const passCount = project.students.filter(s => s.status === "PASS").length;
  const failCount = project.students.length - passCount;
  const avgGPA = (project.students.reduce((a, s) => a + s.gpa, 0) / project.students.length).toFixed(2);
  const examBadgeLabel = project.examName.length > 22 ? project.examName.slice(0, 22) + "…" : project.examName;

  doc.setFillColor(...SKY_LT);
  doc.roundedRect(W - 72, logoY - 1, 58, 20, 3, 3, "F");
  doc.setDrawColor(...SKY_MID);
  doc.setLineWidth(0.5);
  doc.roundedRect(W - 72, logoY - 1, 58, 20, 3, 3, "S");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...GREY);
  doc.text("EXAM", W - 68, logoY + 4);
  doc.text("STUDENTS", W - 68, logoY + 12);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...DARK);
  doc.text(examBadgeLabel, W - 47, logoY + 4);
  doc.text(String(project.students.length), W - 47, logoY + 12);

  // ── Divider ───────────────────────────────────────────────────────────────
  doc.setDrawColor(...SKY_MID);
  doc.setLineWidth(0.5);
  doc.line(14, 31, W - 14, 31);

  // ── Stats tiles ───────────────────────────────────────────────────────────
  const tileW = (W - 28 - 12) / 4;
  [
    { label: "TOTAL", value: project.students.length, color: SKY },
    { label: "PASSED", value: passCount, color: GREEN },
    { label: "FAILED", value: failCount, color: RED },
    { label: "AVG GPA", value: avgGPA, color: INDIGO },
  ].forEach(({ label, value, color }, i) => {
    const tx = 14 + i * (tileW + 4);
    doc.setFillColor(...SKY_LT);
    doc.roundedRect(tx, 35, tileW, 15, 2, 2, "F");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(...GREY);
    doc.text(label, tx + tileW / 2, 40.5, { align: "center" });
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(...color);
    doc.text(String(value), tx + tileW / 2, 47, { align: "center" });
  });

  // ── Pass rate bar ─────────────────────────────────────────────────────────
  const barY = 55;
  const passRate = (passCount / project.students.length);
  doc.setFillColor(...LGREY);
  doc.roundedRect(14, barY, W - 28, 5, 2, 2, "F");
  if (passRate > 0) {
    doc.setFillColor(...GREEN);
    doc.roundedRect(14, barY, (W - 28) * passRate, 5, 2, 2, "F");
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.5);
  doc.setTextColor(...GREY);
  doc.text(`Pass rate: ${(passRate * 100).toFixed(1)}%`, 16, barY + 3.5);

  // ── Table — FIX: explicit column widths prevent header text wrapping ───────
  const sortedRows = sortMode === "merit"
    ? sortByMerit(project.students)
    : [...project.students].sort((a, b) =>
        String(a.roll).localeCompare(String(b.roll), undefined, { numeric: true })
      );
  const meritRanks = getMeritRank(project.students);

  // Real max marks per subject (respects each subject's own CA/exam settings —
  // previously this assumed every subject was flatly out of 100).
  const maxMarks = Array.from({ length: project.subjectCount || 0 }).reduce((acc, _, i) => {
    const ss = project.subjectSettings?.[i] || { caFull: 30, examFull: 100, examPct: 70 };
    return acc + Math.round((ss.caFull || 30) + ((ss.examPct || 70) / 100) * (ss.examFull || 100));
  }, 0);

  // Total printable width = 210 - 2*12 = 186mm
  // Col widths sum should equal 186
  const colWidths = {
    0: 16,  // Rank
    1: 52,  // Name
    2: 18,  // Roll No.
    3: 18,  // Total
    4: 16,  // GPA
    5: 16,  // Grade
    6: 22,  // Percent
    7: 28,  // Status
  };

  const head = [["Rank", "Name", "Roll", "Total", "GPA", "Grade", "Percent", "Status"]];
  const body = sortedRows.map(s => [
    `#${meritRanks[s.roll]}`,
    s.name,
    s.roll,
    s.total,
    s.gpa,
    s.grade,
    `${maxMarks > 0 ? ((s.total / maxMarks) * 100).toFixed(1) : "0.0"}%`,
    s.status,
  ]);

  doc.autoTable({
    head,
    body,
    startY: 64,
    // FIX: Use smaller font and tight padding in header so text never wraps
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      cellPadding: { top: 3.5, bottom: 3.5, left: 3.5, right: 3.5 },
      overflow: "hidden",
    },
    headStyles: {
      fillColor: SKY,
      textColor: WHITE,
      fontStyle: "bold",
      fontSize: 7.5,           // ← Smaller so single-word headers fit
      cellPadding: { top: 3, bottom: 3, left: 3.5, right: 3.5 },
      minCellHeight: 8,        // ← Controlled height prevents over-expansion
      valign: "middle",
      halign: "center",
    },
    alternateRowStyles: { fillColor: SKY_LT },
    columnStyles: {
      0: { halign: "center", cellWidth: colWidths[0] },
      1: { cellWidth: colWidths[1] },
      2: { halign: "center", cellWidth: colWidths[2] },
      3: { halign: "center", cellWidth: colWidths[3] },
      4: { halign: "center", cellWidth: colWidths[4] },
      5: { halign: "center", cellWidth: colWidths[5] },
      6: { halign: "center", cellWidth: colWidths[6] },
      7: { halign: "center", cellWidth: colWidths[7] },
    },
    didParseCell: (data) => {
      if (data.section === "body") {
        const rankRaw = data.row.raw[0];
        // Subtle full-row tint for the top 3 ranks, overriding the zebra stripe.
        if (rankRaw === "#1") data.cell.styles.fillColor = [255, 251, 235];
        else if (rankRaw === "#2") data.cell.styles.fillColor = [248, 250, 252];
        else if (rankRaw === "#3") data.cell.styles.fillColor = [255, 247, 237];
        if (data.column.index === 0) {
          const raw = data.cell.raw;
          if (raw === "#1") { data.cell.styles.textColor = GOLD; data.cell.styles.fontStyle = "bold"; }
          else if (raw === "#2") { data.cell.styles.textColor = SILVER; data.cell.styles.fontStyle = "bold"; }
          else if (raw === "#3") { data.cell.styles.textColor = BRONZE; data.cell.styles.fontStyle = "bold"; }
          else { data.cell.styles.textColor = GREY; }
        }
        if (data.column.index === 7) {
          data.cell.styles.textColor = data.cell.raw === "PASS" ? GREEN : RED;
          data.cell.styles.fontStyle = "bold";
        }
        if (data.column.index === 5) {
          const gradeColors = {
            "A+": SKY, "A": SKY, "A-": [2, 132, 199], "B": INDIGO,
            "C": [245, 158, 11], "D": [251, 146, 60], "F": RED,
          };
          data.cell.styles.textColor = gradeColors[data.cell.raw] || DARK;
          data.cell.styles.fontStyle = "bold";
        }
      }
    },
    margin: { left: 12, right: 12 },
    didDrawPage: (data) => {
      // Repeat logo on each page
      if (data.pageNumber > 1) {
        doc.setFillColor(...SKY_DK);
        doc.rect(0, 0, W / 2, 3, "F");
        doc.setFillColor(...SKY);
        doc.rect(W / 2, 0, W / 2, 3, "F");
      }
    },
  });

  // ── Footer on all pages ────────────────────────────────────────────────────
  const generatedOn = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFillColor(...SKY_DK);
    doc.rect(0, H - 10, W / 2, 10, "F");
    doc.setFillColor(...SKY);
    doc.rect(W / 2, H - 10, W / 2, 10, "F");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...WHITE);
    doc.text(`EduGrade — Academic Excellence Platform  ·  Generated ${generatedOn}`, 14, H - 3.5);
    doc.text(`Page ${i} of ${pageCount}`, W - 14, H - 3.5, { align: "right" });
  }

  doc.save(`${project.examName.replace(/\s+/g, "_")}_Merit_List.pdf`);
  showToast("✓ Merit List PDF downloaded!");
};
// ─── PDF: Subject tabulation sheet (all students x all subjects) ─────────────
const downloadTabulationPDF = async (project, showToast, sortMode = "roll") => {
  if (!project?.students?.length) return showToast("⚠ No students to export");
  showToast("⏳ Generating tabulation sheet…");

  const loadScript = (src) => new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) { res(); return; }
    const s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = rej;
    document.head.appendChild(s);
  });
  try {
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
    await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js");
  } catch { return showToast("✗ Could not load PDF library"); }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();

  const SKY = [14, 165, 233], SKY_DK = [3, 105, 161], SKY_LT = [240, 249, 255];
  const DARK = [15, 28, 46], GREY = [100, 116, 132], RED = [239, 68, 68], WHITE = [255, 255, 255];

  const n = project.subjectCount || (project.subjectNames || []).length || 0;
  const names = Array.from({ length: n }, (_, i) => project.subjectNames?.[i] || `Subject ${i + 1}`);
  const fullMarks = names.map((_, i) => {
    const ss = project.subjectSettings?.[i] || { caFull: 30, examFull: 100, examPct: 70 };
    return Math.round((ss.caFull || 30) + ((ss.examPct || 70) / 100) * (ss.examFull || 100));
  });
  const ranks = getMeritRank(project.students);
  const rows = sortMode === "merit" ? sortByMerit(project.students) : [...project.students].sort(rollCompare);
  const srOf = (s, i) => (s.subjectResults || [])[i];

  // ── header ──
  doc.setFillColor(...SKY_DK); doc.rect(0, 0, W / 2, 4, "F");
  doc.setFillColor(...SKY);    doc.rect(W / 2, 0, W / 2, 4, "F");
  doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(...DARK);
  doc.text(project.institution || "EduGrade", 10, 13);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...GREY);
  doc.text(`Tabulation Sheet  ·  ${project.examName}${project.className ? "  ·  " + project.className : ""}`, 10, 19);
  const generatedOn = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  doc.text(`${rows.length} students  ·  Sorted by ${sortMode === "merit" ? "Merit" : "Roll No."}  ·  ${generatedOn}`, W - 10, 19, { align: "right" });

  // ── per-subject stats ──
  const col = (i) => rows.map(s => srOf(s, i)).filter(Boolean);
  const highest = names.map((_, i) => { const c = col(i); return c.length ? String(Math.round(Math.max(...c.map(r => r.ab)))) : "-"; });
  const average = names.map((_, i) => { const c = col(i); return c.length ? (c.reduce((a, r) => a + r.ab, 0) / c.length).toFixed(1) : "-"; });
  const passPct = names.map((_, i) => { const c = col(i); return c.length ? Math.round((c.filter(r => r.pass).length / c.length) * 100) + "%" : "-"; });
  const totals = rows.map(s => Math.round(s.total));
  const overallPass = Math.round((rows.filter(s => s.status === "PASS").length / rows.length) * 100);

  const head = [["Roll", "Name", ...names.map((nm, i) => `${nm}\n(${fullMarks[i]})`), "Total", "GPA", "Grade", "Merit"]];
  const body = rows.map(s => [
    s.roll, s.name,
    ...names.map((_, i) => { const r = srOf(s, i); return r ? String(Math.round(r.ab)) : "-"; }),
    Math.round(s.total), s.gpa, s.grade, `#${ranks[s.roll]}`,
  ]);
  const foot = [
    [{ content: "Highest", colSpan: 2 }, ...highest, String(Math.max(...totals)), String(Math.max(...rows.map(s => s.gpa))), "", ""],
    [{ content: "Average", colSpan: 2 }, ...average, (totals.reduce((a, b) => a + b, 0) / totals.length).toFixed(1), (rows.reduce((a, s) => a + s.gpa, 0) / rows.length).toFixed(2), "", ""],
    [{ content: "Pass %", colSpan: 2 }, ...passPct, { content: `Overall ${overallPass}%`, colSpan: 4 }],
  ];

  const fs = n > 14 ? 6 : n > 10 ? 7 : 8;
  const columnStyles = { 0: { halign: "center", cellWidth: 12 }, 1: { cellWidth: n > 12 ? 30 : 40 } };
  for (let c = 2; c < n + 6; c++) columnStyles[c] = { halign: "center" };

  doc.autoTable({
    head, body: [...body, ...foot], startY: 24, margin: { left: 8, right: 8, bottom: 14 },
    styles: { font: "helvetica", fontSize: fs, cellPadding: 1.8, textColor: DARK, lineColor: [210, 220, 232], lineWidth: 0.15, overflow: "linebreak" },
    headStyles: { fillColor: SKY, textColor: WHITE, fontStyle: "bold", fontSize: fs - 0.5, halign: "center", valign: "middle" },
    alternateRowStyles: { fillColor: [248, 251, 254] },
    columnStyles,
    didParseCell: (d) => {
      if (d.section !== "body") return;
      const ri = d.row.index, ci = d.column.index;
      if (ri >= rows.length) {
        d.cell.styles.fontStyle = "bold"; d.cell.styles.fillColor = SKY_LT; d.cell.styles.textColor = SKY_DK;
        return;
      }
      const s = rows[ri];
      if (ci >= 2 && ci < 2 + n) {
        const r = srOf(s, ci - 2);
        if (r && !r.pass) { d.cell.styles.textColor = RED; d.cell.styles.fontStyle = "bold"; }
      }
      if (ci === n + 4) { d.cell.styles.fontStyle = "bold"; d.cell.styles.textColor = s.status === "FAIL" ? RED : SKY_DK; }
      if (ci === n + 2 || ci === n + 5) d.cell.styles.fontStyle = "bold";
    },
  });

  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal"); doc.setFontSize(7); doc.setTextColor(...GREY);
    doc.text("Red marks = failed subject", 8, H - 5);
    doc.text(`EduGrade  ·  Page ${i} of ${pageCount}`, W - 8, H - 5, { align: "right" });
  }
  doc.save(`${project.examName.replace(/\s+/g, "_")}_Tabulation_Sheet.pdf`);
  showToast("✓ Tabulation sheet downloaded!");
};

// ─── Settings cards: marksheet theme picker + install app ─────────────────────
const makeSampleMarksheet = () => {
  const sub = (ab) => {
    const ca = 26, b = ab - ca, rawExam = Math.round(b / 0.7), mcq = Math.round(rawExam * 0.4);
    const gp = ab >= 80 ? 5 : ab >= 70 ? 4 : ab >= 60 ? 3.5 : 3;
    const grade = gp === 5 ? "A+" : gp === 4 ? "A" : gp === 3.5 ? "A-" : "B";
    return { ca, mcq, cq: rawExam - mcq, rawExam, b, ab, subFull: 100, pct: ab, assignTotal: 52, assignments: [18, 17, 17], gp, grade, pass: true };
  };
  const subjectResults = [82, 76, 91, 68, 74].map(sub);
  const gpa = parseFloat((subjectResults.reduce((s, r) => s + r.gp, 0) / subjectResults.length).toFixed(2));
  const student = {
    name: "Sample Student", roll: "01", gpa, grade: "A", status: "PASS",
    total: subjectResults.reduce((s, r) => s + r.ab, 0), subjectResults,
    finalMarks: subjectResults.map(r => r.ab),
  };
  const project = {
    institution: "Sample High School", className: "Class 6", examName: "Annual Exam",
    subjectCount: 5, subjectNames: ["Bangla", "English", "Mathematics", "Science", "Social Science"],
    subjectSettings: Array(5).fill(null).map(() => ({ caFull: 30, examFull: 100, examPct: 70 })),
    numAssignments: 3, assignOutOf: 20, passThreshold: 33, students: [student],
  };
  return { student, project };
};

const MarksheetThemePicker = ({ showToast }) => {
  const [key, setKey] = useState("classic");
  useEffect(() => { setKey(getMarksheetThemeKey()); }, []);
  const pick = (k) => {
    setKey(k);
    try { localStorage.setItem("edu_ms_theme", k); } catch {}
    showToast(`✓ ${MARKSHEET_THEMES[k].label} theme selected`);
  };
  const preview = () => { const { student, project } = makeSampleMarksheet(); downloadMarksheet(student, project, showToast); };
  const rgb = (c) => `rgb(${c.join(",")})`;
  return (
    <Card style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text2)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12 }}>Marksheet Theme</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginBottom: 12 }}>
        {Object.entries(MARKSHEET_THEMES).map(([k, t]) => {
          const on = k === key;
          const acc = t.accent || [14, 100, 180];
          return (
            <button key={k} onClick={() => pick(k)} style={{ padding: 8, borderRadius: 12, textAlign: "center", border: `1px solid ${on ? "var(--sky)" : "var(--border)"}`, background: on ? "color-mix(in srgb,var(--sky) 10%,var(--surface2))" : "var(--surface2)" }}>
              <svg viewBox="0 0 60 78" width="100%" style={{ display: "block", borderRadius: 4 }}>
                <rect width="60" height="78" fill="#fff" />
                <rect x="1.5" y="1.5" width="57" height="75" fill="none" stroke={rgb(t.border)} strokeWidth="1.6" />
                {t.innerFrame && <rect x="3.4" y="3.4" width="53.2" height="71.2" fill="none" stroke={rgb(t.border)} strokeWidth="0.5" />}
                <rect x="0" y="0" width="60" height="3" fill={rgb(t.strip1 || acc)} />
                <rect x="14" y="9" width="32" height="3.5" rx="1" fill={rgb(acc)} />
                <rect x="20" y="15" width="20" height="2" fill="#9ca3af" />
                <rect x="6" y="24" width="48" height="6" fill={rgb(t.headFill)} stroke={rgb(t.border)} strokeWidth="0.5" />
                {[0, 1, 2, 3].map(i => <rect key={i} x="6" y={30 + i * 6} width="48" height="6" fill={i % 2 ? rgb(t.zebra) : "#fff"} stroke="#d1d5db" strokeWidth="0.4" />)}
                <rect x="6" y="57" width="23" height="9" fill="none" stroke={rgb(t.border)} strokeWidth="0.7" />
                <rect x="31" y="57" width="23" height="9" fill="none" stroke={rgb(t.border)} strokeWidth="0.7" />
                <rect x="10" y="61" width="15" height="2.5" fill={rgb(t.value)} />
                <rect x="35" y="61" width="15" height="2.5" fill={rgb(t.value)} />
              </svg>
              <div style={{ fontSize: 11, fontWeight: 700, marginTop: 6, color: on ? "var(--sky)" : "var(--text2)" }}>{t.label}{on ? " ✓" : ""}</div>
            </button>
          );
        })}
      </div>
      <div style={{ fontSize: 11, color: "var(--text2)", marginBottom: 10, lineHeight: 1.5 }}>Used for every marksheet PDF you download (single or ZIP) on this device. Classic tints the header by each student's grade.</div>
      <Btn variant="sky" size="sm" onClick={preview} style={{ width: "100%" }}><IcoEye s={14}/> Preview sample marksheet</Btn>
    </Card>
  );
};

const InstallCard = ({ showToast }) => {
  const [evt, setEvt] = useState(null);
  const [standalone, setStandalone] = useState(false);
  const [ios, setIos] = useState(false);
  useEffect(() => {
    const sync = () => setEvt(window.__eduInstallEvt || null);
    sync();
    setStandalone(window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true);
    setIos(/iphone|ipad|ipod/i.test(window.navigator.userAgent));
    window.addEventListener("edu-install-ready", sync);
    return () => window.removeEventListener("edu-install-ready", sync);
  }, []);
  const install = async () => {
    if (!evt) return;
    evt.prompt();
    try { await evt.userChoice; } catch {}
    window.__eduInstallEvt = null; setEvt(null);
  };
  return (
    <Card style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text2)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 12 }}>Install App</div>
      <div style={{ fontSize: 12.5, color: "var(--text2)", lineHeight: 1.6, marginBottom: 12 }}>
        {standalone
          ? "✓ EduGrade is installed on this device."
          : "Add EduGrade to your home screen for a full-screen app that opens instantly."}
        {" "}Marks you enter without internet are saved on the device and sync automatically when you reconnect.
      </div>
      {!standalone && evt && <Btn onClick={install} style={{ width: "100%" }}><IcoDownload s={15}/> Install EduGrade</Btn>}
      {!standalone && !evt && (
        <div style={{ fontSize: 11.5, color: "var(--text2)", background: "var(--surface2)", border: "1px solid var(--border)", borderRadius: 12, padding: "10px 12px", lineHeight: 1.55 }}>
          {ios ? "On iPhone/iPad: tap the Share button, then “Add to Home Screen”." : "Open your browser menu (⋮) and choose “Install app” or “Add to Home screen”."}
        </div>
      )}
    </Card>
  );
};

// ─── Firebase Loader ──────────────────────────────────────────────────────────
const useFirebase = () => {
  const [firebase, setFirebase] = useState(null);
  const [fbReady,  setFbReady]  = useState(false);
  const [fbError,  setFbError]  = useState(false);

  useEffect(() => {
    try {
      const app = getApps().length
        ? getApps()[0]
        : initializeApp(FIREBASE_CONFIG);
      const auth = getAuth(app);
      let db;
      try {
        // Persistent cache = data you've opened stays readable offline, writes queue until reconnect.
        db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
      } catch (e) {
        db = getFirestore(app); // already initialised (hot reload) or persistence unsupported
      }
      // Wrap in compat-style object so rest of code works unchanged
      const fbAuth = {
        signInWithEmailAndPassword: (email, pass) =>
          import('firebase/auth').then(({ signInWithEmailAndPassword }) =>
            signInWithEmailAndPassword(auth, email, pass)),
        createUserWithEmailAndPassword: (email, pass) =>
          import('firebase/auth').then(({ createUserWithEmailAndPassword }) =>
            createUserWithEmailAndPassword(auth, email, pass)),
        sendPasswordResetEmail: (email) =>
          import('firebase/auth').then(({ sendPasswordResetEmail }) =>
            sendPasswordResetEmail(auth, email)),
        signOut: () => import('firebase/auth').then(({ signOut }) => signOut(auth)),
        onAuthStateChanged: (cb) => {
          let unsub;
          import('firebase/auth').then(({ onAuthStateChanged }) => {
            unsub = onAuthStateChanged(auth, cb);
          });
          return () => unsub && unsub();
        },
        currentUser: auth.currentUser,
      };
      const fbDb = {
        collection: (col) => ({
          doc: (id) => ({
            get: () => import('firebase/firestore').then(({ doc, getDoc }) =>
              getDoc(doc(db, col, id)).then(s => ({
                exists: s.exists(), data: () => s.data(), id: s.id
              }))),
            set: (data) => import('firebase/firestore').then(({ doc, setDoc }) =>
              setDoc(doc(db, col, id), data)),
            update: (data) => import('firebase/firestore').then(({ doc, updateDoc }) =>
              updateDoc(doc(db, col, id), data)),
            delete: () => import('firebase/firestore').then(({ doc, deleteDoc }) =>
              deleteDoc(doc(db, col, id))),
            collection: (subCol) => ({
              add: (data) => import('firebase/firestore').then(({ collection: col2, addDoc }) =>
                addDoc(col2(db, col, id, subCol), data).then(r => ({ id: r.id }))),
              get: () => import('firebase/firestore').then(({ collection: col2, getDocs }) =>
                getDocs(col2(db, col, id, subCol)).then(s => ({
                  docs: s.docs.map(d => ({ id: d.id, data: () => d.data(), exists: d.exists() }))
                }))),
              orderBy: (field, dir) => ({
                get: () => import('firebase/firestore').then(({ collection: col2, query, orderBy, getDocs }) =>
                  getDocs(query(col2(db, col, id, subCol), orderBy(field, dir || 'asc'))).then(s => ({
                    docs: s.docs.map(d => ({ id: d.id, data: () => d.data(), exists: d.exists() }))
                  }))),
              }),
              doc: (sid) => ({
                update: (data) => import('firebase/firestore').then(({ doc, updateDoc }) =>
                  updateDoc(doc(db, col, id, subCol, sid), data)),
                delete: () => import('firebase/firestore').then(({ doc, deleteDoc }) =>
                  deleteDoc(doc(db, col, id, subCol, sid))),
              }),
            }),
          }),
          add: (data) => import('firebase/firestore').then(({ collection: col2, addDoc }) =>
            addDoc(col2(db, col), data).then(r => ({ id: r.id }))),
          get: () => import('firebase/firestore').then(({ collection: col2, getDocs }) =>
            getDocs(col2(db, col)).then(s => ({
              docs: s.docs.map(d => ({ id: d.id, data: () => d.data(), exists: d.exists() }))
            }))),
          orderBy: (field, dir) => ({
            limit: (n) => ({
              get: () => import('firebase/firestore').then(({ collection: col2, query, orderBy, limit, getDocs }) =>
                getDocs(query(col2(db, col), orderBy(field, dir || 'desc'), limit(n))).then(s => ({
                  docs: s.docs.map(d => ({ id: d.id, data: () => d.data() }))
                }))),
            }),
            desc: () => ({
              limit: (n) => ({
                get: () => import('firebase/firestore').then(({ collection: col2, query, orderBy, limit, getDocs }) =>
                  getDocs(query(col2(db, col), orderBy(field, 'desc'), limit(n))).then(s => ({
                    docs: s.docs.map(d => ({ id: d.id, data: () => d.data() }))
                  }))),
              }),
            }),
            get: () => import('firebase/firestore').then(({ collection: col2, query, orderBy, getDocs }) =>
              getDocs(query(col2(db, col), orderBy(field, dir || 'asc'))).then(s => ({
                docs: s.docs.map(d => ({ id: d.id, data: () => d.data() }))
              }))),
          }),
        }),
      };
      // ── Sharing helpers (co-teacher access) ──
      fbDb.listSharedWithMe = (email) =>
        import('firebase/firestore').then(({ collection, query, where, getDocs }) =>
          getDocs(query(collection(db, "sharedProjects"), where("email", "==", email)))
            .then(s => s.docs.map(d => ({ id: d.id, ...d.data() }))));
      fbDb.getProject = (ownerUid, projectId) =>
        import('firebase/firestore').then(({ doc, getDoc }) =>
          getDoc(doc(db, "users", ownerUid, "projects", projectId)).then(s =>
            s.exists() ? { id: s.id, ...s.data(), students: s.data().students || [] } : null));
      fbDb.addCollaborator = (ownerUid, projectId, email, meta) =>
        import('firebase/firestore').then(async ({ doc, updateDoc, arrayUnion, addDoc, collection }) => {
          await updateDoc(doc(db, "users", ownerUid, "projects", projectId), { collaborators: arrayUnion(email) });
          await addDoc(collection(db, "sharedProjects"), {
            email, ownerUid, projectId, ...meta, createdAt: new Date().toISOString(),
          });
        });
      fbDb.removeCollaborator = (ownerUid, projectId, email) =>
        import('firebase/firestore').then(async ({ doc, updateDoc, arrayRemove, collection, query, where, getDocs, deleteDoc }) => {
          await updateDoc(doc(db, "users", ownerUid, "projects", projectId), { collaborators: arrayRemove(email) });
          const snap = await getDocs(query(collection(db, "sharedProjects"),
            where("ownerUid", "==", ownerUid), where("projectId", "==", projectId), where("email", "==", email)));
          await Promise.all(snap.docs.map(d => deleteDoc(d.ref)));
        });
      // Atomic read-modify-write for a project's `students` array.
      // Prevents rapid successive saves from overwriting each other's data
      // (previously each save wrote the whole array from stale local state).
      const _mutateStudentsOnline = (uid, projectId, mutateFn) =>
        import('firebase/firestore').then(({ doc, runTransaction }) =>
          runTransaction(db, async (tx) => {
            const ref = doc(db, "users", uid, "projects", projectId);
            const snap = await tx.get(ref);
            const data = snap.data() || {};
            const current = data.students || [];
            const next = mutateFn(current);
            tx.update(ref, { students: next });
            return next;
          }));
      // Reorder a project's subjects. `newOrder` is an array of the OLD subject
      // indices in their desired NEW sequence (e.g. [2,0,1] moves subject 3 to
      // first place). Reads the latest data inside a transaction so it can't
      // race with a concurrent mark-entry save, and re-maps every existing
      // student's subjectResults/finalMarks so their marks stay attached to
      // the correct subject after the move — marks/scores themselves never change.
      const _reorderOnline = (uid, projectId, newOrder, newNames) =>
        import('firebase/firestore').then(({ doc, runTransaction }) =>
          runTransaction(db, async (tx) => {
            const ref = doc(db, "users", uid, "projects", projectId);
            const snap = await tx.get(ref);
            const data = snap.data() || {};
            const defaultSS = { caFull: 30, examFull: 100, examPct: 70 };
            const oldSettings = data.subjectSettings || [];
            const oldStudents = data.students || [];
            const newSettings = newOrder.map(i => oldSettings[i] || defaultSS);
            const newStudents = oldStudents.map(st => ({
              ...st,
              subjectResults: newOrder.map(i => (st.subjectResults || [])[i] ?? null),
              finalMarks: newOrder.map(i => (st.finalMarks || [])[i] ?? 0),
            }));
            const payload = { subjectNames: newNames, subjectSettings: newSettings, students: newStudents };
            tx.update(ref, payload);
            return payload;
          }));
      const offlineNow = () => typeof navigator !== "undefined" && navigator.onLine === false;
      fbDb.mutateStudents = (uid, projectId, mutateFn) => {
        if (!offlineNow()) return _mutateStudentsOnline(uid, projectId, mutateFn);
        // Offline: transactions can't run, so read the cached project, apply the change and
        // queue the write — Firestore syncs it automatically when the connection returns.
        return import('firebase/firestore').then(async ({ doc, getDoc, updateDoc }) => {
          const ref = doc(db, "users", uid, "projects", projectId);
          const snap = await getDoc(ref);
          const current = (snap.data() || {}).students || [];
          const next = mutateFn(current);
          updateDoc(ref, { students: next }).catch(e => console.warn("Queued write failed:", e));
          return next;
        });
      };
      fbDb.reorderSubjects = (uid, projectId, newOrder, newNames) =>
        offlineNow()
          ? Promise.reject(new Error("Reconnect to reorder subjects"))
          : _reorderOnline(uid, projectId, newOrder, newNames);
      setFirebase({ auth: fbAuth, db: fbDb });
      setFbReady(true);
    } catch(e) { console.error('Firebase init error:', e); setFbError(true); }
  }, []);

  return { firebase, fbReady, fbError };
};

// ─── Main App ─────────────────────────────────────────────────────────────────
export default function Home() {
  const { firebase, fbReady, fbError } = useFirebase();

  const [splash,   setSplash]   = useState(true);
  const [page,     setPage]     = useState("home");
  const [dark,     setDark]     = useState(true);
  const [toast,    setToast]    = useState("");
  const [undo,     setUndo]     = useState(null);
  const [formErr,  setFormErr]  = useState(false);
  const [openSub,  setOpenSub]  = useState(null);
  useEffect(()=>{ if(!undo) return; const t=setTimeout(()=>setUndo(null),6000); return ()=>clearTimeout(t); },[undo]);
  const [showAdmin,setShowAdmin]= useState(false);
  const [isAccountBlocked, setIsAccountBlocked] = useState(false);

  const [user,      setUser]      = useState(null);
  const [userData,  setUserData]  = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [projects,  setProjects]  = useState([]);
  const [activeProjectIndex, setActiveProjectIndex] = useState(null);

  // ── Setup form state ───────────────────────────────────────────────
  const [institution,   setInstitution]   = useState("");
  const [className,     setClassName]     = useState("");
  const [examName,      setExamName]      = useState("");
  const [subjectCount,  setSubjectCount]  = useState("");
  const [subjectNames,  setSubjectNames]  = useState([]);
  const [numAssignments,setNumAssignments]= useState(1);
  const [assignOutOf,   setAssignOutOf]   = useState(20);
  const [passThreshold, setPassThreshold] = useState(33);
  const [subjectSettings, setSubjectSettings] = useState([]); // [{caFull,examFull,examPct}]
  const [showGradingEditor,setShowGradingEditor]=useState(false);
  const [customGrading,    setCustomGrading]    =useState(null);
  const [renamingProject,  setRenamingProject]  =useState(null);
  const [renameValue,      setRenameValue]      =useState("");

  // ── Entry form state ───────────────────────────────────────────────
  const [studentName,   setStudentName]   = useState("");
  const [roll,          setRoll]          = useState("");
  const [subjectEntries,setSubjectEntries]= useState([]); // [{assignments:[], mcq:'', cq:''}]
  const [viewStudent,   setViewStudent]   = useState(null);
  const [confirmModal,  setConfirmModal]  = useState(null);
  const [searchRoll,    setSearchRoll]    = useState("");
  const [saving,        setSaving]        = useState(false);

  // subject reorder — setup form (pre-creation) drag state
  const [setupDragIdx, setSetupDragIdx] = useState(null);
  const setupDragStartY = useRef(0);

  // subject reorder — existing project modal
  const [reorderModalOpen, setReorderModalOpen] = useState(false);
  const [reorderList,      setReorderList]      = useState([]); // [{origIndex, name}]
  const [dragIdx,          setDragIdx]           = useState(null);
  const dragStartY = useRef(0);
  const [studentModal,  setStudentModal]  = useState(null);

  const showToast = useCallback((msg)=>{ setToast(msg); setTimeout(()=>setToast(""),2500); },[]);

  useEffect(()=>{
    const d=localStorage.getItem("edu_dark");
    if(d!==null) setDark(JSON.parse(d));
  },[]);
  useEffect(()=>{ localStorage.setItem("edu_dark",JSON.stringify(dark)); },[dark]);

  useEffect(()=>{
    if(!firebase) return;
    const unsub=firebase.auth.onAuthStateChanged(async(u)=>{
      setUser(u); setAuthReady(true);
      if(u){
        let snap={exists:false};
        try{ snap=await firebase.db.collection("users").doc(u.uid).get(); }catch(e){ console.warn("Profile unavailable (offline?)",e); }
        if(snap.exists){
          const data=snap.data();
          setUserData(data);
          if(data.blocked){ setIsAccountBlocked(true); return; }
        }
        try{
          setProjectsLoading(true);
          const projSnap=await firebase.db.collection("users").doc(u.uid)
            .collection("projects").orderBy("createdAt","asc").get();
          const ownList=projSnap.docs.map(d=>({id:d.id,...d.data()}));
          let sharedList=[];
          try{
            const shares=await firebase.db.listSharedWithMe((u.email||"").toLowerCase());
            const loaded=await Promise.all(shares.map(async sh=>{
              try{
                const pd=await firebase.db.getProject(sh.ownerUid,sh.projectId);
                if(!pd) return null;
                return {...pd,shared:true,ownerUid:sh.ownerUid,ownerName:sh.ownerName||"a teacher"};
              }catch(e){ return null; }
            }));
            sharedList=loaded.filter(Boolean).filter(p=>!ownList.some(o=>o.id===p.id));
          }catch(e){ console.warn("Shared projects unavailable:",e); }
          setProjects([...ownList,...sharedList]);
          setProjectsLoading(false);
        }catch(e){ console.error(e); setProjectsLoading(false); }
      } else {
        setProjects([]); setActiveProjectIndex(null); setUserData(null);
      }
    });
    return()=>unsub();
  },[firebase]);

  const [projectsLoading, setProjectsLoading] = useState(false);
  const isAdmin = user?.email===ADMIN_EMAIL;

  useEffect(()=>{
    try{ const m=document.querySelector('meta[name="theme-color"]'); if(m) m.setAttribute("content", dark?"#060d19":"#f0f4f9"); }catch{}
  },[dark]);
  const pageRef = useRef("home");
  useEffect(()=>{ pageRef.current = page; },[page]);
  const go=useCallback((p)=>{
    if (p === pageRef.current) return;
    try { if (navigator.vibrate) navigator.vibrate(6); } catch {}
    try { window.history.pushState(mkHistState(p), ""); } catch {}
    pageRef.current = p;
    setPage(p);
  },[]);

  // Phone Back key: close the top pop-up first, else go to the previous screen,
  // and on the first screen ask for a second press before leaving the app.
  const onBackRef = useRef(null);
  const exitArmedRef = useRef(0);
  useEffect(()=>{
    const restore = () => { try { window.history.pushState(mkHistState(pageRef.current), ""); } catch {} };
    const closeTopOverlay = () => {
      if (confirmModal)      { setConfirmModal(null); return true; }
      if (showAdmin)         { setShowAdmin(false); return true; }
      if (studentModal)      { setStudentModal(null); return true; }
      if (shareModal)        { setShareModal(null); return true; }
      if (reorderModalOpen)  { setReorderModalOpen(false); return true; }
      if (tieModalOpen)      { setTieModalOpen(false); return true; }
      if (renamingProject)   { setRenamingProject(null); return true; }
      if (page === "app" && viewStudent) { setViewStudent(null); return true; }
      return false;
    };
    onBackRef.current = (e) => {
      if (closeTopOverlay()) { restore(); return; }
      const st = e.state;
      if (st && st.edu && st.root) {
        if (exitArmedRef.current && Date.now() - exitArmedRef.current < 2200) {
          exitArmedRef.current = 0;
          try { window.history.back(); } catch {}
          return;
        }
        exitArmedRef.current = Date.now();
        showToast("Press back again to exit");
        restore();
        return;
      }
      if (st && st.edu && st.page) { pageRef.current = st.page; setPage(st.page); }
    };
  });
  useEffect(()=>{
    if (typeof window === "undefined") return;
    try {
      window.history.replaceState(mkHistState("home", true), "");
      window.history.pushState(mkHistState("home"), "");
    } catch {}
    const onPop = (e) => { if (onBackRef.current) onBackRef.current(e); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  },[]);

  const activeProject = projects[activeProjectIndex]??null;

  // ── Helper: fresh entry state for a project ───────────────────────
  function freshEntries(proj){
    const n=proj.subjectCount||0;
    const na=proj.numAssignments||1;
    return Array(n).fill(null).map(()=>({
      assignments: Array(na).fill(""),
      mcq: "", cq: "",
    }));
  }

  // ── Calculation ───────────────────────────────────────────────────
  function calcSubject(entry, ss, proj){
    const caFull   = Number(ss.caFull??30);
    const examFull = Number(ss.examFull??100);
    const examPct  = Number(ss.examPct??70);
    const na       = Number(proj.numAssignments||1);
    const aoof     = Number(proj.assignOutOf||20);
    const maxAssign= na*aoof;
    const assignTotal=(entry.assignments||[]).reduce((s,v)=>s+Number(v||0),0);
    const ca   = Math.round(maxAssign>0?(assignTotal/maxAssign)*caFull:0);
    const mcq  = Number(entry.mcq||0);
    const cq   = Number(entry.cq||0);
    const rawExam = mcq+cq;
    const b    = Math.round(rawExam*(examPct/100)+1e-9);
    const ab   = ca+b;
    const subFull = caFull+(examPct/100)*examFull;
    const pct  = subFull>0?(ab/subFull)*100:0;
    return {ca,mcq,cq,rawExam,b,ab,subFull,pct,assignTotal,assignments:entry.assignments||[]};
  }

  function calcStudent(entries, proj){
    const scale    = proj?.gradingScale||null;
    const gpFn     = makeGetGP(scale);
    const gradeFn  = makeGetGrade(scale);
    const thresh   = proj?.passThreshold??33;
    const ss       = proj?.subjectSettings||[];
    const subResults = entries.map((entry,i)=>{
      const s=ss[i]||{caFull:30,examFull:100,examPct:70};
      const r=calcSubject(entry,s,proj);
      // Exam component (MCQ+CQ, before the examPct scaling) must independently
      // clear the pass threshold against the exam's full marks — a student
      // can't pass a subject on CA marks alone if their raw exam score is
      // below the threshold, even if the combined mark clears it.
      const examFullN   = Number(s.examFull??100);
      const examOnlyPct = examFullN>0 ? (r.rawExam/examFullN)*100 : 0;
      const examPassed   = examOnlyPct>=Number(thresh);
      const overallPassed = r.pct>=Number(thresh);
      const pass = examPassed && overallPassed;
      const gp    = pass ? gpFn(r.pct) : 0;
      const grade = pass ? gradeFn(gp) : "F";
      return {...r,gp,grade,pass,examOnlyPct};
    });
    const total=Math.round(subResults.reduce((s,r)=>s+r.ab,0));
    const fail=subResults.some(r=>!r.pass);
    const avgGP=subResults.reduce((s,r)=>s+r.gp,0)/(subResults.length||1);
    const gpa=fail?0:Math.min(parseFloat(avgGP.toFixed(2)),5);
    const grade=fail?"F":gradeFn(gpa);
    return {gpa,grade,total,subResults,status:fail?"FAIL":"PASS"};
  }

  // ── Create Project ─────────────────────────────────────────────────
  const createProject = async()=>{
    if(typeof navigator !== "undefined" && !navigator.onLine) return showToast("⚠ Go online to create a project");
    if(!examName.trim()||!subjectCount) return showToast("⚠ Fill exam name and subject count");
    const n=Number(subjectCount);
    if(n<1||n>20) return showToast("⚠ Subjects: 1–20");
    setSaving(true);
    try{
      const finalSettings=Array(n).fill(null).map((_,i)=>({
        caFull:   Number(subjectSettings[i]?.caFull  ??30),
        examFull: Number(subjectSettings[i]?.examFull??100),
        examPct:  Number(subjectSettings[i]?.examPct ??70),
      }));
      const np={
        institution: institution.trim(),
        className:   className.trim(),
        examName:    examName.trim(),
        subjectCount:n,
        subjectNames:Array.from({length:n},(_,i)=>(subjectNames[i]||"").trim()||`Subject ${i+1}`),
        numAssignments:Number(numAssignments)||1,
        assignOutOf:   Number(assignOutOf)||20,
        passThreshold: Number(passThreshold)||33,
        subjectSettings:finalSettings,
        gradingScale:showGradingEditor&&customGrading?customGrading:null,
        students:[],
        createdAt:new Date().toISOString(),
      };
      const ref=await firebase.db.collection("users").doc(user.uid).collection("projects").add(np);
      const newP={...np,id:ref.id};
      const updated=[...projects,newP];
      setProjects(updated);
      setActiveProjectIndex(updated.length-1);
      setSubjectEntries(freshEntries(newP));
      // reset form
      setInstitution("");setClassName("");setExamName("");setSubjectCount("");
      setSubjectNames([]);setSubjectSettings([]);setNumAssignments(1);setAssignOutOf(20);
      setPassThreshold(33);setShowGradingEditor(false);setCustomGrading(null);
      go("app"); showToast("✓ Project created");
    }catch(e){ showToast("✗ "+e.message); }
    setSaving(false);
  };

  const deleteProject=async(id)=>{
    if(typeof navigator !== "undefined" && !navigator.onLine) return showToast("⚠ Go online to delete a project");
    setConfirmModal({title:"Delete Project",msg:"Delete this project and ALL student data? This cannot be undone.",ok:"Delete",onOk:async()=>{ setConfirmModal(null);
    try{
      await firebase.db.collection("users").doc(user.uid).collection("projects").doc(id).delete();
      const updated=projects.filter(p=>p.id!==id);
      setProjects(updated);
      if(activeProject?.id===id) setActiveProjectIndex(null);
      showToast("✓ Deleted");
    }catch(e){ showToast("✗ "+e.message); }
    }});
    return;
  };

  const renameProject=async(id,newName)=>{
    if(typeof navigator !== "undefined" && !navigator.onLine) return showToast("⚠ Go online to rename a project");
    if(!newName.trim()) return showToast("⚠ Name required");
    try{
      await firebase.db.collection("users").doc(user.uid).collection("projects").doc(id).update({examName:newName.trim()});
      setProjects(prev=>prev.map(q=>q.id===id?{...q,examName:newName.trim()}:q));
      setRenamingProject(null); setRenameValue(""); showToast("✓ Renamed");
    }catch(e){ showToast("✗ "+e.message); }
  };

  // ── Add Student ─────────────────────────────────────────────────────
  const addStudent=()=>{
    if(!activeProject) return;
    if(!studentName.trim()||!roll.trim()){ setFormErr(true); return showToast("⚠ Name & Roll required"); }
    const rollKey=roll.trim();
    const existing=activeProject.students.find(s=>String(s.roll)===rollKey);
    if(existing){
      setConfirmModal({title:"Update Student?",msg:`Roll ${rollKey} (${existing.name}) is already saved. Replace the saved marks with these new ones?`,ok:"Update",variant:"primary",onOk:()=>commitStudent()});
      return;
    }
    commitStudent();
  };

  const commitStudent=async()=>{
    if(!activeProject) return;
    if(!studentName.trim()||!roll.trim()){ setFormErr(true); return showToast("⚠ Name & Roll required"); }
    const {gpa,grade,total,subResults,status}=calcStudent(subjectEntries,activeProject);
    const obj={
      name:studentName.trim(), roll:roll.trim(),
      gpa, grade, total, status,
      subjectResults: subResults,
      finalMarks: subResults.map(r=>r.ab),
    };
    setSaving(true);
    try{
      let confirmedUpdate = true;
      const nextStudents = await firebase.db.mutateStudents(activeProject.ownerUid||user.uid, activeProject.id, (current) => {
        const list = [...current];
        const idx = list.findIndex(s=>s.roll===obj.roll);
        if(idx!==-1){
          
          list[idx]=obj;
        } else { list.push(obj); }
        return list;
      });
      if (!confirmedUpdate) { setSaving(false); return; }
      const pr={...activeProject,students:nextStudents};
      const updated=[...projects]; updated[activeProjectIndex]=pr;
      setProjects(updated); setViewStudent(obj);
      setStudentName(""); setRoll(""); setSubjectEntries(freshEntries(activeProject));
      showToast(typeof navigator!=="undefined"&&!navigator.onLine?"✓ Saved offline — will sync":"✓ Saved");
    }catch(e){ showToast("✗ "+e.message); }
    setSaving(false);
  };

  const deleteStudent=async(rollNo)=>{
    if(!activeProject) return;
    setConfirmModal({title:"Remove Student",msg:"Remove this student permanently?",ok:"Remove",onOk:async()=>{ setConfirmModal(null);
    try{
      const removed = activeProject.students.find(s=>s.roll===rollNo);
      const projId = activeProject.id, ownerId = activeProject.ownerUid||user.uid;
      const nextStudents = await firebase.db.mutateStudents(ownerId, projId, (current) => current.filter(s=>s.roll!==rollNo));
      const pr={...activeProject,students:nextStudents};
      const updated=[...projects]; updated[activeProjectIndex]=pr;
      setProjects(updated);
      if(viewStudent?.roll===rollNo) setViewStudent(null);
      if(removed) setUndo({msg:"Student removed", fn: async()=>{
        setUndo(null);
        try{
          const restored = await firebase.db.mutateStudents(ownerId, projId, (cur)=>cur.some(s=>s.roll===removed.roll)?cur:[...cur,removed]);
          setProjects(prev=>prev.map(p=>p.id===projId?{...p,students:restored}:p));
          showToast("✓ Student restored");
        }catch(e){ showToast("✗ "+e.message); }
      }});
      else showToast("✓ Student removed");
    }catch(e){ showToast("✗ "+e.message); }
    }});
    return;
  };

  const searchStudent=()=>{
    const s=activeProject?.students.find(x=>x.roll.toLowerCase()===searchRoll.trim().toLowerCase());
    if(!s) return showToast("✗ Not found");
    setViewStudent(s);
  };

  const signOut=async()=>{
    await firebase.auth.signOut();
    setProjects([]); setActiveProjectIndex(null); setIsAccountBlocked(false);
    go("home"); showToast("✓ Signed out");
  };

  const meritRanks=activeProject?getMeritRank(activeProject.students):{};
  const [meritSort, setMeritSort] = useState("roll"); // "roll" | "merit"
  const [shareModal, setShareModal] = useState(null);
  const [online, setOnline] = useState(true);
  const [themeMode, setThemeMode] = useState("dark");     // "light" | "dark" | "system"
  const [accent, setAccent] = useState("sky");
  const [textSize, setTextSize] = useState("normal");     // "normal" | "large" | "xl"
  const [collapsedSubs, setCollapsedSubs] = useState({});
  const [projectQuery, setProjectQuery] = useState("");
  const [projectSort, setProjectSort] = useState("default");
  useEffect(() => {
    try {
      const m = localStorage.getItem("edu_theme_mode");
      if (m === "light" || m === "dark" || m === "system") setThemeMode(m);
      else { const d = localStorage.getItem("edu_dark"); if (d !== null) setThemeMode(JSON.parse(d) ? "dark" : "light"); }
      const a = localStorage.getItem("edu_accent"); if (a && ACCENTS[a]) setAccent(a);
      const t = localStorage.getItem("edu_text"); if (t && TEXT_SCALES[t]) setTextSize(t);
    } catch {}
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("edu_theme_mode", themeMode);
      localStorage.setItem("edu_accent", accent);
      localStorage.setItem("edu_text", textSize);
    } catch {}
  }, [themeMode, accent, textSize]);
  useEffect(() => {
    if (themeMode !== "system") { setDark(themeMode === "dark"); return; }
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => setDark(mq.matches);
    apply();
    if (mq.addEventListener) mq.addEventListener("change", apply);
    return () => { if (mq.removeEventListener) mq.removeEventListener("change", apply); };
  }, [themeMode]);
  useEffect(()=>{
    if(typeof window==="undefined") return;
    const ensure=(tag,attrs,sel)=>{
      if(document.querySelector(sel)) return;
      const el=document.createElement(tag);
      Object.entries(attrs).forEach(([k,v])=>el.setAttribute(k,v));
      document.head.appendChild(el);
    };
    ensure("link",{rel:"manifest",href:"/manifest.json"},'link[rel="manifest"]');
    ensure("meta",{name:"theme-color",content:"#060d19"},'meta[name="theme-color"]');
    ensure("link",{rel:"apple-touch-icon",href:"/icon-192.png"},'link[rel="apple-touch-icon"]');
    ensure("meta",{name:"apple-mobile-web-app-capable",content:"yes"},'meta[name="apple-mobile-web-app-capable"]');
    ensure("meta",{name:"mobile-web-app-capable",content:"yes"},'meta[name="mobile-web-app-capable"]');
    if(process.env.NODE_ENV==="production"&&"serviceWorker" in navigator){
      navigator.serviceWorker.register("/sw.js").catch(()=>{});
    }
    // Pre-fetch the PDF/ZIP libraries once so marksheets also work offline later.
    const warm=setTimeout(()=>{
      if(!navigator.onLine) return;
      ["https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
       "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js",
       "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js"].forEach(u=>fetch(u,{mode:"no-cors"}).catch(()=>{}));
    },4000);
    const onPrompt=(e)=>{ e.preventDefault(); window.__eduInstallEvt=e; window.dispatchEvent(new Event("edu-install-ready")); };
    const onInstalled=()=>{ window.__eduInstallEvt=null; window.dispatchEvent(new Event("edu-install-ready")); showToast("✓ EduGrade installed!"); };
    const goOnline=()=>{ setOnline(true); showToast("✓ Back online — syncing changes"); };
    const goOffline=()=>setOnline(false);
    setOnline(navigator.onLine);
    window.addEventListener("beforeinstallprompt",onPrompt);
    window.addEventListener("appinstalled",onInstalled);
    window.addEventListener("online",goOnline);
    window.addEventListener("offline",goOffline);
    return()=>{
      clearTimeout(warm);
      window.removeEventListener("beforeinstallprompt",onPrompt);
      window.removeEventListener("appinstalled",onInstalled);
      window.removeEventListener("online",goOnline);
      window.removeEventListener("offline",goOffline);
    };
  },[showToast]);
  const [tieModalOpen, setTieModalOpen] = useState(false);
  const saveTieOrder = async (updates) => {
    setSaving(true);
    try {
      const next = await firebase.db.mutateStudents(activeProject.ownerUid||user.uid, activeProject.id, (current) => current.map(s => {
        const key = String(s.roll);
        if (!(key in updates)) return s;
        const copy = { ...s };
        delete copy.tieOrder;
        return updates[key] == null ? copy : { ...copy, tieOrder: updates[key] };
      }));
      const updated = [...projects]; updated[activeProjectIndex] = { ...activeProject, students: next };
      setProjects(updated); setTieModalOpen(false); showToast("✓ Merit order updated");
    } catch (e) { showToast("✗ " + e.message); }
    setSaving(false);
  };
  const sortedByRoll=activeProject?[...activeProject.students].sort((a,b)=>String(a.roll).localeCompare(String(b.roll),undefined,{numeric:true})):[];
  const sortedByMerit=activeProject?sortByMerit(activeProject.students):[];
  const meritTableList = meritSort==="merit" ? sortedByMerit : sortedByRoll;
  const top3=activeProject?sortByMerit(activeProject.students).slice(0,3):[];
  const medalColors=["#f59e0b","#94a3b8","#cd7c2f"];
  const medals=["🥇","🥈","🥉"];

  const summaryStats=()=>{
    if(!activeProject?.students.length) return{pass:0,fail:0,rate:"0.0",avg:"0.00",total:0};
    const pass=activeProject.students.filter(s=>s.status==="PASS").length;
    const fail=activeProject.students.length-pass;
    const avg=(activeProject.students.reduce((a,s)=>a+s.gpa,0)/activeProject.students.length).toFixed(2);
    return{pass,fail,rate:((pass/activeProject.students.length)*100).toFixed(1),avg,total:activeProject.students.length};
  };

  const getSubjectStats=()=>{
    if(!activeProject?.students.length) return[];
    const nSubs=Math.max(Number(activeProject.subjectCount)||0,(activeProject.subjectNames||[]).length,...activeProject.students.map(st=>(st.subjectResults||[]).length));
    const names=Array.from({length:nSubs},(_,i)=>(activeProject.subjectNames||[])[i]||`Subject ${i+1}`);
    return names.map((name,i)=>{
      const withResults=activeProject.students.filter(s=>(s.subjectResults||[])[i]);
      const results=withResults.map(s=>s.subjectResults[i]);
      const avgPct=results.length?results.reduce((s,r)=>s+(r.pct||0),0)/results.length:0;
      const passedStudents=withResults.filter(s=>s.subjectResults[i].pass);
      const failedStudents=withResults.filter(s=>!s.subjectResults[i].pass);
      const highest=results.length?Math.max(...results.map(r=>r.ab)):0;
      const lowest=results.length?Math.min(...results.map(r=>r.ab)):0;
      const gradeCounts={}; results.forEach(r=>{ if(r.grade) gradeCounts[r.grade]=(gradeCounts[r.grade]||0)+1; });
      const topAb=results.length?Math.max(...results.map(r=>r.ab)):0;
      const topNames=withResults.filter(st=>st.subjectResults[i].ab===topAb).map(st=>st.name);
      const full=results.length?(results[0].subFull||100):100;
      return{name,gradeCounts,topNames,topAb,full,avg:avgPct.toFixed(1),passRate:((passedStudents.length/(results.length||1))*100).toFixed(0),highest:highest.toFixed(1),lowest:lowest.toFixed(1),passedStudents,failedStudents};
    });
  };

  // ── Helpers for subject settings input ────────────────────────────
  const updateSubjectSetting=(i,field,val)=>{
    setSubjectSettings(prev=>{
      const u=[...prev];
      u[i]={...(u[i]||{caFull:30,examFull:100,examPct:70}),[field]:val};
      return u;
    });
  };
  const getSS=(i)=>({caFull:30,examFull:100,examPct:70,...(subjectSettings[i]||{})});

  // ── Subject reorder: setup form (pre-creation, plain local-state swap) ──
  const moveSetupSubject = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= Number(subjectCount)) return;
    const namesArr = [...subjectNames]; const setsArr = [...subjectSettings];
    const [nMoved] = namesArr.splice(idx, 1); namesArr.splice(target, 0, nMoved);
    const [sMoved] = setsArr.splice(idx, 1); setsArr.splice(target, 0, sMoved);
    setSubjectNames(namesArr); setSubjectSettings(setsArr);
  };
  const handleSetupPointerDown = (idx) => (e) => {
    setSetupDragIdx(idx); setupDragStartY.current = e.clientY;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const handleSetupPointerMove = (e) => {
    if (setupDragIdx === null) return;
    const deltaY = e.clientY - setupDragStartY.current;
    const itemHeight = 150;
    if (Math.abs(deltaY) >= itemHeight) {
      const shift = deltaY > 0 ? 1 : -1;
      const target = setupDragIdx + shift;
      if (target >= 0 && target < Number(subjectCount)) {
        moveSetupSubject(setupDragIdx, shift);
        setSetupDragIdx(target); setupDragStartY.current = e.clientY;
      }
    }
  };
  const handleSetupPointerUp = () => setSetupDragIdx(null);

  // ── Subject reorder: existing project (modal + Firestore transaction) ──
  const openReorderModal = () => {
    const full = Array.from({ length: activeProject.subjectCount || 0 }, (_, i) => ({
      origIndex: i, name: (activeProject.subjectNames?.[i] || "").trim() || `Subject ${i + 1}`,
    }));
    setReorderList(full); setReorderModalOpen(true);
  };
  const moveReorderItem = (idx, dir) => {
    setReorderList(prev => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const arr = [...prev];
      const [moved] = arr.splice(idx, 1); arr.splice(target, 0, moved);
      return arr;
    });
  };
  const handleReorderPointerDown = (idx) => (e) => {
    setDragIdx(idx); dragStartY.current = e.clientY;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const handleReorderPointerMove = (e) => {
    if (dragIdx === null) return;
    const deltaY = e.clientY - dragStartY.current;
    const itemHeight = 56;
    if (Math.abs(deltaY) >= itemHeight) {
      const shift = deltaY > 0 ? 1 : -1;
      const target = dragIdx + shift;
      if (target >= 0 && target < reorderList.length) {
        moveReorderItem(dragIdx, shift);
        setDragIdx(target); dragStartY.current = e.clientY;
      }
    }
  };
  const handleReorderPointerUp = () => setDragIdx(null);
  const saveReorderOrder = async () => {
    const newOrder = reorderList.map(it => it.origIndex);
    const newNames = reorderList.map(it => it.name);
    setSaving(true);
    try {
      const result = await firebase.db.reorderSubjects(activeProject.ownerUid||user.uid, activeProject.id, newOrder, newNames);
      const pr = { ...activeProject, ...result };
      const updated = [...projects]; updated[activeProjectIndex] = pr;
      setProjects(updated);
      setSubjectEntries(freshEntries(pr));
      setViewStudent(null);
      setReorderModalOpen(false);
      showToast("✓ Subject order updated");
    } catch (e) { showToast("✗ " + e.message); }
    setSaving(false);
  };

  // ── Render ─────────────────────────────────────────────────────────
  const visibleProjects = (() => {
    const q = projectQuery.trim().toLowerCase();
    const list = projects.map((p, i) => ({ p, i })).filter(({ p }) =>
      !q || [p.examName, p.institution, p.className].filter(Boolean).join(" ").toLowerCase().includes(q));
    const by = {
      default: (a, b) => a.i - b.i,
      new: (a, b) => b.i - a.i,
      name: (a, b) => String(a.p.examName).localeCompare(String(b.p.examName)),
      students: (a, b) => (b.p.students?.length || 0) - (a.p.students?.length || 0),
    };
    return list.sort(by[projectSort] || by.default);
  })();

  return (
    <>
      <GlobalStyle dark={dark} accent={accent} textScale={TEXT_SCALES[textSize] || 1}/>
      {toast&&<Toast msg={toast}/>}
      {undo&&!toast&&(
        <div style={{position:"fixed",left:"50%",transform:"translateX(-50%)",bottom:"calc(80px + env(safe-area-inset-bottom))",zIndex:9998,background:"var(--surface)",border:"1px solid var(--border)",borderRadius:40,padding:"8px 8px 8px 18px",display:"flex",alignItems:"center",gap:14,fontSize:13,fontWeight:600,color:"var(--text)",boxShadow:"0 12px 40px rgba(0,0,0,0.32)",whiteSpace:"nowrap",animation:"toastPop 0.24s cubic-bezier(0.34,1.56,0.64,1)"}}>
          {undo.msg}
          <button onClick={undo.fn} style={{border:"none",cursor:"pointer",background:"var(--sky)",color:"#fff",fontWeight:800,fontSize:12.5,padding:"7px 16px",borderRadius:30,fontFamily:"inherit"}}>Undo</button>
        </div>
      )}
      {!online&&(
        <div style={{position:"fixed",left:"50%",transform:"translateX(-50%)",bottom:"calc(78px + env(safe-area-inset-bottom))",zIndex:1500,background:"color-mix(in srgb,var(--yellow) 16%,var(--surface))",border:"1px solid color-mix(in srgb,var(--yellow) 40%,var(--border))",color:"var(--yellow)",padding:"7px 16px",borderRadius:30,fontSize:11.5,fontWeight:700,whiteSpace:"nowrap",boxShadow:"0 8px 24px rgba(0,0,0,0.3)",animation:"fadeIn 0.25s ease",display:"flex",alignItems:"center",gap:7}}><IcoWifiOff s={14}/> Offline · changes sync when you're back</div>
      )}
      {splash&&<LogoSplash onDone={()=>setSplash(false)}/>}
      {confirmModal&&(
        <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:9999,display:"flex",alignItems:"center",justifyContent:"center",padding:"0 24px"}}>
          <div style={{background:"var(--surface)",border:"1px solid var(--border)",borderRadius:20,padding:24,width:"100%",maxWidth:340,animation:"up 0.2s ease"}}>
            <div style={{fontWeight:700,fontSize:16,marginBottom:8}}>{confirmModal.title}</div>
            <div style={{color:"var(--text2)",fontSize:13,marginBottom:20,lineHeight:1.5}}>{confirmModal.msg}</div>
            <div style={{display:"flex",gap:10}}>
              <Btn variant="ghost" onClick={()=>setConfirmModal(null)} style={{flex:1}}>Cancel</Btn>
              <Btn variant={confirmModal.variant||"danger"} onClick={()=>{setConfirmModal(null);confirmModal.onOk();}} style={{flex:1}}>{confirmModal.ok}</Btn>
            </div>
          </div>
        </div>
      )}
      {isAccountBlocked&&<BlockedModal onSignOut={signOut}/>}
      {showAdmin&&firebase&&<AdminPanel firebase={firebase} showToast={showToast} onClose={()=>setShowAdmin(false)}/>}
      {studentModal&&<StudentListModal title={studentModal.title} students={studentModal.students} color={studentModal.color} onClose={()=>setStudentModal(null)}/>}
      {shareModal&&firebase&&<ShareModal project={shareModal} firebase={firebase} user={user} userData={userData} showToast={showToast} onClose={()=>setShareModal(null)} onChanged={(list)=>{setProjects(prev=>prev.map(p=>p.id===shareModal.id?{...p,collaborators:list}:p));setShareModal(m=>m?{...m,collaborators:list}:m);}}/>}

      <div className="app-shell" style={{maxWidth:520,margin:"0 auto",padding:"0 16px 120px",minHeight:"100vh"}}>

        {/* ── Not logged in ── */}
        {fbReady&&authReady&&!user&&(
          <AuthPage firebase={firebase} onAuth={()=>{}} showToast={showToast}/>
        )}

        {fbReady&&authReady&&user&&!fbError&&!isAccountBlocked&&(
          <>
            <header className="appbar">
              <div className="appbar-brand"><EduGradeLogo size={30}/><span>EduGrade</span></div>
              <div style={{marginLeft:"auto",display:"flex",alignItems:"center",gap:12}}>
                <span className="sync" data-off={online?"0":"1"} data-saving={saving?"1":"0"}><i/>{!online?"Offline":saving?"Saving…":"Synced"}</span>
                <button className="appbar-avatar" aria-label="Account and settings" onClick={()=>go("settings")}>{(userData?.name||user?.email||"?")[0].toUpperCase()}</button>
              </div>
            </header>


            {/* ── HOME ── */}
            {page==="home"&&(
              <div className="page" data-sec="home">
                {/* Overview hero */}
                {(()=>{
                  const totalStudents=projects.reduce((a,p)=>a+(p.students?.length||0),0);
                  const passed=projects.reduce((a,p)=>a+(p.students||[]).filter(s=>s.status==="PASS").length,0);
                  const rate=totalStudents?((passed/totalStudents)*100).toFixed(0):"0";
                  return(
                    <div className="hero">
                      <div className="hero-eyebrow">{todayLabel()}</div>
                      <h1>{greetNow()}, {userData?.name||user.displayName||user.email.split("@")[0]}</h1>
                      <p>{projects.length>0?"Here is how your classes are doing.":"Create your first project to start grading."}</p>
                      {projects.length>0&&(
                        <div className="hero-stats">
                          <div className="hero-stat"><b style={{color:"var(--text)"}}><AnimatedNumber value={projects.length}/></b><span>Projects</span></div>
                          <div className="hero-stat"><b style={{color:"var(--text)"}}><AnimatedNumber value={totalStudents}/></b><span>Students</span></div>
                          <div className="hero-stat"><b style={{color:"var(--green)"}}><AnimatedNumber value={`${rate}%`}/></b><span>Pass rate</span></div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Projects */}
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
                  <div style={{fontWeight:700,fontSize:14,letterSpacing:"-0.01em",display:"flex",alignItems:"center",gap:8}}>My Projects<span className="count-chip">{projects.length}</span></div>
                  <Btn size="sm" onClick={()=>go("setup")}><IcoPlus s={14} c="#fff"/> New exam</Btn>
                </div>

                {projects.length>3&&(
                  <div style={{display:"flex",gap:8,marginBottom:12}}>
                    <input placeholder="Search projects…" value={projectQuery} onChange={e=>setProjectQuery(e.target.value)} style={{flex:1}}/>
                    <select value={projectSort} onChange={e=>setProjectSort(e.target.value)} aria-label="Sort projects" style={{padding:"0 10px",borderRadius:10,border:"1px solid var(--border)",background:"var(--surface2)",color:"var(--text)",fontFamily:"var(--font-sans)",fontSize:13,minHeight:44}}>
                      <option value="default">Default</option>
                      <option value="new">Newest</option>
                      <option value="name">Name</option>
                      <option value="students">Most students</option>
                    </select>
                  </div>
                )}
                {projects.length>0&&projectQuery.trim()&&visibleProjects.length===0&&(
                  <div style={{textAlign:"center",color:"var(--text2)",fontSize:13,padding:"28px 0"}}>No projects match “{projectQuery.trim()}”</div>
                )}
                {projectsLoading?([1,2].map(k=>(
                  <div key={k} style={{background:"var(--surface)",border:"1px solid var(--border)",borderRadius:16,marginBottom:9,padding:"14px 16px",display:"flex",gap:14,alignItems:"center"}}>
                    <div style={{width:46,height:46,borderRadius:14,background:"var(--border)",flexShrink:0,animation:"pulse 1.5s ease-in-out infinite"}}/>
                    <div style={{flex:1}}>
                      <div style={{height:13,borderRadius:6,background:"var(--border)",marginBottom:9,width:"55%",animation:"pulse 1.5s ease-in-out infinite"}}/>
                      <div style={{height:10,borderRadius:6,background:"var(--border)",width:"38%",animation:"pulse 1.5s ease-in-out 0.2s infinite"}}/>
                    </div>
                  </div>
                ))):projects.length===0?(
                  <div style={{textAlign:"center",padding:"48px 24px",background:"var(--surface)",border:"1.5px dashed var(--border)",borderRadius:20}}>
                    <div style={{display:"flex",justifyContent:"center"}}><EmptyArt kind="project"/></div>
                    <div style={{fontWeight:700,fontSize:16,marginBottom:8}}>No projects yet</div>
                    <div style={{fontSize:13,color:"var(--text2)",marginBottom:20,lineHeight:1.6}}>Create your first grading project<br/>to start entering student marks</div>
                    <Btn onClick={()=>go("setup")}>＋ New Project</Btn>
                  </div>
                ):visibleProjects.map(({p,i})=>{
                  const pass=p.students.filter(s=>s.status==="PASS").length;
                  const passRate=p.students.length?((pass/p.students.length)*100).toFixed(0):0;
                  const sub=p.institution?`${p.institution}${p.className?" · "+p.className:""}`:(p.className||"");
                  return(
                    <div key={p.id} className="project-card pcard" style={{"--i":Math.min(i,8)}}>
                      <div className="pcard-main" onClick={()=>{setActiveProjectIndex(i);setSubjectEntries(freshEntries(p));setViewStudent(null);go("app");}}>
                        <div className="pcard-icon"><IcoDoc s={20} c="var(--sky)"/></div>
                        <div style={{flex:1,minWidth:0}}>
                          <div className="pcard-title">{p.examName}{p.shared&&<Pill color="var(--indigo)">Shared · {p.ownerName}</Pill>}{!p.shared&&(p.collaborators||[]).length>0&&<Pill color="var(--sky)"><IcoUsers s={11}/> {(p.collaborators||[]).length}</Pill>}</div>
                          {sub&&<div className="pcard-sub">{sub}</div>}
                          <div className="pcard-meta"><span>{p.students.length} students</span><span>{p.subjectCount} subjects</span>{p.students.length>0&&<span>{passRate}% pass</span>}</div>
                        </div>
                        {p.students.length>0&&<ProgressRing value={Number(passRate)} size={50} stroke={5}/>}
                      </div>
                      {!p.shared&&(
                        <div className="pcard-actions">
                          <button onClick={e=>{e.stopPropagation();setRenamingProject(p.id);setRenameValue(p.examName);}}><IcoPencil s={14}/> Rename</button>
                          <button onClick={e=>{e.stopPropagation();setShareModal(p);}}><IcoUsers s={14}/> Share</button>
                          <button className="danger" onClick={e=>{e.stopPropagation();deleteProject(p.id);}}><IcoTrash s={14}/> Delete</button>
                        </div>
                      )}
                    </div>
                  );
                })}

                {renamingProject&&(
                  <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",zIndex:999,display:"flex",alignItems:"center",justifyContent:"center",padding:"0 20px"}}>
                    <div style={{background:"var(--surface)",border:"1px solid var(--border)",borderRadius:20,padding:24,width:"100%",maxWidth:380}}>
                      <div style={{fontWeight:700,fontSize:16,marginBottom:16}}>Rename Project</div>
                      <input autoFocus value={renameValue} onChange={e=>setRenameValue(e.target.value)} onKeyDown={e=>e.key==="Enter"&&renameProject(renamingProject,renameValue)} placeholder="Project name" style={{marginBottom:14}}/>
                      <div style={{display:"flex",gap:10}}>
                        <Btn variant="secondary" onClick={()=>setRenamingProject(null)} style={{flex:1}}>Cancel</Btn>
                        <Btn onClick={()=>renameProject(renamingProject,renameValue)} style={{flex:1}}>Save</Btn>
                      </div>
                    </div>
                  </div>
                )}


              </div>
            )}

            {/* ── SETUP ── */}
            {page==="setup"&&(
              <div className="page" data-sec="setup">
                <SectionHeader label="New Project" title="New Exam" subtitle="Fill in your project details"/>

                <div style={{fontSize:10,fontWeight:700,color:"var(--text2)",letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:8,marginTop:4}}>Basic Info</div>
                <Card style={{marginBottom:14}}>
                  <div style={{display:"flex",flexDirection:"column",gap:12}}>
                    <div>
                      <Label>Exam / Project Name ✱</Label>
                      <input placeholder="e.g. Annual Exam 2025" value={examName} onChange={e=>setExamName(e.target.value)}/>
                    </div>
                    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
                      <div>
                        <Label>Institution</Label>
                        <input placeholder="School name" value={institution} onChange={e=>setInstitution(e.target.value)}/>
                      </div>
                      <div>
                        <Label>Class / Grade</Label>
                        <input placeholder="e.g. Class 6" value={className} onChange={e=>setClassName(e.target.value)}/>
                      </div>
                    </div>
                    <div>
                      <Label>Number of Subjects ✱</Label>
                      <input type="number" placeholder="e.g. 11" value={subjectCount} min={1} max={20}
                        onChange={e=>{
                          setSubjectCount(e.target.value);
                          const n=Number(e.target.value);
                          setSubjectNames(Array(n).fill(""));
                          setSubjectSettings(Array(n).fill(null).map(()=>({caFull:30,examFull:100,examPct:70})));
                        }}/>
                    </div>
                  </div>
                </Card>

                {subjectCount&&Number(subjectCount)>=1&&(
                  <div>
                    <div style={{fontSize:10,fontWeight:700,color:"var(--text2)",letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:8}}>Subjects <span style={{opacity:0.7,textTransform:"none",letterSpacing:0}}>· drag ⠿ or use arrows to reorder</span></div>
                    <Card style={{marginBottom:14}}>
                      <div style={{display:"flex",flexDirection:"column",gap:10}} onPointerMove={handleSetupPointerMove} onPointerUp={handleSetupPointerUp} onPointerLeave={handleSetupPointerUp}>
                        {Array(Number(subjectCount)).fill(null).map((_,i)=>{
                          const ss=getSS(i);
                          const subFull=Number(ss.caFull)+((Number(ss.examPct)||70)/100)*Number(ss.examFull||100);
                          return(
                            <div key={i} style={{background:"var(--surface2)",border:"1px solid var(--border)",borderRadius:14,padding:"14px 16px",position:"relative",overflow:"hidden",opacity:setupDragIdx===i?0.6:1}}>
                              <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:12}}>
                                <div onPointerDown={handleSetupPointerDown(i)} style={{cursor:"grab",touchAction:"none",fontSize:16,color:"var(--text3)",padding:"2px 4px",flexShrink:0,userSelect:"none"}}>⠿</div>
                                <div style={{width:22,height:22,borderRadius:7,background:"color-mix(in srgb,var(--sky) 16%,var(--surface))",color:"var(--sky)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:10,fontWeight:800,flexShrink:0}}>{i+1}</div>
                                <input placeholder={`Subject ${i+1} name`} value={subjectNames[i]||""} onChange={e=>{const u=[...subjectNames];u[i]=e.target.value;setSubjectNames(u);}} style={{margin:0}}/>
                                <div style={{display:"flex",flexDirection:"column",gap:2,flexShrink:0}}>
                                  <button onClick={()=>moveSetupSubject(i,-1)} disabled={i===0} style={{background:"var(--surface3)",border:"1px solid var(--border)",borderRadius:5,color:"var(--text2)",width:22,height:16,fontSize:9,cursor:i===0?"default":"pointer",opacity:i===0?0.35:1,lineHeight:"1"}}>▲</button>
                                  <button onClick={()=>moveSetupSubject(i,1)} disabled={i===Number(subjectCount)-1} style={{background:"var(--surface3)",border:"1px solid var(--border)",borderRadius:5,color:"var(--text2)",width:22,height:16,fontSize:9,cursor:i===Number(subjectCount)-1?"default":"pointer",opacity:i===Number(subjectCount)-1?0.35:1,lineHeight:"1"}}>▼</button>
                                </div>
                              </div>
                              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:8}}>
                                <div>
                                  <div style={{fontSize:9.5,fontWeight:700,color:"#818cf8",letterSpacing:"0.06em",textTransform:"uppercase",marginBottom:4}}>CA Full</div>
                                  <input type="number" value={ss.caFull??30} min={0} onChange={e=>updateSubjectSetting(i,"caFull",e.target.value)} style={{textAlign:"center"}}/>
                                </div>
                                <div>
                                  <div style={{fontSize:9.5,fontWeight:700,color:"var(--sky)",letterSpacing:"0.06em",textTransform:"uppercase",marginBottom:4}}>Exam Full</div>
                                  <input type="number" value={ss.examFull??100} min={1} onChange={e=>updateSubjectSetting(i,"examFull",e.target.value)} style={{textAlign:"center"}}/>
                                </div>
                                <div>
                                  <div style={{fontSize:9.5,fontWeight:700,color:"var(--amber)",letterSpacing:"0.06em",textTransform:"uppercase",marginBottom:4}}>Exam %</div>
                                  <input type="number" value={ss.examPct??70} min={0} max={100} onChange={e=>updateSubjectSetting(i,"examPct",e.target.value)} style={{textAlign:"center"}}/>
                                </div>
                              </div>
                              <div style={{marginTop:10,fontSize:11,color:"var(--text2)",display:"flex",gap:12,flexWrap:"wrap",paddingTop:8,borderTop:"1px solid var(--border)"}}>
                                <span>CA: <b style={{color:"#818cf8"}}>{ss.caFull??30}</b></span>
                                <span>B: <b style={{color:"var(--amber)"}}>{((Number(ss.examPct)||70)/100*(Number(ss.examFull)||100)).toFixed(0)}</b></span>
                                <span>Max: <b style={{color:"var(--sky)"}}>{Math.round(Number(ss.caFull??30)+((Number(ss.examPct)||70)/100)*Number(ss.examFull||100))}</b></span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </Card>
                  </div>
                )}

                <div style={{fontSize:10,fontWeight:700,color:"var(--text2)",letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:8}}>CA Settings</div>
                <Card style={{marginBottom:14}}>
                  <div style={{display:"flex",flexDirection:"column",gap:10}}>
                    <div style={{display:"flex",alignItems:"center",gap:10}}>
                      <span style={{fontSize:12,color:"var(--text2)",flex:1}}>Number of Assignments</span>
                      <input type="number" value={numAssignments} min={1} max={10} onChange={e=>setNumAssignments(Math.max(1,Number(e.target.value)))} style={{width:70,textAlign:"center"}}/>
                    </div>
                    <div style={{display:"flex",alignItems:"center",gap:10}}>
                      <span style={{fontSize:12,color:"var(--text2)",flex:1}}>Full Marks per Assignment</span>
                      <input type="number" value={assignOutOf} min={1} onChange={e=>setAssignOutOf(Number(e.target.value))} style={{width:70,textAlign:"center"}}/>
                    </div>
                    <div style={{fontSize:11,color:"var(--text3)"}}>
                      CA = (Σ assignments / {numAssignments}×{assignOutOf}) × CA Full
                    </div>
                  </div>
                </Card>

                <div style={{fontSize:10,fontWeight:700,color:"var(--text2)",letterSpacing:"0.1em",textTransform:"uppercase",marginBottom:8}}>Pass & Grading</div>
                <Card style={{marginBottom:14}}>
                  <div style={{display:"flex",flexDirection:"column",gap:12}}>
                    <div style={{display:"flex",alignItems:"center",gap:12}}>
                      <div style={{flex:1}}>
                        <div style={{fontWeight:700,fontSize:12.5,marginBottom:2}}>Pass Threshold %</div>
                        <div style={{fontSize:11,color:"var(--text2)"}}>Minimum % to pass each subject</div>
                      </div>
                      <input type="number" value={passThreshold} onChange={e=>setPassThreshold(Number(e.target.value))} min={0} max={100} style={{width:70,textAlign:"center",fontWeight:700}}/>
                      <span style={{fontSize:12,color:"var(--text3)"}}>%</span>
                    </div>
                    <div>
                      <label style={{display:"flex",alignItems:"center",gap:9,fontSize:12.5,fontWeight:600,cursor:"pointer",marginBottom:8}}>
                        <input type="checkbox" checked={showGradingEditor} onChange={e=>{setShowGradingEditor(e.target.checked);if(!e.target.checked)setCustomGrading(null);}} style={{width:"auto",accentColor:"var(--sky)",cursor:"pointer"}}/>
                        Custom Grading Scale
                      </label>
                      {showGradingEditor&&(
                        <div style={{display:"flex",flexDirection:"column",gap:7}}>
                          <div style={{fontSize:11,color:"var(--text2)",marginBottom:2}}>Minimum % to achieve each grade:</div>
                          {(customGrading||DEFAULT_GRADING).map((row,i)=>(
                            <div key={i} style={{display:"flex",alignItems:"center",gap:8}}>
                              <div style={{width:36,fontWeight:700,fontSize:12,color:gradeColor(row.grade),fontFamily:"var(--font-mono)"}}>{row.grade}</div>
                              <input type="number" value={row.min} min={0} max={100}
                                onChange={e=>{const u=(customGrading||DEFAULT_GRADING).map((r,j)=>j===i?{...r,min:Number(e.target.value)}:r);setCustomGrading(u);}}
                                style={{width:70,textAlign:"center"}}/>
                              <span style={{fontSize:11,color:"var(--text3)"}}>%</span>
                              <span style={{fontSize:11,color:"var(--text2)",flex:1}}>→ GP {row.gp}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </Card>

                <Btn onClick={createProject} loading={saving} style={{width:"100%",marginBottom:80}} size="lg">Create Project →</Btn>
              </div>
            )}

            {page==="app"&&(
              <div className="page" data-sec="entry">
                {!activeProject?(
                  <div style={{textAlign:"center",padding:"60px 0"}}>
                    <div style={{fontSize:40,marginBottom:12}}>📋</div>
                    <div style={{color:"var(--text2)",marginBottom:16}}>Select a project from Home</div>
                    <Btn onClick={()=>go("home")}>← Go Home</Btn>
                  </div>
                ):(
                  <>
                    <SectionHeader
                      label="Mark Entry"
                      title={activeProject.examName}
                      subtitle={[activeProject.institution,activeProject.className].filter(Boolean).join(" · ")||"Enter student marks"}
                    />
                    <div style={{display:"flex",justifyContent:"flex-end",marginBottom:14,marginTop:-8}}>
                      <button onClick={openReorderModal} style={{background:"var(--surface2)",border:"1px solid var(--border)",borderRadius:10,padding:"6px 10px",fontSize:12,fontWeight:700,color:"var(--sky)",cursor:"pointer"}}>Reorder subjects</button>
                    </div>

                    {reorderModalOpen && (
                      <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.6)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:9999}} onClick={()=>setReorderModalOpen(false)}>
                        <div onClick={e=>e.stopPropagation()} style={{background:"var(--surface)",borderRadius:"20px 20px 0 0",padding:20,width:"100%",maxWidth:480,maxHeight:"80vh",overflowY:"auto",border:"1px solid var(--border)",borderBottom:"none"}}>
                          <div style={{fontWeight:800,fontSize:15,marginBottom:4}}>Reorder Subjects</div>
                          <div style={{fontSize:11.5,color:"var(--text2)",marginBottom:14}}>Drag ⠿ or use the arrows. This updates the order everywhere — entry page, marksheet, and every student already saved.</div>
                          <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:16}} onPointerMove={handleReorderPointerMove} onPointerUp={handleReorderPointerUp} onPointerLeave={handleReorderPointerUp}>
                            {reorderList.map((item,i)=>(
                              <div key={item.origIndex} style={{display:"flex",alignItems:"center",gap:10,background:"var(--surface2)",border:"1px solid var(--border)",borderRadius:12,padding:"10px 12px",opacity:dragIdx===i?0.6:1}}>
                                <div onPointerDown={handleReorderPointerDown(i)} style={{cursor:"grab",touchAction:"none",fontSize:16,color:"var(--text3)",userSelect:"none"}}>⠿</div>
                                <div style={{width:20,height:20,borderRadius:6,background:"color-mix(in srgb,var(--sky) 16%,var(--surface))",color:"var(--sky)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:10,fontWeight:800,flexShrink:0}}>{i+1}</div>
                                <div style={{flex:1,fontSize:13,fontWeight:600}}>{item.name}</div>
                                <button onClick={()=>moveReorderItem(i,-1)} disabled={i===0} style={{background:"var(--surface3)",border:"1px solid var(--border)",borderRadius:6,color:"var(--text2)",width:26,height:22,fontSize:11,cursor:i===0?"default":"pointer",opacity:i===0?0.35:1}}>▲</button>
                                <button onClick={()=>moveReorderItem(i,1)} disabled={i===reorderList.length-1} style={{background:"var(--surface3)",border:"1px solid var(--border)",borderRadius:6,color:"var(--text2)",width:26,height:22,fontSize:11,cursor:i===reorderList.length-1?"default":"pointer",opacity:i===reorderList.length-1?0.35:1}}>▼</button>
                              </div>
                            ))}
                          </div>
                          <div style={{display:"flex",gap:10}}>
                            <Btn variant="secondary" onClick={()=>setReorderModalOpen(false)} style={{flex:1}}>Cancel</Btn>
                            <Btn onClick={saveReorderOrder} loading={saving} style={{flex:1}}>Save Order</Btn>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Add Student Card */}
                    <Card style={{marginBottom:14,borderRadius:14}}>
                      {(()=>{
                        const rolls=new Set(activeProject.students.map(s=>String(s.roll)));
                        let nextRoll=1; while(rolls.has(String(nextRoll))) nextRoll++;
                        const n=activeProject.subjectCount||0;
                        const allCollapsed=n>0&&Array.from({length:n}).every((_,i)=>collapsedSubs[i]);
                        return(
                          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,marginBottom:14}}>
                            <div>
                              <div style={{fontWeight:700,fontSize:14,letterSpacing:"-0.01em"}}>+ Add / Update Student</div>
                              <div style={{fontSize:11,color:"var(--text2)",marginTop:3}}>
                                {activeProject.students.length} saved
                                {activeProject.students.length>0&&<> · <button onClick={()=>setRoll(String(nextRoll))} style={{border:"none",background:"none",color:"var(--sky)",fontWeight:700,fontSize:11,padding:0}}>Next roll: {nextRoll}</button></>}
                              </div>
                            </div>
                            {n>1&&<button onClick={()=>{const next={};for(let i=0;i<n;i++) next[i]=!allCollapsed;setCollapsedSubs(next);}} style={{background:"var(--surface2)",border:"1px solid var(--border)",borderRadius:9,padding:"6px 10px",fontSize:11.5,fontWeight:700,color:"var(--text2)",whiteSpace:"nowrap"}}>{allCollapsed?"Expand all":"Collapse all"}</button>}
                          </div>
                        );
                      })()}
                      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:14}}>
                        <div><Label>Student Name</Label>
                          <input placeholder="Full name" value={studentName} className={formErr&&!studentName.trim()?"err":undefined} aria-invalid={formErr&&!studentName.trim()} onChange={e=>setStudentName(e.target.value)}/>
                        </div>
                        <div><Label>Roll No.</Label>
                          <input placeholder="Roll" value={roll} className={formErr&&!roll.trim()?"err":undefined} aria-invalid={formErr&&!roll.trim()} onChange={e=>setRoll(e.target.value)}/>
                        </div>
                      </div>

                      {/* Per-subject entry */}
                      <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:14}}>
                        {(()=>{
                          const typed=subjectEntries.some(en=>(en.assignments||[]).some(v=>v!==""&&v!=null)||(en.mcq!==""&&en.mcq!=null)||(en.cq!==""&&en.cq!=null));
                          if(!typed) return null;
                          const live=calcStudent(subjectEntries,activeProject);
                          return <LiveResultBar status={live.status} gpa={live.gpa} total={live.total} passed={live.subResults.filter(r=>r.pass).length} count={live.subResults.length} name={studentName} roll={roll}/>;
                        })()}
                        {Array(activeProject.subjectCount).fill(null).map((_,si)=>{
                          const subName=activeProject.subjectNames?.[si]||`Subject ${si+1}`;
                          const ss=activeProject.subjectSettings?.[si]||{caFull:30,examFull:100,examPct:70};
                          const entry=subjectEntries[si]||{assignments:[],mcq:"",cq:""};
                          const na=activeProject.numAssignments||1;
                          const aoof=activeProject.assignOutOf||20;
                          // Live calc
                          const r=calcSubject(entry,ss,activeProject);
                          const gpFn=makeGetGP(activeProject.gradingScale||null);
                          const gradeFn=makeGetGrade(activeProject.gradingScale||null);
                          const pctLive=r.pct;
                          const TCH=(entry.assignments||[]).some(v=>v!==""&&v!=null)||(entry.mcq!==""&&entry.mcq!=null)||(entry.cq!==""&&entry.cq!=null);
                          const grLive=gradeFn(gpFn(pctLive));
                          const examFullLive   = Number(ss.examFull??100);
                          const examOnlyPctLive = examFullLive>0 ? (r.rawExam/examFullLive)*100 : 0;
                          const passLive=pctLive>=(activeProject.passThreshold??33) && examOnlyPctLive>=(activeProject.passThreshold??33);
                          const subFull=Number(ss.caFull)+((Number(ss.examPct)||70)/100)*Number(ss.examFull||100);

                          return(
                            <div key={si} style={{borderTop:"1px solid var(--border)",overflow:"hidden"}}>
                              {/* Subject header */}
                              <div onClick={()=>setCollapsedSubs(p=>({...p,[si]:!p[si]}))} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setCollapsedSubs(p=>({...p,[si]:!p[si]}));}}} role="button" tabIndex={0} aria-expanded={!collapsedSubs[si]} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 14px",borderBottom:collapsedSubs[si]?"none":"1px solid var(--border)",background:"var(--surface3)",cursor:"pointer",userSelect:"none"}}>
                                <div style={{fontWeight:700,fontSize:13,display:"flex",alignItems:"center",gap:8}}>
                                  <span style={{display:"inline-flex",transition:"transform 0.2s",transform:collapsedSubs[si]?"rotate(-90deg)":"none",color:"var(--text2)"}}><IcoChevron s={14}/></span>
                                  {subName}
                                  {(()=>{
                                    const touched=(entry.assignments||[]).some(v=>v!==""&&v!=null)||(entry.mcq!==""&&entry.mcq!=null)||(entry.cq!==""&&entry.cq!=null);
                                    return !touched?<span style={{fontSize:10,fontWeight:600,color:"var(--text3)"}}>Empty</span>:null;
                                  })()}
                                </div>
                                <div style={{display:"flex",alignItems:"center",gap:8}}>
                                  <span style={{fontSize:11,color:"var(--text2)"}}>/{Math.round(subFull)}</span>
                                  {TCH&&<span style={{fontWeight:800,fontSize:14,color:gradeColor(grLive),fontFamily:"var(--font-mono)"}}>{grLive}</span>}
                                  {TCH&&<span style={{fontWeight:700,fontSize:13,color:"var(--text)",fontFamily:"var(--font-mono)"}}>{r.ab}</span>}
                                  {(entry.assignments||[]).some(v=>v!==""&&v!=null)||(entry.mcq!==""&&entry.mcq!=null)||(entry.cq!==""&&entry.cq!=null)?<Pill color={passLive?"var(--green)":"var(--red)"}>{passLive?"Pass":"Fail"}</Pill>:<span style={{fontSize:11,color:"var(--text3)"}}>—</span>}
                                </div>
                              </div>

                              <div className="acc" data-open={collapsedSubs[si]?"0":"1"}><div className="acc-in"><div style={{padding:"10px 12px",display:"flex",flexDirection:"column",gap:7}}>
                                {Array(na).fill(null).map((_,ai)=>(
                                  <div key={ai} style={{display:"flex",alignItems:"center",gap:10}}>
                                    <span style={{fontSize:11.5,color:"var(--text2)",fontWeight:600,minWidth:90}}>Assignment {ai+1}</span>
                                    <input type="number" placeholder="0" min={0} max={aoof} value={(entry.assignments||[])[ai]??""} onChange={e=>{setSubjectEntries(prev=>prev.map((en,s)=>{if(s!==si)return en;const a=[...(en.assignments||[])];a[ai]=clampMark(e.target.value,aoof);return{...en,assignments:a};}));}} style={{flex:1,textAlign:"center"}}/>
                                    <span style={{fontSize:11,color:"var(--text3)",minWidth:28}}>/{aoof}</span>
                                  </div>
                                ))}
                                <div style={{display:"flex",alignItems:"center",gap:10}}>
                                  <span style={{fontSize:11.5,color:"var(--text2)",fontWeight:600,minWidth:90}}>MCQ / Oral</span>
                                  <input type="number" placeholder="0" min={0} value={entry.mcq??""} onChange={e=>setSubjectEntries(prev=>prev.map((en,s)=>s===si?{...en,mcq:clampMark(e.target.value,ss.examFull||100)}:en))} style={{flex:1,textAlign:"center"}}/>
                                  <span style={{fontSize:11,color:"var(--text3)",minWidth:28}}>/{ss.examFull||100}</span>
                                </div>
                                <div style={{display:"flex",alignItems:"center",gap:10}}>
                                  <span style={{fontSize:11.5,color:"var(--text2)",fontWeight:600,minWidth:90}}>CQ / Written</span>
                                  <input type="number" placeholder="0" min={0} value={entry.cq??""} onChange={e=>setSubjectEntries(prev=>prev.map((en,s)=>s===si?{...en,cq:clampMark(e.target.value,ss.examFull||100)}:en))} style={{flex:1,textAlign:"center"}}/>
                                  <span style={{fontSize:11,color:"var(--text3)",minWidth:28}}>/{ss.examFull||100}</span>
                                </div>
                                <div style={{borderTop:"1px solid var(--border)",paddingTop:9,marginTop:2,display:TCH?"block":"none"}}>
                                  <div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:6}}>
                                    {[
                                      {l:"Assign",v:`${r.assignTotal}/${na*aoof}`,c:"#818cf8"},
                                      {l:"CA",v:r.ca,c:"#818cf8"},
                                      {l:"Exam",v:r.rawExam,c:"var(--sky)"},
                                      {l:"B",v:r.b,c:"var(--amber)"},
                                    ].map(({l,v,c})=>(
                                      <div key={l} style={{padding:"2px 4px",textAlign:"left"}}>
                                        <div style={{fontSize:8.5,fontWeight:700,letterSpacing:"0.09em",textTransform:"uppercase",color:"var(--text2)",marginBottom:3}}>{l}</div>
                                        <div style={{fontSize:12.5,fontWeight:700,color:"var(--text)",fontFamily:"var(--font-mono)",lineHeight:1.1}}>{v}</div>
                                      </div>
                                    ))}
                                  </div>
                                  <div style={{marginTop:10}}>
                                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",marginBottom:5}}>
                                      <span style={{fontSize:10.5,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase",color:"var(--text2)"}}>Total <b style={{color:"var(--green)",fontFamily:"var(--font-mono)",fontSize:13,letterSpacing:0}}>{r.ab}/{Math.round(r.subFull)}</b></span>
                                      <span style={{fontSize:13,fontWeight:800,fontFamily:"var(--font-mono)",color:(r.pct>=0&&r.pct<(activeProject.passThreshold??33))?"var(--red)":"var(--green)"}}>{r.pct.toFixed(1)}%</span>
                                    </div>
                                    <div style={{height:4,borderRadius:2,background:"var(--border)",overflow:"hidden"}}>
                                      <div style={{height:4,borderRadius:2,width:`${Math.min(r.pct,100)}%`,background:(r.pct<(activeProject.passThreshold??33))?"var(--red)":"var(--green)",transition:"width 0.4s ease"}}/>
                                    </div>
                                  </div>
                                </div>
                              </div></div></div>
                            </div>
                          );
                        })}
                      </div>

                      <Btn onClick={addStudent} loading={saving} style={{width:"100%"}}>+ Add Student</Btn>
                    </Card>

                    {/* Search */}
                    <Card style={{marginBottom:12,borderRadius:14}}>
                      <div style={{fontWeight:700,fontSize:14,marginBottom:11,letterSpacing:"-0.01em"}}>Search Student</div>
                      <div style={{display:"flex",gap:9}}>
                        <input placeholder="Enter Roll No." value={searchRoll} onChange={e=>setSearchRoll(e.target.value)} onKeyDown={e=>e.key==="Enter"&&searchStudent()}/>
                        <Btn variant="secondary" onClick={searchStudent} style={{whiteSpace:"nowrap"}}>Search</Btn>
                      </div>
                    </Card>

                    {/* Student Card */}
                    {viewStudent&&(()=>{
                      const subCount = activeProject.subjectCount || (viewStudent.subjectResults||[]).length;
                      const maxMarks = Array.from({length:subCount}).reduce((acc,_,i)=>{
                        const ss = activeProject.subjectSettings?.[i] || {caFull:30,examFull:100,examPct:70};
                        return acc + Math.round((ss.caFull||30) + ((ss.examPct||70)/100) * (ss.examFull||100));
                      }, 0);
                      const pctDisplay = maxMarks>0 ? ((viewStudent.total/maxMarks)*100).toFixed(1)+"%" : "—";
                      const totalGP = (viewStudent.subjectResults||[]).reduce((s,r)=>s+(r.gp||0),0).toFixed(2);
                      const passCount = (viewStudent.subjectResults||[]).filter(r=>r.pass).length;
                      return (
                      <Card id="student-card" style={{border:`1px solid color-mix(in srgb,${gradeColor(viewStudent.grade)} 28%,var(--border))`,background:`color-mix(in srgb,${gradeColor(viewStudent.grade)} 4%,var(--surface))`,animation:"up 0.25s ease",borderRadius:18,marginBottom:12,borderLeft:`4px solid ${viewStudent.status==="PASS"?"var(--green)":"var(--red)"}`}}>
                        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:14}}>
                          <div>
                            <div style={{fontWeight:800,fontSize:18,letterSpacing:"-0.02em"}}>{viewStudent.name}</div>
                            <div style={{color:"var(--text2)",fontSize:12,marginTop:2}}>Roll: {viewStudent.roll}</div>
                          </div>
                          <div style={{textAlign:"right"}}>
                            <div style={{fontSize:30,fontWeight:800,color:gradeColor(viewStudent.grade),fontFamily:"var(--font-mono)",lineHeight:1}}>{viewStudent.grade}</div>
                            <div style={{marginTop:4}}><Pill color={viewStudent.status==="PASS"?"var(--green)":"var(--red)"}>{viewStudent.status}</Pill></div>
                          </div>
                        </div>

                        {/* KPI row */}
                        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:9,marginBottom:14}}>
                          {[
                            {label:"Total Mark", value:typeof viewStudent.total==="number"?Math.round(viewStudent.total):viewStudent.total,color:"var(--sky)",big:false},
                            {label:"Percentage",value:pctDisplay,                                                       color:"var(--sky2)",big:false},
                            {label:"Total GP",  value:totalGP,                                                          color:"var(--indigo)",big:false},
                            {label:"GPA",       value:viewStudent.gpa,                                    color:gradeColor(viewStudent.grade),big:true},
                            {label:"Merit",     value:`#${meritRanks[viewStudent.roll]||"—"}`,            color:"var(--yellow)",big:true},
                            {label:"Subjects Passed",value:`${passCount}/${subCount} Pass`,                color:"var(--green)",big:false},
                          ].map(({label,value,color,big})=>(
                            <div key={label} style={{background:"var(--surface2)",border:"1px solid var(--border)",borderRadius:14,padding:"13px 10px",textAlign:"center"}}>
                              <div style={{fontSize:10,color:"var(--text2)",fontWeight:600,letterSpacing:"0.05em",textTransform:"uppercase",marginBottom:5}}>{label}</div>
                              <div style={{fontSize:big?26:18,fontWeight:800,color,fontFamily:"var(--font-mono)",lineHeight:1}}>{value}</div>
                            </div>
                          ))}
                        </div>

                        {/* Per-subject breakdown */}
                        {(viewStudent.subjectResults||[]).length>0&&(
                          <div style={{marginBottom:14}}>
                            <div style={{fontSize:10,fontWeight:700,letterSpacing:"0.08em",textTransform:"uppercase",color:"var(--text2)",marginBottom:8}}>Subject Breakdown</div>
                            <div style={{display:"flex",flexDirection:"column",gap:7}}>
                              {(viewStudent.subjectResults||[]).map((sr,i)=>{
                                const subName=activeProject.subjectNames?.[i]||`Subject ${i+1}`;
                                const ss=activeProject.subjectSettings?.[i]||{caFull:30,examFull:100,examPct:70};
                                const subFull=Number(ss.caFull)+((Number(ss.examPct)||70)/100)*Number(ss.examFull||100);
                                return(
                                  <div key={i} style={{background:"var(--surface2)",border:`1px solid ${sr.pass?"var(--border)":"color-mix(in srgb,var(--red) 20%,var(--border))"}`,borderRadius:11,padding:"10px 12px"}}>
                                    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                                      <span style={{fontWeight:700,fontSize:12.5}}>{subName}</span>
                                      <div style={{display:"flex",alignItems:"center",gap:6}}>
                                        <span style={{fontWeight:800,fontSize:13,color:gradeColor(sr.grade),fontFamily:"var(--font-mono)"}}>{sr.grade}</span>
                                        <span style={{fontWeight:700,fontFamily:"var(--font-mono)",fontSize:12,color:"var(--sky)"}}>{sr.ab!=null?Math.round(sr.ab):"-"}/{Math.round(subFull)}</span>
                                        <Pill color={sr.pass?"var(--green)":"var(--red)"}>{sr.pass?"P":"F"}</Pill>
                                      </div>
                                    </div>
                                    <div style={{display:"flex",gap:12,fontSize:11,color:"var(--text2)",flexWrap:"wrap"}}>
                                      <span>CA: <b style={{color:"var(--indigo)",fontFamily:"var(--font-mono)"}}>{sr.ca!=null?Math.round(sr.ca):"-"}</b></span>
                                      <span>MCQ+CQ: <b style={{color:"var(--sky)",fontFamily:"var(--font-mono)"}}>{sr.rawExam??"-"}</b></span>
                                      <span>B: <b style={{color:"var(--amber)",fontFamily:"var(--font-mono)"}}>{sr.b!=null?Math.round(sr.b):"-"}</b></span>
                                      <span style={{marginLeft:"auto",color:sr.pass?"var(--green)":"var(--red)",fontWeight:700}}>{sr.pct!=null?Number(sr.pct).toFixed(1):"-"}%</span>
                                    </div>
                                    <div style={{marginTop:6,height:3,borderRadius:2,background:"var(--border)",overflow:"hidden"}}>
                                      <div style={{height:3,borderRadius:2,width:`${Math.min(sr.pct||0,100)}%`,background:sr.pass?"var(--green)":"var(--red)",transition:"width 0.5s ease"}}/>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div style={{display:"flex",gap:9}}>
                          <Btn variant="ghost" size="sm" style={{flex:1}} onClick={()=>{
                            setStudentName(viewStudent.name);
                            setRoll(viewStudent.roll);
                            const entries=(viewStudent.subjectResults||[]).map(sr=>({
                              assignments:(sr.assignments&&sr.assignments.length?sr.assignments.map(String):Array(activeProject.numAssignments||1).fill("")),
                              mcq:sr.mcq??sr.rawExam??0,
                              cq:sr.cq??0,
                            }));
                            const count=activeProject.subjectCount||entries.length;
                            while(entries.length<count) entries.push({assignments:Array(activeProject.numAssignments||1).fill(""),mcq:"",cq:""});
                            window.scrollTo({top:0,behavior:"smooth"});
                            setSubjectEntries(entries);
                            setViewStudent(null);
                            go("app");
                            showToast("✏ Edit mode — update marks and save");
                          }}>✏ Edit</Btn>
                          <Btn onClick={()=>downloadMarksheet(viewStudent,activeProject,showToast)} style={{flex:1}} size="sm"><IcoDoc s={14}/> Marksheet</Btn>
                          <Btn variant="danger" onClick={()=>deleteStudent(viewStudent.roll)} size="sm" style={{whiteSpace:"nowrap"}}>✕ Remove</Btn>
                        </div>
                      </Card>
                      );
                    })()}

                    {/* All Students */}
                    <Card style={{padding:0,borderRadius:14,overflow:"hidden"}}>
                      <div style={{padding:"14px 16px",borderBottom:"1px solid var(--border)",display:"flex",alignItems:"center",justifyContent:"space-between",gap:10}}>
                        <div style={{display:"flex",alignItems:"center",gap:8,fontWeight:800,fontSize:15,letterSpacing:"-0.02em",whiteSpace:"nowrap"}}>All Students<span className="count-chip">{activeProject.students.length}</span></div>
                        {activeProject.students.length>0&&<Btn variant="sky" size="sm" style={{whiteSpace:"nowrap"}} onClick={()=>downloadAllMarksheetsZip(activeProject,showToast)}><IcoZip s={14}/> Marksheets ZIP</Btn>}
                      </div>
                      {activeProject.students.length===0?(
                        <div style={{textAlign:"center",padding:"40px 24px"}}>
                          <div style={{display:"flex",justifyContent:"center"}}><EmptyArt kind="students"/></div>
                          <div style={{fontWeight:600,fontSize:13,marginBottom:4}}>No students yet</div>
                          <div style={{fontSize:12,color:"var(--text2)"}}>Add your first student with the form above</div>
                        </div>
                      ):(
                        <StudentList maxMarks={getMaxMarks(activeProject)} students={activeProject.students} onOpen={(s)=>{setViewStudent(s);setTimeout(()=>{try{document.getElementById("student-card")?.scrollIntoView({behavior:"smooth",block:"start"});}catch{}},90);}} onDelete={deleteStudent}/>
                      )}
                    </Card>
                  </>
                )}
              </div>
            )}

            {/* ── STATS ── */}
            {page==="summary"&&(
              <div className="page" data-sec="stats">
                {!activeProject?(
                  <div style={{textAlign:"center",padding:"60px 0"}}><div style={{color:"var(--text2)",marginBottom:16}}>Select a project from Home</div><Btn onClick={()=>go("home")}>← Go Home</Btn></div>
                ):(()=>{
                  const {pass,fail,rate,avg,total}=summaryStats();
                  const subStats=getSubjectStats();
                  const gradeDistrib={};
                  activeProject.students.forEach(s=>{gradeDistrib[s.grade]=(gradeDistrib[s.grade]||0)+1;});
                                    return(
                    <>
                      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:12,overflowX:"auto"}}>
                        {projects.map((p,i)=>(
                          <button key={p.id} className="chip" data-on={i===activeProjectIndex?"1":"0"} onClick={()=>setActiveProjectIndex(i)}>{p.examName||p.id}</button>
                        ))}
                      </div>
                      <SectionHeader label="Analytics" title="Stats" subtitle={`${activeProject.examName} · ${total} students`}/>
                      <Card style={{marginBottom:14,borderRadius:14,padding:18}}>
                        <div style={{display:"flex",alignItems:"center",gap:18}}>
                          <ProgressRing value={Number(rate)} size={104} stroke={10}/>
                          <div style={{flex:1,minWidth:0}}>
                            <div style={{fontSize:10,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:"var(--text2)",marginBottom:6}}>Class result</div>
                            <div style={{fontSize:28,fontWeight:800,fontFamily:"var(--font-mono)",lineHeight:1.05,color:"var(--text)"}}><AnimatedNumber value={pass}/><span style={{fontSize:15,color:"var(--text2)",fontWeight:600}}> / {total} passed</span></div>
                            <div style={{display:"flex",gap:14,marginTop:9,fontSize:12,color:"var(--text2)"}}>
                              <span>Avg GPA <b style={{color:"var(--sky)",fontFamily:"var(--font-mono)"}}>{avg}</b></span>
                              <span>Pass rate <b style={{color:"var(--green)",fontFamily:"var(--font-mono)"}}>{Math.round(Number(rate))}%</b></span>
                            </div>
                          </div>
                        </div>
                        <PassFailBar pass={pass} fail={fail}/>
                        <div style={{display:"flex",gap:9,marginTop:12}}>
                          <Btn variant="green" size="sm" disabled={pass===0} style={{flex:1}} onClick={()=>setStudentModal({title:"Passed Students",students:activeProject.students.filter(s=>s.status==="PASS"),color:"var(--green)"})}>✓ Passed · {pass}</Btn>
                          <Btn variant="danger" size="sm" disabled={fail===0} style={{flex:1}} onClick={()=>setStudentModal({title:"Failed Students",students:activeProject.students.filter(s=>s.status==="FAIL"),color:"var(--red)"})}>✗ Failed · {fail}</Btn>
                        </div>
                      </Card>

                      <StatKpis students={activeProject.students} maxMarks={getMaxMarks(activeProject)}/>

                      <GradeOverviewCard dist={gradeDistrib} total={total} tops={Object.fromEntries(Object.keys(gradeDistrib).map(g=>{const t=[...activeProject.students.filter(s=>s.grade===g)].sort((a,b)=>(b.total||0)-(a.total||0))[0];return [g,t?`${t.name} · ${t.total}`:null];}))} onView={(g)=>setStudentModal({title:`Grade ${g}`,students:activeProject.students.filter(s=>s.grade===g),color:gradeColor(g)})}/>

                      {total>0&&(
                        <Card style={{marginBottom:14,borderRadius:14}}>
                          <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",marginBottom:14}}>
                            <div style={{fontWeight:700,fontSize:13.5,whiteSpace:"nowrap"}}>Score Distribution</div>
                            <div style={{fontSize:11,color:"var(--text2)"}}>students per 10% band</div>
                          </div>
                          <ScoreHistogram students={activeProject.students} maxMarks={getMaxMarks(activeProject)} passMark={activeProject.passThreshold??33}/>
                        </Card>
                      )}

                      {subStats.length>0&&(
                        <Card style={{marginBottom:14,borderRadius:14,padding:"16px 16px 8px"}}>
                          <div style={{fontWeight:700,fontSize:13.5}}>Subject Performance</div>
                          <div style={{fontSize:11,color:"var(--text2)",marginBottom:4}}>Class average of marks ÷ full marks · tap a subject for details</div>
                          {subStats.map((sub,i)=>{
                            const avgN=Number(sub.avg), c=avgN>=60?"var(--green)":avgN>=40?"var(--yellow)":"var(--red)";
                            const open=openSub===i, nP=sub.passedStudents.length, nF=sub.failedStudents.length;
                            return(
                              <div key={i} style={{borderTop:i?"1px solid var(--border)":"none"}}>
                                <button onClick={()=>setOpenSub(open?null:i)} aria-expanded={open} style={{width:"100%",display:"block",background:"none",border:"none",color:"inherit",textAlign:"left",padding:"12px 0",cursor:"pointer",fontFamily:"inherit"}}>
                                  <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:7}}>
                                    <span style={{flex:1,fontWeight:600,fontSize:13,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{sub.name}</span>
                                    <span style={{fontFamily:"var(--font-mono)",fontWeight:700,fontSize:13,color:c}}>{sub.avg}%</span>
                                    <span style={{display:"inline-flex",color:"var(--text3)",transition:"transform .2s",transform:open?"none":"rotate(-90deg)"}}><IcoChevron s={14}/></span>
                                  </div>
                                  <div style={{height:4,borderRadius:3,background:"var(--border)",overflow:"hidden"}}>
                                    <div style={{height:4,borderRadius:3,width:`${sub.avg}%`,background:c,transition:"width 0.7s ease"}}/>
                                  </div>
                                </button>
                                <div className="acc" data-open={open?"1":"0"}><div className="acc-in">
                                  {Object.keys(sub.gradeCounts).length>0&&(
                                    <div style={{display:"flex",flexWrap:"wrap",gap:6,paddingBottom:10}}>
                                      {gradeKeysOf(sub.gradeCounts).map(g=>(
                                        <span key={g} style={{display:"inline-flex",alignItems:"center",gap:6,fontSize:11.5,padding:"3px 9px",borderRadius:20,background:"var(--surface2)",border:"1px solid var(--border)"}}>
                                          <i style={{width:7,height:7,borderRadius:2,background:gradeColor(g)}}/>
                                          <b style={{fontFamily:"var(--font-mono)"}}>{g}</b><span style={{color:"var(--text2)"}}>{sub.gradeCounts[g]}</span>
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {sub.topNames.length>0&&(
                                    <div style={{fontSize:11.5,color:"var(--text2)",paddingBottom:10}}>
                                      Top scorer <b style={{color:"var(--text)"}}>{sub.topNames[0]}{sub.topNames.length>1?` +${sub.topNames.length-1}`:""}</b> · <span style={{fontFamily:"var(--font-mono)",color:"var(--amber)"}}>{Number(sub.topAb).toFixed(1)}/{sub.full}</span>
                                    </div>
                                  )}
                                  <div style={{display:"flex",gap:14,fontSize:11.5,color:"var(--text2)",paddingBottom:10}}>
                                    <span>Pass rate <b style={{color:"var(--green)",fontFamily:"var(--font-mono)"}}>{sub.passRate}%</b></span>
                                    <span>Lowest <b style={{fontFamily:"var(--font-mono)",color:"var(--text)"}}>{sub.lowest}</b></span>
                                    <span>Highest <b style={{fontFamily:"var(--font-mono)",color:"var(--text)"}}>{sub.highest}</b></span>
                                  </div>
                                  <div style={{display:"flex",gap:8,paddingBottom:14}}>
                                    <Btn variant="green" size="sm" disabled={nP===0} style={{flex:1}} onClick={()=>setStudentModal({title:`${sub.name} · Passed`,students:sub.passedStudents,color:"var(--green)"})}>Passed · {nP}</Btn>
                                    <Btn variant="danger" size="sm" disabled={nF===0} style={{flex:1}} onClick={()=>setStudentModal({title:`${sub.name} · Failed`,students:sub.failedStudents,color:"var(--red)"})}>Failed · {nF}</Btn>
                                  </div>
                                </div></div>
                              </div>
                            );
                          })}
                        </Card>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {/* ── MERIT ── */}
            {page==="settings"&&(
              <div className="page" data-sec="settings">
                <SectionHeader label="Account" title="Settings" subtitle="Appearance, data and installation"/>
                <Card style={{marginBottom:14}}>
                  <div style={{display:"flex",alignItems:"center",gap:14}}>
                    <div style={{width:52,height:52,borderRadius:12,background:"var(--sky3)",display:"flex",alignItems:"center",justifyContent:"center",fontWeight:800,fontSize:22,color:"#fff",flexShrink:0}}>
                      {(userData?.name||user?.email||"?")[0].toUpperCase()}
                    </div>
                    <div>
                      <div style={{fontWeight:700,fontSize:16}}>{userData?.name||"—"}</div>
                      <div style={{color:"var(--text2)",fontSize:12,marginTop:2}}>{user?.email}</div>
                      {isAdmin&&<div style={{marginTop:4}}><Pill color="var(--yellow)">Admin</Pill></div>}
                    </div>
                  </div>
                </Card>
                <Card style={{marginBottom:14}}>
                  <div style={{fontSize:10,fontWeight:700,color:"var(--text2)",textTransform:"uppercase",letterSpacing:"0.08em",marginBottom:14}}>Appearance</div>
                  <div style={{display:"flex",flexDirection:"column",gap:18}}>
                    <div>
                      <div style={{fontWeight:600,fontSize:13,marginBottom:8}}>Theme</div>
                      <Segmented value={themeMode} onChange={setThemeMode} options={[{value:"light",label:"Light"},{value:"dark",label:"Dark"},{value:"system",label:"System"}]}/>
                    </div>
                    <div>
                      <div style={{fontWeight:600,fontSize:13,marginBottom:10}}>Accent colour</div>
                      <div style={{display:"flex",gap:12}}>
                        {Object.entries(ACCENTS).map(([k,a])=>(
                          <button key={k} onClick={()=>setAccent(k)} aria-label={a.label} aria-pressed={accent===k} title={a.label} style={{width:34,height:34,borderRadius:"50%",border:"none",background:`linear-gradient(135deg,${a.s2},${a.s3})`,boxShadow:accent===k?"0 0 0 2px var(--surface), 0 0 0 4px var(--text)":"none",display:"flex",alignItems:"center",justifyContent:"center",color:"#fff",fontSize:14,fontWeight:800}}>{accent===k?"✓":""}</button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <div style={{fontWeight:600,fontSize:13,marginBottom:8}}>Text size</div>
                      <Segmented value={textSize} onChange={setTextSize} options={[{value:"normal",label:"Normal"},{value:"large",label:"Large"},{value:"xl",label:"Extra large"}]}/>
                    </div>
                  </div>
                </Card>
                <Card style={{marginBottom:14}}>
                  <div style={{fontSize:10,fontWeight:700,color:"var(--text2)",textTransform:"uppercase",letterSpacing:"0.08em",marginBottom:14}}>Your Data</div>
                  <div style={{display:"flex",gap:12}}>
                    <div style={{flex:1,textAlign:"center",padding:"12px 8px",background:"var(--surface2)",borderRadius:12}}>
                      <div style={{fontWeight:800,fontSize:22,color:"var(--sky)"}}>{projects.length}</div>
                      <div style={{fontSize:11,color:"var(--text2)",marginTop:2}}>Projects</div>
                    </div>
                    <div style={{flex:1,textAlign:"center",padding:"12px 8px",background:"var(--surface2)",borderRadius:12}}>
                      <div style={{fontWeight:800,fontSize:22,color:"var(--green)"}}>{projects.reduce((a,p)=>a+(p.students?.length||0),0)}</div>
                      <div style={{fontSize:11,color:"var(--text2)",marginTop:2}}>Students</div>
                    </div>
                  </div>
                </Card>
                <InstallCard showToast={showToast}/>
                <MarksheetThemePicker showToast={showToast}/>
                <Btn variant="danger" onClick={signOut} style={{width:"100%"}}>Sign Out</Btn>
              </div>
            )}

            {page==="merit"&&(
              <div className="page" data-sec="merit">
                {!activeProject||!sortedByRoll.length?(
                  <div style={{textAlign:"center",padding:"60px 0"}}><Card><div style={{color:"var(--text2)",textAlign:"center",fontSize:13,padding:"20px 0"}}>No students to display.</div></Card></div>
                ):(
                  <>
                    <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:12,overflowX:"auto"}}>
                        {projects.map((p,i)=>(
                          <button key={p.id} className="chip" data-on={i===activeProjectIndex?"1":"0"} onClick={()=>setActiveProjectIndex(i)}>{p.examName||p.id}</button>
                        ))}
                      </div>
                    <SectionHeader label="Rankings" title="Merit Table" subtitle={`${activeProject.examName} · sorted by ${meritSort==="merit"?"Merit":"Roll No."}`}/>
                    <div style={{marginBottom:16}}><Segmented value={meritSort} onChange={setMeritSort} options={[{value:"roll",label:"Sort by Roll No."},{value:"merit",label:"Sort by Merit"}]}/></div>
                    {getTieGroups(activeProject.students).length>0&&(
                      <button onClick={()=>setTieModalOpen(true)} style={{width:"100%",marginBottom:16,marginTop:-4,padding:"10px 0",display:"flex",alignItems:"center",justifyContent:"center",gap:7,borderRadius:12,border:"1px solid color-mix(in srgb,var(--amber) 35%,var(--border))",background:"color-mix(in srgb,var(--amber) 8%,var(--surface))",color:"var(--amber)",fontSize:12,fontWeight:700,cursor:"pointer"}}><IcoScale s={14}/> Set merit for tied students ({getTieGroups(activeProject.students).length})</button>
                    )}
                    {tieModalOpen&&<TieBreakModal students={activeProject.students} onClose={()=>setTieModalOpen(false)} onSave={saveTieOrder} saving={saving}/>}
                    {top3.length>0&&(
                      <div style={{marginBottom:20}}>
                        <div style={{fontSize:9.5,fontWeight:700,letterSpacing:"0.1em",textTransform:"uppercase",color:"var(--text2)",marginBottom:12}}>Top performers</div>
                        <div style={{display:"flex",gap:8,alignItems:"flex-end"}}>
                          {[1,0,2].map(idx=>{
                            const s=top3[idx];
                            if(!s) return<div key={idx} style={{flex:1}}/>;
                            const mc=medalColors[idx];
                            const isFirst=idx===0;
                            return(
                              <div key={s.roll} style={{flex:1,minWidth:0,background:"var(--surface)",border:`1px solid ${isFirst?`color-mix(in srgb,${mc} 45%,var(--border))`:"var(--border)"}`,borderRadius:12,padding:isFirst?"18px 8px 14px":"14px 8px 12px",textAlign:"center"}}>
                                                                <div style={{display:"flex",justifyContent:"center",marginBottom:8,animation:"none"}}><Medal3D rank={idx+1} size={isFirst?46:38}/></div>
                                <div style={{fontWeight:800,fontSize:12.5,marginBottom:2,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",letterSpacing:"-0.01em"}}>{s.name}</div>
                                <div style={{color:"var(--text2)",fontSize:10,marginBottom:8}}>Roll: {s.roll}</div>
                                <div style={{display:"inline-block",padding:"3px 8px",borderRadius:8,background:"var(--surface2)",color:"var(--text)",fontSize:11.5,fontWeight:700,fontFamily:"var(--font-mono)"}}>GPA {fmtGpa(s.gpa)}</div>
                                <div style={{marginTop:6}}><Pill color={gradeColor(s.grade)}>{s.grade}</Pill></div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <Card style={{padding:0,marginBottom:14,borderRadius:14,overflow:"hidden"}}>
                      <MeritList students={meritTableList} ranks={meritRanks} maxMarks={getMaxMarks(activeProject)}/>
                    </Card>
                    <div style={{display:"flex",flexDirection:"column",gap:10}}>
                      <Btn onClick={()=>downloadMeritListPDF(activeProject,showToast,meritSort)} style={{width:"100%",padding:"14px"}} size="lg"><IcoDownload s={15}/> Download Merit List PDF</Btn>
                      <Btn variant="sky" onClick={()=>downloadTabulationPDF(activeProject,showToast,meritSort)} style={{width:"100%",padding:"14px"}} size="lg"><IcoBar s={15}/> Download Tabulation Sheet PDF</Btn>
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {fbReady&&authReady&&user&&!fbError&&!isAccountBlocked&&page==="home"&&!projectsLoading&&projects.length>0&&(
        <button className="fab" aria-label="New project" onClick={()=>go("setup")}><IcoPlus s={24} c="#fff"/></button>
      )}
      {fbReady&&authReady&&user&&!fbError&&!isAccountBlocked&&(
        <Dock page={page} go={go} isAdmin={isAdmin} onAdminOpen={()=>setShowAdmin(true)}/>
      )}
    </>
  );
}
