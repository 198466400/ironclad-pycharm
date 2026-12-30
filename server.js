/**
 * IRONCLAD Server
 * Express HTTP + WebSocket bridge for OBD2/J1939 → browser
 * Moses / CODEDKOTA
 */

require('dotenv').config();
const express = require('express');
const http    = require('http');
const WebSocket = require('ws');
const path    = require('path');
const cors    = require('cors');

const app    = express();
const server = http.createServer(app);
const wss    = new WebSocket.Server({ server });

const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Serve main app
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ── Serial bridge state ──────────────────────────────────────
let serialBridge = null;
let bridgeClients = new Set();

// ── WebSocket hub ────────────────────────────────────────────
wss.on('connection', (ws) => {
  bridgeClients.add(ws);
  console.log(`[WS] Client connected. Total: ${bridgeClients.size}`);

  ws.send(JSON.stringify({ type: 'status', msg: 'IRONCLAD bridge ready' }));

  ws.on('message', async (raw) => {
    try {
      const msg = JSON.parse(raw);
      await handleClientMessage(ws, msg);
    } catch (e) {
      ws.send(JSON.stringify({ type: 'error', msg: e.message }));
    }
  });

  ws.on('close', () => {
    bridgeClients.delete(ws);
    console.log(`[WS] Client disconnected. Total: ${bridgeClients.size}`);
  });
});

function broadcast(payload) {
  const data = JSON.stringify(payload);
  for (const client of bridgeClients) {
    if (client.readyState === WebSocket.OPEN) client.send(data);
  }
}

// ── Client message dispatcher ────────────────────────────────
async function handleClientMessage(ws, msg) {
  switch (msg.type) {
    case 'list_ports':
      const ports = await listPorts();
      ws.send(JSON.stringify({ type: 'ports', ports }));
      break;

    case 'connect_serial':
      await connectSerial(ws, msg.port, msg.baud || 38400);
      break;

    case 'disconnect_serial':
      disconnectSerial(ws);
      break;

    case 'send_obd':
      sendOBDCommand(msg.cmd);
      break;

    case 'start_sim':
      startSim();
      break;

    case 'stop_sim':
      stopSim();
      break;

    default:
      ws.send(JSON.stringify({ type: 'error', msg: `Unknown type: ${msg.type}` }));
  }
}

// ── Serial port handler ──────────────────────────────────────
const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');

let activePort = null;
let obdParser  = null;

async function listPorts() {
  try {
    const ports = await SerialPort.list();
    return ports.map(p => ({ path: p.path, manufacturer: p.manufacturer || '' }));
  } catch (e) {
    return [];
  }
}

async function connectSerial(ws, portPath, baud) {
  if (activePort) disconnectSerial(ws);

  try {
    activePort = new SerialPort({ path: portPath, baudRate: baud });
    obdParser  = activePort.pipe(new ReadlineParser({ delimiter: '\r' }));

    activePort.on('open', () => {
      broadcast({ type: 'serial_status', connected: true, port: portPath });
      initELM327();
    });

    activePort.on('error', (err) => {
      broadcast({ type: 'error', msg: 'Serial error: ' + err.message });
    });

    obdParser.on('data', (line) => {
      broadcast({ type: 'raw_obd', line: line.trim() });
      const parsed = parseOBDLine(line.trim());
      if (parsed) broadcast({ type: 'pid', ...parsed });
    });

  } catch (e) {
    ws.send(JSON.stringify({ type: 'error', msg: 'Connect failed: ' + e.message }));
  }
}

function disconnectSerial(ws) {
  if (activePort && activePort.isOpen) {
    activePort.close();
    activePort = null;
    broadcast({ type: 'serial_status', connected: false });
  }
}

// ELM327 init sequence
const INIT_CMDS = ['ATZ', 'ATE0', 'ATL0', 'ATSP0', 'ATCAF0'];
async function initELM327() {
  for (const cmd of INIT_CMDS) {
    await sendOBDCommand(cmd);
    await delay(300);
  }
  broadcast({ type: 'status', msg: 'ELM327 init complete. PID polling active.' });
  startPIDLoop();
}

