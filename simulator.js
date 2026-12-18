import db from '../db.js';
import { mlEngine } from '../ml/engine.js';

class IoTSimulatorService {
  constructor() {
    this.timer = null;
    this.wsClients = new Set();
    this.machineScenarios = new Map(); // machineId -> scenario string
    this.globalScenario = 'normal';
    this.packetsIngested = 0;
    this.packetsImputed = 0;
    this.packetsDropped = 0;
    this.lastTickAt = null;
  }

  attachWebSocketServer(wss) {
    this.wss = wss;
    wss.on('connection', (ws) => {
      this.wsClients.add(ws);
      ws.send(
        JSON.stringify({
          type: 'simulator:status',
          payload: this.getStatus(),
        })
      );
      ws.on('close', () => {
        this.wsClients.delete(ws);
      });
    });
  }

  broadcast(eventType, payload) {
    const msg = JSON.stringify({ type: eventType, payload, timestamp: new Date().toISOString() });
    for (const client of this.wsClients) {
      if (client.readyState === 1) {
        client.send(msg);
      }
    }
  }

  getStatus() {
    const enabledRow = db.prepare("SELECT value FROM system_settings WHERE key = 'simulator_enabled'").get();
    const intervalRow = db.prepare("SELECT value FROM system_settings WHERE key = 'simulator_interval_ms'").get();
    return {
      running: Boolean(this.timer),
      enabled: enabledRow ? enabledRow.value === 'true' : true,
      intervalMs: intervalRow ? Number(intervalRow.value) : 3000,
      globalScenario: this.globalScenario,
      machineScenarios: Object.fromEntries(this.machineScenarios),
      packetsIngested: this.packetsIngested,
      packetsImputed: this.packetsImputed,
      packetsDropped: this.packetsDropped,
      lastTickAt: this.lastTickAt,
      dataSource: 'SIMULATED',
    };
  }

  setScenario(scenario, machineId = null) {
    if (machineId) {
      if (scenario === 'normal') this.machineScenarios.delete(Number(machineId));
      else this.machineScenarios.set(Number(machineId), scenario);
    } else {
      this.globalScenario = scenario;
      if (scenario === 'normal') this.machineScenarios.clear();
    }
    this.broadcast('simulator:status', this.getStatus());
    return this.getStatus();
  }

  start() {
    if (this.timer) return;
    const intervalRow = db.prepare("SELECT value FROM system_settings WHERE key = 'simulator_interval_ms'").get();
    const interval = Math.max(1500, Number(intervalRow?.value || 3000));
    this.timer = setInterval(() => {
      try {
        this.tick();
      } catch (err) {
        console.error('Simulator tick error:', err.message);
      }
    }, interval);
    this.broadcast('simulator:status', this.getStatus());
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.broadcast('simulator:status', this.getStatus());
  }

  restart() {
    this.stop();
    this.start();
  }

  createAlertWithDedup(machineId, alertType, severity, title, message, dedupKey) {
    const cooldownRow = db.prepare("SELECT value FROM system_settings WHERE key = 'alert_cooldown_minutes'").get();
    const cooldownMin = Number(cooldownRow?.value || 10);

    const existing = db.prepare(`
      SELECT id, created_at FROM alerts
      WHERE dedup_key = ? AND status IN ('active', 'acknowledged')
        AND datetime(created_at) >= datetime('now', ?)
      ORDER BY id DESC LIMIT 1
    `).get(dedupKey, `-${cooldownMin} minutes`);

    if (existing) return null;

    const result = db.prepare(`
      INSERT INTO alerts (machine_id, alert_type, severity, title, message, dedup_key, status)
      VALUES (?, ?, ?, ?, ?, ?, 'active')
    `).run(machineId, alertType, severity, title, message, dedupKey);

    const alert = db.prepare(`
      SELECT a.*, m.asset_tag, m.name AS machine_name
      FROM alerts a JOIN machines m ON m.id = a.machine_id
      WHERE a.id = ?
    `).get(result.lastInsertRowid);

    this.broadcast('alert:created', alert);
    return alert;
  }

