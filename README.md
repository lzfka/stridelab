# StrideLab — Multi-User Running Analytics, Habit Tracker & AI Coach

A full-stack, mobile-ready personal running platform built with a restrained **Apple Liquid Glass** interface (Light & Dark modes), multi-user accounts, direct Strava auto-sync, and a modular **Python** analytics & AI coaching engine.

---

## Modules & Features

1. **Multi-User Accounts (`execution/auth.py`)**
   - Anyone can register a personal account (PBKDF2-SHA256 salted password hashing + signed bearer tokens) with completely isolated Strava runs, habits, training plans, AI coach history, and journals.
   - Includes a one-click **Interactive Demo Account** for portfolio visitors.

2. **Personal Running Dashboard (`execution/dashboard_metrics.py`)**
   - Weekly & monthly mileage, pace trends (`min/km`), HR vs. pace scatter, elevation totals, longest run, active weekly streaks, and Personal Bests (5K, 10K, 15K, Half Marathon).
   - Filters by date window and run type; all timestamps localized to **Malaysia Time (`UTC+8`)**.

3. **Running Habit Tracker (`execution/habits.py`)**
   - Interactive Mon–Sun habit check-in grid with streaks and weekly completion percentages.
   - Automatically ticks your running habit on synced Strava run days and visualizes consistency on a **12-Week Running Heatmap**.

4. **Running Economy & Efficiency (`execution/efficiency.py`)**
   - Tracks Grade-Adjusted Distance ($d_{\text{eff}} = d + 10 \times \text{elev}$), Aerobic Efficiency Factor ($\text{EF} = v_{\text{GAP}} / \text{HR}_{\text{avg}}$), and normalized **Pace @ 150 bpm**, with 6-week plateau detection and formulas displayed on screen.

5. **Race Predictor & Pacing Strategy (`execution/race_predictor.py`)**
   - Compares the **Classic Riegel Formula** ($T_2 = T_1 (D_2/D_1)^{1.06}$) against a **Personal Data-Fitted Power-Law Model** ($T(D) = a D^b$) using MAPE, RMSE, and $R^2$, then generates kilometer-by-kilometer even or negative-split pacing tables with elevation adjustments.

6. **Online AI Running Coach & Adaptive Training Plan (`execution/coach.py`, `execution/training_plan.py`)**
   - Conversational AI coach powered by **Google Gemini free tier** (`GEMINI_API_KEY`) with a smart built-in fallback — reads your live Strava metrics and directly generates/updates your week-by-week training plan (conservative progression, recovery weeks, and No-Gear / Dumbbells / Full-Gym strength swaps).

7. **Run Reflection Journal (`execution/journal.py`)**
   - Log RPE (1–10), mood, sleep, route, and notes linked automatically by date to Strava runs, surfacing sleep, time-of-day, route, and rest-gap patterns.

---

## Quick Start (Zero Coding Needed)

1. Double-click **[start_stridelab.bat](start_stridelab.bat)** — opens `http://localhost:5173` on your laptop AND prints a `Network: http://192.168.x.x:5173` URL you can open directly on your phone over Wi-Fi.
2. Click **Create Account** to set up your personal login. *(If you previously connected Strava on this laptop, your Strava connection attaches automatically to your first account!)*
3. *(Optional, Free AI Upgrade)* Get a free API key at **https://aistudio.google.com/apikey**, add `GEMINI_API_KEY=your_key` to `.env`, and restart to upgrade the built-in coach to full **Gemini 2.5 Flash** AI.

---

## Free Cloud Deployment (\$0/month)

- **Database:** Free PostgreSQL on [Neon](https://neon.tech) or [Supabase](https://supabase.com) → set `DATABASE_URL`.
- **Backend:** Free web service on [Render](https://render.com) (auto-reads `render.yaml`).
- **Frontend:** Free hosting on [Vercel](https://vercel.com) (Root Directory: `frontend`, env var `VITE_API_BASE_URL=https://<your-render-app>.onrender.com`).

---

*Built by Adziff · Mechanical Engineering, Universiti Teknologi PETRONAS (UTP)*
