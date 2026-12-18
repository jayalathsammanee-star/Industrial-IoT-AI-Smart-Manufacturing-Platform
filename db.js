import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'smart_manufacturing.db');
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initializeDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id INTEGER NOT NULL,
      permission_id INTEGER NOT NULL,
      PRIMARY KEY (role_id, permission_id),
      FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
      FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role_id INTEGER NOT NULL,
      department TEXT DEFAULT 'Operations',
      phone TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login_at TEXT,
      FOREIGN KEY (role_id) REFERENCES roles(id)
    );

    CREATE TABLE IF NOT EXISTS login_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      email TEXT NOT NULL,
      success INTEGER NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_email TEXT,
      action TEXT NOT NULL,
      resource TEXT NOT NULL,
      details TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS factories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      location TEXT NOT NULL,
      timezone TEXT NOT NULL DEFAULT 'UTC',
      electricity_tariff_per_kwh REAL NOT NULL DEFAULT 0.14,
      image_url TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      factory_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      manager_name TEXT,
      floor_area_sqm INTEGER DEFAULT 1200,
      FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS machine_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      rated_power_kw REAL NOT NULL,
      max_temp_c REAL NOT NULL,
      max_vibration_mms REAL NOT NULL,
      max_pressure_bar REAL NOT NULL,
      nominal_rpm INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS machines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      factory_id INTEGER NOT NULL,
      department_id INTEGER NOT NULL,
      machine_type_id INTEGER NOT NULL,
      asset_tag TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'running',
      health_score REAL NOT NULL DEFAULT 92.0,
      floor_x INTEGER NOT NULL DEFAULT 100,
      floor_y INTEGER NOT NULL DEFAULT 100,
      operating_hours REAL NOT NULL DEFAULT 0,
      installed_date TEXT NOT NULL,
      last_maintenance_date TEXT,
      data_source TEXT NOT NULL DEFAULT 'SIMULATED',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE CASCADE,
      FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE CASCADE,
      FOREIGN KEY (machine_type_id) REFERENCES machine_types(id)
    );

    CREATE TABLE IF NOT EXISTS sensors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      sensor_code TEXT NOT NULL UNIQUE,
      parameter TEXT NOT NULL,
      unit TEXT NOT NULL,
      min_threshold REAL NOT NULL,
      warning_threshold REAL NOT NULL,
      critical_threshold REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'online',
      mqtt_topic TEXT NOT NULL,
      last_seen_at TEXT,
      data_source TEXT NOT NULL DEFAULT 'SIMULATED',
      FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sensor_readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      sensor_id INTEGER,
      timestamp TEXT NOT NULL,
      temperature REAL,
      vibration REAL,
      pressure REAL,
      rpm REAL,
      current_amp REAL,
      voltage_v REAL,
      power_kw REAL,
      operating_hours REAL,
      is_imputed INTEGER NOT NULL DEFAULT 0,
      is_anomaly INTEGER NOT NULL DEFAULT 0,
      data_source TEXT NOT NULL DEFAULT 'SIMULATED',
      mqtt_topic TEXT,
      FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE,
      FOREIGN KEY (sensor_id) REFERENCES sensors(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_readings_machine_ts ON sensor_readings(machine_id, timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_readings_ts ON sensor_readings(timestamp DESC);

    CREATE TABLE IF NOT EXISTS machine_health_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      timestamp TEXT NOT NULL,
      health_score REAL NOT NULL,
      temp_score REAL NOT NULL,
      vibration_score REAL NOT NULL,
      pressure_score REAL NOT NULL,
      hours_score REAL NOT NULL,
      anomaly_penalty REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ml_models (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      task_type TEXT NOT NULL,
      algorithm TEXT NOT NULL,
      accuracy REAL,
      precision_score REAL,
      recall_score REAL,
      f1_score REAL,
      roc_auc REAL,
      mae REAL,
      rmse REAL,
      r2_score REAL,
      confusion_matrix_json TEXT,
      feature_importance_json TEXT,
      trained_samples INTEGER NOT NULL,
      trained_at TEXT NOT NULL DEFAULT (datetime('now')),
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS ml_predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      model_id INTEGER,
      timestamp TEXT NOT NULL,
      failure_probability REAL NOT NULL,
      predicted_failure INTEGER NOT NULL,
      risk_level TEXT NOT NULL,
      estimated_rul_hours REAL,
      rul_confidence_note TEXT,
      shap_values_json TEXT,
      data_source TEXT NOT NULL DEFAULT 'SIMULATED',
      FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE,
      FOREIGN KEY (model_id) REFERENCES ml_models(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_predictions_machine_ts ON ml_predictions(machine_id, timestamp DESC);

    CREATE TABLE IF NOT EXISTS anomaly_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      timestamp TEXT NOT NULL,
      anomaly_score REAL NOT NULL,
      classification TEXT NOT NULL,
      responsible_sensors_json TEXT NOT NULL,
      sensor_snapshot_json TEXT NOT NULL,
      detector_algorithm TEXT NOT NULL DEFAULT 'IsolationForest+ZScore',
      status TEXT NOT NULL DEFAULT 'open',
      data_source TEXT NOT NULL DEFAULT 'SIMULATED',
      FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS technicians (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      name TEXT NOT NULL,
      specialty TEXT NOT NULL,
      shift TEXT NOT NULL DEFAULT 'Day',
      availability TEXT NOT NULL DEFAULT 'available',
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS work_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wo_number TEXT NOT NULL UNIQUE,
      machine_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'medium',
      status TEXT NOT NULL DEFAULT 'open',
      assigned_technician_id INTEGER,
      requested_by_user_id INTEGER,
      approved_by_user_id INTEGER,
      due_date TEXT NOT NULL,
      estimated_cost REAL DEFAULT 0,
      actual_cost REAL DEFAULT 0,
      downtime_hours REAL DEFAULT 0,
      engineer_notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE,
      FOREIGN KEY (assigned_technician_id) REFERENCES technicians(id) ON DELETE SET NULL,
      FOREIGN KEY (requested_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
      FOREIGN KEY (approved_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS maintenance_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      work_order_id INTEGER,
      record_type TEXT NOT NULL,
      performed_by TEXT NOT NULL,
      summary TEXT NOT NULL,
      parts_replaced TEXT DEFAULT '',
      cost REAL NOT NULL DEFAULT 0,
      downtime_hours REAL NOT NULL DEFAULT 0,
      performed_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE,
      FOREIGN KEY (work_order_id) REFERENCES work_orders(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      alert_type TEXT NOT NULL,
      severity TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      dedup_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      acknowledged_by INTEGER,
      acknowledged_at TEXT,
      resolved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE,
      FOREIGN KEY (acknowledged_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS production_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      shift_date TEXT NOT NULL,
      shift TEXT NOT NULL,
      planned_runtime_min INTEGER NOT NULL,
      actual_runtime_min INTEGER NOT NULL,
      target_units INTEGER NOT NULL,
      actual_units INTEGER NOT NULL,
      rejected_units INTEGER NOT NULL DEFAULT 0,
      oee_availability REAL NOT NULL,
      oee_performance REAL NOT NULL,
      oee_quality REAL NOT NULL,
      oee_score REAL NOT NULL,
      data_source TEXT NOT NULL DEFAULT 'SIMULATED',
      FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS energy_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      machine_id INTEGER NOT NULL,
      period_date TEXT NOT NULL,
      kwh_consumed REAL NOT NULL,
      peak_kw REAL NOT NULL,
      tariff_per_kwh REAL NOT NULL,
      estimated_cost REAL NOT NULL,
      efficiency_kwh_per_unit REAL NOT NULL,
      is_energy_anomaly INTEGER NOT NULL DEFAULT 0,
      data_source TEXT NOT NULL DEFAULT 'SIMULATED',
      FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notification_preferences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      in_app_enabled INTEGER NOT NULL DEFAULT 1,
      critical_only INTEGER NOT NULL DEFAULT 0,
      alert_types_json TEXT NOT NULL,
      cooldown_minutes INTEGER NOT NULL DEFAULT 10,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Analytical Views for Power BI & Executive BI Layer
    DROP VIEW IF EXISTS vw_executive_overview;
    CREATE VIEW vw_executive_overview AS
    SELECT
      f.id AS factory_id,
      f.name AS factory_name,
      f.location,
      COUNT(DISTINCT m.id) AS total_machines,
      SUM(CASE WHEN m.status = 'running' THEN 1 ELSE 0 END) AS running_machines,
      ROUND(AVG(m.health_score), 2) AS avg_health_score,
      ROUND(AVG(p.oee_score) * 100, 2) AS avg_oee_pct,
      COALESCE(SUM(p.actual_units), 0) AS total_units_produced,
      ROUND(COALESCE(SUM(e.kwh_consumed), 0), 2) AS total_kwh,
      ROUND(COALESCE(SUM(e.estimated_cost), 0), 2) AS total_energy_cost_usd
    FROM factories f
    LEFT JOIN machines m ON m.factory_id = f.id
    LEFT JOIN production_records p ON p.machine_id = m.id
    LEFT JOIN energy_records e ON e.machine_id = m.id
    GROUP BY f.id;

    DROP VIEW IF EXISTS vw_predictive_maintenance;
    CREATE VIEW vw_predictive_maintenance AS
    SELECT
      m.id AS machine_id,
      m.asset_tag,
      m.name AS machine_name,
      f.name AS factory_name,
      m.status,
      m.health_score,
      m.operating_hours,
      (SELECT mp.failure_probability FROM ml_predictions mp WHERE mp.machine_id = m.id ORDER BY mp.timestamp DESC LIMIT 1) AS latest_failure_probability,
      (SELECT mp.risk_level FROM ml_predictions mp WHERE mp.machine_id = m.id ORDER BY mp.timestamp DESC LIMIT 1) AS latest_risk_level,
      (SELECT mp.estimated_rul_hours FROM ml_predictions mp WHERE mp.machine_id = m.id ORDER BY mp.timestamp DESC LIMIT 1) AS estimated_rul_hours,
      (SELECT COUNT(*) FROM anomaly_events ae WHERE ae.machine_id = m.id AND ae.status != 'resolved') AS open_anomalies,
      (SELECT COUNT(*) FROM work_orders wo WHERE wo.machine_id = m.id AND wo.status IN ('open','assigned','in_progress')) AS pending_work_orders
    FROM machines m
    JOIN factories f ON f.id = m.factory_id;

    DROP VIEW IF EXISTS vw_energy_analytics;
    CREATE VIEW vw_energy_analytics AS
    SELECT
      e.period_date,
      f.name AS factory_name,
      m.asset_tag,
      m.name AS machine_name,
      e.kwh_consumed,
      e.peak_kw,
      e.tariff_per_kwh,
      e.estimated_cost,
      e.efficiency_kwh_per_unit,
      e.is_energy_anomaly
    FROM energy_records e
    JOIN machines m ON m.id = e.machine_id
    JOIN factories f ON f.id = m.factory_id;

    DROP VIEW IF EXISTS vw_production_analytics;
    CREATE VIEW vw_production_analytics AS
    SELECT
      p.shift_date,
      p.shift,
      f.name AS factory_name,
      m.asset_tag,
      m.name AS machine_name,
      p.planned_runtime_min,
      p.actual_runtime_min,
      (p.planned_runtime_min - p.actual_runtime_min) AS downtime_min,
      p.target_units,
      p.actual_units,
      p.rejected_units,
      ROUND(p.oee_availability * 100, 2) AS availability_pct,
      ROUND(p.oee_performance * 100, 2) AS performance_pct,
      ROUND(p.oee_quality * 100, 2) AS quality_pct,
      ROUND(p.oee_score * 100, 2) AS oee_pct
    FROM production_records p
    JOIN machines m ON m.id = p.machine_id
    JOIN factories f ON f.id = m.factory_id;
  `);

  seedInitialData();
}

function seedInitialData() {
  // Seed Roles & Permissions
  const roleCount = db.prepare('SELECT COUNT(*) AS cnt FROM roles').get().cnt;
  if (roleCount === 0) {
    const insertRole = db.prepare('INSERT INTO roles (name, description) VALUES (?, ?)');
    insertRole.run('Super Admin', 'Full platform governance, users, factories, system settings, and reports');
    insertRole.run('Factory Manager', 'Monitor factory operations, production, energy, and approve maintenance');
    insertRole.run('Maintenance Engineer', 'Monitor machine health, manage work orders, inspections, and repairs');
    insertRole.run('Data Analyst', 'Analyze telemetry, ML models, predictions, anomalies, and Power BI exports');

    const perms = [
      ['manage_users', 'Create and manage users and roles'],
      ['manage_factories', 'Create and edit factories and departments'],
      ['manage_machines', 'Register and edit machines and sensors'],
      ['manage_settings', 'Configure system thresholds, tariffs, and retention'],
      ['approve_maintenance', 'Approve maintenance requests and costs'],
      ['manage_work_orders', 'Create, update, and complete work orders'],
      ['view_analytics', 'Access ML predictions, anomalies, and analytics'],
      ['use_assistant', 'Query the AI Industrial Assistant'],
    ];
    const insertPerm = db.prepare('INSERT INTO permissions (code, description) VALUES (?, ?)');
    for (const [code, desc] of perms) {
      insertPerm.run(code, desc);
    }

    const rolePerms = {
      'Super Admin': ['manage_users', 'manage_factories', 'manage_machines', 'manage_settings', 'approve_maintenance', 'manage_work_orders', 'view_analytics', 'use_assistant'],
      'Factory Manager': ['manage_factories', 'manage_machines', 'approve_maintenance', 'manage_work_orders', 'view_analytics', 'use_assistant'],
      'Maintenance Engineer': ['manage_machines', 'manage_work_orders', 'view_analytics', 'use_assistant'],
      'Data Analyst': ['view_analytics', 'use_assistant'],
    };

    const getRole = db.prepare('SELECT id FROM roles WHERE name = ?');
    const getPerm = db.prepare('SELECT id FROM permissions WHERE code = ?');
    const insertRP = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');

    for (const [rName, pCodes] of Object.entries(rolePerms)) {
      const rId = getRole.get(rName).id;
      for (const pCode of pCodes) {
        const pId = getPerm.get(pCode).id;
        insertRP.run(rId, pId);
      }
    }
  }

  // Seed System Settings
  const settingsCount = db.prepare('SELECT COUNT(*) AS cnt FROM system_settings').get().cnt;
  if (settingsCount === 0) {
    const insertSetting = db.prepare('INSERT INTO system_settings (key, value) VALUES (?, ?)');
    insertSetting.run('alert_cooldown_minutes', '10');
    insertSetting.run('retention_days', '90');
    insertSetting.run('simulator_interval_ms', '3000');
    insertSetting.run('simulator_enabled', 'true');
    insertSetting.run('default_electricity_tariff', '0.14');
    insertSetting.run('health_weights', JSON.stringify({ temperature: 0.30, vibration: 0.30, pressure: 0.20, operating_hours: 0.20, anomaly_penalty: 15 }));
  }

  // Seed Factories, Departments, Machine Types, Machines, Sensors
  const factoryCount = db.prepare('SELECT COUNT(*) AS cnt FROM factories').get().cnt;
  if (factoryCount === 0) {
    const insertFactory = db.prepare(
      'INSERT INTO factories (name, code, location, timezone, electricity_tariff_per_kwh, image_url) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const f1 = insertFactory.run(
      'Apex Precision Plant Alpha',
      'PLT-ALPHA',
      'Detroit, MI — North Industrial Corridor',
      'America/Detroit',
      0.135,
      '/src/assets/images/factory_plant_alpha_1795415959127.jpg'
    ).lastInsertRowid;
    const f2 = insertFactory.run(
      'Apex Robotics & Press Plant Beta',
      'PLT-BETA',
      'Stuttgart-Nord Manufacturing Campus',
      'Europe/Berlin',
      0.195,
      '/src/assets/images/factory_plant_beta_1795415959640.jpg'
    ).lastInsertRowid;

    const insertDept = db.prepare(
      'INSERT INTO departments (factory_id, name, code, manager_name, floor_area_sqm) VALUES (?, ?, ?, ?, ?)'
    );
    const d1 = insertDept.run(f1, '5-Axis CNC Machining', 'DEP-CNC-01', 'Elena Rostova', 2400).lastInsertRowid;
    const d2 = insertDept.run(f1, 'Turbine & Compressor Bay', 'DEP-TRB-02', 'Marcus Vance', 1850).lastInsertRowid;
    const d3 = insertDept.run(f2, 'Hydraulic Stamping & Press', 'DEP-PRS-03', 'Lukas Weber', 3100).lastInsertRowid;
    const d4 = insertDept.run(f2, 'Robotic Welding Cell', 'DEP-RBT-04', 'Hannah Becker', 2200).lastInsertRowid;

    const insertType = db.prepare(
      'INSERT INTO machine_types (name, category, rated_power_kw, max_temp_c, max_vibration_mms, max_pressure_bar, nominal_rpm) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const tCnc = insertType.run('5-Axis CNC Milling Center', 'Machining', 42.0, 82.0, 4.5, 8.5, 4200).lastInsertRowid;
    const tTurbine = insertType.run('Centrifugal Air Compressor', 'Compression', 75.0, 90.0, 5.2, 12.0, 3600).lastInsertRowid;
    const tPress = insertType.run('200T Hydraulic Stamping Press', 'Forming', 68.0, 85.0, 6.0, 210.0, 1200).lastInsertRowid;
    const tRobot = insertType.run('6-Axis Articulated Weld Robot', 'Assembly', 24.0, 72.0, 3.2, 6.5, 1800).lastInsertRowid;
    const tPump = insertType.run('High-Pressure Coolant Pump', 'Fluidics', 18.5, 76.0, 4.0, 18.0, 2950).lastInsertRowid;

    const machinesSeed = [
      { f: f1, d: d1, t: tCnc, tag: 'CNC-A101', name: 'DMG Mori DMU-85 #1', status: 'running', health: 94.2, x: 110, y: 110, hrs: 4120 },
      { f: f1, d: d1, t: tCnc, tag: 'CNC-A102', name: 'DMG Mori DMU-85 #2', status: 'running', health: 89.6, x: 290, y: 110, hrs: 5890 },
      { f: f1, d: d1, t: tCnc, tag: 'CNC-A103', name: 'Mazak Variaxis i-700', status: 'abnormal', health: 58.4, x: 470, y: 110, hrs: 11420 },
      { f: f1, d: d2, t: tTurbine, tag: 'CMP-A201', name: 'Atlas Copco ZR-75 #1', status: 'running', health: 91.5, x: 140, y: 290, hrs: 6300 },
      { f: f1, d: d2, t: tPump, tag: 'PMP-A202', name: 'Grundfos CR-95 Coolant', status: 'maintenance', health: 64.0, x: 350, y: 290, hrs: 9240 },
      { f: f2, d: d3, t: tPress, tag: 'PRS-B301', name: 'Schuler 200T Servo Press', status: 'running', health: 87.3, x: 690, y: 110, hrs: 7410 },
      { f: f2, d: d3, t: tPress, tag: 'PRS-B302', name: 'Press-Tek 200T Tandem', status: 'abnormal', health: 61.8, x: 870, y: 110, hrs: 12180 },
      { f: f2, d: d4, t: tRobot, tag: 'RBT-B401', name: 'KUKA KR-210 Cell 01', status: 'running', health: 96.4, x: 690, y: 290, hrs: 3150 },
      { f: f2, d: d4, t: tRobot, tag: 'RBT-B402', name: 'KUKA KR-210 Cell 02', status: 'idle', health: 93.1, x: 870, y: 290, hrs: 4480 },
      { f: f2, d: d4, t: tTurbine, tag: 'CMP-B403', name: 'Ingersoll Rand R75i', status: 'running', health: 85.9, x: 520, y: 290, hrs: 8050 },
    ];

    const insertMachine = db.prepare(`
      INSERT INTO machines (factory_id, department_id, machine_type_id, asset_tag, name, status, health_score, floor_x, floor_y, operating_hours, installed_date, last_maintenance_date, data_source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED')
    `);
    const insertSensor = db.prepare(`
      INSERT INTO sensors (machine_id, sensor_code, parameter, unit, min_threshold, warning_threshold, critical_threshold, status, mqtt_topic, last_seen_at, data_source)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'online', ?, datetime('now'), 'SIMULATED')
    `);
    const insertReading = db.prepare(`
      INSERT INTO sensor_readings (machine_id, sensor_id, timestamp, temperature, vibration, pressure, rpm, current_amp, voltage_v, power_kw, operating_hours, is_imputed, is_anomaly, data_source, mqtt_topic)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'SIMULATED', ?)
    `);
    const insertHealthHist = db.prepare(`
      INSERT INTO machine_health_history (machine_id, timestamp, health_score, temp_score, vibration_score, pressure_score, hours_score, anomaly_penalty)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const typeSpecs = {
      [tCnc]: { temp: 62, vib: 2.1, press: 6.2, rpm: 4150, curr: 58, volt: 400, pwr: 34 },
      [tTurbine]: { temp: 71, vib: 2.8, press: 9.4, rpm: 3580, curr: 98, volt: 400, pwr: 61 },
      [tPress]: { temp: 66, vib: 3.4, press: 168, rpm: 1180, curr: 89, volt: 400, pwr: 55 },
      [tRobot]: { temp: 54, vib: 1.4, press: 5.5, rpm: 1790, curr: 32, volt: 400, pwr: 19 },
      [tPump]: { temp: 58, vib: 2.2, press: 14.2, rpm: 2940, curr: 26, volt: 400, pwr: 15 },
    };

    const now = Date.now();
    const machineIds = [];

    for (const m of machinesSeed) {
      const mId = insertMachine.run(
        m.f, m.d, m.t, m.tag, m.name, m.status, m.health, m.x, m.y, m.hrs, '2023-04-15', '2026-10-12'
      ).lastInsertRowid;
      machineIds.push({ id: mId, ...m });

      const spec = typeSpecs[m.t];
      const topic = `factory/${m.f}/machine/${mId}/sensors`;
      const sensorDefs = [
        ['temperature', '°C', 20, spec.temp + 14, spec.temp + 22],
        ['vibration', 'mm/s', 0.2, spec.vib + 1.8, spec.vib + 3.0],
        ['pressure', 'bar', 1.0, spec.press * 1.18, spec.press * 1.32],
        ['rpm', 'RPM', 0, spec.rpm * 1.12, spec.rpm * 1.25],
        ['current', 'A', 2, spec.curr * 1.2, spec.curr * 1.35],
      ];

      let primarySensorId = null;
      for (const [param, unit, minT, warnT, critT] of sensorDefs) {
        const sId = insertSensor.run(
          mId,
          `${m.tag}-${param.slice(0, 3).toUpperCase()}`,
          param,
          unit,
          minT,
          Number(warnT.toFixed(2)),
          Number(critT.toFixed(2)),
          topic
        ).lastInsertRowid;
        if (param === 'temperature') primarySensorId = sId;
      }

      // Generate 48 historical readings per machine over past 24 hours (every 30 min)
      const isAbnormalMachine = m.status === 'abnormal';
      const isIdle = m.status === 'idle' || m.status === 'maintenance';
      for (let i = 47; i >= 0; i--) {
        const ts = new Date(now - i * 30 * 60 * 1000).toISOString();
        const drift = isAbnormalMachine && i < 12 ? (12 - i) * 1.35 : 0;
        const loadFactor = isIdle ? 0.18 : 1.0;
        const temp = Number(((isIdle ? 32 : spec.temp) + drift + Math.sin(i * 0.4) * 2.1 + (Math.random() - 0.5) * 1.6).toFixed(2));
        const vib = Number(((isIdle ? 0.4 : spec.vib) + (drift * 0.18) + Math.cos(i * 0.5) * 0.35 + (Math.random() - 0.5) * 0.25).toFixed(2));
        const press = Number(((spec.press * loadFactor) + (drift * 0.45) + (Math.random() - 0.5) * (spec.press * 0.04)).toFixed(2));
        const rpm = Math.round(spec.rpm * loadFactor + (Math.random() - 0.5) * 60);
        const curr = Number((spec.curr * loadFactor + (drift * 0.6) + (Math.random() - 0.5) * 2.5).toFixed(2));
        const volt = Number((spec.volt + (Math.random() - 0.5) * 4.5).toFixed(1));
        const pwr = Number(((curr * volt * 1.732 * 0.88) / 1000).toFixed(2));
        const anom = isAbnormalMachine && i < 8 ? 1 : 0;

        insertReading.run(
          mId,
          primarySensorId,
          ts,
          temp,
          vib,
          press,
          rpm,
          curr,
          volt,
          pwr,
          Number((m.hrs - i * 0.5).toFixed(1)),
          anom,
          topic
        );

        if (i % 4 === 0) {
          const hVal = Math.max(25, Math.min(99, m.health + (47 - i) * (isAbnormalMachine ? -0.35 : 0.04)));
          insertHealthHist.run(mId, ts, Number(hVal.toFixed(1)), 88, isAbnormalMachine ? 52 : 91, 90, 84, anom ? 15 : 0);
        }
      }
    }

    // Seed Technicians
    const insertTech = db.prepare('INSERT INTO technicians (name, specialty, shift, availability) VALUES (?, ?, ?, ?)');
    const tech1 = insertTech.run('Carlos Mendez', 'CNC Spindles & Bearings', 'Day', 'assigned').lastInsertRowid;
    const tech2 = insertTech.run('Priya Nair', 'Hydraulics & Press Systems', 'Day', 'available').lastInsertRowid;
    const tech3 = insertTech.run('Devon Brooks', 'IoT Sensors & PLC Controls', 'Swing', 'available').lastInsertRowid;
    const tech4 = insertTech.run('Soren Lindqvist', 'Turbines & Thermal Systems', 'Night', 'available').lastInsertRowid;

    // Seed Work Orders & Maintenance Records
    const insertWO = db.prepare(`
      INSERT INTO work_orders (wo_number, machine_id, title, description, priority, status, assigned_technician_id, due_date, estimated_cost, actual_cost, downtime_hours, engineer_notes, created_at, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?), ?)
    `);
    const wo1 = insertWO.run(
      'WO-2026-0412', machineIds[2].id,
      'Inspect CNC-A103 Spindle Bearing Vibration & Thermal Spike',
      'Elevated RMS vibration (>4.9 mm/s) and spindle housing temperature exceeding 84°C detected on Mazak Variaxis i-700.',
      'critical', 'in_progress', tech1, '2026-11-23', 1850, 0, 2.5,
      'Disassembled spindle shroud; inspecting ceramic angular contact bearings.', '-1 day', null
    ).lastInsertRowid;
    insertWO.run(
      'WO-2026-0413', machineIds[6].id,
      'Hydraulic Manifold Pressure Relief Calibration on PRS-B302',
      'Intermittent pressure surge above 238 bar during stamping stroke cycle.',
      'high', 'assigned', tech2, '2026-11-24', 1200, 0, 1.0,
      'Replacement proportional relief valve staged at Bay 3.', '-12 hours', null
    );
    insertWO.run(
      'WO-2026-0414', machineIds[4].id,
      'Coolant Pump Mechanical Seal Replacement',
      'Scheduled preventive overhaul of mechanical shaft seal and impeller balance check.',
      'medium', 'open', tech3, '2026-11-25', 680, 0, 3.0,
      'Awaiting lock-out/tag-out sign-off.', '-6 hours', null
    );
    const wo4 = insertWO.run(
      'WO-2026-0401', machineIds[0].id,
      'Quarterly 5-Axis Laser Calibration & Way Lube Flush',
      'Preventive geometric accuracy check and lubrication line purge.',
      'low', 'completed', tech1, '2026-11-18', 540, 495, 1.8,
      'All axes within 0.004 mm tolerance. Oil filter replaced.', '-6 days', '2026-11-18T16:30:00Z'
    ).lastInsertRowid;

    const insertMaint = db.prepare(`
      INSERT INTO maintenance_records (machine_id, work_order_id, record_type, performed_by, summary, parts_replaced, cost, downtime_hours, performed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))
    `);
    insertMaint.run(machineIds[0].id, wo4, 'preventive', 'Carlos Mendez', 'Completed 5-axis ballbar calibration and lubrication filter replacement.', 'Lubrication Filter Kit #LF-85', 495, 1.8, '-5 days');
    insertMaint.run(machineIds[3].id, null, 'inspection', 'Soren Lindqvist', 'Ultrasonic air-leak inspection and intercooler fin cleaning.', 'Intake Air Filter Element', 310, 0.9, '-9 days');
    insertMaint.run(machineIds[7].id, null, 'preventive', 'Devon Brooks', 'Weld torch dress-pack inspection and servo encoder zeroing.', 'Contact Tip & Liner Assembly', 260, 0.7, '-12 days');

    // Seed Alerts
    const insertAlert = db.prepare(`
      INSERT INTO alerts (machine_id, alert_type, severity, title, message, dedup_key, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', ?))
    `);
    insertAlert.run(machineIds[2].id, 'abnormal_vibration', 'critical', 'Critical Vibration & Thermal Drift on CNC-A103', 'Mazak Variaxis i-700 vibration reached 5.42 mm/s and temperature 86.4°C.', `vib:${machineIds[2].id}`, 'active', '-45 minutes');
    insertAlert.run(machineIds[6].id, 'high_pressure', 'critical', 'Hydraulic Pressure Surge on PRS-B302', 'Press-Tek 200T Tandem manifold pressure spiked to 241.8 bar.', `press:${machineIds[6].id}`, 'active', '-2 hours');
    insertAlert.run(machineIds[4].id, 'maintenance_due', 'warning', 'Planned Overhaul In Progress on PMP-A202', 'Grundfos CR-95 Coolant Pump is offline for mechanical seal service.', `maint:${machineIds[4].id}`, 'acknowledged', '-5 hours');
    insertAlert.run(machineIds[1].id, 'energy_anomaly', 'warning', 'Elevated Power Draw on CNC-A102', 'Power consumption 14% above 7-day rolling baseline during roughing pass.', `eng:${machineIds[1].id}`, 'active', '-3 hours');

    // Seed Production & Energy Records for the past 14 days
    const insertProd = db.prepare(`
      INSERT INTO production_records (machine_id, shift_date, shift, planned_runtime_min, actual_runtime_min, target_units, actual_units, rejected_units, oee_availability, oee_performance, oee_quality, oee_score, data_source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED')
    `);
    const insertEnergy = db.prepare(`
      INSERT INTO energy_records (machine_id, period_date, kwh_consumed, peak_kw, tariff_per_kwh, estimated_cost, efficiency_kwh_per_unit, is_energy_anomaly, data_source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED')
    `);

    for (let d = 13; d >= 0; d--) {
      const dateStr = new Date(now - d * 86400000).toISOString().slice(0, 10);
      for (const m of machineIds) {
        const tariff = m.f === f1 ? 0.135 : 0.195;
        const planned = 480;
        const downtimePenalty = m.status === 'abnormal' ? 95 : m.status === 'maintenance' ? 140 : m.status === 'idle' ? 180 : 18 + Math.floor(Math.random() * 25);
        const actualRuntime = Math.max(180, planned - downtimePenalty);
        const avail = Number((actualRuntime / planned).toFixed(4));
        const targetUnits = 240;
        const perfRatio = m.status === 'abnormal' ? 0.84 : 0.93 + Math.random() * 0.05;
        const actualUnits = Math.round(targetUnits * avail * perfRatio);
        const rejected = Math.max(1, Math.round(actualUnits * (m.status === 'abnormal' ? 0.045 : 0.012)));
        const perf = Number(Math.min(1, actualUnits / Math.max(1, targetUnits * avail)).toFixed(4));
        const qual = Number(((actualUnits - rejected) / Math.max(1, actualUnits)).toFixed(4));
        const oee = Number((avail * perf * qual).toFixed(4));

        insertProd.run(m.id, dateStr, 'Day', planned, actualRuntime, targetUnits, actualUnits, rejected, avail, perf, qual, oee);

        const baseKwh = (typeSpecs[m.t].pwr * (actualRuntime / 60)) * (m.status === 'abnormal' ? 1.18 : 1.0);
        const kwh = Number((baseKwh + (Math.random() - 0.5) * 18).toFixed(2));
        const peak = Number((typeSpecs[m.t].pwr * (1.12 + Math.random() * 0.18)).toFixed(2));
        const cost = Number((kwh * tariff).toFixed(2));
        const eff = Number((kwh / Math.max(1, actualUnits)).toFixed(3));
        const engAnom = m.status === 'abnormal' && d < 3 ? 1 : 0;

        insertEnergy.run(m.id, dateStr, kwh, peak, tariff, cost, eff, engAnom);
      }
    }
  }
}

export default db;