  ingestMqttPacket(topic, payload) {
    // Parse MQTT topic: factory/{factory_id}/machine/{machine_id}/sensors
    const match = /^factory\/(\d+)\/machine\/(\d+)\/sensors$/.exec(topic);
    if (!match) {
      this.packetsDropped++;
      return { accepted: false, reason: 'Invalid MQTT topic format' };
    }
    const machineId = Number(match[2]);
    const machine = db.prepare(`
      SELECT m.*, mt.max_temp_c, mt.max_vibration_mms, mt.max_pressure_bar, mt.nominal_rpm, mt.rated_power_kw
      FROM machines m
      JOIN machine_types mt ON mt.id = m.machine_type_id
      WHERE m.id = ?
    `).get(machineId);

    if (!machine) {
      this.packetsDropped++;
      return { accepted: false, reason: 'Machine not registered' };
    }

    // Handle sensor disconnection simulation
    if (payload.sensor_disconnected) {
      db.prepare("UPDATE sensors SET status = 'disconnected' WHERE machine_id = ?").run(machineId);
      this.createAlertWithDedup(
        machineId,
        'sensor_disconnection',
        'critical',
        `Sensor Disconnection on ${machine.asset_tag}`,
        `MQTT telemetry heartbeat lost on topic ${topic}.`,
        `disc:${machineId}`
      );
      this.packetsDropped++;
      return { accepted: false, reason: 'Sensor disconnected' };
    }

    // Restore sensor status to online if receiving packets
    db.prepare("UPDATE sensors SET status = 'online', last_seen_at = datetime('now') WHERE machine_id = ?").run(machineId);

    // Fetch last reading for imputation if needed
    const lastReading = db.prepare('SELECT * FROM sensor_readings WHERE machine_id = ? ORDER BY id DESC LIMIT 1').get(machineId);

    let isImputed = 0;
    const clean = { ...payload };
    for (const key of ['temperature', 'vibration', 'pressure', 'rpm', 'current_amp', 'voltage_v']) {
      if (clean[key] === null || clean[key] === undefined || Number.isNaN(Number(clean[key]))) {
        clean[key] = lastReading ? lastReading[key] : 0;
        isImputed = 1;
      } else {
        clean[key] = Number(clean[key]);
      }
    }

    // Physical range validation
    if (clean.temperature < -30 || clean.temperature > 260 || clean.vibration < 0 || clean.vibration > 45) {
      this.packetsDropped++;
      return { accepted: false, reason: 'Out-of-bounds physical sensor validation failure' };
    }

    if (isImputed) this.packetsImputed++;
    const powerKw = Number(((clean.current_amp * clean.voltage_v * 1.732 * 0.88) / 1000).toFixed(2));
    const ts = payload.timestamp || new Date().toISOString();

    // ML prediction & anomaly detection
    const mlResult = mlEngine.predictForReading(
      { ...clean, operating_hours: machine.operating_hours },
      machine
    );

    const primarySensor = db.prepare('SELECT id FROM sensors WHERE machine_id = ? LIMIT 1').get(machineId);

    db.prepare(`
      INSERT INTO sensor_readings (machine_id, sensor_id, timestamp, temperature, vibration, pressure, rpm, current_amp, voltage_v, power_kw, operating_hours, is_imputed, is_anomaly, data_source, mqtt_topic)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED', ?)
    `).run(
      machineId,
      primarySensor?.id || null,
      ts,
      clean.temperature,
      clean.vibration,
      clean.pressure,
      clean.rpm,
      clean.current_amp,
      clean.voltage_v,
      powerKw,
      machine.operating_hours,
      isImputed,
      mlResult.anomaly.isAnomaly ? 1 : 0,
      topic
    );

    const activeModel = db.prepare("SELECT id FROM ml_models WHERE task_type = 'failure_classification' AND is_active = 1 LIMIT 1").get();
    db.prepare(`
      INSERT INTO ml_predictions (machine_id, model_id, timestamp, failure_probability, predicted_failure, risk_level, estimated_rul_hours, rul_confidence_note, shap_values_json, data_source)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SIMULATED')
    `).run(
      machineId,
      activeModel?.id || null,
      ts,
      mlResult.failureProbability,
      mlResult.predictedFailure,
      mlResult.riskLevel,
      mlResult.estimatedRulHours,
      mlResult.rulConfidenceNote,
      JSON.stringify(mlResult.shapValues)
    );

    // Update machine health score & status
    let nextStatus = machine.status;
    if (machine.status !== 'maintenance' && machine.status !== 'idle') {
      nextStatus = mlResult.anomaly.isAnomaly || mlResult.failureProbability >= 0.72 ? 'abnormal' : 'running';
    }
    const newOpHours = Number((machine.operating_hours + (machine.status === 'running' || machine.status === 'abnormal' ? 0.05 : 0)).toFixed(2));

    db.prepare('UPDATE machines SET health_score = ?, status = ?, operating_hours = ? WHERE id = ?').run(
      mlResult.health.healthScore,
      nextStatus,
      newOpHours,
      machineId
    );

    // Log anomaly & threshold alerts with deduplication
    if (mlResult.anomaly.isAnomaly) {
      db.prepare(`
        INSERT INTO anomaly_events (machine_id, timestamp, anomaly_score, classification, responsible_sensors_json, sensor_snapshot_json, detector_algorithm, status, data_source)
        VALUES (?, ?, ?, ?, ?, ?, 'IsolationForest+ZScore', 'open', 'SIMULATED')
      `).run(
        machineId,
        ts,
        mlResult.anomaly.score,
        mlResult.anomaly.classification,
        JSON.stringify(mlResult.anomaly.responsibleSensors),
        JSON.stringify({ ...clean, power_kw: powerKw })
      );

      this.createAlertWithDedup(
        machineId,
        clean.temperature > machine.max_temp_c ? 'high_temperature' : clean.vibration > machine.max_vibration_mms ? 'abnormal_vibration' : 'machine_failure_risk',
        mlResult.anomaly.score >= 0.78 ? 'critical' : 'warning',
        `Abnormal Telemetry on ${machine.asset_tag}`,
        `${mlResult.anomaly.classification} (score ${mlResult.anomaly.score}). Drivers: ${mlResult.anomaly.responsibleSensors.join(', ')}`,
        `anom:${machineId}`
      );
    }

    this.packetsIngested++;

    return {
      accepted: true,
      machineId,
      assetTag: machine.asset_tag,
      name: machine.name,
      status: nextStatus,
      healthScore: mlResult.health.healthScore,
      failureProbability: mlResult.failureProbability,
      riskLevel: mlResult.riskLevel,
      anomalyScore: mlResult.anomaly.score,
      isAnomaly: mlResult.anomaly.isAnomaly,
      isImputed,
      topic,
      timestamp: ts,
      readings: { ...clean, power_kw: powerKw, operating_hours: newOpHours },
      dataSource: 'SIMULATED',
    };
  }

