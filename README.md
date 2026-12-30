# ⬡ IRONCLAD

**Live diesel OBD2/J1939 diagnostic scanner with 3D engine mapper and BYOAI Claude integration**

> A CODEDKOTA flagship project — [codedkota.com](https://codedkota.com)

![CI](https://github.com/198466400/ironclad/actions/workflows/ci.yml/badge.svg)
![npm](https://img.shields.io/npm/v/ironclad-diesel-scanner)
![License](https://img.shields.io/badge/license-MIT-green)

---

## Features

- **3D Live Engine Mapper** — Three.js Inline-6 diesel rendered in real time; pistons, injectors, turbo, and per-cylinder fire events driven by live PID data
- **OBD2 + J1939 dual-mode** — ELM327 via Web Serial API (light duty) + Node.js Serialport bridge for Nexiq USB-Link 2 (Class-8 J1939)
- **Live PID monitor** — 20+ diesel-specific PIDs: boost, fuel rail, DPF soot, EGR, oil temp, injector timing, MAF
- **Fault code decoder** — SAE J1979 Mode 03 DTC parse + J1939 DM1 SPN/FMI decode with severity mapping
- **Simulation mode** — realistic Class-8 operating cycles (idle, warmup, cruise, load, DPF regen, coast) with thermal lag physics
- **BYOAI** — paste your Claude API key directly in the browser; zero server-side key storage; full conversation history; auto-analysis on demand
- **Iridescent oily-green aesthetic** — IRONCLAD visual identity

---

## Quick Start

### Browser-only (no install)

Open `index.html` in Chrome or Edge. Enable simulation or connect an ELM327 via Web Serial.

> Web Serial requires Chrome 89+ / Edge 89+, served over HTTPS or `localhost`.

### Node.js bridge (for Nexiq / physical serial)

```bash
git clone https://github.com/198466400/ironclad.git
cd ironclad
npm install
cp .env.example .env
# edit .env — set SERIAL_PORT if you have hardware
npm start
# open http://localhost:3000
```

---

## Hardware Setup

### ELM327 (OBD2 light duty / diesel passenger)

1. Plug ELM327 USB adapter into OBD2 port
2. Open `index.html` in Chrome
3. Click **Serial** → select COM port → connects automatically

### Nexiq USB-Link 2 (Class-8 J1939)

1. Install Nexiq RP1210 drivers from [nexiq.com](https://nexiq.com)
2. Set `SERIAL_PORT` in `.env` to the Nexiq virtual COM port
3. Set `J1939_MODE=nexiq` in `.env`
4. `npm start`

---

## Architecture

```
┌─────────────────────────────────────────────────────┐
│  Browser (index.html)                               │
│  ┌──────────────┐  ┌────────────┐  ┌─────────────┐ │
│  │  Three.js    │  │  PID UI    │  │  Claude AI  │ │
│  │  3D Engine   │  │  Live Bar  │  │  BYOAI      │ │
│  └──────┬───────┘  └─────┬──────┘  └──────┬──────┘ │
│         │                │                │        │
│         └────────────────┴────────┬───────┘        │
│                              WebSocket              │
└──────────────────────────────┬──────────────────────┘
                               │
┌──────────────────────────────▼──────────────────────┐
│  server.js (Node.js)                                │
│  ┌──────────────┐  ┌──────────────┐                │
│  │  Express     │  │  WS Hub      │                │
│  │  static      │  │  broadcast   │                │
│  └──────────────┘  └──────┬───────┘                │
│                            │                        │
│  ┌──────────────┐  ┌──────▼───────┐                │
│  │  SimEngine   │  │  SerialPort  │                │
│  │  (physics)   │  │  ELM327      │                │
│  └──────────────┘  │  / Nexiq     │                │
│                    └──────────────┘                │
└─────────────────────────────────────────────────────┘
```

---

## Programmatic API

```js
const { IRONCLADBridge, SimEngine, OBDParser, J1939Decoder } = require('ironclad-diesel-scanner');

// Embed bridge in your own Express app
const bridge = new IRONCLADBridge(yourHttpServer);

// Standalone simulation
const sim = new SimEngine({ interval: 100 });
sim.on('data', frame => console.log(frame));
sim.start();

// OBD2 line parse
const pid = OBDParser.parseLine('41 0C 1A F8');
// → { key: 'rpm', value: 1726, unit: 'rpm', ... }

// J1939 DTC decode
const dtcs = J1939Decoder.decodeDM1(canFrameBuffer);
// → [{ spn: 190, fmi: 0, label: 'Engine Speed', severity: 'warning', ... }]
```

---

## PID Coverage

| PID   | Signal              | Unit  |
|-------|---------------------|-------|
| 010C  | Engine RPM          | rpm   |
| 010D  | Vehicle Speed       | km/h  |
| 0105  | Coolant Temp        | °C    |
| 0104  | Engine Load         | %     |
| 0110  | MAF                 | g/s   |
| 0111  | Throttle Position   | %     |
| 0123  | Fuel Rail Pressure  | kPa   |
| 015C  | Engine Oil Temp     | °C    |
| 015D  | Fuel Inj Timing     | °     |
| 015E  | Fuel Rate           | L/h   |
| 017C  | DPF Delta Pressure  | Pa    |
| 016B  | EGR Temperature     | °C    |
| 0142  | Control Module V    | V     |
| +10   | J1939 SPN extension | —     |

---

## AI Diagnostics

IRONCLAD uses **Bring Your Own AI** — your Claude API key never touches the server.

1. Paste `sk-ant-...` key in the right panel
2. Click **⬡ Analyze Current State** for an auto-diagnosis of live PID snapshot
3. Or type a free-form question: "Why is my fuel rail pressure low?"

The system prompt primes Claude as a Class-8 diesel specialist with J1939/OBD-II knowledge. Full conversation history maintained per session.

---

## Simulation Modes

| Mode     | RPM Range   | Description                         |
|----------|-------------|-------------------------------------|
| idle     | 650–700     | Cold/warm idle, low load            |
| warmup   | 720–780     | Light load warmup cycle             |
| cruise   | 1300–1500   | Highway cruise, ~65 mph             |
| load     | 1700–1950   | Full load, grade climbing           |
| regen    | 1050–1150   | DPF regeneration cycle              |
| coast    | Declining   | Deceleration, engine braking        |

---

## License

MIT © Moses / [CODEDKOTA](https://codedkota.com)