const PID_POLL = ['010C','010D','0105','010F','0104','0111','010B','0145'];
let pidLoopTimer = null;
let pidIdx = 0;

function startPIDLoop() {
  if (pidLoopTimer) clearInterval(pidLoopTimer);
  pidLoopTimer = setInterval(() => {
    if (!activePort || !activePort.isOpen) { clearInterval(pidLoopTimer); return; }
    sendOBDCommand(PID_POLL[pidIdx % PID_POLL.length]);
    pidIdx++;
  }, 200);
}

function sendOBDCommand(cmd) {
  return new Promise((resolve) => {
    if (!activePort || !activePort.isOpen) { resolve(); return; }
    activePort.write(cmd + '\r', () => resolve());
  });
}

// ── OBD2 line parser ─────────────────────────────────────────
function parseOBDLine(line) {
  const clean = line.replace(/[^0-9A-Fa-f\s]/g, '').trim();
  const bytes = clean.split(/\s+/).map(b => parseInt(b, 16));
  if (bytes.length < 4 || isNaN(bytes[0])) return null;

  const mode = bytes[0];
  const pid  = bytes[1];
  const A    = bytes[2];
  const B    = bytes[3] !== undefined ? bytes[3] : 0;

  if (mode !== 0x41) return null;

  switch (pid) {
    case 0x0C: return { key: 'rpm',      value: ((A * 256 + B) / 4) };
    case 0x0D: return { key: 'speed',    value: A };
    case 0x05: return { key: 'coolant',  value: A - 40 };
    case 0x0F: return { key: 'intake',   value: A - 40 };
    case 0x04: return { key: 'load',     value: (A / 255) * 100 };
    case 0x11: return { key: 'throttle', value: (A / 255) * 100 };
    case 0x0B: return { key: 'map',      value: A };
    case 0x45: return { key: 'relThrot', value: (A / 255) * 100 };
    default:   return null;
  }
}

// ── Simulation mode (server-side broadcast) ──────────────────
let simTimer = null;
let simPhase = 0;

function startSim() {
  if (simTimer) return;
  simPhase = 0;
  simTimer = setInterval(() => {
    simPhase += 0.04;
    const data = {
      rpm:      Math.max(650, 800 + Math.sin(simPhase * 0.4) * 200 + Math.random() * 30),
      load:     30 + Math.sin(simPhase * 0.3) * 25 + Math.random() * 5,
      coolant:  82 + Math.sin(simPhase * 0.15) * 12 + Math.random() * 2,
      intake:   35 + Math.sin(simPhase * 0.2) * 10 + Math.random() * 3,
      oilTemp:  95 + Math.sin(simPhase * 0.1) * 8  + Math.random() * 2,
      maf:      40 + (800 / 1500) * 160 + Math.random() * 8,
      fuelPres: 120 + Math.random() * 40,
      throttle: 30 + Math.sin(simPhase * 0.3) * 25,
      speed:    Math.max(0, 35 + Math.sin(simPhase * 0.25) * 25),
      voltage:  13.8 + Math.sin(simPhase * 0.1) * 0.4,
      timing:   8 + Math.sin(simPhase * 0.2) * 6,
      egr:      15 + Math.sin(simPhase * 0.3) * 10,
      dpf:      22 + simPhase * 0.3,
    };
    data.boost = 12 + (data.load / 100) * 28 + Math.random() * 2;
    broadcast({ type: 'sim_frame', data });
  }, 120);
  broadcast({ type: 'status', msg: 'Server simulation started.' });
}

function stopSim() {
  if (simTimer) { clearInterval(simTimer); simTimer = null; }
  broadcast({ type: 'status', msg: 'Simulation stopped.' });
}

// ── Start ────────────────────────────────────────────────────
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

server.listen(PORT, () => {
  console.log(`\n  ⬡ IRONCLAD bridge running → http://localhost:${PORT}\n`);
});