  tick() {
    const enabledRow = db.prepare("SELECT value FROM system_settings WHERE key = 'simulator_enabled'").get();
    if (enabledRow && enabledRow.value !== 'true') return;

    const machines = db.prepare(`
      SELECT m.*, mt.max_temp_c, mt.max_vibration_mms, mt.max_pressure_bar, mt.nominal_rpm, mt.rated_power_kw
      FROM machines m
      JOIN machine_types mt ON mt.id = m.machine_type_id
    `).all();

    const batch = [];
    for (const m of machines) {
      const scenario = this.machineScenarios.get(m.id) || this.globalScenario;
      const topic = `factory/${m.factory_id}/machine/${m.id}/sensors`;

      if (scenario === 'sensor_disconnection') {
        this.ingestMqttPacket(topic, { sensor_disconnected: true });
        continue;
      }

      const isIdle = m.status === 'idle' || m.status === 'maintenance';
      const load = isIdle ? 0.16 : scenario === 'heavy_load' ? 1.24 : 1.0;

      let temp = (isIdle ? 31 : m.max_temp_c * 0.72) + (Math.random() - 0.5) * 3.2;
      let vib = (isIdle ? 0.35 : m.max_vibration_mms * 0.44) + (Math.random() - 0.5) * 0.45;
      let press = m.max_pressure_bar * 0.76 * load + (Math.random() - 0.5) * (m.max_pressure_bar * 0.05);
      let rpm = Math.round(m.nominal_rpm * (isIdle ? 0.1 : load * 0.96) + (Math.random() - 0.5) * 70);
      let curr = (m.rated_power_kw * 1.45 * load) + (Math.random() - 0.5) * 4;
      const volt = Number((400 + (Math.random() - 0.5) * 5).toFixed(1));

      if (m.status === 'abnormal' && scenario === 'normal') {
        temp += 18 + Math.random() * 5;
        vib += 2.2 + Math.random() * 0.8;
      }
      if (scenario === 'temperature_spike') temp += 28 + Math.random() * 6;
      if (scenario === 'vibration_fault') vib += 3.4 + Math.random() * 1.1;
      if (scenario === 'pressure_surge') press *= 1.42;

      const payload = {
        timestamp: new Date().toISOString(),
        temperature: scenario === 'missing_data' && Math.random() < 0.45 ? null : Number(temp.toFixed(2)),
        vibration: Number(Math.max(0.1, vib).toFixed(2)),
        pressure: Number(Math.max(0.5, press).toFixed(2)),
        rpm: Math.max(0, rpm),
        current_amp: Number(Math.max(1, curr).toFixed(2)),
        voltage_v: volt,
      };

      const res = this.ingestMqttPacket(topic, payload);
      if (res.accepted) batch.push(res);
    }

    this.lastTickAt = new Date().toISOString();
    if (batch.length > 0) {
      this.broadcast('telemetry:batch', {
        items: batch,
        status: this.getStatus(),
      });
    }
  }
}

export const iotSimulator = new IoTSimulatorService();
