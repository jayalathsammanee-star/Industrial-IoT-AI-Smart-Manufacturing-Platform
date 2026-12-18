# Industrial IoT & AI — Smart Manufacturing Predictive Maintenance Platform

An enterprise-grade Industrial IoT, Machine Learning, and Operations Analytics platform built with pure JavaScript (React 19, Vite, Tailwind CSS, Recharts, Node.js/Express, WebSockets, SQLite relational storage, and Gemini AI Function Calling).

## Key Capabilities

- **Executive Operations Dashboard**: Real-time machine fleet status, OEE (`Availability × Performance × Quality`), health scores, energy draw, downtime trends, and maintenance history.
- **Industrial IoT & MQTT Simulation Bus**: Structured topic ingestion (`factory/{factory_id}/machine/{machine_id}/sensors`), physical range validation, missing-data imputation, sensor disconnection detection, and WebSocket live streaming.
- **Machine Learning & Explainability**:
  - Failure classification trained on historical telemetry with 80/20 split and Z-score standardization across **Logistic Regression (L2)**, **Random Forest Ensemble**, and **Gradient Boosted Trees (XGBoost-style)**.
  - Separate **Ridge Regression RUL Estimator** evaluated with MAE, RMSE, and $R^2$ (with explicit model-scope caveats).
  - Unsupervised **Isolation Forest + Per-Sensor Z-Score** anomaly detection with responsible-sensor attribution.
  - **SHAP-style marginal feature attribution** and configurable **Explainable Health Score (0–100)**.
- **2D Factory Floor Digital Twin**: Interactive SVG plant floor map synced with live WebSocket telemetry and asset inspection drawer.
- **Maintenance & Work Order Dispatch**: Full workflow (`Open` → `Assigned` → `In Progress` → `Completed` / `Cancelled`), technician assignment, manager approvals, cost and downtime tracking.
- **Energy & Production Analytics**: Configurable electricity tariffs (`$/kWh`), peak demand analysis, inefficient machine ranking, and shift-level OEE breakdowns.
- **Deduplicated Alerts & Cooldowns**: Cooldown-governed incident creation, acknowledgement, resolution, and per-user preferences.
- **AI Industrial Assistant**: Server-side `@google/genai` (`gemini-4-hydrogen`) powered assistant using controlled read-only database tools with RBAC enforcement and source citations.
- **Power BI Reporting Layer**: 4 live SQL analytical views (`vw_executive_overview`, `vw_predictive_maintenance`, `vw_energy_analytics`, `vw_production_analytics`), CSV export, PostgreSQL DDL, and DAX measure library.
- **Security & RBAC**: JWT authentication held in memory, bcryptjs password hashing, 4 roles (`Super Admin`, `Factory Manager`, `Maintenance Engineer`, `Data Analyst`), login activity logs, audit trail, rate limiting, and parameterized SQL queries.

## Quick Start

1. Configure `.env` from `.env.example` (set `GEMINI_API_KEY` for the AI Industrial Assistant).
2. Install dependencies: `npm install`
3. Start the full-stack server (port 3000): `npm run dev`
4. On first launch, initialize the Super Admin account on the Sign-In screen.
5. Verify build & lint: `npm run build && npm run lint`
