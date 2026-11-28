# Project Brief: Personal Running Analytics & Training Platform

> Handoff document. Read fully before writing code. Where something is marked **TBD**, ask the owner or make a clearly labelled assumption.

## 1. Owner and context
- **Owner:** Adziff, final-year Mechanical Engineering student at Universiti Teknologi PETRONAS (UTP), based in Malaysia (timezone UTC+8).
- **Skills the owner already has:** MATLAB, Power BI, AutoCAD, ESP32 hardware experience. Python/web experience level: **TBD**, so keep code readable and well-commented.
- **Purpose:** A portfolio-grade personal project built around the owner's own running data. It should be genuinely useful week to week, and demonstrate data analysis and engineering thinking.

## 2. Goal
Build a single app (web dashboard preferred) that turns the owner's Strava running history into insight, predictions and a training plan, plus a lightweight journal for how each run felt.

## 3. Scope: five modules

### Module 1: Personal running dashboard
- Ingest run history from Strava (export files or API).
- Show: weekly/monthly mileage, pace trend, heart-rate vs. pace, elevation, personal bests, longest run, consistency (runs per week).
- Filters by date range and run type.

### Module 2: Adaptive training plan
- Inputs: target race distance, target date, target time (**TBD**, ask owner), days available per week, recent training load from Module 1.
- Output: week-by-week plan with run types (easy, tempo, intervals, long run) and target distances/paces.
- Must be re-generatable: user supplies fresh data and the plan adjusts volume and intensity.
- Progression should be conservative (avoid large weekly mileage jumps) and include recovery weeks.
- Strength training is done alongside running, and gym equipment access is inconsistent, so the plan should treat strength sessions as flexible and not assume specific equipment.

### Module 3: Race predictor and pacing strategy
- Predict finish times for 5K, 10K, half marathon (and marathon if relevant) from past runs.
- Implement and compare at least: Riegel formula, and one data-fitted model based on the owner's own results. Report which fits the owner's data better.
- Generate a split-by-split pacing strategy for a chosen race (even split vs. slight negative split), with an elevation adjustment if course data is provided.

### Module 4: Running economy / efficiency analysis
- Track aerobic efficiency over time: pace vs. heart rate, adjusted for elevation (e.g., pace-at-fixed-HR or efficiency factor trend).
- Visualise whether fitness is improving and flag plateaus.
- Keep methods explainable. Show the formula used on the page.

### Module 5: Run log and reflection journal
- After each run, the owner logs: perceived effort (1-10), how it felt, sleep, notes, optional route/time of day.
- Link entries to the matching Strava run by date.
- Surface patterns, e.g. which routes, times of day or rest gaps correlate with the best runs.

## 4. Suggested architecture (open to better proposals)
- **Data layer:** Strava activities stored locally (SQLite or JSON/CSV) so the app works offline after import.
- **Backend / analysis:** Python (pandas, numpy, scipy/scikit-learn for model fitting).
- **Frontend:** Simple web dashboard (Streamlit for fastest start, or React + a chart library if a custom UI is wanted). Propose one and justify it briefly before building.
- **Config:** Strava credentials via environment variables. Never commit secrets.

## 5. Suggested build order
1. Data import + cleaning (Strava export or API) and a data schema.
2. Module 1 dashboard (fastest visible win).
3. Module 4 efficiency analysis (reuses the same data).
4. Module 3 race predictor.
5. Module 5 journal.
6. Module 2 training plan (depends on outputs from the others).
7. README, screenshots, and a short write-up for the portfolio.

## 6. Constraints and preferences
- Prefer free/open-source tools and a free hosting option, since the owner is a student on a budget.
- Code should be modular: one file or package per module, with a clear README on how to run it.
- Explain non-obvious modelling choices in comments or docs.
- Use metric units (km, min/km). Dates in local Malaysia time.
- Training-plan outputs are general guidance, not medical advice. Include a short note recommending the user listen to their body and adjust for pain or illness.

## 7. Open questions for the owner (ask before building)
1. Which race distance and date are you targeting, and what is your goal time?
2. How do you want to get Strava data: manual export (CSV/GPX) or API?
3. How many runs per week can you realistically do, and which days?
4. Do you want a web dashboard (Streamlit/React) or a Power BI report as the main interface?
5. Do you record heart rate on your runs (watch/strap)? Module 4 depends on it.
6. How comfortable are you with Python?

## 8. Definition of done
- Dashboard shows accurate stats from the owner's real Strava data.
- Race predictor outputs times for at least 5K, 10K and half marathon with a model comparison.
- A generated training plan for the owner's chosen race.
- Journal entries can be saved and linked to runs.
- README with setup steps and screenshots.
